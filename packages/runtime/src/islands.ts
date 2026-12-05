import type { ComponentFn } from '@sea/dom';
import { hydrate } from './hydrate';
import { mount, type MountedApp } from './mount';

export type IslandHydrationStrategy = 'load' | 'idle' | 'visible' | 'media' | 'only';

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
}

export interface HydrateIslandsOptions {
  readonly islands: IslandRegistry;
  readonly root?: Document | Element;
  readonly selector?: string;
  readonly rootMargin?: string;
  readonly idleTimeoutMs?: number;
  readonly onHydrate?: (event: HydrateIslandEvent) => void;
  readonly onError?: (err: unknown, element: Element) => void;
}

export interface HydrateIslandsHandle {
  readonly count: number;
  readonly hydrated: ReadonlySet<Element>;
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

async function resolveIslandComponent<P extends object>(
  entry: IslandRegistryEntry<P>
): Promise<ComponentFn<P>> {
  if (typeof entry === 'object' && entry !== null && '__seaIslandLoader' in entry) {
    const mod = await entry.load();
    return typeof mod === 'function' ? mod : mod.default;
  }
  if (typeof entry === 'function') {
    // Distinguish synchronous ComponentFn from zero-arg dynamic import loader if async
    if (entry.length === 0 && entry.constructor?.name === 'AsyncFunction') {
      const mod = await (entry as IslandLoader<P>)();
      return typeof mod === 'function' ? mod : mod.default;
    }
    return entry as ComponentFn<P>;
  }
  throw new Error('Invalid Sea island registry entry.');
}

async function resolveEntrySafe<P extends object>(
  entry: IslandRegistryEntry<P>
): Promise<ComponentFn<P>> {
  if (typeof entry === 'object' && entry !== null && '__seaIslandLoader' in entry) {
    const mod = await entry.load();
    return typeof mod === 'function' ? mod : mod.default;
  }
  const maybeResult = entry as unknown;
  // Support direct async loader `() => import('./X.sea')` alongside synchronous ComponentFn:
  // If user passed an explicit wrapper via `island(...)`, it hits above branch.
  // If `typeof entry === 'function'`: check if it is `function X(props, slots)` (sync component)
  // vs `() => import(...)`. Notice compiled Sea components have `($$props = {}, $$slots = {})`,
  // whose `.toString()` doesn't return a Promise unless explicitly an import loader.
  if (typeof maybeResult === 'function') {
    const fnStr = Function.prototype.toString.call(maybeResult);
    if (/\bimport\s*\(/.test(fnStr)) {
      const mod = await (maybeResult as IslandLoader<P>)();
      return typeof mod === 'function' ? mod : mod.default;
    }
  }
  return resolveIslandComponent(entry);
}

/**
 * Hydrates (or client-mounts for `client:only`) a single `<sea-island>` element.
 */
export async function hydrateIsland<P extends object = Record<string, unknown>>(
  el: Element,
  entry: IslandRegistryEntry<P>,
  propsOverride?: P
): Promise<MountedApp | null> {
  if (el.getAttribute('data-sea-hydrated') === '1') {
    return null;
  }
  el.setAttribute('data-sea-hydrated', 'pending');

  try {
    const Component = await resolveEntrySafe(entry);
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
            if (d === '[' || d === '[!b' || d.startsWith('sea-defer:')) depth++;
            else if (d === ']' || d.startsWith('/sea-defer:')) {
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

/**
 * Discovers `<sea-island>` markers inside `root` (defaults to `document`) and schedules
 * zero-shell selective hydration according to each island's `client:*` directive.
 */
export function hydrateIslands(options: HydrateIslandsOptions): HydrateIslandsHandle {
  const root: Document | Element | null =
    options.root ?? (typeof document !== 'undefined' ? document : null);

  if (!root) {
    return {
      count: 0,
      hydrated: new Set<Element>(),
      async hydrateAll() {},
      destroy() {},
    };
  }

  const selector = options.selector ?? 'sea-island[data-sea-island], [data-sea-island]';
  const elements = Array.from(root.querySelectorAll(selector));
  const mountedApps: MountedApp[] = [];
  const hydratedSet = new Set<Element>();
  const cleanups: Array<() => void> = [];
  const pendingPromises = new Set<Promise<void>>();
  let destroyed = false;

  const activate = (el: Element): Promise<void> => {
    if (destroyed || hydratedSet.has(el) || el.getAttribute('data-sea-hydrated') === '1') {
      return Promise.resolve();
    }
    const name = el.getAttribute('data-sea-island') ?? '';
    const entry = options.islands[name];
    if (!entry) {
      return Promise.resolve();
    }
    const strategy = (el.getAttribute('data-sea-hydrate') ?? 'load') as IslandHydrationStrategy;

    const task = hydrateIsland(el, entry)
      .then((app) => {
        if (destroyed) {
          app?.unmount();
          return;
        }
        if (app) {
          mountedApps.push(app);
          hydratedSet.add(el);
          options.onHydrate?.({ name, element: el, strategy });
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

  let observer: IntersectionObserver | null = null;
  const visibleMap = new WeakMap<Element, boolean>();

  for (const el of elements) {
    const name = el.getAttribute('data-sea-island') ?? '';
    if (!options.islands[name]) continue;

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
                  observer?.unobserve(entry.target);
                  visibleMap.delete(entry.target);
                  void activate(entry.target);
                }
              }
            },
            { rootMargin: margin }
          );
        }
        visibleMap.set(el, true);
        observer.observe(el);
      }
    }
  }

  if (observer) {
    cleanups.push(() => observer?.disconnect());
  }

  return {
    count: elements.length,
    hydrated: hydratedSet,
    async hydrateAll(): Promise<void> {
      await Promise.all(elements.map((el) => activate(el)));
      await Promise.all(Array.from(pendingPromises));
    },
    destroy(): void {
      destroyed = true;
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
    },
  };
}
