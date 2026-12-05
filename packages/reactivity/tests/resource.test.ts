import { describe, expect, it } from 'vitest';
import {
  createResource,
  createRoot,
  flushSync,
  signal,
} from '../src/index';

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe('createResource() reactive data primitive', () => {
  it('handles static fetcher with loading, data, and latest state', async () => {
    let callCount = 0;
    const user = createResource(async () => {
      callCount++;
      await delay(20);
      return { id: 1, name: 'Ada Lovelace' };
    });

    expect(user.loading()).toBe(true);
    expect(user()).toBeUndefined();
    expect(user.latest()).toBeUndefined();
    expect(user.error()).toBeNull();

    await delay(35);

    expect(user.loading()).toBe(false);
    expect(user()).toEqual({ id: 1, name: 'Ada Lovelace' });
    expect(user.latest()).toEqual({ id: 1, name: 'Ada Lovelace' });
    expect(callCount).toBe(1);
  });

  it('tracks dynamic source reactively and aborts stale in-flight requests', async () => {
    const userId = signal(1);
    const abortedIds: number[] = [];
    const resolvedIds: number[] = [];

    const user = createResource(
      () => userId.get(),
      async (id, { signal }) => {
        signal.addEventListener('abort', () => {
          abortedIds.push(id);
        });
        await delay(30);
        if (signal.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        resolvedIds.push(id);
        return { id, name: `User ${id}` };
      }
    );

    expect(user.loading()).toBe(true);

    // Rapidly switch userId before user 1 resolves
    await delay(10);
    userId.set(2);
    flushSync();

    expect(user.loading()).toBe(true);

    await delay(45);

    expect(abortedIds).toContain(1);
    expect(resolvedIds).toEqual([2]);
    expect(user.loading()).toBe(false);
    expect(user()).toEqual({ id: 2, name: 'User 2' });
    expect(user.latest()).toEqual({ id: 2, name: 'User 2' });
  });

  it('aborts active fetch when owner scope is disposed', async () => {
    let wasAborted = false;
    let disposeRoot = () => {};

    createRoot((dispose) => {
      disposeRoot = dispose;
      createResource(async (_, { signal }) => {
        signal.addEventListener('abort', () => {
          wasAborted = true;
        });
        await delay(50);
        return 'done';
      });
    });

    await delay(10);
    expect(wasAborted).toBe(false);

    disposeRoot();
    expect(wasAborted).toBe(true);
  });

  it('handles fetcher errors and clears loading state', async () => {
    const res = createResource(async () => {
      await delay(10);
      throw new Error('Network failed');
    });

    expect(res.loading()).toBe(true);
    await delay(25);

    expect(res.loading()).toBe(false);
    expect(res.error()).toBeInstanceOf(Error);
    expect((res.error() as Error).message).toBe('Network failed');
    expect(res()).toBeUndefined();
  });

  it('supports optimistic mutate() and manual refetch()', async () => {
    let counter = 10;
    const count = createResource(async () => {
      return ++counter;
    });

    await delay(10);
    expect(count()).toBe(11);

    // Optimistic mutation
    count.mutate(99);
    expect(count()).toBe(99);
    expect(count.latest()).toBe(99);

    // Functional mutate
    count.mutate((prev) => (prev ?? 0) + 1);
    expect(count()).toBe(100);

    // Refetch
    await count.refetch();
    expect(count()).toBe(12);
  });

  it('supports defer option and initialValue', async () => {
    let executed = false;
    const deferred = createResource(
      async () => {
        executed = true;
        return 'from-server';
      },
      { defer: true, initialValue: 'initial' }
    );

    expect(deferred()).toBe('initial');
    expect(deferred.latest()).toBe('initial');
    expect(deferred.loading()).toBe(false);
    expect(executed).toBe(false);

    await deferred.refetch();
    expect(executed).toBe(true);
    expect(deferred()).toBe('from-server');
  });
});
