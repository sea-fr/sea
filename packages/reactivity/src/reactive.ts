import { isPlainObject } from '@sea/shared';
import { batch, signal, type Signal } from './graph';

const RAW_TARGET = Symbol('sea.raw');
const ITERATE_KEY = Symbol('sea.iterate');

const proxyCache = new WeakMap<object, object>();
const propSignals = new WeakMap<object, Map<PropertyKey, Signal<unknown>>>();
const proxySet = new WeakSet<object>();

const ARRAY_MUTATORS = new Set<PropertyKey>([
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
]);

function getTargetSignals(target: object): Map<PropertyKey, Signal<unknown>> {
  let map = propSignals.get(target);
  if (!map) {
    map = new Map();
    propSignals.set(target, map);
  }
  return map;
}

function getOrCreateSignal(
  target: object,
  key: PropertyKey,
  initialValue: unknown
): Signal<unknown> {
  const map = getTargetSignals(target);
  let sig = map.get(key);
  if (!sig) {
    sig = signal(initialValue);
    map.set(key, sig);
  }
  return sig;
}

function bumpIterate(target: object): void {
  const map = propSignals.get(target);
  const iterSig = map?.get(ITERATE_KEY);
  if (iterSig) {
    iterSig.update((v) => ((v as number) + 1));
  }
}

function syncArraySignals(arr: unknown[]): void {
  const map = propSignals.get(arr);
  if (!map) return;

  const lengthSig = map.get('length');
  if (lengthSig) {
    lengthSig.set(arr.length);
  }

  for (const [key, sig] of map) {
    if (key === 'length' || key === ITERATE_KEY) continue;
    if (typeof key === 'string') {
      const idx = Number(key);
      if (Number.isInteger(idx) && idx >= 0) {
        sig.set(arr[idx]);
      }
    }
  }

  const iterSig = map.get(ITERATE_KEY);
  if (iterSig) {
    iterSig.update((v) => ((v as number) + 1));
  }
}

function shouldProxy(value: unknown): value is object {
  return Array.isArray(value) || isPlainObject(value);
}

export function reactive<T>(value: T): T {
  if (!shouldProxy(value)) {
    return value;
  }
  if (proxySet.has(value)) {
    return value;
  }
  const existing = proxyCache.get(value);
  if (existing) {
    return existing as T;
  }

  const proxy = new Proxy(value as Record<PropertyKey, unknown>, {
    get(target, key, receiver) {
      if (key === RAW_TARGET) {
        return target;
      }

      if (Array.isArray(target) && ARRAY_MUTATORS.has(key)) {
        const method = Array.prototype[key as keyof unknown[]] as (...args: unknown[]) => unknown;
        return function (this: unknown, ...args: unknown[]): unknown {
          return batch(() => {
            const rawArgs = args.map((arg) => raw(arg));
            const result = method.apply(target, rawArgs);
            syncArraySignals(target);
            return result;
          });
        };
      }

      const hasOwn = Object.prototype.hasOwnProperty.call(target, key);
      const rawVal = Reflect.get(target, key, target);

      if (!hasOwn && typeof rawVal === 'function') {
        return Reflect.get(target, key, receiver);
      }

      const sig = getOrCreateSignal(target, key, rawVal);
      const current = sig.get();
      return shouldProxy(current) ? reactive(current) : current;
    },

    set(target, key, value) {
      const nextRaw = raw(value);
      const hadKey = Object.prototype.hasOwnProperty.call(target, key);
      const oldRaw = Reflect.get(target, key, target);
      const ok = Reflect.set(target, key, nextRaw, target);
      if (!ok) return false;

      if (!hadKey || !Object.is(oldRaw, nextRaw)) {
        batch(() => {
          const map = propSignals.get(target);
          const sig = map?.get(key);
          if (sig) {
            sig.set(nextRaw);
          }

          if (Array.isArray(target)) {
            if (key === 'length') {
              syncArraySignals(target);
            } else {
              const lenSig = map?.get('length');
              if (lenSig) {
                lenSig.set(target.length);
              }
              if (!hadKey) {
                bumpIterate(target);
              }
            }
          } else if (!hadKey) {
            bumpIterate(target);
          }
        });
      }

      return true;
    },

    deleteProperty(target, key) {
      const hadKey = Object.prototype.hasOwnProperty.call(target, key);
      const ok = Reflect.deleteProperty(target, key);
      if (hadKey && ok) {
        batch(() => {
          const map = propSignals.get(target);
          map?.get(key)?.set(undefined);
          bumpIterate(target);
        });
      }
      return ok;
    },

    has(target, key) {
      const exists = Reflect.has(target, key);
      const sig = getOrCreateSignal(target, key, Reflect.get(target, key, target));
      sig.get();
      return exists;
    },

    ownKeys(target) {
      const iterSig = getOrCreateSignal(target, ITERATE_KEY, 0);
      iterSig.get();
      return Reflect.ownKeys(target);
    },
  });

  proxyCache.set(value, proxy);
  proxySet.add(proxy);
  return proxy as T;
}

export function raw<T>(value: T): T {
  if (isReactive(value)) {
    return (value as Record<typeof RAW_TARGET, T>)[RAW_TARGET];
  }
  return value;
}

export function isReactive(value: unknown): boolean {
  return typeof value === 'object' && value !== null && proxySet.has(value);
}
