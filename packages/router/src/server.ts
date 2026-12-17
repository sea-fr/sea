import {
  applyBasePath,
  buildPath,
  createHydrationScriptTag,
  createRouter,
  getActiveRouter,
  parseLocation,
  runWithRouter,
  SeaRouterError,
  serializeRouterError,
  type FormProps,
  type LinkProps,
  type MatchedRoute,
  type RouteDefinition,
  type RouteManifest,
  type Router,
  type RouterHydrationState,
  type RouterViewProps,
} from '@sea/router';
import {
  enqueueStreamingScript,
  getActiveRequestState,
  renderDocumentToReadableStream as serverRenderDocumentToReadableStream,
  renderToDocument as serverRenderToDocument,
  renderToReadableStream as serverRenderToReadableStream,
  renderToString as serverRenderToString,
  ssrAttr,
  ssrAwait as serverSsrAwait,
  ssrBoundary,
  ssrClassAttr,
  ssrDynamicComponent,
  ssrSlot,
  type SsrComponent,
  type SsrRenderResult,
  type SsrSlotsMap,
  type StreamTimeoutBehavior,
} from '@sea/server';
import {
  buildDeferredResolutionScript,
  extractStreamingHydrationPayload,
} from './hydration';
import { escapeHtml, isSafeUrl } from '@sea/shared';
import type { SeaComponent } from '@sea/types';
import {
  isRouterDevMode,
  renderDevRouteErrorHtml,
  type RouteErrorDevContext,
} from './dev';
import type { AwaitProps } from './types';
import type { RouterSsrDelegate } from './ssr-bridge';

export {
  DEFAULT_HYDRATION_GLOBAL,
  createHydrationScriptTag,
  deserializeHydrationError,
  serializeHydrationState,
  serializeRouterError,
} from '@sea/router';

export {
  ActionFailure,
  HttpError,
  Redirect,
  createRequestEvent,
  error,
  fail,
  isActionFailure,
  isHttpError,
  isRedirect,
  json,
  redirect,
  sequence,
  text,
  type Cookies,
  type Handle,
  type HandleError,
  type HandleFetch,
  type IsrInvalidationMode,
  type RequestEvent,
  type ResolveOptions,
  type ServerHooks,
  type ServerInvalidateOptions,
  type ServerInvalidateTarget,
} from '@sea/server/kit';

export interface SsrRouterViewProps extends RouterViewProps {
  readonly router?: Router;
}

export interface ResolveRouteRequestOptions {
  readonly routes?: readonly RouteDefinition[];
  readonly manifest?: RouteManifest;
  readonly base?: string;
  readonly url: string | URL | Request;
  readonly signal?: AbortSignal;
  readonly initialActionData?: unknown;
  readonly notFoundComponent?: SeaComponent<Record<string, unknown>>;
}

export interface RenderRouteOptions<P extends object = Record<string, unknown>> {
  readonly component?: SsrComponent<P> | SeaComponent<P>;
  readonly props?: P;
  readonly slots?: SsrSlotsMap;
  readonly fallback?: SsrComponent<Record<string, unknown>> | SeaComponent<Record<string, unknown>>;
}

export interface RenderRouteDocumentOptions<P extends object = Record<string, unknown>>
  extends RenderRouteOptions<P> {
  readonly title?: string;
  readonly lang?: string;
  readonly head?: string;
  readonly rootId?: string;
  readonly clientScript?: string;
  readonly hydrationGlobal?: string;
  readonly includeHydrationState?: boolean;
}

export interface SsrRouteRenderResult extends SsrRenderResult {
  readonly hydrationState: RouterHydrationState;
  readonly hydrationScript: string;
}

export interface RenderRouteStreamOptions {
  readonly signal?: AbortSignal;
  readonly onError?: (err: unknown) => void;
  readonly nonce?: string;
  readonly timeoutMs?: number;
  readonly timeoutBehavior?: StreamTimeoutBehavior;
  readonly hydrationMode?: 'full' | 'selective';
  readonly streamDeferredData?: boolean;
  readonly onShellReady?: () => void;
  readonly onAllReady?: () => void;
  readonly onTimeout?: () => void;
}

