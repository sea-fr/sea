import { effect, onCleanup, untrack } from '@sea/reactivity';
import { isBooleanAttribute, isSafeUrl } from '@sea/shared';
import { assertElementTarget, type SeaDevMeta } from './dev';

export interface EventModifiers {
  preventDefault?: boolean;
  prevent?: boolean;
  stopPropagation?: boolean;
  stop?: boolean;
  stopImmediate?: boolean;
  stopImmediatePropagation?: boolean;
  once?: boolean;
  capture?: boolean;
  passive?: boolean;
  self?: boolean;
  enter?: boolean;
  escape?: boolean;
  esc?: boolean;
  space?: boolean;
  tab?: boolean;
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  backspace?: boolean;
  delete?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
  cmd?: boolean;
}

export interface ActionReturn<P = unknown> {
  update?: (params: P) => void;
  destroy?: () => void;
}

export type ActionFn<T extends Element = Element, P = undefined> = (
  node: T,
  params: P
) => ActionReturn<P> | void;

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);
const classToggles = new WeakMap<Element, Set<string>>();
const styleToggles = new WeakMap<Element, Map<string, [string, boolean]>>();

function normalizeClass(value: unknown, out: string[] = []): string[] {
  if (!value) return out;
  if (typeof value === 'string') {
    for (const part of value.trim().split(/\s+/)) {
      if (part) out.push(part);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      normalizeClass(item, out);
    }
  } else if (typeof value === 'object') {
    for (const [key, active] of Object.entries(value as Record<string, unknown>)) {
      if (active) out.push(key);
    }
  }
  return out;
}

function formatStyleValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined || v === false || v === '') continue;
      const prop = k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      parts.push(`${prop}:${v}`);
    }
    return parts.join(';');
  }
  return String(value);
}

export function setAttr(
  el: Element,
  name: string,
  value: unknown,
  devMeta?: SeaDevMeta
): void {
  assertElementTarget(el, 'setAttr', name, devMeta);
  if (
    el.tagName &&
    el.tagName.includes('-') &&
    !name.startsWith('data-') &&
    !name.startsWith('aria-') &&
    name !== 'class' &&
    name !== 'style' &&
    name !== 'slot' &&
    ((typeof value === 'object' && value !== null) ||
      typeof value === 'function' ||
      (name in el && typeof value !== 'string'))
  ) {
    setProp(el, name, value);
    return;
  }
  if (name === 'class') {
    const tokens = normalizeClass(value);
    const activeToggles = classToggles.get(el);
    if (activeToggles) {
      for (const cls of activeToggles) {
        if (!tokens.includes(cls)) tokens.push(cls);
      }
    }
    if (tokens.length === 0) {
      el.removeAttribute('class');
    } else {
      const next = tokens.join(' ');
      if (el.getAttribute('class') !== next) {
        el.setAttribute('class', next);
      }
    }
    return;
  }
  if (name === 'style') {
    if (value === null || value === undefined || value === false) {
      el.removeAttribute('style');
    } else {
      const str = formatStyleValue(value);
      if (!str) {
        el.removeAttribute('style');
      } else if (el.getAttribute('style') !== str) {
        el.setAttribute('style', str);
      }
    }
    const activeStyles = styleToggles.get(el);
    const htmlStyle = (el as HTMLElement).style;
    if (activeStyles && htmlStyle) {
      for (const [prop, [val, important]] of activeStyles) {
        htmlStyle.setProperty(prop, val, important ? 'important' : '');
      }
    }
    return;
  }
  if (name.toLowerCase().startsWith('aria-')) {
    if (value === null || value === undefined) {
      el.removeAttribute(name);
      return;
    }
    if (typeof value === 'boolean') {
      const ariaBool = value ? 'true' : 'false';
      if (el.getAttribute(name) !== ariaBool) {
        el.setAttribute(name, ariaBool);
      }
      return;
    }
  }
  if (value === null || value === undefined || value === false) {
    el.removeAttribute(name);
    return;
  }
  if (value === true || isBooleanAttribute(name)) {
    if (value) {
      el.setAttribute(name, '');
    } else {
      el.removeAttribute(name);
    }
    return;
  }
  const str = String(value);
  if (URL_ATTRS.has(name.toLowerCase()) && !isSafeUrl(str)) {
    el.removeAttribute(name);
    return;
  }
  if (el.getAttribute(name) !== str) {
    el.setAttribute(name, str);
  }
}

