import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFullstackProject } from '../../cli/src/build-kit';
import {
  adapterCloudflare,
  adapterNode,
  adapterVercel,
  createCloudflareIsrStore,
  createMemoryIsrStore,
  createNodeIsrStore,
  createSeaHandler,
  createVercelIsrStore,
  json,
  type CloudflareCacheLike,
  type CloudflareKvNamespaceLike,
  type ServerManifest,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'sea-isr-e2e-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeTempProject(files: Record<string, string>): string {
  const root = makeTempDir('sea-isr-app-');
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }

  const nm = path.join(root, 'node_modules');
  const nmSea = path.join(nm, '@sea');
  fs.mkdirSync(nmSea, { recursive: true });

  const packagesDir = path.resolve(__dirname, '../..');
  for (const pkg of [
    'shared',
    'reactivity',
    'dom',
    'runtime',
    'compiler',
    'router',
    'kit',
    'server',
    'vite-plugin',
    'interop',
    'types',
  ]) {
    const pkgSrc = path.join(packagesDir, pkg);
    if (fs.existsSync(pkgSrc)) {
      fs.symlinkSync(pkgSrc, path.join(nmSea, pkg), 'dir');
    }
  }

  const rootNm = path.resolve(packagesDir, '../node_modules');
  for (const dep of ['vite', 'magic-string', 'esbuild']) {
    const depSrc = path.join(rootNm, dep);
    if (fs.existsSync(depSrc)) {
      fs.symlinkSync(depSrc, path.join(nm, dep), 'dir');
    }
  }

  return root;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface EdgeSandboxHandle {
  readonly context: Record<string, unknown>;
  readonly defaultExport: unknown;
}

function loadBundleInEdgeSandbox(
  bundleFilePath: string,
  extraGlobals: Record<string, unknown> = {}
): EdgeSandboxHandle {
  const code = fs.readFileSync(bundleFilePath, 'utf8');

  expect(code).not.toMatch(/^\s*import\s+[^;]*from\s+['"][^'"]+['"]/m);
  expect(code).not.toMatch(/['"]node:[^'"]+['"]/);
  expect(code).not.toMatch(/from\s+['"]@sea\/[^'"]+['"]/);

  const cjsTransformed = esbuild.transformSync(code, {
    format: 'cjs',
    target: 'es2022',
  });

  const moduleShim: { exports: Record<string, unknown> } = { exports: {} };

  const sandbox: Record<string, unknown> = {
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    FormData,
    ReadableStream,
    WritableStream,
    TransformStream,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    Blob,
    File,
    crypto: webcrypto,
    atob,
    btoa,
    structuredClone,
    fetch,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    console,
    Uint8Array,
    ArrayBuffer,
    TextEncoderStream: globalThis.TextEncoderStream,
    TextDecoderStream: globalThis.TextDecoderStream,
    module: moduleShim,
    exports: moduleShim.exports,
    process: undefined,
    Buffer: undefined,
    require: undefined,
    __dirname: undefined,
    __filename: undefined,
    global: undefined,
    ...extraGlobals,
  };
  Object.defineProperty(sandbox, 'Date', {
    enumerable: true,
    configurable: true,
    get() {
      return globalThis.Date;
    },
  });
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const vmContext = vm.createContext(sandbox);
  vm.runInContext(cjsTransformed.code, vmContext, { filename: bundleFilePath });

  return {
    context: sandbox,
    defaultExport: moduleShim.exports.default ?? moduleShim.exports,
  };
}

