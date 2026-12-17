import {
  ActionFailure,
  HttpError,
  Redirect,
  applyEventHeadersToResponse,
  createCookies,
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
  type AppLocals,
  type ClientHandleError,
  type ClientHooks,
  type CookieDeleteOptions,
  type CookieParseOptions,
  type CookieSerializeOptions,
  type Cookies,
  type Handle,
  type HandleError,
  type HandleFetch,
  type HttpErrorBody,
  type IsrInvalidationMode,
  type RequestEvent,
  type ResolveOptions,
  type ServerHooks,
  type ServerInvalidateOptions,
  type ServerInvalidateTarget,
} from '@sea/server/kit';
import { createSeaHandler, type SeaRequestHandler } from './handler';
import {
  buildCacheControlHeader,
  buildIsrCacheControlHeader,
  buildIsrCacheKey,
  computeWeakEtag,
  constantTimeEqual,
  createCloudflareIsrStore,
  createIsrCoordinator,
  createMemoryIsrStore,
  createVercelIsrStore,
  matchesIfNoneMatch,
  mergeVaryHeaders,
  normalizeRouteCacheConfig,
  normalizeRouteIsrConfig,
  resolveInheritedRouteCacheConfig,
  resolveInheritedRouteIsrConfig,
  setCacheControlHeaders,
  type CloudflareCacheLike,
  type CloudflareIsrStoreOptions,
  type CloudflareKvNamespaceLike,
  type IsrCoordinator,
  type MemoryIsrStoreOptions,
  type NormalizedIsrConfig,
  type NormalizedRouteCacheConfig,
  type VercelIsrStoreOptions,
} from './isr';
import {
  constantTimeEqualBytes,
  createAuthHandle,
  createCookieSessionStorage,
  createMemorySessionStore,
  createSessionManager,
  generateSecureToken,
  getAuthUser,
  getSession,
  hashPassword,
  requireAuth,
  requireRole,
  resolveSessionSecrets,
  sanitizeRedirectPath,
  signToken,
  verifyPassword,
  verifyToken,
  verifyTokenDetailed,
  type AuthHandleOptions,
  type AuthHelpers,
  type CookieSessionStorageOptions,
  type HashPasswordOptions,
  type MemorySessionStoreOptions,
  type RequireAuthOptions,
  type RequireRoleOptions,
  type SessionCookieOptions,
  type SessionHandle,
  type SessionManager,
  type SessionManagerOptions,
  type SessionPayload,
  type SessionStore,
  type SessionUser,
  type TokenSignOptions,
  type TokenVerifyOptions,
  type TokenVerifyResult,
} from './auth';
import {
  htmlToMarkdown,
  negotiateResponseFormat,
  prefersMarkdownAccept,
  stripDotMdExtension,
} from './markdown';
import type {
  CacheControlOption,
  IsrCacheEntry,
  IsrCacheStatus,
  IsrLookupResult,
  IsrOption,
  IsrRouteConfig,
  IsrStore,
  IsrStoreStats,
  RouteCacheConfig,
  SeaKitHandlerOptions,
  SeaKitIsrOptions,
  ServerManifest,
  TrailingSlashMode,
} from './types';

