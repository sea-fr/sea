import {
  createRequestEvent,
  isActionFailure,
  type AppLocals,
  type RequestEvent,
} from '@sea/server/kit';
import type { ServerActionFn } from '@sea/kit';

export interface ReadStreamResult {
  readonly chunks: readonly string[];
  readonly html: string;
}

/**
 * Reads a Web `ReadableStream<Uint8Array>` chunk-by-chunk so tests can assert
 * exact out-of-order streaming arrival order and full assembled HTML.
 */
export async function readStream(
  stream: ReadableStream<Uint8Array>
): Promise<ReadStreamResult> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(decoder.decode(value, { stream: true }));
  }
  const tail = decoder.decode();
  if (tail) chunks.push(tail);

  return {
    chunks,
    html: chunks.join(''),
  };
}

export async function streamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const { html } = await readStream(stream);
  return html;
}

export interface TestRequestEventOptions<
  Params extends Record<string, string> = Record<string, string>,
  RouteId extends string | null = string | null,
> {
  readonly method?: string;
  readonly headers?: HeadersInit;
  readonly body?: BodyInit | Record<string, unknown> | null;
  readonly params?: Params;
  readonly routeId?: RouteId;
  readonly locals?: AppLocals;
  readonly clientAddress?: string;
  readonly isDataRequest?: boolean;
  readonly fetchFn?: typeof fetch;
}

/**
 * Builds a clean SeaKit `RequestEvent` for unit testing `.server.ts` loaders, endpoints, and actions.
 */
export function createTestRequestEvent<
  Params extends Record<string, string> = Record<string, string>,
  RouteId extends string | null = string | null,
>(
  urlOrRequest: string | Request = 'http://localhost/',
  options: TestRequestEventOptions<Params, RouteId> = {}
): {
  event: RequestEvent<Params, RouteId>;
  getResponseHeaders: () => Headers;
  getSetCookieHeaders: () => string[];
} {
  let req: Request;
  if (urlOrRequest instanceof Request) {
    req = urlOrRequest;
  } else {
    const fullUrl = urlOrRequest.startsWith('http')
      ? urlOrRequest
      : `http://localhost${urlOrRequest.startsWith('/') ? '' : '/'}${urlOrRequest}`;
    const headers = new Headers(options.headers);
    let bodyInit: BodyInit | null | undefined;
    if (
      options.body !== null &&
      options.body !== undefined &&
      typeof options.body === 'object' &&
      !(options.body instanceof FormData) &&
      !(options.body instanceof URLSearchParams) &&
      !(options.body instanceof Blob) &&
      !(options.body instanceof ArrayBuffer) &&
      !ArrayBuffer.isView(options.body) &&
      !(options.body instanceof ReadableStream)
    ) {
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      bodyInit = JSON.stringify(options.body);
    } else {
      bodyInit = options.body as BodyInit | null | undefined;
    }

    req = new Request(fullUrl, {
      method: options.method ?? (bodyInit ? 'POST' : 'GET'),
      headers,
      body: bodyInit,
    });
  }

  const { event, cookieJar, extraHeaders } = createRequestEvent({
    request: req,
    params: (options.params ?? {}) as Record<string, string>,
    routeId: (options.routeId ?? null) as string | null,
    baseFetch: options.fetchFn,
    getClientAddress: () => options.clientAddress ?? '127.0.0.1',
    isDataRequest: options.isDataRequest,
  });

  if (options.locals) {
    Object.assign(event.locals, options.locals);
  }

  return {
    event: event as unknown as RequestEvent<Params, RouteId>,
    getResponseHeaders: () => extraHeaders,
    getSetCookieHeaders: () => cookieJar.getSetCookieHeaders(),
  };
}

export interface TestActionResult<T = unknown> {
  readonly status: number;
  readonly data: T;
  readonly isFailure: boolean;
  readonly headers: Headers;
  readonly setCookies: string[];
}

/**
 * Executes a SeaKit form action cleanly with a FormData/object payload or RequestEvent overrides.
 */
export async function testAction<T = unknown>(
  actionFn: ServerActionFn<T>,
  payload?: FormData | URLSearchParams | Record<string, string | Blob>,
  options: Omit<TestRequestEventOptions, 'body'> & { url?: string } = {}
): Promise<TestActionResult<T>> {
  let body: BodyInit | undefined;
  if (payload instanceof FormData || payload instanceof URLSearchParams) {
    body = payload;
  } else if (payload && typeof payload === 'object') {
    const fd = new FormData();
    for (const [k, v] of Object.entries(payload)) {
      fd.append(k, v);
    }
    body = fd;
  }

  const { event, getResponseHeaders, getSetCookieHeaders } = createTestRequestEvent(
    options.url ?? 'http://localhost/',
    {
      ...options,
      method: options.method ?? 'POST',
      body: body ?? null,
    }
  );

  const res = await actionFn(event);
  if (isActionFailure(res)) {
    return {
      status: res.status,
      data: res.data as T,
      isFailure: true,
      headers: getResponseHeaders(),
      setCookies: getSetCookieHeaders(),
    };
  }

  return {
    status: 200,
    data: res as T,
    isFailure: false,
    headers: getResponseHeaders(),
    setCookies: getSetCookieHeaders(),
  };
}

export async function testHandler(
  handler: (req: Request) => Promise<Response> | Response,
  urlOrRequest: string | Request = '/',
  init?: RequestInit
): Promise<{
  readonly response: Response;
  readonly status: number;
  readonly headers: Headers;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
  readStream(): Promise<ReadStreamResult>;
}> {
  const req =
    urlOrRequest instanceof Request
      ? urlOrRequest
      : new Request(
          urlOrRequest.startsWith('http')
            ? urlOrRequest
            : `http://localhost${urlOrRequest.startsWith('/') ? '' : '/'}${urlOrRequest}`,
          init
        );

  const response = await handler(req);
  return {
    response,
    status: response.status,
    headers: response.headers,
    text: () => response.text(),
    json: <T = unknown>() => response.json() as Promise<T>,
    readStream: async () => {
      if (!response.body) {
        return { chunks: [], html: '' };
      }
      return readStream(response.body);
    },
  };
}
