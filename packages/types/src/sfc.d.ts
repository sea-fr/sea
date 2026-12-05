export {};

declare global {
  function state<T>(initialValue: T): T;
  function derive<T>(computation: () => T): T;
  function effect(fn: () => void | (() => void)): () => void;
  function props<T extends object = Record<string, unknown>>(): T;
  function ref<T = Element>(initial?: T | null): import('./index').RefObject<T>;
  function context<T>(
    key: symbol | string,
    defaultValue?: T
  ): import('./index').ContextHandle<T>;
}
