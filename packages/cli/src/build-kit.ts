import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
  loadSeaConfig,
  prerenderSite,
  type SeaAdapter,
  type ServerManifest,
} from '@sea/kit';
import sea from '@sea/vite-plugin';
import { build as viteBuild } from 'vite';

export type AdapterChoice =
  | 'auto'
  | 'node'
  | 'static'
  | 'bun'
  | 'deno'
  | 'cloudflare'
  | 'vercel'
  | 'vercel-edge'
  | 'netlify'
  | 'netlify-edge';

export interface BuildFullstackOptions {
  readonly root: string;
  readonly outDir?: string;
  readonly adapter?: AdapterChoice | SeaAdapter;
  readonly log?: (msg: string) => void;
}

function resolveAdapterChoice(choice?: AdapterChoice | SeaAdapter): SeaAdapter | undefined {
  if (!choice) return undefined;
  if (typeof choice === 'object') return choice;
  switch (choice) {
    case 'node':
      return adapterNode();
    case 'static':
      return adapterStatic();
    case 'bun':
      return adapterBun();
    case 'deno':
      return adapterDeno();
    case 'cloudflare':
      return adapterCloudflare();
    case 'vercel':
      return adapterVercel();
    case 'vercel-edge':
      return adapterVercel({ runtime: 'edge' });
    case 'netlify':
      return adapterNetlify({ edge: false });
    case 'netlify-edge':
      return adapterNetlify({ edge: true });
    case 'auto':
    default:
      return adapterAuto();
  }
}

export function isFullstackProject(root: string, pagesDir = 'src/pages'): boolean {
  const absPages = path.resolve(root, pagesDir);
  if (fs.existsSync(absPages)) return true;
  for (const name of ['sea.config.ts', 'sea.config.js', 'sea.config.mjs']) {
    if (fs.existsSync(path.resolve(root, name))) return true;
  }
  return false;
}

function findClientEntryAssets(clientDir: string): {
  clientScript?: string;
  clientStylesheets: string[];
} {
  const assetsDir = path.join(clientDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    return { clientStylesheets: [] };
  }
  const files = fs.readdirSync(assetsDir);
  const entryJs = files.find((f) => /^main.*\.js$|^index.*\.js$|^app.*\.js$/.test(f)) ??
    files.find((f) => f.endsWith('.js'));
  const stylesheets = files
    .filter((f) => f.endsWith('.css'))
    .map((f) => `/assets/${f}`);

  return {
    clientScript: entryJs ? `/assets/${entryJs}` : undefined,
    clientStylesheets: stylesheets,
  };
}

/**
 * Orchestrates the complete full-stack SeaKit build pipeline:
 * 1. Client bundle build
 * 2. SSR server manifest bundle build (routes, `.server.ts`, API endpoints, `hooks.server`)
 * 3. SSG prerender & internal link crawl pass
 * 4. Deployment adapter execution (Node / Static / Cloudflare / Vercel / Auto)
 */
