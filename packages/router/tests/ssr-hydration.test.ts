// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@sea/compiler';
import * as seaDom from '@sea/dom';
import * as seaReactivity from '@sea/reactivity';
import { hydrate } from '@sea/runtime';
import * as seaServer from '@sea/server';
import type { SeaComponent } from '@sea/types';
import {
  DEFAULT_HYDRATION_GLOBAL,
  Link,
  RouterView,
  createHydrationScriptTag,
  createRouter,
  readHydrationState,
  serializeHydrationState,
  useLoaderData,
  useParams,
  useRouter,
} from '@sea/router';
import {
  renderRouteToDocument,
  renderRouteToString,
  resolveRouteRequest,
  ssrLink,
  ssrRouterView,
} from '@sea/router/server';

function compileViewModule(
  source: string,
  filename: string,
  target: 'dom' | 'ssr',
  extraScope: Record<string, unknown> = {}
): Record<string, unknown> {
  const { code } = compile(source, {
    filename,
    target,
    dev: false,
    sourceMaps: false,
    cssMode: 'inject',
  });

  // Transform ESM imports/exports into executable factory for test runtime
  let body = code;
  const targetScope =
    target === 'ssr' ? seaServer : { ...seaDom, ...seaReactivity };
  const scopeEntries: Record<string, unknown> = {
    ...targetScope,
    RouterView,
    Link,
    useLoaderData,
    useParams,
    useRouter,
    ...extraScope,
  };

  body = body.replace(
    /import\s+\{([^}]+)\}\s+from\s+['"][^'"]+['"];?/g,
    (_m, specifiers: string) => {
      const bindings = specifiers
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => {
          const [orig, alias] = s.split(/\s+as\s+/).map((x) => x.trim());
          return alias ? `${orig}: ${alias}` : orig;
        });
      return `const { ${bindings.join(', ')} } = __scope;`;
    }
  );

  const exportNames: string[] = [];
  body = body.replace(/export\s+default\s+/g, 'const __default_export = ');
  body = body.replace(
    /export\s+(?:const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g,
    (_m, name: string) => {
      exportNames.push(name);
      return `const ${name}`;
    }
  );
  body = body.replace(
    /export\s+function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g,
    (_m, name: string) => {
      exportNames.push(name);
      return `function ${name}`;
    }
  );

  const returnObj = ['default: __default_export', ...exportNames].join(', ');
  const factory = new Function('__scope', `${body}\nreturn { ${returnObj} };`);
  return factory(scopeEntries) as Record<string, unknown>;
}

