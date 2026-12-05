import { SeaRouterError, type RouterErrorCode } from './errors';
import type { RouterHydrationState, SerializedRouterError } from './types';

export const DEFAULT_HYDRATION_GLOBAL = '__SEA_ROUTER_STATE__';

const SAFE_GLOBAL_KEY_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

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
  return JSON.stringify(safePayload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function serializeRouterError(err: unknown): SerializedRouterError {
  if (err instanceof SeaRouterError) {
    return {
      name: err.name,
      message: err.message,
      code: err.code,
    };
  }
  if (err instanceof Error) {
    const record = err as Error & { code?: unknown; status?: unknown };
    return {
      name: err.name,
      message: err.message,
      ...(typeof record.code === 'string' ? { code: record.code } : {}),
      ...(typeof record.status === 'number' ? { status: record.status } : {}),
    };
  }
  if (typeof err === 'object' && err !== null) {
    const obj = err as Record<string, unknown>;
    return {
      message: typeof obj.message === 'string' ? obj.message : String(err),
      ...(typeof obj.name === 'string' ? { name: obj.name } : {}),
      ...(typeof obj.code === 'string' ? { code: obj.code } : {}),
      ...(typeof obj.status === 'number' ? { status: obj.status } : {}),
    };
  }
  return {
    message: String(err),
  };
}

export function deserializeHydrationError(
  serialized?: SerializedRouterError | null
): Error | null {
  if (!serialized) return null;
  if (serialized.name === 'SeaRouterError' && serialized.code) {
    return new SeaRouterError(serialized.code as RouterErrorCode, serialized.message);
  }
  const err = new Error(serialized.message);
  if (serialized.name) err.name = serialized.name;
  const mutable = err as Error & { code?: string; status?: number };
  if (serialized.code) mutable.code = serialized.code;
  if (serialized.status !== undefined) mutable.status = serialized.status;
  return err;
}

export function createHydrationScriptTag(
  state: RouterHydrationState,
  globalKey = DEFAULT_HYDRATION_GLOBAL
): string {
  if (!SAFE_GLOBAL_KEY_RE.test(globalKey)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_MANIFEST',
      `Invalid hydration global identifier "${globalKey}".`
    );
  }
  return `<script>window[${JSON.stringify(globalKey)}]=${serializeHydrationState(state)};</script>`;
}

export function readHydrationState(
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
  globalKey = DEFAULT_HYDRATION_GLOBAL
): RouterHydrationState | undefined {
  if (!win || !SAFE_GLOBAL_KEY_RE.test(globalKey)) {
    return undefined;
  }
  const raw = (win as unknown as Record<string, unknown>)[globalKey];
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const candidate = raw as Partial<RouterHydrationState>;
  if (typeof candidate.url !== 'string' || typeof candidate.routeId !== 'string') {
    return undefined;
  }
  return candidate as RouterHydrationState;
}
