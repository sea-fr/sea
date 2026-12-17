import { batch, flushSync, getOwner, onCleanup, signal } from '@sea/reactivity';
import { isSafeUrl } from '@sea/shared';
import type { SeaComponent } from '@sea/types';
import { installAnchorInterceptor } from './anchor';
import { assertValidRouteManifest } from './contracts';
import { SeaRouterError } from './errors';
import {
  captureWindowScroll,
  createBrowserHistory,
  createMemoryHistory,
  ensureHistoryEntryKey,
  getHistoryEntryKey,
  restoreWindowScroll,
  scrollToHashTarget,
} from './history';
import { deserializeHydrationError } from './hydration';
import { normalizeRoutes } from './manifest';
import { buildPath, createRouteMatcher, parseLocation } from './matcher';
import { markRouterCancelled } from './ssr-bridge';
import type {
  ActionResultEnvelope,
  CompiledRouteRecord,
  CoreRouterOptions,
  FormMethod,
  GuardResult,
  HistoryAdapter,
  InvalidateFilter,
  KnownRoutePath,
  MatchedRoute,
  NavigateOptions,
  ResolvedRouteComponents,
  RouteComponentEntry,
  RouteErrorComponent,
  RouteErrorEntry,
  RouteGuard,
  RouteLoader,
  RouteLocation,
  RouteManifest,
  RouteModule,
  RouteParams,
  RouteQuery,
  Router,
  RouterOptions,
  ScrollBehaviorMode,
  ScrollPosition,
  ScrollRestoreOptions,
  SubmitOptions,
} from './types';

const MAX_REDIRECTS = 10;
const MAX_SCROLL_ENTRIES = 50;

const ROUTER_STATE_KEY = Symbol.for('@sea/router.runtimeContext');

interface GlobalRouterContextState {
  activeRouter: Router | null;
  routerStack: Router[];
}

function getRouterContextState(): GlobalRouterContextState {
  const g = globalThis as Record<symbol, unknown>;
  let state = g[ROUTER_STATE_KEY] as GlobalRouterContextState | undefined;
  if (!state) {
    state = { activeRouter: null, routerStack: [] };
    g[ROUTER_STATE_KEY] = state;
  }
  return state;
}

export function getActiveRouter(): Router | null {
  const state = getRouterContextState();
  if (state.routerStack.length > 0) {
    return state.routerStack[state.routerStack.length - 1] ?? null;
  }
  return state.activeRouter;
}

export function setActiveRouter(router: Router | null): void {
  getRouterContextState().activeRouter = router;
}

/**
 * Executes a callback with a specific router instance bound as the active router
 * on a synchronous call stack (useful for isolated tests and SSR requests).
 */
export function runWithRouter<T>(router: Router, fn: () => T): T {
  const state = getRouterContextState();
  state.routerStack.push(router);
  try {
    return fn();
  } finally {
    state.routerStack.pop();
  }
}

function requireActiveRouter(apiName: string): Router {
  const router = getActiveRouter();
  if (!router) {
    throw new SeaRouterError(
      'ROUTER_CONTEXT_MISSING',
      `${apiName}() was called without an active router. Create a router with createRouter() first.`
    );
  }
  return router;
}

