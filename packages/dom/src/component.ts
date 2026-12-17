import {
  createOwner,
  disposeOwner,
  effect,
  getContextValue,
  getOwner,
  onCleanup,
  onError,
  runWithOwner,
  setContextValue,
  signal,
  untrack,
  type Owner,
  type Signal,
} from '@sea/reactivity';
import { attachRef, syncDelegatedRoots } from './attrs';
import { withDevComponent } from './dev-context';
import {
  findMatchingOpenMarker,
  isHydrateHandle,
  isHydrating,
  withHydrationScope,
} from './hydration';
import { removeInclusiveRange, removeRange } from './template';
import { attachTransitionOwner, hasBlockOutros, runBlockOutros } from './transitions';

export type SlotFn = () => Node;
export type SlotsMap = Record<string, SlotFn>;
export type ComponentFn<P = Record<string, unknown>> = (
  props: P,
  slots?: SlotsMap
) => Node;

export interface ContextHandle<T> {
  provide(value: T): void;
  inject(): T;
}

export interface HmrStateStore {
  signals: Map<string, unknown>;
  keysSeenInRender: Set<string>;
}

let currentHmrStore: HmrStateStore | null = null;

export function withHmrState<T>(store: HmrStateStore, fn: () => T): T {
  const prev = currentHmrStore;
  currentHmrStore = store;
  store.keysSeenInRender.clear();
  try {
    return fn();
  } finally {
    for (const key of Array.from(store.signals.keys())) {
      if (!store.keysSeenInRender.has(key)) {
        store.signals.delete(key);
      }
    }
    currentHmrStore = prev;
  }
}

export function hmrSignal<T>(key: string, createSignal: () => T): T {
  if (!currentHmrStore) {
    return createSignal();
  }
  currentHmrStore.keysSeenInRender.add(key);
  let existing = currentHmrStore.signals.get(key);
  if (existing === undefined) {
    existing = createSignal();
    currentHmrStore.signals.set(key, existing);
  }
  return existing as T;
}

const docStyleEls = new WeakMap<Document, Map<string, HTMLStyleElement>>();

export function injectStyle(id: string, css: string): void {
  if (typeof document === 'undefined' || !css) return;
  const doc = document;
  let map = docStyleEls.get(doc);
  if (!map) {
    map = new Map();
    docStyleEls.set(doc, map);
  }
  const existing = map.get(id);
  if (existing && existing.isConnected) {
    return;
  }
  const domExisting = doc.head?.querySelector(`style[data-sea-style="${id}"]`);
  if (domExisting instanceof HTMLStyleElement) {
    map.set(id, domExisting);
    return;
  }
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-sea-style', id);
  styleEl.textContent = css;
  doc.head?.appendChild(styleEl);
  map.set(id, styleEl);
}

function resolveRefTarget(node: Node): unknown {
  if (isHydrateHandle(node)) {
    let curr = node.start.nextSibling;
    while (curr && curr !== node.end) {
      if (curr.nodeType === 1) return curr;
      curr = curr.nextSibling;
    }
    return node.firstChild ?? node.start;
  }
  if (node instanceof DocumentFragment) {
    return node.firstElementChild ?? node.firstChild ?? node;
  }
  return node;
}

export function context<T>(key: symbol | string, defaultValue?: T): ContextHandle<T> {
  return {
    provide(value: T): void {
      setContextValue(key, value);
    },
    inject(): T {
      const res = getContextValue<T>(key);
      if (res.found) {
        return res.value as T;
      }
      if (defaultValue !== undefined) {
        return defaultValue;
      }
      throw new Error(`[Sea:CONTEXT] Missing context value for key "${String(key)}".`);
    },
  };
}

export function mountComponent<P extends object>(
  anchor: Node,
  Comp: ComponentFn<P>,
  props: P,
  slots: SlotsMap = {},
  refObj?: { current: unknown } | ((el: unknown) => void) | null
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }

  const parentOwner = getOwner();
  const compOwner = createOwner(parentOwner, false);
  attachTransitionOwner(parentOwner, compOwner);
  onCleanup(() => {
    disposeOwner(compOwner);
    removeRange(start, anchor);
  });

  const node = matchedStart
    ? withHydrationScope(start, anchor, () =>
        runWithOwner(compOwner, () => withDevComponent(Comp.name, () => Comp(props, slots), Comp))
      )
    : runWithOwner(compOwner, () => withDevComponent(Comp.name, () => Comp(props, slots), Comp));

  if (refObj) {
    const target = resolveRefTarget(node);
    runWithOwner(compOwner, () => attachRef(target, refObj));
  }

  if (!isHydrateHandle(node)) {
    if (matchedStart) {
      removeRange(start, anchor);
    }
    anchor.parentNode?.insertBefore(node, anchor);
    syncDelegatedRoots(anchor);
  }
}

