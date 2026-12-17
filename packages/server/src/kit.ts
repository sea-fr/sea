import { escapeHtml } from '@sea/shared';

export interface CookieParseOptions {
  readonly decode?: (value: string) => string;
}

export interface CookieSerializeOptions {
  readonly path: string;
  readonly domain?: string;
  readonly expires?: Date;
  readonly maxAge?: number;
  readonly httpOnly?: boolean;
  readonly secure?: boolean;
  readonly sameSite?: 'lax' | 'strict' | 'none' | boolean;
  readonly partitioned?: boolean;
  readonly priority?: 'low' | 'medium' | 'high';
  readonly encode?: (value: string) => string;
}

export interface CookieDeleteOptions {
  readonly path: string;
  readonly domain?: string;
  readonly httpOnly?: boolean;
  readonly secure?: boolean;
  readonly sameSite?: 'lax' | 'strict' | 'none' | boolean;
  readonly partitioned?: boolean;
}

export interface Cookies {
  get(name: string, opts?: CookieParseOptions): string | undefined;
  getAll(opts?: CookieParseOptions): Array<{ name: string; value: string }>;
  set(name: string, value: string, opts: CookieSerializeOptions): void;
  delete(name: string, opts: CookieDeleteOptions): void;
  serialize(name: string, value: string, opts: CookieSerializeOptions): string;
}

export interface AppLocals {
  [key: string]: unknown;
}

export type IsrInvalidationMode = 'purge' | 'swr';

export type ServerInvalidateTarget =
  | string
  | URL
  | RegExp
  | ((tagOrUrl: string) => boolean)
  | ReadonlyArray<string | URL>;

export interface ServerInvalidateOptions {
  readonly mode?: IsrInvalidationMode;
}

export interface RequestEvent<
  Params extends Record<string, string> = Record<string, string>,
  RouteId extends string | null = string | null,
> {
  readonly request: Request;
  readonly url: URL;
  readonly params: Params;
  readonly route: { readonly id: RouteId };
  readonly locals: AppLocals;
  readonly cookies: Cookies;
  readonly fetch: typeof fetch;
  readonly getClientAddress: () => string;
  readonly platform?: Record<string, unknown>;
  readonly isDataRequest: boolean;
  readonly isSubRequest: boolean;
  setHeaders(headers: Record<string, string>): void;
  readonly depends: (...tagsOrUrls: Array<string | URL>) => void;
  readonly invalidate: (
    target?: ServerInvalidateTarget,
    options?: ServerInvalidateOptions
  ) => Promise<number>;
}

export interface ServerLoadEvent<
  Params extends Record<string, string> = Record<string, string>,
  ParentData extends Record<string, unknown> = Record<string, unknown>,
  RouteId extends string | null = string | null,
> extends RequestEvent<Params, RouteId> {
  /**
   * Resolves merged data returned by parent layout loaders in the active route hierarchy.
   */
  readonly parent: () => Promise<ParentData>;
}

export type ServerLoadFn<
  Output = unknown,
  ParentData extends Record<string, unknown> = Record<string, unknown>,
> = (
  event: ServerLoadEvent<Record<string, string>, ParentData>
) => Output | Promise<Output>;

export interface ResolveOptions {
  transformPageChunk?: (input: { html: string; done: boolean }) => string | Promise<string>;
  filterSerializedResponseHeaders?: (name: string, value: string) => boolean;
  preload?: (input: { type: 'js' | 'css' | 'font' | 'asset'; path: string }) => boolean;
}

export type Handle = (input: {
  event: RequestEvent;
  resolve: (event: RequestEvent, opts?: ResolveOptions) => Response | Promise<Response>;
}) => Response | Promise<Response>;

export type HandleError = (input: {
  error: unknown;
  event: RequestEvent;
  status: number;
  message: string;
}) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>;

export type HandleFetch = (input: {
  event: RequestEvent;
  request: Request;
  fetch: typeof fetch;
}) => Response | Promise<Response>;

export type HookInit = () => void | Promise<void>;

export type ClientHandleFetch = (input: {
  request: Request;
  fetch: typeof fetch;
}) => Response | Promise<Response>;

export type ClientHandleError = (input: {
  error: unknown;
  status: number;
  message: string;
  url?: URL;
  routeId?: string | null;
}) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>;

export interface ServerHooks {
  init?: HookInit;
  handle?: Handle;
  handleError?: HandleError;
  handleFetch?: HandleFetch;
}

export interface ClientHooks {
  init?: HookInit;
  handleError?: ClientHandleError;
  handleFetch?: ClientHandleFetch;
}