export {
  ActionFailure,
  HttpError,
  Redirect,
  applyEventHeadersToResponse,
  buildCacheControlHeader,
  buildIsrCacheControlHeader,
  buildIsrCacheKey,
  computeWeakEtag,
  constantTimeEqual,
  constantTimeEqualBytes,
  createAuthHandle,
  createCloudflareIsrStore,
  createCookieSessionStorage,
  createCookies,
  createIsrCoordinator,
  createMemoryIsrStore,
  createMemorySessionStore,
  createRequestEvent,
  createSeaHandler,
  createSessionManager,
  createVercelIsrStore,
  error,
  fail,
  generateSecureToken,
  getAuthUser,
  getSession,
  hashPassword,
  htmlToMarkdown,
  isActionFailure,
  isHttpError,
  isRedirect,
  json,
  matchesIfNoneMatch,
  mergeVaryHeaders,
  negotiateResponseFormat,
  normalizeRouteCacheConfig,
  normalizeRouteIsrConfig,
  prefersMarkdownAccept,
  redirect,
  requireAuth,
  requireRole,
  resolveInheritedRouteCacheConfig,
  resolveInheritedRouteIsrConfig,
  resolveSessionSecrets,
  sanitizeRedirectPath,
  sequence,
  setCacheControlHeaders,
  signToken,
  stripDotMdExtension,
  text,
  verifyPassword,
  verifyToken,
  verifyTokenDetailed,
  type AppLocals,
  type AuthHandleOptions,
  type AuthHelpers,
  type CacheControlOption,
  type ClientHandleError,
  type ClientHooks,
  type CloudflareCacheLike,
  type CloudflareIsrStoreOptions,
  type CloudflareKvNamespaceLike,
  type CookieDeleteOptions,
  type CookieParseOptions,
  type CookieSerializeOptions,
  type CookieSessionStorageOptions,
  type Cookies,
  type Handle,
  type HandleError,
  type HandleFetch,
  type HashPasswordOptions,
  type HttpErrorBody,
  type IsrCacheEntry,
  type IsrCacheStatus,
  type IsrCoordinator,
  type IsrInvalidationMode,
  type IsrLookupResult,
  type IsrOption,
  type IsrRouteConfig,
  type IsrStore,
  type IsrStoreStats,
  type MemoryIsrStoreOptions,
  type MemorySessionStoreOptions,
  type NormalizedIsrConfig,
  type NormalizedRouteCacheConfig,
  type RequestEvent,
  type RequireAuthOptions,
  type RequireRoleOptions,
  type ResolveOptions,
  type RouteCacheConfig,
  type SeaKitIsrOptions,
  type SeaRequestHandler,
  type ServerHooks,
  type ServerInvalidateOptions,
  type ServerInvalidateTarget,
  type SessionCookieOptions,
  type SessionHandle,
  type SessionManager,
  type SessionManagerOptions,
  type SessionPayload,
  type SessionStore,
  type SessionUser,
  type TokenSignOptions,
  type TokenVerifyOptions,
  type TokenVerifyResult,
  type TrailingSlashMode,
  type VercelIsrStoreOptions,
};

export interface CloudflareIsrHandlerConfig {
  readonly enabled?: boolean;
  readonly kvBinding?: string;
  readonly useCacheApi?: boolean;
  readonly prefix?: string;
  readonly defaultExpiration?: number | false;
  readonly staleWhileRevalidate?: number;
  readonly invalidationMode?: IsrInvalidationMode;
  readonly bypassToken?: string;
}

/**
 * Builds SeaKit ISR handler options for Cloudflare Workers / Pages, dynamically binding
 * per-request `env[kvBinding]` (`SEA_ISR_KV` / `ISR_KV`) + Cloudflare Cache API (`caches.default`)
 * while emitting `Cache-Tag` CDN headers.
 */
export function createCloudflareIsrOptions(
  config: CloudflareIsrHandlerConfig = {}
): SeaKitIsrOptions {
  const storeByKv = new WeakMap<object, IsrStore>();
  let cacheOnlyStore: IsrStore | null = null;
  const kvBinding = config.kvBinding ?? 'SEA_ISR_KV';

  return {
    enabled: config.enabled !== false,
    defaultExpiration: config.defaultExpiration,
    defaultStaleWhileRevalidate: config.staleWhileRevalidate,
    invalidationMode: config.invalidationMode ?? 'purge',
    bypassToken: config.bypassToken,
    store(event: RequestEvent): IsrStore {
      const env = (event.platform?.env as Record<string, unknown> | undefined) ?? {};
      const kvCandidate =
        (env[kvBinding] as CloudflareKvNamespaceLike | undefined) ??
        (env.SEA_ISR_KV as CloudflareKvNamespaceLike | undefined) ??
        (env.ISR_KV as CloudflareKvNamespaceLike | undefined);

      if (kvCandidate && typeof kvCandidate === 'object') {
        let existing = storeByKv.get(kvCandidate);
        if (!existing) {
          existing = createCloudflareIsrStore({
            kv: kvCandidate,
            useCacheApi: config.useCacheApi,
            prefix: config.prefix,
            defaultInvalidationMode: config.invalidationMode ?? 'purge',
          });
          storeByKv.set(kvCandidate, existing);
        }
        return existing;
      }

      if (!cacheOnlyStore) {
        cacheOnlyStore = createCloudflareIsrStore({
          useCacheApi: config.useCacheApi,
          prefix: config.prefix,
          defaultInvalidationMode: config.invalidationMode ?? 'purge',
        });
      }
      return cacheOnlyStore;
    },
    formatHeaders(headers, { tags }) {
      if (tags.length > 0 && !headers.has('cache-tag')) {
        headers.set('cache-tag', tags.join(','));
      }
    },
  };
}

