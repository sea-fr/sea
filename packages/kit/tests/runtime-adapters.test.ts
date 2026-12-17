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
  detectTargetAdapter,
  resolveSeaConfig,
  type PrerenderedPage,
  type ServerManifest,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'sea-adapter-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function setupMockProject(root: string): {
  clientDir: string;
  serverDir: string;
  prerenderedDir: string;
  manifest: ServerManifest;
  prerendered: PrerenderedPage[];
} {
  const clientDir = path.join(root, 'dist/client');
  const serverDir = path.join(root, 'dist/server');
  const prerenderedDir = path.join(root, 'dist/prerendered');

  fs.mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
  fs.mkdirSync(serverDir, { recursive: true });
  fs.mkdirSync(prerenderedDir, { recursive: true });

  fs.writeFileSync(path.join(clientDir, 'assets/main.js'), 'export const boot = () => {};');
  fs.writeFileSync(path.join(clientDir, 'assets/main.css'), 'body { margin: 0; }');
  fs.writeFileSync(path.join(prerenderedDir, 'index.html'), '<!doctype html><html><body><h1>Home</h1></body></html>');
  fs.writeFileSync(path.join(prerenderedDir, '404.html'), '<!doctype html><html><body><h1>Not Found</h1></body></html>');
  fs.writeFileSync(
    path.join(serverDir, 'manifest.mjs'),
    'export default { version: 1, base: "/", routes: [], endpoints: [] };'
  );

  const manifest: ServerManifest = {
    version: 1,
    base: '/',
    routes: [
      {
        id: 'home',
        fullPath: '/',
        segments: [],
        score: 1000,
        isIndex: true,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'home_comp',
          component: () => '<h1>Home</h1>' as unknown as Node,
        },
      },
    ],
    endpoints: [],
  };

  const prerendered: PrerenderedPage[] = [
    {
      routePath: '/',
      htmlFile: path.join(prerenderedDir, 'index.html'),
      status: 200,
    },
  ];

  return { clientDir, serverDir, prerenderedDir, manifest, prerendered };
}