function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function raceWithAbort<T>(value: T | Promise<T>, signal: AbortSignal): Promise<T> {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function') ||
    typeof (value as PromiseLike<T>).then !== 'function'
  ) {
    return signal.aborted ? Promise.reject(createAbortError()) : Promise.resolve(value);
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(value).then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

interface ModuleExportsMeta {
  readonly loader?: RouteLoader;
  readonly guard?: RouteGuard;
  readonly meta?: Record<string, unknown>;
}

/**
 * Creates the core unified routing engine from a validated `RouteManifest`.
 * Both file-based and declarative router entries compile down to this engine.
 */
export function createCoreRouterFromManifest(
  manifest: RouteManifest,
  options: CoreRouterOptions = {}
): Router {
  assertValidRouteManifest(manifest);

  const win = options.window ?? (typeof window !== 'undefined' ? window : undefined);
  const usingBrowser = Boolean(!options.history && win && options.initialUrl === undefined);

  const history: HistoryAdapter =
    options.history ??
    (usingBrowser
      ? createBrowserHistory({ base: manifest.base, window: win })
      : createMemoryHistory(options.initialUrl ?? options.hydrationState?.url ?? '/', {
          base: manifest.base,
        }));

  const scrollRestoration = options.scrollRestoration ?? 'auto';
  const defaultScrollBehavior: ScrollBehaviorMode = options.scrollBehavior ?? 'auto';
  const defaultHashBehavior: ScrollBehaviorMode =
    options.hashScrollBehavior ?? (options.scrollBehavior === 'instant' ? 'instant' : 'smooth');
  const defaultScrollOffset = options.scrollOffset;
  const persistScroll = Boolean(options.persistScroll);
  const scrollStorageKey = `__sea_router_scroll__:${manifest.base}`;
  const defaultViewTransition = Boolean(options.viewTransition);
  let currentManifest = manifest;
  let matcher = createRouteMatcher(currentManifest);
  const entryScrollPositions = new Map<string, ScrollPosition>();
  const routeScrollPositions = new Map<string, ScrollPosition>();

  const setBoundedScroll = (
    map: Map<string, ScrollPosition>,
    key: string,
    pos: ScrollPosition
  ): void => {
    if (!key) return;
    if (map.has(key)) {
      map.delete(key);
    }
    map.set(key, { x: pos.x, y: pos.y });
    if (map.size > MAX_SCROLL_ENTRIES) {
      const oldest = map.keys().next();
      if (!oldest.done) {
        map.delete(oldest.value);
      }
    }
  };

  const toRouteScrollKey = (loc: RouteLocation): string => `${loc.pathname}${loc.search}`;

  const savePersistedScroll = (): void => {
    if (!persistScroll || !win) return;
    try {
      const storage = win.sessionStorage;
      if (!storage) return;
      const payload = {
        entries: Array.from(entryScrollPositions.entries()),
        routes: Array.from(routeScrollPositions.entries()),
      };
      storage.setItem(scrollStorageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or security errors
    }
  };

  if (persistScroll && win) {
    try {
      const raw = win.sessionStorage?.getItem(scrollStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          entries?: [string, ScrollPosition][];
          routes?: [string, ScrollPosition][];
        };
        if (Array.isArray(parsed.entries)) {
          for (const item of parsed.entries) {
            if (Array.isArray(item) && typeof item[0] === 'string' && item[1] && typeof item[1].x === 'number' && typeof item[1].y === 'number') {
              setBoundedScroll(entryScrollPositions, item[0], item[1]);
            }
          }
        }
        if (Array.isArray(parsed.routes)) {
          for (const item of parsed.routes) {
            if (Array.isArray(item) && typeof item[0] === 'string' && item[1] && typeof item[1].x === 'number' && typeof item[1].y === 'number') {
              setBoundedScroll(routeScrollPositions, item[0], item[1]);
            }
          }
        }
      }
    } catch {
      // Ignore invalid or inaccessible sessionStorage
    }
  }

  const componentCache = new Map<string, SeaComponent<Record<string, unknown>>>();
  const errorCache = new Map<string, RouteErrorComponent>();
  const moduleMetaCache = new Map<string, ModuleExportsMeta>();

  // Explicit lightweight prefetch cache: keyed by `${route.id}::${pathname}${search}`
  const prefetchDataCache = new Map<string, unknown>();
  const inflightPrefetches = new Map<string, Promise<unknown>>();
  const prefetchControllers = new Set<AbortController>();
  const routeDependencies = new Map<string, Set<string>>();

  const originStr = (): string =>
    win?.location?.origin && win.location.origin !== 'null'
      ? win.location.origin
      : 'http://localhost';

  const toLoaderCacheKey = (route: CompiledRouteRecord, loc: RouteLocation): string =>
    `${route.id}::${loc.pathname}${loc.search}`;

  const buildLoaderUrl = (loc: RouteLocation): URL => {
    const basePrefix = currentManifest.base === '/' ? '' : currentManifest.base;
    return new URL(`${basePrefix}${loc.fullPath}`, originStr());
  };

  let hooksInitPromise: Promise<void> | null = null;
  const ensureHooksInit = async (): Promise<void> => {
    const init = options.hooks?.init;
    if (!init) return;
    if (!hooksInitPromise) {
      hooksInitPromise = Promise.resolve(init()).catch((err) => {
        hooksInitPromise = null;
        throw err;
      });
    }
    await hooksInitPromise;
  };

  const doFetch = (targetUrl: string, init: RequestInit): Promise<Response> => {
    const hf = options.hooks?.handleFetch;
    if (!hf) return fetch(targetUrl, init);
    return Promise.resolve(
      hf({ request: new Request(new URL(targetUrl, originStr()).href, init), fetch })
    );
  };

  const formatClientError = async (
    err: unknown,
    url?: URL,
    routeId?: string | null
  ): Promise<unknown> => {
    const he = options.hooks?.handleError;
    if (!he) return err;
    const status =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    try {
      const shaped = await he({
        error: err,
        status,
        message: err instanceof Error ? err.message : String(err),
        url,
        routeId,
      });
      return shaped && typeof shaped === 'object' ? shaped : err;
    } catch {
      return err;
    }
  };

  const commitNavError = async (
    myToken: number,
    err: unknown,
    loc: RouteLocation,
    routeId?: string | null
  ): Promise<unknown> => {
    const formatted = await formatClientError(err, buildLoaderUrl(loc), routeId);
    if (myToken === navCounter && !disposed) {
      batch(() => {
        errorSignal.set(formatted);
        navigatingSignal.set(false);
        revalidatingSignal.set(false);
      });
    }
    return formatted;
  };

  const resolveComponentEntry = async (
    entry?: RouteComponentEntry
  ): Promise<SeaComponent<Record<string, unknown>> | undefined> => {
    if (!entry) return undefined;
    if (entry.kind === 'sync') {
      componentCache.set(entry.id, entry.component);
      return entry.component;
    }
    const cached = componentCache.get(entry.id);
    if (cached) return cached;
    const loaded = await entry.load();
    if (typeof loaded === 'function') {
      componentCache.set(entry.id, loaded);
      return loaded;
    }
    const mod = loaded as Partial<RouteModule>;
    const comp = mod?.default;
    if (typeof comp !== 'function') {
      throw new SeaRouterError(
        'INVALID_ROUTE_MANIFEST',
        `Lazy component for "${entry.id}" did not export a default SeaComponent.`
      );
    }
    if (mod.loader || mod.guard || mod.meta) {
      moduleMetaCache.set(entry.id, {
        loader: mod.loader,
        guard: mod.guard,
        meta: mod.meta,
      });
    }
    componentCache.set(entry.id, comp);
    return comp;
  };

  const resolveErrorEntry = async (
    entry?: RouteErrorEntry
  ): Promise<RouteErrorComponent | undefined> => {
    if (!entry) return undefined;
    if (entry.kind === 'sync') {
      errorCache.set(entry.id, entry.component);
      return entry.component;
    }
    const cached = errorCache.get(entry.id);
    if (cached) return cached;
    const loaded = await entry.load();
    const comp =
      typeof loaded === 'function'
        ? loaded
        : (loaded as { default: RouteErrorComponent }).default;
    if (typeof comp !== 'function') {
      throw new SeaRouterError(
        'INVALID_ROUTE_MANIFEST',
        `Lazy error boundary for "${entry.id}" did not export a default SeaComponent.`
      );
    }
    errorCache.set(entry.id, comp);
    return comp;
  };

  const getResolvedComponents = (route: CompiledRouteRecord): ResolvedRouteComponents => {
    const layouts: SeaComponent<Record<string, unknown>>[] = [];
    for (const entry of route.layoutChain) {
      if (entry.kind === 'sync') {
        layouts.push(entry.component);
      } else {
        const cached = componentCache.get(entry.id);
        if (cached) layouts.push(cached);
      }
    }
    let component: SeaComponent<Record<string, unknown>> | undefined;
    if (route.component) {
      if (route.component.kind === 'sync') {
        component = route.component.component;
      } else {
        component = componentCache.get(route.component.id);
      }
    }
    let errorBoundary: RouteErrorComponent | undefined;
    if (route.errorBoundary) {
      if (route.errorBoundary.kind === 'sync') {
        errorBoundary = route.errorBoundary.component;
      } else {
        errorBoundary = errorCache.get(route.errorBoundary.id);
      }
    }
    return { layouts, component, errorBoundary };
  };

  const resolveRouteComponents = async (
    route: CompiledRouteRecord
  ): Promise<ResolvedRouteComponents> => {
    const [layouts, component, errorBoundary] = await Promise.all([
      Promise.all(route.layoutChain.map((e) => resolveComponentEntry(e))),
      resolveComponentEntry(route.component),
      resolveErrorEntry(route.errorBoundary),
    ]);
    return {
      layouts: layouts.filter(
        (c): c is SeaComponent<Record<string, unknown>> => typeof c === 'function'
      ),
      component,
      errorBoundary,
    };
  };

  const getEffectiveGuards = (route: CompiledRouteRecord): RouteGuard[] => {
    const guards = new Set<RouteGuard>(route.guardChain);
    for (const layout of route.layoutChain) {
      const modGuard = moduleMetaCache.get(layout.id)?.guard;
      if (modGuard) guards.add(modGuard);
    }
    if (route.component) {
      const pageGuard = moduleMetaCache.get(route.component.id)?.guard;
      if (pageGuard) guards.add(pageGuard);
    }
    return Array.from(guards);
  };

  const getLayoutLoaders = (route: CompiledRouteRecord): RouteLoader[] => {
    const out: RouteLoader[] = [];
    for (const layout of route.layoutChain) {
      const fn = moduleMetaCache.get(layout.id)?.loader;
      if (fn) out.push(fn);
    }
    return out;
  };

  const getEffectiveLoader = (route: CompiledRouteRecord): RouteLoader | undefined => {
    if (route.loader) return route.loader;
    if (route.component) {
      return moduleMetaCache.get(route.component.id)?.loader;
    }
    return undefined;
  };

  const getEffectiveMeta = (route: CompiledRouteRecord): Readonly<Record<string, unknown>> => {
    let merged: Record<string, unknown> = { ...route.meta };
    for (const layout of route.layoutChain) {
      const modMeta = moduleMetaCache.get(layout.id)?.meta;
      if (modMeta) merged = { ...merged, ...modMeta };
    }
    if (route.component) {
      const pageMeta = moduleMetaCache.get(route.component.id)?.meta;
      if (pageMeta) merged = { ...merged, ...pageMeta };
    }
    return merged;
  };

  const toMatchedRoute = (
    url: string,
    data: unknown = undefined,
    resolved?: ResolvedRouteComponents
  ): MatchedRoute => {
    const matched = matcher.match(url);
    const resolvedComps = resolved ?? getResolvedComponents(matched.route);
    return {
      route: matched.route,
      location: matched.location,
      params: matched.params,
      query: matched.location.query,
      meta: getEffectiveMeta(matched.route),
      data,
      isNotFound: matched.isNotFound,
      resolved: resolvedComps,
    };
  };

  const hasUnresolvedLazy = (route: CompiledRouteRecord): boolean =>
    (route.component?.kind === 'lazy' && !componentCache.has(route.component.id)) ||
    (route.errorBoundary?.kind === 'lazy' && !errorCache.has(route.errorBoundary.id)) ||
    route.layoutChain.some((l) => l.kind === 'lazy' && !componentCache.has(l.id));

  const initialLocation = history.currentLocation();
  let resolvedInitialData = options.initialData;
  let resolvedInitialError: unknown = options.initialError ?? null;
  let hasHydratedPayload =
    options.initialData !== undefined || options.initialError !== undefined;

  if (options.hydrationState) {
    const hydratedLoc = parseLocation(options.hydrationState.url, manifest.base);
    if (
      hydratedLoc.pathname === initialLocation.pathname &&
      hydratedLoc.search === initialLocation.search
    ) {
      if (resolvedInitialData === undefined) {
        resolvedInitialData = options.hydrationState.data;
      }
      if (resolvedInitialError == null && options.hydrationState.error) {
        resolvedInitialError = deserializeHydrationError(options.hydrationState.error);
      }
      hasHydratedPayload = true;
    }
  }

  const routeSignal = signal<MatchedRoute>(
    toMatchedRoute(initialLocation.fullPath, resolvedInitialData)
  );
  const navigatingSignal = signal<boolean>(false);
  const submittingSignal = signal<boolean>(false);
  const revalidatingSignal = signal<boolean>(false);
  const actionDataSignal = signal<unknown>(options.initialActionData);
  const errorSignal = signal<unknown>(resolvedInitialError);

  let disposed = false;
  let activeAbortController: AbortController | null = null;
  let navCounter = 0;
  let initialReadyDone = hasHydratedPayload;
  let readyPromise: Promise<void> | null = null;

  let activeEntryKey = win ? ensureHistoryEntryKey(win) : '';
  let activeRouteKey = toRouteScrollKey(initialLocation);
  let isApplyingScroll = false;
  let hashScrollToken = 0;
  let pendingHashRaf: number | null = null;
  let pendingHashTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelPendingHashScroll = (): void => {
    hashScrollToken++;
    if (pendingHashRaf !== null && win && typeof win.cancelAnimationFrame === 'function') {
      win.cancelAnimationFrame(pendingHashRaf);
      pendingHashRaf = null;
    }
    if (pendingHashTimer !== null) {
      clearTimeout(pendingHashTimer);
      pendingHashTimer = null;
    }
  };

  const runWithApplyingScroll = (fn: () => void): void => {
    isApplyingScroll = true;
    try {
      fn();
    } finally {
      isApplyingScroll = false;
    }
  };

  const applyHashScroll = (
    hash: string,
    behavior?: ScrollBehaviorMode,
    fallbackToTop = true
  ): void => {
    if (!win || !hash || hash.length <= 1) return;
    cancelPendingHashScroll();
    const myHashToken = hashScrollToken;
    const restoreOpts: ScrollRestoreOptions = {
      behavior: behavior ?? defaultHashBehavior,
      offset: defaultScrollOffset,
    };

    let hitNow = false;
    runWithApplyingScroll(() => {
      hitNow = scrollToHashTarget(win, hash, restoreOpts);
    });
    if (hitNow) return;

    queueMicrotask(() => {
      if (disposed || myHashToken !== hashScrollToken || !win) return;
      let hitMicro = false;
      runWithApplyingScroll(() => {
        hitMicro = scrollToHashTarget(win, hash, restoreOpts);
      });
      if (hitMicro) return;

      const retryOnFrame = (): void => {
        pendingHashRaf = null;
        pendingHashTimer = null;
        if (disposed || myHashToken !== hashScrollToken || !win) return;
        let hitRetry = false;
        runWithApplyingScroll(() => {
          hitRetry = scrollToHashTarget(win, hash, restoreOpts);
        });
        if (!hitRetry && fallbackToTop) {
          runWithApplyingScroll(() => {
            restoreWindowScroll(win, '', undefined, {
              behavior: defaultScrollBehavior,
              offset: defaultScrollOffset,
            });
          });
        }
      };

      if (typeof win.requestAnimationFrame === 'function') {
        pendingHashRaf = win.requestAnimationFrame(retryOnFrame);
      } else {
        pendingHashTimer = setTimeout(retryOnFrame, 16);
      }
    });
  };

  const recordActiveScroll = (): ScrollPosition | undefined => {
    if (!win || scrollRestoration === 'none') return undefined;
    const pos = captureWindowScroll(win);
    const entryKey = activeEntryKey || getHistoryEntryKey(win);
    const routeKey = activeRouteKey || toRouteScrollKey(routeSignal.peek().location);
    setBoundedScroll(entryScrollPositions, entryKey, pos);
    setBoundedScroll(routeScrollPositions, routeKey, pos);
    if (persistScroll) {
      savePersistedScroll();
    }
    return pos;
  };

  let prevHistoryScrollRestoration: ScrollRestoration | undefined;
  let didOverrideHistoryScroll = false;
  if (usingBrowser && win && scrollRestoration !== 'none') {
    try {
      if ('scrollRestoration' in win.history) {
        prevHistoryScrollRestoration = win.history.scrollRestoration;
        win.history.scrollRestoration = 'manual';
        didOverrideHistoryScroll = true;
      }
    } catch {
      // Ignore read-only history.scrollRestoration implementations
    }
  }

  let unlistenWindowScroll = () => {};
  let unlistenHashChange = () => {};
  if (win) {
    if (scrollRestoration !== 'none') {
      const onWindowScroll = (): void => {
        if (disposed || isApplyingScroll) return;
        recordActiveScroll();
      };
      win.addEventListener('scroll', onWindowScroll, { passive: true });
      unlistenWindowScroll = () => {
        win.removeEventListener('scroll', onWindowScroll);
      };
    }

    const onHashChange = (): void => {
      if (disposed) return;
      const nextLoc = history.currentLocation();
      const current = routeSignal.peek();
      if (nextLoc.fullPath !== current.location.fullPath) {
        const nextMatch = toMatchedRoute(nextLoc.fullPath, current.data, current.resolved);
        activeRouteKey = toRouteScrollKey(nextMatch.location);
        routeSignal.set(nextMatch);
      }
      if (scrollRestoration !== 'none' && scrollRestoration !== 'manual' && nextLoc.hash) {
        applyHashScroll(nextLoc.hash, defaultHashBehavior, false);
      }
    };
    win.addEventListener('hashchange', onHashChange);
    unlistenHashChange = () => {
      win.removeEventListener('hashchange', onHashChange);
    };
  }

  const normalizeRouteKeyArg = (pathOrRoute?: string): string => {
    if (pathOrRoute === undefined) {
      return toRouteScrollKey(routeSignal.peek().location);
    }
    const trimmed = pathOrRoute.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return toRouteScrollKey(routeSignal.peek().location);
    }
    const parsed = parseLocation(trimmed, currentManifest.base);
    return toRouteScrollKey(parsed);
  };

  const commitRoute = (
    nextMatch: MatchedRoute,
    mode: 'push' | 'replace' | 'pop' | 'none',
    state?: unknown,
    scrollOpt?: ScrollPosition | boolean,
    err: unknown = null,
    viewTransitionOpt?: boolean,
    scrollBehaviorOpt?: ScrollBehaviorMode
  ): void => {
    if (win && scrollRestoration !== 'none' && mode !== 'pop' && mode !== 'none') {
      recordActiveScroll();
    }

    if (mode === 'push') {
      history.push(nextMatch.location.fullPath, state);
    } else if (mode === 'replace') {
      history.replace(nextMatch.location.fullPath, state);
    }

    if (win) {
      activeEntryKey = ensureHistoryEntryKey(win);
    }
    activeRouteKey = toRouteScrollKey(nextMatch.location);

    const applyState = (): void => {
      cancelPendingHashScroll();
      markRouterCancelled(router, false);
      batch(() => {
        routeSignal.set(nextMatch);
        errorSignal.set(err);
        navigatingSignal.set(false);
      });

      if (!win || scrollRestoration === 'none' || mode === 'none') {
        return;
      }

      if (scrollOpt === false) {
        return;
      }

      if (scrollOpt && typeof scrollOpt === 'object') {
        runWithApplyingScroll(() => {
          restoreWindowScroll(win, nextMatch.location.hash, scrollOpt, {
            behavior: scrollBehaviorOpt ?? defaultScrollBehavior,
            offset: defaultScrollOffset,
          });
        });
        return;
      }

      if (scrollRestoration === 'manual' && scrollOpt === undefined) {
        return;
      }

      if (mode === 'pop') {
        const entrySaved = entryScrollPositions.get(activeEntryKey);
        const routeSaved =
          !entrySaved && scrollRestoration === 'per-route'
            ? routeScrollPositions.get(activeRouteKey)
            : undefined;
        const saved = entrySaved ?? routeSaved;

        if (saved) {
          runWithApplyingScroll(() => {
            restoreWindowScroll(win, nextMatch.location.hash, saved, {
              behavior:
                scrollBehaviorOpt ??
                (defaultScrollBehavior === 'smooth' ? 'smooth' : 'instant'),
              offset: defaultScrollOffset,
            });
          });
        } else if (nextMatch.location.hash) {
          applyHashScroll(
            nextMatch.location.hash,
            scrollBehaviorOpt ?? defaultHashBehavior,
            false
          );
        }
        return;
      }

      if (nextMatch.location.hash && scrollOpt !== true) {
        applyHashScroll(
          nextMatch.location.hash,
          scrollBehaviorOpt ?? defaultHashBehavior,
          true
        );
        return;
      }

      if (scrollRestoration === 'per-route' && scrollOpt !== true) {
        const savedRoute = routeScrollPositions.get(activeRouteKey);
        if (savedRoute) {
          runWithApplyingScroll(() => {
            restoreWindowScroll(win, '', savedRoute, {
              behavior:
                scrollBehaviorOpt ??
                (defaultScrollBehavior === 'smooth' ? 'smooth' : 'instant'),
              offset: defaultScrollOffset,
            });
          });
          return;
        }
      }

      runWithApplyingScroll(() => {
        restoreWindowScroll(
          win,
          nextMatch.location.hash,
          scrollOpt === true ? undefined : scrollOpt,
          {
            behavior: scrollBehaviorOpt ?? defaultScrollBehavior,
            offset: defaultScrollOffset,
          }
        );
      });
    };

    const doc = win?.document as unknown as
      | { startViewTransition?: (cb: () => void) => unknown }
      | undefined;
    const useTransition =
      (viewTransitionOpt ?? defaultViewTransition) &&
      doc &&
      typeof doc.startViewTransition === 'function' &&
      !(doc as any).hidden &&
      (doc as any).visibilityState === 'visible' &&
      !(win as unknown as { __seaIsTransitioning?: boolean }).__seaIsTransitioning;

    if (useTransition) {
      (win as unknown as { __seaIsTransitioning?: boolean }).__seaIsTransitioning = true;
      try {
        const vt = doc.startViewTransition!(() => {
          applyState();
          flushSync();
        });
        (vt as any)?.ready?.catch(() => {});
        (vt as any)?.updateCallbackDone?.catch(() => {});
        ((vt as any)?.finished ?? Promise.resolve()).catch(() => {}).finally(() => {
          if (win) {
            (win as unknown as { __seaIsTransitioning?: boolean }).__seaIsTransitioning = false;
          }
        });
      } catch {
        if (win) {
          (win as unknown as { __seaIsTransitioning?: boolean }).__seaIsTransitioning = false;
        }
        applyState();
      }
    } else {
      applyState();
    }
  };

  type PipelineResult =
    | { readonly kind: 'ok'; readonly match: MatchedRoute; readonly replace: boolean; readonly redirected: boolean }
    | { readonly kind: 'cancelled' }
    | { readonly kind: 'aborted' }
    | { readonly kind: 'loader-error'; readonly match: MatchedRoute; readonly error: unknown; readonly replace: boolean };

  const executeNavigationPipeline = async (
    initialTargetFullPath: string,
    fromMatch: MatchedRoute | null,
    signalArg: AbortSignal,
    myToken: number,
    initialReplace: boolean,
    bypassCache: boolean
  ): Promise<PipelineResult> => {
    let nextFullPath = initialTargetFullPath;
    let effectiveReplace = initialReplace;
    let redirectCount = 0;

    while (true) {
      if (signalArg.aborted || myToken !== navCounter || disposed) {
        return { kind: 'aborted' };
      }

      const prelimMatch = toMatchedRoute(nextFullPath);
      let resolved: ResolvedRouteComponents;
      if (hasUnresolvedLazy(prelimMatch.route)) {
        try {
          resolved = await raceWithAbort(resolveRouteComponents(prelimMatch.route), signalArg);
        } catch (err) {
          if (signalArg.aborted || isAbortError(err) || myToken !== navCounter || disposed) {
            return { kind: 'aborted' };
          }
          throw err;
        }
      } else {
        resolved = getResolvedComponents(prelimMatch.route);
      }

      if (signalArg.aborted || myToken !== navCounter || disposed) {
        return { kind: 'aborted' };
      }

      const candidateMatch: MatchedRoute = {
        ...prelimMatch,
        meta: getEffectiveMeta(prelimMatch.route),
        resolved,
      };

      // 1. Run route guards sequentially outer-to-inner
      const guards = getEffectiveGuards(candidateMatch.route);
      let redirectedTo: { path: string; replace?: boolean } | null = null;

      for (const guard of guards) {
        let res: GuardResult;
        try {
          res = await raceWithAbort(
            guard({
              to: candidateMatch,
              from: fromMatch,
              signal: signalArg,
            }),
            signalArg
          );
        } catch (err) {
          if (signalArg.aborted || isAbortError(err) || myToken !== navCounter || disposed) {
            return { kind: 'aborted' };
          }
          throw err;
        }

        if (signalArg.aborted || myToken !== navCounter || disposed) {
          return { kind: 'aborted' };
        }

        if (res === false) {
          return { kind: 'cancelled' };
        }

        if (typeof res === 'string') {
          redirectedTo = { path: res };
          break;
        }
        if (typeof res === 'object' && res !== null && 'path' in res) {
          redirectedTo = res;
          break;
        }
      }

      if (redirectedTo) {
        redirectCount++;
        if (redirectCount > MAX_REDIRECTS) {
          throw new SeaRouterError(
            'REDIRECT_LOOP',
            `Exceeded maximum route guard redirects (${MAX_REDIRECTS}) while navigating to "${initialTargetFullPath}".`
          );
        }
        if (!isSafeUrl(redirectedTo.path)) {
          throw new SeaRouterError(
            'INVALID_ROUTE_PATH',
            `Unsafe guard redirect URL blocked: "${redirectedTo.path}".`
          );
        }
        const parsedRedirect = parseLocation(redirectedTo.path, currentManifest.base);
        nextFullPath = parsedRedirect.fullPath;
        if (redirectedTo.replace !== undefined) {
          effectiveReplace = redirectedTo.replace;
        }
        continue;
      }

      // 2. Run server, layout, & client data loaders (checking explicit prefetch cache first unless bypassing)
      const loader = getEffectiveLoader(candidateMatch.route);
      const layoutLoaders = getLayoutLoaders(candidateMatch.route);
      const hasServerLoader = Boolean(candidateMatch.route.hasServerLoader);
      let data: unknown = undefined;

      if (hasServerLoader || loader || layoutLoaders.length > 0) {
        const cacheKey = toLoaderCacheKey(candidateMatch.route, candidateMatch.location);
        if (bypassCache) {
          prefetchDataCache.delete(cacheKey);
        }

        const runLoaders = async (): Promise<
          | { readonly kind: 'data'; readonly data: unknown }
          | { readonly kind: 'redirect'; readonly location: string }
        > => {
          let serverData: unknown = undefined;

          const isSsr = Boolean(options.ssr);
          if (!isSsr && hasServerLoader && typeof fetch === 'function') {
            const basePrefix =
              currentManifest.base === '/' ? '' : currentManifest.base.replace(/\/+$/, '');
            const cleanPath =
              candidateMatch.location.pathname === '/'
                ? ''
                : candidateMatch.location.pathname;
            const dataUrl = `${basePrefix}${cleanPath}/__data.json${candidateMatch.location.search}`;
            const origin = win?.location?.origin && win.location.origin !== 'null' ? win.location.origin : '';
            const fullUrl = origin ? new URL(dataUrl, origin).href : dataUrl;
            const resp = await doFetch(fullUrl, {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                'x-sea-data': '1',
              },
              signal: signalArg,
            });
            const payload = (await resp.json()) as {
              type?: string;
              location?: string;
              data?: unknown;
              error?: { message?: string; status?: number };
              status?: number;
            };
            if (payload?.type === 'redirect' && typeof payload.location === 'string') {
              return { kind: 'redirect', location: payload.location };
            }
            if (payload?.type === 'error' || !resp.ok) {
              const errMsg = payload?.error?.message ?? `Failed to load data (${resp.status})`;
              const errObj = new SeaRouterError('LOADER_ERROR', errMsg) as SeaRouterError & {
                status?: number;
              };
              errObj.status = payload?.status ?? resp.status;
              throw errObj;
            }
            serverData = payload?.data;
          }

          if (!loader && layoutLoaders.length === 0) {
            return { kind: 'data', data: serverData };
          }

          const routeDeps = new Set<string>();
          routeDeps.add(candidateMatch.location.fullPath);
          routeDeps.add(candidateMatch.location.pathname);
          const depends = (tagOrUrl: string | URL): void => {
            routeDeps.add(tagOrUrl instanceof URL ? tagOrUrl.href : String(tagOrUrl));
          };

          const loaderUrl = buildLoaderUrl(candidateMatch.location);
          const parentAcc: Record<string, unknown> =
            serverData !== null && typeof serverData === 'object' && !Array.isArray(serverData)
              ? { ...(serverData as Record<string, unknown>) }
              : {};

          for (const layoutLoader of layoutLoaders) {
            const snap = { ...parentAcc };
            const layoutOut = await raceWithAbort(
              layoutLoader({
                params: candidateMatch.params,
                query: candidateMatch.query,
                url: loaderUrl,
                signal: signalArg,
                routeId: candidateMatch.route.id,
                depends,
                parent: async () => snap,
              }),
              signalArg
            );
            if (layoutOut !== null && typeof layoutOut === 'object' && !Array.isArray(layoutOut)) {
              Object.assign(parentAcc, layoutOut as Record<string, unknown>);
            }
          }

          if (!loader) {
            routeDependencies.set(cacheKey, routeDeps);
            return { kind: 'data', data: parentAcc };
          }

          const finalParentSnap = { ...parentAcc };
          const clientData = await raceWithAbort(
            loader({
              params: candidateMatch.params,
              query: candidateMatch.query,
              url: loaderUrl,
              signal: signalArg,
              routeId: candidateMatch.route.id,
              depends,
              parent: async () => finalParentSnap,
            }),
            signalArg
          );
          routeDependencies.set(cacheKey, routeDeps);

          if (
            (hasServerLoader || layoutLoaders.length > 0) &&
            clientData !== null &&
            typeof clientData === 'object' &&
            !Array.isArray(clientData)
          ) {
            return {
              kind: 'data',
              data: {
                ...parentAcc,
                ...(clientData as Record<string, unknown>),
              },
            };
          }

          return {
            kind: 'data',
            data: clientData !== undefined ? clientData : (layoutLoaders.length > 0 ? parentAcc : serverData),
          };
        };

        try {
          if (!bypassCache && prefetchDataCache.has(cacheKey)) {
            data = prefetchDataCache.get(cacheKey);
            prefetchDataCache.delete(cacheKey);
          } else if (!bypassCache && inflightPrefetches.has(cacheKey)) {
            data = await raceWithAbort(inflightPrefetches.get(cacheKey), signalArg);
            prefetchDataCache.delete(cacheKey);
          } else {
            const loadedResult = await runLoaders();
            if (loadedResult.kind === 'redirect') {
              redirectCount++;
              if (redirectCount > MAX_REDIRECTS) {
                throw new SeaRouterError(
                  'REDIRECT_LOOP',
                  `Exceeded maximum redirects (${MAX_REDIRECTS}) while loading "${initialTargetFullPath}".`
                );
              }
              const parsedRedirect = parseLocation(loadedResult.location, currentManifest.base);
              nextFullPath = parsedRedirect.fullPath;
              continue;
            }
            data = loadedResult.data;
          }
        } catch (err) {
          if (signalArg.aborted || isAbortError(err) || myToken !== navCounter || disposed) {
            return { kind: 'aborted' };
          }
          const formattedErr = await formatClientError(
            err,
            buildLoaderUrl(candidateMatch.location),
            candidateMatch.route.id
          );
          if (myToken !== navCounter || disposed) {
            return { kind: 'aborted' };
          }
          return {
            kind: 'loader-error',
            match: candidateMatch,
            error: formattedErr,
            replace: effectiveReplace,
          };
        }

        if (signalArg.aborted || myToken !== navCounter || disposed) {
          return { kind: 'aborted' };
        }
      }

      return {
        kind: 'ok',
        match: { ...candidateMatch, data },
        replace: effectiveReplace,
        redirected: redirectCount > 0,
      };
    }
  };

  const unlistenHistory = history.listen(async (location) => {
    if (disposed) return;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }

    const fromMatch = routeSignal.peek();
    const myToken = ++navCounter;
    const prelimMatch = toMatchedRoute(location.fullPath);

    // Synchronous fast path for simple sync routes without guards or loaders
    if (
      !hasUnresolvedLazy(prelimMatch.route) &&
      !prelimMatch.route.hasServerLoader &&
      getEffectiveGuards(prelimMatch.route).length === 0 &&
      !getEffectiveLoader(prelimMatch.route) &&
      getLayoutLoaders(prelimMatch.route).length === 0
    ) {
      commitRoute(
        { ...prelimMatch, resolved: getResolvedComponents(prelimMatch.route) },
        'pop'
      );
      return;
    }

    const controller = new AbortController();
    activeAbortController = controller;
    navigatingSignal.set(true);

    try {
      const result = await executeNavigationPipeline(
        location.fullPath,
        fromMatch,
        controller.signal,
        myToken,
        true,
        false
      );

      if (result.kind === 'aborted') return;
      if (result.kind === 'cancelled') {
        // Restore browser URL back to previous location when guard rejects popstate
        history.replace(fromMatch.location.fullPath);
        navigatingSignal.set(false);
        return;
      }
      if (result.kind === 'loader-error') {
        commitRoute(result.match, 'pop', undefined, undefined, result.error);
        return;
      }

      commitRoute(result.match, result.redirected ? 'replace' : 'pop');
    } catch (err) {
      if (myToken === navCounter && !disposed) {
        await commitNavError(myToken, err, location, prelimMatch.route.id);
      }
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  });

  const shouldIntercept =
    options.interceptLinks ?? Boolean(win && (usingBrowser || options.window));
  const unlistenClicks = shouldIntercept
    ? installAnchorInterceptor({
        base: manifest.base,
        window: win,
        onNavigate: (fullPath) => {
          void router.navigate(fullPath).catch(() => {});
        },
      })
    : () => {};

  const router: Router = {
    get manifest() {
      return currentManifest;
    },
    base: manifest.base,
    history,
    currentRoute: () => routeSignal.get(),
    isNavigating: () => navigatingSignal.get(),
    isSubmitting: () => submittingSignal.get(),
    isRevalidating: () => revalidatingSignal.get(),
    actionData: () => actionDataSignal.get(),
    error: () => errorSignal.get(),
    getResolvedComponents,

    async navigate<P extends KnownRoutePath>(
      to: P | (string & {}),
      navOptions?: NavigateOptions<P>
    ): Promise<boolean> {
      if (disposed) return false;

      if (!isSafeUrl(to)) {
        throw new SeaRouterError(
          'INVALID_ROUTE_PATH',
          `Unsafe navigation URL blocked: "${to}".`
        );
      }

      const current = routeSignal.peek();
      let rawTarget: string = to;
      if (typeof rawTarget === 'string' && rawTarget.trim().startsWith('#')) {
        rawTarget = `${current.location.pathname}${current.location.search}${rawTarget.trim()}`;
      } else if (rawTarget === '' && navOptions?.hash) {
        rawTarget = `${current.location.pathname}${current.location.search}`;
      }

      const targetPath = buildPath(rawTarget, {
        params: navOptions?.params as Record<string, string> | undefined,
        query: navOptions?.query,
        hash: navOptions?.hash,
      });

      if (!isSafeUrl(targetPath)) {
        throw new SeaRouterError(
          'INVALID_ROUTE_PATH',
          `Unsafe navigation URL blocked: "${targetPath}".`
        );
      }

      const targetLoc = parseLocation(targetPath, currentManifest.base);

      // Exact same fullPath without replace/revalidate -> no-op + scroll
      if (
        targetLoc.fullPath === current.location.fullPath &&
        !navOptions?.replace &&
        !navOptions?.revalidate
      ) {
        if (win && scrollRestoration !== 'none') {
          if (navOptions?.scroll === false) {
            return true;
          }
          if (navOptions?.scroll && typeof navOptions.scroll === 'object') {
            runWithApplyingScroll(() => {
              restoreWindowScroll(win, targetLoc.hash, navOptions.scroll, {
                behavior: navOptions?.scrollBehavior ?? defaultScrollBehavior,
                offset: defaultScrollOffset,
              });
            });
          } else if (targetLoc.hash) {
            applyHashScroll(
              targetLoc.hash,
              navOptions?.scrollBehavior ?? defaultHashBehavior,
              false
            );
          } else if (navOptions?.scroll === true) {
            runWithApplyingScroll(() => {
              restoreWindowScroll(win, '', true, {
                behavior: navOptions?.scrollBehavior ?? defaultScrollBehavior,
                offset: defaultScrollOffset,
              });
            });
          }
        }
        return true;
      }

      // Hash-only navigation on same pathname + search -> keep loaded data, avoid re-running guards/loaders
      if (
        targetLoc.pathname === current.location.pathname &&
        targetLoc.search === current.location.search &&
        !navOptions?.revalidate
      ) {
        const nextMatch = toMatchedRoute(targetLoc.fullPath, current.data, current.resolved);
        commitRoute(
          nextMatch,
          navOptions?.replace ? 'replace' : 'push',
          navOptions?.state,
          navOptions?.scroll,
          null,
          navOptions?.viewTransition,
          navOptions?.scrollBehavior
        );
        return true;
      }

      if (activeAbortController) {
        activeAbortController.abort();
      }
      const controller = new AbortController();
      activeAbortController = controller;
      const myToken = ++navCounter;

      navigatingSignal.set(true);

      try {
        const result = await executeNavigationPipeline(
          targetLoc.fullPath,
          current,
          controller.signal,
          myToken,
          Boolean(navOptions?.replace),
          Boolean(navOptions?.revalidate)
        );

        if (result.kind === 'aborted') {
          return false;
        }
        if (result.kind === 'cancelled') {
          if (myToken === navCounter && !disposed) {
            navigatingSignal.set(false);
          }
          return false;
        }
        if (result.kind === 'loader-error') {
          commitRoute(
            result.match,
            result.replace ? 'replace' : 'push',
            navOptions?.state,
            navOptions?.scroll,
            result.error,
            navOptions?.viewTransition,
            navOptions?.scrollBehavior
          );
          throw result.error;
        }

        commitRoute(
          result.match,
          result.replace ? 'replace' : 'push',
          navOptions?.state,
          navOptions?.scroll,
          null,
          navOptions?.viewTransition,
          navOptions?.scrollBehavior
        );
        return true;
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          return false;
        }
        if (myToken === navCounter && !disposed && errorSignal.peek() !== err) {
          throw await commitNavError(myToken, err, targetLoc);
        }
        throw err;
      } finally {
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }
    },

    back(): void {
      if (!disposed) history.go(-1);
    },

    forward(): void {
      if (!disposed) history.go(1);
    },

    go(delta: number): void {
      if (!disposed) history.go(delta);
    },

    async prefetch<P extends KnownRoutePath>(
      to: P | (string & {}),
      navOptions?: NavigateOptions<P>
    ): Promise<void> {
      if (disposed) return;
      const targetPath = buildPath(to, {
        params: navOptions?.params as Record<string, string> | undefined,
        query: navOptions?.query,
        hash: navOptions?.hash,
      });
      if (!isSafeUrl(targetPath)) return;

      const matched = matcher.match(targetPath);
      const resolved = await resolveRouteComponents(matched.route);
      if (disposed) return;

      const guards = getEffectiveGuards(matched.route);
      if (guards.length > 0) {
        const toMatch: MatchedRoute = {
          route: matched.route,
          location: matched.location,
          params: matched.params,
          query: matched.location.query,
          meta: getEffectiveMeta(matched.route),
          data: undefined,
          isNotFound: matched.isNotFound,
          resolved,
        };
        const fromMatch = routeSignal.peek();
        const guardController = new AbortController();
        prefetchControllers.add(guardController);
        try {
          for (const guard of guards) {
            const verdict = await guard({
              to: toMatch,
              from: fromMatch,
              signal: guardController.signal,
            });
            if (disposed || guardController.signal.aborted) return;
            if (verdict !== true && verdict !== undefined) {
              return;
            }
          }
        } catch {
          return;
        } finally {
          prefetchControllers.delete(guardController);
        }
      }

      const loader = getEffectiveLoader(matched.route);
      if (!loader) return;

      const cacheKey = toLoaderCacheKey(matched.route, matched.location);
      if (prefetchDataCache.has(cacheKey) || inflightPrefetches.has(cacheKey)) {
        return;
      }

      const controller = new AbortController();
      prefetchControllers.add(controller);

      const routeDeps = new Set<string>();
      routeDeps.add(matched.location.fullPath);
      routeDeps.add(matched.location.pathname);
      const depends = (tagOrUrl: string | URL): void => {
        routeDeps.add(tagOrUrl instanceof URL ? tagOrUrl.href : String(tagOrUrl));
      };

      const promise = Promise.resolve(
        loader({
          params: matched.params,
          query: matched.location.query,
          url: buildLoaderUrl(matched.location),
          signal: controller.signal,
          routeId: matched.route.id,
          depends,
        })
      )
        .then((data) => {
          if (!disposed && !controller.signal.aborted) {
            prefetchDataCache.set(cacheKey, data);
            routeDependencies.set(cacheKey, routeDeps);
          }
          return data;
        })
        .catch(() => undefined)
        .finally(() => {
          inflightPrefetches.delete(cacheKey);
          prefetchControllers.delete(controller);
        });

      inflightPrefetches.set(cacheKey, promise);
      await promise;
    },

    async revalidate(): Promise<boolean> {
      if (disposed) return false;
      const current = routeSignal.peek();

      if (activeAbortController) {
        activeAbortController.abort();
      }
      const controller = new AbortController();
      activeAbortController = controller;
      const myToken = ++navCounter;

      batch(() => {
        navigatingSignal.set(true);
        revalidatingSignal.set(true);
      });

      try {
        const result = await executeNavigationPipeline(
          current.location.fullPath,
          current,
          controller.signal,
          myToken,
          true,
          true
        );

        if (result.kind === 'aborted') {
          return false;
        }
        if (result.kind === 'cancelled') {
          if (myToken === navCounter && !disposed) {
            batch(() => {
              navigatingSignal.set(false);
              revalidatingSignal.set(false);
            });
          }
          return false;
        }
        if (result.kind === 'loader-error') {
          commitRoute(result.match, 'none', undefined, undefined, result.error);
          throw result.error;
        }

        commitRoute(
          result.match,
          result.redirected ? 'replace' : 'none'
        );
        return true;
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          return false;
        }
        if (myToken === navCounter && !disposed && errorSignal.peek() !== err) {
          throw await commitNavError(myToken, err, current.location, current.route.id);
        }
        throw err;
      } finally {
        if (myToken === navCounter && !disposed) {
          revalidatingSignal.set(false);
        }
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
      }
    },

    async invalidate(filter?: InvalidateFilter): Promise<boolean> {
      if (disposed) return false;

      const matchesFilter = (tag: string): boolean => {
        if (filter === undefined) return true;
        if (typeof filter === 'string') return tag === filter;
        if (filter instanceof URL) return tag === filter.href;
        if (filter instanceof RegExp) return filter.test(tag);
        if (typeof filter === 'function') return filter(tag);
        if (Array.isArray(filter)) {
          return filter.some((item) => (item instanceof URL ? item.href : item) === tag);
        }
        return false;
      };

      for (const [cacheKey, deps] of routeDependencies.entries()) {
        let matched = false;
        for (const dep of deps) {
          if (matchesFilter(dep)) {
            matched = true;
            break;
          }
        }
        if (matched) {
          prefetchDataCache.delete(cacheKey);
        }
      }

      const current = routeSignal.peek();
      const currentKey = toLoaderCacheKey(current.route, current.location);
      const currentDeps = routeDependencies.get(currentKey);

      let shouldRevalidateCurrent = false;
      if (filter === undefined) {
        shouldRevalidateCurrent = true;
      } else if (currentDeps) {
        for (const dep of currentDeps) {
          if (matchesFilter(dep)) {
            shouldRevalidateCurrent = true;
            break;
          }
        }
      } else {
        if (
          matchesFilter(current.location.pathname) ||
          matchesFilter(current.location.fullPath)
        ) {
          shouldRevalidateCurrent = true;
        }
      }

      if (shouldRevalidateCurrent) {
        return router.revalidate();
      }
      return false;
    },

    async invalidateAll(): Promise<boolean> {
      prefetchDataCache.clear();
      return router.revalidate();
    },

    async submit(
      target: HTMLFormElement | FormData,
      submitOpts: SubmitOptions = {}
    ): Promise<unknown> {
      if (disposed) return undefined;
      let formData: FormData;
      let formAction = submitOpts.action;
      let formMethod = submitOpts.method ?? 'post';

      if (typeof HTMLFormElement !== 'undefined' && target instanceof HTMLFormElement) {
        formData = new FormData(target);
        formAction = formAction ?? target.getAttribute('action') ?? undefined;
        formMethod = (submitOpts.method ?? target.getAttribute('method') ?? 'post') as FormMethod;
      } else {
        formData = target as FormData;
      }

      const normMethod = formMethod.toLowerCase();

      // GET submission -> encodes formData as query params and navigates
      if (normMethod === 'get') {
        const currentLoc = history.currentLocation();
        const targetPath = formAction ?? currentLoc.pathname;
        const searchParams = new URLSearchParams();
        for (const [k, v] of formData.entries()) {
          if (typeof v === 'string') {
            searchParams.append(k, v);
          }
        }
        const qs = searchParams.toString();
        const dest = qs ? `${targetPath}?${qs}` : targetPath;
        await router.navigate(dest, { replace: submitOpts.replace });
        return undefined;
      }

      // Mutation (POST / PUT / PATCH / DELETE)
      submittingSignal.set(true);
      const controller = new AbortController();
      const activeSignal = submitOpts.signal ?? controller.signal;

      const current = routeSignal.peek();
      const prevData = current.data;
      let didApplyOptimistic = false;

      if (typeof submitOpts.optimistic === 'function') {
        try {
          const optimisticData = submitOpts.optimistic(prevData, formData);
          routeSignal.set({ ...current, data: optimisticData });
          didApplyOptimistic = true;
        } catch {
          // Ignore optimistic computation errors and proceed with normal mutation
        }
      }

      try {
        let result: unknown;
        let isActionFailureResult = false;
        let redirectLocation: string | undefined;

        if (submitOpts.onAction) {
          const url = new URL(formAction ?? history.currentLocation().fullPath, originStr());
          result = await submitOpts.onAction({
            formData,
            url,
            signal: activeSignal,
          });
        } else if (typeof fetch === 'function') {
          const targetUrl = formAction ?? history.currentLocation().fullPath;
          const resp = await doFetch(targetUrl, {
            method: formMethod.toUpperCase(),
            headers: {
              Accept: 'application/json',
              'x-sea-action': '1',
            },
            body: formData,
            signal: activeSignal,
          });
          const contentType = resp.headers.get('content-type') ?? '';
          const parsedBody = contentType.includes('application/json')
            ? await resp.json()
            : await resp.text();

          const isEnvelope =
            typeof parsedBody === 'object' &&
            parsedBody !== null &&
            (parsedBody as Partial<ActionResultEnvelope>).__seaAction === true;

          if (isEnvelope) {
            const env = parsedBody as ActionResultEnvelope;
            if (env.type === 'redirect' && env.location) {
              redirectLocation = env.location;
              result = env;
            } else if (env.type === 'failure') {
              isActionFailureResult = true;
              result = { ...(typeof env.data === 'object' && env.data !== null ? env.data : { value: env.data }), __seaActionFailure: true, status: env.status };
              actionDataSignal.set(env.data);
            } else if (env.type === 'error') {
              const err = new SeaRouterError(
                'ACTION_ERROR',
                env.error?.message ?? `Action failed (${env.status})`
              ) as SeaRouterError & { status?: number };
              err.status = env.status;
              throw err;
            } else {
              result = env.data;
            }
          } else {
            result = parsedBody;
          }
        }

        if (redirectLocation) {
          batch(() => {
            actionDataSignal.set(undefined);
            submittingSignal.set(false);
          });
          if (/^https?:\/\//i.test(redirectLocation)) {
            win?.location?.assign(redirectLocation);
          } else {
            await router.navigate(redirectLocation, { replace: true });
          }
          return result;
        }

        batch(() => {
          if (!isActionFailureResult) {
            actionDataSignal.set(result);
          }
          submittingSignal.set(false);
        });

        if (isActionFailureResult && didApplyOptimistic) {
          routeSignal.set({ ...routeSignal.peek(), data: prevData });
        }

        if (!isActionFailureResult) {
          if (submitOpts.invalidate !== undefined) {
            await router.invalidate(submitOpts.invalidate);
          } else if (submitOpts.revalidate !== false) {
            await router.revalidate();
          }
        }

        return result;
      } catch (err) {
        if (didApplyOptimistic) {
          routeSignal.set({ ...routeSignal.peek(), data: prevData });
        }
        if (!activeSignal.aborted) {
          batch(() => {
            submittingSignal.set(false);
          });
          if (!isAbortError(err)) {
            throw await formatClientError(
              err,
              buildLoaderUrl(current.location),
              current.route.id
            );
          }
        }
        throw err;
      }
    },

    async isReady(): Promise<void> {
      if (disposed) return;
      if (readyPromise) return readyPromise;

      readyPromise = (async () => {
        if (options.hooks?.init) {
          await ensureHooksInit();
        }
        const current = routeSignal.peek();
        if (initialReadyDone) {
          if (!hasUnresolvedLazy(current.route) && current.resolved) {
            return;
          }
          const resolved = await resolveRouteComponents(current.route);
          if (!disposed) {
            routeSignal.set({
              ...current,
              meta: getEffectiveMeta(current.route),
              resolved,
            });
          }
          return;
        }

        const controller = new AbortController();
        activeAbortController = controller;
        const myToken = ++navCounter;

        try {
          const result = await executeNavigationPipeline(
            current.location.fullPath,
            null,
            controller.signal,
            myToken,
            true,
            false
          );
          if (disposed || result.kind === 'aborted') return;
          if (result.kind === 'cancelled') {
            markRouterCancelled(router, true);
            navigatingSignal.set(false);
            initialReadyDone = true;
            return;
          }
          if (result.kind === 'loader-error') {
            commitRoute(result.match, 'none', undefined, undefined, result.error);
            initialReadyDone = true;
            return;
          }
          commitRoute(
            result.match,
            result.redirected ? 'replace' : 'none'
          );
          initialReadyDone = true;
        } finally {
          if (activeAbortController === controller) {
            activeAbortController = null;
          }
        }
      })();

      try {
        await readyPromise;
      } finally {
        readyPromise = null;
      }
    },

    updateManifest(nextManifest: RouteManifest): void {
      if (disposed) return;
      assertValidRouteManifest(nextManifest);
      currentManifest = nextManifest;
      matcher = createRouteMatcher(nextManifest);
      componentCache.clear();
      errorCache.clear();
      moduleMetaCache.clear();
      prefetchDataCache.clear();

      const current = routeSignal.peek();
      const nextMatch = toMatchedRoute(current.location.fullPath, current.data);

      if (!hasUnresolvedLazy(nextMatch.route)) {
        batch(() => {
          routeSignal.set({ ...nextMatch, resolved: getResolvedComponents(nextMatch.route) });
          errorSignal.set(null);
        });
        return;
      }

      const myToken = ++navCounter;
      void resolveRouteComponents(nextMatch.route)
        .then((resolved) => {
          if (disposed || myToken !== navCounter) return;
          batch(() => {
            routeSignal.set({
              ...nextMatch,
              meta: getEffectiveMeta(nextMatch.route),
              resolved,
            });
            errorSignal.set(null);
          });
        })
        .catch((err) => {
          if (disposed || myToken !== navCounter) return;
          errorSignal.set(err);
        });
    },

    getScrollPosition(pathOrRoute?: string): ScrollPosition | undefined {
      if (disposed) return undefined;
      const key = normalizeRouteKeyArg(pathOrRoute);
      const saved = routeScrollPositions.get(key);
      return saved ? { x: saved.x, y: saved.y } : undefined;
    },

    saveScrollPosition(pathOrRoute?: string): ScrollPosition | undefined {
      if (disposed || !win || scrollRestoration === 'none') return undefined;
      const pos = captureWindowScroll(win);
      const routeKey = normalizeRouteKeyArg(pathOrRoute);
      setBoundedScroll(routeScrollPositions, routeKey, pos);
      if (pathOrRoute === undefined) {
        const entryKey = activeEntryKey || getHistoryEntryKey(win);
        setBoundedScroll(entryScrollPositions, entryKey, pos);
      }
      if (persistScroll) {
        savePersistedScroll();
      }
      return { x: pos.x, y: pos.y };
    },

    clearScrollPositions(): void {
      entryScrollPositions.clear();
      routeScrollPositions.clear();
      if (persistScroll && win) {
        try {
          win.sessionStorage?.removeItem(scrollStorageKey);
        } catch {
          // Ignore sessionStorage errors
        }
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelPendingHashScroll();
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      for (const pc of prefetchControllers) {
        pc.abort();
      }
      prefetchControllers.clear();
      prefetchDataCache.clear();
      inflightPrefetches.clear();
      unlistenHistory();
      unlistenClicks();
      unlistenWindowScroll();
      unlistenHashChange();
      if (didOverrideHistoryScroll && win && prevHistoryScrollRestoration !== undefined) {
        try {
          win.history.scrollRestoration = prevHistoryScrollRestoration;
        } catch {
          // Ignore read-only history.scrollRestoration errors
        }
      }
      entryScrollPositions.clear();
      routeScrollPositions.clear();
      componentCache.clear();
      errorCache.clear();
      moduleMetaCache.clear();
      routeDependencies.clear();
      const ctxState = getRouterContextState();
      if (ctxState.activeRouter === router) {
        ctxState.activeRouter = null;
      }
    },
  };

  if (options.setAsActive !== false) {
    getRouterContextState().activeRouter = router;
  }

  if (getOwner()) {
    onCleanup(() => router.dispose());
  }

  return router;
}