export function setProp(el: Element, name: string, value: unknown): void {
  const record = el as unknown as Record<string, unknown>;
  if (name === 'value') {
    const next = value === null || value === undefined ? '' : String(value);
    if (record.value !== next) {
      record.value = next;
    }
    return;
  }
  if (name === 'checked' || name === 'selected' || name === 'muted' || name === 'indeterminate') {
    const next = Boolean(value);
    if (record[name] !== next) {
      record[name] = next;
    }
    return;
  }
  record[name] = value;
}

export function toggleClass(el: Element, className: string, active: unknown): void {
  const next = Boolean(active);
  let set = classToggles.get(el);
  if (next) {
    if (!set) {
      set = new Set();
      classToggles.set(el, set);
    }
    set.add(className);
  } else if (set) {
    set.delete(className);
  }
  if (el.classList.contains(className) !== next) {
    el.classList.toggle(className, next);
  }
}

export function setStyle(
  el: Element,
  property: string,
  value: unknown,
  important?: boolean
): void {
  const htmlEl = el as HTMLElement;
  if (!htmlEl.style) return;
  let map = styleToggles.get(el);
  if (value === null || value === undefined || value === false) {
    htmlEl.style.removeProperty(property);
    map?.delete(property);
  } else {
    const str = String(value);
    const imp = Boolean(important);
    htmlEl.style.setProperty(property, str, imp ? 'important' : '');
    if (!map) {
      map = new Map();
      styleToggles.set(el, map);
    }
    map.set(property, [str, imp]);
  }
}

const prevSpreads = new WeakMap<Element, Record<string, unknown>>();
const spreadCleanups = new WeakMap<Element, Map<string, () => void>>();

export function setSpread(
  el: Element,
  nextObj: Record<string, unknown> | null | undefined,
  devMeta?: SeaDevMeta
): void {
  assertElementTarget(el, 'setSpread', 'spread', devMeta);
  const next = nextObj ?? {};
  const prev = prevSpreads.get(el) ?? {};

  // Remove old keys missing in next
  for (const key of Object.keys(prev)) {
    if (!(key in next)) {
      if (key.startsWith('on')) {
        const cleanups = spreadCleanups.get(el);
        cleanups?.get(key)?.();
        cleanups?.delete(key);
      } else {
        setAttr(el, key, null, devMeta);
      }
    }
  }

  for (const key of Object.keys(next)) {
    const val = next[key];
    if (Object.is(prev[key], val)) continue;

    if (key.startsWith('on') && typeof val === 'function') {
      let cleanups = spreadCleanups.get(el);
      if (!cleanups) {
        cleanups = new Map();
        spreadCleanups.set(el, cleanups);
      }
      cleanups.get(key)?.();
      const eventName = key.slice(2).toLowerCase();
      const handler = val as EventListener;
      el.addEventListener(eventName, handler);
      const unlisten = () => el.removeEventListener(eventName, handler);
      cleanups.set(key, unlisten);
      onCleanup(unlisten);
    } else if (key === 'value' || key === 'checked' || key === 'selected') {
      setProp(el, key, val);
    } else {
      setAttr(el, key, val, devMeta);
    }
  }

  prevSpreads.set(el, { ...next });
}

const KEY_MOD_MAP: Array<[keyof EventModifiers, string]> = [
  ['enter', 'Enter'],
  ['escape', 'Escape'],
  ['esc', 'Escape'],
  ['space', ' '],
  ['tab', 'Tab'],
  ['up', 'ArrowUp'],
  ['down', 'ArrowDown'],
  ['left', 'ArrowLeft'],
  ['right', 'ArrowRight'],
  ['backspace', 'Backspace'],
  ['delete', 'Delete'],
];

const DELEGATED_KEY = Symbol.for('sea.delegated_handlers');
const ATTACHED_ROOTS = new WeakMap<EventTarget, Set<string>>();
const ACTIVE_DELEGATED_EVENTS = new Set<string>();

export const DELEGATABLE_EVENTS = new Set([
  'click',
  'dblclick',
  'mousedown',
  'mouseup',
  'keydown',
  'keyup',
  'keypress',
  'input',
  'change',
  'submit',
  'reset',
  'contextmenu',
  'pointerdown',
  'pointerup',
]);

