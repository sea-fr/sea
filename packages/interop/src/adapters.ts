import { effect, onCleanup, untrack } from '@sea/reactivity';
import type { ComponentFn } from '@sea/runtime';

export interface MountAdapter<
  P extends object = Record<string, unknown>,
  THandle = unknown,
> {
  mount(container: HTMLElement, props: P): THandle;
  update?(handle: THandle, props: P): void;
  unmount?(handle: THandle, container: HTMLElement): void;
}

export interface MountAdapterOptions {
  /** Wrapper element tag name hosting the mounted widget. Defaults to `'div'`. */
  tagName?: string;
  /** Apply `display: contents` on host wrapper to avoid extra layout boxes. Defaults to `true`. */
  displayContents?: boolean;
}

function readPropsSnapshot<P extends object>(props: P): P {
  const snapshot: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    snapshot[key] = (props as Record<string, unknown>)[key];
  }
  return snapshot as P;
}

/**
 * Wraps an imperative external UI library or framework mount/update/unmount lifecycle
 * into a native reactive Sea `ComponentFn`.
 */
export function createMountAdapter<
  P extends object = Record<string, unknown>,
  THandle = unknown,
>(
  adapter: MountAdapter<P, THandle>,
  options: MountAdapterOptions = {}
): ComponentFn<P> {
  const tagName = options.tagName ?? 'div';
  const useDisplayContents = options.displayContents ?? true;

  return (props: P): Node => {
    const container = document.createElement(tagName);
    if (useDisplayContents) {
      container.style.display = 'contents';
    }

    let handle: THandle | undefined;
    let isMounted = false;

    effect(() => {
      // Read enumerable getters/properties inside reactive effect so changes trigger updates
      const snapshot = readPropsSnapshot(props);

      untrack(() => {
        if (!isMounted) {
          handle = adapter.mount(container, snapshot);
          isMounted = true;
        } else if (adapter.update) {
          adapter.update(handle as THandle, snapshot);
        } else {
          adapter.unmount?.(handle as THandle, container);
          container.replaceChildren();
          handle = adapter.mount(container, snapshot);
        }
      });
    });

    onCleanup(() => {
      if (isMounted) {
        isMounted = false;
        adapter.unmount?.(handle as THandle, container);
      }
    });

    return container;
  };
}

export interface ReactLikeModule {
  createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown;
}

export interface ReactRootLike {
  render(element: unknown): void;
  unmount(): void;
}

export interface ReactDomClientLike {
  createRoot(container: HTMLElement): ReactRootLike;
}

/**
 * Creates a lightweight optional adapter converting user-supplied React components
 * into Sea-mountable components without adding React to Sea's core runtime.
 *
 * Boundary note: React Context from ancestor React trees does not traverse Sea component
 * boundaries, and Sea slot projections are not implicitly converted into React JSX children.
 */
export function createReactAdapter(
  React: ReactLikeModule,
  ReactDOMClient: ReactDomClientLike,
  options: MountAdapterOptions = {}
): <P extends object = Record<string, unknown>>(ReactComponent: unknown) => ComponentFn<P> {
  if (typeof React?.createElement !== 'function') {
    throw new Error('[Sea:INTEROP] createReactAdapter requires React with createElement().');
  }
  if (typeof ReactDOMClient?.createRoot !== 'function') {
    throw new Error('[Sea:INTEROP] createReactAdapter requires react-dom/client with createRoot().');
  }

  return function adaptReactComponent<P extends object = Record<string, unknown>>(
    ReactComponent: unknown
  ): ComponentFn<P> {
    return createMountAdapter<P, ReactRootLike>(
      {
        mount(container, props) {
          const root = ReactDOMClient.createRoot(container);
          root.render(React.createElement(ReactComponent, props as Record<string, unknown>));
          return root;
        },
        update(root, props) {
          root.render(React.createElement(ReactComponent, props as Record<string, unknown>));
        },
        unmount(root) {
          root.unmount();
        },
      },
      options
    );
  };
}