export interface ResolveRouteRequestResult {
  readonly router: Router;
  readonly matched: MatchedRoute;
  readonly status: number;
  readonly redirected: boolean;
  readonly redirectTo?: string;
  readonly cancelled: boolean;
  readonly isNotFound: boolean;
  readonly error: unknown;
  readonly hydrationState: RouterHydrationState;
  getHydrationScript(globalKey?: string): string;
  render<P extends object = Record<string, unknown>>(
    options?: RenderRouteOptions<P>
  ): SsrRouteRenderResult;
  renderToDocument<P extends object = Record<string, unknown>>(
    options?: RenderRouteDocumentOptions<P>
  ): string;
  renderToStream<P extends object = Record<string, unknown>>(
    options?: RenderRouteOptions<P> & RenderRouteStreamOptions
  ): ReadableStream<Uint8Array>;
  renderDocumentToStream<P extends object = Record<string, unknown>>(
    options?: RenderRouteDocumentOptions<P> & RenderRouteStreamOptions
  ): ReadableStream<Uint8Array>;
  dispose(): void;
}

function createSsrDefaultNotFoundView(router: Router): SsrComponent<Record<string, unknown>> {
  return function DefaultSsrNotFoundView(): string {
    const match = router.currentRoute();
    return `<div class="sea-router-not-found"><h1>404 - Not Found</h1><p>No route matches &quot;${escapeHtml(match.location.pathname)}&quot;.</p></div>`;
  };
}

function renderSsrDefaultErrorHtml(err: unknown, ctx?: RouteErrorDevContext): string {
  if (isRouterDevMode()) {
    return renderDevRouteErrorHtml(err, ctx);
  }
  const message = err instanceof Error ? err.message : String(err);
  return `<div class="sea-router-error"><h2>Route Error</h2><p>${escapeHtml(message)}</p><button type="button">Retry</button></div>`;
}

function renderSsrLevel(
  router: Router,
  depth: number,
  fallback: SsrComponent<Record<string, unknown>> | undefined,
  defaultNotFound: SsrComponent<Record<string, unknown>>
): string {
  return ssrBoundary(
    () =>
      ssrDynamicComponent(
        () => {
          const match = router.currentRoute();
          const resolved = match.resolved ?? router.getResolvedComponents(match.route);
          const layouts = resolved.layouts;

          if (depth < layouts.length) {
            return layouts[depth] as unknown as SsrComponent<Record<string, unknown>>;
          }

          if (depth === layouts.length) {
            const transitionErr = router.error();
            if (transitionErr !== null && transitionErr !== undefined) {
              return () => {
                throw transitionErr;
              };
            }
            return ((resolved.component as unknown as SsrComponent<Record<string, unknown>>) ??
              fallback ??
              defaultNotFound);
          }

          return null;
        },
        {},
        {
          default: () => renderSsrLevel(router, depth + 1, fallback, defaultNotFound),
        }
      ),
    (err: unknown) => {
      const match = router.currentRoute();
      const resolved = match.resolved ?? router.getResolvedComponents(match.route);
      if (resolved.errorBoundary) {
        const eb = resolved.errorBoundary as unknown as SsrComponent<{
          error: unknown;
          reset: () => void;
        }>;
        return eb({ error: err, reset: () => {} });
      }
      const transitionErr = router.error();
      const phase: RouteErrorDevContext['phase'] =
        transitionErr != null && err === transitionErr
          ? 'loader/guard'
          : depth < resolved.layouts.length
            ? 'layout'
            : 'page';
      const targetComp =
        phase === 'layout' ? resolved.layouts[depth] : resolved.component;
      const targetEntry =
        phase === 'layout' ? match.route.layoutChain[depth] : match.route.component;

      return renderSsrDefaultErrorHtml(err, {
        routePath: match.route.fullPath,
        fullPath: match.location.fullPath,
        phase,
        component: targetComp,
        componentId: targetEntry?.id,
        sourceFile: targetEntry?.sourceFile,
      });
    }
  );
}

/**
 * Server-side equivalent of `<RouterView />` emitting hydration-compatible block markers.
 */
export function ssrRouterView(props?: SsrRouterViewProps): string {
  const router = props?.router ?? getActiveRouter();
  if (!router) {
    throw new SeaRouterError(
      'ROUTER_CONTEXT_MISSING',
      'ssrRouterView requires an active router. Pass a router prop or run inside resolveRouteRequest()/runWithRouter().'
    );
  }
  const fallback = props?.fallback as unknown as SsrComponent<Record<string, unknown>> | undefined;
  return runWithRouter(router, () =>
    renderSsrLevel(router, 0, fallback, createSsrDefaultNotFoundView(router))
  );
}

/**
 * Server-side equivalent of `<Link />` emitting matching `href`, active classes, and `aria-current`.
 */