describe('@sea/kit — Cross-Platform Runtime Adapters & Auto-Detection', () => {
  describe('detectTargetAdapter & adapterAuto', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...originalEnv };
    });

    it('detects Vercel platform environment markers', () => {
      delete process.env.SEA_EDGE;
      process.env.VERCEL = '1';
      const adapter = detectTargetAdapter();
      expect(adapter.name).toBe('@sea/kit/adapter-vercel');

      process.env.SEA_EDGE = '1';
      const edgeAdapter = detectTargetAdapter();
      expect(edgeAdapter.name).toBe('@sea/kit/adapter-vercel');
    });

    it('detects Cloudflare Pages / Workers environment markers', () => {
      delete process.env.VERCEL;
      process.env.CF_PAGES = '1';
      const adapter = detectTargetAdapter();
      expect(adapter.name).toBe('@sea/kit/adapter-cloudflare');

      delete process.env.CF_PAGES;
      process.env.CLOUDFLARE_WORKERS = '1';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-cloudflare');
    });

    it('detects Netlify environment markers', () => {
      delete process.env.VERCEL;
      delete process.env.CF_PAGES;
      process.env.NETLIFY = 'true';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-netlify');
    });

    it('detects Deno environment markers', () => {
      delete process.env.VERCEL;
      delete process.env.CF_PAGES;
      delete process.env.NETLIFY;
      process.env.DENO_DEPLOYMENT_ID = 'deno-prod-123';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-deno');
    });

    it('detects Bun environment markers', () => {
      delete process.env.VERCEL;
      delete process.env.CF_PAGES;
      delete process.env.NETLIFY;
      delete process.env.DENO_DEPLOYMENT_ID;
      process.env.BUN_RUNTIME = '1';
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-bun');
    });

    it('defaults to Node.js adapter when no platform env vars are present', () => {
      delete process.env.VERCEL;
      delete process.env.CF_PAGES;
      delete process.env.CLOUDFLARE_WORKERS;
      delete process.env.NETLIFY;
      delete process.env.DENO_DEPLOYMENT_ID;
      delete process.env.BUN_RUNTIME;
      expect(detectTargetAdapter().name).toBe('@sea/kit/adapter-node');
    });

    it('adapterAuto successfully delegates build to detected adapter', async () => {
      delete process.env.VERCEL;
      delete process.env.CF_PAGES;
      delete process.env.NETLIFY;
      delete process.env.DENO_DEPLOYMENT_ID;
      delete process.env.BUN_RUNTIME;

      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const auto = adapterAuto({ out: 'build-auto' });
      await auto.adapt(builder);

      const outDir = path.join(root, 'build-auto');
      expect(fs.existsSync(outDir)).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'index.js'))).toBe(true);
      expect(fs.existsSync(path.join(outDir, 'client/assets/main.js'))).toBe(true);
    });
  });

  describe('adapterNode', () => {
    it('generates self-contained standalone Node.js server with Web API bridge & graceful shutdown', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const nodeAdapter = adapterNode({ out: 'build-node', isr: { enabled: true } });
      expect(nodeAdapter.name).toBe('@sea/kit/adapter-node');
      await nodeAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-node');
      expect(fs.existsSync(path.join(targetDir, 'index.js'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'client/assets/main.js'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'prerendered/index.html'))).toBe(true);

      const indexContent = fs.readFileSync(path.join(targetDir, 'index.js'), 'utf8');
      expect(indexContent).toContain("import http from 'node:http'");
      expect(indexContent).toContain('createSeaHandler');
      expect(indexContent).toContain('createNodeIsrStore');
      expect(indexContent).toContain("process.on('SIGTERM'");
      expect(indexContent).toContain("process.on('SIGINT'");
      expect(indexContent).toContain("path.join(__dirname, 'client')");
    });
  });

  describe('adapterBun', () => {
    it('generates Bun.serve entrypoint with zero-copy static file handling & dynamic routes', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const bunAdapter = adapterBun({ out: 'build-bun', port: 4000 });
      expect(bunAdapter.name).toBe('@sea/kit/adapter-bun');
      await bunAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-bun');
      expect(fs.existsSync(path.join(targetDir, 'index.js'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'client/assets/main.js'))).toBe(true);

      const indexContent = fs.readFileSync(path.join(targetDir, 'index.js'), 'utf8');
      expect(indexContent).toContain('bunRuntime.serve');
      expect(indexContent).toContain('bunApi.file');
      expect(indexContent).toContain('createEdgeHandler');
      expect(indexContent).toContain("runtime: 'bun'");
      expect(indexContent).toContain('4000');
    });
  });

  describe('adapterDeno', () => {
    it('generates Deno.serve entrypoint with static MIME mapping and response handling', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const denoAdapter = adapterDeno({ out: 'build-deno', port: 8080 });
      expect(denoAdapter.name).toBe('@sea/kit/adapter-deno');
      await denoAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-deno');
      expect(fs.existsSync(path.join(targetDir, 'main.js'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'deno.json'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'static/assets/main.js'))).toBe(true);

      const indexContent = fs.readFileSync(path.join(targetDir, 'main.js'), 'utf8');
      expect(indexContent).toContain('denoRuntime.serve');
      expect(indexContent).toContain('8080');
    });
  });

  describe('adapterCloudflare', () => {
    it('generates Cloudflare Pages _worker.js with ASSETS binding and edge execution context', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const cfAdapter = adapterCloudflare({ out: 'build-cf' });
      expect(cfAdapter.name).toBe('@sea/kit/adapter-cloudflare');
      await cfAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-cf');
      expect(fs.existsSync(path.join(targetDir, '_worker.js'))).toBe(true);

      const workerContent = fs.readFileSync(path.join(targetDir, '_worker.js'), 'utf8');
      expect(workerContent).toContain('fetch(request, env, ctx)');
      expect(workerContent).toContain('env.ASSETS');
    });
  });

  describe('adapterVercel', () => {
    it('generates Vercel Build Output API v3 config.json and serverless function bundle', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const vercelAdapter = adapterVercel({ runtime: 'nodejs20.x' });
      expect(vercelAdapter.name).toBe('@sea/kit/adapter-vercel');
      await vercelAdapter.adapt(builder);

      const vOut = path.join(root, '.vercel/output');
      expect(fs.existsSync(path.join(vOut, 'config.json'))).toBe(true);
      expect(fs.existsSync(path.join(vOut, 'static/assets/main.js'))).toBe(true);

      const vConfig = JSON.parse(fs.readFileSync(path.join(vOut, 'config.json'), 'utf8'));
      expect(vConfig.version).toBe(3);
      expect(Array.isArray(vConfig.routes)).toBe(true);

      const fnVcConfig = path.join(
        vOut,
        'functions/render.func/.vc-config.json'
      );
      expect(fs.existsSync(fnVcConfig)).toBe(true);
      const vcCfg = JSON.parse(fs.readFileSync(fnVcConfig, 'utf8'));
      expect(vcCfg.runtime).toBe('nodejs20.x');
    });

    it('generates Vercel Edge function when runtime is edge', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const vercelEdgeAdapter = adapterVercel({ runtime: 'edge' });
      await vercelEdgeAdapter.adapt(builder);

      const vOut = path.join(root, '.vercel/output');
      expect(fs.existsSync(path.join(vOut, 'config.json'))).toBe(true);

      const fnVcConfig = path.join(vOut, 'functions/render.func/.vc-config.json');
      expect(fs.existsSync(fnVcConfig)).toBe(true);
      const vcCfg = JSON.parse(fs.readFileSync(fnVcConfig, 'utf8'));
      expect(vcCfg.runtime).toBe('edge');
    });
  });

  describe('adapterNetlify', () => {
    it('generates Netlify Node Functions v2 and netlify.toml config when edge is false', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const netlifyAdapter = adapterNetlify({ out: 'build-netlify', edge: false });
      expect(netlifyAdapter.name).toBe('@sea/kit/adapter-netlify');
      await netlifyAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-netlify');
      expect(fs.existsSync(targetDir)).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'netlify.toml'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'functions/sea-render.mjs'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'publish/assets/main.js'))).toBe(true);

      const toml = fs.readFileSync(path.join(targetDir, 'netlify.toml'), 'utf8');
      expect(toml).toContain('publish = "publish"');
      expect(toml).toContain('functions = "functions"');
    });

    it('generates Netlify Edge Functions when edge is true', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const netlifyAdapter = adapterNetlify({ out: 'build-netlify-edge', edge: true });
      await netlifyAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-netlify-edge');
      expect(fs.existsSync(targetDir)).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'netlify.toml'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'edge-functions/sea-render.js'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'edge-functions/manifest.json'))).toBe(true);
    });
  });

  describe('adapterStatic', () => {
    it('generates static HTML output with sitemap.xml and robots.txt', async () => {
      const root = makeTempDir();
      const { clientDir, serverDir, prerenderedDir, manifest, prerendered } = setupMockProject(root);
      const config = resolveSeaConfig({}, root);

      const builder = createSeaBuilder({
        config,
        manifest,
        prerendered,
        clientDir,
        serverDir,
        prerenderedDir,
      });

      const staticAdapter = adapterStatic({
        pages: path.join(root, 'build-static'),
        sitemap: { hostname: 'https://example.com' },
        robots: { sitemap: true },
      });
      expect(staticAdapter.name).toBe('@sea/kit/adapter-static');
      await staticAdapter.adapt(builder);

      const targetDir = path.join(root, 'build-static');
      expect(fs.existsSync(path.join(targetDir, 'index.html'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'sitemap.xml'))).toBe(true);
      expect(fs.existsSync(path.join(targetDir, 'robots.txt'))).toBe(true);

      const sitemap = fs.readFileSync(path.join(targetDir, 'sitemap.xml'), 'utf8');
      expect(sitemap).toContain('https://example.com');
      const robots = fs.readFileSync(path.join(targetDir, 'robots.txt'), 'utf8');
      expect(robots).toContain('Sitemap: https://example.com/sitemap.xml');
    });
  });
});