export interface HttpErrorBody {
  readonly message: string;
  readonly [key: string]: unknown;
}

export class HttpError extends Error {
  readonly __seaHttpError = true as const;
  readonly status: number;
  readonly body: HttpErrorBody;

  constructor(status: number, body: string | HttpErrorBody) {
    const normalized: HttpErrorBody =
      typeof body === 'string'
        ? { message: body }
        : body && typeof body === 'object'
          ? { ...body, message: typeof body.message === 'string' ? body.message : `Error ${status}` }
          : { message: `Error ${status}` };
    super(normalized.message);
    this.name = 'HttpError';
    this.status = status;
    this.body = normalized;
  }
}

export class Redirect {
  readonly __seaRedirect = true as const;
  readonly status: number;
  readonly location: string;

  constructor(status: number, location: string) {
    this.status = status;
    this.location = location;
  }
}

export class ActionFailure<T = Record<string, unknown>> {
  readonly __seaActionFailure = true as const;
  readonly status: number;
  readonly data: T;

  constructor(status: number, data: T) {
    this.status = status;
    this.data = data;
  }
}

export function isHttpError(err: unknown, status?: number): err is HttpError {
  if (
    !(err instanceof HttpError) &&
    !(
      typeof err === 'object' &&
      err !== null &&
      ((err as { __seaHttpError?: unknown }).__seaHttpError === true ||
        (err as { name?: string }).name === 'HttpError') &&
      'status' in err &&
      'body' in err
    )
  ) {
    return false;
  }
  if (status !== undefined) {
    return (err as HttpError).status === status;
  }
  return true;
}

export function isRedirect(err: unknown): err is Redirect {
  return (
    err instanceof Redirect ||
    (typeof err === 'object' &&
      err !== null &&
      ((err as { __seaRedirect?: unknown }).__seaRedirect === true ||
        (err as { constructor?: { name?: string } }).constructor?.name === 'Redirect') &&
      typeof (err as { status?: unknown }).status === 'number' &&
      typeof (err as { location?: unknown }).location === 'string')
  );
}

export function isActionFailure<T = Record<string, unknown>>(
  val: unknown
): val is ActionFailure<T> {
  return (
    val instanceof ActionFailure ||
    (typeof val === 'object' &&
      val !== null &&
      ((val as { __seaActionFailure?: unknown }).__seaActionFailure === true ||
        (val as { constructor?: { name?: string } }).constructor?.name === 'ActionFailure') &&
      typeof (val as { status?: unknown }).status === 'number' &&
      'data' in val)
  );
}

/**
 * Throws an HTTP error handled cleanly by SeaKit route error boundaries or hooks.
 */
export function error(status: number, body?: string | HttpErrorBody): never {
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    throw new Error(`Invalid HTTP error status code: ${status}. Expected 400..599.`);
  }
  const resolvedBody = body ?? `HTTP ${status}`;
  throw new HttpError(status, resolvedBody);
}

/**
 * Throws an HTTP redirect handled cleanly across loaders, form actions, hooks, and endpoints.
 */
export function redirect(status: number, location: string): never {
  if (!Number.isInteger(status) || status < 300 || status > 308) {
    throw new Error(`Invalid redirect status code: ${status}. Expected 300..308.`);
  }
  if (/[\r\n]/.test(location)) {
    throw new Error('Redirect location cannot contain CR/LF characters.');
  }
  throw new Redirect(status, location);
}

/**
 * Returns a typed form action validation failure without clearing form fields.
 */
export function fail<T = Record<string, unknown>>(
  status: number,
  data?: T
): ActionFailure<T> {
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    throw new Error(`Invalid fail() status code: ${status}. Expected 400..599.`);
  }
  return new ActionFailure(status, (data ?? {}) as T);
}

/**
 * Creates a JSON HTTP `Response` with `application/json` content type.
 */
export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json; charset=utf-8');
  }
  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

/**
 * Creates a plain-text HTTP `Response`.
 */
export function text(body: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('content-type')) {
    headers.set('content-type', 'text/plain; charset=utf-8');
  }
  return new Response(body, {
    ...init,
    headers,
  });
}

const VALID_COOKIE_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

function assertValidCookieName(name: string): void {
  if (!name || !VALID_COOKIE_NAME_RE.test(name)) {
    throw new Error(`Invalid cookie name: "${name}".`);
  }
}

function assertNoCrLf(value: string, label: string): void {
  if (/[\r\n]/.test(value)) {
    throw new Error(`Cookie ${label} must not contain CR/LF characters.`);
  }
}

function safeDecodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parseCookieHeader(
  header: string | null | undefined,
  decode: (val: string) => string = safeDecodeCookieValue
): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;

  const pairs = header.split(';');
  for (const part of pairs) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    if (!map.has(name)) {
      map.set(name, decode(val));
    }
  }
  return map;
}

export function serializeCookie(
  name: string,
  value: string,
  opts: Partial<CookieSerializeOptions> = {},
  isHttps = false
): string {
  assertValidCookieName(name);
  assertNoCrLf(value, 'value');

  const encode = opts.encode ?? encodeURIComponent;
  const encodedVal = encode(value);
  assertNoCrLf(encodedVal, 'encoded value');

  const segments: string[] = [`${name}=${encodedVal}`];

  const pathVal = opts.path ?? '/';
  assertNoCrLf(pathVal, 'path');
  segments.push(`Path=${pathVal}`);

  if (opts.domain) {
    assertNoCrLf(opts.domain, 'domain');
    segments.push(`Domain=${opts.domain}`);
  }

  if (opts.maxAge !== undefined) {
    if (!Number.isFinite(opts.maxAge)) {
      throw new Error('Cookie maxAge must be a finite number.');
    }
    segments.push(`Max-Age=${Math.trunc(opts.maxAge)}`);
  }

  if (opts.expires) {
    segments.push(`Expires=${opts.expires.toUTCString()}`);
  }

  const httpOnly = opts.httpOnly ?? true;
  if (httpOnly) {
    segments.push('HttpOnly');
  }

  const sameSite = opts.sameSite ?? 'lax';
  const secure = opts.secure ?? (sameSite === 'none' ? true : isHttps);
  if (secure) {
    segments.push('Secure');
  }

  if (sameSite === true || sameSite === 'strict') {
    segments.push('SameSite=Strict');
  } else if (sameSite === 'none') {
    segments.push('SameSite=None');
  } else if (sameSite === 'lax') {
    segments.push('SameSite=Lax');
  }

  if (opts.partitioned) {
    segments.push('Partitioned');
  }

  if (opts.priority === 'low') segments.push('Priority=Low');
  else if (opts.priority === 'medium') segments.push('Priority=Medium');
  else if (opts.priority === 'high') segments.push('Priority=High');

  return segments.join('; ');
}

interface StoredCookieMutation {
  readonly name: string;
  readonly value: string | undefined;
  readonly header: string;
}

export interface CookieJarHandle {
  readonly cookies: Cookies;
  getSetCookieHeaders(): string[];
}

export function createCookies(request: Request, url?: URL): CookieJarHandle {
  const targetUrl = url ?? new URL(request.url, 'http://localhost');
  const isHttps = targetUrl.protocol === 'https:';
  const rawHeader = request.headers.get('cookie');
  const initial = parseCookieHeader(rawHeader);
  const mutations = new Map<string, StoredCookieMutation>();

  const toKey = (name: string, pathVal = '/', domain?: string): string =>
    `${name}::${domain ?? ''}::${pathVal}`;

  const cookies: Cookies = {
    get(name: string, opts?: CookieParseOptions): string | undefined {
      for (const mut of Array.from(mutations.values()).reverse()) {
        if (mut.name === name) {
          return mut.value;
        }
      }
      if (opts?.decode && rawHeader) {
        const reparsed = parseCookieHeader(rawHeader, opts.decode);
        return reparsed.get(name);
      }
      return initial.get(name);
    },

    getAll(opts?: CookieParseOptions): Array<{ name: string; value: string }> {
      const merged = opts?.decode && rawHeader
        ? parseCookieHeader(rawHeader, opts.decode)
        : new Map(initial);

      for (const mut of mutations.values()) {
        if (mut.value === undefined) {
          merged.delete(mut.name);
        } else {
          merged.set(mut.name, mut.value);
        }
      }

      const result: Array<{ name: string; value: string }> = [];
      for (const [name, value] of merged.entries()) {
        result.push({ name, value });
      }
      return result;
    },

    set(name: string, value: string, opts: CookieSerializeOptions): void {
      const normalizedOpts: CookieSerializeOptions = {
        ...opts,
        path: opts?.path ?? '/',
      };
      const serialized = serializeCookie(name, value, normalizedOpts, isHttps);
      mutations.set(toKey(name, normalizedOpts.path, normalizedOpts.domain), {
        name,
        value,
        header: serialized,
      });
    },

    delete(name: string, opts: CookieDeleteOptions): void {
      const normalizedOpts: CookieSerializeOptions = {
        ...opts,
        path: opts?.path ?? '/',
        maxAge: 0,
        expires: new Date(0),
      };
      const serialized = serializeCookie(name, '', normalizedOpts, isHttps);
      mutations.set(toKey(name, normalizedOpts.path, normalizedOpts.domain), {
        name,
        value: undefined,
        header: serialized,
      });
    },

    serialize(name: string, value: string, opts: CookieSerializeOptions): string {
      return serializeCookie(name, value, { ...opts, path: opts?.path ?? '/' }, isHttps);
    },
  };

  return {
    cookies,
    getSetCookieHeaders(): string[] {
      return Array.from(mutations.values()).map((m) => m.header);
    },
  };
}

