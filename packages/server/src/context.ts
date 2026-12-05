import { SeaError } from '@sea/shared';

export interface PendingDeferredChunk {
  readonly id: string;
  readonly promise: Promise<{ readonly id: string; readonly html: string }>;
}

export interface SsrRequestState {
  styles: Map<string, string>;
  contextStack: Array<Map<symbol | string, unknown>>;
  streaming: boolean;
  deferCounter: number;
  pendingDefers: PendingDeferredChunk[];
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
    pendingDefers: [],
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