export function ssrLink(props: LinkProps, slots?: SsrSlotsMap): string {
  const router = getActiveRouter();
  const rawTarget = props.to ?? props.href ?? '';
  const isExternal =
    /^https?:\/\//i.test(rawTarget) ||
    rawTarget.startsWith('//') ||
    rawTarget.startsWith('mailto:') ||
    rawTarget.startsWith('tel:');

  const base = router ? router.base : '/';
  let targetPath = rawTarget;

  if (!isExternal && rawTarget) {
    targetPath = buildPath(rawTarget, {
      params: props.params,
      query: props.query,
      hash: props.hash,
    });
  }

  let hrefVal = targetPath;
  if (!isExternal && router && base !== '/') {
    if (!hrefVal.startsWith(base)) {
      const cleanBase = base.replace(/\/+$/, '');
      const cleanPath = hrefVal.startsWith('/') ? hrefVal : `/${hrefVal}`;
      hrefVal = `${cleanBase}${cleanPath}`;
    }
  }

  const attrs: string[] = [];
  const safeHref = hrefVal && isSafeUrl(hrefVal) ? hrefVal : '#';
  attrs.push(ssrAttr('href', safeHref));
  if (props.id) attrs.push(ssrAttr('id', props.id));
  if (props.target) attrs.push(ssrAttr('target', props.target));
  if (props.rel) attrs.push(ssrAttr('rel', props.rel));
  if (props.download !== undefined) attrs.push(ssrAttr('download', props.download));
  if (props.title) attrs.push(ssrAttr('title', props.title));
  if (props.style) attrs.push(ssrAttr('style', props.style));

  const reservedKeys = new Set([
    'to',
    'href',
    'params',
    'query',
    'hash',
    'replace',
    'class',
    'activeClass',
    'exactActiveClass',
    'ariaCurrent',
    'prefetch',
    'viewTransition',
    'target',
    'rel',
    'download',
    'title',
    'id',
    'style',
    'children',
  ]);

  for (const [key, val] of Object.entries(props)) {
    if (!reservedKeys.has(key) && val !== undefined && val !== null) {
      attrs.push(ssrAttr(key, val));
    }
  }

  if (!isExternal && router) {
    const activeClass = props.activeClass ?? 'router-link-active';
    const exactActiveClass = props.exactActiveClass ?? 'router-link-exact-active';
    const currentPath = router.currentRoute().location.pathname;
    const targetPathname = parseLocation(targetPath, base).pathname;
    const isExact = currentPath === targetPathname;
    const isActive =
      isExact ||
      (targetPathname !== '/' && currentPath.startsWith(`${targetPathname}/`));

    const toggles: Array<[string, unknown]> = [];
    if (activeClass) {
      for (const cls of activeClass.split(/\s+/).filter(Boolean)) {
        toggles.push([cls, isActive]);
      }
    }
    if (exactActiveClass) {
      for (const cls of exactActiveClass.split(/\s+/).filter(Boolean)) {
        toggles.push([cls, isExact]);
      }
    }
    attrs.push(ssrClassAttr(props.class ?? '', toggles));
    if (isExact) {
      attrs.push(ssrAttr('aria-current', props.ariaCurrent ?? 'page'));
    }
  } else if (props.class) {
    attrs.push(ssrAttr('class', props.class));
  }

  const innerHtml = slots?.default
    ? ssrSlot(slots, 'default')
    : props.children !== undefined
      ? escapeHtml(props.children)
      : '';

  return `<a${attrs.join('')}>${innerHtml}</a>`;
}

/**
 * Server-side equivalent of `<Form />` emitting progressive enhancement attributes.
 */
export function ssrForm(props: FormProps, slots?: SsrSlotsMap): string {
  const attrs: string[] = [];
  const methodAttr = (props.method ?? 'post').toLowerCase();

  if (props.action) {
    attrs.push(ssrAttr('action', props.action));
  }
  attrs.push(ssrAttr('method', methodAttr));
  if (props.id) attrs.push(ssrAttr('id', props.id));
  if (props.class) attrs.push(ssrAttr('class', props.class));
  if (props.style) attrs.push(ssrAttr('style', props.style));
  if (props.target) attrs.push(ssrAttr('target', props.target));
  if (props.encType) attrs.push(ssrAttr('enctype', props.encType));

  const reservedKeys = new Set([
    'action',
    'method',
    'replace',
    'revalidate',
    'onAction',
    'onSubmit',
    'resetOnSuccess',
    'class',
    'id',
    'style',
    'target',
    'encType',
    'children',
  ]);

  for (const [key, val] of Object.entries(props)) {
    if (!reservedKeys.has(key) && val !== undefined && val !== null) {
      attrs.push(ssrAttr(key, val));
    }
  }

  const innerHtml = slots?.default
    ? ssrSlot(slots, 'default')
    : props.children !== undefined
      ? escapeHtml(props.children)
      : '';

  return `<form${attrs.join('')}>${innerHtml}</form>`;
}

