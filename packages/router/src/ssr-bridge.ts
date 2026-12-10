import type { AwaitProps, FormProps, LinkProps, RouterViewProps } from './types';

export interface RouterSsrDelegate {
  readonly isSsrActive: () => boolean;
  readonly renderRouterView: (props?: RouterViewProps) => string;
  readonly renderLink: (props: LinkProps, slots?: Record<string, () => unknown>) => string;
  readonly renderForm?: (props: FormProps, slots?: Record<string, () => unknown>) => string;
  readonly renderAwait?: (
    props: AwaitProps<unknown>,
    slots?: Record<string, (...args: unknown[]) => unknown>
  ) => string;
}

let ssrDelegateSym: symbol | undefined;
let cancelledRoutersSym: symbol | undefined;

function getSsrDelegateSymbol(): symbol {
  return (ssrDelegateSym ??= Symbol.for('@sea/router/ssrDelegate'));
}

function getCancelledRoutersSymbol(): symbol {
  return (cancelledRoutersSym ??= Symbol.for('@sea/router/cancelledRouters'));
}

type GlobalWithBridge = typeof globalThis & Record<symbol, unknown>;

export function registerRouterSsrDelegate(delegate: RouterSsrDelegate | null): void {
  (globalThis as GlobalWithBridge)[getSsrDelegateSymbol()] = delegate;
}

export function getRouterSsrDelegate(): RouterSsrDelegate | null {
  return ((globalThis as GlobalWithBridge)[getSsrDelegateSymbol()] as RouterSsrDelegate | null | undefined) ?? null;
}

function getCancelledSet(): WeakSet<object> {
  const g = globalThis as GlobalWithBridge;
  const sym = getCancelledRoutersSymbol();
  let set = g[sym] as WeakSet<object> | undefined;
  if (!set) {
    set = new WeakSet<object>();
    g[sym] = set;
  }
  return set;
}

export function markRouterCancelled(router: object, cancelled: boolean): void {
  const set = getCancelledSet();
  if (cancelled) {
    set.add(router);
  } else {
    set.delete(router);
  }
}

export function isRouterCancelled(router: object): boolean {
  return getCancelledSet().has(router);
}