export function dynamicComponent<P extends object>(
  anchor: Node,
  getComp: () => ComponentFn<P> | null | undefined,
  props: P,
  slots: SlotsMap = {},
  refObj?: { current: unknown } | ((el: unknown) => void) | null
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }

  const parentOwner = getOwner();
  let activeComp: ComponentFn<P> | null | undefined = undefined;
  let activeOwner: Owner | null = null;
  let outroRange: { start: Comment; end: Comment; owner: Owner } | null = null;
  let isInitialHydrate = matchedStart !== null;

  const disposeImmediate = (): void => {
    if (outroRange) {
      disposeOwner(outroRange.owner);
      removeInclusiveRange(outroRange.start, outroRange.end);
      outroRange = null;
    }
    if (activeOwner) {
      const toDispose = activeOwner;
      activeOwner = null;
      disposeOwner(toDispose);
    }
    removeRange(start, anchor);
  };

  const disposeCurrent = (): void => {
    if (!activeOwner) {
      removeRange(start, anchor);
      return;
    }
    const prevOwner = activeOwner;
    activeOwner = null;
    if (!hasBlockOutros(prevOwner)) {
      disposeOwner(prevOwner);
      removeRange(start, anchor);
      return;
    }
    if (outroRange) {
      disposeOwner(outroRange.owner);
      removeInclusiveRange(outroRange.start, outroRange.end);
      outroRange = null;
    }
    const outStart = document.createComment('');
    const outEnd = document.createComment('');
    const parent = start.parentNode;
    if (parent) {
      parent.insertBefore(outStart, start.nextSibling);
      parent.insertBefore(outEnd, anchor);
    }
    const currentRange = { start: outStart, end: outEnd, owner: prevOwner };
    outroRange = currentRange;
    void runBlockOutros(prevOwner).then(() => {
      disposeOwner(prevOwner);
      removeInclusiveRange(outStart, outEnd);
      if (outroRange === currentRange) outroRange = null;
    });
  };

  onCleanup(disposeImmediate);

  effect(() => {
    const nextComp = getComp();
    if (!isInitialHydrate && nextComp === activeComp) return;

    untrack(() => {
      if (isInitialHydrate) {
        isInitialHydrate = false;
        activeComp = nextComp;
        if (typeof nextComp === 'function') {
          const compOwner = createOwner(parentOwner, false);
          attachTransitionOwner(parentOwner, compOwner);
          activeOwner = compOwner;
          const node = withHydrationScope(start, anchor, () =>
            runWithOwner(compOwner, () =>
              withDevComponent(nextComp.name, () => nextComp(props, slots), nextComp)
            )
          );
          if (refObj) {
            const target = resolveRefTarget(node);
            runWithOwner(compOwner, () => attachRef(target, refObj));
          }
          if (!isHydrateHandle(node)) {
            removeRange(start, anchor);
            anchor.parentNode?.insertBefore(node, anchor);
          }
        } else {
          removeRange(start, anchor);
        }
        return;
      }

      disposeCurrent();
      activeComp = nextComp;
      if (typeof nextComp === 'function') {
        const compOwner = createOwner(parentOwner, false);
        attachTransitionOwner(parentOwner, compOwner);
        activeOwner = compOwner;
        const node = runWithOwner(compOwner, () =>
          withDevComponent(nextComp.name, () => nextComp(props, slots), nextComp)
        );
        if (refObj) {
          const target = resolveRefTarget(node);
          runWithOwner(compOwner, () => attachRef(target, refObj));
        }
        anchor.parentNode?.insertBefore(node, anchor);
        syncDelegatedRoots(anchor);
      }
    });
  });
}

export function renderSlot(
  anchor: Node,
  slots: SlotsMap | undefined,
  name = 'default',
  fallbackFn?: SlotFn | null
): void {
  const slotFn = slots?.[name] ?? fallbackFn;
  if (!slotFn) return;
  if (isHydrating()) {
    const matchedStart = findMatchingOpenMarker(anchor);
    if (matchedStart) {
      const node = withHydrationScope(matchedStart, anchor, slotFn);
      if (!isHydrateHandle(node)) {
        removeRange(matchedStart, anchor);
        anchor.parentNode?.insertBefore(node, anchor);
      }
      return;
    }
  }
  const node = slotFn();
  anchor.parentNode?.insertBefore(node, anchor);
}