export interface VercelIsrHandlerConfig {
  readonly enabled?: boolean;
  readonly expiration?: number | false;
  readonly staleWhileRevalidate?: number;
  readonly invalidationMode?: IsrInvalidationMode;
  readonly bypassToken?: string;
  readonly deploymentUrl?: string;
  readonly store?: IsrStore;
}

/**
 * Builds SeaKit ISR handler options for Vercel (Edge & Serverless),
 * emitting Vercel CDN `Cache-Control` and `X-Vercel-Cache-Tags` headers.
 */
export function createVercelIsrOptions(
  config: VercelIsrHandlerConfig = {}
): SeaKitIsrOptions {
  const store = createVercelIsrStore({
    store: config.store,
    bypassToken: config.bypassToken,
    deploymentUrl: config.deploymentUrl,
    defaultInvalidationMode: config.invalidationMode ?? 'purge',
  });

  return {
    enabled: config.enabled !== false,
    store,
    defaultExpiration: config.expiration,
    defaultStaleWhileRevalidate: config.staleWhileRevalidate,
    invalidationMode: config.invalidationMode ?? 'purge',
    bypassToken: config.bypassToken,
    formatHeaders(headers, { tags, expiration, staleWhileRevalidate }) {
      if (tags.length > 0 && !headers.has('x-vercel-cache-tags')) {
        headers.set('x-vercel-cache-tags', tags.join(','));
      }
      if (!headers.has('vercel-cdn-cache-control')) {
        headers.set(
          'vercel-cdn-cache-control',
          buildIsrCacheControlHeader(expiration, staleWhileRevalidate)
        );
      }
    },
  };
}

export interface EdgeExecutionContext {
  waitUntil?(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

export interface EdgeRuntimeContext {
  readonly env: Record<string, unknown>;
  readonly ctx?: EdgeExecutionContext;
  readonly runtime: string;
  readonly locals: Record<string, unknown>;
  next(nextRequest?: Request): Promise<Response>;
}

export type EdgeMiddleware = (
  request: Request,
  context: EdgeRuntimeContext,
  next: (nextRequest?: Request) => Promise<Response>
) => Response | void | Promise<Response | void>;

export type EdgeMiddlewareMatcher =
  | string
  | RegExp
  | readonly (string | RegExp)[];

export interface EdgeMiddlewareConfig {
  readonly matcher?: EdgeMiddlewareMatcher;
}

export interface EdgeMiddlewareModule {
  readonly default?: EdgeMiddleware;
  readonly middleware?: EdgeMiddleware;
  readonly config?: EdgeMiddlewareConfig;
}

export interface EdgeHandlerOptions extends SeaKitHandlerOptions {
  readonly runtime?: string;
  readonly middleware?: EdgeMiddleware | EdgeMiddlewareModule;
  readonly middlewares?: readonly EdgeMiddleware[];
  readonly serveAsset?: (
    request: Request,
    env: Record<string, unknown>,
    ctx?: EdgeExecutionContext
  ) => Promise<Response | null | undefined>;
}

function extractEnvStrings(env: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!env || typeof env !== 'object') return out;
  for (const [key, val] of Object.entries(env as Record<string, unknown>)) {
    if (typeof val === 'string') {
      out[key] = val;
    } else if (typeof val === 'number' || typeof val === 'boolean') {
      out[key] = String(val);
    }
  }
  return out;
}

/**
 * Binds Edge `env` bindings to `globalThis.__SEA_DYNAMIC_ENV__` for the lifetime of the request
 * (including streaming `ReadableStream` bodies) and restores previous env state once completed.
 */
export async function withEdgeDynamicEnv(
  env: unknown,
  fn: () => Promise<Response>
): Promise<Response> {
  const extracted = extractEnvStrings(env);
  const g = globalThis as Record<string, unknown>;
  const hasPrev = Object.prototype.hasOwnProperty.call(g, '__SEA_DYNAMIC_ENV__');
  const prev = g.__SEA_DYNAMIC_ENV__;
  const prevObj =
    typeof prev === 'object' && prev !== null ? (prev as Record<string, unknown>) : {};

  if (Object.keys(extracted).length > 0) {
    g.__SEA_DYNAMIC_ENV__ = { ...prevObj, ...extracted };
  }

  let restored = false;
  const restore = (): void => {
    if (restored) return;
    restored = true;
    if (!hasPrev) {
      delete g.__SEA_DYNAMIC_ENV__;
    } else {
      g.__SEA_DYNAMIC_ENV__ = prev;
    }
  };

  try {
    const response = await fn();
    if (Object.keys(extracted).length === 0) {
      restore();
      return response;
    }

    if (!response.body) {
      restore();
      return response;
    }

    const reader = response.body.getReader();
    const wrappedBody = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            restore();
            controller.close();
            return;
          }
          controller.enqueue(value);
        } catch (err) {
          restore();
          controller.error(err);
        }
      },
      async cancel(reason) {
        restore();
        return reader.cancel(reason);
      },
    });

    return new Response(wrappedBody, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch (err) {
    restore();
    throw err;
  }
}

