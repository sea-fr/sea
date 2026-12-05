import { describe, expect, it, vi } from 'vitest';
import {
  batch,
  computed,
  createRoot,
  effect,
  flushSync,
  getContextValue,
  getOwner,
  isReactive,
  isSignal,
  onCleanup,
  onError,
  raw,
  reactive,
  runWithOwner,
  setContextValue,
  signal,
  untrack,
} from '@sea/reactivity';
import { SeaOwnerError, SeaReactiveCycleError } from '@sea/shared';

describe('@sea/reactivity', () => {
  it('tracks signal reads and updates effects via microtask and flushSync', async () => {
    const count = signal(0);
    expect(isSignal(count)).toBe(true);
    expect(count.get()).toBe(0);

    const seen: number[] = [];
    const dispose = effect(() => {
      seen.push(count.get());
    });

    expect(seen).toEqual([0]);

    count.set(1);
    count.set(2);
    // Not flushed synchronously yet (microtask batched)
    expect(seen).toEqual([0]);

    await Promise.resolve();
    expect(seen).toEqual([0, 2]);

    flushSync(() => {
      count.update((n) => n + 3);
    });
    expect(seen).toEqual([0, 2, 5]);

    dispose();
    flushSync(() => count.set(99));
    expect(seen).toEqual([0, 2, 5]);
  });

  it('prevents diamond glitches and skips redundant computed evaluations', () => {
    const base = signal(1);
    let aRuns = 0;
    let bRuns = 0;
    let cRuns = 0;

    const a = computed(() => {
      aRuns++;
      return base.get() * 2;
    });
    const b = computed(() => {
      bRuns++;
      return base.get() * 3;
    });
    const sum = computed(() => {
      cRuns++;
      return a.get() + b.get();
    });

    const observed: number[] = [];
    const dispose = effect(() => {
      observed.push(sum.get());
    });

    expect(observed).toEqual([5]);
    expect([aRuns, bRuns, cRuns]).toEqual([1, 1, 1]);

    flushSync(() => {
      base.set(2);
    });

    expect(observed).toEqual([5, 10]);
    expect([aRuns, bRuns, cRuns]).toEqual([2, 2, 2]);

    // No-op write should not recompute anything
    flushSync(() => {
      base.set(2);
    });
    expect([aRuns, bRuns, cRuns]).toEqual([2, 2, 2]);

    dispose();
  });

  it('avoids downstream recomputation when intermediate computed value stays equal', () => {
    const count = signal(1);
    const isPositive = computed(() => count.get() > 0);
    let downstreamRuns = 0;
    const label = computed(() => {
      downstreamRuns++;
      return isPositive.get() ? 'positive' : 'non-positive';
    });

    const out: string[] = [];
    const dispose = effect(() => {
      out.push(label.get());
    });

    expect(out).toEqual(['positive']);
    expect(downstreamRuns).toBe(1);

    flushSync(() => count.set(5));
    expect(out).toEqual(['positive']);
    expect(downstreamRuns).toBe(1);

    flushSync(() => count.set(-1));
    expect(out).toEqual(['positive', 'non-positive']);
    expect(downstreamRuns).toBe(2);

    dispose();
  });

  it('unlinks stale dependencies across conditional branches', () => {
    const cond = signal(true);
    const left = signal('L1');
    const right = signal('R1');
    let runs = 0;

    const dispose = effect(() => {
      runs++;
      if (cond.get()) {
        left.get();
      } else {
        right.get();
      }
    });

    expect(runs).toBe(1);
    flushSync(() => right.set('R2'));
    expect(runs).toBe(1);

    flushSync(() => cond.set(false));
    expect(runs).toBe(2);

    // left is no longer tracked
    flushSync(() => left.set('L2'));
    expect(runs).toBe(2);

    // right is now tracked
    flushSync(() => right.set('R3'));
    expect(runs).toBe(3);

    dispose();
  });

  it('supports batching and untrack', () => {
    const a = signal(1);
    const b = signal(2);
    const c = signal(10);
    const snapshots: number[] = [];

    const dispose = effect(() => {
      snapshots.push(a.get() + b.get() + untrack(() => c.get()));
    });

    expect(snapshots).toEqual([13]);

    batch(() => {
      a.set(10);
      b.set(20);
      c.set(100);
    });

    flushSync();
    expect(snapshots).toEqual([13, 130]);

    // Changing untracked c alone does not re-run effect
    flushSync(() => c.set(200));
    expect(snapshots).toEqual([13, 130]);

    dispose();
  });

  it('runs returned cleanup and nested ownership cleanups deterministically', () => {
    const trigger = signal(0);
    const events: string[] = [];
    let disposeRoot!: () => void;

    createRoot((dispose) => {
      disposeRoot = dispose;
      onCleanup(() => events.push('root-cleanup'));

      effect(() => {
        const val = trigger.get();
        events.push(`outer-run:${val}`);
        onCleanup(() => events.push(`outer-onCleanup:${val}`));

        effect(() => {
          events.push(`inner-run:${val}`);
          return () => events.push(`inner-cleanup:${val}`);
        });

        return () => events.push(`outer-return:${val}`);
      });
    });

    expect(events).toEqual(['outer-run:0', 'inner-run:0']);

    flushSync(() => trigger.set(1));
    expect(events).toEqual([
      'outer-run:0',
      'inner-run:0',
      'outer-return:0',
      'inner-cleanup:0',
      'outer-onCleanup:0',
      'outer-run:1',
      'inner-run:1',
    ]);

    disposeRoot();
    expect(events.slice(-4)).toEqual([
      'outer-return:1',
      'inner-cleanup:1',
      'outer-onCleanup:1',
      'root-cleanup',
    ]);
  });

  it('guards against infinite reactive cycles', () => {
    const n = signal(0);
    const dispose = effect(() => {
      const val = n.get();
      n.set(val + 1);
    });

    expect(() => flushSync()).toThrow(SeaReactiveCycleError);
    dispose();
  });

  it('provides hierarchical context through ownership tree', () => {
    const THEME = Symbol('theme');
    let captured: string | undefined;

    createRoot((dispose) => {
      setContextValue(THEME, 'ocean');
      const parentOwner = getOwner();
      expect(getContextValue<string>(THEME)).toEqual({ found: true, value: 'ocean' });

      effect(() => {
        runWithOwner(parentOwner, () => {
          captured = getContextValue<string>(THEME).value;
        });
      });

      dispose();
    });

    expect(captured).toBe('ocean');
    expect(() => setContextValue(THEME, 'fail')).toThrow(SeaOwnerError);
  });

  it('supports lazy WeakMap-cached reactive objects and fine-grained property tracking', () => {
    const date = new Date();
    const stateObj = reactive({
      user: { name: 'Ada', age: 30 },
      meta: date,
      count: 0,
    });

    expect(isReactive(stateObj)).toBe(true);
    expect(isReactive(stateObj.user)).toBe(true);
    expect(stateObj.user).toBe(stateObj.user); // cached proxy identity
    expect(stateObj.meta).toBe(date); // built-ins are not proxied
    expect(isReactive(raw(stateObj))).toBe(false);

    const nameSpy = vi.fn();
    const ageSpy = vi.fn();

    const d1 = effect(() => nameSpy(stateObj.user.name));
    const d2 = effect(() => ageSpy(stateObj.user.age));

    expect(nameSpy).toHaveBeenCalledTimes(1);
    expect(ageSpy).toHaveBeenCalledTimes(1);

    flushSync(() => {
      stateObj.user.name = 'Grace';
    });
    expect(nameSpy).toHaveBeenCalledTimes(2);
    expect(nameSpy).toHaveBeenLastCalledWith('Grace');
    // Unrelated property age should not trigger
    expect(ageSpy).toHaveBeenCalledTimes(1);

    d1();
    d2();
  });

  it('tracks reactive array mutations and ownKeys iteration cleanly', () => {
    const items = reactive([
      { id: 1, title: 'First' },
      { id: 2, title: 'Second' },
    ]);

    const lengths: number[] = [];
    const titles: string[] = [];

    const d1 = effect(() => {
      lengths.push(items.length);
    });
    const d2 = effect(() => {
      titles.push(items.map((x) => x.title).join(','));
    });

    expect(lengths).toEqual([2]);
    expect(titles).toEqual(['First,Second']);

    flushSync(() => {
      items.push({ id: 3, title: 'Third' });
    });
    expect(lengths).toEqual([2, 3]);
    expect(titles).toEqual(['First,Second', 'First,Second,Third']);

    flushSync(() => {
      items[0]!.title = 'Updated';
    });
    expect(lengths).toEqual([2, 3]); // length did not change
    expect(titles).toEqual(['First,Second', 'First,Second,Third', 'Updated,Second,Third']);

    flushSync(() => {
      items.splice(0, 1);
    });
    expect(lengths).toEqual([2, 3, 2]);
    expect(titles).toEqual([
      'First,Second',
      'First,Second,Third',
      'Updated,Second,Third',
      'Second,Third',
    ]);

    d1();
    d2();
  });

  it('tracks Object.keys and deleteProperty on reactive objects', () => {
    const map = reactive<Record<string, number>>({ a: 1 });
    const keysLog: string[][] = [];

    const dispose = effect(() => {
      keysLog.push(Object.keys(map));
    });

    expect(keysLog).toEqual([['a']]);

    flushSync(() => {
      map.b = 2;
    });
    expect(keysLog).toEqual([['a'], ['a', 'b']]);

    flushSync(() => {
      delete map.a;
    });
    expect(keysLog).toEqual([['a'], ['a', 'b'], ['b']]);

    dispose();
  });

  it('propagates effect execution errors to nearest onError owner handler', () => {
    const boom = signal(false);
    const caught: unknown[] = [];

    createRoot((dispose) => {
      onError((err) => {
        caught.push(err);
      });

      effect(() => {
        if (boom.get()) {
          throw new Error('Effect exploded');
        }
      });

      expect(caught).toHaveLength(0);
      flushSync(() => boom.set(true));
      expect(caught).toHaveLength(1);
      expect((caught[0] as Error).message).toBe('Effect exploded');
      dispose();
    });
  });

  it('propagates errors thrown inside computed/derive during reactive flush to onError handler', () => {
    const fail = signal(false);
    const derived = computed(() => {
      if (fail.get()) throw new Error('Derived exploded');
      return 'ok';
    });
    const caught: unknown[] = [];

    createRoot((dispose) => {
      onError((err) => {
        caught.push(err);
      });

      effect(() => {
        derived.get();
      });

      flushSync(() => fail.set(true));
      expect(caught).toHaveLength(1);
      expect((caught[0] as Error).message).toBe('Derived exploded');
      dispose();
    });
  });
});