export function errorBoundary(
  anchor: Node,
  renderBody: () => Node,
  renderFallback?:
    | ((err: unknown, reset: () => void) => unknown)
    | Node
    | string
    | number
    | boolean
    | null,
  onErrorCb?: ((err: unknown, reset: () => void) => void) | null
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }

  const parentOwner = getOwner();
  let activeOwner: Owner | null = null;
  let initialMatchedStart = matchedStart;

  const clearCurrent = (): void => {
    if (activeOwner) {
      const toDispose = activeOwner;
      activeOwner = null;
      disposeOwner(toDispose);
    }
    removeRange(start, anchor);
  };

  onCleanup(clearCurrent);

  const mountBody = (): void => {
    const hydrateStart = initialMatchedStart;
    initialMatchedStart = null;

    if (!hydrateStart) {
      clearCurrent();
    } else if ((hydrateStart as Comment).data === '[!b') {
      // Server caught an error inside boundary; wipe SSR fallback before running live body/fallback
      removeRange(start, anchor);
    }

    const bodyOwner = createOwner(parentOwner, false);
    attachTransitionOwner(parentOwner, bodyOwner);
    activeOwner = bodyOwner;
    let handledError = false;

    const showFallback = (err: unknown): void => {
      if (handledError) return;
      handledError = true;
      clearCurrent();
      if (onErrorCb) {
        try {
          onErrorCb(err, mountBody);
        } catch {
          // ignore observer callback failures
        }
      }
      if (renderFallback !== null && renderFallback !== undefined) {
        const fbOwner = createOwner(parentOwner, false);
        attachTransitionOwner(parentOwner, fbOwner);
        activeOwner = fbOwner;
        const fbResult =
          typeof renderFallback === 'function'
            ? runWithOwner(fbOwner, () => renderFallback(err, mountBody))
            : renderFallback;
        if (fbResult instanceof Node) {
          anchor.parentNode?.insertBefore(fbResult, anchor);
        } else if (fbResult !== null && fbResult !== undefined) {
          anchor.parentNode?.insertBefore(
            document.createTextNode(String(fbResult)),
            anchor
          );
        }
      }
    };

    try {
      const runBody = () => {
        onError(showFallback);
        return renderBody();
      };
      const node =
        hydrateStart && (hydrateStart as Comment).data !== '[!b'
          ? withHydrationScope(start, anchor, () => runWithOwner(bodyOwner, runBody))
          : runWithOwner(bodyOwner, runBody);

      if (!handledError && !isHydrateHandle(node)) {
        if (hydrateStart) removeRange(start, anchor);
        anchor.parentNode?.insertBefore(node, anchor);
      }
    } catch (err) {
      showFallback(err);
    }
  };

  mountBody();
}

export type PortalTarget =
  | string
  | Element
  | DocumentFragment
  | { current: Element | null }
  | null
  | undefined;

function resolvePortalContainer(target: PortalTarget): Node | null {
  if (typeof document === 'undefined') return null;
  if (target === null || target === undefined) {
    return document.body ?? null;
  }
  if (typeof target === 'string') {
    const trimmed = target.trim();
    if (!trimmed) return document.body ?? null;
    try {
      return document.querySelector(trimmed);
    } catch {
      return null;
    }
  }
  if (target instanceof Node) {
    return target;
  }
  if (typeof target === 'object' && 'current' in target) {
    return target.current ?? null;
  }
  return document.body ?? null;
}