export async function buildFullstackProject(
  options: BuildFullstackOptions
): Promise<{
  readonly clientDir: string;
  readonly serverDir: string;
  readonly prerenderedDir: string;
  readonly prerenderedCount: number;
  readonly adapterName: string;
}> {
  const root = path.resolve(options.root);
  const log = options.log ?? console.log;
  const config = await loadSeaConfig(root);
  const adapter = resolveAdapterChoice(options.adapter) ?? config.adapter;

  const workDir = path.join(root, '.sea', 'output');
  const clientDir = path.join(workDir, 'client');
  const serverDir = path.join(workDir, 'server');
  const prerenderedDir = path.join(workDir, 'prerendered');

  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(clientDir, { recursive: true });
  fs.mkdirSync(serverDir, { recursive: true });
  fs.mkdirSync(prerenderedDir, { recursive: true });

  // Ensure Vite has an HTML or main entry for client bundling
  const hasIndexHtml = fs.existsSync(path.join(root, 'index.html'));
  const fallbackClientEntry = path.join(root, '.sea', 'client-entry.mjs');
  if (!hasIndexHtml) {
    fs.mkdirSync(path.dirname(fallbackClientEntry), { recursive: true });
    fs.writeFileSync(
      fallbackClientEntry,
      `import { hydrate } from '@sea/runtime';\nimport router, { RouterView } from 'virtual:sea-router';\nconst target = document.getElementById('app');\nif (target) hydrate(() => RouterView({ router }), target);\n`,
      'utf8'
    );
  }

  log('[sea build] Building client bundle...');
  await viteBuild({
    root,
    logLevel: 'silent',
    plugins: [sea({ router: { pagesDir: config.pagesDir, base: config.base } })],
    build: {
      outDir: clientDir,
      emptyOutDir: true,
      ...(hasIndexHtml
        ? {}
        : {
            rollupOptions: {
              input: { main: fallbackClientEntry },
            },
          }),
    },
  });

  const serverEntryFile = path.join(root, '.sea', 'server-manifest-entry.mjs');
  fs.mkdirSync(path.dirname(serverEntryFile), { recursive: true });
  fs.writeFileSync(
    serverEntryFile,
    `export * from 'virtual:sea-server-manifest';\nexport { default } from 'virtual:sea-server-manifest';\n`,
    'utf8'
  );

  const SSR_EXTERNAL_SEA_PKGS = [
    '@sea/shared',
    '@sea/reactivity',
    '@sea/dom',
    '@sea/runtime',
    '@sea/server',
    '@sea/router',
    '@sea/kit',
    '@sea/forms',
    '@sea/i18n',
    '@sea/types',
    '@sea-fr/shared',
    '@sea-fr/reactivity',
    '@sea-fr/dom',
    '@sea-fr/runtime',
    '@sea-fr/server',
    '@sea-fr/router',
    '@sea-fr/kit',
    '@sea-fr/forms',
    '@sea-fr/i18n',
    '@sea-fr/types',
  ];
  const isExternalSeaRuntime = (id: string): boolean =>
    id.startsWith('node:') ||
    SSR_EXTERNAL_SEA_PKGS.some((pkg) => id === pkg || id.startsWith(`${pkg}/`));

  log('[sea build] Building server SSR manifest bundle...');
  await viteBuild({
    root,
    logLevel: 'silent',
    plugins: [sea({ router: { pagesDir: config.pagesDir, base: config.base } })],
    ssr: {
      external: SSR_EXTERNAL_SEA_PKGS,
    },
    build: {
      ssr: serverEntryFile,
      outDir: serverDir,
      emptyOutDir: true,
      rollupOptions: {
        external: isExternalSeaRuntime,
        output: {
          entryFileNames: 'manifest.mjs',
        },
      },
    },
  });

  const builtManifestPath = path.join(serverDir, 'manifest.mjs');
  const loadedMod = await import(`${pathToFileURL(builtManifestPath).href}?t=${Date.now()}`);
  const serverManifest: ServerManifest = loadedMod.serverManifest ?? loadedMod.default;

  const staticManifestPath = path.join(serverDir, 'routes.manifest.json');
  if (!fs.existsSync(staticManifestPath)) {
    const staticPayload = {
      version: serverManifest.version,
      base: serverManifest.base,
      preSorted: true,
      zeroFs: true,
      staticRoutes: Object.fromEntries(
        serverManifest.routes
          .filter((r) => !r.isNotFound && r.segments.every((s) => s.kind === 'static'))
          .map((r) => [r.fullPath, r.id])
      ),
      routes: serverManifest.routes.map((r) => ({
        id: r.id,
        fullPath: r.fullPath,
        segments: r.segments,
        score: r.score,
        isIndex: r.isIndex,
        isCatchAll: r.isCatchAll,
        hasServerLoader: Boolean(r.hasServerLoader),
        layoutCount: r.layoutChain.length,
      })),
      endpoints: serverManifest.endpoints.map((ep) => ({
        id: ep.id,
        fullPath: ep.fullPath,
        segments: ep.segments,
        score: ep.score,
        isCatchAll: ep.isCatchAll,
        kind: ep.kind,
      })),
      paramMatchers: Object.keys(serverManifest.paramMatchers ?? {}).sort(),
      hasNotFound: Boolean(serverManifest.notFound),
      hasHooksServer: Boolean(serverManifest.loadHooksServer),
    };
    fs.writeFileSync(staticManifestPath, JSON.stringify(staticPayload, null, 2) + '\n', 'utf8');
  }

  const { clientScript, clientStylesheets } = findClientEntryAssets(clientDir);
  const handler = createSeaHandler(serverManifest, {
    clientScript,
    clientStylesheets,
    csrfCheckOrigin: config.csrf.checkOrigin,
    contentNegotiation: config.contentNegotiation,
  });

  log('[sea build] Running SSG prerender & link crawl pass...');
  const prerendered = await prerenderSite({
    manifest: serverManifest,
    handler,
    outDir: prerenderedDir,
    config: config.prerender,
    contentNegotiation: config.contentNegotiation,
  });

  const builder = createSeaBuilder({
    config,
    manifest: serverManifest,
    prerendered,
    clientDir,
    serverDir,
    prerenderedDir,
    log: {
      info: (msg) => log(msg),
      warn: (msg) => console.warn(msg),
      error: (msg) => console.error(msg),
    },
  });

  log(`[sea build] Running deployment adapter (${adapter.name})...`);
  await adapter.adapt(builder);

  return {
    clientDir,
    serverDir,
    prerenderedDir,
    prerenderedCount: prerendered.length,
    adapterName: adapter.name,
  };
}
