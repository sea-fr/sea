import { batch, effect, getOwner, onCleanup, signal, untrack } from './index';

export interface ResourceOptions<T> {
  /** Initial value before the first fetch resolves. */
  initialValue?: T;
  /** If true, initial fetch is deferred until refetch() is called or the source changes. */
  defer?: boolean;
  /** Optional debug name for DevTools inspection. */
  name?: string;
}

export interface ResourceFetcherInfo<T> {
  readonly signal: AbortSignal;
  readonly prev: T | undefined;
  readonly refetching: boolean;
}

export type ResourceFetcher<T, S = unknown> = (
  source: S,
  info: ResourceFetcherInfo<T>
) => T | Promise<T>;

export interface ResourceState<T> {
  /** Reactive getter returning the current data or undefined. */
  (): T | undefined;
  /** Reactive boolean getter indicating if a fetch is currently in flight. */
  readonly loading: () => boolean;
  /** Reactive getter returning any error thrown by the fetcher. */
  readonly error: () => unknown;
  /** Reactive getter returning the last successfully resolved data (persists during subsequent loads). */
  readonly latest: () => T | undefined;
  /** Triggers a manual refetch using the current source value. */
  refetch(): Promise<T | undefined>;
  /** Optimistically mutates the resource data. */
  mutate(value: T | undefined | ((prev: T | undefined) => T | undefined)): T | undefined;
}

export function createResource<T>(
  fetcher: ResourceFetcher<T, true>,
  options?: ResourceOptions<T>
): ResourceState<T>;

export function createResource<T, S>(
  source: () => S,
  fetcher: ResourceFetcher<T, S>,
  options?: ResourceOptions<T>
): ResourceState<T>;

export function createResource<T, S = unknown>(
  arg1: (() => S) | ResourceFetcher<T, true>,
  arg2?: ResourceFetcher<T, S> | ResourceOptions<T>,
  arg3?: ResourceOptions<T>
): ResourceState<T> {
  let source: (() => S) | undefined;
  let fetcher: ResourceFetcher<T, S>;
  let options: ResourceOptions<T> | undefined;

  if (typeof arg2 === 'function') {
    source = arg1 as () => S;
    fetcher = arg2 as ResourceFetcher<T, S>;
    options = arg3;
  } else {
    source = undefined;
    fetcher = arg1 as ResourceFetcher<T, S>;
    options = arg2 as ResourceOptions<T> | undefined;
  }

  const resName = options?.name ?? 'resource';
  const data = signal<T | undefined>(options?.initialValue, Object.is, `${resName}:data`);
  const latest = signal<T | undefined>(options?.initialValue, Object.is, `${resName}:latest`);
  const loading = signal<boolean>(
    !options?.defer && options?.initialValue === undefined,
    Object.is,
    `${resName}:loading`
  );
  const error = signal<unknown>(null, Object.is, `${resName}:error`);

  let currentController: AbortController | null = null;
  let fetchId = 0;

  if (getOwner()) {
    onCleanup(() => {
      if (currentController) {
        currentController.abort();
        currentController = null;
      }
    });
  }

  const executeFetch = async (sourceVal: S, isRefetch = false): Promise<T | undefined> => {
    if (currentController) {
      currentController.abort();
    }
    const controller = new AbortController();
    currentController = controller;
    const thisId = ++fetchId;

    loading.set(true);
    error.set(null);

    try {
      const prevVal = data.peek();
      const res = await fetcher(sourceVal, {
        signal: controller.signal,
        prev: prevVal,
        refetching: isRefetch,
      });

      if (thisId === fetchId && !controller.signal.aborted) {
        batch(() => {
          data.set(res);
          latest.set(res);
          loading.set(false);
          error.set(null);
        });
        return res;
      }
      return undefined;
    } catch (err) {
      if (thisId === fetchId && !controller.signal.aborted) {
        if (
          typeof err === 'object' &&
          err !== null &&
          (err as { name?: unknown }).name === 'AbortError'
        ) {
          return undefined;
        }
        batch(() => {
          error.set(err);
          loading.set(false);
        });
      }
      return undefined;
    } finally {
      if (currentController === controller) {
        currentController = null;
      }
    }
  };

  if (source) {
    let isFirst = true;
    effect(() => {
      const s = source!();
      if (isFirst) {
        isFirst = false;
        if (options?.defer) return;
      }
      if (s === false || s === null || s === undefined) {
        if (currentController) {
          currentController.abort();
          currentController = null;
        }
        loading.set(false);
        return;
      }
      untrack(() => {
        void executeFetch(s, false);
      });
    });
  } else if (!options?.defer) {
    void executeFetch(true as unknown as S, false);
  }

  const refetch = async (): Promise<T | undefined> => {
    const s = typeof source === 'function' ? untrack(source) : (true as unknown as S);
    if (s === false || s === null || s === undefined) {
      return undefined;
    }
    return executeFetch(s, true);
  };

  const mutate = (
    value: T | undefined | ((prev: T | undefined) => T | undefined)
  ): T | undefined => {
    const prev = data.peek();
    const next =
      typeof value === 'function'
        ? (value as (prev: T | undefined) => T | undefined)(prev)
        : value;
    batch(() => {
      data.set(next);
      latest.set(next);
      error.set(null);
    });
    return next;
  };

  const resource = Object.assign(
    () => data.get(),
    {
      loading: () => loading.get(),
      error: () => error.get(),
      latest: () => latest.get(),
      refetch,
      mutate,
    }
  );

  return resource as ResourceState<T>;
}