function ensureDelegatedRoot(root: EventTarget, event: string): void {
  let events = ATTACHED_ROOTS.get(root);
  if (!events) {
    events = new Set();
    ATTACHED_ROOTS.set(root, events);
  }
  if (events.has(event)) return;
  events.add(event);

  root.addEventListener(
    event,
    (e: Event) => {
      const customE = e as Event & {
        __sea_delegated_handled?: Set<string>;
        __sea_stopped?: boolean;
      };
      if (!customE.__sea_delegated_handled) customE.__sea_delegated_handled = new Set();
      if (customE.__sea_delegated_handled.has(event)) return;
      customE.__sea_delegated_handled.add(event);

      const path = e.composedPath ? (e.composedPath() as EventTarget[]) : [];
      for (const node of path) {
        const handlers = (node as unknown as Record<symbol, Record<string, EventListener[]>>)[DELEGATED_KEY];
        if (handlers && handlers[event]) {
          for (const fn of [...handlers[event]]) {
            fn.call(node, e);
            if (e.cancelBubble || customE.__sea_stopped) return;
          }
        }
        if (!e.bubbles || e.cancelBubble || customE.__sea_stopped) return;
        if (node === root) break;
      }
    },
    { capture: true, passive: false }
  );
}

export function syncDelegatedRoots(target: Node | null | undefined): void {
  if (!target || ACTIVE_DELEGATED_EVENTS.size === 0) return;
  const root = target.getRootNode ? target.getRootNode() : target;
  const isInertDocument =
    root && root.nodeType === 9 && 'defaultView' in root && !(root as Document).defaultView;
  if (
    root &&
    !isInertDocument &&
    typeof (root as EventTarget).addEventListener === 'function' &&
    !(root.nodeType === 11 && !('host' in root))
  ) {
    for (const ev of ACTIVE_DELEGATED_EVENTS) {
      ensureDelegatedRoot(root as EventTarget, ev);
    }
  }
}

export function delegate(
  container: EventTarget,
  event: string,
  selector: string,
  handler: (e: Event, matched: Element) => void,
  options?: AddEventListenerOptions
): () => void {
  const listener: EventListener = (e) => {
    const path = e.composedPath ? (e.composedPath() as Element[]) : [];
    for (const node of path) {
      if (node instanceof Element && node.matches(selector)) {
        handler.call(node, e, node);
        if (e.cancelBubble) break;
      }
      if (node === container) break;
    }
  };
  container.addEventListener(event, listener, options);
  const cleanup = () => container.removeEventListener(event, listener, options);
  onCleanup(cleanup);
  return cleanup;
}