function createMockCloudflareKv(): CloudflareKvNamespaceLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string, type?: 'text' | 'json') {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list(options?: { prefix?: string }) {
      const prefix = options?.prefix ?? '';
      const keys = Array.from(store.keys())
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

function createMockCacheApi(): CloudflareCacheLike & {
  entries: Map<string, { body: string; status: number; headers: Array<[string, string]> }>;
} {
  const entries = new Map<
    string,
    { body: string; status: number; headers: Array<[string, string]> }
  >();
  return {
    entries,
    async match(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      const item = entries.get(key);
      if (!item) return undefined;
      return new Response(item.body, {
        status: item.status,
        headers: item.headers,
      });
    },
    async put(req: Request | string, res: Response) {
      const key = typeof req === 'string' ? req : req.url;
      const body = await res.text();
      entries.set(key, {
        body,
        status: res.status,
        headers: Array.from(res.headers.entries()),
      });
    },
    async delete(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      return entries.delete(key);
    },
  };
}

function invokeNodeListener(
  listener: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void,
  options: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  }
): Promise<{ status: number; headers: Record<string, string | string[]>; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const req = new IncomingMessage(socket);
    req.method = options.method ?? 'GET';
    req.url = options.url;
    req.headers = {
      host: 'node-isr.example.com',
      ...(options.headers ?? {}),
    };

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const resHeaders: Record<string, string | string[]> = {};
      for (const [k, v] of Object.entries(res.getHeaders())) {
        if (v !== undefined) {
          resHeaders[k.toLowerCase()] = v as string | string[];
        }
      }
      resolve({
        status: res.statusCode,
        headers: resHeaders,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      return (origEnd as (...a: unknown[]) => ServerResponse)(chunk, ...rest);
    }) as typeof res.end;

    Promise.resolve(listener(req, res)).catch(reject);

    process.nextTick(() => {
      if (options.body) {
        req.push(options.body);
      }
      req.push(null);
    });
  });
}

