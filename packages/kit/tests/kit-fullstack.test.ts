import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  adapterAuto,
  adapterBun,
  adapterCloudflare,
  adapterDeno,
  adapterNetlify,
  adapterNode,
  adapterStatic,
  adapterVercel,
  createSeaBuilder,
  createSeaHandler,
  detectTargetAdapter,
  fail,
  json,
  prerenderSite,
  redirect,
  text,
  type ServerManifest,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-kit-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createMockServerManifest(): ServerManifest {
  return {
    version: 1,
    base: '/',
    routes: [
      {
        id: 'home',
        fullPath: '/',
        segments: [],
        score: 1_000_000,
        isIndex: true,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'home_comp',
          component: () => '<h1>Home Page</h1><a href="/about">About</a><a href="/items/1">Item 1</a>' as unknown as Node,
        },
        loadServer: async () => ({
          prerender: true,
          load: async () => ({ welcome: 'Hello SeaKit' }),
        }),
      },
      {
        id: 'about',
        fullPath: '/about',
        segments: [{ raw: 'about', kind: 'static' }],
        score: 1_000_000,
        isIndex: false,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'about_comp',
          component: () => '<h1>About Us</h1><a href="/">Back</a>' as unknown as Node,
        },
        loadServer: async () => ({
          prerender: true,
          load: async () => ({ info: 'About details' }),
        }),
      },
      {
        id: 'item_detail',
        fullPath: '/items/:id',
        segments: [
          { raw: 'items', kind: 'static' },
          { raw: ':id', kind: 'dynamic', name: 'id' },
        ],
        score: 2,
        isIndex: false,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'item_comp',
          component: () => '<article>Item Article</article>' as unknown as Node,
        },
        loadServer: async () => ({
          prerender: true,
          entries: async () => [{ id: '1' }, { id: '2' }],
          load: async (event) => ({ itemId: event.params.id }),
        }),
      },
      {
        id: 'todos',
        fullPath: '/todos',
        segments: [{ raw: 'todos', kind: 'static' }],
        score: 1_000_000,
        isIndex: false,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'todos_comp',
          component: () => '<section>Todos</section>' as unknown as Node,
        },
        loadServer: async () => ({
          load: async () => ({ list: ['Buy milk'] }),
          actions: {
            add: async (event) => {
              const fd = await event.request.formData();
              const title = fd.get('title');
              if (!title) return fail(400, { message: 'Title is required' });
              return { success: true, title };
            },
            delete: async () => {
              redirect(303, '/todos?deleted=1');
            },
          },
        }),
      },
    ],
    endpoints: [
      {
        id: 'api_health',
        fullPath: '/api/health',
        segments: [
          { raw: 'api', kind: 'static' },
          { raw: 'health', kind: 'static' },
        ],
        score: 1_000_000,
        isCatchAll: false,
        kind: 'endpoint',
        load: async () => ({
          GET: async () => json({ status: 'healthy', timestamp: 123456 }),
          POST: async (event) => {
            const body = await event.request.json();
            return json({ received: body }, { status: 201 });
          },
        }),
      },
    ],
    loadHooksServer: async () => ({
      handle: async ({ event, resolve }) => {
        event.locals.checkedByHook = true;
        const res = await resolve(event);
        res.headers.set('x-handled-by-hook', 'sea-v1');
        return res;
      },
    }),
  };
}