export function listen(
  el: EventTarget,
  event: string,
  handler: EventListener | null | undefined,
  modifiers?: EventModifiers,
  devMeta?: SeaDevMeta
): void {
  assertElementTarget(el, 'listen', devMeta?.attribute ?? `on:${event}`, devMeta);
  if (typeof handler !== 'function') return;

  const listener: EventListener = modifiers
    ? (e: Event) => {
        if (modifiers.self && e.target !== el) return;
        const ke = e as KeyboardEvent;
        if (modifiers.ctrl && !ke.ctrlKey) return;
        if (modifiers.shift && !ke.shiftKey) return;
        if (modifiers.alt && !ke.altKey) return;
        if ((modifiers.meta || modifiers.cmd) && !ke.metaKey) return;
        for (const [mod, expected] of KEY_MOD_MAP) {
          if (modifiers[mod] && ke.key !== expected) return;
        }
        if (modifiers.preventDefault || modifiers.prevent) e.preventDefault();
        if (modifiers.stopPropagation || modifiers.stop) {
          e.stopPropagation();
          (e as Event & { __sea_stopped?: boolean }).__sea_stopped = true;
        }
        if (modifiers.stopImmediate || modifiers.stopImmediatePropagation) {
          e.stopImmediatePropagation();
          (e as Event & { __sea_stopped?: boolean }).__sea_stopped = true;
        }
        handler.call(el, e);
      }
    : handler;

  const isDelegatable =
    DELEGATABLE_EVENTS.has(event) &&
    !modifiers?.capture &&
    !modifiers?.once &&
    typeof Element !== 'undefined' &&
    el instanceof Element;

  if (isDelegatable) {
    ACTIVE_DELEGATED_EVENTS.add(event);
    const ownerDoc = (el as Element).ownerDocument;
    const doc =
      (ownerDoc && (ownerDoc.defaultView || typeof document === 'undefined' ? ownerDoc : document)) ||
      (typeof document !== 'undefined' ? document : null);
    if (doc) ensureDelegatedRoot(doc, event);
    const root = (el as Node).getRootNode ? (el as Node).getRootNode() : null;
    if (
      root &&
      root !== doc &&
      typeof (root as EventTarget).addEventListener === 'function' &&
      !(root.nodeType === 11 && !('host' in root))
    ) {
      ensureDelegatedRoot(root as EventTarget, event);
    }

    const targetObj = el as unknown as Record<symbol, Record<string, EventListener[]>>;
    let handlers = targetObj[DELEGATED_KEY];
    if (!handlers) handlers = targetObj[DELEGATED_KEY] = {};
    if (!handlers[event]) handlers[event] = [];
    handlers[event].push(listener);

    onCleanup(() => {
      const store = targetObj[DELEGATED_KEY];
      const list = store?.[event];
      if (list) {
        const idx = list.indexOf(listener);
        if (idx !== -1) list.splice(idx, 1);
        if (list.length === 0 && store) delete store[event];
      }
    });
    return;
  }

  const opts: AddEventListenerOptions | undefined = modifiers
    ? {
        once: modifiers.once,
        capture: modifiers.capture,
        passive: modifiers.passive,
      }
    : undefined;

  el.addEventListener(event, listener, opts);
  onCleanup(() => {
    el.removeEventListener(event, listener, opts);
  });
}

export function attachRef<T>(
  target: T,
  refObj: { current: T | null } | ((el: T | null) => void) | null | undefined
): void {
  if (!refObj) return;
  if (typeof refObj === 'function') {
    refObj(target);
    onCleanup(() => refObj(null));
    return;
  }
  refObj.current = target;
  onCleanup(() => {
    if (refObj.current === target) {
      refObj.current = null;
    }
  });
}

export function bindValue(
  el: Element,
  get: () => unknown,
  set: (value: unknown) => void,
  devMeta?: SeaDevMeta
): void {
  assertElementTarget(el, 'bindValue', devMeta?.attribute ?? 'bind:value', devMeta);
  const input = el as HTMLInputElement;
  const isSelect = el.tagName === 'SELECT';
  const isMultiSelect = isSelect && (el as HTMLSelectElement).multiple;
  const isNumeric = el.tagName === 'INPUT' && (input.type === 'number' || input.type === 'range');

  effect(() => {
    const val = get();
    if (isMultiSelect) {
      const selectedSet = new Set(Array.isArray(val) ? val.map(String) : []);
      const options = (el as HTMLSelectElement).options;
      for (let i = 0; i < options.length; i++) {
        const opt = options[i]!;
        const shouldSelect = selectedSet.has(opt.value);
        if (opt.selected !== shouldSelect) {
          opt.selected = shouldSelect;
        }
      }
    } else {
      const next = val === null || val === undefined ? '' : String(val);
      if (input.value !== next) {
        input.value = next;
      }
    }
  });

  const handleUpdate = (): void => {
    if (isMultiSelect) {
      const selected: string[] = [];
      const options = (el as HTMLSelectElement).options;
      for (let i = 0; i < options.length; i++) {
        if (options[i]!.selected) selected.push(options[i]!.value);
      }
      set(selected);
    } else if (isNumeric) {
      set(input.value === '' ? null : Number(input.value));
    } else {
      set(input.value);
    }
  };

  if (!isSelect) {
    listen(el, 'input', handleUpdate, undefined, devMeta);
  }
  listen(el, 'change', handleUpdate, undefined, devMeta);
}

export function bindChecked(
  el: Element,
  get: () => unknown,
  set: (value: boolean) => void
): void {
  const input = el as HTMLInputElement;
  effect(() => {
    const next = Boolean(get());
    if (input.checked !== next) {
      input.checked = next;
    }
  });
  listen(el, 'change', () => {
    set(Boolean(input.checked));
  });
}

