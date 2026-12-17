import type { ActionFn, ActionReturn } from '@sea/dom';

export interface ActionAdapterHooks<
  TNode extends Element = HTMLElement,
  P = undefined,
  THandle = unknown,
> {
  mount(node: TNode, params: P): THandle;
  update?(handle: THandle, params: P, node: TNode): THandle | void;
  destroy?(handle: THandle, node: TNode): void;
}

/**
 * Wraps an imperative vanilla JS library (such as Chart.js, Floating UI, TanStack Table,
 * or CodeMirror) into a typed reactive Sea `use:action` directive.
 */
export function createActionAdapter<
  TNode extends Element = HTMLElement,
  P = undefined,
  THandle = unknown,
>(hooks: ActionAdapterHooks<TNode, P, THandle>): ActionFn<TNode, P> {
  return (node: TNode, initialParams: P): ActionReturn<P> => {
    let handle = hooks.mount(node, initialParams);

    return {
      update(nextParams: P) {
        if (hooks.update) {
          const updated = hooks.update(handle, nextParams, node);
          if (updated !== undefined) {
            handle = updated;
          }
        } else {
          hooks.destroy?.(handle, node);
          handle = hooks.mount(node, nextParams);
        }
      },
      destroy() {
        hooks.destroy?.(handle, node);
      },
    };
  };
}