/**
 * Composes multiple `Handle` middlewares cleanly in sequence, merging `ResolveOptions`.
 */
export function sequence(...handlers: Handle[]): Handle {
  const validHandlers = handlers.filter((fn) => typeof fn === 'function');
  if (validHandlers.length === 0) {
    return ({ event, resolve }) => resolve(event);
  }

  return ({ event: rootEvent, resolve: rootResolve }) => {
    const applyHandle = (
      index: number,
      currentEvent: RequestEvent,
      outerOpts?: ResolveOptions
    ): Response | Promise<Response> => {
      if (index >= validHandlers.length) {
        return rootResolve(currentEvent, outerOpts);
      }

      const handler = validHandlers[index]!;
      return handler({
        event: currentEvent,
        resolve(nextEvent, innerOpts) {
          let mergedOpts: ResolveOptions | undefined = outerOpts;
          if (innerOpts || outerOpts) {
            const outerTransform = outerOpts?.transformPageChunk;
            const innerTransform = innerOpts?.transformPageChunk;

            mergedOpts = {
              preload: innerOpts?.preload ?? outerOpts?.preload,
              filterSerializedResponseHeaders:
                innerOpts?.filterSerializedResponseHeaders ??
                outerOpts?.filterSerializedResponseHeaders,
              transformPageChunk:
                outerTransform && innerTransform
                  ? async (input) => {
                      const intermediate = await outerTransform(input);
                      return innerTransform({ html: intermediate, done: input.done });
                    }
                  : (innerTransform ?? outerTransform),
            };
          }
          return applyHandle(index + 1, nextEvent, mergedOpts);
        },
      });
    };

    return applyHandle(0, rootEvent);
  };
}

export interface CreateRequestEventOptions {
  readonly request: Request;
  readonly url?: URL;
  readonly params?: Record<string, string>;
  readonly routeId?: string | null;
  readonly platform?: Record<string, unknown>;
  readonly getClientAddress?: () => string;
  readonly isDataRequest?: boolean;
  readonly isSubRequest?: boolean;
  readonly handleFetch?: HandleFetch;
  readonly baseFetch?: typeof fetch;
  readonly internalDispatch?: (request: Request) => Promise<Response>;
  readonly onDepends?: (tagsOrUrls: ReadonlyArray<string | URL>) => void;
  readonly onInvalidate?: (
    target?: ServerInvalidateTarget,
    options?: ServerInvalidateOptions
  ) => Promise<number>;
}

export interface RequestEventInternal {
  readonly event: RequestEvent;
  readonly cookieJar: CookieJarHandle;
  readonly extraHeaders: Headers;
}