export function bindGroup(
  el: Element,
  get: () => unknown,
  set: (value: unknown) => void
): void {
  const input = el as HTMLInputElement;
  const isRadio = input.type === 'radio';

  effect(() => {
    const group = get();
    const optVal = input.value;
    const next = isRadio
      ? Object.is(group, optVal)
      : Array.isArray(group) && group.includes(optVal);
    if (input.checked !== next) {
      input.checked = next;
    }
  });

  listen(el, 'change', () => {
    const optVal = input.value;
    if (isRadio) {
      if (input.checked) set(optVal);
    } else {
      const cur = untrack(get);
      const arr = Array.isArray(cur) ? cur : [];
      if (input.checked) {
        if (!arr.includes(optVal)) set([...arr, optVal]);
      } else {
        set(arr.filter((v) => !Object.is(v, optVal)));
      }
    }
  });
}

export function bindProp(
  el: Element,
  prop: string,
  get: () => unknown,
  set: (value: unknown) => void
): void {
  const record = el as unknown as Record<string, unknown>;
  effect(() => {
    const next = get();
    if (!Object.is(record[prop], next)) {
      record[prop] = next;
    }
  });
  const evName = prop === 'open' ? 'toggle' : 'change';
  listen(el, evName, () => {
    set(record[prop]);
  });
}

export function bindSize(
  el: Element,
  prop: string,
  set: (value: number) => void
): void {
  const readSize = (): void => {
    const val = (el as unknown as Record<string, unknown>)[prop];
    set(typeof val === 'number' ? val : 0);
  };
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(readSize);
    ro.observe(el);
    onCleanup(() => ro?.disconnect());
  }
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  queueMicrotask(() => {
    if (!disposed) readSize();
  });
}

export function useAction<T extends Element, P = undefined>(
  el: T,
  action: ActionFn<T, P> | null | undefined,
  getParams?: () => P
): void {
  if (typeof action !== 'function') return;
  const res = untrack(() => action(el, (getParams ? getParams() : undefined) as P));
  if (getParams && res && typeof res.update === 'function') {
    let initialized = false;
    effect(() => {
      const next = getParams();
      if (!initialized) {
        initialized = true;
        return;
      }
      res.update!(next);
    });
  }
  if (res && typeof res.destroy === 'function') {
    onCleanup(() => res.destroy!());
  }
}

export function restProps(
  props: Record<string, unknown>,
  excluded: string[]
): Record<string, unknown> {
  const skip = new Set(excluded);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (skip.has(key)) continue;
    const desc = Object.getOwnPropertyDescriptor(props, key);
    if (desc) {
      Object.defineProperty(out, key, desc);
    }
  }
  return out;
}

export function mergeProps(
  ...sources: Array<Record<string, unknown> | (() => Record<string, unknown> | null | undefined)>
): Record<string, unknown> {
  const resolve = (
    src: Record<string, unknown> | (() => Record<string, unknown> | null | undefined)
  ): Record<string, unknown> | null | undefined => (typeof src === 'function' ? src() : src);

  const findLatest = (
    key: string | symbol
  ): { obj: Record<string, unknown>; desc: PropertyDescriptor } | null => {
    for (let i = sources.length - 1; i >= 0; i--) {
      const obj = resolve(sources[i]!);
      if (obj && key in obj) {
        const desc = Object.getOwnPropertyDescriptor(obj, key);
        if (desc) return { obj, desc };
      }
    }
    return null;
  };

  return new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      const hit = findLatest(key);
      return hit ? Reflect.get(hit.obj, key) : undefined;
    },
    set(_target, key, value) {
      const hit = findLatest(key);
      if (hit) {
        return Reflect.set(hit.obj, key, value);
      }
      return false;
    },
    has(_target, key) {
      return findLatest(key) !== null;
    },
    ownKeys() {
      const keys = new Set<string | symbol>();
      for (const src of sources) {
        const obj = resolve(src);
        if (!obj) continue;
        for (const k of Reflect.ownKeys(obj)) {
          keys.add(k);
        }
      }
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(_target, key) {
      const hit = findLatest(key);
      if (!hit) return undefined;
      return {
        enumerable: hit.desc.enumerable ?? true,
        configurable: true,
        get: () => Reflect.get(hit.obj, key),
        ...(hit.desc.set
          ? { set: (val: unknown) => Reflect.set(hit.obj, key, val) }
          : {}),
      };
    },
  });
}