function toSsrFragment(val: unknown): string {
  if (val === null || val === undefined || val === false) return '';
  return String(val);
}

/**
 * Server-side equivalent of `<Await />` supporting out-of-order streaming chunks.
 */
export function ssrAwait<T = unknown>(
  props: AwaitProps<T>,
  slots?: Record<string, (...args: unknown[]) => unknown>
): string {
  return serverSsrAwait<T>(props.resolve, {
    pending: () => {
      if (props.pending) return toSsrFragment(props.pending());
      if (slots?.pending) return toSsrFragment(slots.pending());
      return '';
    },
    then: (val: T) => {
      if (props.then) return toSsrFragment(props.then(val));
      if (slots?.then) return toSsrFragment(slots.then(val));
      if (slots?.default) return toSsrFragment(slots.default(val));
      return escapeHtml(val);
    },
    catch: (err: unknown) => {
      if (props.catch) return toSsrFragment(props.catch(err));
      if (slots?.catch) return toSsrFragment(slots.catch(err));
      return escapeHtml(err instanceof Error ? err.message : String(err ?? 'Error'));
    },
  });
}

// Register universal SSR delegate for RouterView / Link / Form / Await inside compiled `.sea` components
(globalThis as Record<symbol, RouterSsrDelegate | null>)[Symbol.for('@sea/router/ssrDelegate')] = {
  isSsrActive: () => getActiveRequestState() !== null,
  renderRouterView: (props) => ssrRouterView(props),
  renderLink: (props, slots) => ssrLink(props, slots as SsrSlotsMap | undefined),
  renderForm: (props, slots) => ssrForm(props, slots as SsrSlotsMap | undefined),
  renderAwait: (props, slots) => ssrAwait(props, slots),
};

function extractRequestUrl(input: string | URL | Request): {
  rawUrl: string;
  requestSignal?: AbortSignal;
} {
  if (typeof input === 'string') {
    return { rawUrl: input };
  }
  if (input instanceof URL) {
    return { rawUrl: `${input.pathname}${input.search}${input.hash}` };
  }
  const parsed = new URL(input.url);
  return {
    rawUrl: `${parsed.pathname}${parsed.search}${parsed.hash}`,
    requestSignal: input.signal,
  };
}

function createSsrAbortError(): Error {
  const err = new Error('The SSR route request was aborted.');
  err.name = 'AbortError';
  return err;
}

function extractErrorHttpStatus(err: unknown): number {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 599) {
      return status;
    }
  }
  return 500;
}

function buildHydrationStateFromRouter(router: Router): RouterHydrationState {
  const matched = router.currentRoute();
  const err = router.error();
  const resolved = matched.resolved ?? router.getResolvedComponents(matched.route);
  return {
    url: matched.location.fullPath,
    routeId: matched.route.id,
    data: matched.data,
    error:
      err != null
        ? serializeRouterError(err, {
            routePath: matched.route.fullPath,
            fullPath: matched.location.fullPath,
            phase: 'loader/guard',
            component: resolved.component,
            componentId: matched.route.component?.id,
            sourceFile: matched.route.component?.sourceFile,
          })
        : null,
  };
}

/**
 * Renders a resolved request-scoped router to an HTML fragment string (`{ html, css, head, hydrationState, hydrationScript }`).
 */
export function renderRouteToString<P extends object = Record<string, unknown>>(
  router: Router,
  options: RenderRouteOptions<P> = {}
): SsrRouteRenderResult {
  const hydrationState = buildHydrationStateFromRouter(router);
  const hydrationScript = createHydrationScriptTag(hydrationState);

  const rootComponent: SsrComponent<P> = options.component
    ? (options.component as unknown as SsrComponent<P>)
    : ((() =>
        ssrRouterView({
          router,
          fallback: options.fallback as SeaComponent<Record<string, unknown>> | undefined,
        })) as unknown as SsrComponent<P>);

  const rendered = runWithRouter(router, () =>
    serverRenderToString(rootComponent, (options.props ?? {}) as P, options.slots ?? {})
  );

  return {
    ...rendered,
    hydrationState,
    hydrationScript,
  };
}

