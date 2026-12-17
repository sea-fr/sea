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

  it('cascades layout parent() data down the route hierarchy to leaf page loader', async () => {
    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'admin_settings',
          fullPath: '/admin/settings',
          segments: [
            { raw: 'admin', kind: 'static' },
            { raw: 'settings', kind: 'static' },
          ],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'settings_comp',
            component: () => '<h1>Admin Settings</h1>' as unknown as Node,
          },
          layoutServerChain: [
            {
              id: 'root_layout',
              load: async () => ({
                load: async () => ({
                  org: 'Acme Corp',
                  user: { id: 42, name: 'Alice', role: 'admin' },
                }),
              }),
            },
            {
              id: 'admin_layout',
              load: async () => ({
                load: async ({ parent }) => {
                  const p = (await parent()) as { org: string; user: { name: string } };
                  return {
                    section: 'Admin Panel',
                    inheritedOrg: p.org,
                  };
                },
              }),
            },
          ],
          loadServer: async () => ({
            load: async ({ parent }) => {
              const p = (await parent()) as {
                org: string;
                user: { name: string; role: string };
                section: string;
                inheritedOrg: string;
              };
              return {
                title: `${p.section} - ${p.user.name}`,
                canManage: p.user.role === 'admin',
                verifiedOrg: p.inheritedOrg,
              };
            },
          }),
        },
      ],
      endpoints: [],
    };

    const handler = createSeaHandler(manifest);

    // Request data endpoint __data.json
    const dataReq = new Request('http://localhost/admin/settings/__data.json', {
      headers: {
        'x-sea-data': '1',
        Accept: 'application/json',
      },
    });
    const dataRes = await handler(dataReq);
    expect(dataRes.status).toBe(200);
    const dataBody = await dataRes.json();
    expect(dataBody.data).toEqual({
      org: 'Acme Corp',
      user: { id: 42, name: 'Alice', role: 'admin' },
      section: 'Admin Panel',
      inheritedOrg: 'Acme Corp',
      title: 'Admin Panel - Alice',
      canManage: true,
      verifiedOrg: 'Acme Corp',
    });

    // Request full SSR HTML document verifying useParentData() works inside component render
    const { useParentData } = await import('../src/index');
    const ssrManifest: ServerManifest = {
      ...manifest,
      routes: [
        {
          ...manifest.routes[0]!,
          component: {
            kind: 'sync',
            id: 'settings_ssr_comp',
            component: () => {
              const data = useParentData<{ org: string; user: { name: string }; title: string }>();
              return `<main data-org="${data.org}"><h1>${data.title}</h1><p>${data.user.name}</p></main>` as unknown as Node;
            },
          },
        },
      ],
    };
    const ssrHandler = createSeaHandler(ssrManifest);
    const htmlRes = await ssrHandler(new Request('http://localhost/admin/settings'));
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('data-org="Acme Corp"');
    expect(html).toContain('<h1>Admin Panel - Alice</h1>');
    expect(html).toContain('<p>Alice</p>');
  });

  it('runs independent parent and child loaders concurrently, while awaiting parent() short-circuits on parent redirect', async () => {
    const timeline: string[] = [];
    let childDbRanAfterRedirect = false;

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'parallel_route',
          fullPath: '/parallel',
          segments: [{ raw: 'parallel', kind: 'static' }],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'parallel_comp',
            component: () => '<p>Parallel</p>' as unknown as Node,
          },
          layoutServerChain: [
            {
              id: 'root_parallel',
              load: async () => ({
                load: async () => {
                  timeline.push('layout:start');
                  await new Promise((r) => setTimeout(r, 25));
                  timeline.push('layout:end');
                  return { tenant: 'SeaCloud' };
                },
              }),
            },
          ],
          loadServer: async () => ({
            load: async () => {
              // Child does NOT await parent(), so it starts immediately without waterfall
              timeline.push('page:start');
              await new Promise((r) => setTimeout(r, 5));
              timeline.push('page:end');
              return { items: [1, 2, 3] };
            },
          }),
        },
        {
          id: 'guarded_route',
          fullPath: '/protected',
          segments: [{ raw: 'protected', kind: 'static' }],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'protected_comp',
            component: () => '<p>Secret</p>' as unknown as Node,
          },
          layoutServerChain: [
            {
              id: 'auth_layout',
              load: async () => ({
                load: async () => {
                  redirect(302, '/login');
                },
              }),
            },
          ],
          loadServer: async () => ({
            load: async ({ parent }) => {
              await parent();
              childDbRanAfterRedirect = true;
              return { secret: 'classified' };
            },
          }),
        },
      ],
      endpoints: [],
    };

    const handler = createSeaHandler(manifest);

    // 1. Verify non-waterfall concurrency when child skips parent()
    const parallelRes = await handler(new Request('http://localhost/parallel/__data.json'));
    expect(parallelRes.status).toBe(200);
    expect(await parallelRes.json()).toEqual({
      type: 'data',
      data: { tenant: 'SeaCloud', items: [1, 2, 3] },
    });
    expect(timeline.indexOf('page:start')).toBeLessThan(timeline.indexOf('layout:end'));

    // 2. Verify awaiting parent() skips child work when parent throws redirect()
    const protectedRes = await handler(new Request('http://localhost/protected'));
    expect(protectedRes.status).toBe(302);
    expect(protectedRes.headers.get('location')).toBe('/login');
    expect(childDbRanAfterRedirect).toBe(false);
  });

  it('runs server init once, forwards headers via handleFetch, formats unhandled errors via handleError, and enforces paramMatchers', async () => {
    let initCount = 0;
    const errorReports: Array<{ status: number; path: string }> = [];

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      paramMatchers: {
        int: /^\d+$/,
        orderCode: (val) => /^ORD-\d+$/.test(val),
      },
      routes: [
        {
          id: 'order_by_code',
          fullPath: '/orders/:code=orderCode',
          segments: [
            { raw: 'orders', kind: 'static' },
            { raw: ':code=orderCode', kind: 'dynamic', name: 'code', matcher: 'orderCode' },
          ],
          score: 4000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: { kind: 'sync', id: 'order_comp', component: () => '<p>Order</p>' as unknown as Node },
          loadServer: async () => ({
            load: async (event) => {
              const apiRes = await event.fetch('/api/downstream');
              const payload = await apiRes.json();
              return {
                order: event.params.code,
                downstreamAuth: payload.authHeader,
              };
            },
          }),
        },
        {
          id: 'crash_route',
          fullPath: '/crash',
          segments: [{ raw: 'crash', kind: 'static' }],
          score: 5000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: { kind: 'sync', id: 'crash_comp', component: () => '<p>Crash</p>' as unknown as Node },
          loadServer: async () => ({
            load: async () => {
              throw new Error('Database connection string leaked');
            },
          }),
        },
      ],
      endpoints: [
        {
          id: 'downstream_api',
          fullPath: '/api/downstream',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'downstream', kind: 'static' },
          ],
          score: 10000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            GET: async (event) =>
              json({ authHeader: event.request.headers.get('authorization') ?? null }),
          }),
        },
      ],
      loadHooksServer: async () => ({
        init: async () => {
          initCount++;
        },
        handle: async ({ event, resolve }) => {
          event.locals.reqTrace = 'trace-123';
          const res = await resolve(event);
          res.headers.set('x-sea-hooks', 'active');
          return res;
        },
        handleFetch: ({ event, request, fetch: f }) => {
          const next = new Request(request, {
            headers: new Headers([
              ...Array.from(request.headers.entries()),
              ['authorization', `Bearer ${String(event.locals.reqTrace)}`],
            ]),
          });
          return f(next);
        },
        handleError: ({ error, event, status }) => {
          errorReports.push({ status, path: event.url.pathname });
          return {
            message: 'Safe server error',
            errorId: `ERR-${status}`,
            origHidden: error instanceof Error && error.message.includes('leaked'),
          };
        },
      }),
    };

    const handler = createSeaHandler(manifest);

    // 1. Valid paramMatcher + init() + handle() + handleFetch() forwarding
    const okRes = await handler(new Request('http://localhost/orders/ORD-777/__data.json'));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('x-sea-hooks')).toBe('active');
    expect(await okRes.json()).toEqual({
      type: 'data',
      data: {
        order: 'ORD-777',
        downstreamAuth: 'Bearer trace-123',
      },
    });

    // 2. Non-matching param yields 404 (on __data.json)
    const badParamRes = await handler(new Request('http://localhost/orders/invalid/__data.json'));
    expect(badParamRes.status).toBe(404);

    // 3. Unhandled loader error invokes handleError() cleanly without exposing internal stack
    const errRes = await handler(new Request('http://localhost/crash/__data.json'));
    expect(errRes.status).toBe(500);
    expect(await errRes.json()).toEqual({
      type: 'error',
      status: 500,
      error: {
        message: 'Safe server error',
        errorId: 'ERR-500',
        origHidden: true,
      },
    });
    expect(errorReports).toEqual([{ status: 500, path: '/crash/__data.json' }]);

    // init() executed exactly once across all handled requests
    expect(initCount).toBe(1);
  });

  it('streams deferred loader promises out-of-order via __SEA_DEFER_BUS__, respects stream/hydration route exports, islandScripts, and HEAD', async () => {
    const { ssrAwait } = await import('@sea/server');
    const { ssrIsland } = await import('@sea/server/islands');
    const { readHydrationState } = await import('@sea/router');

    const fastPromise = new Promise<{ users: number }>((r) =>
      setTimeout(() => r({ users: 128 }), 5)
    );
    const slowPromise = new Promise<{ revenue: number }>((r) =>
      setTimeout(() => r({ revenue: 9900 }), 40)
    );
    const failedPromise = new Promise<string>((_, rej) =>
      setTimeout(() => rej(new Error('Metrics offline')), 12)
    );

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'analytics_stream',
          fullPath: '/analytics',
          segments: [{ raw: 'analytics', kind: 'static' }],
          score: 1000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: { title: 'Analytics Dashboard' },
          component: {
            kind: 'sync',
            id: 'analytics_comp',
            component: ((props: { data?: Record<string, unknown> }) => {
              const slow = (props.data?.slowFeed ?? slowPromise) as Promise<{ revenue: number }>;
              const islandHtml = ssrIsland(
                'RevenueChart',
                () => '<canvas data-chart="1"></canvas>',
                { currency: 'IDR' },
                { strategy: 'interaction', priority: 'high' }
              );
              const streamedSection = ssrAwait(slow, {
                pending: () => '<p class="sk">Loading feed...</p>',
                then: (val) => `<p class="feed">Rev:${val.revenue}</p>`,
              });
              return `<main>${islandHtml}${streamedSection}</main>`;
            }) as unknown as (props: Record<string, unknown>) => Node,
          },
          loadServer: async () => ({
            hydration: 'selective',
            stream: {
              enabled: true,
              timeoutMs: 500,
              timeoutBehavior: 'boundary-fallback',
            },
            load: async () => ({
              title: 'Live Metrics',
              fastMetric: fastPromise,
              nested: {
                slowFeed: slowPromise,
                failedFeed: failedPromise,
              },
            }),
          }),
        },
        {
          id: 'buffered_page',
          fullPath: '/buffered',
          segments: [{ raw: 'buffered', kind: 'static' }],
          score: 1000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: { title: 'Buffered Route' },
          component: {
            kind: 'sync',
            id: 'buffered_comp',
            component: (() => {
              const p = new Promise<string>((r) => setTimeout(() => r('Done Buffered'), 10));
              return `<div>${ssrAwait(p, {
                pending: () => '<span>Wait...</span>',
                then: (v) => `<strong>${v}</strong>`,
              })}</div>` as unknown as Node;
            }) as unknown as () => Node,
          },
          loadServer: async () => ({
            stream: false,
            load: async () => ({ mode: 'buffered' }),
          }),
        },
      ],
      endpoints: [],
    };

    const shellEvents: string[] = [];
    const handler = createSeaHandler(manifest, {
      clientScript: '/assets/app.js',
      islandScripts: {
        RevenueChart: '/assets/revenue-chart.js',
      },
      onShellReady: () => shellEvents.push('shell'),
      onAllReady: () => shellEvents.push('all'),
    });

    // 1. Streaming route with selective hydration & deferred loader promises
    const res = await handler(new Request('http://localhost/analytics'));
    expect(res.status).toBe(200);
    expect(res.body).not.toBeNull();

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    const rest = decoder.decode();
    if (rest) chunks.push(rest);
    const html = chunks.join('');

    expect(shellEvents).toEqual(['shell', 'all']);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(html).toContain('<link rel="modulepreload" href="/assets/revenue-chart.js" />');
    expect(html).toContain('id="app" data-sea-hydration="selective"');
    expect(html).toContain('<script type="application/json" id="__SEA_ISLANDS__">');
    expect(html).toContain('"name":"RevenueChart"');
    expect(html).toContain('window.__SEA_DEFER_BUS__');
    expect(html).toContain('"__seaDefer"');
    expect(html).toContain('Rev:9900');

    // Out-of-order check: fastMetric resolution script appears before slowFeed resolution script
    const fastResolveIdx = html.indexOf('{"users":128}');
    const slowResolveIdx = html.indexOf('{"revenue":9900}');
    expect(fastResolveIdx).toBeGreaterThan(-1);
    expect(slowResolveIdx).toBeGreaterThan(-1);
    expect(fastResolveIdx).toBeLessThan(slowResolveIdx);

    // Execute inline <script> chunks against a simulated window object to verify readHydrationState() revival
    const fakeWindow: Record<string, unknown> = {};
    const scriptMatches = html.matchAll(/<script(?:\s+nonce="[^"]*")?>([\s\S]*?)<\/script>/g);
    for (const m of scriptMatches) {
      const code = m[1] ?? '';
      if (!code.trim() || code.includes('window.__SEA_SWAP__')) continue;
      new Function('window', code)(fakeWindow);
    }

    const hydratedState = readHydrationState(fakeWindow as unknown as Window);
    expect(hydratedState).toBeDefined();
    const hData = hydratedState!.data as {
      title: string;
      fastMetric: Promise<{ users: number }>;
      nested: {
        slowFeed: Promise<{ revenue: number }>;
        failedFeed: Promise<unknown>;
      };
    };
    expect(hData.title).toBe('Live Metrics');
    await expect(hData.fastMetric).resolves.toEqual({ users: 128 });
    await expect(hData.nested.slowFeed).resolves.toEqual({ revenue: 9900 });
    await expect(hData.nested.failedFeed).rejects.toMatchObject({ message: 'Metrics offline' });

    // 2. Buffered route (`export const stream = false`) returns complete HTML cleanly
    const bufferedRes = await handler(new Request('http://localhost/buffered'));
    expect(bufferedRes.status).toBe(200);
    const bufferedHtml = await bufferedRes.text();
    expect(bufferedHtml).toContain('Done Buffered');

    // 3. HEAD request returns headers with empty body cleanly without leaking router state
    const headRes = await handler(new Request('http://localhost/analytics', { method: 'HEAD' }));
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('content-type')).toContain('text/html');
    expect(await headRes.text()).toBe('');
  });
});


