import { describe, expect, it } from 'vitest';
import { createOptimistic, optimistic, signal } from '../src';

describe('Optimistic UI Primitives', () => {
  it('applies and reads optimistic updates over a base signal', () => {
    const todos = signal<string[]>(['Buy milk']);
    const [getOptimisticTodos, addOptimisticTodo, getPendingCount] = createOptimistic<string[], string>(
      () => todos.get(),
      (current, action) => [...current, action]
    );

    expect(getOptimisticTodos()).toEqual(['Buy milk']);
    expect(getPendingCount()).toBe(0);

    const rollback = addOptimisticTodo('Walk dog');
    expect(getOptimisticTodos()).toEqual(['Buy milk', 'Walk dog']);
    expect(getPendingCount()).toBe(1);

    rollback();
    expect(getOptimisticTodos()).toEqual(['Buy milk']);
    expect(getPendingCount()).toBe(0);
  });

  it('reconciles when base signal updates while optimistic actions are pending', () => {
    const count = signal<number>(10);
    const [getCount, addDelta] = createOptimistic<number, number>(
      () => count.get(),
      (current, delta) => current + delta
    );

    const rollback1 = addDelta(5); // optimistic 15
    expect(getCount()).toBe(15);

    // Server revalidation resolves new base count (e.g., 20)
    count.set(20);
    // Optimistic delta (+5) automatically reapplies on new base value -> 25
    expect(getCount()).toBe(25);

    rollback1();
    expect(getCount()).toBe(20);
  });

  it('folds multiple pending optimistic actions in chronological order', () => {
    const list = signal<number[]>([1]);
    const [getList, appendItem, getPending] = createOptimistic<number[], number>(
      () => list.get(),
      (curr, item) => [...curr, item]
    );

    const rb1 = appendItem(2);
    const rb2 = appendItem(3);
    const rb3 = appendItem(4);

    expect(getPending()).toBe(3);
    expect(getList()).toEqual([1, 2, 3, 4]);

    // Rollback middle item (3)
    rb2();
    expect(getPending()).toBe(2);
    expect(getList()).toEqual([1, 2, 4]);

    // Base updates
    list.set([1, 10]);
    expect(getList()).toEqual([1, 10, 2, 4]);

    rb1();
    rb3();
    expect(getPending()).toBe(0);
    expect(getList()).toEqual([1, 10]);
  });

  it('optimistic shorthand returns [getter, update] tuple', () => {
    const text = signal('hello');
    const [getText, setOptimistic] = optimistic<string, string>(
      () => text.get(),
      (_, next) => next
    );

    expect(getText()).toBe('hello');
    const revert = setOptimistic('world');
    expect(getText()).toBe('world');
    revert();
    expect(getText()).toBe('hello');
  });
});