describe('@sea/kit — Handler, Form Actions, Endpoints, SSG Prerender & Multi-Runtime Adapters', () => {
  it('executes createSeaHandler with hooks, endpoints (GET/POST/OPTIONS/405), /__data.json, and form actions', async () => {
    const manifest = createMockServerManifest();
    const handler = createSeaHandler(manifest);

    // 1. API endpoint GET
    const healthRes = await handler(new Request('http://localhost/api/health'));
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-handled-by-hook')).toBe('sea-v1');
    const healthJson = await healthRes.json();
    expect(healthJson).toEqual({ status: 'healthy', timestamp: 123456 });

    // 2. API endpoint POST
    const postRes = await handler(
      new Request('http://localhost/api/health', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ping: true }),
      })
    );
    expect(postRes.status).toBe(201);
    expect(await postRes.json()).toEqual({ received: { ping: true } });

    // 3. Auto OPTIONS on endpoint
    const optRes = await handler(
      new Request('http://localhost/api/health', { method: 'OPTIONS' })
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('allow')).toContain('GET');
    expect(optRes.headers.get('allow')).toContain('POST');

    // 4. Method not allowed on endpoint
    const delRes = await handler(
      new Request('http://localhost/api/health', { method: 'DELETE' })
    );
    expect(delRes.status).toBe(405);

    // 5. Client SPA loader request: /__data.json
    const dataRes = await handler(new Request('http://localhost/__data.json'));
    expect(dataRes.status).toBe(200);
    expect(await dataRes.json()).toEqual({
      type: 'data',
      data: { welcome: 'Hello SeaKit' },
    });

    const itemDataRes = await handler(new Request('http://localhost/items/2/__data.json'));
    expect(itemDataRes.status).toBe(200);
    expect(await itemDataRes.json()).toEqual({
      type: 'data',
      data: { itemId: '2' },
    });

    // 6. Named Form Action: progressive JSON failure (400)
    const emptyFd = new FormData();
    const failActionRes = await handler(
      new Request('http://localhost/todos?/add', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: emptyFd,
      })
    );
    expect(failActionRes.status).toBe(400);
    const failJson = await failActionRes.json();
    expect(failJson).toEqual({
      __seaAction: true,
      type: 'failure',
      status: 400,
      data: { message: 'Title is required' },
    });

    // 7. Named Form Action: progressive JSON success
    const validFd = new FormData();
    validFd.set('title', 'Ship SeaKit');
    const okActionRes = await handler(
      new Request('http://localhost/todos?/add', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: validFd,
      })
    );
    expect(okActionRes.status).toBe(200);
    expect(await okActionRes.json()).toEqual({
      __seaAction: true,
      type: 'success',
      status: 200,
      data: { success: true, title: 'Ship SeaKit' },
    });

    // 8. Named Form Action: redirect handling
    const delActionRes = await handler(
      new Request('http://localhost/todos?/delete', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: new FormData(),
      })
    );
    expect(delActionRes.status).toBe(200);
    expect(await delActionRes.json()).toEqual({
      __seaAction: true,
      type: 'redirect',
      status: 303,
      location: '/todos?deleted=1',
    });

    // 9. CSRF origin protection: blocks cross-site form submissions
    const crossOriginRes = await handler(
      new Request('http://localhost/todos?/add', {
        method: 'POST',
        headers: {
          origin: 'https://evil.attacker.com',
          'sec-fetch-site': 'cross-site',
        },
        body: validFd,
      })
    );
    expect(crossOriginRes.status).toBe(403);
  });

  it('prerenders static & dynamic entries(), crawls internal links, and emits __data.json sidecars', async () => {
    const manifest = createMockServerManifest();
    const handler = createSeaHandler(manifest);
    const outDir = makeTempDir();

    const prerendered = await prerenderSite({
      manifest,
      handler,
      outDir,
      config: { crawl: true },
    });

    // Crawled and prerendered routes: /, /about, /items/1, /items/2
    const routes = prerendered.map((p) => p.routePath).sort();
    expect(routes).toContain('/');
    expect(routes).toContain('/about');
    expect(routes).toContain('/items/1');
    expect(routes).toContain('/items/2');

    // Files verified on filesystem
    expect(fs.existsSync(path.join(outDir, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, '__data.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'about/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'about/__data.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'items/1/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'items/2/index.html'))).toBe(true);

    const homeHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(homeHtml).toContain('Home Page');
    const homeData = JSON.parse(fs.readFileSync(path.join(outDir, '__data.json'), 'utf8'));
    expect(homeData).toEqual({ type: 'data', data: { welcome: 'Hello SeaKit' } });
  });

  it('adapts project output across all 5 deployment adapters (Node, Static, Cloudflare, Vercel, Auto)', async () => {
    const root = makeTempDir();
    const manifest = createMockServerManifest();
    const handler = createSeaHandler(manifest);
    const clientDir = path.join(root, 'dist/client');
    const serverDir = path.join(root, 'dist/server');
    const prerenderedDir = path.join(root, 'dist/prerendered');

    fs.mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(clientDir, 'index.html'), '<html><body>SPA App</body></html>');
    fs.writeFileSync(path.join(clientDir, 'assets/main.js'), 'console.log("client");');
    fs.writeFileSync(path.join(clientDir, 'assets/style.css'), 'body { margin: 0; }');

    fs.mkdirSync(serverDir, { recursive: true });
    fs.writeFileSync(path.join(serverDir, 'manifest.mjs'), 'export default {};');

    const prerendered = await prerenderSite({
      manifest,
      handler,
      outDir: prerenderedDir,
      config: { crawl: true },
    });

    const createTestBuilder = (outName: string) =>
      createSeaBuilder({
        config: {
          root,
          outDir: outName,
          pagesDir: 'src/pages',
          base: '/',
          env: { dir: '.', publicPrefix: 'PUBLIC_', privatePrefix: '' },
          prerender: { enabled: true, entries: [], crawl: true, handleHttpError: 'fail' },
          csrf: { checkOrigin: true },
          adapter: adapterNode(),
        },
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
        log: { info: () => {}, warn: () => {}, error: () => {} },
      });

    // 1. Adapter Node
    const nodeBuilder = createTestBuilder('build-node');
    await adapterNode({ out: 'build-node' }).adapt(nodeBuilder);
    expect(fs.existsSync(path.join(root, 'build-node/index.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-node/client/assets/main.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-node/server/manifest.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-node/prerendered/index.html'))).toBe(true);

    // 2. Adapter Static
    const staticBuilder = createTestBuilder('build-static');
    await adapterStatic({ pages: 'build-static', fallback: '200.html', strict: false }).adapt(staticBuilder);
    expect(fs.existsSync(path.join(root, 'build-static/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-static/200.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-static/assets/style.css'))).toBe(true);

    // 3. Adapter Cloudflare
    const cfBuilder = createTestBuilder('.cloudflare');
    await adapterCloudflare({ out: '.cloudflare' }).adapt(cfBuilder);
    expect(fs.existsSync(path.join(root, '.cloudflare/_worker.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.cloudflare/_routes.json'))).toBe(true);
    const cfRoutes = JSON.parse(fs.readFileSync(path.join(root, '.cloudflare/_routes.json'), 'utf8'));
    expect(cfRoutes.include).toEqual(['/*']);

    // 4. Adapter Vercel (Edge & Node)
    const vercelEdgeBuilder = createTestBuilder('.vercel/edge');
    await adapterVercel({ out: '.vercel/edge', runtime: 'edge' }).adapt(vercelEdgeBuilder);
    expect(fs.existsSync(path.join(root, '.vercel/edge/config.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.vercel/edge/functions/render.func/.vc-config.json'))).toBe(true);
    const edgeVcConfig = JSON.parse(
      fs.readFileSync(path.join(root, '.vercel/edge/functions/render.func/.vc-config.json'), 'utf8')
    );
    expect(edgeVcConfig.runtime).toBe('edge');

    const vercelNodeBuilder = createTestBuilder('.vercel/node');
    await adapterVercel({ out: '.vercel/node', runtime: 'nodejs20.x' }).adapt(vercelNodeBuilder);
    const nodeVcConfig = JSON.parse(
      fs.readFileSync(path.join(root, '.vercel/node/functions/render.func/.vc-config.json'), 'utf8')
    );
    expect(nodeVcConfig.runtime).toBe('nodejs20.x');

    // 5. Adapter Bun
    const bunBuilder = createTestBuilder('build-bun');
    await adapterBun({ out: 'build-bun', port: 4100 }).adapt(bunBuilder);
    expect(fs.existsSync(path.join(root, 'build-bun/index.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-bun/client/assets/main.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-bun/server/manifest.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-bun/prerendered/index.html'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'build-bun/index.js'), 'utf8')).toContain('port:');

    // 6. Adapter Deno
    const denoBuilder = createTestBuilder('build-deno');
    await adapterDeno({ out: 'build-deno', port: 8100 }).adapt(denoBuilder);
    expect(fs.existsSync(path.join(root, 'build-deno/main.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-deno/deno.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-deno/static/assets/main.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-deno/static/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'build-deno/_server'))).toBe(false);
    const denoCfg = JSON.parse(fs.readFileSync(path.join(root, 'build-deno/deno.json'), 'utf8'));
    expect(denoCfg.tasks.start).toContain('deno run');

    // 7. Adapter Netlify (Edge & Node Functions v2)
    const netlifyEdgeBuilder = createTestBuilder('.netlify/edge');
    await adapterNetlify({ out: '.netlify/edge', edge: true }).adapt(netlifyEdgeBuilder);
    expect(fs.existsSync(path.join(root, '.netlify/edge/publish/assets/main.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/edge/publish/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/edge/edge-functions/sea-render.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/edge/edge-functions/manifest.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/edge/netlify.toml'))).toBe(true);
    const netlifyManifest = JSON.parse(
      fs.readFileSync(path.join(root, '.netlify/edge/edge-functions/manifest.json'), 'utf8')
    );
    expect(netlifyManifest.functions[0].function).toBe('sea-render');

    const netlifyNodeBuilder = createTestBuilder('.netlify/node');
    await adapterNetlify({ out: '.netlify/node', edge: false }).adapt(netlifyNodeBuilder);
    expect(fs.existsSync(path.join(root, '.netlify/node/functions/sea-render.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/node/functions/_server/manifest.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(root, '.netlify/node/netlify.toml'))).toBe(true);

    // 8. Adapter Auto detection
    const savedEnv = {
      VERCEL: process.env.VERCEL,
      NOW_BUILDER: process.env.NOW_BUILDER,
      CF_PAGES: process.env.CF_PAGES,
      CLOUDFLARE_WORKERS: process.env.CLOUDFLARE_WORKERS,
      NETLIFY: process.env.NETLIFY,
      NETLIFY_LOCAL: process.env.NETLIFY_LOCAL,
      DENO_DEPLOYMENT_ID: process.env.DENO_DEPLOYMENT_ID,
      DENO_DEPLOY: process.env.DENO_DEPLOY,
      BUN_RUNTIME: process.env.BUN_RUNTIME,
    };
    try {
      for (const key of Object.keys(savedEnv)) {
        delete process.env[key];
      }
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-node');

      process.env.VERCEL = '1';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-vercel');
      delete process.env.VERCEL;

      process.env.CF_PAGES = '1';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-cloudflare');
      delete process.env.CF_PAGES;

      process.env.NETLIFY = 'true';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-netlify');
      delete process.env.NETLIFY;

      process.env.DENO_DEPLOYMENT_ID = 'dep_abc123';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-deno');
      delete process.env.DENO_DEPLOYMENT_ID;

      process.env.BUN_RUNTIME = '1';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-bun');
    } finally {
      for (const [key, val] of Object.entries(savedEnv)) {
        if (val !== undefined) process.env[key] = val;
        else delete process.env[key];
      }
    }
  });
});
