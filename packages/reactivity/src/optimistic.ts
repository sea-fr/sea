import { batch, signal, untrack } from './graph';

export interface OptimisticEntry<A> {
  readonly id: number;
  readonly action: A;
}

export interface OptimisticHandle<T, A = unknown> {
  /** Reactive getter returning the current folded optimistic value. */
  (): T;
  /** Applies an optimistic update and returns a rollback function. */
  update(action: A): () => void;
  /** Clears all pending optimistic updates. */
  clear(): void;
  /** Reactive getter returning the number of active optimistic updates in flight. */
  readonly pendingCount: () => number;
}

let optimisticCounter = 0;

/**
 * Creates an optimistic state primitive that layers transient optimistic mutations
 * on top of a base reactive source signal or getter.
 *
 * When the base source updates (e.g., from server revalidation or action result),
 * the optimistic state automatically re-evaluates by folding all remaining active
 * optimistic actions on top of the new base value.
 *
 * @param source Base value getter or signal to layer optimistic updates over.
 * @param updateFn Pure reducer folding the current state and optimistic action.
 */
export function createOptimistic<T, A = unknown>(
  source: () => T,
  updateFn: (current: T, action: A) => T,
  name?: string
): [getter: () => T, update: (action: A) => () => void, pendingCount: () => number] {
  const optName = name ?? 'optimistic';
  const entriesSignal = signal<Array<OptimisticEntry<A>>>([], Object.is, `${optName}:entries`);

  const getter = (): T => {
    const base = source();
    const activeEntries = entriesSignal.get();
    if (activeEntries.length === 0) {
      return base;
    }
    let folded = base;
    for (let i = 0; i < activeEntries.length; i++) {
      folded = updateFn(folded, activeEntries[i]!.action);
    }
    return folded;
  };

  const update = (action: A): (() => void) => {
    const entryId = ++optimisticCounter;
    batch(() => {
      entriesSignal.update((prev) => [...prev, { id: entryId, action }]);
    });

    let rolledBack = false;
    return () => {
      if (rolledBack) return;
      rolledBack = true;
      batch(() => {
        entriesSignal.update((prev) => prev.filter((e) => e.id !== entryId));
      });
    };
  };

  const pendingCount = (): number => entriesSignal.get().length;

  return [getter, update, pendingCount];
}

/**
 * Ergonomic shorthand creating an optimistic signal tuple [getter, update].
 */
export function optimistic<T, A = unknown>(
  source: () => T,
  updateFn: (current: T, action: A) => T
): [getter: () => T, update: (action: A) => () => void] {
  const [getter, update] = createOptimistic(source, updateFn);
  return [getter, update];
}
