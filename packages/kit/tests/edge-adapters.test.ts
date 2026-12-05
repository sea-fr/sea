import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFullstackProject } from '../../cli/src/build-kit';
import {
  adapterBun,
  adapterCloudflare,
  adapterDeno,
  adapterNetlify,
  adapterVercel,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempProject(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-edge-e2e-'));
  tempDirs.push(root);

  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }

  // Symlink workspace @sea/* packages and vite so full Vite client + SSR builds resolve in temp dir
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
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface EdgeSandboxHandle {
  readonly context: Record<string, unknown>;
  readonly defaultExport: unknown;
}

/**
 * Validates that a pre-bundled Edge artifact contains zero ES import/require statements
 * or `node:*` / `@sea/*` references, then executes it in an isolated Web Edge VM context
 * with `process`, `Buffer`, `require`, `module`, `__dirname`, `__filename` all `undefined`.
 */
function loadBundleInEdgeSandbox(
  bundleFilePath: string,
  extraGlobals: Record<string, unknown> = {}
): EdgeSandboxHandle {
  const code = fs.readFileSync(bundleFilePath, 'utf8');

  // Verify self-contained bundle: zero external import/export-from statements & zero node: built-ins
  expect(code).not.toMatch(/^\s*import\s+[^;]*from\s+['"][^'"]+['"]/m);
  expect(code).not.toMatch(/['"]node:[^'"]+['"]/);
  expect(code).not.toMatch(/from\s+['"]@sea\/[^'"]+['"]/);

  const cjsTransformed = esbuild.transformSync(code, {
    format: 'cjs',
    target: 'es2022',
  });

  const moduleShim: { exports: Record<string, unknown> } = { exports: {} };

  const sandbox: Record<string, unknown> = {
    // Web Standard Edge APIs only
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
    // Module wrapper for transformed CJS output (no Node `require`)
    module: moduleShim,
    exports: moduleShim.exports,
    // Explicitly strip Node-only globals
    process: undefined,
    Buffer: undefined,
    require: undefined,
    __dirname: undefined,
    __filename: undefined,
    global: undefined,
    ...extraGlobals,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const vmContext = vm.createContext(sandbox);
  vm.runInContext(cjsTransformed.code, vmContext, { filename: bundleFilePath });

  return {
    context: sandbox,
    defaultExport: moduleShim.exports.default ?? moduleShim.exports,
  };
}

function createEdgeSampleAppFiles(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'index.html': `<!doctype html>
<html>
<head></head>
<body>
  <div id="app"></div>
  <script type="module" src="/src/main.ts"></script>
</body>
</html>`,
    'src/main.ts': `import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';
const el = document.getElementById('app');
if (el) hydrate(() => RouterView({ router }), el);
`,
    'src/middleware.ts': `import { env as privateEnv } from '@sea/env/dynamic/private';
import type { EdgeMiddleware } from '@sea/kit/edge';

export const config = {
  matcher: ['/', '/api/:path*', '/todos', '/blocked'],
};

export const middleware: EdgeMiddleware = async (request, context, next) => {
  const url = new URL(request.url);
  if (url.pathname === '/blocked') {
    return new Response(
      JSON.stringify({ blocked: true, reason: privateEnv.BLOCK_REASON ?? 'forbidden' }),
      {
        status: 401,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );
  }

  if (typeof context.ctx?.waitUntil === 'function') {
    context.ctx.waitUntil(Promise.resolve('edge-audit-ok'));
  }

  const res = await next();
  const headers = new Headers(res.headers);
  headers.set('x-edge-middleware', context.runtime);
  headers.set('x-mw-count', String(Number(headers.get('x-mw-count') ?? '0') + 1));
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
};
`,
    'src/pages/index.sea': `<script>
import { useLoaderData } from '@sea/router';
const data = useLoaderData();
</script>
<template>
  <main data-site={data.siteName}>
    <h1>Edge App: {data.siteName}</h1>
    {#await data.deferredMetrics}
      <p class="pending">Streaming pending metrics...</p>
    {:then metrics}
      <section class="resolved">Secret={metrics.secret} Region={metrics.region}</section>
    {:catch err}
      <p class="err">{err.message}</p>
    {/await}
  </main>
</template>`,
    'src/pages/index.server.ts': `import { env as privateEnv } from '@sea/env/dynamic/private';
import { env as publicEnv } from '@sea/env/dynamic/public';

export const prerender = false;

export const load = async () => {
  const siteName = publicEnv.PUBLIC_SITE_NAME ?? 'fallback-site';
  const deferredMetrics = new Promise((resolve) => {
    setTimeout(() => {
      // Read dynamic env lazily INSIDE deferred promise while streaming response is still active
      resolve({
        secret: privateEnv.EDGE_API_KEY ?? 'missing-secret',
        region: publicEnv.PUBLIC_REGION ?? 'missing-region',
      });
    }, 25);
  });

  return {
    siteName,
    deferredMetrics,
  };
};
`,
    'src/pages/todos.sea': `<script>
import { useLoaderData } from '@sea/router';
const data = useLoaderData();
</script>
<template><section>Todos ({data.count})</section></template>`,
    'src/pages/todos.server.ts': `import { env as privateEnv } from '@sea/env/dynamic/private';
import { fail } from '@sea/kit/edge';

export const prerender = false;

export const load = async () => ({
  count: 2,
});

export const actions = {
  add: async (event) => {
    const fd = await event.request.formData();
    const title = fd.get('title');
    if (!title) return fail(400, { message: 'Missing title' });
    return {
      saved: true,
      title,
      tenant: privateEnv.EDGE_TENANT ?? 'default',
    };
  },
};
`,
    'src/pages/api/edge.ts': `import { env as privateEnv } from '@sea/env/dynamic/private';
import { env as publicEnv } from '@sea/env/dynamic/public';

export const GET = async () => {
  return new Response(
    JSON.stringify({
      ok: true,
      publicSite: publicEnv.PUBLIC_SITE_NAME ?? null,
      hasSecret: privateEnv.EDGE_API_KEY ?? null,
      leakedIntoPublic: (publicEnv as Record<string, unknown>).EDGE_API_KEY ?? null,
    }),
    {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    }
  );
};
`,
    ...extra,
  };
}

describe('E2E Edge Adapters (Cloudflare & Vercel Edge): Pre-bundling, Middleware, Streaming SSR & Dynamic Env', () => {
  it('builds and executes adapter-cloudflare pre-bundled _worker.js in a zero-Node Web Edge sandbox', async () => {
    const root = makeTempProject(createEdgeSampleAppFiles());

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterCloudflare({ out: '.cloudflare' }),
      log: () => {},
    });

    expect(buildRes.adapterName).toBe('@sea/kit/adapter-cloudflare');

    const cfOutDir = path.join(root, '.cloudflare');
    const workerFile = path.join(cfOutDir, '_worker.js');
    expect(fs.existsSync(workerFile)).toBe(true);
    expect(fs.existsSync(path.join(cfOutDir, '_routes.json'))).toBe(true);
    // Bundled worker should not leak unbundled raw _server folder into Pages static directory
    expect(fs.existsSync(path.join(cfOutDir, '_server'))).toBe(false);

    const { context, defaultExport } = loadBundleInEdgeSandbox(workerFile);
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

    // 1. Streaming SSR + progressive chunks + lazy dynamic env resolution inside <Await>
    const cfEnvAlpha = {
      EDGE_API_KEY: 'secret_cf_alpha',
      PUBLIC_SITE_NAME: 'Cloudflare Alpha',
      PUBLIC_REGION: 'wnam',
      EDGE_TENANT: 'acme-cf',
      BLOCK_REASON: 'cf-denied',
    };

    const streamRes = await worker.fetch(
      new Request('https://cf-edge.example.com/'),
      cfEnvAlpha,
      ctx
    );

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('x-edge-middleware')).toBe('cloudflare');
    expect(streamRes.headers.get('x-mw-count')).toBe('1');
    expect(waitUntilPromises.length).toBe(1);

    const reader = streamRes.body!.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail) chunks.push(tail);

    // Must stream multiple chunks: head chunk, immediate shell chunk, and delayed <Await> resolution chunk
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    const earlyShell = (chunks[0] ?? '') + (chunks[1] ?? '');
    expect(earlyShell).toContain('<main data-site="Cloudflare Alpha">');
    expect(earlyShell).toContain('Edge App:');
    expect(earlyShell).toContain('Streaming pending metrics...');
    expect(earlyShell).not.toContain('Secret=secret_cf_alpha');

    const fullHtml = chunks.join('');
    expect(fullHtml).toContain('<template id="sea-chunk-d1">');
    expect(fullHtml).toContain('Secret=<!--[-->secret_cf_alpha<!--]-->');
    expect(fullHtml).toContain('Region=<!--[-->wnam<!--]-->');
    expect(fullHtml).toContain('<script type="module" src="/assets/');

    // Ensure dynamic env did not leak onto sandbox globalThis after stream completed
    expect(context.__SEA_DYNAMIC_ENV__).toBeUndefined();

    // 2. Per-request dynamic env isolation with different env bindings on second request
    const apiResBeta = await worker.fetch(
      new Request('https://cf-edge.example.com/api/edge'),
      {
        EDGE_API_KEY: 'secret_cf_beta',
        PUBLIC_SITE_NAME: 'Cloudflare Beta',
      },
      ctx
    );
    expect(apiResBeta.status).toBe(200);
    expect(await apiResBeta.json()).toEqual({
      ok: true,
      publicSite: 'Cloudflare Beta',
      hasSecret: 'secret_cf_beta',
      leakedIntoPublic: null,
    });

    // 3. Edge middleware intercepts /blocked with dynamic env reason
    const blockedRes = await worker.fetch(
      new Request('https://cf-edge.example.com/blocked'),
      cfEnvAlpha,
      ctx
    );
    expect(blockedRes.status).toBe(401);
    expect(await blockedRes.json()).toEqual({
      blocked: true,
      reason: 'cf-denied',
    });

    // 4. Form action reads dynamic env inside Edge sandbox
    const fd = new FormData();
    fd.set('title', 'Deploy to Workers');
    const actionRes = await worker.fetch(
      new Request('https://cf-edge.example.com/todos?/add', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: fd,
      }),
      cfEnvAlpha,
      ctx
    );
    expect(actionRes.status).toBe(200);
    expect(await actionRes.json()).toEqual({
      __seaAction: true,
      type: 'success',
      status: 200,
      data: {
        saved: true,
        title: 'Deploy to Workers',
        tenant: 'acme-cf',
      },
    });

    // 5. ASSETS.fetch pass-through for built /assets/*
    let assetFetchedPath = '';
    const assetRes = await worker.fetch(
      new Request('https://cf-edge.example.com/assets/main.js'),
      {
        ...cfEnvAlpha,
        ASSETS: {
          fetch: async (req: Request) => {
            assetFetchedPath = new URL(req.url).pathname;
            return new Response('/* static cf asset */', {
              status: 200,
              headers: { 'content-type': 'application/javascript' },
            });
          },
        },
      },
      ctx
    );
    expect(assetFetchedPath).toBe('/assets/main.js');
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toBe('/* static cf asset */');
  }, 30_000);

  it('builds and executes adapter-vercel (runtime: edge) pre-bundled render.func & _middleware.func in a zero-Node Web Edge sandbox', async () => {
    const root = makeTempProject(createEdgeSampleAppFiles());

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterVercel({ out: '.vercel/output', runtime: 'edge', regions: ['sin1'] }),
      log: () => {},
    });

    expect(buildRes.adapterName).toBe('@sea/kit/adapter-vercel');

    const vercelOut = path.join(root, '.vercel/output');
    const renderEntry = path.join(vercelOut, 'functions', 'render.func', 'index.js');
    const mwEntry = path.join(vercelOut, 'functions', '_middleware.func', 'index.js');
    const outputConfigPath = path.join(vercelOut, 'config.json');

    expect(fs.existsSync(renderEntry)).toBe(true);
    expect(fs.existsSync(mwEntry)).toBe(true);
    expect(fs.existsSync(outputConfigPath)).toBe(true);

    const outputConfig = JSON.parse(fs.readFileSync(outputConfigPath, 'utf8'));
    expect(outputConfig.version).toBe(3);
    expect(outputConfig.routes[0]).toMatchObject({
      src: '/.*',
      middlewarePath: '_middleware',
      continue: true,
    });

    const renderVc = JSON.parse(
      fs.readFileSync(
        path.join(vercelOut, 'functions', 'render.func', '.vc-config.json'),
        'utf8'
      )
    );
    expect(renderVc).toEqual({
      runtime: 'edge',
      entrypoint: 'index.js',
      regions: ['sin1'],
    });

    const mwVc = JSON.parse(
      fs.readFileSync(
        path.join(vercelOut, 'functions', '_middleware.func', '.vc-config.json'),
        'utf8'
      )
    );
    expect(mwVc).toEqual({
      runtime: 'edge',
      entrypoint: 'index.js',
      regions: ['sin1'],
    });

    const mwSandbox = loadBundleInEdgeSandbox(mwEntry);
    const renderSandbox = loadBundleInEdgeSandbox(renderEntry);

    const mwFn = mwSandbox.defaultExport as (
      req: Request,
      ctx: { env?: Record<string, unknown>; waitUntil?: (p: Promise<unknown>) => void }
    ) => Promise<Response>;

    const renderFn = renderSandbox.defaultExport as (
      req: Request,
      ctx: { env?: Record<string, unknown>; waitUntil?: (p: Promise<unknown>) => void }
    ) => Promise<Response>;

    const vercelEnv = {
      EDGE_API_KEY: 'secret_vercel_edge_1',
      PUBLIC_SITE_NAME: 'Vercel Edge Global',
      PUBLIC_REGION: 'sin1',
      EDGE_TENANT: 'acme-vercel',
      BLOCK_REASON: 'vercel-blocked',
    };

    const bgTasks: Promise<unknown>[] = [];
    const vercelCtx = {
      env: vercelEnv,
      waitUntil: (p: Promise<unknown>) => {
        bgTasks.push(p);
      },
    };

    // Simulate Vercel Edge pipeline: _middleware.func -> render.func without double middleware execution
    const dispatchThroughVercelPipeline = async (req: Request): Promise<Response> => {
      const mwRes = await mwFn(req, vercelCtx);
      if (mwRes.headers.get('x-middleware-next') !== '1') {
        return mwRes;
      }

      const forwardedHeaders = new Headers(req.headers);
      const overrideList = (mwRes.headers.get('x-middleware-override-headers') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const hName of overrideList) {
        const val = mwRes.headers.get(`x-middleware-request-${hName}`);
        if (val !== null) forwardedHeaders.set(hName, val);
      }

      const downstreamReq = new Request(req.url, {
        method: req.method,
        headers: forwardedHeaders,
        body: req.method !== 'GET' && req.method !== 'HEAD' ? req.body : undefined,
      });

      const appRes = await renderFn(downstreamReq, vercelCtx);
      const mergedHeaders = new Headers(appRes.headers);
      mwRes.headers.forEach((val, key) => {
        if (!key.startsWith('x-middleware-')) {
          mergedHeaders.set(key, val);
        }
      });

      return new Response(appRes.body, {
        status: appRes.status,
        statusText: appRes.statusText,
        headers: mergedHeaders,
      });
    };

    // 1. Pipelined streaming SSR request (middleware runs ONCE, streaming chunk resolves lazily)
    const homeRes = await dispatchThroughVercelPipeline(
      new Request('https://sea-vercel.example.com/')
    );
    expect(homeRes.status).toBe(200);
    expect(homeRes.headers.get('x-edge-middleware')).toBe('vercel-edge');
    expect(homeRes.headers.get('x-mw-count')).toBe('1');
    expect(bgTasks.length).toBe(1);

    const reader = homeRes.body!.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    const tail = decoder.decode();
    if (tail) chunks.push(tail);

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    const earlyShell = (chunks[0] ?? '') + (chunks[1] ?? '');
    expect(earlyShell).toContain('<main data-site="Vercel Edge Global">');
    expect(earlyShell).toContain('Edge App:');
    expect(earlyShell).toContain('Streaming pending metrics...');
    expect(earlyShell).not.toContain('Secret=secret_vercel_edge_1');

    const combinedHtml = chunks.join('');
    expect(combinedHtml).toContain('<template id="sea-chunk-d1">');
    expect(combinedHtml).toContain('Secret=<!--[-->secret_vercel_edge_1<!--]-->');
    expect(combinedHtml).toContain('Region=<!--[-->sin1<!--]-->');
    expect(combinedHtml).toContain('<script type="module" src="/assets/');
    expect(renderSandbox.context.__SEA_DYNAMIC_ENV__).toBeUndefined();
    expect(mwSandbox.context.__SEA_DYNAMIC_ENV__).toBeUndefined();

    // 2. Blocked path short-circuited inside _middleware.func
    const blockedRes = await dispatchThroughVercelPipeline(
      new Request('https://sea-vercel.example.com/blocked')
    );
    expect(blockedRes.status).toBe(401);
    expect(await blockedRes.json()).toEqual({
      blocked: true,
      reason: 'vercel-blocked',
    });

    // 3. Direct invocation of render.func (without upstream _middleware) STILL runs middleware + API + /__data.json
    const directApiRes = await renderFn(
      new Request('https://sea-vercel.example.com/api/edge'),
      {
        env: {
          EDGE_API_KEY: 'direct_secret',
          PUBLIC_SITE_NAME: 'Direct Vercel Edge',
        },
      }
    );
    expect(directApiRes.status).toBe(200);
    expect(directApiRes.headers.get('x-edge-middleware')).toBe('vercel-edge');
    expect(await directApiRes.json()).toEqual({
      ok: true,
      publicSite: 'Direct Vercel Edge',
      hasSecret: 'direct_secret',
      leakedIntoPublic: null,
    });

    // 4. Client navigation /__data.json in Vercel Edge
    const dataRes = await dispatchThroughVercelPipeline(
      new Request('https://sea-vercel.example.com/__data.json')
    );
    expect(dataRes.status).toBe(200);
    expect(await dataRes.json()).toEqual({
      type: 'data',
      data: {
        siteName: 'Vercel Edge Global',
        deferredMetrics: {
          secret: 'secret_vercel_edge_1',
          region: 'sin1',
        },
      },
    });
  }, 30_000);

  it('builds and executes adapter-deno pre-bundled main.js in a zero-Node Edge sandbox', async () => {
    const root = makeTempProject(createEdgeSampleAppFiles());

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterDeno({ out: 'build-deno' }),
      log: () => {},
    });

    expect(buildRes.adapterName).toBe('@sea/kit/adapter-deno');

    const denoOut = path.join(root, 'build-deno');
    const mainJs = path.join(denoOut, 'main.js');
    expect(fs.existsSync(mainJs)).toBe(true);
    expect(fs.existsSync(path.join(denoOut, 'deno.json'))).toBe(true);
    expect(fs.existsSync(path.join(denoOut, '_server'))).toBe(false);

    const staticAssetName = fs
      .readdirSync(path.join(denoOut, 'static', 'assets'))
      .find((f) => f.endsWith('.js'))!;
    expect(staticAssetName).toBeTruthy();

    let currentDenoEnv: Record<string, string> = {
      EDGE_API_KEY: 'secret_deno_alpha',
      PUBLIC_SITE_NAME: 'Deno Deploy Alpha',
      PUBLIC_REGION: 'sin',
      EDGE_TENANT: 'acme-deno',
      BLOCK_REASON: 'deno-denied',
    };

    const mockDeno = {
      env: {
        toObject: () => ({ ...currentDenoEnv }),
      },
      readFile: async (fileUrl: URL) => new Uint8Array(fs.readFileSync(fileUrl)),
      stat: async (fileUrl: URL) => {
        const st = fs.statSync(fileUrl);
        return { mtime: st.mtime };
      },
    };

    const { context, defaultExport } = loadBundleInEdgeSandbox(mainJs, {
      Deno: mockDeno,
      __SEA_DENO_MAIN_URL__: pathToFileURL(mainJs).href,
    });
    const denoApp = defaultExport as {
      fetch: (req: Request, info?: unknown) => Promise<Response>;
    };

    // 1. Streaming SSR + lazy Deno.env resolution across chunks
    const streamRes = await denoApp.fetch(new Request('https://deno-edge.example.com/'), {
      remoteAddr: { transport: 'tcp', hostname: '127.0.0.1', port: 1234 },
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('x-edge-middleware')).toBe('deno');

    const html = await streamRes.text();
    expect(html).toContain('<main data-site="Deno Deploy Alpha">');
    expect(html).toContain('Secret=<!--[-->secret_deno_alpha<!--]-->');
    expect(html).toContain('Region=<!--[-->sin<!--]-->');
    expect(context.__SEA_DYNAMIC_ENV__).toBeUndefined();

    // 2. Per-request Deno env updates reflected in /api/edge
    currentDenoEnv = {
      EDGE_API_KEY: 'secret_deno_beta',
      PUBLIC_SITE_NAME: 'Deno Deploy Beta',
    };
    const apiRes = await denoApp.fetch(new Request('https://deno-edge.example.com/api/edge'));
    expect(apiRes.status).toBe(200);
    expect(await apiRes.json()).toEqual({
      ok: true,
      publicSite: 'Deno Deploy Beta',
      hasSecret: 'secret_deno_beta',
      leakedIntoPublic: null,
    });

    // 3. Static asset serving + ETag 304 from build-deno/static/
    const assetUrl = `https://deno-edge.example.com/assets/${staticAssetName}`;
    const assetRes = await denoApp.fetch(new Request(assetUrl));
    expect(assetRes.status).toBe(200);
    const etag = assetRes.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(assetRes.headers.get('cache-control')).toContain('immutable');

    const cachedRes = await denoApp.fetch(
      new Request(assetUrl, { headers: { 'if-none-match': etag! } })
    );
    expect(cachedRes.status).toBe(304);

    // 4. Middleware blocks /blocked
    currentDenoEnv.BLOCK_REASON = 'deno-blocked';
    const blockedRes = await denoApp.fetch(new Request('https://deno-edge.example.com/blocked'));
    expect(blockedRes.status).toBe(401);
    expect(await blockedRes.json()).toEqual({ blocked: true, reason: 'deno-blocked' });
  }, 30_000);

  it('builds and executes adapter-netlify pre-bundled Edge Function in a zero-Node Edge sandbox', async () => {
    const root = makeTempProject(createEdgeSampleAppFiles());

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterNetlify({ out: '.netlify', edge: true }),
      log: () => {},
    });

    expect(buildRes.adapterName).toBe('@sea/kit/adapter-netlify');

    const netlifyOut = path.join(root, '.netlify');
    const edgeFnFile = path.join(netlifyOut, 'edge-functions', 'sea-render.js');
    expect(fs.existsSync(edgeFnFile)).toBe(true);
    expect(fs.existsSync(path.join(netlifyOut, 'edge-functions', 'manifest.json'))).toBe(true);
    expect(fs.existsSync(path.join(netlifyOut, 'netlify.toml'))).toBe(true);

    const { context, defaultExport } = loadBundleInEdgeSandbox(edgeFnFile, {
      Netlify: {
        env: {
          toObject: () => ({
            EDGE_API_KEY: 'secret_netlify_edge',
            PUBLIC_SITE_NAME: 'Netlify Edge Global',
            PUBLIC_REGION: 'us-east-1',
            EDGE_TENANT: 'acme-netlify',
            BLOCK_REASON: 'netlify-denied',
          }),
        },
      },
    });

    const netlifyHandler = defaultExport as (
      req: Request,
      ctx?: Record<string, unknown>
    ) => Promise<Response>;

    // 1. Streaming SSR + middleware + Netlify.env
    const waitUntilTasks: Promise<unknown>[] = [];
    const ssrRes = await netlifyHandler(new Request('https://netlify-edge.example.com/'), {
      waitUntil: (p: Promise<unknown>) => waitUntilTasks.push(p),
    });
    expect(ssrRes.status).toBe(200);
    expect(ssrRes.headers.get('x-edge-middleware')).toBe('netlify-edge');
    expect(waitUntilTasks.length).toBe(1);

    const html = await ssrRes.text();
    expect(html).toContain('<main data-site="Netlify Edge Global">');
    expect(html).toContain('Secret=<!--[-->secret_netlify_edge<!--]-->');
    expect(context.__SEA_DYNAMIC_ENV__).toBeUndefined();

    // 2. Context env overrides global Netlify.env cleanly per request
    const apiRes = await netlifyHandler(new Request('https://netlify-edge.example.com/api/edge'), {
      env: {
        EDGE_API_KEY: 'secret_netlify_ctx_override',
        PUBLIC_SITE_NAME: 'Netlify Override',
      },
    });
    expect(apiRes.status).toBe(200);
    expect(await apiRes.json()).toEqual({
      ok: true,
      publicSite: 'Netlify Override',
      hasSecret: 'secret_netlify_ctx_override',
      leakedIntoPublic: null,
    });

    // 3. Form action POST in Netlify Edge
    const fd = new FormData();
    fd.set('title', 'Ship Netlify Adapter');
    const actionRes = await netlifyHandler(
      new Request('https://netlify-edge.example.com/todos?/add', {
        method: 'POST',
        headers: { 'x-sea-action': '1' },
        body: fd,
      })
    );
    expect(actionRes.status).toBe(200);
    expect(await actionRes.json()).toEqual({
      __seaAction: true,
      type: 'success',
      status: 200,
      data: {
        saved: true,
        title: 'Ship Netlify Adapter',
        tenant: 'acme-netlify',
      },
    });
  }, 30_000);

  it('builds and executes adapter-bun index.js with Bun.env, Bun.file static serving & middleware', async () => {
    const root = makeTempProject(createEdgeSampleAppFiles());

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterBun({ out: 'build-bun', port: 4321 }),
      log: () => {},
    });

    expect(buildRes.adapterName).toBe('@sea/kit/adapter-bun');

    const bunOut = path.join(root, 'build-bun');
    const bunIndex = path.join(bunOut, 'index.js');
    expect(fs.existsSync(bunIndex)).toBe(true);
    expect(fs.existsSync(path.join(bunOut, 'middleware.mjs'))).toBe(true);

    const staticAssetName = fs
      .readdirSync(path.join(bunOut, 'client', 'assets'))
      .find((f) => f.endsWith('.js'))!;

    const origBun = (globalThis as Record<string, unknown>).Bun;
    (globalThis as Record<string, unknown>).Bun = {
      env: {
        EDGE_API_KEY: 'secret_bun_prod',
        PUBLIC_SITE_NAME: 'Bun Server Fast',
        PUBLIC_REGION: 'ap-southeast-1',
        EDGE_TENANT: 'acme-bun',
        BLOCK_REASON: 'bun-blocked',
      },
      file: (filePath: string) => new Blob([fs.readFileSync(filePath)]),
    };

    try {
      const bunMod = (await import(`${pathToFileURL(bunIndex).href}?t=${Date.now()}`)) as {
        fetch: (req: Request, server?: { requestIP?: (r: Request) => { address: string } }) => Promise<Response>;
        serverOptions: { port: number };
      };

      expect(bunMod.serverOptions.port).toBe(4321);

      const mockServer = {
        requestIP: () => ({ address: '203.0.113.10' }),
      };

      // 1. Streaming SSR + Bun middleware
      const ssrRes = await bunMod.fetch(new Request('http://bun.local/'), mockServer);
      expect(ssrRes.status).toBe(200);
      expect(ssrRes.headers.get('x-edge-middleware')).toBe('bun');
      const html = await ssrRes.text();
      expect(html).toContain('<main data-site="Bun Server Fast">');
      expect(html).toContain('Secret=<!--[-->secret_bun_prod<!--]-->');

      // 2. Static asset served via Bun.file() + ETag/304
      const assetUrl = `http://bun.local/assets/${staticAssetName}`;
      const assetRes = await bunMod.fetch(new Request(assetUrl), mockServer);
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get('cache-control')).toContain('immutable');
      const etag = assetRes.headers.get('etag');
      expect(etag).toBeTruthy();

      const notModRes = await bunMod.fetch(
        new Request(assetUrl, { headers: { 'if-none-match': etag! } }),
        mockServer
      );
      expect(notModRes.status).toBe(304);

      // 3. Middleware blocks /blocked
      const blockedRes = await bunMod.fetch(new Request('http://bun.local/blocked'), mockServer);
      expect(blockedRes.status).toBe(401);
      expect(await blockedRes.json()).toEqual({ blocked: true, reason: 'bun-blocked' });
    } finally {
      if (origBun !== undefined) {
        (globalThis as Record<string, unknown>).Bun = origBun;
      } else {
        delete (globalThis as Record<string, unknown>).Bun;
      }
    }
  }, 30_000);
});
