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

const SSR_DELEGATE_SYMBOL = Symbol.for('@sea/router/ssrDelegate');
const CANCELLED_ROUTERS_SYMBOL = Symbol.for('@sea/router/cancelledRouters');

type GlobalWithBridge = typeof globalThis & {
  [SSR_DELEGATE_SYMBOL]?: RouterSsrDelegate | null;
  [CANCELLED_ROUTERS_SYMBOL]?: WeakSet<object>;
};

export function registerRouterSsrDelegate(delegate: RouterSsrDelegate | null): void {
  (globalThis as GlobalWithBridge)[SSR_DELEGATE_SYMBOL] = delegate;
}

export function getRouterSsrDelegate(): RouterSsrDelegate | null {
  return (globalThis as GlobalWithBridge)[SSR_DELEGATE_SYMBOL] ?? null;
}

function getCancelledSet(): WeakSet<object> {
  const g = globalThis as GlobalWithBridge;
  let set = g[CANCELLED_ROUTERS_SYMBOL];
  if (!set) {
    set = new WeakSet<object>();
    g[CANCELLED_ROUTERS_SYMBOL] = set;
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