describe('Phase 7: SSR & Hydration Integration (@sea/router/server)', () => {
  it('resolves concurrent SSR requests in strict isolation without cross-request leakage', async () => {
    const routes = [
      {
        path: '/users/:id',
        component: (() => {
          const user = useLoaderData<{ id: string; name: string }>();
          const id = useParams('id');
          return `<div data-user="${id}">${user.name}</div>`;
        }) as unknown as SeaComponent,
        loader: async ({ params }: { params: Record<string, string> }) => {
          const delay = params.id === '1' ? 25 : 5;
          await new Promise((r) => setTimeout(r, delay));
          return { id: params.id, name: `User-${params.id}` };
        },
      },
    ];

    const [res1, res2] = await Promise.all([
      resolveRouteRequest({
        routes,
        url: new Request('https://example.test/users/1?tab=bio'),
      }),
      resolveRouteRequest({
        routes,
        url: new URL('https://example.test/users/2?tab=posts'),
      }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.matched.params.id).toBe('1');
    expect(res2.matched.params.id).toBe('2');
    expect(res1.matched.data).toEqual({ id: '1', name: 'User-1' });
    expect(res2.matched.data).toEqual({ id: '2', name: 'User-2' });

    const out1 = res1.render();
    const out2 = res2.render();
    expect(out1.html).toContain('<div data-user="1">User-1</div>');
    expect(out2.html).toContain('<div data-user="2">User-2</div>');

    res1.dispose();
    res2.dispose();
  });

  it('handles SSR guard redirects (302), cancelled guards (403), not-found (404), loader errors, and Request aborts', async () => {
    const routes = [
      {
        path: '/login',
        component: (() => '<div>Login</div>') as unknown as SeaComponent,
      },
      {
        path: '/admin',
        component: (() => '<div>Admin</div>') as unknown as SeaComponent,
        guard: () => ({ path: '/login', replace: true }),
      },
      {
        path: '/forbidden',
        component: (() => '<div>Secret</div>') as unknown as SeaComponent,
        guard: () => false,
      },
      {
        path: '/broken',
        component: (() => '<div>Ok</div>') as unknown as SeaComponent,
        loader: async () => {
          const err = new Error('Upstream unavailable') as Error & { status?: number };
          err.status = 503;
          throw err;
        },
      },
      {
        path: '/slow',
        component: (() => '<div>Slow</div>') as unknown as SeaComponent,
        loader: ({ signal }: { signal: AbortSignal }) =>
          new Promise((resolve) => {
            const timer = setTimeout(() => resolve('done'), 1000);
            signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
          }),
      },
    ];

    const redirectRes = await resolveRouteRequest({ routes, url: '/admin' });
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.redirected).toBe(true);
    expect(redirectRes.redirectTo).toBe('/login');
    expect(redirectRes.render().html).toContain('<div>Login</div>');
    redirectRes.dispose();

    const forbiddenRes = await resolveRouteRequest({ routes, url: '/forbidden' });
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.cancelled).toBe(true);
    forbiddenRes.dispose();

    const notFoundRes = await resolveRouteRequest({ routes, url: '/missing/page' });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.isNotFound).toBe(true);
    expect(notFoundRes.render().html).toContain('404 - Not Found');
    notFoundRes.dispose();

    const errorRes = await resolveRouteRequest({ routes, url: '/broken' });
    expect(errorRes.status).toBe(503);
    expect(errorRes.error).toBeInstanceOf(Error);
    expect(errorRes.hydrationState.error).toMatchObject({
      message: 'Upstream unavailable',
      status: 503,
    });
    expect(errorRes.render().html).toContain('Upstream unavailable');
    errorRes.dispose();

    const ac = new AbortController();
    const slowPromise = resolveRouteRequest({
      routes,
      url: '/slow',
      signal: ac.signal,
    });
    ac.abort();
    await expect(slowPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('safely serializes hydration state against XSS script breakout and reads it on the client', () => {
    const state = {
      url: '/posts/xss',
      routeId: 'post-detail',
      data: { title: '</script><script>alert(1)</script>&\u2028\u2029' },
      error: null,
    };

    const json = serializeHydrationState(state);
    expect(json).not.toContain('</script>');
    expect(json).toContain('\\u003c/script\\u003e');

    const tag = createHydrationScriptTag(state);
    expect(tag).toContain(`window["${DEFAULT_HYDRATION_GLOBAL}"]`);

    // Evaluate tag into window via safe assignment check
    (window as unknown as Record<string, unknown>)[DEFAULT_HYDRATION_GLOBAL] = JSON.parse(json);
    const hydrated = readHydrationState(window);
    expect(hydrated).toEqual({
      url: state.url,
      routeId: state.routeId,
      data: state.data,
    });
    delete (window as unknown as Record<string, unknown>)[DEFAULT_HYDRATION_GLOBAL];
  });

  it('renders compiled .sea layout + RouterView + Link on SSR and hydrates in-place without recreating DOM nodes', async () => {
    const layoutSource = `
      <script>
        import { Link } from '@sea/router';
      </script>
      <template>
        <div class="app-shell">
          <nav>
            <Link href="/users/42">User 42</Link>
            <Link href="/about">About</Link>
          </nav>
          <main><slot /></main>
        </div>
      </template>
    `;

    const userSource = `
      <script>
        import { useLoaderData, useParams } from '@sea/router';

        export const loader = async ({ params }) => {
          return { name: 'Grace Hopper', role: 'Admiral', id: params.id };
        };

        const user = useLoaderData();
        const id = useParams('id');
        let clicks = state(0);
        const inc = () => { clicks += 1; };
      </script>
      <template>
        <section class="user-profile">
          <h1>{user.name}</h1>
          <p>{id}:{user.role}</p>
          <button id="kudos-btn" onclick={inc}>Kudos: {clicks}</button>
        </section>
      </template>
    `;

    const aboutSource = `
      <template>
        <section class="about-page">About Sea Router</section>
      </template>
    `;

    const ssrLayoutMod = compileViewModule(layoutSource, 'layout.sea', 'ssr');
    const ssrUserMod = compileViewModule(userSource, 'user.sea', 'ssr');
    const ssrAboutMod = compileViewModule(aboutSource, 'about.sea', 'ssr');

    const domLayoutMod = compileViewModule(layoutSource, 'layout.sea', 'dom');
    const domUserMod = compileViewModule(userSource, 'user.sea', 'dom');
    const domAboutMod = compileViewModule(aboutSource, 'about.sea', 'dom');

    const ssrLoaderSpy = vi.fn(ssrUserMod.loader as (...args: unknown[]) => Promise<unknown>);

    // 1. Server render /users/42
    const resolved = await resolveRouteRequest({
      url: '/users/42',
      routes: [
        {
          path: '/',
          layout: ssrLayoutMod.default as SeaComponent,
          children: [
            {
              path: 'users/:id',
              component: ssrUserMod.default as SeaComponent,
              loader: ssrLoaderSpy,
            },
            {
              path: 'about',
              component: ssrAboutMod.default as SeaComponent,
            },
          ],
        },
      ],
    });

    expect(resolved.status).toBe(200);
    expect(ssrLoaderSpy).toHaveBeenCalledTimes(1);

    const docHtml = resolved.renderToDocument({
      title: 'SSR User Profile',
      clientScript: '/entry-client.js',
    });
    expect(docHtml).toContain('<!doctype html>');
    expect(docHtml).toContain(`window["${DEFAULT_HYDRATION_GLOBAL}"]`);
    expect(docHtml).toContain('Grace Hopper');

    const ssrResult = resolved.render();
    expect(ssrResult.html).toContain('router-link-active');
    expect(ssrResult.html).toContain('aria-current="page"');
    resolved.dispose();

    // 2. Client hydration using serialized payload + DOM compiled modules
    const container = document.createElement('div');
    container.id = 'app';
    container.innerHTML = ssrResult.html;
    document.body.appendChild(container);

    // Record exact DOM node identities before hydration
    const ssrShellEl = container.querySelector('.app-shell')!;
    const ssrProfileEl = container.querySelector('.user-profile')!;
    const ssrButtonEl = container.querySelector('#kudos-btn') as HTMLButtonElement;
    const ssrLinkEl = container.querySelector('a[href="/users/42"]') as HTMLAnchorElement;
    expect(ssrShellEl).not.toBeNull();
    expect(ssrProfileEl).not.toBeNull();
    expect(ssrButtonEl.textContent).toBe('Kudos: 0');
    expect(ssrLinkEl.className).toContain('router-link-exact-active');

    const clientLoaderSpy = vi.fn(async () => ({
      name: 'SHOULD NOT REFETCH',
      role: 'None',
      id: '42',
    }));

    const clientRouter = createRouter({
      initialUrl: ssrResult.hydrationState.url,
      hydrationState: ssrResult.hydrationState,
      routes: [
        {
          path: '/',
          layout: domLayoutMod.default as SeaComponent,
          children: [
            {
              path: 'users/:id',
              lazy: async () => ({
                default: domUserMod.default as SeaComponent,
                loader: clientLoaderSpy,
              }),
            },
            {
              path: 'about',
              component: domAboutMod.default as SeaComponent,
            },
          ],
        },
      ],
    });

    // await router.isReady() resolves lazy component chunk while skipping loader refetch!
    await clientRouter.isReady();
    expect(clientLoaderSpy).not.toHaveBeenCalled();

    const app = hydrate(() => RouterView({ router: clientRouter }), container);

    // DOM nodes must be preserved in-place (true zero-wipe hydration!)
    expect(container.querySelector('.app-shell')).toBe(ssrShellEl);
    expect(container.querySelector('.user-profile')).toBe(ssrProfileEl);
    expect(container.querySelector('#kudos-btn')).toBe(ssrButtonEl);
    expect(container.querySelector('a[href="/users/42"]')).toBe(ssrLinkEl);

    // Hydrated event handlers & reactivity are alive
    ssrButtonEl.click();
    await new Promise<void>((r) => queueMicrotask(() => r()));
    expect(ssrButtonEl.textContent).toBe('Kudos: 1');

    // Subsequent client navigation keeps the hydrated layout shell alive!
    await clientRouter.navigate('/about');
    expect(container.querySelector('.app-shell')).toBe(ssrShellEl);
    expect(container.querySelector('.about-page')?.textContent).toBe('About Sea Router');
    expect(container.querySelector('a[href="/about"]')?.className).toContain(
      'router-link-exact-active'
    );
    expect(container.querySelector('a[href="/users/42"]')?.className).not.toContain(
      'router-link-exact-active'
    );

    app.unmount();
    clientRouter.dispose();
    container.remove();
  });

  it('delegates universal <RouterView /> and <Link /> inside compiled SSR root shells', async () => {
    const AppShellSsr = () => {
      return `<div id="root-shell">${ssrLink({ href: '/' }, { default: () => 'Home' })}${ssrRouterView()}</div>`;
    };

    const resolved = await resolveRouteRequest({
      url: '/',
      routes: [
        {
          path: '/',
          component: (() => `<p>SSR Home</p>`) as unknown as SeaComponent,
        },
      ],
    });

    const out = renderRouteToString(resolved.router, {
      component: AppShellSsr,
    });

    expect(out.html).toContain('<div id="root-shell">');
    expect(out.html).toContain('aria-current="page"');
    expect(out.html).toContain('<p>SSR Home</p>');

    // Also test direct RouterView/Link call during active SSR request context
    const directRootRendered = renderRouteToString(resolved.router, {
      component: (() => {
        const nav = Link({ href: '/' }, { default: () => 'DirectLink' as unknown as Node });
        const view = RouterView();
        return `<div class="universal">${String(nav)}${String(view)}</div>`;
      }) as unknown as SeaComponent,
    });
    expect(directRootRendered.html).toContain('DirectLink');
    expect(directRootRendered.html).toContain('<p>SSR Home</p>');

    resolved.dispose();
  });
});
