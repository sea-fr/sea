import { SeaError } from '@sea/shared';

export interface SsrBoundaryScope {
  readonly id: string;
  readonly renderFallback?:
    | ((err: unknown, reset: () => void) => unknown)
    | string
    | number
    | boolean
    | null;
  readonly onErrorCb?: ((err: unknown, reset: () => void) => void) | null;
  readonly contextSnapshot: Array<Map<symbol | string, unknown>>;
  readonly deferIds: Set<string>;
  readonly childBoundaryIds: Set<string>;
  readonly parentBoundary: SsrBoundaryScope | null;
  failed: boolean;
}

export interface DeferredSettlementResult {
  readonly id: string;
  readonly kind: 'defer' | 'boundary-error' | 'script';
  readonly html: string;
  readonly boundaryId?: string;
  readonly suppressed?: boolean;
  readonly error?: unknown;
}

export interface PendingDeferredChunk {
  readonly id: string;
  readonly boundary: SsrBoundaryScope | null;
  readonly promise: Promise<DeferredSettlementResult>;
}

export interface TrackedSsrIsland {
  readonly name: string;
  count: number;
  readonly strategies: Set<string>;
  readonly priorities: Set<string>;
}

export interface SsrRequestState {
  styles: Map<string, string>;
  contextStack: Array<Map<symbol | string, unknown>>;
  streaming: boolean;
  deferCounter: number;
  boundaryCounter: number;
  scriptCounter: number;
  pendingDefers: PendingDeferredChunk[];
  boundaryStack: SsrBoundaryScope[];
  activeBoundaries: Map<string, SsrBoundaryScope>;
  islands: Map<string, TrackedSsrIsland>;
}

const REQUEST_STACK_KEY = Symbol.for('@sea/server.requestStack');

function getRequestStack(): SsrRequestState[] {
  const g = globalThis as Record<symbol, unknown>;
  let stack = g[REQUEST_STACK_KEY] as SsrRequestState[] | undefined;
  if (!stack) {
    stack = [];
    g[REQUEST_STACK_KEY] = stack;
  }
  return stack;
}

export function createSsrRequestState(
  options: { streaming?: boolean } = {}
): SsrRequestState {
  return {
    styles: new Map(),
    contextStack: [],
    streaming: Boolean(options.streaming),
    deferCounter: 0,
    boundaryCounter: 0,
    scriptCounter: 0,
    pendingDefers: [],
    boundaryStack: [],
    activeBoundaries: new Map(),
    islands: new Map(),
  };
}

export function getActiveRequestState(): SsrRequestState | null {
  const requestStack = getRequestStack();
  return requestStack.length > 0 ? requestStack[requestStack.length - 1]! : null;
}

export function runInRequestContext<T>(
  fn: (state: SsrRequestState) => T,
  state: SsrRequestState = createSsrRequestState()
): T {
  const requestStack = getRequestStack();
  requestStack.push(state);
  try {
    return fn(state);
  } finally {
    requestStack.pop();
  }
}

export function runInRestoredStreamingContext<T>(
  reqState: SsrRequestState,
  contextSnapshot: Array<Map<symbol | string, unknown>>,
  boundarySnapshot: SsrBoundaryScope[],
  fn: () => T
): T {
  return runInRequestContext(() => {
    const prevContext = reqState.contextStack;
    const prevBoundaries = reqState.boundaryStack;
    reqState.contextStack = [...contextSnapshot];
    reqState.boundaryStack = [...boundarySnapshot];
    try {
      return fn();
    } finally {
      reqState.contextStack = prevContext;
      reqState.boundaryStack = prevBoundaries;
    }
  }, reqState);
}

export function enqueueStreamingScript(promise: Promise<string>): boolean {
  const active = getActiveRequestState();
  if (!active || !active.streaming) {
    Promise.resolve(promise).catch(() => {});
    return false;
  }
  const id = `sc${++active.scriptCounter}`;
  active.pendingDefers.push({
    id,
    boundary: null,
    promise: Promise.resolve(promise).then((scriptCode) => ({
      id,
      kind: 'script' as const,
      html: scriptCode,
    })),
  });
  return true;
}

export function recordSsrIsland(
  name: string,
  strategy: string,
  priority = 'normal'
): void {
  const active = getActiveRequestState();
  if (!active) return;
  let rec = active.islands.get(name);
  if (!rec) {
    rec = {
      name,
      count: 0,
      strategies: new Set(),
      priorities: new Set(),
    };
    active.islands.set(name, rec);
  }
  rec.count++;
  rec.strategies.add(strategy);
  rec.priorities.add(priority);
}

export function withComponentContextScope<T>(fn: () => T): T {
  const active = getActiveRequestState();
  if (!active) {
    throw new SeaError(
      'SSR_NO_REQUEST_CONTEXT',
      'SSR component rendered outside renderToString() request context.'
    );
  }
  const scope = new Map<symbol | string, unknown>();
  active.contextStack.push(scope);
  try {
    return fn();
  } finally {
    active.contextStack.pop();
  }
}

export function pushStyle(id: string, css: string): void {
  if (!css || !css.trim()) return;
  const active = getActiveRequestState();
  if (!active) return;
  if (!active.styles.has(id)) {
    active.styles.set(id, css);
  }
}

export function setSsrContextValue(key: symbol | string, value: unknown): void {
  const active = getActiveRequestState();
  if (!active || active.contextStack.length === 0) {
    throw new SeaError(
      'SSR_CONTEXT_OUTSIDE_COMPONENT',
      `context.provide("${String(key)}") called outside an active SSR component render.`
    );
  }
  const topScope = active.contextStack[active.contextStack.length - 1]!;
  topScope.set(key, value);
}

export function getSsrContextValue<T>(key: symbol | string): {
  found: boolean;
  value: T | undefined;
} {
  const active = getActiveRequestState();
  if (!active) {
    return { found: false, value: undefined };
  }
  for (let i = active.contextStack.length - 1; i >= 0; i--) {
    const scope = active.contextStack[i]!;
    if (scope.has(key)) {
      return { found: true, value: scope.get(key) as T };
    }
  }
  return { found: false, value: undefined };
}
