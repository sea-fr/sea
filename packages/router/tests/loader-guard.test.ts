// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { renderSlot, type SlotsMap } from '@sea/dom';
import { createOwner, effect, runWithOwner } from '@sea/reactivity';
import type { SeaComponent } from '@sea/types';
import {
  RouterView,
  SeaRouterError,
  createRouter,
  isNavigating,
  loaderData,
  revalidate,
  routeError,
  useCurrentRoute,
  useLoaderData,
  useRouteError,
} from '../src';
import type { RouteModule } from '../src';

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve));
}

describe('Phase 6: Data Loaders, Route Guards, AbortController, Prefetch & Revalidation', () => {
  it('executes outer-to-inner guardChain and handles allow, cancel, redirect, and loop protection', async () => {
    const executionOrder: string[] = [];
    let isAuthenticated = false;
    let isAdmin = true;

    const Home: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Home';
      return div;
    };
    const Login: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Login';
      return div;
    };
    const AdminPanel: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Admin Panel';
      return div;
    };
    const Settings: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Settings';
      return div;
    };
    const AdminLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      const wrap = document.createElement('section');
      const anchor = document.createComment('slot');
      wrap.appendChild(anchor);
      renderSlot(anchor, slots, 'default');
      return wrap;
    };

    const router = createRouter({
      initialUrl: '/',
      routes: [
        { path: '/', component: Home },
        { path: '/login', component: Login },
        {
          path: '/admin',
          layout: AdminLayout,
          guard: ({ to, from }) => {
            executionOrder.push(`outer:${from?.location.pathname ?? 'none'}->${to.location.pathname}`);
            if (!isAuthenticated) {
              return { path: '/login', replace: true };
            }
            return true;
          },
          children: [
            {
              index: true,
              component: AdminPanel,
              guard: () => {
                executionOrder.push('inner:admin');
                return isAdmin;
              },
            },
            {
              path: 'settings',
              component: Settings,
              guard: () => {
                executionOrder.push('inner:settings');
                return false;
              },
            },
          ],
        },
        {
          path: '/loop-a',
          component: Home,
          guard: () => '/loop-b',
        },
        {
          path: '/loop-b',
          component: Home,
          guard: () => '/loop-a',
        },
      ],
    });

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.textContent).toBe('Home');

    // 1. Guard redirect when unauthenticated
    const redirectedOk = await router.navigate('/admin');
    expect(redirectedOk).toBe(true);
    expect(router.currentRoute().location.pathname).toBe('/login');
    expect(executionOrder).toEqual(['outer:/->/admin']);
    expect(router.isNavigating()).toBe(false);
    expect(container.textContent).toBe('Login');

    // 2. Allow through nested outer -> inner guard chain
    executionOrder.length = 0;
    isAuthenticated = true;
    const allowedOk = await router.navigate('/admin');
    expect(allowedOk).toBe(true);
    expect(router.currentRoute().location.pathname).toBe('/admin');
    expect(executionOrder).toEqual(['outer:/login->/admin', 'inner:admin']);
    expect(container.textContent).toBe('Admin Panel');

    // 3. Cancel navigation cleanly on `false`
    executionOrder.length = 0;
    const cancelledOk = await router.navigate('/admin/settings');
    expect(cancelledOk).toBe(false);
    expect(router.currentRoute().location.pathname).toBe('/admin');
    expect(router.isNavigating()).toBe(false);
    expect(executionOrder).toEqual(['outer:/admin->/admin/settings', 'inner:settings']);
    expect(container.textContent).toBe('Admin Panel');

    // 4. Redirect loop detection
    await expect(router.navigate('/loop-a')).rejects.toMatchObject({
      name: 'SeaRouterError',
      code: 'REDIRECT_LOOP',
    });
    expect(router.error()).toBeInstanceOf(SeaRouterError);
    expect(router.isNavigating()).toBe(false);

    // Avoid unused warning while proving admin toggle state
    isAdmin = false;
    const blockedAdmin = await router.navigate('/login').then(() => router.navigate('/admin'));
    expect(blockedAdmin).toBe(false);

    router.dispose();
  });

  it('loads data before commit, tracks isNavigating(), and exposes reactive loaderData()', async () => {
    const deferred = createDeferred<{ id: string; name: string; tab: string }>();
    const seenArgs: Array<{ id?: string; tab?: string; pathname: string; routeId: string }> = [];

    const Home: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Home';
      return div;
    };

    const UserPage: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'user-card';
      effect(() => {
        const data = useLoaderData<{ id: string; name: string; tab: string } | undefined>();
        div.textContent = data ? `${data.id}:${data.name}:${data.tab}` : 'empty';
      });
      return div;
    };

    const router = createRouter({
      initialUrl: '/',
      routes: [
        { path: '/', component: Home },
        {
          path: '/users/:id',
          component: UserPage,
          loader: async ({ params, query, url, signal, routeId }) => {
            expect(signal).toBeInstanceOf(AbortSignal);
            expect(signal.aborted).toBe(false);
            seenArgs.push({
              id: params.id,
              tab: typeof query.tab === 'string' ? query.tab : undefined,
              pathname: url.pathname,
              routeId,
            });
            return deferred.promise;
          },
        },
      ],
    });

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(isNavigating()).toBe(false);

    const navPromise = router.navigate('/users/42?tab=posts');
    // Loader hasn't resolved yet -> pending state true, still showing Home
    expect(isNavigating()).toBe(true);
    expect(router.currentRoute().location.pathname).toBe('/');
    expect(container.textContent).toBe('Home');

    deferred.resolve({ id: '42', name: 'Ada', tab: 'posts' });
    const ok = await navPromise;

    expect(ok).toBe(true);
    expect(isNavigating()).toBe(false);
    expect(router.currentRoute().location.pathname).toBe('/users/42');
    expect(loaderData()).toEqual({ id: '42', name: 'Ada', tab: 'posts' });
    expect(container.querySelector('#user-card')?.textContent).toBe('42:Ada:posts');
    expect(seenArgs).toHaveLength(1);
    expect(seenArgs[0]?.pathname).toBe('/users/42');
    expect(seenArgs[0]?.id).toBe('42');
    expect(seenArgs[0]?.tab).toBe('posts');

    router.dispose();
  });

  it('aborts earlier overlapping loader requests via AbortController and avoids stale commits', async () => {
    const deferredById = new Map<string, ReturnType<typeof createDeferred<string>>>();
    const signalsById = new Map<string, AbortSignal>();

    const Home: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Home';
      return div;
    };

    const ItemPage: SeaComponent = () => {
      const div = document.createElement('div');
      effect(() => {
        div.textContent = useLoaderData<string>() ?? 'none';
      });
      return div;
    };

    const router = createRouter({
      initialUrl: '/',
      routes: [
        { path: '/', component: Home },
        {
          path: '/items/:id',
          component: ItemPage,
          loader: ({ params, signal }) => {
            const id = params.id ?? 'unknown';
            const d = createDeferred<string>();
            deferredById.set(id, d);
            signalsById.set(id, signal);
            return d.promise;
          },
        },
      ],
    });

    const nav1 = router.navigate('/items/1');
    await flushMicrotasks();
    expect(signalsById.get('1')?.aborted).toBe(false);

    // Start second navigation before first completes
    const nav2 = router.navigate('/items/2');
    await flushMicrotasks();
    expect(signalsById.get('1')?.aborted).toBe(true);
    expect(signalsById.get('2')?.aborted).toBe(false);

    // Even if first resolves first with stale data, it must NOT overwrite
    deferredById.get('1')!.resolve('stale-1');
    await expect(nav1).resolves.toBe(false);
    expect(router.currentRoute().location.pathname).toBe('/');
    expect(router.isNavigating()).toBe(true);

    // Resolve second navigation
    deferredById.get('2')!.resolve('fresh-2');
    await expect(nav2).resolves.toBe(true);
    expect(router.currentRoute().location.pathname).toBe('/items/2');
    expect(router.currentRoute().data).toBe('fresh-2');
    expect(router.isNavigating()).toBe(false);

    // dispose() aborts any subsequent in-flight loader
    const nav3 = router.navigate('/items/3');
    await flushMicrotasks();
    expect(signalsById.get('3')?.aborted).toBe(false);
    router.dispose();
    expect(signalsById.get('3')?.aborted).toBe(true);
    await expect(nav3).resolves.toBe(false);
  });

  it('implements explicit cache & revalidation policy: hash skip, prefetch reuse, revalidate()', async () => {
    let loaderCallCount = 0;
    let protectedLoaderCount = 0;

    const Home: SeaComponent = () => document.createElement('div');
    const ReportPage: SeaComponent = () => {
      const div = document.createElement('div');
      effect(() => {
        const d = useLoaderData<{ version: number } | undefined>();
        div.textContent = d ? `v${d.version}` : 'none';
      });
      return div;
    };

    const router = createRouter({
      initialUrl: '/',
      routes: [
        { path: '/', component: Home },
        {
          path: '/report',
          component: ReportPage,
          loader: async () => {
            loaderCallCount += 1;
            return { version: loaderCallCount };
          },
        },
        {
          path: '/secret',
          component: Home,
          guard: () => '/login',
          loader: async () => {
            protectedLoaderCount += 1;
            return 'secret';
          },
        },
        { path: '/login', component: Home },
      ],
    });

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    // 1. Prefetch guarded route that redirects -> skips protected loader
    await router.prefetch('/secret');
    expect(protectedLoaderCount).toBe(0);

    // 2. Prefetch /report pre-populates cache, and first navigate consumes it once
    await router.prefetch('/report');
    expect(loaderCallCount).toBe(1);

    await router.navigate('/report');
    expect(loaderCallCount).toBe(1);
    expect(container.textContent).toBe('v1');

    // 3. Hash-only navigation preserves loaded data without re-running loader
    await router.navigate('/report#section-2');
    expect(loaderCallCount).toBe(1);
    expect(router.currentRoute().location.hash).toBe('#section-2');
    expect(container.textContent).toBe('v1');

    // 4. Explicit router.revalidate() forces fresh loader execution
    await revalidate();
    expect(loaderCallCount).toBe(2);
    expect(container.textContent).toBe('v2');

    // 5. Navigating with { revalidate: true } bypasses any stale prefetch entry
    await router.navigate('/');
    await router.prefetch('/report');
    expect(loaderCallCount).toBe(3);

    await router.navigate('/report', { revalidate: true });
    expect(loaderCallCount).toBe(4);
    expect(container.textContent).toBe('v4');

    router.dispose();
  });

  it('captures loader errors in routeError(), preserves parent layout, and recovers via Retry or navigation', async () => {
    let layoutMountCount = 0;
    let shouldFail = true;

    const ShellLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      layoutMountCount += 1;
      const shell = document.createElement('div');
      shell.className = 'shell';
      const header = document.createElement('header');
      header.textContent = 'Persistent Shell';
      shell.appendChild(header);
      const main = document.createElement('main');
      const anchor = document.createComment('slot');
      main.appendChild(anchor);
      renderSlot(anchor, slots, 'default');
      shell.appendChild(main);
      return shell;
    };

    const ErrorFallback = ({ error, reset }: { error: unknown; reset: () => void }): HTMLElement => {
      const box = document.createElement('div');
      box.id = 'custom-error';
      const msg = document.createElement('span');
      msg.textContent = error instanceof Error ? error.message : String(error);
      const btn = document.createElement('button');
      btn.id = 'retry-btn';
      btn.textContent = 'Retry';
      btn.onclick = () => reset();
      box.appendChild(msg);
      box.appendChild(btn);
      return box;
    };

    const OkPage: SeaComponent = () => {
      const el = document.createElement('p');
      el.id = 'ok-page';
      el.textContent = 'Safe Content';
      return el;
    };

    const FlakyPage: SeaComponent = () => {
      const el = document.createElement('p');
      el.id = 'flaky-page';
      effect(() => {
        el.textContent = `Loaded: ${useLoaderData<string>()}`;
      });
      return el;
    };

    const router = createRouter({
      initialUrl: '/app/ok',
      routes: [
        {
          path: '/app',
          layout: ShellLayout,
          error: ErrorFallback,
          children: [
            { path: 'ok', component: OkPage },
            {
              path: 'flaky',
              component: FlakyPage,
              loader: async () => {
                if (shouldFail) {
                  throw new Error('Network timeout');
                }
                return 'Recovered payload';
              },
            },
          ],
        },
      ],
    });

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(layoutMountCount).toBe(1);
    expect(container.querySelector('#ok-page')?.textContent).toBe('Safe Content');

    // Navigate to failing route: navigate rejects, error boundary mounts, shell layout preserved
    await expect(router.navigate('/app/flaky')).rejects.toThrow('Network timeout');
    expect(layoutMountCount).toBe(1);
    expect(routeError()).toBeInstanceOf(Error);
    expect(container.querySelector('header')?.textContent).toBe('Persistent Shell');
    expect(container.querySelector('#custom-error')?.textContent).toContain('Network timeout');

    // Click Retry after fixing backend -> calls revalidate() and recovers inside same shell
    shouldFail = false;
    (container.querySelector('#retry-btn') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(container.querySelector('#flaky-page')?.textContent).toBe('Loaded: Recovered payload');
    });
    expect(layoutMountCount).toBe(1);
    expect(router.error()).toBeNull();

    // Fail again, then verify navigating away to /app/ok clears error boundary cleanly
    shouldFail = true;
    await router.navigate('/app/ok');
    await expect(router.navigate('/app/flaky')).rejects.toThrow('Network timeout');
    expect(container.querySelector('#custom-error')).not.toBeNull();

    await router.navigate('/app/ok');
    expect(router.error()).toBeNull();
    expect(container.querySelector('#custom-error')).toBeNull();
    expect(container.querySelector('#ok-page')?.textContent).toBe('Safe Content');
    expect(layoutMountCount).toBe(1);

    router.dispose();
  });

  it('extracts and executes hoisted loader, guard, and meta from lazy RouteModule', async () => {
    let allowAccess = true;

    const LazyDetailModule = async (): Promise<RouteModule<{ title: string }>> => ({
      default: () => {
        const div = document.createElement('div');
        div.id = 'lazy-detail';
        effect(() => {
          const route = useCurrentRoute();
          const data = useLoaderData<{ title: string } | undefined>();
          const err = useRouteError();
          div.textContent = err
            ? 'error'
            : `${String(route.meta.section ?? '')}:${data?.title ?? 'none'}`;
        });
        return div;
      },
      meta: { section: 'docs' },
      guard: () => allowAccess,
      loader: async ({ params }) => ({ title: `Guide-${params.slug}` }),
    });

    const Home: SeaComponent = () => {
      const div = document.createElement('div');
      div.textContent = 'Home';
      return div;
    };

    const router = createRouter({
      initialUrl: '/',
      routes: [
        { path: '/', component: Home },
        { path: '/docs/:slug', lazy: LazyDetailModule },
      ],
    });

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    const ok = await router.navigate('/docs/loaders');
    expect(ok).toBe(true);
    expect(router.currentRoute().meta).toEqual({ section: 'docs' });
    expect(container.querySelector('#lazy-detail')?.textContent).toBe('docs:Guide-loaders');

    // Subsequent blocked access still runs the cached module guard
    allowAccess = false;
    await router.navigate('/');
    const blocked = await router.navigate('/docs/restricted');
    expect(blocked).toBe(false);
    expect(router.currentRoute().location.pathname).toBe('/');

    router.dispose();
  });
});
