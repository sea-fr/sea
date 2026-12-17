import {
  SEA_ERROR_SOURCE,
  isRouterDevMode,
  resolveRouteErrorDetails,
  type RouteErrorDevContext,
} from './dev';
import { SeaRouterError, type RouterErrorCode } from './errors';
import type { RouterHydrationState, SerializedRouterError } from './types';

export const DEFAULT_HYDRATION_GLOBAL = '__SEA_ROUTER_STATE__';

const SAFE_GLOBAL_KEY_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
const DEFER_BUS_GLOBAL = '__SEA_DEFER_BUS__';

export interface ExtractedHydrationDefer {
  readonly id: string;
  readonly promise: Promise<unknown>;
}

export interface StreamingHydrationPayload {
  readonly sanitizedState: RouterHydrationState;
  readonly deferred: readonly ExtractedHydrationDefer[];
}

export function escapeJsonForScript(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isPromiseLike(val: unknown): val is PromiseLike<unknown> {
  return (
    val !== null &&
    (typeof val === 'object' || typeof val === 'function') &&
    typeof (val as { then?: unknown }).then === 'function'
  );
}

/**
 * Walks `state.data`, replacing any nested `PromiseLike` values with `{ __seaDefer: id }` tokens
 * so the shell flushes immediately while deferred values stream via `buildDeferredResolutionScript`.
 */
export function extractStreamingHydrationPayload(
  state: RouterHydrationState
): StreamingHydrationPayload {
  if (state.data === undefined || state.data === null || typeof state.data !== 'object') {
    return { sanitizedState: state, deferred: [] };
  }

  let deferSeq = 0;
  const deferred: ExtractedHydrationDefer[] = [];
  const seen = new WeakMap<object, unknown>();

  const cloneWithTokens = (val: unknown, depth: number): unknown => {
    if (depth > 16 || val === null || typeof val !== 'object') {
      return val;
    }
    if (isPromiseLike(val)) {
      const id = `sd${++deferSeq}`;
      deferred.push({ id, promise: Promise.resolve(val) });
      return { __seaDefer: id };
    }
    if (val instanceof Date || val instanceof RegExp || ArrayBuffer.isView(val)) {
      return val;
    }
    if (seen.has(val)) {
      return seen.get(val);
    }
    if (Array.isArray(val)) {
      const arr: unknown[] = new Array(val.length);
      seen.set(val, arr);
      for (let i = 0; i < val.length; i++) {
        arr[i] = cloneWithTokens(val[i], depth + 1);
      }
      return arr;
    }
    const obj: Record<string, unknown> = {};
    seen.set(val, obj);
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      obj[k] = cloneWithTokens(v, depth + 1);
    }
    return obj;
  };

  const sanitizedData = cloneWithTokens(state.data, 0);
  if (deferred.length === 0) {
    return { sanitizedState: state, deferred };
  }

  return {
    sanitizedState: {
      ...state,
      data: sanitizedData,
    },
    deferred,
  };
}

/**
 * Safely serializes a `RouterHydrationState` payload for inline HTML `<script>` embedding,
 * escaping HTML/script-breaking characters (`<`, `>`, `&`, `\u2028`, `\u2029`).
 */
export function serializeHydrationState(state: RouterHydrationState): string {
  const safePayload: RouterHydrationState = {
    url: state.url,
    routeId: state.routeId,
    ...(state.data !== undefined ? { data: state.data } : {}),
    ...(state.error ? { error: state.error } : {}),
  };
  return escapeJsonForScript(JSON.stringify(safePayload));
}

export function buildDeferredBusBootstrap(): string {
  return `window.${DEFER_BUS_GLOBAL}=window.${DEFER_BUS_GLOBAL}||{p:{},r:function(i,o,v){var e=this.p[i];if(e&&e.res){o?e.res(v):e.rej(v);delete this.p[i]}else this.p[i]={s:o?1:2,v:v}},get:function(i){var e=this.p[i];if(e&&e.s){delete this.p[i];return e.s===1?Promise.resolve(e.v):Promise.reject(e.v)}var d={};d.p=new Promise(function(a,b){d.res=a;d.rej=b});this.p[i]=d;return d.p}};`;
}

export function buildDeferredResolutionScript(
  id: string,
  ok: boolean,
  valueOrError: unknown
): string {
  const payload = ok
    ? escapeJsonForScript(JSON.stringify(valueOrError ?? null))
    : escapeJsonForScript(
        JSON.stringify(
          valueOrError instanceof Error
            ? { message: valueOrError.message, name: valueOrError.name }
            : { message: String(valueOrError ?? 'Deferred loader error') }
        )
      );
  return `if(window.${DEFER_BUS_GLOBAL})window.${DEFER_BUS_GLOBAL}.r(${JSON.stringify(id)},${ok ? 'true' : 'false'},${payload});`;
}

