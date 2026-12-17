import { flushSync, signal } from '@sea/reactivity';

export type EasingFn = (t: number) => number;

export interface TweenOptions {
  readonly duration?: number;
  readonly easing?: EasingFn;
}

export interface TweenStore {
  readonly get: () => number;
  readonly set: (newValue: number, opts?: TweenOptions) => Promise<void>;
  readonly update: (fn: (current: number) => number, opts?: TweenOptions) => Promise<void>;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function tweened(initialValue = 0, options: TweenOptions = {}): TweenStore {
  const defaultDuration = options.duration ?? 250;
  const defaultEasing = options.easing ?? ((t: number) => t);

  const sig = signal(initialValue);
  let current = initialValue;
  let rafId: number | null = null;
  let promise: Promise<void> | null = null;
  let resolvePromise: (() => void) | null = null;

  const startTween = (target: number, duration: number, easing: EasingFn): Promise<void> => {
    if (promise) {
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      rafId = null;
      if (resolvePromise) resolvePromise();
      promise = null;
    }

    if (prefersReducedMotion()) {
      current = target;
      sig.set(current);
      flushSync();
      return Promise.resolve();
    }

    const startVal = current;
    const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    promise = new Promise<void>((r) => {
      resolvePromise = r;
    });

    const step = (): void => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = now - startTime;
      const progress = Math.min(1, duration === 0 ? 1 : elapsed / duration);
      const eased = easing(progress);

      current = startVal + (target - startVal) * eased;
      sig.set(current);
      flushSync();

      if (progress < 1) {
        if (typeof requestAnimationFrame !== 'undefined') {
          rafId = requestAnimationFrame(step);
        } else {
          setTimeout(step, 16);
        }
      } else {
        current = target;
        sig.set(current);
        flushSync();
        rafId = null;
        if (resolvePromise) {
          resolvePromise();
          resolvePromise = null;
        }
        promise = null;
      }
    };

    if (typeof requestAnimationFrame !== 'undefined') {
      rafId = requestAnimationFrame(step);
    } else {
      setTimeout(step, 16);
    }

    return promise;
  };

  return {
    get: () => sig.get(),
    async set(newValue: number, opts?: TweenOptions): Promise<void> {
      return startTween(newValue, opts?.duration ?? defaultDuration, opts?.easing ?? defaultEasing);
    },
    async update(fn: (current: number) => number, opts?: TweenOptions): Promise<void> {
      const target = fn(current);
      return startTween(target, opts?.duration ?? defaultDuration, opts?.easing ?? defaultEasing);
    },
  };
}
