import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ROUTE_MANIFEST_VERSION,
  SeaRouterError,
  assertValidRouteManifest,
} from '@sea/router';
import {
  discoverRoutes,
  generateRouteManifestModule,
  generateRouteTypes,
  generateRouterVirtualModule,
  generateStaticRouteManifestJson,
} from '@sea/router/discovery';

const tempDirs: string[] = [];

function makeTempPagesDir(files: Record<string, string>): { root: string; pagesDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-router-discovery-'));
  tempDirs.push(root);
  const pagesDir = path.join(root, 'src', 'pages');
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(pagesDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return { root, pagesDir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@sea/router Phase 4 — File-Based Route Discovery & Typegen', () => {
  it('discovers static, dynamic, catch-all, index, group, layout, error, and not-found conventions', () => {
    const { root } = makeTempPagesDir({
      'layout.sea': '<template><slot /></template>',
      'error.sea': '<template><p>Root Error</p></template>',
      'not-found.sea': '<template><p>404</p></template>',
      'about.sea': '<template><p>About</p></template>',
      'contact.sea': '<template><p>Contact</p></template>',
      '(marketing)/index.sea': '<template><h1>Home</h1></template>',
      '(marketing)/pricing.sea': '<template><h1>Pricing</h1></template>',
      '(auth)/layout.sea': '<template><div class="auth"><slot /></div></template>',
      '(auth)/login.sea': '<template><form /></template>',
      '(auth)/register.sea': '<template><form /></template>',
      'blog/index.sea': '<template><h1>Blog</h1></template>',
      'blog/[slug].sea': '<template><h1>Post</h1></template>',
      'blog/category/[category].sea': '<template><h1>Category</h1></template>',
      'users/index.sea': '<template><h1>Users</h1></template>',
      'users/[id].sea': '<template><h1>User</h1></template>',
      'dashboard/layout.sea': '<template><aside /><slot /></template>',
      'dashboard/error.sea': '<template><p>Dash Error</p></template>',
      'dashboard/index.sea': '<template><h1>Dashboard</h1></template>',
      'dashboard/settings.sea': '<template><h1>Settings</h1></template>',
      'docs/layout.sea': '<template><nav /><slot /></template>',
      'docs/index.sea': '<template><h1>Docs Home</h1></template>',
      'docs/[...slug].sea': '<template><h1>Doc Page</h1></template>',
    });

    const discovered = discoverRoutes({ root });
    expect(discovered.base).toBe('/');
    expect(discovered.rootLayoutFile).toBe(path.join(root, 'src/pages/layout.sea'));
    expect(discovered.rootErrorFile).toBe(path.join(root, 'src/pages/error.sea'));
    expect(discovered.notFoundFile).toBe(path.join(root, 'src/pages/not-found.sea'));

    const paths = discovered.routes.map((r) => r.fullPath);
    expect(paths).toContain('/');
    expect(paths).toContain('/about');
    expect(paths).toContain('/contact');
    expect(paths).toContain('/pricing');
    expect(paths).toContain('/login');
    expect(paths).toContain('/register');
    expect(paths).toContain('/blog');
    expect(paths).toContain('/blog/:slug');
    expect(paths).toContain('/blog/category/:category');
    expect(paths).toContain('/users');
    expect(paths).toContain('/users/:id');
    expect(paths).toContain('/dashboard');
    expect(paths).toContain('/dashboard/settings');
    expect(paths).toContain('/docs');
    expect(paths).toContain('/docs/*slug');

    // Group layout isolation: (auth) layout applies to /login, NOT /pricing
    const login = discovered.routes.find((r) => r.fullPath === '/login')!;
    expect(login.layoutFiles).toEqual([
      path.join(root, 'src/pages/layout.sea'),
      path.join(root, 'src/pages/(auth)/layout.sea'),
    ]);
    const pricing = discovered.routes.find((r) => r.fullPath === '/pricing')!;
    expect(pricing.layoutFiles).toEqual([path.join(root, 'src/pages/layout.sea')]);

    // Nested layout & nearest error boundary inheritance
    const dashSettings = discovered.routes.find((r) => r.fullPath === '/dashboard/settings')!;
    expect(dashSettings.layoutFiles).toEqual([
      path.join(root, 'src/pages/layout.sea'),
      path.join(root, 'src/pages/dashboard/layout.sea'),
    ]);
    expect(dashSettings.errorFile).toBe(path.join(root, 'src/pages/dashboard/error.sea'));

    // Non-overridden subtree inherits root error boundary
    expect(login.errorFile).toBe(path.join(root, 'src/pages/error.sea'));
  });

  it('orders routes deterministically (Static > Dynamic > Catch-all) regardless of file list order', () => {
    const d1 = discoverRoutes({
      root: '/app',
      files: [
        'docs/[...slug].sea',
        'users/[id].sea',
        'users/new.sea',
        'docs/intro.sea',
        'index.sea',
      ],
    });
    const d2 = discoverRoutes({
      root: '/app',
      files: [
        'index.sea',
        'docs/intro.sea',
        'users/new.sea',
        'users/[id].sea',
        'docs/[...slug].sea',
      ],
    });

    expect(d1.routes.map((r) => r.fullPath)).toEqual(d2.routes.map((r) => r.fullPath));

    const order = d1.routes.map((r) => r.fullPath);
    expect(order.indexOf('/users/new')).toBeLessThan(order.indexOf('/users/:id'));
    expect(order.indexOf('/docs/intro')).toBeLessThan(order.indexOf('/docs/*slug'));
    expect(order.indexOf('/users/:id')).toBeLessThan(order.indexOf('/docs/*slug'));
  });

  it('rejects duplicate routes, conflicting dynamic params, and invalid route conventions with clear errors', () => {
    // Duplicate route via folder index vs file
    expect(() =>
      discoverRoutes({
        root: '/app',
        files: ['about.sea', 'about/index.sea'],
      })
    ).toThrowError(SeaRouterError);

    try {
      discoverRoutes({
        root: '/app',
        files: ['(auth)/login.sea', '(marketing)/login.sea'],
      });
      expect.fail('Expected DUPLICATE_ROUTE error');
    } catch (err) {
      expect(err).toBeInstanceOf(SeaRouterError);
      expect((err as SeaRouterError).code).toBe('DUPLICATE_ROUTE');
      expect((err as SeaRouterError).message).toContain('/login');
    }

    // Ambiguous dynamic param names at same position
    try {
      discoverRoutes({
        root: '/app',
        files: ['users/[id].sea', 'users/[userId].sea'],
      });
      expect.fail('Expected CONFLICTING_DYNAMIC_SEGMENT error');
    } catch (err) {
      expect(err).toBeInstanceOf(SeaRouterError);
      expect((err as SeaRouterError).code).toBe('CONFLICTING_DYNAMIC_SEGMENT');
    }

    // Unsupported optional segment [[id]]
    try {
      discoverRoutes({
        root: '/app',
        files: ['users/[[id]].sea'],
      });
      expect.fail('Expected INVALID_ROUTE_CONVENTION error');
    } catch (err) {
      expect(err).toBeInstanceOf(SeaRouterError);
      expect((err as SeaRouterError).code).toBe('INVALID_ROUTE_CONVENTION');
    }

    // Malformed group ()
    try {
      discoverRoutes({
        root: '/app',
        files: ['()/login.sea'],
      });
      expect.fail('Expected INVALID_ROUTE_CONVENTION error');
    } catch (err) {
      expect(err).toBeInstanceOf(SeaRouterError);
      expect((err as SeaRouterError).code).toBe('INVALID_ROUTE_CONVENTION');
    }

    // Non-terminal catch-all [...slug]/edit.sea
    try {
      discoverRoutes({
        root: '/app',
        files: ['docs/[...slug]/edit.sea'],
      });
      expect.fail('Expected INVALID_CATCH_ALL_SEGMENT error');
    } catch (err) {
      expect(err).toBeInstanceOf(SeaRouterError);
      expect((err as SeaRouterError).code).toBe('INVALID_CATCH_ALL_SEGMENT');
    }
  });

  it('generates a RouteManifest v1 compliant virtual module, virtual router entry, and SeaRouteMap types', () => {
    const discovered = discoverRoutes({
      root: '/app',
      base: '/portal',
      files: [
        'layout.sea',
        'not-found.sea',
        'index.sea',
        'users/[id].sea',
        'docs/[...slug].sea',
      ],
    });

    const manifestCode = generateRouteManifestModule(discovered, { projectRoot: '/app' });
    expect(manifestCode).toContain("import { ROUTE_MANIFEST_VERSION } from '@sea/router'");
    expect(manifestCode).toContain("kind: 'lazy'");
    expect(manifestCode).toContain('/src/pages/users/[id].sea');
    expect(manifestCode).toContain('/src/pages/not-found.sea');

    // Evaluate generated module body (replacing ESM import/export) to verify RouteManifest structural validity
    const runnable = manifestCode
      .replace("import { ROUTE_MANIFEST_VERSION } from '@sea/router';", `const ROUTE_MANIFEST_VERSION = ${ROUTE_MANIFEST_VERSION};`)
      .replace(/export const /g, 'const ')
      .replace('export default manifest;', 'return manifest;');

    const manifestObj = vm.runInNewContext(`(function() {\n${runnable}\n})()`, {});
    assertValidRouteManifest(manifestObj);
    expect(manifestObj.base).toBe('/portal');
    expect(manifestObj.routes).toHaveLength(3);
    expect(manifestObj.notFound?.isNotFound).toBe(true);

    const routerModule = generateRouterVirtualModule();
    expect(routerModule).toContain("import { manifest } from 'virtual:sea-routes'");
    expect(routerModule).toContain('createRouter({');
    expect(routerModule).toContain('readHydrationState()');

    const dts = generateRouteTypes(discovered);
    expect(dts).toContain("declare module '@sea/router'");
    expect(dts).toContain('interface SeaRouteMap');
    expect(dts).toContain('"/": {');
    expect(dts).toContain('params: Record<string, never>;');
    expect(dts).toContain('"/users/:id": {');
    expect(dts).toContain('id: string;');
    expect(dts).toContain('"/docs/*slug": {');
    expect(dts).toContain('slug: string;');
  });

  it('caches discovered routes across unchanged mtime and refreshes when invalidated or modified', () => {
    const { root, pagesDir } = makeTempPagesDir({
      'index.sea': '<template><h1>Home</h1></template>',
      'about.sea': '<template><h1>About</h1></template>',
    });

    const res1 = discoverRoutes({ root });
    const res2 = discoverRoutes({ root });
    expect(res1).toBe(res2); // Same object reference from cache!

    // Add a new page file
    const contactPath = path.join(pagesDir, 'contact.sea');
    fs.writeFileSync(contactPath, '<template><h1>Contact</h1></template>', 'utf8');

    const res3 = discoverRoutes({ root });
    expect(res3).not.toBe(res1);
    expect(res3.routes.map((r) => r.fullPath)).toContain('/contact');
  });

  it('discovers src/params matchers, nested layout groups, and wires hooks.client.ts into virtual router', () => {
    const { root } = makeTempPagesDir({
      'layout.sea': '<template><slot /></template>',
      '(auth)/layout.sea': '<template><div class="auth"><slot /></div></template>',
      '(auth)/login.sea': '<template><h1>Login</h1></template>',
      '(app)/layout.sea': '<template><div class="app"><slot /></div></template>',
      '(app)/layout.server.ts': 'export async function load() { return { user: "Budi" }; }',
      '(app)/(workspace)/layout.sea': '<template><section><slot /></section></template>',
      '(app)/(workspace)/dashboard.sea': '<template><h1>Dash</h1></template>',
      'users/[id=int].sea': '<template><h1>Numeric User</h1></template>',
      'users/[slug].sea': '<template><h1>User Slug</h1></template>',
      'invoices/[id=invoice].sea': '<template><h1>Invoice</h1></template>',
    });

    const paramsDir = path.join(root, 'src', 'params');
    fs.mkdirSync(paramsDir, { recursive: true });
    fs.writeFileSync(
      path.join(paramsDir, 'invoice.ts'),
      'export const match = (val: string) => /^INV-\\d+$/.test(val);',
      'utf8'
    );
    const hooksClientFile = path.join(root, 'src', 'hooks.client.ts');
    fs.writeFileSync(hooksClientFile, 'export const handleError = ({ message }) => ({ message });', 'utf8');

    const discovered = discoverRoutes({ root });
    expect(discovered.paramFiles).toEqual({
      invoice: path.join(paramsDir, 'invoice.ts'),
    });

    // Sibling matched [id=int] and unconstrained [slug] coexist and [id=int] ranks higher
    const paths = discovered.routes.map((r) => r.fullPath);
    expect(paths.indexOf('/users/:id=int')).toBeLessThan(paths.indexOf('/users/:slug'));
    expect(paths).toContain('/invoices/:id=invoice');

    // Nested groups collapse cleanly without altering URL while keeping group layout hierarchy
    const dash = discovered.routes.find((r) => r.fullPath === '/dashboard')!;
    expect(dash.layoutFiles).toEqual([
      path.join(root, 'src/pages/layout.sea'),
      path.join(root, 'src/pages/(app)/layout.sea'),
      path.join(root, 'src/pages/(app)/(workspace)/layout.sea'),
    ]);
    expect(dash.layoutServerFiles).toEqual([path.join(root, 'src/pages/(app)/layout.server.ts')]);

    // Generated manifest emits paramMatchers import & export
    const manifestCode = generateRouteManifestModule(discovered, { projectRoot: root });
    expect(manifestCode).toContain('import * as __seaParam_invoice from "/src/params/invoice.ts"');
    expect(manifestCode).toContain('"invoice": __seaParam_invoice.match ?? __seaParam_invoice.default');
    expect(manifestCode).toContain('paramMatchers,');

    // Virtual router imports hooks.client.ts when present
    const virtualRouter = generateRouterVirtualModule({
      projectRoot: root,
      hooksClientFile,
    });
    expect(virtualRouter).toContain('import * as __seaHooksClient from "/src/hooks.client.ts"');
    expect(virtualRouter).toContain('hooks: __seaHooksClient,');

    // Unknown param matcher throws INVALID_ROUTE_CONVENTION
    expect(() =>
      discoverRoutes({
        root,
        files: ['orders/[id=missing_matcher].sea'],
      })
    ).toThrowError(/Unknown param matcher "=missing_matcher"/);
  });

  it('emits preSorted flag and deterministic Zero-FS routes.manifest.json table', () => {
    const { root } = makeTempPagesDir({
      'index.sea': '<template><h1>Home</h1></template>',
      'pricing.sea': '<template><h1>Pricing</h1></template>',
      'users/[id=int].sea': '<template><h1>User</h1></template>',
      'api/health.ts': 'export const GET = async () => new Response("ok");',
    });

    const discovered = discoverRoutes({ root });
    const manifestCode = generateRouteManifestModule(discovered, { projectRoot: root });
    expect(manifestCode).toContain('preSorted: true,');

    const staticJson = JSON.parse(generateStaticRouteManifestJson(discovered));
    expect(staticJson.zeroFs).toBe(true);
    expect(staticJson.preSorted).toBe(true);
    expect(staticJson.staticRoutes['/']).toBeDefined();
    expect(staticJson.staticRoutes['/pricing']).toBeDefined();
    expect(staticJson.staticRoutes['/users/:id=int']).toBeUndefined();
    expect(staticJson.endpoints).toHaveLength(1);
    expect(staticJson.endpoints[0].fullPath).toBe('/api/health');
  });
});
