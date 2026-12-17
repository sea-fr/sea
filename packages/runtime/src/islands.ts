import type { ComponentFn } from '@sea/dom';
import { hydrate } from './hydrate';
import { mount, type MountedApp } from './mount';

export type IslandHydrationStrategy =
  | 'load'
  | 'idle'
  | 'visible'
  | 'media'
  | 'interaction'
  | 'only';

export type IslandModule<P extends object = Record<string, unknown>> = {
  readonly default: ComponentFn<P>;
};

export type IslandLoader<P extends object = Record<string, unknown>> = () => Promise<
  IslandModule<P> | ComponentFn<P>
>;

export type IslandRegistryEntry<P extends object = Record<string, unknown>> =
  | ComponentFn<P>
  | IslandLoader<P>
  | { readonly __seaIslandLoader: true; readonly load: IslandLoader<P> };

export type IslandRegistry = Record<string, IslandRegistryEntry<any>>;

export interface HydrateIslandEvent {
  readonly name: string;
  readonly element: Element;
  readonly strategy: IslandHydrationStrategy;
  readonly priority?: string;
}

export interface HydrateIslandsStats {
  readonly total: number;
  readonly hydrated: number;
  readonly pending: number;
  readonly queued: number;
}

export interface HydrateIslandsOptions {
  readonly islands: IslandRegistry;
  readonly root?: Document | Element;
  readonly selector?: string;
  readonly rootMargin?: string;
  readonly idleTimeoutMs?: number;
  /** Time slice budget in ms before yielding back to main thread on large pages (defaults to 12ms; 0 disables yielding). */
  readonly frameBudgetMs?: number;
  /** Maximum concurrent island hydration/loader tasks (defaults to 6). */
  readonly concurrency?: number;
  /** Default DOM events that trigger `client:interaction` islands. */
  readonly interactionEvents?: readonly string[];
  /** Observe newly streamed/inserted `<sea-island>` nodes via MutationObserver & __SEA_SWAP__ hook (defaults to true). */
  readonly observeMutations?: boolean;
  /** Only hydrate islands whose names are included in this list (if specified). */
  readonly include?: readonly string[];
  /** Skip islands whose names are excluded in this list. */
  readonly exclude?: readonly string[];
  readonly onHydrate?: (event: HydrateIslandEvent) => void;
  readonly onError?: (err: unknown, element: Element) => void;
}

export interface HydrateIslandsHandle {
  readonly count: number;
  readonly hydrated: ReadonlySet<Element>;
  stats(): HydrateIslandsStats;
  refresh(targetRoot?: Document | Element): number;
  hydrateByName(name: string): Promise<void>;
  hydrateAll(): Promise<void>;
  destroy(): void;
}

const REQUEST_IDLE =
  typeof globalThis.requestIdleCallback === 'function'
    ? globalThis.requestIdleCallback.bind(globalThis)
    : (cb: () => void, opts?: { timeout?: number }): number =>
        Number(globalThis.setTimeout(cb, Math.min(opts?.timeout ?? 50, 50)));

const CANCEL_IDLE =
  typeof globalThis.cancelIdleCallback === 'function'
    ? globalThis.cancelIdleCallback.bind(globalThis)
    : (id: number): void => {
        globalThis.clearTimeout(id);
      };

const DEFAULT_INTERACTION_EVENTS = [
  'pointerdown',
  'click',
  'keydown',
  'focusin',
  'touchstart',
] as const;

const ISLAND_NOTIFY_LISTENERS_KEY = Symbol.for('@sea/runtime.islandNotifyListeners');

function registerGlobalIslandNotify(cb: (container: Node) => void): () => void {
  const g = globalThis as Record<symbol | string, unknown>;
  let listeners = g[ISLAND_NOTIFY_LISTENERS_KEY] as Set<(container: Node) => void> | undefined;
  if (!listeners) {
    listeners = new Set();
    g[ISLAND_NOTIFY_LISTENERS_KEY] = listeners;
  }
  listeners.add(cb);

  if (typeof window !== 'undefined') {
    const win = window as unknown as Record<string, unknown>;
    if (!win.__SEA_ISLANDS_NOTIFY__) {
      win.__SEA_ISLANDS_NOTIFY__ = (container: Node) => {
        const currentListeners = g[ISLAND_NOTIFY_LISTENERS_KEY] as
          | Set<(c: Node) => void>
          | undefined;
        if (!currentListeners) return;
        for (const fn of currentListeners) {
          try {
            fn(container);
          } catch {
            // ignore observer errors
          }
        }
      };
    }
  }

  return () => {
    listeners?.delete(cb);
  };
}

