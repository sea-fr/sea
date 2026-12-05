import { getSsrContextValue, setSsrContextValue } from './context';

export interface SsrSignal<T> {
  get(): T;
  peek(): T;
  set(value: T): void;
  update(fn: (prev: T) => T): void;
}

export interface SsrComputed<T> {
  get(): T;
  peek(): T;
}

export interface SsrContextHandle<T> {
  provide(value: T): void;
  inject(): T;
}

export function signal<T>(initialValue: T): SsrSignal<T> {
  let value = initialValue;
  return {
    get(): T {
      return value;
    },
    peek(): T {
      return value;
    },
    set(next: T): void {
      value = next;
    },
    update(fn: (prev: T) => T): void {
      value = fn(value);
    },
  };
}

export function computed<T>(fn: () => T): SsrComputed<T> {
  return {
    get(): T {
      return fn();
    },
    peek(): T {
      return fn();
    },
  };
}

export function reactive<T>(value: T): T {
  return value;
}

export function effect(_fn: () => unknown): () => void {
  return () => {};
}

export function context<T>(key: symbol | string, defaultValue?: T): SsrContextHandle<T> {
  return {
    provide(value: T): void {
      setSsrContextValue(key, value);
    },
    inject(): T {
      const hit = getSsrContextValue<T>(key);
      if (hit.found) {
        return hit.value as T;
      }
      if (defaultValue !== undefined) {
        return defaultValue;
      }
      throw new Error(`[Sea:SSR_CONTEXT] Missing context value for key "${String(key)}".`);
    },
  };
}

export function restProps(
  props: Record<string, unknown>,
  excluded: string[]
): Record<string, unknown> {
  const skip = new Set(excluded);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (skip.has(key)) continue;
    const desc = Object.getOwnPropertyDescriptor(props, key);
    if (desc) {
      Object.defineProperty(out, key, desc);
    }
  }
  return out;
}

export function bindableProp<T>(
  props: Record<string, unknown>,
  key: string,
  getDefault?: () => T
): SsrSignal<T> {
  const read = (): T => {
    const val = props[key] as T | undefined;
    return val !== undefined ? val : getDefault ? getDefault() : (undefined as T);
  };
  return {
    get: read,
    peek: read,
    set(value: T): void {
      const desc = Object.getOwnPropertyDescriptor(props, key);
      desc?.set?.call(props, value);
    },
    update(fn: (prev: T) => T): void {
      this.set(fn(read()));
    },
  };
}

export function mergeProps(
  ...sources: Array<Record<string, unknown> | (() => Record<string, unknown> | null | undefined)>
): Record<string, unknown> {
  const resolve = (
    src: Record<string, unknown> | (() => Record<string, unknown> | null | undefined)
  ): Record<string, unknown> | null | undefined => (typeof src === 'function' ? src() : src);

  const findLatest = (
    key: string | symbol
  ): { obj: Record<string, unknown>; desc: PropertyDescriptor } | null => {
    for (let i = sources.length - 1; i >= 0; i--) {
      const obj = resolve(sources[i]!);
      if (obj && key in obj) {
        const desc = Object.getOwnPropertyDescriptor(obj, key);
        if (desc) return { obj, desc };
      }
    }
    return null;
  };

  return new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      const hit = findLatest(key);
      return hit ? Reflect.get(hit.obj, key) : undefined;
    },
    set(_target, key, value) {
      const hit = findLatest(key);
      if (hit) {
        return Reflect.set(hit.obj, key, value);
      }
      return false;
    },
    has(_target, key) {
      return findLatest(key) !== null;
    },
    ownKeys() {
      const keys = new Set<string | symbol>();
      for (const src of sources) {
        const obj = resolve(src);
        if (!obj) continue;
        for (const k of Reflect.ownKeys(obj)) {
          keys.add(k);
        }
      }
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(_target, key) {
      const hit = findLatest(key);
      if (!hit) return undefined;
      return {
        enumerable: hit.desc.enumerable ?? true,
        configurable: true,
        get: () => Reflect.get(hit.obj, key),
        ...(hit.desc.set
          ? { set: (val: unknown) => Reflect.set(hit.obj, key, val) }
          : {}),
      };
    },
  });
}