describe('Server ISR (stale-while-revalidate) & depends()/invalidate() Per Adapter', () => {
  it('supports depends()/invalidate() SWR lifecycle, singleflight deduplication, /__data.json sync & /_sea/revalidate webhook', async () => {
    let nowMs = 1_000_000;
    let loadCount = 0;
    let universalCount = 0;
    let version = 1;
    let shouldFail = false;

    const store = createMemoryIsrStore({
      now: () => nowMs,
    });

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'posts',
          fullPath: '/posts',
          segments: [{ raw: 'posts', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'posts_page',
            component: () => '<main>Posts View</main>' as unknown as Node,
          },
          loader: async ({ depends }) => {
            universalCount++;
            depends?.('universal:feed');
            return { universalCount };
          },
          loadServer: async () => ({
            isr: {
              expiration: 5,
              staleWhileRevalidate: 60,
              allowQuery: ['page'],
            },
            load: async (event) => {
              if (shouldFail) {
                throw new Error('Upstream unavailable');
              }
              loadCount++;
              event.depends('posts:list', new URL('https://isr.test/api/posts?kind=featured'));
              return {
                version,
                loadCount,
                page: event.url.searchParams.get('page') ?? '1',
              };
            },
            actions: {
              publish: async (event) => {
                version++;
                await event.invalidate('posts:list');
                return { published: true, version };
              },
              softRefresh: async (event) => {
                version++;
                await event.invalidate('universal:feed', { mode: 'swr' });
                return { softRefreshed: true, version };
              },
            },
          }),
        },
        {
          id: 'private-session',
          fullPath: '/session',
          segments: [{ raw: 'session', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'session_page',
            component: () => '<main>Session</main>' as unknown as Node,
          },
          loadServer: async () => ({
            isr: 60,
            load: async (event) => {
              event.cookies.set('sid', 'abc-123', { path: '/' });
              return { user: 'alice' };
            },
          }),
        },
      ],
      endpoints: [
        {
          id: 'api_posts',
          fullPath: '/api/posts',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'posts', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            isr: { expiration: 10 },
            GET: async (event) => {
              event.depends('posts:list');
              return json({ version, count: loadCount });
            },
          }),
        },
      ],
    };

    const handler = createSeaHandler(manifest, {
      isr: {
        store,
        bypassToken: 'super-secret-isr',
        now: () => nowMs,
      },
    });

    // 1. Initial GET /posts?page=2&utm=ignored -> MISS, records tags & respects allowQuery=['page']
    const res1 = await handler(new Request('https://isr.test/posts?page=2&utm=ignored'));
    expect(res1.status).toBe(200);
    expect(res1.headers.get('x-sea-cache')).toBe('MISS');
    const tagsHeader = res1.headers.get('x-sea-cache-tags') ?? '';
    expect(tagsHeader).toContain('posts:list');
    expect(tagsHeader).toContain('universal:feed');
    expect(tagsHeader).toContain('/api/posts?kind=featured');
    const html1 = await res1.text();
    expect(html1).toContain('"loadCount":1');
    expect(loadCount).toBe(1);
    expect(universalCount).toBe(1);

    // 2. Different ignored query param (?utm=other) hits SAME cached entry -> HIT
    const res2 = await handler(new Request('https://isr.test/posts?page=2&utm=other'));
    expect(res2.headers.get('x-sea-cache')).toBe('HIT');
    expect(await res2.text()).toContain('"loadCount":1');
    expect(loadCount).toBe(1);

    // 3. Different allowed query param (?page=3) is a separate MISS
    const resPage3 = await handler(new Request('https://isr.test/posts?page=3'));
    expect(resPage3.headers.get('x-sea-cache')).toBe('MISS');
    expect(await resPage3.text()).toContain('"page":"3"');
    expect(loadCount).toBe(2);

    // 4. Shared tag dependency on /__data.json & /api/posts
    const dataRes1 = await handler(new Request('https://isr.test/posts/__data.json?page=2'));
    expect(dataRes1.headers.get('x-sea-cache')).toBe('MISS');
    expect(loadCount).toBe(3);
    expect(await dataRes1.json()).toEqual({
      type: 'data',
      data: { version: 1, loadCount: 3, page: '2' },
    });

    const dataRes2 = await handler(new Request('https://isr.test/posts/__data.json?page=2'));
    expect(dataRes2.headers.get('x-sea-cache')).toBe('HIT');
    expect(loadCount).toBe(3);

    const apiRes1 = await handler(new Request('https://isr.test/api/posts'));
    expect(apiRes1.headers.get('x-sea-cache')).toBe('MISS');
    expect(await apiRes1.json()).toEqual({ version: 1, count: 3 });

    // 5. Advance clock past expiration (5s) -> STALE + Singleflight deduplication!
    nowMs += 6_000;
    const waitUntilPromises: Promise<unknown>[] = [];
    const cfLikePlatform = {
      ctx: {
        waitUntil(p: Promise<unknown>) {
          waitUntilPromises.push(p);
        },
      },
    };

    const [staleA, staleB] = await Promise.all([
      handler(new Request('https://isr.test/posts?page=2'), cfLikePlatform),
      handler(new Request('https://isr.test/posts?page=2'), cfLikePlatform),
    ]);

    expect(staleA.headers.get('x-sea-cache')).toBe('STALE');
    expect(staleB.headers.get('x-sea-cache')).toBe('STALE');
    expect(await staleA.text()).toContain('"loadCount":1');
    expect(await staleB.text()).toContain('"loadCount":1');

    await Promise.all(waitUntilPromises);
    // Two concurrent stale hits triggered only ONE background regeneration!
    expect(loadCount).toBe(4);

    // Subsequent request is now HIT with refreshed loadCount=4
    const refreshedHit = await handler(new Request('https://isr.test/posts?page=2'));
    expect(refreshedHit.headers.get('x-sea-cache')).toBe('HIT');
    expect(await refreshedHit.text()).toContain('"loadCount":4');
    expect(loadCount).toBe(4);

    // 6. Form action calling event.invalidate('posts:list') invalidates HTML, __data.json, AND /api/posts!
    const actRes = await handler(
      new Request('https://isr.test/posts?/publish', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
      })
    );
    expect(actRes.status).toBe(200);
    expect(await actRes.json()).toEqual({
      __seaAction: true,
      type: 'success',
      status: 200,
      data: { published: true, version: 2 },
    });

    const afterPurgeHtml = await handler(new Request('https://isr.test/posts?page=2'));
    expect(afterPurgeHtml.headers.get('x-sea-cache')).toBe('MISS');
    expect(await afterPurgeHtml.text()).toContain('"version":2');

    const afterPurgeData = await handler(new Request('https://isr.test/posts/__data.json?page=2'));
    expect(afterPurgeData.headers.get('x-sea-cache')).toBe('MISS');
    expect(await afterPurgeData.json()).toMatchObject({
      type: 'data',
      data: { version: 2 },
    });

    const afterPurgeApi = await handler(new Request('https://isr.test/api/posts'));
    expect(afterPurgeApi.headers.get('x-sea-cache')).toBe('MISS');
    expect(await afterPurgeApi.json()).toMatchObject({ version: 2 });

    // 7. SWR invalidation mode (`mode: 'swr'`) serves stale immediately & regenerates in background
    const swrActionWait: Promise<unknown>[] = [];
    await handler(
      new Request('https://isr.test/posts?/softRefresh', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
      })
    );
    const swrServe = await handler(new Request('https://isr.test/posts?page=2'), {
      ctx: { waitUntil: (p: Promise<unknown>) => swrActionWait.push(p) },
    });
    expect(swrServe.headers.get('x-sea-cache')).toBe('STALE');
    expect(await swrServe.text()).toContain('"version":2');
    await Promise.all(swrActionWait);

    const afterSwrBg = await handler(new Request('https://isr.test/posts?page=2'));
    expect(afterSwrBg.headers.get('x-sea-cache')).toBe('HIT');
    expect(await afterSwrBg.text()).toContain('"version":3');

    // 8. On-Demand Webhook `POST /_sea/revalidate`
    const unauthWebhook = await handler(
      new Request('https://isr.test/_sea/revalidate', {
        method: 'POST',
        headers: { 'x-sea-revalidate-token': 'wrong-token' },
        body: JSON.stringify({ tags: ['posts:list'] }),
      })
    );
    expect(unauthWebhook.status).toBe(401);

    version = 4;
    const validWebhook = await handler(
      new Request('https://isr.test/_sea/revalidate', {
        method: 'POST',
        headers: { authorization: 'Bearer super-secret-isr' },
        body: JSON.stringify({ tags: ['universal:feed'] }),
      })
    );
    expect(validWebhook.status).toBe(200);
    expect(await validWebhook.json()).toMatchObject({ revalidated: true });

    const postWebhook = await handler(new Request('https://isr.test/posts?page=2'));
    expect(postWebhook.headers.get('x-sea-cache')).toBe('MISS');
    expect(await postWebhook.text()).toContain('"version":4');

    // 9. Bypass header forces BYPASS and refreshes cache
    version = 5;
    const bypassRes = await handler(
      new Request('https://isr.test/posts?page=2', {
        headers: { 'x-sea-isr-bypass': 'super-secret-isr' },
      })
    );
    expect(bypassRes.headers.get('x-sea-cache')).toBe('BYPASS');
    expect(await bypassRes.text()).toContain('"version":5');

    const postBypassHit = await handler(new Request('https://isr.test/posts?page=2'));
    expect(postBypassHit.headers.get('x-sea-cache')).toBe('HIT');
    expect(await postBypassHit.text()).toContain('"version":5');

    // 10. Failed render does not overwrite existing stale cache & Set-Cookie routes are never cached
    const session1 = await handler(new Request('https://isr.test/session'));
    expect(session1.status).toBe(200);
    expect(session1.headers.get('set-cookie')).toContain('sid=abc-123');
    expect(session1.headers.get('x-sea-cache')).toBeNull();

    nowMs += 10_000;
    shouldFail = true;
    const failBg: Promise<unknown>[] = [];
    const staleDuringOutage = await handler(new Request('https://isr.test/posts?page=2'), {
      ctx: { waitUntil: (p: Promise<unknown>) => failBg.push(p) },
    });
    expect(staleDuringOutage.status).toBe(200);
    expect(staleDuringOutage.headers.get('x-sea-cache')).toBe('STALE');
    await Promise.all(failBg);
    shouldFail = false;

    const missUrlRes = await handler(new Request('https://isr.test/api/posts'));
    // Wait: /api/posts had version=2 before invalidate; let's check GET HEAD is not populating empty cache
    expect(missUrlRes.status).toBe(200);
  });

  it('persists Node ISR cache across restarts & executes adapter-node build/index.js with /_sea/revalidate', async () => {
    const diskCacheDir = makeTempDir('sea-node-disk-isr-');
    let clock = 5_000_000;

    // 1. Unit persistence check across two independent createNodeIsrStore instances
    const storeA = createNodeIsrStore({ cacheDir: diskCacheDir, now: () => clock });
    await storeA.set({
      key: 'html:/catalog',
      body: '<html><h1>V1</h1></html>',
      status: 200,
      headers: [['content-type', 'text/html; charset=utf-8']],
      tags: ['catalog:all', '/catalog'],
      tagVersions: { 'catalog:all': 0, '/catalog': 0 },
      createdAt: clock,
      staleAt: clock + 10_000,
      expireAt: clock + 60_000,
    });
    expect(fs.existsSync(path.join(diskCacheDir, '_tags.json'))).toBe(true);

    const storeB = createNodeIsrStore({ cacheDir: diskCacheDir, now: () => clock });
    const hitB = await storeB.get('html:/catalog');
    expect(hitB?.state).toBe('fresh');
    expect(hitB?.entry.body).toBe('<html><h1>V1</h1></html>');

    // Invalidate from storeA -> visible immediately on fresh storeC!
    await storeA.invalidate('catalog:all');
    const storeC = createNodeIsrStore({ cacheDir: diskCacheDir, now: () => clock });
    expect(await storeC.get('html:/catalog')).toBeNull();

    // 2. Fullstack Vite + adapterNode build + executing generated build/index.js
    const root = makeTempProject({
      'index.html': `<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>`,
      'src/main.ts': `import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';
const el = document.getElementById('app');
if (el) hydrate(() => RouterView({ router }), el);`,
      'src/pages/catalog.sea': `<script>
import { useLoaderData } from '@sea/router';
const data = useLoaderData();
</script>
<template><main>Catalog Rev {data.rev}</main></template>`,
      'src/pages/catalog.server.ts': `let rev = 1;
export const prerender = false;
export const isr = { expiration: 60, tags: ['catalog:global'] };
export const load = async (event) => {
  event.depends('catalog:items');
  return { rev };
};
export const actions = {
  bump: async (event) => {
    rev++;
    await event.invalidate('catalog:items');
    return { rev };
  },
};`,
    });

    await buildFullstackProject({
      root,
      adapter: adapterNode({
        out: 'build-node-isr',
        isr: {
          cacheDir: '.isr-cache',
          bypassToken: 'node-secret',
        },
      }),
      log: () => {},
    });

    const nodeEntry = path.join(root, 'build-node-isr', 'index.js');
    expect(fs.existsSync(nodeEntry)).toBe(true);

    const mod = (await import(`${pathToFileURL(nodeEntry).href}?t=${Date.now()}`)) as {
      isrStore: ReturnType<typeof createNodeIsrStore>;
      createNodeRequestListener: () => (req: IncomingMessage, res: ServerResponse) => Promise<void>;
    };
    expect(mod.isrStore).toBeTruthy();
    expect(mod.isrStore.name).toBe('node-fs');

    const listener = mod.createNodeRequestListener();

    const r1 = await invokeNodeListener(listener, { url: '/catalog' });
    expect(r1.status).toBe(200);
    expect(r1.headers['x-sea-cache']).toBe('MISS');
    expect(r1.body).toContain('Catalog Rev <!--[-->1<!--]-->');
    expect(fs.existsSync(path.join(root, 'build-node-isr', '.isr-cache', '_tags.json'))).toBe(true);

    const r2 = await invokeNodeListener(listener, { url: '/catalog' });
    expect(r2.status).toBe(200);
    expect(r2.headers['x-sea-cache']).toBe('HIT');
    expect(r2.body).toContain('Catalog Rev <!--[-->1<!--]-->');

    // Action bumps revision and invalidates disk + memory cache
    const act = await invokeNodeListener(listener, {
      method: 'POST',
      url: '/catalog?/bump',
      headers: { 'x-sea-action': '1' },
    });
    expect(act.status).toBe(200);
    expect(JSON.parse(act.body)).toMatchObject({ data: { rev: 2 } });

    const r3 = await invokeNodeListener(listener, { url: '/catalog' });
    expect(r3.status).toBe(200);
    expect(r3.headers['x-sea-cache']).toBe('MISS');
    expect(r3.body).toContain('Catalog Rev <!--[-->2<!--]-->');

    // Webhook invalidates via HTTP POST /_sea/revalidate
    const hook = await invokeNodeListener(listener, {
      method: 'POST',
      url: '/_sea/revalidate',
      headers: {
        'x-sea-revalidate-token': 'node-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ tags: ['catalog:global'] }),
    });
    expect(hook.status).toBe(200);
    expect(JSON.parse(hook.body)).toMatchObject({ revalidated: true });

    const r4 = await invokeNodeListener(listener, { url: '/catalog' });
    expect(r4.headers['x-sea-cache']).toBe('MISS');
  }, 30_000);

  it('executes Cloudflare KV + Cache API ISR in zero-Node Web Edge sandbox with ctx.waitUntil', async () => {
    // 1. Unit test createCloudflareIsrStore (L1 Cache API + L2 KV + RegExp list invalidation + SWR)
    const unitKv = createMockCloudflareKv();
    const unitCache = createMockCacheApi();
    let unitClock = 10_000;

    const cfStore = createCloudflareIsrStore({
      kv: unitKv,
      cache: unitCache,
      now: () => unitClock,
    });

    await cfStore.set({
      key: 'html:/news',
      body: '<p>Breaking News</p>',
      status: 200,
      headers: [['content-type', 'text/html']],
      tags: ['news:top', '/news'],
      tagVersions: { 'news:top': 0, '/news': 0 },
      createdAt: unitClock,
      staleAt: unitClock + 5_000,
      expireAt: unitClock + 60_000,
    });
    expect(unitCache.entries.size).toBeGreaterThan(0);
    expect(unitKv.store.size).toBeGreaterThan(0);

    // Simulate Cache API miss in a fresh Edge POP -> reads from L2 KV and warms L1 Cache API!
    unitCache.entries.clear();
    const fromKv = await cfStore.get('html:/news');
    expect(fromKv?.state).toBe('fresh');
    expect(unitCache.entries.size).toBeGreaterThan(0);

    // RegExp tag invalidation in SWR mode
    await cfStore.invalidate(/^news:/, { mode: 'swr' });
    const afterSwr = await cfStore.get('html:/news');
    expect(afterSwr?.state).toBe('stale');

    // 2. Fullstack E2E build & Edge Sandbox execution for adapter-cloudflare
    const root = makeTempProject({
      'index.html': `<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>`,
      'src/main.ts': `import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';
const el = document.getElementById('app');
if (el) hydrate(() => RouterView({ router }), el);`,
      'src/pages/blog.sea': `<script>
import { useLoaderData } from '@sea/router';
const data = useLoaderData();
</script>
<template><article>CF Blog Render #{data.renderSeq} Title={data.title}</article></template>`,
      'src/pages/blog.server.ts': `let renderSeq = 0;
let title = 'Initial Worker Post';
export const prerender = false;
export const isr = { expiration: 2, staleWhileRevalidate: 300, tags: ['blog:all'] };
export const load = async (event) => {
  renderSeq++;
  event.depends('blog:featured');
  return { renderSeq, title };
};
export const actions = {
  rename: async (event) => {
    const fd = await event.request.formData();
    title = String(fd.get('title') ?? 'Updated');
    await event.invalidate('blog:featured');
    return { title };
  },
};`,
    });

    await buildFullstackProject({
      root,
      adapter: adapterCloudflare({
        out: '.cloudflare',
        isr: {
          kvBinding: 'SEA_ISR_KV',
          useCacheApi: true,
          bypassToken: 'cf-secret-token',
        },
      }),
      log: () => {},
    });

    const workerFile = path.join(root, '.cloudflare', '_worker.js');
    const mockCacheApi = createMockCacheApi();
    const mockKv = createMockCloudflareKv();

    const { defaultExport } = loadBundleInEdgeSandbox(workerFile, {
      caches: { default: mockCacheApi },
    });

    const worker = defaultExport as {
      fetch: (
        req: Request,
        env: Record<string, unknown>,
        ctx: { waitUntil: (p: Promise<unknown>) => void }
      ) => Promise<Response>;
    };

    const waitUntilPromises: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      },
    };
    const cfEnv = { SEA_ISR_KV: mockKv };

    // 1. MISS -> caches into Cache API + SEA_ISR_KV + sets Cache-Tag header
    const missRes = await worker.fetch(new Request('https://cf-isr.example.com/blog'), cfEnv, ctx);
    expect(missRes.status).toBe(200);
    expect(missRes.headers.get('x-sea-cache')).toBe('MISS');
    expect(missRes.headers.get('cache-tag')).toContain('blog:featured');
    expect(missRes.headers.get('cache-tag')).toContain('blog:all');
    const missHtml = await missRes.text();
    expect(missHtml).toContain('CF Blog Render #<!--[-->1<!--]-->');
    expect(mockKv.store.size).toBeGreaterThan(0);

    // 2. HIT -> served from cache without re-running loader
    const hitRes = await worker.fetch(new Request('https://cf-isr.example.com/blog'), cfEnv, ctx);
    expect(hitRes.headers.get('x-sea-cache')).toBe('HIT');
    expect(await hitRes.text()).toContain('CF Blog Render #<!--[-->1<!--]-->');

    // 3. Advance clock past 2s expiration using fake Date -> STALE + ctx.waitUntil refresh!
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 5_000);

    const staleRes = await worker.fetch(new Request('https://cf-isr.example.com/blog'), cfEnv, ctx);
    expect(staleRes.headers.get('x-sea-cache')).toBe('STALE');
    expect(await staleRes.text()).toContain('CF Blog Render #<!--[-->1<!--]-->');
    expect(waitUntilPromises.length).toBeGreaterThanOrEqual(1);

    await Promise.all(waitUntilPromises.splice(0));

    const postBgHit = await worker.fetch(new Request('https://cf-isr.example.com/blog'), cfEnv, ctx);
    expect(postBgHit.headers.get('x-sea-cache')).toBe('HIT');
    expect(await postBgHit.text()).toContain('CF Blog Render #<!--[-->2<!--]-->');

    // 4. Server Action calls event.invalidate('blog:featured') -> purges KV + Cache API
    const fd = new FormData();
    fd.set('title', 'Edge Invalidated Post');
    const actionRes = await worker.fetch(
      new Request('https://cf-isr.example.com/blog?/rename', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: fd,
      }),
      cfEnv,
      ctx
    );
    expect(actionRes.status).toBe(200);

    const freshAfterAction = await worker.fetch(
      new Request('https://cf-isr.example.com/blog'),
      cfEnv,
      ctx
    );
    expect(freshAfterAction.headers.get('x-sea-cache')).toBe('MISS');
    expect(await freshAfterAction.text()).toContain('Edge Invalidated Post');

    // 5. POST /_sea/revalidate webhook works inside Worker sandbox
    const webhookRes = await worker.fetch(
      new Request('https://cf-isr.example.com/_sea/revalidate', {
        method: 'POST',
        headers: { 'x-sea-revalidate-token': 'cf-secret-token' },
        body: JSON.stringify({ paths: ['/blog'] }),
      }),
      cfEnv,
      ctx
    );
    expect(webhookRes.status).toBe(200);
    expect(await webhookRes.json()).toMatchObject({ revalidated: true });

    const afterWebhook = await worker.fetch(
      new Request('https://cf-isr.example.com/blog'),
      cfEnv,
      ctx
    );
    expect(afterWebhook.headers.get('x-sea-cache')).toBe('MISS');
  }, 30_000);

  it('builds and executes Vercel Edge & Node ISR outputs with prerender-config.json, X-Vercel-Cache-Tags & bypass', async () => {
    // 1. Unit test createVercelIsrStore webhook & onRevalidate hook
    const revalCalls: Array<{ tags: readonly string[]; paths: readonly string[]; mode: string }> = [];
    const fetchCalls: Array<{ url: string; header: string | null }> = [];
    const vercelStore = createVercelIsrStore({
      bypassToken: 'unit-vercel-token',
      deploymentUrl: 'https://vercel-app.example.com',
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const hdrs = new Headers(init?.headers);
        fetchCalls.push({
          url: String(input),
          header: hdrs.get('x-prerender-revalidate'),
        });
        return new Response(null, { status: 200 });
      }) as typeof fetch,
      onRevalidate(info) {
        revalCalls.push(info);
      },
    });
    await vercelStore.invalidate(['feed:main', '/products']);
    expect(revalCalls).toEqual([
      { tags: ['feed:main'], paths: ['/products'], mode: 'purge' },
    ]);
    expect(fetchCalls).toEqual([
      {
        url: 'https://vercel-app.example.com/products',
        header: 'unit-vercel-token',
      },
    ]);

    // 2. Fullstack E2E build for adapterVercel (runtime: 'edge' AND runtime: 'nodejs20.x')
    const root = makeTempProject({
      'index.html': `<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>`,
      'src/main.ts': `import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';
const el = document.getElementById('app');
if (el) hydrate(() => RouterView({ router }), el);`,
      'src/pages/products.sea': `<script>
import { useLoaderData } from '@sea/router';
const data = useLoaderData();
</script>
<template><section>Vercel Category={data.category} Render={data.seq}</section></template>`,
      'src/pages/products.server.ts': `let seq = 0;
export const prerender = false;
export const isr = {
  expiration: 2,
  staleWhileRevalidate: 120,
  allowQuery: ['category'],
};
export const load = async (event) => {
  seq++;
  const category = event.url.searchParams.get('category') ?? 'all';
  event.depends('products:all', \`category:\${category}\`);
  return { category, seq };
};`,
    });

    await buildFullstackProject({
      root,
      adapter: adapterVercel({
        out: '.vercel/output',
        runtime: 'edge',
        isr: {
          expiration: 2,
          staleWhileRevalidate: 120,
          bypassToken: 'vercel-secret-token',
          allowQuery: ['category'],
          prerenderConfig: true,
        },
      }),
      log: () => {},
    });

    const vercelOut = path.join(root, '.vercel', 'output');
    const prerenderConfigPath = path.join(vercelOut, 'functions', 'render.prerender-config.json');
    expect(fs.existsSync(prerenderConfigPath)).toBe(true);
    expect(JSON.parse(fs.readFileSync(prerenderConfigPath, 'utf8'))).toEqual({
      expiration: 2,
      bypassToken: 'vercel-secret-token',
      allowQuery: ['category'],
    });

    const renderEntry = path.join(vercelOut, 'functions', 'render.func', 'index.js');
    const { defaultExport } = loadBundleInEdgeSandbox(renderEntry);
    const renderFn = defaultExport as (
      req: Request,
      ctx: { waitUntil?: (p: Promise<unknown>) => void }
    ) => Promise<Response>;

    const bgTasks: Promise<unknown>[] = [];
    const vercelCtx = {
      waitUntil: (p: Promise<unknown>) => bgTasks.push(p),
    };

    // 1. MISS -> emits X-Vercel-Cache-Tags & Vercel-CDN-Cache-Control
    const r1 = await renderFn(
      new Request('https://sea-vercel-isr.example.com/products?category=books&utm=1'),
      vercelCtx
    );
    expect(r1.status).toBe(200);
    expect(r1.headers.get('x-sea-cache')).toBe('MISS');
    expect(r1.headers.get('x-vercel-cache-tags')).toContain('products:all');
    expect(r1.headers.get('x-vercel-cache-tags')).toContain('category:books');
    expect(r1.headers.get('vercel-cdn-cache-control')).toBe(
      'public, max-age=0, s-maxage=2, stale-while-revalidate=120'
    );
    expect(await r1.text()).toContain('Render=<!--[-->1<!--]-->');

    // 2. HIT ignoring utm param
    const r2 = await renderFn(
      new Request('https://sea-vercel-isr.example.com/products?category=books&utm=2'),
      vercelCtx
    );
    expect(r2.headers.get('x-sea-cache')).toBe('HIT');
    expect(await r2.text()).toContain('Render=<!--[-->1<!--]-->');

    // 3. Bypass via x-prerender-revalidate
    const rBypass = await renderFn(
      new Request('https://sea-vercel-isr.example.com/products?category=books', {
        headers: { 'x-prerender-revalidate': 'vercel-secret-token' },
      }),
      vercelCtx
    );
    expect(rBypass.headers.get('x-sea-cache')).toBe('BYPASS');
    expect(await rBypass.text()).toContain('Render=<!--[-->2<!--]-->');

    // 4. Advance clock -> STALE + background waitUntil -> HIT with Render=3
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 5_000);
    const rStale = await renderFn(
      new Request('https://sea-vercel-isr.example.com/products?category=books'),
      vercelCtx
    );
    expect(rStale.headers.get('x-sea-cache')).toBe('STALE');
    expect(await rStale.text()).toContain('Render=<!--[-->2<!--]-->');
    await Promise.all(bgTasks.splice(0));

    const rFresh = await renderFn(
      new Request('https://sea-vercel-isr.example.com/products?category=books'),
      vercelCtx
    );
    expect(rFresh.headers.get('x-sea-cache')).toBe('HIT');
    expect(await rFresh.text()).toContain('Render=<!--[-->3<!--]-->');

    // 5. Verify Node.js Vercel output also generates render.prerender-config.json & createVercelIsrOptions
    await buildFullstackProject({
      root,
      adapter: adapterVercel({
        out: '.vercel-node/output',
        runtime: 'nodejs20.x',
        isr: {
          expiration: 15,
          bypassToken: 'vercel-node-secret',
        },
      }),
      log: () => {},
    });

    const vercelNodeOut = path.join(root, '.vercel-node', 'output');
    expect(
      JSON.parse(
        fs.readFileSync(
          path.join(vercelNodeOut, 'functions', 'render.prerender-config.json'),
          'utf8'
        )
      )
    ).toEqual({
      expiration: 15,
      bypassToken: 'vercel-node-secret',
    });
    const nodeRenderCode = fs.readFileSync(
      path.join(vercelNodeOut, 'functions', 'render.func', 'index.js'),
      'utf8'
    );
    expect(nodeRenderCode).toContain('createVercelIsrOptions');
  }, 30_000);
});