/**
 * Renders a resolved request-scoped router into a complete HTML5 document including inline loader hydration state.
 */
export function renderRouteToDocument<P extends object = Record<string, unknown>>(
  router: Router,
  options: RenderRouteDocumentOptions<P> = {}
): string {
  const hydrationState = buildHydrationStateFromRouter(router);
  const includeHydration = options.includeHydrationState !== false;
  const hydrationScript = includeHydration
    ? createHydrationScriptTag(hydrationState, options.hydrationGlobal)
    : '';

  const combinedHead = [options.head ?? '', hydrationScript].filter(Boolean).join('\n');

  const rootComponent: SsrComponent<P> = options.component
    ? (options.component as unknown as SsrComponent<P>)
    : ((() =>
        ssrRouterView({
          router,
          fallback: options.fallback as SeaComponent<Record<string, unknown>> | undefined,
        })) as unknown as SsrComponent<P>);

  return runWithRouter(router, () =>
    serverRenderToDocument({
      component: rootComponent,
      props: options.props,
      slots: options.slots,
      title: options.title,
      lang: options.lang,
      head: combinedHead,
      rootId: options.rootId,
      clientScript: options.clientScript,
    })
  );
}

/**
 * Streams a resolved request-scoped router's HTML fragment as a Web `ReadableStream<Uint8Array>`.
 */
export function renderRouteToReadableStream<P extends object = Record<string, unknown>>(
  router: Router,
  options: RenderRouteOptions<P> & RenderRouteStreamOptions = {}
): ReadableStream<Uint8Array> {
  const rootComponent: SsrComponent<P> = options.component
    ? (options.component as unknown as SsrComponent<P>)
    : ((() =>
        ssrRouterView({
          router,
          fallback: options.fallback as SeaComponent<Record<string, unknown>> | undefined,
        })) as unknown as SsrComponent<P>);

  return runWithRouter(router, () =>
    serverRenderToReadableStream(rootComponent, (options.props ?? {}) as P, options.slots ?? {}, {
      signal: options.signal,
      onError: options.onError,
      nonce: options.nonce,
      timeoutMs: options.timeoutMs,
      timeoutBehavior: options.timeoutBehavior,
      hydrationMode: options.hydrationMode,
      onShellReady: options.onShellReady,
      onAllReady: options.onAllReady,
      onTimeout: options.onTimeout,
    })
  );
}

/**
 * Streams a complete HTML5 document with chunked head/body/hydration payload via Web `ReadableStream<Uint8Array>`.
 */
export function renderRouteDocumentToReadableStream<P extends object = Record<string, unknown>>(
  router: Router,
  options: RenderRouteDocumentOptions<P> & RenderRouteStreamOptions = {}
): ReadableStream<Uint8Array> {
  const rawHydrationState = buildHydrationStateFromRouter(router);
  const includeHydration = options.includeHydrationState !== false;
  const shouldStreamDeferred = includeHydration && options.streamDeferredData !== false;

  const { sanitizedState, deferred } = shouldStreamDeferred
    ? extractStreamingHydrationPayload(rawHydrationState)
    : { sanitizedState: rawHydrationState, deferred: [] };

  const hydrationScript = includeHydration
    ? createHydrationScriptTag(sanitizedState, options.hydrationGlobal, {
        nonce: options.nonce,
        bootstrapDeferredBus: deferred.length > 0,
      })
    : '';

  const combinedHead = [options.head ?? '', hydrationScript].filter(Boolean).join('\n');

  const innerRootComponent: SsrComponent<P> = options.component
    ? (options.component as unknown as SsrComponent<P>)
    : ((() =>
        ssrRouterView({
          router,
          fallback: options.fallback as SeaComponent<Record<string, unknown>> | undefined,
        })) as unknown as SsrComponent<P>);

  const rootComponent: SsrComponent<P> =
    deferred.length > 0
      ? ((props: P, slots?: SsrSlotsMap) => {
          for (const entry of deferred) {
            enqueueStreamingScript(
              entry.promise.then(
                (val) => buildDeferredResolutionScript(entry.id, true, val),
                (err) => buildDeferredResolutionScript(entry.id, false, err)
              )
            );
          }
          return innerRootComponent(props, slots);
        }) as SsrComponent<P>
      : innerRootComponent;

  return runWithRouter(router, () =>
    serverRenderDocumentToReadableStream({
      component: rootComponent,
      props: options.props,
      slots: options.slots,
      title: options.title,
      lang: options.lang,
      head: combinedHead,
      rootId: options.rootId,
      clientScript: options.clientScript,
      signal: options.signal,
      onError: options.onError,
      nonce: options.nonce,
      timeoutMs: options.timeoutMs,
      timeoutBehavior: options.timeoutBehavior,
      hydrationMode: options.hydrationMode,
      onShellReady: options.onShellReady,
      onAllReady: options.onAllReady,
      onTimeout: options.onTimeout,
    })
  );
}

