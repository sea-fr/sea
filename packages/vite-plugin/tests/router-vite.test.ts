import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { build as viteBuild, type Plugin, type ResolvedConfig, type ViteDevServer } from 'vite';
import { createRouter } from '@sea/router';
import {
  RESOLVED_VIRTUAL_ROUTER_ID,
  RESOLVED_VIRTUAL_ROUTES_ID,
  VIRTUAL_ROUTER_ID,
  VIRTUAL_ROUTES_ID,
  sea,
  seaRouter,
} from '@sea/vite-plugin';

const tempDirs: string[] = [];

function createTempProject(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-vite-router-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return root;
}

function getHookFn<T extends (...args: never[]) => unknown>(hook: unknown): T {
  if (typeof hook === 'function') return hook as T;
  if (hook && typeof hook === 'object' && 'handler' in hook && typeof hook.handler === 'function') {
    return hook.handler as T;
  }
  throw new Error('Expected Vite hook function or handler object');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Phase 5: Vite Plugin File-Based Routing, Lazy Chunks, Typegen & HMR', () => {
  it('resolves and loads virtual:sea-routes and virtual:sea-router and writes .sea/routes.d.ts', async () => {
    const root = createTempProject({
      'src/pages/index.sea': '<template><h1>Home</h1></template>',
      'src/pages/users/[id].sea': '<template><h1>User</h1></template>',
    });

    const plugin = sea();
    getHookFn<(c: ResolvedConfig) => void>(plugin.configResolved)({
      command: 'serve',
      root,
    } as ResolvedConfig);

    const resolveId = getHookFn<(id: string) => string | null>(plugin.resolveId);
    const load = getHookFn<(id: string) => string | Promise<string | null> | null>(plugin.load);

    expect(resolveId(VIRTUAL_ROUTES_ID)).toBe(RESOLVED_VIRTUAL_ROUTES_ID);
    expect(resolveId(VIRTUAL_ROUTER_ID)).toBe(RESOLVED_VIRTUAL_ROUTER_ID);

    const routesCode = await load(RESOLVED_VIRTUAL_ROUTES_ID);
    expect(routesCode).toContain("kind: 'lazy'");
    expect(routesCode).toContain('/src/pages/index.sea');
    expect(routesCode).toContain('/src/pages/users/[id].sea');

    const routerCode = await load(RESOLVED_VIRTUAL_ROUTER_ID);
    expect(routerCode).toContain("import { manifest } from 'virtual:sea-routes'");
    expect(routerCode).toContain("import.meta.hot.accept('virtual:sea-routes'");
    expect(routerCode).toContain('router.updateManifest(mod.manifest)');

    const dtsPath = path.join(root, '.sea', 'routes.d.ts');
    expect(fs.existsSync(dtsPath)).toBe(true);
    const dtsContent = fs.readFileSync(dtsPath, 'utf8');
    expect(dtsContent).toContain('"/users/:id"');
    expect(dtsContent).toContain('id: string;');

    const virtualDtsPath = path.join(root, '.sea', 'types', 'virtual.d.ts');
    expect(fs.existsSync(virtualDtsPath)).toBe(true);
    expect(fs.readFileSync(virtualDtsPath, 'utf8')).toContain("declare module 'virtual:sea-router'");
  });

  it('respects router: false and supports standalone seaRouter() plugin with custom dts', async () => {
    const root = createTempProject({
      'app/routes/index.sea': '<template><h1>Index</h1></template>',
    });

    const disabledPlugin = sea({ router: false });
    getHookFn<(c: ResolvedConfig) => void>(disabledPlugin.configResolved)({
      command: 'build',
      root,
    } as ResolvedConfig);
    expect(getHookFn<(id: string) => string | null>(disabledPlugin.resolveId)(VIRTUAL_ROUTES_ID)).toBeNull();

    const routerPlugin: Plugin = seaRouter({
      pagesDir: 'app/routes',
      base: '/admin',
      dts: 'types/generated-routes.d.ts',
    });
    getHookFn<(c: ResolvedConfig) => void>(routerPlugin.configResolved)({
      command: 'build',
      root,
    } as ResolvedConfig);

    await getHookFn<() => Promise<void>>(routerPlugin.buildStart).call({});
    const customDts = path.join(root, 'types', 'generated-routes.d.ts');
    expect(fs.existsSync(customDts)).toBe(true);

    const manifestCode = await getHookFn<(id: string) => Promise<string>>(routerPlugin.load)(
      RESOLVED_VIRTUAL_ROUTES_ID
    );
    expect(manifestCode).toContain('base: "/admin"');
    expect(manifestCode).toContain('/app/routes/index.sea');
  });

  it('builds a real Vite bundle with code-split lazy route chunks and emits .sea/routes.d.ts', async () => {
    const repoRoot = path.resolve(__dirname, '../../..');
    const root = createTempProject({
      'index.html': `<!doctype html><html><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>`,
      'src/main.ts': [
        `import { mount } from '@sea/runtime';`,
        `import router, { RouterView } from 'virtual:sea-router';`,
        `mount(() => RouterView({ router }), '#app');`,
      ].join('\n'),
      'src/pages/layout.sea': `<template><div class="shell"><slot /></div></template>`,
      'src/pages/index.sea': `<template><h1>Home</h1></template>`,
      'src/pages/users/[id].sea': `<script lang="ts">export const meta = { title: 'User' };</script><template><h1>User</h1></template>`,
      'src/pages/not-found.sea': `<template><h1>404</h1></template>`,
    });

    await viteBuild({
      root,
      logLevel: 'silent',
      resolve: {
        alias: {
          '@sea/shared': path.join(repoRoot, 'packages/shared/src/index.ts'),
          '@sea/reactivity': path.join(repoRoot, 'packages/reactivity/src/index.ts'),
          '@sea/dom': path.join(repoRoot, 'packages/dom/src/index.ts'),
          '@sea/runtime': path.join(repoRoot, 'packages/runtime/src/index.ts'),
          '@sea/router': path.join(repoRoot, 'packages/router/src/index.ts'),
          '@sea/types': path.join(repoRoot, 'packages/types/src/index.ts'),
        },
      },
      plugins: [sea()],
    });

    const dtsPath = path.join(root, '.sea', 'routes.d.ts');
    expect(fs.existsSync(dtsPath)).toBe(true);
    expect(fs.readFileSync(dtsPath, 'utf8')).toContain('"/users/:id"');

    const assetsDir = path.join(root, 'dist', 'assets');
    const jsAssets = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    // Main entry + separate lazy chunks for routes/layout/not-found
    expect(jsAssets.length).toBeGreaterThanOrEqual(4);
  });

  it('rejects build when src/pages contains duplicate or invalid routes', async () => {
    const root = createTempProject({
      'src/pages/about.sea': '<template><p>A</p></template>',
      'src/pages/about/index.sea': '<template><p>B</p></template>',
    });

    const plugin = sea();
    getHookFn<(c: ResolvedConfig) => void>(plugin.configResolved)({
      command: 'build',
      root,
    } as ResolvedConfig);

    await expect(
      getHookFn<() => Promise<void>>(plugin.buildStart).call({})
    ).rejects.toThrow(/Route conflict detected/);
  });

  it('watches route add/unlink in dev server, regenerates .sea/routes.d.ts, and reloads virtual:sea-routes', async () => {
    const root = createTempProject({
      'src/pages/index.sea': '<template><h1>Home</h1></template>',
    });

    const listeners = new Map<string, Array<(filePath: string) => void>>();
    const reloadModule = vi.fn(async () => {});
    const wsSend = vi.fn();
    const fakeRoutesMod = { id: RESOLVED_VIRTUAL_ROUTES_ID };

    const fakeServer = {
      watcher: {
        add: vi.fn(),
        on(event: string, cb: (filePath: string) => void) {
          const arr = listeners.get(event) ?? [];
          arr.push(cb);
          listeners.set(event, arr);
        },
      },
      moduleGraph: {
        getModuleById: vi.fn((id: string) => (id === RESOLVED_VIRTUAL_ROUTES_ID ? fakeRoutesMod : null)),
        invalidateModule: vi.fn(),
      },
      reloadModule,
      ws: { send: wsSend },
    } as unknown as ViteDevServer;

    const plugin = sea();
    getHookFn<(c: ResolvedConfig) => void>(plugin.configResolved)({
      command: 'serve',
      root,
    } as ResolvedConfig);
    getHookFn<(s: ViteDevServer) => void>(plugin.configureServer)(fakeServer);

    // 1. Add a new page route file
    const pricingFile = path.join(root, 'src/pages/pricing.sea');
    fs.writeFileSync(pricingFile, '<template><h1>Pricing</h1></template>', 'utf8');
    for (const cb of listeners.get('add') ?? []) {
      cb(pricingFile);
    }
    await new Promise((r) => setTimeout(r, 40));

    const dtsPath = path.join(root, '.sea', 'routes.d.ts');
    expect(fs.readFileSync(dtsPath, 'utf8')).toContain('"/pricing"');
    expect(reloadModule).toHaveBeenCalledTimes(1);

    // 2. Introduce a conflicting route file -> reports via ws.send error instead of crashing
    const conflictFile = path.join(root, 'src/pages/pricing/index.sea');
    fs.mkdirSync(path.dirname(conflictFile), { recursive: true });
    fs.writeFileSync(conflictFile, '<template><h1>Conflict</h1></template>', 'utf8');
    for (const cb of listeners.get('add') ?? []) {
      cb(conflictFile);
    }
    await new Promise((r) => setTimeout(r, 40));
    expect(wsSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
      })
    );

    // 3. Remove conflict + pricing -> regenerates types and reloads module
    fs.unlinkSync(conflictFile);
    fs.unlinkSync(pricingFile);
    for (const cb of listeners.get('unlink') ?? []) {
      cb(pricingFile);
    }
    await new Promise((r) => setTimeout(r, 40));
    expect(fs.readFileSync(dtsPath, 'utf8')).not.toContain('"/pricing"');
    expect(reloadModule).toHaveBeenCalledTimes(2);
  });

  it('updates active router routes in-place via updateManifest() during HMR', () => {
    const router = createRouter({
      initialUrl: '/pricing',
      routes: [{ path: '/', component: () => document.createElement('div') }],
    });

    expect(router.currentRoute().isNotFound).toBe(true);

    const PricingComp = () => document.createElement('div');
    const nextRouter = createRouter({
      initialUrl: '/',
      setAsActive: false,
      routes: [
        { path: '/', component: () => document.createElement('div') },
        { path: '/pricing', component: PricingComp },
      ],
    });

    router.updateManifest(nextRouter.manifest);
    expect(router.currentRoute().isNotFound).toBe(false);
    expect(router.currentRoute().route.fullPath).toBe('/pricing');
    expect(router.getResolvedComponents(router.currentRoute().route).component).toBe(PricingComp);

    nextRouter.dispose();
    router.dispose();
  });

  it('wires src/params matchers and src/hooks.client.ts into virtual modules', async () => {
    const root = createTempProject({
      'src/pages/index.sea': '<template><h1>Home</h1></template>',
      'src/pages/posts/[slug=slug].sea': '<template><h1>Post</h1></template>',
      'src/pages/items/[code=customCode].sea': '<template><h1>Custom</h1></template>',
      'src/params/customCode.ts': 'export const match = (v: string) => /^C-\\d+$/.test(v);',
      'src/hooks.client.ts': 'export const handleError = ({ message }) => ({ message });',
    });

    const plugin = sea();
    getHookFn<(c: ResolvedConfig) => void>(plugin.configResolved)({
      command: 'serve',
      root,
    } as ResolvedConfig);

    const load = getHookFn<(id: string) => Promise<string | null> | string | null>(plugin.load);
    const routesCode = await load(RESOLVED_VIRTUAL_ROUTES_ID);
    const routerCode = await load(RESOLVED_VIRTUAL_ROUTER_ID);

    expect(routesCode).toContain('/src/params/customCode.ts');
    expect(routesCode).toContain('"customCode": __seaParam_customCode.match ?? __seaParam_customCode.default');
    expect(routerCode).toContain('import * as __seaHooksClient from "/src/hooks.client.ts"');
    expect(routerCode).toContain('hooks: __seaHooksClient,');
  });
});