export function createRequestEvent(
  options: CreateRequestEventOptions
): RequestEventInternal {
  const request = options.request;
  const url = options.url ?? new URL(request.url, 'http://localhost');
  const cookieJar = createCookies(request, url);
  const extraHeaders = new Headers();
  const locals: AppLocals = {};

  const getClientAddress =
    options.getClientAddress ??
    (() => {
      const cf = request.headers.get('cf-connecting-ip');
      if (cf) return cf.trim();
      const xff = request.headers.get('x-forwarded-for');
      if (xff) {
        const first = xff.split(',')[0]?.trim();
        if (first) return first;
      }
      const xReal = request.headers.get('x-real-ip');
      if (xReal) return xReal.trim();
      return '127.0.0.1';
    });

  const rawFetch: typeof fetch = async (input, init) => {
    const resolvedUrl =
      typeof input === 'string'
        ? new URL(input, url.origin)
        : input instanceof URL
          ? input
          : new URL(input.url, url.origin);

    const headers = new Headers(
      input instanceof Request ? input.headers : init?.headers
    );

    // Only forward incoming cookies to same-origin internal fetches if not set explicitly
    if (resolvedUrl.origin === url.origin && !headers.has('cookie')) {
      const rawCookie = request.headers.get('cookie');
      if (rawCookie) {
        headers.set('cookie', rawCookie);
      }
    }

    const nextReq =
      input instanceof Request
        ? new Request(resolvedUrl.toString(), {
            method: init?.method ?? input.method,
            headers,
            body: init?.body !== undefined ? init.body : input.body,
            signal: init?.signal ?? input.signal,
          })
        : new Request(resolvedUrl.toString(), {
            ...init,
            headers,
          });

    const baseFetchImpl: typeof fetch = async (reqInput, reqInit) => {
      const r =
        reqInput instanceof Request ? reqInput : new Request(reqInput, reqInit);
      const reqUrl = new URL(r.url);
      if (options.internalDispatch && reqUrl.origin === url.origin) {
        return options.internalDispatch(r);
      }
      const fallback = options.baseFetch ?? globalThis.fetch;
      return fallback(r);
    };

    if (options.handleFetch) {
      return options.handleFetch({
        event,
        request: nextReq,
        fetch: baseFetchImpl,
      });
    }
    return baseFetchImpl(nextReq);
  };

  const event: RequestEvent = {
    request,
    url,
    params: options.params ?? {},
    route: { id: options.routeId ?? null },
    locals,
    cookies: cookieJar.cookies,
    fetch: rawFetch,
    getClientAddress,
    platform: options.platform,
    isDataRequest: Boolean(options.isDataRequest),
    isSubRequest: Boolean(options.isSubRequest),
    setHeaders(headersObj: Record<string, string>) {
      for (const [key, val] of Object.entries(headersObj)) {
        const lower = key.toLowerCase();
        if (lower === 'set-cookie') {
          extraHeaders.append(key, val);
        } else {
          extraHeaders.set(key, val);
        }
      }
    },
    depends(...tagsOrUrls: Array<string | URL>) {
      if (options.onDepends && tagsOrUrls.length > 0) {
        options.onDepends(tagsOrUrls);
      }
    },
    async invalidate(
      target?: ServerInvalidateTarget,
      invOptions?: ServerInvalidateOptions
    ): Promise<number> {
      if (options.onInvalidate) {
        return options.onInvalidate(target, invOptions);
      }
      return 0;
    },
  };

  return {
    event,
    cookieJar,
    extraHeaders,
  };
}

/**
 * Merges extra headers and queued `Set-Cookie` headers cleanly into a `Response`.
 */
export function applyEventHeadersToResponse(
  response: Response,
  extraHeaders: Headers,
  setCookieHeaders: readonly string[]
): Response {
  const hasExtra = Array.from(extraHeaders.keys()).length > 0;
  if (!hasExtra && setCookieHeaders.length === 0) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const [k, v] of extraHeaders.entries()) {
    if (k.toLowerCase() === 'set-cookie') {
      headers.append(k, v);
    } else if (!headers.has(k)) {
      headers.set(k, v);
    }
  }
  for (const sc of setCookieHeaders) {
    headers.append('set-cookie', sc);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function invokeHandleError(
  err: unknown,
  event: RequestEvent,
  status: number,
  handleError?: HandleError
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (isHttpError(err)) {
    return {
      status: err.status,
      body: { ...err.body },
    };
  }

  const safeDefaultMessage = status >= 500 ? 'Internal Error' : 'Error';
  if (handleError) {
    try {
      const shaped = await handleError({
        error: err,
        event,
        status,
        message: safeDefaultMessage,
      });
      if (shaped && typeof shaped === 'object') {
        return {
          status,
          body: {
            ...shaped,
            message: typeof shaped.message === 'string' ? shaped.message : safeDefaultMessage,
          },
        };
      }
    } catch {
      // Never throw out of handleError back into uncaught path
    }
  }

  return {
    status,
    body: { message: safeDefaultMessage },
  };
}

export function renderDefaultHttpErrorDocument(
  status: number,
  body: Record<string, unknown>
): string {
  const msg = typeof body.message === 'string' ? body.message : 'Error';
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<title>${status} ${escapeHtml(msg)}</title>`,
    '</head>',
    '<body>',
    `<main data-sea-error-page style="font-family:system-ui,sans-serif;padding:2rem;">`,
    `<h1>${status}</h1>`,
    `<p>${escapeHtml(msg)}</p>`,
    `</main>`,
    '</body>',
    '</html>',
  ].join('\n');
}

export {
  type StandardSchemaV1,
  type InferSchemaInput,
  type InferSchemaOutput,
  isStandardSchema,
  formatIssuePath,
  formatIssueDotPath,
  type ActionValidationOptions,
  type ActionValidationErrorData,
  type ActionValidationResult,
  type ActionConfig,
  type Action,
  type Actions,
  formDataToObject,
  validateSchema,
  validateAction,
  action,
} from './validation';