/**
 * Declares a lazy-loaded Island component entry for `@sea/runtime/islands`.
 * Example: `hydrateIslands({ islands: { Counter: island(() => import('./Counter.sea')) } })`.
 */
export function island<P extends object = Record<string, unknown>>(
  loader: IslandLoader<P>
): { readonly __seaIslandLoader: true; readonly load: IslandLoader<P> } {
  return { __seaIslandLoader: true, load: loader };
}

export function parseIslandProps(el: Element): Record<string, unknown> {
  const raw = el.getAttribute('data-sea-props');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function resolvePriorityWeight(el: Element): number {
  const raw = el.getAttribute('data-sea-priority');
  if (!raw || raw === 'normal') return 100;
  if (raw === 'high') return 0;
  if (raw === 'low') return 200;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? 100 - parsed : 100;
}

async function resolveIslandComponent<P extends object>(
  entry: IslandRegistryEntry<P>
): Promise<ComponentFn<P>> {
  if (typeof entry === 'object' && entry !== null && '__seaIslandLoader' in entry) {
    const mod = await entry.load();
    return typeof mod === 'function' ? mod : mod.default;
  }
  if (typeof entry === 'function') {
    if (entry.length === 0 && entry.constructor?.name === 'AsyncFunction') {
      const mod = await (entry as IslandLoader<P>)();
      return typeof mod === 'function' ? mod : mod.default;
    }
    return entry as ComponentFn<P>;
  }
  throw new Error('Invalid Sea island registry entry.');
}

async function resolveEntrySafe<P extends object>(
  entry: IslandRegistryEntry<P>,
  cache?: Map<unknown, Promise<ComponentFn<any>>>
): Promise<ComponentFn<P>> {
  const cacheKey: unknown =
    typeof entry === 'object' && entry !== null && '__seaIslandLoader' in entry
      ? entry.load
      : entry;
  const cached = cache?.get(cacheKey);
  if (cached) {
    return cached as Promise<ComponentFn<P>>;
  }

  const resolvePromise = (async () => {
    if (typeof entry === 'object' && entry !== null && '__seaIslandLoader' in entry) {
      const mod = await entry.load();
      return typeof mod === 'function' ? mod : mod.default;
    }
    const maybeResult = entry as unknown;
    if (typeof maybeResult === 'function') {
      const fnStr = Function.prototype.toString.call(maybeResult);
      if (/\bimport\s*\(/.test(fnStr)) {
        const mod = await (maybeResult as IslandLoader<P>)();
        return typeof mod === 'function' ? mod : mod.default;
      }
    }
    return resolveIslandComponent(entry);
  })();

  if (cache) {
    cache.set(cacheKey, resolvePromise);
    resolvePromise.catch(() => {
      // Clear failed loader from cache so retries can succeed
      if (cache.get(cacheKey) === resolvePromise) {
        cache.delete(cacheKey);
      }
    });
  }

  return resolvePromise;
}

/**
 * Hydrates (or client-mounts for `client:only`) a single `<sea-island>` element.
 */
export async function hydrateIsland<P extends object = Record<string, unknown>>(
  el: Element,
  entry: IslandRegistryEntry<P>,
  propsOverride?: P,
  loaderCache?: Map<unknown, Promise<ComponentFn<any>>>
): Promise<MountedApp | null> {
  if (el.getAttribute('data-sea-hydrated') === '1') {
    return null;
  }
  el.setAttribute('data-sea-hydrated', 'pending');

  try {
    const Component = await resolveEntrySafe(entry, loaderCache);
    const props = (propsOverride ?? parseIslandProps(el)) as P;
    const strategy = (el.getAttribute('data-sea-hydrate') ?? 'load') as IslandHydrationStrategy;

    let app: MountedApp;
    if (strategy === 'only') {
      el.innerHTML = '';
      app = mount(Component, el, props);
    } else {
      const first = el.firstChild;
      const last = el.lastChild;
      if (
        first &&
        last &&
        first !== last &&
        first.nodeType === 8 &&
        last.nodeType === 8 &&
        (first as Comment).data === '[' &&
        (last as Comment).data === ']'
      ) {
        // Check that `first` closes at `last` (single outer wrapper from parent ssrComponent)
        let depth = 0;
        let curr: Node | null = first;
        let closesAtLast = false;
        while (curr) {
          if (curr.nodeType === 8) {
            const d = (curr as Comment).data;
            if (
              d === '[' ||
              d === '[!b' ||
              d.startsWith('sea-defer:') ||
              d.startsWith('sea-defer-done:') ||
              d.startsWith('sea-boundary:')
            ) {
              depth++;
            } else if (
              d === ']' ||
              d.startsWith('/sea-defer:') ||
              d.startsWith('/sea-defer-done:') ||
              d.startsWith('/sea-boundary:')
            ) {
              depth--;
              if (depth === 0) {
                closesAtLast = curr === last;
                break;
              }
            }
          }
          curr = curr.nextSibling;
        }
        if (closesAtLast) {
          el.removeChild(first);
          el.removeChild(last);
        }
      }
      app = hydrate(Component, el, props);
    }

    el.setAttribute('data-sea-hydrated', '1');
    return app;
  } catch (err) {
    el.removeAttribute('data-sea-hydrated');
    throw err;
  }
}

function getNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Discovers `<sea-island>` markers inside `root` (defaults to `document`) and schedules
 * prioritized, frame-budgeted selective hydration according to each island's `client:*` directive.
 * Automatically picks up lazily streamed `<sea-island>` chunks via DOM notifications / MutationObserver.
 */
export function hydrateIslands(options: HydrateIslandsOptions): HydrateIslandsHandle {
  const root: Document | Element | null =
    options.root ?? (typeof document !== 'undefined' ? document : null);

  if (!root) {
    return {
      count: 0,
      hydrated: new Set<Element>(),
      stats: () => ({ total: 0, hydrated: 0, pending: 0, queued: 0 }),
      refresh: () => 0,
      async hydrateByName() {},
      async hydrateAll() {},
      destroy() {},
    };
  }

  const selector = options.selector ?? 'sea-island[data-sea-island], [data-sea-island]';
  const includeSet = options.include ? new Set(options.include) : null;
  const excludeSet = options.exclude ? new Set(options.exclude) : null;
  const frameBudgetMs = options.frameBudgetMs ?? 12;
  const concurrency = Math.max(1, options.concurrency ?? 6);
  const loaderCache = new Map<unknown, Promise<ComponentFn<any>>>();

  const discoveredElements: Element[] = [];
  const discoveredSet = new WeakSet<Element>();
  const mountedApps: MountedApp[] = [];
  const hydratedSet = new Set<Element>();
  const cleanups: Array<() => void> = [];
  const pendingPromises = new Set<Promise<void>>();
  let destroyed = false;

  interface QueuedTask {
    readonly el: Element;
    readonly weight: number;
    readonly resolve: () => void;
    readonly reject: (err: unknown) => void;
  }

  const queue: QueuedTask[] = [];
  const queuedElements = new WeakSet<Element>();
  let activeCount = 0;
  let drainScheduled = false;
  let scanBatchDepth = 0;

  const shouldHandleIsland = (name: string): boolean => {
    if (!options.islands[name]) return false;
    if (includeSet && !includeSet.has(name)) return false;
    if (excludeSet && excludeSet.has(name)) return false;
    return true;
  };

  const runImmediate = (el: Element): Promise<void> => {
    if (destroyed || hydratedSet.has(el) || el.getAttribute('data-sea-hydrated') === '1') {
      return Promise.resolve();
    }
    const name = el.getAttribute('data-sea-island') ?? '';
    const entry = options.islands[name];
    if (!entry) {
      return Promise.resolve();
    }
    const strategy = (el.getAttribute('data-sea-hydrate') ?? 'load') as IslandHydrationStrategy;
    const priority = el.getAttribute('data-sea-priority') ?? undefined;

    const task = hydrateIsland(el, entry, undefined, loaderCache)
      .then((app) => {
        if (destroyed) {
          app?.unmount();
          return;
        }
        if (app) {
          mountedApps.push(app);
          hydratedSet.add(el);
          options.onHydrate?.({ name, element: el, strategy, priority });
        }
      })
      .catch((err) => {
        options.onError?.(err, el);
      })
      .finally(() => {
        pendingPromises.delete(task);
      });

    pendingPromises.add(task);
    return task;
  };

  const drainQueue = async (): Promise<void> => {
    if (drainScheduled || destroyed) return;
    drainScheduled = true;
    try {
      while (!destroyed && queue.length > 0 && activeCount < concurrency) {
        queue.sort((a, b) => a.weight - b.weight);
        const sliceStart = getNow();
        let yielded = false;

        while (!destroyed && queue.length > 0 && activeCount < concurrency) {
          const item = queue.shift()!;
          queuedElements.delete(item.el);
          activeCount++;

          void runImmediate(item.el)
            .then(item.resolve, item.reject)
            .finally(() => {
              activeCount--;
              if (!destroyed && queue.length > 0) {
                void drainQueue();
              }
            });

          if (frameBudgetMs > 0 && queue.length > 0 && getNow() - sliceStart >= frameBudgetMs) {
            await yieldFrame();
            yielded = true;
            break;
          }
        }

        if (!yielded && queue.length > 0 && activeCount >= concurrency) {
          // Worker completion .finally() will resume drainQueue() as soon as a slot frees
          break;
        }
      }
    } finally {
      drainScheduled = false;
      if (!destroyed && queue.length > 0 && activeCount < concurrency) {
        queueMicrotask(() => {
          void drainQueue();
        });
      }
    }
  };

  const activate = (el: Element): Promise<void> => {
    if (destroyed || hydratedSet.has(el) || el.getAttribute('data-sea-hydrated') === '1') {
      return Promise.resolve();
    }
    if (queuedElements.has(el)) {
      return Promise.resolve();
    }
    const name = el.getAttribute('data-sea-island') ?? '';
    if (!shouldHandleIsland(name)) {
      return Promise.resolve();
    }

    // Fast synchronous kickoff when under concurrency & budget, queued cleanly otherwise
    if (activeCount < concurrency && queue.length === 0 && frameBudgetMs <= 0) {
      return runImmediate(el);
    }

    return new Promise<void>((resolve, reject) => {
      queuedElements.add(el);
      queue.push({
        el,
        weight: resolvePriorityWeight(el),
        resolve,
        reject,
      });
      if (scanBatchDepth === 0) {
        void drainQueue();
      }
    });
  };

  let observer: IntersectionObserver | null = null;
  const visibleMap = new WeakMap<Element, boolean>();
  const observerTargetToHost = new WeakMap<Element, Element>();

  const registerElement = (el: Element): boolean => {
    if (destroyed || discoveredSet.has(el)) return false;
    const name = el.getAttribute('data-sea-island') ?? '';
    if (!shouldHandleIsland(name)) return false;

    discoveredSet.add(el);
    discoveredElements.push(el);

    const strategy = (el.getAttribute('data-sea-hydrate') ?? 'load') as IslandHydrationStrategy;

    if (strategy === 'load' || strategy === 'only') {
      void activate(el);
    } else if (strategy === 'idle') {
      const idleId = REQUEST_IDLE(
        () => {
          void activate(el);
        },
        { timeout: options.idleTimeoutMs ?? 200 }
      );
      cleanups.push(() => CANCEL_IDLE(idleId));
    } else if (strategy === 'media') {
      const mediaQuery = el.getAttribute('data-sea-media') ?? '';
      const matchMediaFn =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia.bind(window)
          : null;

      if (!mediaQuery || !matchMediaFn) {
        void activate(el);
      } else {
        const mql = matchMediaFn(mediaQuery);
        if (mql.matches) {
          void activate(el);
        } else {
          const onChange = (e: MediaQueryListEvent): void => {
            if (e.matches) {
              mql.removeEventListener?.('change', onChange);
              void activate(el);
            }
          };
          mql.addEventListener?.('change', onChange);
          cleanups.push(() => mql.removeEventListener?.('change', onChange));
        }
      }
    } else if (strategy === 'visible') {
      const IntersectionObs =
        typeof globalThis.IntersectionObserver === 'function'
          ? globalThis.IntersectionObserver
          : null;

      if (!IntersectionObs) {
        void activate(el);
      } else {
        if (!observer) {
          const margin =
            el.getAttribute('data-sea-margin') ?? options.rootMargin ?? '50px';
          observer = new IntersectionObs(
            (entries) => {
              for (const entry of entries) {
                if (entry.isIntersecting) {
                  const host = observerTargetToHost.get(entry.target) ?? entry.target;
                  observer?.unobserve(entry.target);
                  observerTargetToHost.delete(entry.target);
                  visibleMap.delete(host);
                  void activate(host);
                }
              }
            },
            { rootMargin: margin }
          );
        }
        // Elements with `display: contents` do not generate a layout box for IntersectionObserver in Chromium
        let observeTarget: Element = el;
        if (typeof globalThis.getComputedStyle === 'function' && globalThis.getComputedStyle(el).display === 'contents') {
          if (el.firstElementChild) {
            observeTarget = el.firstElementChild;
          } else if (el instanceof HTMLElement) {
            el.style.display = 'block';
          }
        }
        visibleMap.set(el, true);
        observerTargetToHost.set(observeTarget, el);
        observer.observe(observeTarget);
      }
    } else if (strategy === 'interaction') {
      const rawCustom = el.getAttribute('data-sea-on');
      const events = rawCustom
        ? rawCustom
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : (options.interactionEvents ?? DEFAULT_INTERACTION_EVENTS);

      const triggerOnce = (): void => {
        for (const evName of events) {
          el.removeEventListener(evName, triggerOnce, true);
        }
        void activate(el);
      };

      for (const evName of events) {
        el.addEventListener(evName, triggerOnce, { capture: true, passive: true });
      }
      cleanups.push(() => {
        for (const evName of events) {
          el.removeEventListener(evName, triggerOnce, true);
        }
      });
    }

    return true;
  };

  const scanContainer = (targetRoot: Document | Element): number => {
    if (destroyed) return 0;
    let added = 0;
    scanBatchDepth++;
    try {
      if (targetRoot instanceof Element && targetRoot.matches(selector)) {
        if (registerElement(targetRoot)) added++;
      }
      const found = targetRoot.querySelectorAll(selector);
      for (let i = 0; i < found.length; i++) {
        if (registerElement(found[i]!)) added++;
      }
    } finally {
      scanBatchDepth--;
      if (scanBatchDepth === 0 && queue.length > 0) {
        void drainQueue();
      }
    }
    return added;
  };

  scanContainer(root);

  if (options.observeMutations !== false) {
    const unsubNotify = registerGlobalIslandNotify((container) => {
      if (!destroyed && (container instanceof Element || container instanceof Document)) {
        scanContainer(container);
      }
    });
    cleanups.push(unsubNotify);

    if (typeof MutationObserver === 'function') {
      const targetNode =
        root instanceof Document ? root.body ?? root.documentElement : root;
      if (targetNode) {
        const mo = new MutationObserver((mutations) => {
          for (const m of mutations) {
            for (let i = 0; i < m.addedNodes.length; i++) {
              const node = m.addedNodes[i];
              if (node instanceof Element) {
                scanContainer(node);
              }
            }
          }
        });
        mo.observe(targetNode, { childList: true, subtree: true });
        cleanups.push(() => mo.disconnect());
      }
    }
  }

  if (observer) {
    cleanups.push(() => observer?.disconnect());
  }

  return {
    get count(): number {
      return discoveredElements.length;
    },
    hydrated: hydratedSet,
    stats(): HydrateIslandsStats {
      return {
        total: discoveredElements.length,
        hydrated: hydratedSet.size,
        pending: Math.max(0, discoveredElements.length - hydratedSet.size),
        queued: queue.length,
      };
    },
    refresh(targetRoot: Document | Element = root): number {
      return scanContainer(targetRoot);
    },
    async hydrateByName(name: string): Promise<void> {
      const targets = discoveredElements.filter(
        (el) => el.getAttribute('data-sea-island') === name
      );
      await Promise.all(targets.map((el) => activate(el)));
      await Promise.all(Array.from(pendingPromises));
    },
    async hydrateAll(): Promise<void> {
      await Promise.all(discoveredElements.map((el) => activate(el)));
      await Promise.all(Array.from(pendingPromises));
    },
    destroy(): void {
      destroyed = true;
      while (queue.length > 0) {
        const q = queue.shift()!;
        q.resolve();
      }
      for (const cleanupFn of cleanups) {
        try {
          cleanupFn();
        } catch {
          // ignore cleanup failures
        }
      }
      cleanups.length = 0;
      for (const app of mountedApps) {
        try {
          app.unmount();
        } catch {
          // ignore unmount failures
        }
      }
      mountedApps.length = 0;
      hydratedSet.clear();
      loaderCache.clear();
    },
  };
}
