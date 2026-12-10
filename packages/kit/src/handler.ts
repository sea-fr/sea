import {
  ROUTE_MANIFEST_VERSION,
  createRouteMatcher,
  type ActionResultEnvelope,
  type CompiledRouteRecord,
  type RouteManifest,
} from '@sea/router';
import {
  resolveRouteRequest,
  renderRouteDocumentToReadableStream,
} from '@sea/router/server';
import {
  applyEventHeadersToResponse,
  createRequestEvent,
  invokeHandleError,
  isActionFailure,
  isHttpError,
  isRedirect,
  json,
  renderDefaultHttpErrorDocument,
  type RequestEvent,
  type ResolveOptions,
  type ServerHooks,
  type ServerInvalidateOptions,
  type ServerInvalidateTarget,
  type ServerLoadEvent,
} from '@sea/server/kit';
import { escapeAttr } from '@sea/shared';
import {
  buildIsrCacheControlHeader,
  buildIsrCacheKey,
  constantTimeEqual,
  createIsrCoordinator,
  normalizeDependsTag,
  normalizeRouteIsrConfig,
  type NormalizedIsrConfig,
} from './isr';
import type {
  IsrCacheEntry,
  IsrCacheStatus,
  IsrStore,
  SeaKitHandlerOptions,
  ServerManifest,
  ServerManifestEndpoint,
  ServerManifestRoute,
  ServerRouteModule,
} from './types';

function stripBaseFromPathname(pathname: string, base: string): string {
  if (!base || base === '/') return pathname || '/';
  const cleanBase = base.replace(/\/+$/, '');
  if (pathname === cleanBase || pathname === `${cleanBase}/`) {
    return '/';
  }
  if (pathname.startsWith(`${cleanBase}/`)) {
    return pathname.slice(cleanBase.length);
  }
  return pathname || '/';
}

function isApiAcceptsJson(request: Request): boolean {
  if (request.headers.get('x-sea-action') === '1') return true;
  if (request.headers.get('x-sea-data') === '1') return true;
  const accept = request.headers.get('accept') ?? '';
  return accept.includes('application/json');
}

function verifyCsrfOrigin(request: Request, url: URL): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const originHeader = request.headers.get('origin');
  if (!originHeader || originHeader === 'null') {
    // Allow same-origin CLI / test requests that omit Origin unless explicitly cross-site
    return originHeader !== 'null';
  }

  const forwardedHost = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const forwardedProto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
  const expectedOrigin = forwardedHost ? `${forwardedProto}://${forwardedHost}` : url.origin;

  return originHeader === expectedOrigin || originHeader === url.origin;
}

function parseNamedActionFromUrl(url: URL): string {
  for (const key of url.searchParams.keys()) {
    if (key.startsWith('/')) {
      const name = key.slice(1).trim();
      return name.length > 0 ? name : 'default';
    }
  }
  return 'default';
}

function isPromiseLike(val: unknown): val is PromiseLike<unknown> {
  return (
    val !== null &&
    (typeof val === 'object' || typeof val === 'function') &&
    typeof (val as { then?: unknown }).then === 'function'
  );
}

const EMPTY_RECORD: Readonly<Record<string, unknown>> = Object.freeze({});
const EMPTY_MODULES: readonly ServerRouteModule[] = Object.freeze([]);

async function resolveDeferredObject(data: unknown): Promise<unknown> {
  if (isPromiseLike(data)) {
    return resolveDeferredObject(await data);
  }
  if (Array.isArray(data)) {
    let hasPromise = false;
    for (let i = 0; i < data.length; i++) {
      if (isPromiseLike(data[i])) {
        hasPromise = true;
        break;
      }
    }
    if (!hasPromise) return data;
    return Promise.all(data.map((item) => resolveDeferredObject(item)));
  }
  if (data !== null && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const keys = Object.keys(obj);
    let hasPromise = false;
    for (let i = 0; i < keys.length; i++) {
      if (isPromiseLike(obj[keys[i]!])) {
        hasPromise = true;
        break;
      }
    }
    if (!hasPromise) return data;
    const out: Record<string, unknown> = { ...obj };
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      const v = obj[k];
      if (isPromiseLike(v)) {
        out[k] = await resolveDeferredObject(v);
      }
    }
    return out;
  }
  return data;
}

interface ServerLoadersOutcome {
  readonly mergedData: Record<string, unknown> | undefined;
  readonly layoutOnlyData: Record<string, unknown>;
  readonly layoutModules: readonly ServerRouteModule[];
  readonly pageModule: ServerRouteModule | undefined;
}