export function serializeRouterError(
  err: unknown,
  devCtx?: RouteErrorDevContext
): SerializedRouterError {
  const devExtra = isRouterDevMode()
    ? (() => {
        const details = resolveRouteErrorDetails(err, devCtx);
        return {
          ...(details.stack ? { stack: details.stack } : {}),
          ...(details.componentName ? { componentName: details.componentName } : {}),
          ...(details.sourceFile ? { sourceFile: details.sourceFile } : {}),
        };
      })()
    : {};

  if (err instanceof SeaRouterError) {
    return {
      name: err.name,
      message: err.message,
      code: err.code,
      ...devExtra,
    };
  }
  if (err instanceof Error) {
    const record = err as Error & { code?: unknown; status?: unknown };
    return {
      name: err.name,
      message: err.message,
      ...(typeof record.code === 'string' ? { code: record.code } : {}),
      ...(typeof record.status === 'number' ? { status: record.status } : {}),
      ...devExtra,
    };
  }
  if (typeof err === 'object' && err !== null) {
    const obj = err as Record<string, unknown>;
    return {
      message: typeof obj.message === 'string' ? obj.message : String(err),
      ...(typeof obj.name === 'string' ? { name: obj.name } : {}),
      ...(typeof obj.code === 'string' ? { code: obj.code } : {}),
      ...(typeof obj.status === 'number' ? { status: obj.status } : {}),
      ...devExtra,
    };
  }
  return {
    message: String(err),
    ...devExtra,
  };
}

export function deserializeHydrationError(
  serialized?: SerializedRouterError | null
): Error | null {
  if (!serialized) return null;
  const err =
    serialized.name === 'SeaRouterError' && serialized.code
      ? new SeaRouterError(serialized.code as RouterErrorCode, serialized.message)
      : new Error(serialized.message);
  if (err instanceof SeaRouterError === false && serialized.name) {
    err.name = serialized.name;
  }
  const mutable = err as Error & {
    code?: string;
    status?: number;
    componentName?: string;
    sourceFile?: string;
    [key: symbol]: unknown;
  };
  if (serialized.code && err instanceof SeaRouterError === false) {
    mutable.code = serialized.code;
  }
  if (serialized.status !== undefined) {
    mutable.status = serialized.status;
  }
  if (isRouterDevMode()) {
    if (serialized.stack) {
      mutable.stack = serialized.stack;
    }
    if (serialized.componentName) {
      mutable.componentName = serialized.componentName;
    }
    if (serialized.sourceFile) {
      mutable.sourceFile = serialized.sourceFile;
    }
    if (serialized.componentName || serialized.sourceFile) {
      mutable[SEA_ERROR_SOURCE] = {
        component: serialized.componentName,
        sourceFile: serialized.sourceFile,
      };
    }
  }
  return err;
}

export function createHydrationScriptTag(
  state: RouterHydrationState,
  globalKey = DEFAULT_HYDRATION_GLOBAL,
  options: { nonce?: string; bootstrapDeferredBus?: boolean } = {}
): string {
  if (!SAFE_GLOBAL_KEY_RE.test(globalKey)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_MANIFEST',
      `Invalid hydration global identifier "${globalKey}".`
    );
  }
  const noncePart = options.nonce
    ? ` nonce="${options.nonce.replace(/"/g, '&quot;')}"`
    : '';
  const busPrefix = options.bootstrapDeferredBus ? buildDeferredBusBootstrap() : '';
  return `<script${noncePart}>${busPrefix}window[${JSON.stringify(globalKey)}]=${serializeHydrationState(state)};</script>`;
}

function reviveDeferredValues(
  val: unknown,
  bus: { get(id: string): Promise<unknown> },
  depth = 0
): unknown {
  if (depth > 16 || val === null || typeof val !== 'object') {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => reviveDeferredValues(item, bus, depth + 1));
  }
  const rec = val as Record<string, unknown>;
  if (typeof rec.__seaDefer === 'string' && Object.keys(rec).length === 1) {
    return bus.get(rec.__seaDefer);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k] = reviveDeferredValues(v, bus, depth + 1);
  }
  return out;
}

export function readHydrationState(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
  globalKey = DEFAULT_HYDRATION_GLOBAL
): RouterHydrationState | undefined {
  if (!win || !SAFE_GLOBAL_KEY_RE.test(globalKey)) {
    return undefined;
  }
  const winRec = win as unknown as Record<string, unknown>;
  const raw = winRec[globalKey];
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const candidate = raw as Partial<RouterHydrationState>;
  if (typeof candidate.url !== 'string' || typeof candidate.routeId !== 'string') {
    return undefined;
  }
  const bus = winRec[DEFER_BUS_GLOBAL] as { get?: (id: string) => Promise<unknown> } | undefined;
  if (bus && typeof bus.get === 'function' && candidate.data && typeof candidate.data === 'object') {
    return {
      ...(candidate as RouterHydrationState),
      data: reviveDeferredValues(candidate.data, bus as { get(id: string): Promise<unknown> }),
    };
  }
  return candidate as RouterHydrationState;
}
