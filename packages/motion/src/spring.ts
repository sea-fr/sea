import { flushSync, signal } from '@sea/reactivity';

export interface SpringOptions {
  readonly stiffness?: number;
  readonly damping?: number;
  readonly precision?: number;
}

export interface SpringStore {
  readonly get: () => number;
  readonly set: (newValue: number) => Promise<void>;
  readonly update: (fn: (current: number) => number) => Promise<void>;
  readonly subscribe: (run: (value: number) => void) => () => void;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function spring(initialValue = 0, options: SpringOptions = {}): SpringStore {
  const stiffness = options.stiffness ?? 0.15;
  const damping = options.damping ?? 0.8;
  const precision = options.precision ?? 0.01;

  const sig = signal(initialValue);
  let current = initialValue;
  let target = initialValue;
  let velocity = 0;
  let rafId: number | null = null;
  let promise: Promise<void> | null = null;
  let resolvePromise: (() => void) | null = null;

  const tick = (): void => {
    const force = -stiffness * (current - target);
    const accel = force - damping * velocity;
    velocity += accel;
    current += velocity;

    if (Math.abs(target - current) < precision && Math.abs(velocity) < precision) {
      current = target;
      velocity = 0;
      sig.set(current);
      flushSync();
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      rafId = null;
      if (resolvePromise) {
        resolvePromise();
        resolvePromise = null;
      }
      promise = null;
      return;
    }

    sig.set(current);
    flushSync();
    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(tick);
    } else {
      setTimeout(tick, 16);
    }
  };

  const start = (): Promise<void> => {
    if (prefersReducedMotion()) {
      current = target;
      velocity = 0;
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      rafId = null;
      sig.set(current);
      flushSync();
      if (resolvePromise) {
        resolvePromise();
        resolvePromise = null;
      }
      promise = null;
      return Promise.resolve();
    }
    if (!promise) {
      promise = new Promise<void>((r) => {
        resolvePromise = r;
      });
      if (rafId === null) {
        if (typeof requestAnimationFrame !== 'undefined') {
          rafId = requestAnimationFrame(tick);
        } else {
          setTimeout(tick, 16);
        }
      }
    }
    return promise;
  };

  return {
    get: () => sig.get(),
    async set(newValue: number): Promise<void> {
      target = newValue;
      return start();
    },
    async update(fn: (current: number) => number): Promise<void> {
      target = fn(target);
      return start();
    },
    subscribe(run: (value: number) => void): () => void {
      run(sig.get());
      return () => {};
    },
  };
}