async function runServerLoaders(
  route: ServerManifestRoute,
  event: RequestEvent,
  cachedPageModule?: ServerRouteModule
): Promise<ServerLoadersOutcome> {
  const layoutEntries = route.layoutServerChain ?? [];
  if (layoutEntries.length === 0 && !route.loadServer && cachedPageModule === undefined) {
    return {
      mergedData: undefined,
      layoutOnlyData: EMPTY_RECORD,
      layoutModules: EMPTY_MODULES,
      pageModule: undefined,
    };
  }

  const [layoutModules, pageModule] = await Promise.all([
    layoutEntries.length > 0
      ? Promise.all(layoutEntries.map((entry) => entry.load()))
      : Promise.resolve(EMPTY_MODULES),
    cachedPageModule !== undefined
      ? cachedPageModule
      : route.loadServer
        ? route.loadServer()
        : undefined,
  ]);

  let hasAnyLoadFn = Boolean(pageModule && (pageModule.load || pageModule.loader));
  if (!hasAnyLoadFn) {
    for (let i = 0; i < layoutModules.length; i++) {
      const mod = layoutModules[i]!;
      if (mod.load || mod.loader) {
        hasAnyLoadFn = true;
        break;
      }
    }
  }

  if (!hasAnyLoadFn) {
    return {
      mergedData: undefined,
      layoutOnlyData: EMPTY_RECORD,
      layoutModules,
      pageModule,
    };
  }

  const layoutPromises: Array<Promise<unknown>> = [];

  for (let i = 0; i < layoutModules.length; i++) {
    const mod = layoutModules[i]!;
    const fn = mod.load ?? mod.loader;
    const ancestorPromises = layoutPromises.slice(0, i);

    const p = (async () => {
      if (typeof fn !== 'function') return undefined;
      const loadEvent: ServerLoadEvent = {
        ...event,
        parent: async () => {
          const resolvedAncestors = await Promise.all(ancestorPromises);
          const merged: Record<string, unknown> = {};
          for (const item of resolvedAncestors) {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              Object.assign(merged, item as Record<string, unknown>);
            }
          }
          return merged;
        },
      };
      return fn(loadEvent);
    })();

    // Prevent unhandled rejection noise if an outer layout throws redirect()/error() while sibling promises settle
    p.catch(() => {});
    layoutPromises.push(p);
  }

  let pagePromise: Promise<unknown> | undefined;
  const pageFn = pageModule?.load ?? pageModule?.loader;
  if (typeof pageFn === 'function') {
    const allLayoutPromises = layoutPromises.slice();
    pagePromise = (async () => {
      const loadEvent: ServerLoadEvent = {
        ...event,
        parent: async () => {
          const resolvedLayouts = await Promise.all(allLayoutPromises);
          const merged: Record<string, unknown> = {};
          for (const item of resolvedLayouts) {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              Object.assign(merged, item as Record<string, unknown>);
            }
          }
          return merged;
        },
      };
      return pageFn(loadEvent);
    })();
    pagePromise.catch(() => {});
  }

  const allPromises = pagePromise ? [...layoutPromises, pagePromise] : layoutPromises;
  const settled = await Promise.allSettled(allPromises);

  // Rethrow the outermost rejection deterministically (e.g. root auth redirect wins over inner failures)
  for (const result of settled) {
    if (result.status === 'rejected') {
      throw result.reason;
    }
  }

  const layoutOnlyData: Record<string, unknown> = {};
  const parentAccumulator: Record<string, unknown> = {};
  let hasAny = false;

  for (let i = 0; i < layoutPromises.length; i++) {
    const res = (settled[i] as PromiseFulfilledResult<unknown>).value;
    if (res !== undefined && res !== null) {
      hasAny = true;
      if (typeof res === 'object' && !Array.isArray(res)) {
        Object.assign(layoutOnlyData, res as Record<string, unknown>);
        Object.assign(parentAccumulator, res as Record<string, unknown>);
      }
    }
  }

  if (pagePromise) {
    const pageRes = (settled[settled.length - 1] as PromiseFulfilledResult<unknown>).value;
    if (pageRes !== undefined && pageRes !== null) {
      hasAny = true;
      if (typeof pageRes === 'object' && !Array.isArray(pageRes)) {
        Object.assign(parentAccumulator, pageRes as Record<string, unknown>);
      }
    }
  }

  return {
    mergedData: hasAny ? parentAccumulator : undefined,
    layoutOnlyData,
    layoutModules,
    pageModule,
  };
}

function buildActionResponseEnvelope(
  envelope: ActionResultEnvelope,
  status = 200
): Response {
  return new Response(JSON.stringify(envelope), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'x-sea-action-result': '1',
      'cache-control': 'no-store',
    },
  });
}

