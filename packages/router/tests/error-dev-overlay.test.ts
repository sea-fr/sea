// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { compile } from '@sea/compiler';
import * as seaDom from '@sea/dom';
import * as seaReactivity from '@sea/reactivity';
import { createOwner, runWithOwner } from '@sea/reactivity';
import * as seaServer from '@sea/server';
import type { SeaComponent } from '@sea/types';
import {
  ROUTE_MANIFEST_VERSION,
  RouterView,
  createRouter,
  deserializeHydrationError,
  serializeRouterError,
  type RouteManifest,
} from '@sea/router';
import {
  discoverRoutes,
  generateRouteManifestModule,
  generateRouterVirtualModule,
} from '@sea/router/discovery';
import { resolveRouteRequest } from '@sea/router/server';

function compileSeaComponent(
  source: string,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  extraScope: Record<string, unknown> = {}
): SeaComponent<Record<string, unknown>> & { __seaSource?: string } {
  const { code } = compile(source, {
    filename,
    target,
    dev,
    sourceMaps: false,
    cssMode: 'inject',
  });

  let body = code;
  const targetScope =
    target === 'ssr' ? seaServer : { ...seaDom, ...seaReactivity };
  const scopeEntries: Record<string, unknown> = {
    ...targetScope,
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
  body = body.replace(
    /export\s+default\s+function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)/g,
    'function $1'
  );
  const compMatch = /function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/.exec(body);
  const extraKeys = Object.keys(extraScope);
  const extraBindings =
    extraKeys.length > 0 ? `const { ${extraKeys.join(', ')} } = __scope;\n` : '';
  const returnIdent = compMatch?.[1] ?? 'undefined';

  const factory = new Function('__scope', `${extraBindings}${body}\nreturn ${returnIdent};`);
  return factory(scopeEntries) as SeaComponent<Record<string, unknown>> & {
    __seaSource?: string;
  };
}

