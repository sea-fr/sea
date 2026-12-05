import { SeaError } from '@sea/shared';

export interface RefObject<T> {
  current: T | null;
}

export function ref<T = Element>(initial: T | null = null): RefObject<T> {
  return { current: initial };
}

export function state<T>(_initialValue: T): T {
  throw new SeaError(
    'COMPILER_REQUIRED',
    'state() is a compile-time reactive primitive and must be used inside a compiled .sea component.'
  );
}

export function derive<T>(_computation: () => T): T {
  throw new SeaError(
    'COMPILER_REQUIRED',
    'derive() is a compile-time reactive primitive and must be used inside a compiled .sea component.'
  );
}

export function props<T extends object = Record<string, unknown>>(): T {
  throw new SeaError(
    'COMPILER_REQUIRED',
    'props() is a compile-time reactive primitive and must be used inside a compiled .sea component.'
  );
}

export function bindable<T = undefined>(_defaultValue?: T): T {
  throw new SeaError(
    'COMPILER_REQUIRED',
    'bindable() is a compile-time reactive primitive and must be used inside props() of a compiled .sea component.'
  );
}