/**
 * Executes request-scoped SSR route matching, sequential route guards, and data loaders
 * for Node.js, Bun, or Web Fetch runtimes without polluting global client state.
 */
export async function resolveRouteRequest(
  options: ResolveRouteRequestOptions
): Promise<ResolveRouteRequestResult> {
  const { rawUrl, requestSignal } = extractRequestUrl(options.url);
  const activeSignals = [options.signal, requestSignal].filter(
    (s): s is AbortSignal => Boolean(s)
  );

  if (activeSignals.some((s) => s.aborted)) {
    throw createSsrAbortError();
  }

  const base = options.manifest?.base ?? options.base ?? '/';
  const requestedLoc = parseLocation(rawUrl, base);

  const router = createRouter({
    routes: options.routes,
    manifest: options.manifest,
    base: options.base,
    notFoundComponent: options.notFoundComponent,
    initialUrl: requestedLoc.fullPath,
    initialActionData: options.initialActionData,
    setAsActive: false,
    interceptLinks: false,
    scrollRestoration: 'none',
    ssr: true,
  });

  const onAbort = (): void => {
    router.dispose();
  };
  for (const sig of activeSignals) {
    sig.addEventListener('abort', onAbort, { once: true });
  }

  try {
    await router.isReady();
    if (activeSignals.some((s) => s.aborted)) {
      throw createSsrAbortError();
    }
  } catch (err) {
    if (activeSignals.some((s) => s.aborted)) {
      router.dispose();
      throw createSsrAbortError();
    }
    router.dispose();
    throw err;
  } finally {
    for (const sig of activeSignals) {
      sig.removeEventListener('abort', onAbort);
    }
  }

  const matched = router.currentRoute();
  const err = router.error();
  const cancelledSet = (globalThis as Record<symbol, WeakSet<object> | undefined>)[
    Symbol.for('@sea/router/cancelledRouters')
  ];
  const cancelled = cancelledSet ? cancelledSet.has(router) : false;
  const redirected = !cancelled && matched.location.fullPath !== requestedLoc.fullPath;
  const redirectTo = redirected
    ? `${applyBasePath(matched.location.pathname, router.base)}${matched.location.search}${matched.location.hash}`
    : undefined;

  let status = 200;
  if (cancelled) {
    status = 403;
  } else if (redirected) {
    status = 302;
  } else if (err != null) {
    status = extractErrorHttpStatus(err);
  } else if (matched.isNotFound) {
    status = 404;
  }

  const hydrationState = buildHydrationStateFromRouter(router);

  return {
    router,
    matched,
    status,
    redirected,
    redirectTo,
    cancelled,
    isNotFound: matched.isNotFound,
    error: err,
    hydrationState,
    getHydrationScript(globalKey?: string): string {
      return createHydrationScriptTag(hydrationState, globalKey);
    },
    render<P extends object = Record<string, unknown>>(
      renderOptions?: RenderRouteOptions<P>
    ): SsrRouteRenderResult {
      return renderRouteToString(router, renderOptions);
    },
    renderToDocument<P extends object = Record<string, unknown>>(
      docOptions?: RenderRouteDocumentOptions<P>
    ): string {
      return renderRouteToDocument(router, docOptions);
    },
    renderToStream<P extends object = Record<string, unknown>>(
      streamOptions?: RenderRouteOptions<P> & RenderRouteStreamOptions
    ): ReadableStream<Uint8Array> {
      return renderRouteToReadableStream(router, streamOptions);
    },
    renderDocumentToStream<P extends object = Record<string, unknown>>(
      docStreamOptions?: RenderRouteDocumentOptions<P> & RenderRouteStreamOptions
    ): ReadableStream<Uint8Array> {
      return renderRouteDocumentToReadableStream(router, docStreamOptions);
    },
    dispose(): void {
      router.dispose();
    },
  };
}