describe('Route Error Dev Overlay & Source Attribution', () => {
  const devGlobal = globalThis as { __SEA_DEV__?: boolean };
  const prevSeaDev = devGlobal.__SEA_DEV__;

  afterEach(() => {
    if (prevSeaDev === undefined) {
      delete devGlobal.__SEA_DEV__;
    } else {
      devGlobal.__SEA_DEV__ = prevSeaDev;
    }
  });

  it('compiles .sea __seaSource metadata in dev mode only', () => {
    const src = `<template><div>Hello</div></template>`;
    const domDev = compile(src, {
      filename: '/src/pages/HelloPage.sea',
      target: 'dom',
      dev: true,
    });
    expect(domDev.code).toContain('HelloPage.__seaSource = "/src/pages/HelloPage.sea";');

    const ssrDev = compile(src, {
      filename: '/src/pages/HelloPage.sea',
      target: 'ssr',
      dev: true,
    });
    expect(ssrDev.code).toContain('HelloPage.__seaSource = "/src/pages/HelloPage.sea";');

    const domProd = compile(src, {
      filename: '/src/pages/HelloPage.sea',
      target: 'dom',
      dev: false,
    });
    expect(domProd.code).not.toContain('__seaSource');

    const ssrProd = compile(src, {
      filename: '/src/pages/HelloPage.sea',
      target: 'ssr',
      dev: false,
    });
    expect(ssrProd.code).not.toContain('__seaSource');
  });

  it('renders stack trace, .sea component name, source path, and working Retry on client route errors in dev mode', async () => {
    devGlobal.__SEA_DEV__ = true;
    let shouldThrow = true;

    const BrokenUsersPage = compileSeaComponent(
      `
        <script>
          function loadGreeting() {
            if (shouldThrow()) {
              throw new TypeError('Cannot read profile slug');
            }
            return 'User profile loaded';
          }
        </script>
        <template>
          <div id="users-ok">{loadGreeting()}</div>
        </template>
      `,
      '/src/pages/BrokenUsersPage.sea',
      'dom',
      true,
      { shouldThrow: () => shouldThrow }
    );

    expect(BrokenUsersPage.__seaSource).toBe('/src/pages/BrokenUsersPage.sea');

    const router = createRouter({
      initialUrl: '/users/42',
      routes: [
        {
          path: '/users/:id',
          component: BrokenUsersPage,
        },
      ],
    });

    await router.isReady();

    const owner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(owner, () => {
      container.appendChild(RouterView({ router }));
    });

    const overlay = container.querySelector('.sea-router-error.sea-router-error--dev');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute('data-sea-dev-overlay')).toBe('true');
    expect(overlay?.querySelector('h2')?.textContent).toBe('Route Error');
    expect(overlay?.querySelector('.sea-router-error-badge')?.textContent).toContain('TypeError');
    expect(overlay?.querySelector('.sea-router-error-phase')?.textContent).toBe('page');
    expect(overlay?.querySelector('.sea-router-error-message')?.textContent).toBe(
      'Cannot read profile slug'
    );
    expect(overlay?.querySelector('[data-sea-error-component]')?.textContent).toBe(
      'BrokenUsersPage'
    );
    expect(overlay?.querySelector('[data-sea-error-source]')?.textContent).toBe(
      '/src/pages/BrokenUsersPage.sea'
    );
    expect(overlay?.querySelector('[data-sea-error-route]')?.textContent).toBe('/users/42');

    const stackText = overlay?.querySelector('.sea-router-error-stack')?.textContent ?? '';
    expect(stackText).toContain('TypeError: Cannot read profile slug');
    expect(stackText).toContain('loadGreeting');

    // Retry button remains first button and still recovers when fixed
    shouldThrow = false;
    const retryBtn = overlay?.querySelector('button') as HTMLButtonElement | null;
    expect(retryBtn?.textContent).toBe('Retry');
    retryBtn?.click();

    expect(container.querySelector('.sea-router-error')).toBeNull();
    expect(container.querySelector('#users-ok')?.textContent).toBe('User profile loaded');

    router.dispose();
  });

  it('attributes nested child .sea component failures to the innermost failing component', async () => {
    devGlobal.__SEA_DEV__ = true;

    const BrokenWidget = compileSeaComponent(
      `
        <script>
          function failWidget() {
            throw new Error('BrokenWidget exploded');
          }
        </script>
        <template>
          <span>{failWidget()}</span>
        </template>
      `,
      '/src/components/BrokenWidget.sea',
      'dom',
      true
    );

    const DashboardPage = compileSeaComponent(
      `
        <template>
          <section>
            <BrokenWidget />
          </section>
        </template>
      `,
      '/src/pages/DashboardPage.sea',
      'dom',
      true,
      { BrokenWidget }
    );

    const router = createRouter({
      initialUrl: '/dashboard',
      routes: [{ path: '/dashboard', component: DashboardPage }],
    });

    await router.isReady();

    const owner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(owner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('[data-sea-error-component]')?.textContent).toBe('BrokenWidget');
    expect(container.querySelector('[data-sea-error-source]')?.textContent).toBe(
      '/src/components/BrokenWidget.sea'
    );
    expect(container.querySelector('.sea-router-error-stack')?.textContent).toContain(
      'BrokenWidget exploded'
    );

    router.dispose();
  });

  it('shows layout and loader/guard phases with manifest sourceFile attribution in dev mode', async () => {
    devGlobal.__SEA_DEV__ = true;

    const manifest: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      routes: [
        {
          id: 'loader_err_route',
          fullPath: '/orders',
          segments: [{ raw: 'orders', kind: 'static' }],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          component: {
            kind: 'sync',
            id: 'orders_page_comp',
            sourceFile: '/src/pages/orders.sea',
            component: (() => document.createElement('div')) as unknown as SeaComponent,
          },
          loader: async () => {
            throw new Error('Loader database timeout');
          },
          meta: {},
        },
        {
          id: 'layout_err_route',
          fullPath: '/settings',
          segments: [{ raw: 'settings', kind: 'static' }],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [
            {
              kind: 'sync',
              id: 'settings_layout',
              sourceFile: '/src/pages/settings/layout.sea',
              component: (() => {
                throw new Error('Layout header crash');
              }) as unknown as SeaComponent,
            },
          ],
          guardChain: [],
          component: {
            kind: 'sync',
            id: 'settings_page',
            sourceFile: '/src/pages/settings/index.sea',
            component: (() => document.createElement('div')) as unknown as SeaComponent,
          },
          meta: {},
        },
      ],
    };

    const router = createRouter({
      initialUrl: '/orders',
      manifest,
    });
    await router.isReady();

    const owner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(owner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('.sea-router-error-phase')?.textContent).toBe('loader/guard');
    expect(container.querySelector('[data-sea-error-source]')?.textContent).toBe(
      '/src/pages/orders.sea'
    );
    expect(container.querySelector('[data-sea-error-component]')?.textContent).toBe('orders');
    expect(container.querySelector('.sea-router-error-stack')?.textContent).toContain(
      'Loader database timeout'
    );

    await router.navigate('/settings');
    expect(container.querySelector('.sea-router-error-phase')?.textContent).toBe('layout');
    expect(container.querySelector('[data-sea-error-source]')?.textContent).toBe(
      '/src/pages/settings/layout.sea'
    );
    expect(container.querySelector('.sea-router-error-stack')?.textContent).toContain(
      'Layout header crash'
    );

    router.dispose();
  });

  it('includes stack trace and .sea source in SSR dev errors and across SSR->client hydration', async () => {
    devGlobal.__SEA_DEV__ = true;

    const BrokenSsrWidget = compileSeaComponent(
      `
        <script>
          function boomSsr() {
            throw new RangeError('SSR widget failure');
          }
        </script>
        <template>
          <p>{boomSsr()}</p>
        </template>
      `,
      '/src/components/BrokenSsrWidget.sea',
      'ssr',
      true
    );

    const SsrPage = compileSeaComponent(
      `
        <template>
          <main><BrokenSsrWidget /></main>
        </template>
      `,
      '/src/pages/ssr-broken.sea',
      'ssr',
      true,
      { BrokenSsrWidget }
    );

    const res = await resolveRouteRequest({
      routes: [
        { path: '/ssr-broken', component: SsrPage },
        {
          path: '/ssr-loader-broken',
          component: (() => '<div>Never</div>') as unknown as SeaComponent,
          loader: async () => {
            const err = new Error('SSR loader crashed');
            throw err;
          },
        },
      ],
      url: '/ssr-broken',
    });

    const rendered = res.render();
    expect(rendered.html).toContain('data-sea-dev-overlay="true"');
    expect(rendered.html).toContain('RangeError: SSR widget failure');
    expect(rendered.html).toContain('BrokenSsrWidget');
    expect(rendered.html).toContain('/src/components/BrokenSsrWidget.sea');
    res.dispose();

    const loaderErrRes = await resolveRouteRequest({
      routes: [
        {
          path: '/ssr-loader-broken',
          component: (() => '<div>Never</div>') as unknown as SeaComponent,
          loader: async () => {
            throw new Error('SSR loader crashed');
          },
        },
      ],
      url: '/ssr-loader-broken',
    });

    expect(loaderErrRes.hydrationState.error?.stack).toContain('SSR loader crashed');
    const hydratedErr = deserializeHydrationError(loaderErrRes.hydrationState.error);
    expect(hydratedErr?.stack).toContain('SSR loader crashed');
    loaderErrRes.dispose();
  });

  it('omits stack trace and .sea source metadata in production mode (client, SSR, and hydration serialization)', async () => {
    devGlobal.__SEA_DEV__ = false;

    const SecretPage = (() => {
      throw new Error('Sensitive internal failure');
    }) as unknown as SeaComponent & { __seaSource?: string };
    SecretPage.__seaSource = '/srv/app/src/pages/secret.sea';

    // Client RouterView in production
    const router = createRouter({
      initialUrl: '/secret',
      routes: [{ path: '/secret', component: SecretPage }],
    });
    await router.isReady();

    const owner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(owner, () => {
      container.appendChild(RouterView({ router }));
    });

    const errBox = container.querySelector('.sea-router-error');
    expect(errBox).not.toBeNull();
    expect(errBox?.getAttribute('data-sea-dev-overlay')).toBeNull();
    expect(container.querySelector('.sea-router-error-stack')).toBeNull();
    expect(container.textContent).toContain('Sensitive internal failure');
    expect(container.textContent).not.toContain('/srv/app/src/pages/secret.sea');
    router.dispose();

    // SSR RouterView + hydration serialization in production
    const ssrRes = await resolveRouteRequest({
      routes: [
        {
          path: '/secret',
          component: (() => {
            throw new Error('Sensitive SSR failure');
          }) as unknown as SeaComponent,
        },
      ],
      url: '/secret',
    });
    const html = ssrRes.render().html;
    expect(html).not.toContain('data-sea-dev-overlay');
    expect(html).not.toContain('sea-router-error-stack');
    expect(html).toContain('Sensitive SSR failure');
    ssrRes.dispose();

    const serializedProd = serializeRouterError(new Error('Prod boom'), {
      phase: 'page',
      sourceFile: '/srv/secret.sea',
      componentId: 'secret_comp',
    });
    expect(serializedProd.stack).toBeUndefined();
    expect(serializedProd.sourceFile).toBeUndefined();
    expect(serializedProd.componentName).toBeUndefined();
  });

  it('emits sourceFile entries in discovery manifests and sets __SEA_DEV__ under HMR', () => {
    const discovered = discoverRoutes({
      root: '/tmp/app',
      pagesDir: '/tmp/app/src/pages',
      files: ['layout.sea', 'users/[id].sea'],
    });
    const manifestCode = generateRouteManifestModule(discovered, { projectRoot: '/tmp/app' });
    expect(manifestCode).toContain('sourceFile: "/src/pages/layout.sea"');
    expect(manifestCode).toContain('sourceFile: "/src/pages/users/[id].sea"');

    const virtualRouter = generateRouterVirtualModule({ projectRoot: '/tmp/app' });
    expect(virtualRouter).toContain('if (globalThis.__SEA_DEV__ === undefined) globalThis.__SEA_DEV__ = true;');
  });
});