export function portal(
  anchor: Node,
  getTarget: () => PortalTarget,
  renderBody: () => Node,
  getDisabled?: () => boolean
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const inlineStart = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(inlineStart, anchor);
  }

  const parentOwner = getOwner();
  let activeOwner: Owner | null = null;
  let portalStart: Comment | null = null;
  let portalEnd: Comment | null = null;
  let retryScheduled = false;
  let disposed = false;
  let mountedMode: 'none' | 'inline' | 'portal' = 'none';
  let mountedContainer: Node | null = null;

  const disposeMounted = (waitOutro = false): void => {
    const prevOwner = activeOwner;
    activeOwner = null;

    if (mountedMode === 'inline') {
      mountedMode = 'none';
      mountedContainer = null;
      if (prevOwner && waitOutro && hasBlockOutros(prevOwner)) {
        const outStart = document.createComment('');
        const outEnd = document.createComment('');
        inlineStart.parentNode?.insertBefore(outStart, inlineStart.nextSibling);
        inlineStart.parentNode?.insertBefore(outEnd, anchor);
        void runBlockOutros(prevOwner).then(() => {
          disposeOwner(prevOwner);
          removeInclusiveRange(outStart, outEnd);
        });
      } else {
        if (prevOwner) disposeOwner(prevOwner);
        removeRange(inlineStart, anchor);
      }
      return;
    }

    if (mountedMode === 'portal' && portalStart && portalEnd) {
      const pStart = portalStart;
      const pEnd = portalEnd;
      portalStart = null;
      portalEnd = null;
      mountedMode = 'none';
      mountedContainer = null;
      if (prevOwner && waitOutro && hasBlockOutros(prevOwner)) {
        void runBlockOutros(prevOwner).then(() => {
          disposeOwner(prevOwner);
          removeInclusiveRange(pStart, pEnd);
        });
      } else {
        if (prevOwner) disposeOwner(prevOwner);
        removeInclusiveRange(pStart, pEnd);
      }
      return;
    }

    if (prevOwner) disposeOwner(prevOwner);
  };

  const mountContent = (disabled: boolean, rawTarget: PortalTarget): void => {
    if (disposed) return;

    if (disabled) {
      if (mountedMode === 'inline') return;
      disposeMounted(true);
      const bodyOwner = createOwner(parentOwner, false);
      attachTransitionOwner(parentOwner, bodyOwner);
      activeOwner = bodyOwner;
      mountedMode = 'inline';
      const node = runWithOwner(bodyOwner, renderBody);
      anchor.parentNode?.insertBefore(node, anchor);
      return;
    }

    const container = resolvePortalContainer(rawTarget);
    if (!container) {
      if (
        !retryScheduled &&
        rawTarget !== null &&
        rawTarget !== undefined &&
        (typeof rawTarget === 'string' || (typeof rawTarget === 'object' && 'current' in rawTarget))
      ) {
        retryScheduled = true;
        queueMicrotask(() => {
          retryScheduled = false;
          if (!disposed && mountedMode === 'none') {
            mountContent(false, getTarget());
          }
        });
      }
      disposeMounted(false);
      return;
    }

    if (mountedMode === 'portal' && mountedContainer === container) return;
    disposeMounted(true);

    const pStart = document.createComment('');
    const pEnd = document.createComment('');
    container.appendChild(pStart);
    container.appendChild(pEnd);
    portalStart = pStart;
    portalEnd = pEnd;
    mountedMode = 'portal';
    mountedContainer = container;

    const bodyOwner = createOwner(parentOwner, false);
    attachTransitionOwner(parentOwner, bodyOwner);
    activeOwner = bodyOwner;
    const node = runWithOwner(bodyOwner, renderBody);
    container.insertBefore(node, pEnd);
    syncDelegatedRoots(container);
  };

  onCleanup(() => {
    disposed = true;
    disposeMounted(false);
  });

  if (matchedStart) {
    // Hydrated inline fallback HTML before client relocates portal content
    removeRange(inlineStart, anchor);
  }

  effect(() => {
    const rawTarget = getTarget();
    const disabled = getDisabled ? Boolean(getDisabled()) : false;
    untrack(() => {
      mountContent(disabled, rawTarget);
    });
  });
}

export function bindableProp<T>(
  props: Record<string, unknown>,
  key: string,
  getDefault?: () => T
): Signal<T> {
  const desc = Object.getOwnPropertyDescriptor(props, key);
  if (desc?.set) {
    const read = (): T => {
      const ext = props[key] as T | undefined;
      return ext !== undefined ? ext : getDefault ? getDefault() : (undefined as T);
    };
    return {
      get: read,
      peek: () => untrack(read),
      set(v: T): void {
        desc.set!.call(props, v);
      },
      update(fn: (prev: T) => T): void {
        desc.set!.call(props, fn(untrack(read)));
      },
    };
  }

  const local = signal<T | undefined>(undefined);
  let hasOverride = false;
  let lastExt = untrack(() => props[key] as T | undefined);
  const read = (): T => {
    const ext = props[key] as T | undefined;
    const overrideVal = local.get();
    if (!Object.is(ext, lastExt)) {
      lastExt = ext;
      hasOverride = false;
    }
    if (hasOverride) return overrideVal as T;
    return ext !== undefined ? ext : getDefault ? getDefault() : (undefined as T);
  };

  return {
    get: read,
    peek: () => untrack(read),
    set(v: T): void {
      hasOverride = true;
      local.set(v);
    },
    update(fn: (prev: T) => T): void {
      const next = fn(untrack(read));
      hasOverride = true;
      local.set(next);
    },
  };
}