/**
 * Creates a Router instance supporting either declarative route definitions
 * (`options.routes`) or precompiled route manifests (`options.manifest`).
 */
export function createRouter(options: RouterOptions): Router {
  let manifest: RouteManifest;
  if (options.manifest) {
    manifest = options.manifest;
  } else if (options.routes) {
    manifest = normalizeRoutes(options.routes, options.base, options.notFoundComponent);
  } else {
    throw new SeaRouterError(
      'INVALID_ROUTE_MANIFEST',
      'createRouter() requires either a "routes" definition array or a compiled "manifest".'
    );
  }
  return createCoreRouterFromManifest(manifest, options);
}

/**
 * Reactive accessor returning the currently matched route from the active router.
 */
export function currentRoute(): MatchedRoute {
  return requireActiveRouter('currentRoute').currentRoute();
}

/**
 * Reactive accessor returning route params or a specific parameter by key.
 */
export function params(): RouteParams;
export function params(key: string): string | undefined;
export function params(key?: string): RouteParams | string | undefined {
  const current = currentRoute();
  if (key === undefined) {
    return current.params;
  }
  return current.params[key];
}

/**
 * Reactive accessor returning parsed query parameters or a specific query key.
 */
export function query(): RouteQuery;
export function query(key: string): string | string[] | undefined;
export function query(key?: string): RouteQuery | string | string[] | undefined {
  const current = currentRoute();
  if (key === undefined) {
    return current.query;
  }
  return current.query[key];
}

