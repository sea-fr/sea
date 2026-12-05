import type { ComponentFn, SlotsMap } from '@sea/dom';
import { flushSync, signal } from '@sea/reactivity';
import { hydrate, mount, type MountedApp } from '@sea/runtime';
import { renderToString, type SsrComponent, type SsrRenderResult, type SsrSlotsMap } from '@sea/server';
import { compileSeaComponent, compileSeaSsrComponent, type CompileSeaRuntimeOptions } from './compile';
import { registerTestCleanup, setupTestDom } from './env';
import { createQueries, type BoundQueries } from './queries';

export interface RenderOptions<P extends object = Record<string, unknown>> {
  readonly props?: P;
  readonly slots?: SlotsMap;
  readonly container?: Element;
  /** When true (or string HTML provided), uses `hydrate()` instead of `mount()`. */
  readonly hydrate?: boolean | string;
}

export interface RenderResult<P extends object = Record<string, unknown>> extends BoundQueries {
  readonly container: Element;
  readonly baseElement: Element;
  unmount(): void;
  rerender(nextProps: Partial<P>): void;
  html(): string;
  text(): string;
}

export interface RenderSsrOptions<P extends object = Record<string, unknown>> {
  readonly props?: P;
  readonly slots?: SsrSlotsMap;
}

export interface RenderSsrResult extends SsrRenderResult, BoundQueries {
  readonly container: Element;
}

function createReactivePropsProxy<P extends object>(initial: P): {
  proxy: P;
  update: (next: Partial<P>) => void;
} {
  const sig = signal<P>({ ...initial });
  const proxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return (sig.get() as Record<PropertyKey, unknown>)[prop];
      },
      has(_target, prop) {
        return prop in sig.get();
      },
      ownKeys() {
        return Reflect.ownKeys(sig.get());
      },
      getOwnPropertyDescriptor(_target, prop) {
        const val = sig.get();
        if (prop in val) {
          return {
            enumerable: true,
            configurable: true,
            value: (val as Record<PropertyKey, unknown>)[prop],
          };
        }
        return undefined;
      },
    }
  ) as P;

  return {
    proxy,
    update(next: Partial<P>) {
      sig.update((prev) => ({ ...prev, ...next }));
      flushSync();
    },
  };
}

/**
 * Mounts or hydrates a Sea component into a detached or document-attached test container
 * with automatic cleanup tracking and ergonomic accessible queries.
 */
export function render<P extends object = Record<string, unknown>>(
  Component: ComponentFn<P>,
  options: RenderOptions<P> = {}
): RenderResult<P> {
  const doc = setupTestDom();
  const baseElement = doc.body ?? doc.documentElement;
  const ownsContainer = !options.container;
  const container = options.container ?? doc.createElement('div');

  if (ownsContainer && baseElement && !container.parentNode) {
    baseElement.appendChild(container);
  }

  if (typeof options.hydrate === 'string') {
    container.innerHTML = options.hydrate;
  }

  const { proxy: reactiveProps, update: updateProps } = createReactivePropsProxy(
    (options.props ?? {}) as P
  );

  let app: MountedApp | null = options.hydrate
    ? hydrate(Component, container, reactiveProps, options.slots ?? {})
    : mount(Component, container, reactiveProps, options.slots ?? {});

  flushSync();

  const performUnmount = (): void => {
    if (app) {
      app.unmount();
      app = null;
    }
    if (ownsContainer && container.parentNode) {
      container.parentNode.removeChild(container);
    }
  };

  const unregister = registerTestCleanup(performUnmount);
  const queries = createQueries(container);

  return {
    container,
    baseElement,
    ...queries,
    unmount(): void {
      unregister();
      performUnmount();
    },
    rerender(nextProps: Partial<P>): void {
      updateProps(nextProps);
    },
    html(): string {
      return container.innerHTML;
    },
    text(): string {
      return (container.textContent ?? '').trim();
    },
  };
}

/**
 * Compiles an in-memory `.sea` component string and mounts it using `render()`.
 */
export function renderSea<P extends object = Record<string, unknown>>(
  source: string,
  options: RenderOptions<P> & { compile?: CompileSeaRuntimeOptions } = {}
): RenderResult<P> {
  const Comp = compileSeaComponent<P>(source, options.compile);
  return render(Comp, options);
}

/**
 * Renders an SSR Sea component via `@sea/server`'s `renderToString()` and attaches
 * a parsed DOM fragment so all `getBy*` / `queryBy*` assertions work seamlessly.
 */
export function renderSsr<P extends object = Record<string, unknown>>(
  Component: SsrComponent<P>,
  options: RenderSsrOptions<P> = {}
): RenderSsrResult {
  const doc = setupTestDom();
  const res = renderToString(
    Component,
    (options.props ?? {}) as P,
    options.slots ?? {}
  );
  const container = doc.createElement('div');
  container.innerHTML = res.html;
  const queries = createQueries(container);
  return {
    ...res,
    container,
    ...queries,
  };
}

/**
 * Compiles an in-memory `.sea` component string with `target: 'ssr'` and renders it via `renderSsr()`.
 */
export function renderSsrSea<P extends object = Record<string, unknown>>(
  source: string,
  options: RenderSsrOptions<P> & { compile?: CompileSeaRuntimeOptions } = {}
): RenderSsrResult {
  const Comp = compileSeaSsrComponent<P>(source, options.compile);
  return renderSsr(Comp, options);
}