function matchSinglePattern(pathname: string, pattern: string | RegExp): boolean {
  if (pattern instanceof RegExp) {
    return pattern.test(pathname);
  }
  const clean = pattern.trim();
  if (!clean) return true;
  if (clean === '/' && pathname === '/') return true;
  if (clean === '/*' || clean === '/(.*)' || clean === '*') return true;

  // Convert Next/Vercel-like matcher tokens `:path*` or `*` into RegExp
  if (clean.includes('*') || clean.includes(':')) {
    const escaped = clean
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\/:[^/]+\*/g, '(?:/.*)?')
      .replace(/:[^/]+/g, '[^/]+')
      .replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(pathname);
  }

  return pathname === clean || pathname.startsWith(`${clean.replace(/\/+$/, '')}/`);
}

export function matchesEdgeMatcher(
  pathname: string,
  matcher?: EdgeMiddlewareMatcher
): boolean {
  if (!matcher) return true;
  if (Array.isArray(matcher)) {
    if (matcher.length === 0) return true;
    return matcher.some((m) => matchSinglePattern(pathname, m));
  }
  return matchSinglePattern(pathname, matcher as string | RegExp);
}

/**
 * Composes multiple Edge middlewares sequentially into a single Edge middleware handler.
 */
export function composeEdgeMiddleware(
  ...middlewares: Array<EdgeMiddleware | undefined>
): EdgeMiddleware {
  const list = middlewares.filter((m): m is EdgeMiddleware => typeof m === 'function');
  if (list.length === 0) {
    return (_request, _ctx, next) => next();
  }

  return (rootRequest, context, finalNext) => {
    let currentReq = rootRequest;
    const dispatch = async (index: number, reqOverride?: Request): Promise<Response> => {
      if (reqOverride) {
        currentReq = reqOverride;
      }
      if (index >= list.length) {
        return finalNext(currentReq);
      }
      const mw = list[index]!;
      let calledNext = false;
      let nextResponse: Response | undefined;
      const stepNext = async (nextReq?: Request): Promise<Response> => {
        calledNext = true;
        nextResponse = await dispatch(index + 1, nextReq);
        return nextResponse;
      };
      const stepCtx: EdgeRuntimeContext = {
        ...context,
        next: stepNext,
      };
      const res = await mw(currentReq, stepCtx, stepNext);
      if (res instanceof Response) {
        return res;
      }
      if (calledNext && nextResponse) {
        return nextResponse;
      }
      return dispatch(index + 1, currentReq);
    };

    return dispatch(0, rootRequest);
  };
}