/**
 * Reactive accessor returning the data resolved by the active route's `loader`.
 */
export function loaderData<T = unknown>(): T {
  return currentRoute().data as T;
}

/**
 * Reactive accessor returning the loaded route data (alias for `loaderData`).
 */
export function useRouteData<T = unknown>(): T {
  return currentRoute().data as T;
}

/**
 * Reactive accessor returning parent layout and route data inherited down the route tree.
 */
export function useParentData<T = Record<string, unknown>>(): T {
  return (currentRoute().data ?? {}) as T;
}

/**
 * Reactive accessor returning true while a navigation transition is in flight.
 */
export function isNavigating(): boolean {
  return requireActiveRouter('isNavigating').isNavigating();
}

/**
 * Reactive accessor returning the latest router transition error, if any.
 */
export function routeError(): unknown {
  return requireActiveRouter('routeError').error();
}

/**
 * Programmatic navigation helper delegating to the active router instance.
 */
export function navigate<P extends KnownRoutePath>(
  to: P | (string & {}),
  options?: NavigateOptions<P>
): Promise<boolean> {
  return requireActiveRouter('navigate').navigate(to, options);
}

export function revalidate(): Promise<boolean> {
  return requireActiveRouter('revalidate').revalidate();
}

export function back(): void {
  requireActiveRouter('back').back();
}

export function forward(): void {
  requireActiveRouter('forward').forward();
}

export function go(delta: number): void {
  requireActiveRouter('go').go(delta);
}

export function prefetch<P extends KnownRoutePath>(
  to: P | (string & {}),
  options?: NavigateOptions<P>
): Promise<void> {
  return requireActiveRouter('prefetch').prefetch(to, options);
}

export function isSubmitting(): boolean {
  return requireActiveRouter('isSubmitting').isSubmitting();
}

export function isRevalidating(): boolean {
  return requireActiveRouter('isRevalidating').isRevalidating();
}

export function invalidate(filter?: InvalidateFilter): Promise<boolean> {
  return requireActiveRouter('invalidate').invalidate(filter);
}

export function invalidateAll(): Promise<boolean> {
  return requireActiveRouter('invalidateAll').invalidateAll();
}

export function actionData<T = unknown>(): T | undefined {
  return requireActiveRouter('actionData').actionData() as T | undefined;
}

export function submit(
  target: HTMLFormElement | FormData,
  options?: SubmitOptions
): Promise<unknown> {
  return requireActiveRouter('submit').submit(target, options);
}