function pipeStreamThroughTransformChunk(
  source: ReadableStream<Uint8Array>,
  transformPageChunk: NonNullable<ResolveOptions['transformPageChunk']>
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const reader = source.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        const finalTail = decoder.decode();
        const transformed = await transformPageChunk({
          html: finalTail,
          done: true,
        });
        if (transformed) {
          controller.enqueue(encoder.encode(transformed));
        }
        controller.close();
        return;
      }
      const chunkText = decoder.decode(value, { stream: true });
      const transformed = await transformPageChunk({
        html: chunkText,
        done: false,
      });
      if (transformed) {
        controller.enqueue(encoder.encode(transformed));
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export type SeaRequestHandler = (
  request: Request,
  platform?: Record<string, unknown>,
  getClientAddress?: () => string
) => Promise<Response>;

/**
 * Creates a Web Standard `(request: Request) => Promise<Response>` full-stack SeaKit handler.
 * Works identically across Node.js HTTP, Vite Dev SSR, Cloudflare Workers, Vercel Edge, and SSG Prerender.
 */
export function createSeaHandler(
  manifest: ServerManifest,
  options: SeaKitHandlerOptions = {}
): SeaRequestHandler {
  const base = manifest.base ?? '/';

  const routeManifest: RouteManifest = {
    version: ROUTE_MANIFEST_VERSION,
    base,
    routes: manifest.routes as unknown as readonly CompiledRouteRecord[],
    notFound: manifest.notFound,
    paramMatchers: manifest.paramMatchers,
    preSorted: true,
  };
  const pageMatcher = createRouteMatcher(routeManifest);

  const routeIndexById = new Map<string, number>(
    manifest.routes.map((r, i) => [r.id, i])
  );

  const staticHeadParts: string[] = [];
  if (options.clientStylesheets) {
    for (const cssHref of options.clientStylesheets) {
      staticHeadParts.push(
        `<link rel="stylesheet" href="${escapeAttr(cssHref)}" />`
      );
    }
  }
  if (options.head) {
    staticHeadParts.push(options.head);
  }
  const staticHeadStr = staticHeadParts.join('\n');

  const endpointRecords: CompiledRouteRecord[] = manifest.endpoints.map((ep) => ({
    id: ep.id,
    fullPath: ep.fullPath,
    segments: ep.segments,
    score: ep.score,
    isIndex: false,
    isCatchAll: ep.isCatchAll,
    isNotFound: false,
    layoutChain: [],
    guardChain: [],
    meta: {},
  }));
  const endpointMatcher =
    endpointRecords.length > 0
      ? createRouteMatcher({
          version: ROUTE_MANIFEST_VERSION,
          base,
          routes: endpointRecords,
          paramMatchers: manifest.paramMatchers,
          preSorted: true,
        })
      : null;

  const endpointById = new Map<string, ServerManifestEndpoint>(
    manifest.endpoints.map((ep) => [ep.id, ep])
  );
  const routeById = new Map<string, ServerManifestRoute>(
    manifest.routes.map((r) => [r.id, r])
  );

  const isrOption = options.isr;
  const isrCoordinator =
    isrOption !== false &&
    (typeof isrOption !== 'object' ||
      'get' in isrOption ||
      isrOption.enabled !== false)
      ? createIsrCoordinator(isrOption ?? {})
      : null;
  const revalidatePath =
    isrCoordinator?.options.revalidateEndpoint === false
      ? null
      : (isrCoordinator?.options.revalidateEndpoint ?? '/_sea/revalidate');
  const internalRevalidateRequests = new WeakSet<Request>();

  const getRuntimeBypassToken = (routeBypass?: string): string | undefined => {
    if (routeBypass) return routeBypass;
    if (isrCoordinator?.options.bypassToken) return isrCoordinator.options.bypassToken;
    const dynEnv = (globalThis as { __SEA_DYNAMIC_ENV__?: Record<string, unknown> })
      .__SEA_DYNAMIC_ENV__;
    if (typeof dynEnv?.SEA_REVALIDATE_TOKEN === 'string' && dynEnv.SEA_REVALIDATE_TOKEN) {
      return dynEnv.SEA_REVALIDATE_TOKEN;
    }
    if (typeof process !== 'undefined' && process.env?.SEA_REVALIDATE_TOKEN) {
      return process.env.SEA_REVALIDATE_TOKEN;
    }
    return undefined;
  };

  let cachedHooks: ServerHooks | null = options.hooks ?? null;
  let initPromise: Promise<void> | null = null;
  const resolveHooks = async (): Promise<ServerHooks> => {
    if (!cachedHooks) {
      cachedHooks = manifest.loadHooksServer ? (await manifest.loadHooksServer()) ?? {} : {};
    }
    if (cachedHooks.init && !initPromise) {
      initPromise = Promise.resolve(cachedHooks.init()).catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    if (initPromise) {
      await initPromise;
    }
    return cachedHooks;
  };

  const dispatchEndpointModule = async (
    mod: ServerRouteModule,
    event: RequestEvent,
    method: string
  ): Promise<Response | null> => {
    const upper = method.toUpperCase();
    const handlers: Record<string, ((e: RequestEvent) => Response | Promise<Response>) | undefined> = {
      GET: mod.GET,
      POST: mod.POST,
      PUT: mod.PUT,
      PATCH: mod.PATCH,
      DELETE: mod.DELETE,
      OPTIONS: mod.OPTIONS,
      HEAD: mod.HEAD ?? mod.GET,
    };

    const fn = handlers[upper] ?? mod.fallback;
    if (typeof fn === 'function') {
      const res = await fn(event);
      if (upper === 'HEAD' && mod.HEAD === undefined) {
        return new Response(null, { status: res.status, headers: res.headers });
      }
      return res;
    }

    const allowedMethods = Object.entries(handlers)
      .filter(([, f]) => typeof f === 'function')
      .map(([k]) => k);

    if (upper === 'OPTIONS' && allowedMethods.length > 0) {
      return new Response(null, {
        status: 204,
        headers: {
          Allow: [...allowedMethods, 'OPTIONS'].join(', '),
        },
      });
    }

    if (allowedMethods.length > 0 || mod.fallback) {
      return new Response(`Method ${upper} Not Allowed`, {
        status: 405,
        headers: {
          Allow: allowedMethods.join(', '),
        },
      });
    }

    return null;
  };

  const renderHtmlErrorResponse = async (
    err: unknown,
    event: RequestEvent,
    fallbackStatus: number,
    hooks: ServerHooks,
    resolveOpts?: ResolveOptions
  ): Promise<Response> => {
    const { status, body } = await invokeHandleError(
      err,
      event,
      isHttpError(err) ? err.status : fallbackStatus,
      hooks.handleError
    );

    if (event.isDataRequest) {
      return json({ type: 'error', status, error: body }, { status });
    }

    let html = renderDefaultHttpErrorDocument(status, body);
    if (resolveOpts?.transformPageChunk) {
      html = await resolveOpts.transformPageChunk({ html, done: true });
    }
    return new Response(html, {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
      },
    });
  };

  const handleRequest: SeaRequestHandler = async (
    request: Request,
    platform?: Record<string, unknown>,
    getClientAddress?: () => string
  ): Promise<Response> => {
    const hooks = await resolveHooks();
    const rawUrl = new URL(request.url, 'http://localhost');
    const cleanPath = stripBaseFromPathname(rawUrl.pathname, base);
    const reqMethod = request.method.toUpperCase();
    const isDataReq =
      cleanPath === '/__data.json' || cleanPath.endsWith('/__data.json');
    const targetPathForMatch = isDataReq
      ? cleanPath === '/__data.json'
        ? '/'
        : cleanPath.slice(0, -'/__data.json'.length) || '/'
      : cleanPath;

    let initialParams: Record<string, string> = {};
    let initialRouteId: string | null = null;
    let matchedEndpoint: ServerManifestEndpoint | undefined;
    let matchedPageRoute: ServerManifestRoute | undefined;

    if (!isDataReq && endpointMatcher) {
      const epMatch = endpointMatcher.match(
        `${targetPathForMatch}${rawUrl.search}${rawUrl.hash}`
      );
      if (!epMatch.isNotFound) {
        matchedEndpoint = endpointById.get(epMatch.route.id);
        initialParams = epMatch.params;
        initialRouteId = epMatch.route.id;
      }
    }

    const pageMatch = pageMatcher.match(
      `${targetPathForMatch}${rawUrl.search}${rawUrl.hash}`
    );
    if (!matchedEndpoint) {
      if (!pageMatch.isNotFound) {
        matchedPageRoute = routeById.get(pageMatch.route.id);
        initialParams = pageMatch.params;
        initialRouteId = pageMatch.route.fullPath;
      } else if (manifest.notFound) {
        initialRouteId = '*';
      }
    }

    const internalDispatch = (subReq: Request): Promise<Response> =>
      handleRequest(subReq, platform, getClientAddress);

    const collectedTags = new Set<string>();
    const tagVersionSnapshotPromises = new Map<string, Promise<number>>();
    let resolvedIsrStore: IsrStore | null = null;

    const resolveActiveIsrStore = async (ev: RequestEvent): Promise<IsrStore | null> => {
      if (!isrCoordinator) return null;
      if (resolvedIsrStore) return resolvedIsrStore;
      resolvedIsrStore = await isrCoordinator.resolveStore(ev);
      return resolvedIsrStore;
    };

    const recordDependencyTag = (tag: string): void => {
      if (!tag || !isrCoordinator) return;
      collectedTags.add(tag);
      if (resolvedIsrStore && !tagVersionSnapshotPromises.has(tag)) {
        tagVersionSnapshotPromises.set(tag, resolvedIsrStore.getTagVersion(tag));
      }
    };

    let boundEvent!: RequestEvent;
    const { event, cookieJar, extraHeaders } = createRequestEvent({
      request,
      url: rawUrl,
      params: initialParams,
      routeId: initialRouteId,
      platform,
      getClientAddress,
      isDataRequest: isDataReq,
      isSubRequest: false,
      handleFetch: hooks.handleFetch,
      internalDispatch,
      onDepends(tagsOrUrls) {
        for (const item of tagsOrUrls) {
          for (const norm of normalizeDependsTag(item, rawUrl.origin)) {
            recordDependencyTag(norm);
          }
        }
      },
      async onInvalidate(
        target?: ServerInvalidateTarget,
        invOptions?: ServerInvalidateOptions
      ): Promise<number> {
        const store = await resolveActiveIsrStore(boundEvent);
        if (!store) return 0;
        return store.invalidate(target, invOptions);
      },
    });
    boundEvent = event;

    if (isrCoordinator) {
      await resolveActiveIsrStore(event);
      // Seed automatic route path tags so invalidate('/path') works automatically on ISR entries
      recordDependencyTag(targetPathForMatch);
      if (matchedPageRoute?.fullPath) {
        recordDependencyTag(matchedPageRoute.fullPath);
      }
      if (matchedEndpoint?.fullPath) {
        recordDependencyTag(matchedEndpoint.fullPath);
      }
    }

    // Handle built-in On-Demand Revalidation Webhook (`POST /_sea/revalidate`) when bypassToken configured
    if (
      isrCoordinator &&
      revalidatePath &&
      cleanPath === revalidatePath &&
      reqMethod === 'POST'
    ) {
      const configuredToken = getRuntimeBypassToken();
      if (configuredToken) {
        const headerToken =
          request.headers.get('x-sea-revalidate-token') ??
          request.headers.get('x-prerender-revalidate') ??
          (() => {
            const auth = request.headers.get('authorization');
            if (auth && auth.toLowerCase().startsWith('bearer ')) {
              return auth.slice(7).trim();
            }
            return null;
          })();

        if (!headerToken || !constantTimeEqual(headerToken, configuredToken)) {
          return json({ error: 'Invalid revalidation token' }, { status: 401 });
        }

        let bodyPayload: {
          tags?: string[];
          paths?: string[];
          all?: boolean;
          mode?: 'purge' | 'swr';
        } = {};
        try {
          bodyPayload = (await request.json()) as typeof bodyPayload;
        } catch {
          bodyPayload = {};
        }

        const store = await resolveActiveIsrStore(event);
        let invalidated = 0;
        if (store) {
          const modeOpt = bodyPayload.mode ? { mode: bodyPayload.mode } : undefined;
          if (bodyPayload.all) {
            invalidated = await store.invalidateAll(modeOpt);
          } else {
            const combined = [
              ...(Array.isArray(bodyPayload.tags) ? bodyPayload.tags : []),
              ...(Array.isArray(bodyPayload.paths) ? bodyPayload.paths : []),
            ];
            if (combined.length > 0) {
              invalidated = await store.invalidate(combined, modeOpt);
            }
          }
        }
        return json({
          revalidated: true,
          invalidated,
          tags: bodyPayload.tags ?? [],
          paths: bodyPayload.paths ?? [],
        });
      }
    }

    // Resolve ISR configuration for GET/HEAD page, data, or endpoint routes
    let activeIsrConfig: NormalizedIsrConfig | null = null;
    if (isrCoordinator && (reqMethod === 'GET' || reqMethod === 'HEAD')) {
      const isrDefaults = {
        defaultExpiration: isrCoordinator.options.defaultExpiration,
        defaultStaleWhileRevalidate: isrCoordinator.options.defaultStaleWhileRevalidate,
        bypassToken: getRuntimeBypassToken(),
      };
      if (matchedEndpoint) {
        const epMod = await matchedEndpoint.load();
        activeIsrConfig = normalizeRouteIsrConfig(epMod, undefined, isrDefaults);
      } else if (matchedPageRoute) {
        const pageMod = matchedPageRoute.loadServer
          ? await matchedPageRoute.loadServer()
          : undefined;
        activeIsrConfig = normalizeRouteIsrConfig(pageMod, matchedPageRoute.meta, isrDefaults);
      }
    }

    const baseResolve = async (
      resolvedEvent: RequestEvent,
      resolveOpts?: ResolveOptions
    ): Promise<Response> => {
      try {
        // 1. Standalone API Endpoint (`src/pages/api/*.ts` or `*.server.ts` without `.sea`)
        if (matchedEndpoint) {
          const mod = await matchedEndpoint.load();
          const res = await dispatchEndpointModule(
            mod,
            resolvedEvent,
            resolvedEvent.request.method
          );
          if (res) return res;
          return json({ message: 'Endpoint has no handler for this method' }, { status: 405 });
        }

        // 2. Client SPA Data Request (`/.../__data.json`)
        if (isDataReq) {
          if (!matchedPageRoute) {
            return json(
              { type: 'error', status: 404, error: { message: 'Not Found' } },
              { status: 404 }
            );
          }
          const loaderOutcome = await runServerLoaders(matchedPageRoute, resolvedEvent);
          const resolvedData = await resolveDeferredObject(loaderOutcome.mergedData ?? {});
          return json(
            {
              type: 'data',
              data: resolvedData,
            },
            {
              status: 200,
              headers: activeIsrConfig ? {} : { 'cache-control': 'no-store' },
            }
          );
        }

        // 3. Page Route + Named Form Actions + Server Loaders + SSR/Streaming
        let actionDataResult: unknown = undefined;
        let actionStatusOverride: number | undefined;
        const reqMethod = resolvedEvent.request.method.toUpperCase();

        if (matchedPageRoute && (reqMethod === 'POST' || reqMethod === 'PUT' || reqMethod === 'PATCH' || reqMethod === 'DELETE')) {
          if (options.csrfCheckOrigin !== false && !verifyCsrfOrigin(resolvedEvent.request, resolvedEvent.url)) {
            return new Response('Cross-site POST form submissions are forbidden.', {
              status: 403,
            });
          }

          const serverMod = matchedPageRoute.loadServer
            ? await matchedPageRoute.loadServer()
            : undefined;

          if (serverMod) {
            if (serverMod.actions) {
              const actionName = parseNamedActionFromUrl(resolvedEvent.url);
              const actionFn = serverMod.actions[actionName];
              if (!actionFn) {
                const msg = `Form action "${actionName}" not found on route "${matchedPageRoute.fullPath}".`;
                if (isApiAcceptsJson(resolvedEvent.request)) {
                  return buildActionResponseEnvelope(
                    {
                      __seaAction: true,
                      type: 'error',
                      status: 404,
                      error: { message: msg },
                    },
                    404
                  );
                }
                return renderHtmlErrorResponse(new Error(msg), resolvedEvent, 404, hooks, resolveOpts);
              }

              try {
                const rawActionOutput = await actionFn(resolvedEvent);
                if (isActionFailure(rawActionOutput)) {
                  if (isApiAcceptsJson(resolvedEvent.request)) {
                    return buildActionResponseEnvelope(
                      {
                        __seaAction: true,
                        type: 'failure',
                        status: rawActionOutput.status,
                        data: rawActionOutput.data,
                      },
                      rawActionOutput.status
                    );
                  }
                  actionDataResult = rawActionOutput.data;
                  actionStatusOverride = rawActionOutput.status;
                } else if (isApiAcceptsJson(resolvedEvent.request)) {
                  return buildActionResponseEnvelope(
                    {
                      __seaAction: true,
                      type: 'success',
                      status: 200,
                      data: rawActionOutput,
                    },
                    200
                  );
                } else {
                  actionDataResult = rawActionOutput;
                }
              } catch (actionErr) {
                if (isRedirect(actionErr)) {
                  if (isApiAcceptsJson(resolvedEvent.request)) {
                    return buildActionResponseEnvelope(
                      {
                        __seaAction: true,
                        type: 'redirect',
                        status: actionErr.status,
                        location: actionErr.location,
                      },
                      200
                    );
                  }
                  return new Response(null, {
                    status: actionErr.status,
                    headers: { Location: actionErr.location },
                  });
                }
                if (isHttpError(actionErr)) {
                  if (isApiAcceptsJson(resolvedEvent.request)) {
                    return buildActionResponseEnvelope(
                      {
                        __seaAction: true,
                        type: 'error',
                        status: actionErr.status,
                        error: actionErr.body,
                      },
                      actionErr.status
                    );
                  }
                  return renderHtmlErrorResponse(
                    actionErr,
                    resolvedEvent,
                    actionErr.status,
                    hooks,
                    resolveOpts
                  );
                }
                throw actionErr;
              }
            } else {
              // Paired `.server.ts` HTTP verb handler (`POST`, `PUT`, etc.)
              const verbRes = await dispatchEndpointModule(serverMod, resolvedEvent, reqMethod);
              if (verbRes) return verbRes;
            }
          }
        }

        // Handle raw GET API handler exported alongside route if non-HTML request or no component
        if (matchedPageRoute && reqMethod === 'GET' && matchedPageRoute.loadServer && !matchedPageRoute.component) {
          const serverMod = await matchedPageRoute.loadServer();
          const epRes = await dispatchEndpointModule(serverMod, resolvedEvent, reqMethod);
          if (epRes) return epRes;
        }

        // Run `.server.ts` + `layout.server.ts` loaders concurrently with lazy `parent()` inheritance
        const loaderOutcome = matchedPageRoute
          ? await runServerLoaders(matchedPageRoute, resolvedEvent)
          : undefined;
        const serverData = loaderOutcome?.mergedData;
        const layoutServerData = loaderOutcome?.layoutOnlyData ?? {};

        let ssrEnabled = true;
        let csrEnabled = true;
        if (loaderOutcome) {
          for (const lm of loaderOutcome.layoutModules) {
            if (lm.ssr !== undefined) ssrEnabled = lm.ssr;
            if (lm.csr !== undefined) csrEnabled = lm.csr;
          }
          if (loaderOutcome.pageModule?.ssr !== undefined) {
            ssrEnabled = loaderOutcome.pageModule.ssr;
          }
          if (loaderOutcome.pageModule?.csr !== undefined) {
            csrEnabled = loaderOutcome.pageModule.csr;
          }
        }

        // Check `.sea` page module SSR fallback or client/universal loader merge + forward depends() & parent()
        let requestManifest: RouteManifest = routeManifest;
        if (matchedPageRoute) {
          const targetRouteId = matchedPageRoute.id;
          const targetRouteIdx = routeIndexById.get(targetRouteId);
          const baseRoute =
            targetRouteIdx !== undefined ? routeManifest.routes[targetRouteIdx] : undefined;
          const hasLoader = Boolean(baseRoute?.loader);
          const hasServerData = serverData !== undefined;
          const hasLayoutData = Object.keys(layoutServerData).length > 0;

          if (baseRoute && (hasLoader || hasServerData || hasLayoutData)) {
            const clonedRoutes = routeManifest.routes.slice();
            clonedRoutes[targetRouteIdx!] = {
              ...baseRoute,
              loader: async (args) => {
                const baseLoader = baseRoute.loader;
                const bridgedArgs = {
                  ...args,
                  depends(tagOrUrl: string | URL) {
                    args.depends?.(tagOrUrl);
                    resolvedEvent.depends(tagOrUrl);
                  },
                  async parent() {
                    const clientParent = args.parent ? await args.parent() : {};
                    return {
                      ...layoutServerData,
                      ...clientParent,
                    };
                  },
                };
                const universalData = baseLoader ? await baseLoader(bridgedArgs) : undefined;
                if (serverData !== undefined) {
                  if (
                    universalData !== null &&
                    typeof universalData === 'object' &&
                    !Array.isArray(universalData)
                  ) {
                    return {
                      ...serverData,
                      ...(universalData as Record<string, unknown>),
                    };
                  }
                  return universalData !== undefined ? universalData : serverData;
                }
                return universalData;
              },
            };
            requestManifest = {
              ...routeManifest,
              preSorted: true,
              routes: clonedRoutes,
            };
          }
        }

        const resolvedRoute = await resolveRouteRequest({
          manifest: requestManifest,
          base,
          url: `${targetPathForMatch}${resolvedEvent.url.search}${resolvedEvent.url.hash}`,
          signal: resolvedEvent.request.signal,
          initialActionData: actionDataResult,
        });

        if (resolvedRoute.redirected && resolvedRoute.redirectTo) {
          resolvedRoute.dispose();
          return new Response(null, {
            status: 302,
            headers: { Location: resolvedRoute.redirectTo },
          });
        }

        const finalStatus = actionStatusOverride ?? resolvedRoute.status;
        const metaTitle =
          typeof resolvedRoute.matched.meta?.title === 'string'
            ? resolvedRoute.matched.meta.title
            : (options.title ?? 'Sea App');

        if (!ssrEnabled) {
          const hydrationScript = resolvedRoute.getHydrationScript();
          resolvedRoute.dispose();
          const rootId = options.rootId ?? 'app';
          const scriptTag = csrEnabled && options.clientScript
            ? `<script type="module" src="${escapeAttr(options.clientScript)}"></script>`
            : '';
          let spaHtml = [
            '<!doctype html>',
            `<html lang="${escapeAttr(options.lang ?? 'en')}">`,
            '<head>',
            '<meta charset="UTF-8" />',
            '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
            `<title>${metaTitle}</title>`,
            ...staticHeadParts,
            hydrationScript,
            '</head>',
            '<body>',
            `<div id="${escapeAttr(rootId)}"></div>`,
            scriptTag,
            '</body>',
            '</html>',
          ].join('\n');

          if (resolveOpts?.transformPageChunk) {
            spaHtml = await resolveOpts.transformPageChunk({ html: spaHtml, done: true });
          }

          return new Response(spaHtml, {
            status: finalStatus,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }

        const stream = renderRouteDocumentToReadableStream(resolvedRoute.router, {
          title: metaTitle,
          lang: options.lang,
          head: staticHeadStr,
          rootId: options.rootId,
          clientScript: csrEnabled ? options.clientScript : undefined,
          signal: resolvedEvent.request.signal,
          nonce: options.nonce,
          timeoutMs: options.streamTimeoutMs,
          onShellReady: options.onShellReady,
          onAllReady: options.onAllReady,
          onTimeout: options.onTimeout,
        });

        // Wrap stream to always dispose request-scoped router once stream completes/cancels
        const lifecycleStream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const reader = stream.getReader();
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                controller.enqueue(value);
              }
              controller.close();
            } catch (err) {
              controller.error(err);
            } finally {
              resolvedRoute.dispose();
            }
          },
          cancel(reason) {
            resolvedRoute.dispose();
            return stream.cancel(reason);
          },
        });

        const finalStream = resolveOpts?.transformPageChunk
          ? pipeStreamThroughTransformChunk(lifecycleStream, resolveOpts.transformPageChunk)
          : lifecycleStream;

        return new Response(finalStream, {
          status: finalStatus,
          headers: {
            'content-type': 'text/html; charset=utf-8',
          },
        });
      } catch (err) {
        if (isRedirect(err)) {
          if (isDataReq) {
            return json(
              { type: 'redirect', status: err.status, location: err.location },
              { status: 200 }
            );
          }
          return new Response(null, {
            status: err.status,
            headers: { Location: err.location },
          });
        }

        const fallbackStatus = isHttpError(err) ? err.status : 500;
        return renderHtmlErrorResponse(err, resolvedEvent, fallbackStatus, hooks, resolveOpts);
      }
    };

    const waitUntil =
      (platform?.ctx as { waitUntil?: (p: Promise<unknown>) => void } | undefined)?.waitUntil ??
      (platform as { waitUntil?: (p: Promise<unknown>) => void } | undefined)?.waitUntil;

    const applyIsrResponseHeaders = (
      headers: Headers,
      cacheStatus: IsrCacheStatus,
      tags: readonly string[],
      cfg: NormalizedIsrConfig
    ): void => {
      headers.set('x-sea-cache', cacheStatus);
      if (tags.length > 0) {
        headers.set('x-sea-cache-tags', tags.join(', '));
      }
      if (!headers.has('cache-control')) {
        headers.set(
          'cache-control',
          buildIsrCacheControlHeader(cfg.expiration, cfg.staleWhileRevalidate)
        );
      }
      isrCoordinator?.options.formatHeaders?.(headers, {
        status: cacheStatus,
        tags,
        expiration: cfg.expiration,
        staleWhileRevalidate: cfg.staleWhileRevalidate,
      });
    };

    const runFreshPipeline = async (): Promise<Response> => {
      let res: Response;
      try {
        if (hooks.handle) {
          res = await hooks.handle({
            event,
            resolve: (nextEvent, opts) => baseResolve(nextEvent, opts),
          });
        } else {
          res = await baseResolve(event);
        }
      } catch (err) {
        if (isRedirect(err)) {
          res = new Response(null, {
            status: err.status,
            headers: { Location: err.location },
          });
        } else {
          const status = isHttpError(err) ? err.status : 500;
          res = await renderHtmlErrorResponse(err, event, status, hooks);
        }
      }

      return applyEventHeadersToResponse(
        res,
        extraHeaders,
        cookieJar.getSetCookieHeaders()
      );
    };

    const activeStore = await resolveActiveIsrStore(event);
    if (activeIsrConfig && activeStore) {
      const cfg = activeIsrConfig;
      for (const staticTag of cfg.tags) {
        recordDependencyTag(staticTag);
      }

      const variant = isDataReq ? 'data' : matchedEndpoint ? 'endpoint' : 'html';
      const cacheKey = buildIsrCacheKey(
        targetPathForMatch,
        rawUrl.searchParams,
        variant,
        cfg.allowQuery
      );

      const isInternalReval = internalRevalidateRequests.has(request);
      const bypassHeader =
        request.headers.get('x-sea-isr-bypass') ??
        request.headers.get('x-prerender-revalidate');
      const bypassToken = getRuntimeBypassToken(cfg.bypassToken);
      const hasValidBypass = Boolean(
        bypassToken && bypassHeader && constantTimeEqual(bypassHeader, bypassToken)
      );

      if (!isInternalReval && !hasValidBypass) {
        const lookup = await activeStore.get(cacheKey);
        if (lookup) {
          const cacheStatus: IsrCacheStatus = lookup.state === 'fresh' ? 'HIT' : 'STALE';
          const outHeaders = new Headers();
          for (const [hk, hv] of lookup.entry.headers) {
            outHeaders.append(hk, hv);
          }
          applyIsrResponseHeaders(outHeaders, cacheStatus, lookup.entry.tags, cfg);

          if (lookup.state === 'stale') {
            isrCoordinator!.runSingleflightRevalidation(
              cacheKey,
              async () => {
                const safeHeaders = new Headers();
                const accept = request.headers.get('accept');
                if (accept) safeHeaders.set('accept', accept);
                if (request.headers.get('x-sea-data') === '1') {
                  safeHeaders.set('x-sea-data', '1');
                }
                const bgReq = new Request(rawUrl.toString(), {
                  method: 'GET',
                  headers: safeHeaders,
                });
                internalRevalidateRequests.add(bgReq);
                const bgRes = await handleRequest(bgReq, platform, getClientAddress);
                // Drain body so streaming cache write finishes before background task settles
                await bgRes.text();
              },
              waitUntil
            );
          }

          return new Response(reqMethod === 'HEAD' ? null : lookup.entry.body, {
            status: lookup.entry.status,
            headers: outHeaders,
          });
        }
      }

      // MISS or BYPASS: render fresh and persist cacheable GET responses
      const freshResponse = await runFreshPipeline();
      const responseStatus: IsrCacheStatus =
        hasValidBypass && !isInternalReval ? 'BYPASS' : 'MISS';

      const cacheControlVal = (freshResponse.headers.get('cache-control') ?? '').toLowerCase();
      const setsCookies =
        cookieJar.getSetCookieHeaders().length > 0 ||
        freshResponse.headers.has('set-cookie');
      const isCacheable =
        reqMethod === 'GET' &&
        freshResponse.status === 200 &&
        !setsCookies &&
        !cacheControlVal.includes('no-store') &&
        !cacheControlVal.includes('private');

      const outHeaders = new Headers(freshResponse.headers);
      if (isCacheable) {
        const allTags = Array.from(collectedTags);
        applyIsrResponseHeaders(outHeaders, responseStatus, allTags, cfg);

        const serializedHeaders: Array<readonly [string, string]> = [];
        outHeaders.forEach((v, k) => {
          const lower = k.toLowerCase();
          if (lower === 'x-sea-cache' || lower === 'set-cookie') return;
          serializedHeaders.push([k, v]);
        });

        const persistBody = async (bodyText: string): Promise<void> => {
          const tagVersions: Record<string, number> = {};
          await Promise.all(
            allTags.map(async (t) => {
              const snapPromise = tagVersionSnapshotPromises.get(t);
              tagVersions[t] = snapPromise
                ? await snapPromise
                : await activeStore.getTagVersion(t);
            })
          );
          const createdAt = isrCoordinator?.options.now?.() ?? Date.now();
          const staleAt =
            cfg.expiration === false
              ? null
              : createdAt + Math.max(0, cfg.expiration) * 1000;
          const entry: IsrCacheEntry = {
            key: cacheKey,
            body: bodyText,
            status: freshResponse.status,
            headers: serializedHeaders,
            tags: allTags,
            tagVersions,
            createdAt,
            staleAt,
            expireAt:
              staleAt !== null && cfg.staleWhileRevalidate !== undefined
                ? staleAt + cfg.staleWhileRevalidate * 1000
                : null,
          };
          await activeStore.set(entry);
        };

        if (!freshResponse.body) {
          await persistBody('');
          return new Response(null, {
            status: freshResponse.status,
            statusText: freshResponse.statusText,
            headers: outHeaders,
          });
        }

        // Zero-latency pass-through stream tap: forwards chunks immediately while caching on EOF
        const reader = freshResponse.body.getReader();
        const decoder = new TextDecoder();
        const bodyChunks: string[] = [];

        const tappedStream = new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              const { done, value } = await reader.read();
              if (done) {
                const tail = decoder.decode();
                if (tail) bodyChunks.push(tail);
                await persistBody(bodyChunks.join(''));
                controller.close();
                return;
              }
              bodyChunks.push(decoder.decode(value, { stream: true }));
              controller.enqueue(value);
            } catch (err) {
              controller.error(err);
            }
          },
          cancel(reason) {
            return reader.cancel(reason);
          },
        });

        return new Response(tappedStream, {
          status: freshResponse.status,
          statusText: freshResponse.statusText,
          headers: outHeaders,
        });
      }

      return new Response(freshResponse.body, {
        status: freshResponse.status,
        statusText: freshResponse.statusText,
        headers: outHeaders,
      });
    }

    return runFreshPipeline();
  };

  return handleRequest;
}
