import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from '../src';

describe('Router Fine-Grained Cache Invalidation & Optimistic Mutations', () => {
  it('tracks dependencies via depends() and revalidates selectively via invalidate(tag)', async () => {
    let loaderCallCount = 0;
    let serverData = { items: ['item1', 'item2'] };

    const router = createRouter({
      history: createMemoryHistory('/items'),
      routes: [
        {
          path: '/items',
          loader: ({ depends }) => {
            loaderCallCount++;
            depends?.('items:all');
            return { ...serverData };
          },
          component: () => document.createElement('div'),
        },
        {
          path: '/other',
          loader: () => {
            return { other: true };
          },
          component: () => document.createElement('div'),
        },
      ],
    });

    await router.isReady();
    expect(loaderCallCount).toBe(1);
    expect(router.currentRoute().data).toEqual({ items: ['item1', 'item2'] });

    // Invalidating an unrelated tag does NOT trigger revalidation of /items
    const revalidatedUnrelated = await router.invalidate('users:profile');
    expect(revalidatedUnrelated).toBe(false);
    expect(loaderCallCount).toBe(1);

    // Invalidating 'items:all' triggers revalidation of /items
    serverData = { items: ['item1', 'item2', 'item3'] };
    const revalidatedItems = await router.invalidate('items:all');
    expect(revalidatedItems).toBe(true);
    expect(loaderCallCount).toBe(2);
    expect(router.currentRoute().data).toEqual({ items: ['item1', 'item2', 'item3'] });
  });

  it('supports RegExp and predicate filters in invalidate()', async () => {
    let loaderRuns = 0;
    const router = createRouter({
      history: createMemoryHistory('/posts/42'),
      routes: [
        {
          path: '/posts/:id',
          loader: ({ params, depends }) => {
            loaderRuns++;
            depends?.(`post:${params.id}`);
            return { postId: params.id };
          },
          component: () => document.createElement('div'),
        },
      ],
    });

    await router.isReady();
    expect(loaderRuns).toBe(1);

    // Filter by RegExp
    const revalidatedRegex = await router.invalidate(/^post:\d+$/);
    expect(revalidatedRegex).toBe(true);
    expect(loaderRuns).toBe(2);

    // Filter by predicate
    const revalidatedPred = await router.invalidate((tag) => tag.startsWith('post:'));
    expect(revalidatedPred).toBe(true);
    expect(loaderRuns).toBe(3);
  });

  it('tracks isRevalidating state during revalidation', async () => {
    let resolveLoader: (() => void) | null = null;
    let loaderStarted = false;

    const router = createRouter({
      history: createMemoryHistory('/dashboard'),
      routes: [
        {
          path: '/dashboard',
          loader: async () => {
            loaderStarted = true;
            await new Promise<void>((resolve) => {
              resolveLoader = resolve;
            });
            return { status: 'ok' };
          },
          component: () => document.createElement('div'),
        },
      ],
    });

    // Initial load
    const readyP = router.isReady();
    expect(router.isRevalidating()).toBe(false);
    expect(loaderStarted).toBe(true);
    resolveLoader!();
    await readyP;
    expect(router.isRevalidating()).toBe(false);

    // Revalidate
    const revalP = router.revalidate();
    expect(router.isRevalidating()).toBe(true);
    resolveLoader!();
    await revalP;
    expect(router.isRevalidating()).toBe(false);
  });

  it('performs optimistic state update on submit() and rolls back on failure', async () => {
    const router = createRouter({
      history: createMemoryHistory('/todos'),
      routes: [
        {
          path: '/todos',
          loader: () => ({ todos: ['Learn Sea'] }),
          component: () => document.createElement('div'),
        },
      ],
    });

    await router.isReady();
    expect(router.currentRoute().data).toEqual({ todos: ['Learn Sea'] });

    const form = new FormData();
    form.append('todo', 'Build App');

    // 1. Failing mutation -> triggers rollback
    let didReject = false;
    try {
      await router.submit(form, {
        optimistic: (current: any, fd) => ({
          todos: [...current.todos, fd.get('todo')],
        }),
        onAction: async () => {
          // Verify optimistic data is already visible during submission
          expect(router.currentRoute().data).toEqual({
            todos: ['Learn Sea', 'Build App'],
          });
          throw new Error('Network timeout');
        },
      });
    } catch {
      didReject = true;
    }

    expect(didReject).toBe(true);
    // Rolled back to previous base state
    expect(router.currentRoute().data).toEqual({ todos: ['Learn Sea'] });
  });

  it('performs optimistic state update on submit() and preserves resolved server data on success', async () => {
    let currentTodos = ['Learn Sea'];

    const router = createRouter({
      history: createMemoryHistory('/todos'),
      routes: [
        {
          path: '/todos',
          loader: () => ({ todos: [...currentTodos] }),
          component: () => document.createElement('div'),
        },
      ],
    });

    await router.isReady();
    const form = new FormData();
    form.append('todo', 'Ship Sea v1');

    await router.submit(form, {
      optimistic: (current: any, fd) => ({
        todos: [...current.todos, fd.get('todo')],
      }),
      onAction: async () => {
        // Optimistic state active during execution
        expect(router.currentRoute().data).toEqual({
          todos: ['Learn Sea', 'Ship Sea v1'],
        });
        currentTodos.push('Ship Sea v1');
        return { success: true };
      },
    });

    // After successful mutation and revalidation, server data matches
    expect(router.currentRoute().data).toEqual({
      todos: ['Learn Sea', 'Ship Sea v1'],
    });
  });
});