function resolveMiddlewareList(
  middleware?: EdgeMiddleware | EdgeMiddlewareModule,
  middlewares?: readonly EdgeMiddleware[]
): { list: EdgeMiddleware[]; matcher?: EdgeMiddlewareMatcher } {
  const list: EdgeMiddleware[] = [];
  let matcher: EdgeMiddlewareMatcher | undefined;

  if (typeof middleware === 'function') {
    list.push(middleware);
  } else if (middleware && typeof middleware === 'object') {
    const fn = middleware.default ?? middleware.middleware;
    if (typeof fn === 'function') {
      list.push(fn);
    }
    matcher = middleware.config?.matcher;
  }

  if (middlewares) {
    for (const mw of middlewares) {
      if (typeof mw === 'function') {
        list.push(mw);
      }
    }
  }

  return { list, matcher };
}

/**
 * Creates a unified Edge fetch handler combining:
 * 1. Per-request dynamic env injection (`globalThis.__SEA_DYNAMIC_ENV__`, stream-safe)
 * 2. Edge Middleware composition (`EdgeMiddleware` / `src/middleware.ts`)
 * 3. Optional platform asset pass-through (e.g., Cloudflare `env.ASSETS.fetch`)
 * 4. SeaKit full-stack SSR streaming, endpoints, `/__data.json`, and Form Actions
 */
export function createEdgeHandler(
  manifest: ServerManifest,
  options: EdgeHandlerOptions = {}
): (
  request: Request,
  envOrContext?: Record<string, unknown>,
  ctx?: EdgeExecutionContext
) => Promise<Response> {
  const seaHandler = createSeaHandler(manifest, options);
  const { list: mwList, matcher } = resolveMiddlewareList(
    options.middleware,
    options.middlewares
  );
  const composedMiddleware = mwList.length > 0 ? composeEdgeMiddleware(...mwList) : null;

  return async (
    request: Request,
    envOrContext: Record<string, unknown> = {},
    ctx?: EdgeExecutionContext
  ): Promise<Response> => {
    // Support both Cloudflare `(request, env, ctx)` and Vercel `(request, context)` signatures
    const rawContextObj =
      envOrContext && typeof envOrContext === 'object' ? envOrContext : {};
    const isVercelContext =
      options.runtime === 'vercel-edge' ||
      (!ctx &&
        options.runtime !== 'cloudflare' &&
        ('waitUntil' in rawContextObj || 'env' in rawContextObj));

    const resolvedCtx: EdgeExecutionContext | undefined =
      ctx ?? (isVercelContext ? (rawContextObj as EdgeExecutionContext) : undefined);
    const resolvedEnv: Record<string, unknown> = isVercelContext
      ? ((rawContextObj.env as Record<string, unknown> | undefined) ?? {})
      : rawContextObj;

    const runtimeName = options.runtime ?? (isVercelContext ? 'vercel-edge' : 'cloudflare');

    return withEdgeDynamicEnv(resolvedEnv, async () => {
      const dispatchCore = async (reqToHandle: Request): Promise<Response> => {
        if (options.serveAsset) {
          const assetRes = await options.serveAsset(reqToHandle, resolvedEnv, resolvedCtx);
          if (assetRes && assetRes.status !== 404) {
            return assetRes;
          }
        }
        return seaHandler(reqToHandle, {
          env: resolvedEnv,
          ctx: resolvedCtx,
          runtime: runtimeName,
        });
      };

      // Skip re-running Edge middleware if upstream Vercel _middleware already executed
      const alreadyRanMiddleware = request.headers.get('x-sea-middleware-ran') === '1';
      if (composedMiddleware && !alreadyRanMiddleware) {
        const pathname = new URL(request.url, 'http://localhost').pathname;
        if (matchesEdgeMatcher(pathname, matcher)) {
          const edgeCtx: EdgeRuntimeContext = {
            env: resolvedEnv,
            ctx: resolvedCtx,
            runtime: runtimeName,
            locals: {},
            next: (nextReq?: Request) => dispatchCore(nextReq ?? request),
          };
          const mwResult = await composedMiddleware(
            request,
            edgeCtx,
            (nextReq?: Request) => dispatchCore(nextReq ?? request)
          );
          if (mwResult instanceof Response) {
            return mwResult;
          }
        }
      }

      return dispatchCore(request);
    });
  };
}
