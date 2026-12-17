import fs from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildFullstackProject } from '../../cli/src/build-kit';
import {
  adapterNode,
  adapterStatic,
  createMemoryIsrStore,
  createSeaBuilder,
  createSeaHandler,
  htmlToMarkdown,
  loadSeaConfig,
  normalizeRoutePattern,
  prefersMarkdownAccept,
  prerenderSite,
  resolveRouteEntrySeedToPath,
  resolveSeaConfig,
  type ServerManifest,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'sea-neg-test-'): string {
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

async function invokeNodeListener(
  listener: (req: IncomingMessage, res: ServerResponse) => Promise<void> | void,
  urlPath: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  const socket = new Socket();
  const req = new IncomingMessage(socket);
  req.url = urlPath;
  req.method = 'GET';
  req.headers = { host: 'localhost:3000', ...headers };

  const res = new ServerResponse(req);
  const chunks: Buffer[] = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  return new Promise((resolve, reject) => {
    res.write = ((chunk: unknown, ...args: unknown[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const result = (origEnd as (...a: unknown[]) => ServerResponse)(chunk, ...args);
      resolve({
        status: res.statusCode,
        headers: res.getHeaders() as Record<string, string | string[] | undefined>,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      return result;
    }) as typeof res.end;

    Promise.resolve(listener(req, res)).catch(reject);
  });
}

function createDocsManifest(): ServerManifest {
  const docsData: Record<string, { title: string; summary: string; code: string }> = {
    'getting-started': {
      title: 'Getting Started & Setup',
      summary: 'Install SeaKit & build fast.',
      code: 'npm create sea@latest',
    },
    'content-negotiation': {
      title: 'Content Negotiation',
      summary: 'Dual HTML + Markdown for AI agents.',
      code: 'export default defineConfig({ kit: { contentNegotiation: true } });',
    },
  };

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
        meta: { title: 'SeaKit Docs' },
        component: {
          kind: 'sync',
          id: 'home_comp',
          component: () =>
            '<nav><a href="/docs/getting-started">Start</a></nav><main><h1>Welcome to SeaKit</h1><p>Read the <a href="/docs/getting-started">Getting Started</a> guide.</p></main><footer>Copyright &copy; 2026</footer>' as unknown as Node,
        },
        loadServer: async () => ({
          prerender: true,
          load: async () => ({ section: 'home' }),
        }),
      },
      {
        id: 'docs_slug',
        fullPath: '/docs/:slug',
        segments: [
          { raw: 'docs', kind: 'static' },
          { raw: ':slug', kind: 'dynamic', name: 'slug' },
        ],
        score: 20,
        isIndex: false,
        isCatchAll: false,
        isNotFound: false,
        layoutChain: [],
        guardChain: [],
        meta: {},
        component: {
          kind: 'sync',
          id: 'docs_comp',
          component: ({ route }: { route?: { params?: { slug?: string } } } = {}) => {
            const slug = route?.params?.slug ?? 'getting-started';
            const doc = docsData[slug] ?? {
              title: `Doc: ${slug}`,
              summary: 'Fallback summary',
              code: 'const x = 1;',
            };
            return `<nav>Sidebar</nav><main><article><h1>${doc.title}</h1><p>${doc.summary}</p><pre><code class="language-ts">${doc.code}</code></pre><ul><li>Fast</li><li>Edge ready</li></ul></article></main>` as unknown as Node;
          },
        },
        loadServer: async () => ({
          load: async (event) => {
            const doc = docsData[event.params.slug ?? ''];
            return {
              slug: event.params.slug,
              doc,
            };
          },
        }),
      },
    ],
    endpoints: [
      {
        id: 'raw_readme_md',
        fullPath: '/api/readme.md',
        segments: [
          { raw: 'api', kind: 'static' },
          { raw: 'readme.md', kind: 'static' },
        ],
        score: 1_000_000,
        isCatchAll: false,
        kind: 'endpoint',
        load: async () => ({
          GET: async () =>
            new Response('# Explicit Endpoint Markdown\n', {
              headers: { 'content-type': 'text/markdown; charset=utf-8' },
            }),
        }),
      },
    ],
  };
}

describe('@sea/kit — Dynamic Prerender entries() & Built-in Content Negotiation (HTML + .md)', () => {
  it('normalizes [slug] / [...rest] route patterns and resolves string or param-object entry seeds', () => {
    expect(normalizeRoutePattern('/docs/[slug]')).toBe('/docs/:slug');
    expect(normalizeRoutePattern('/docs/[...path]')).toBe('/docs/*path');
    expect(normalizeRoutePattern('/(marketing)/blog/[year]/[id=int]')).toBe(
      '/blog/:year/:id=int'
    );

    expect(resolveRouteEntrySeedToPath('/docs/[slug]', 'intro')).toBe('/docs/intro');
    expect(resolveRouteEntrySeedToPath('/docs/:slug', '/docs/custom')).toBe('/docs/custom');
    expect(resolveRouteEntrySeedToPath('/docs/[slug]', { slug: 'api-ref' })).toBe(
      '/docs/api-ref'
    );
    expect(
      resolveRouteEntrySeedToPath('/guides/[...parts]', { parts: ['kit', 'prerender'] })
    ).toBe('/guides/kit/prerender');
  });

  it('parses HTTP Accept quality values and converts SSR HTML cleanly to Markdown with frontmatter', () => {
    expect(prefersMarkdownAccept('text/markdown')).toBe(true);
    expect(prefersMarkdownAccept('text/markdown, text/html;q=0.8')).toBe(true);
    expect(prefersMarkdownAccept('text/x-markdown;q=0.9, text/html;q=0.5')).toBe(true);
    expect(prefersMarkdownAccept('text/html,application/xhtml+xml,*/*;q=0.8')).toBe(false);
    expect(prefersMarkdownAccept('text/html;q=0.9, text/markdown;q=0.5')).toBe(false);
    expect(prefersMarkdownAccept('*/*')).toBe(false);

    const html = `<!doctype html>
<html>
<head>
  <title>Guide &amp; Reference</title>
  <meta name="description" content="Learn SeaKit &copy; 2026" />
  <link rel="canonical" href="https://sea.web.id/docs/guide" />
</head>
<body>
  <nav><a href="/">Home</a></nav>
  <main>
    <h1>Hello <code>SeaKit</code></h1>
    <p>Visit <a href="/docs/api">API Docs</a> with <strong>zero</strong> config.</p>
    <blockquote><p>Built for browsers &amp; AI agents.</p></blockquote>
    <pre><code class="language-ts">const x = &lt;div /&gt;;</code></pre>
    <table>
      <thead><tr><th>Feature</th><th>Status</th></tr></thead>
      <tbody><tr><td>Prerender</td><td>Ready</td></tr></tbody>
    </table>
  </main>
  <footer>Should be stripped</footer>
</body>
</html>`;

    const md = htmlToMarkdown(html, { url: '/docs/guide' });
    expect(md).toContain('---\ntitle: "Guide & Reference"\ndescription: "Learn SeaKit © 2026"\nurl: "/docs/guide"\ncanonical: "https://sea.web.id/docs/guide"\n---');
    expect(md).toContain('# Hello `SeaKit`');
    expect(md).toContain('Visit [API Docs](/docs/api) with **zero** config.');
    expect(md).toContain('> Built for browsers & AI agents.');
    expect(md).toContain('```ts\nconst x = <div />;\n```');
    expect(md).toContain('| Feature | Status |\n| --- | --- |\n| Prerender | Ready |');
    expect(md).not.toContain('Should be stripped');
    expect(md).not.toContain('<nav>');
  });

  it('serves live HTML + .md via Accept header and .md extension, and keeps ISR cache variants isolated', async () => {
    const manifest = createDocsManifest();
    const isrStore = createMemoryIsrStore();

    // Add route-level custom markdown hook for /custom/:slug and ISR on /docs/:slug
    const docsRoute = manifest.routes[1]!;
    const docsLoadServer = docsRoute.loadServer!;
    const enhancedManifest: ServerManifest = {
      ...manifest,
      routes: [
        manifest.routes[0]!,
        {
          ...docsRoute,
          loadServer: async () => {
            const baseMod = await docsLoadServer();
            return {
              ...baseMod,
              isr: { expiration: 60 },
              markdown: async ({ params }) =>
                `# Custom Doc: ${params.slug}\n\nGenerated natively by SeaKit.\n`,
            };
          },
        },
      ],
    };

    const handler = createSeaHandler(enhancedManifest, {
      contentNegotiation: true,
      isr: { store: isrStore },
    });

    // 1. Browser Accept: text/html receives HTML + Vary: Accept + Link rel="alternate"
    const htmlRes = await handler(
      new Request('http://localhost/docs/getting-started', {
        headers: { accept: 'text/html,application/xhtml+xml' },
      })
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('content-type')).toContain('text/html');
    expect(htmlRes.headers.get('vary')).toBe('accept');
    expect(htmlRes.headers.get('link')).toBe(
      '</docs/getting-started.md>; rel="alternate"; type="text/markdown"'
    );
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain(
      '<link rel="alternate" type="text/markdown" href="/docs/getting-started.md" />'
    );

    // 2. AI agent Accept: text/markdown hits the same URL and gets Markdown (MISS then HIT, never HTML cache!)
    const mdAcceptRes = await handler(
      new Request('http://localhost/docs/getting-started', {
        headers: { accept: 'text/markdown, text/html;q=0.8' },
      })
    );
    expect(mdAcceptRes.status).toBe(200);
    expect(mdAcceptRes.headers.get('content-type')).toContain('text/markdown');
    expect(mdAcceptRes.headers.get('x-sea-cache')).toBe('MISS');
    expect(mdAcceptRes.headers.get('vary')).toBe('accept');
    expect(await mdAcceptRes.text()).toBe(
      '# Custom Doc: getting-started\n\nGenerated natively by SeaKit.\n'
    );

    // Second Accept: text/markdown request hits cached MD variant
    const mdAcceptHit = await handler(
      new Request('http://localhost/docs/getting-started', {
        headers: { accept: 'text/markdown' },
      })
    );
    expect(mdAcceptHit.headers.get('x-sea-cache')).toBe('HIT');
    expect(mdAcceptHit.headers.get('content-type')).toContain('text/markdown');

    // Second Accept: text/html still hits cached HTML variant (no cache poisoning)
    const htmlHit = await handler(
      new Request('http://localhost/docs/getting-started', {
        headers: { accept: 'text/html' },
      })
    );
    expect(htmlHit.headers.get('x-sea-cache')).toBe('HIT');
    expect(htmlHit.headers.get('content-type')).toContain('text/html');

    // 3. Direct `.md` extension strips `.md` cleanly when matching `/docs/:slug`
    const dotMdRes = await handler(new Request('http://localhost/docs/content-negotiation.md'));
    expect(dotMdRes.status).toBe(200);
    expect(dotMdRes.headers.get('content-type')).toContain('text/markdown');
    expect(await dotMdRes.text()).toBe(
      '# Custom Doc: content-negotiation\n\nGenerated natively by SeaKit.\n'
    );

    // 4. `/index.md` resolves `/`
    const indexMdRes = await handler(new Request('http://localhost/index.md'));
    expect(indexMdRes.status).toBe(200);
    expect(indexMdRes.headers.get('content-type')).toContain('text/markdown');
    const indexMd = await indexMdRes.text();
    expect(indexMd).toContain('# Welcome to SeaKit');
    expect(indexMd).toContain('[Getting Started](/docs/getting-started)');

    // 5. Explicit `.md` endpoint still takes precedence
    const explicitEndpointRes = await handler(new Request('http://localhost/api/readme.md'));
    expect(explicitEndpointRes.status).toBe(200);
    expect(await explicitEndpointRes.text()).toBe('# Explicit Endpoint Markdown\n');
  });

  it('prerenders dynamic entries() from SeaKit config and route modules with dual HTML + .md files and passes strict adapterStatic', async () => {
    const root = makeTempDir();
    const clientDir = path.join(root, 'dist/client');
    const serverDir = path.join(root, 'dist/server');
    const prerenderedDir = path.join(root, 'dist/prerendered');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.mkdirSync(serverDir, { recursive: true });
    fs.writeFileSync(path.join(clientDir, 'app.js'), 'console.log(1);');
    fs.writeFileSync(path.join(serverDir, 'manifest.mjs'), 'export default {};');

    const resolvedConfig = resolveSeaConfig(
      {
        kit: {
          prerender: {
            crawl: false,
            entries: {
              '/docs/[slug]': async () => ['getting-started', 'content-negotiation'],
            },
            formats: ['html', 'md'],
          },
          contentNegotiation: true,
        },
      },
      root
    );

    const manifest = createDocsManifest();
    const handler = createSeaHandler(manifest, {
      contentNegotiation: resolvedConfig.contentNegotiation,
    });

    const pages = await prerenderSite({
      manifest,
      handler,
      outDir: prerenderedDir,
      config: resolvedConfig.prerender,
      contentNegotiation: resolvedConfig.contentNegotiation,
    });

    const routePaths = pages.map((p) => p.routePath).sort();
    expect(routePaths).toEqual(['/', '/docs/content-negotiation', '/docs/getting-started']);

    // Verify both HTML and .md files exist without any post-build script
    expect(fs.existsSync(path.join(prerenderedDir, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'index.md'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'docs/getting-started/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'docs/getting-started.md'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'docs/getting-started/__data.json'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'docs/content-negotiation.md'))).toBe(true);

    const homeMd = fs.readFileSync(path.join(prerenderedDir, 'index.md'), 'utf8');
    expect(homeMd).toContain('title: "SeaKit Docs"');
    expect(homeMd).toContain('# Welcome to SeaKit');

    // Verify adapterStatic strict mode succeeds when dynamic route is satisfied via entries()
    const staticManifest = { ...manifest, endpoints: [] };
    const builder = createSeaBuilder({
      config: resolvedConfig,
      manifest: staticManifest,
      prerendered: pages,
      clientDir,
      serverDir,
      prerenderedDir,
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });

    await expect(
      adapterStatic({ pages: 'static-out', strict: true }).adapt(builder)
    ).resolves.toBeUndefined();
    expect(fs.existsSync(path.join(root, 'static-out/docs/getting-started.md'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'static-out/docs/getting-started/index.html'))).toBe(true);
  });

  it('builds a fullstack project with sea.config.ts entries() + contentNegotiation and serves HTML + .md via adapterNode', async () => {
    const root = makeTempDir('sea-kit-dual-e2e-');
    const files: Record<string, string> = {
      'sea.config.ts': `
        import { defineConfig } from '@sea/kit';
        export default defineConfig({
          kit: {
            prerender: {
              crawl: false,
              entries: {
                '/docs/[slug]': ['intro', 'agents'],
              },
              formats: ['html', 'md'],
            },
            contentNegotiation: true,
          },
        });
      `,
      'index.html':
        '<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>',
      'src/main.ts': `
        import { mount } from '@sea/runtime';
        import router, { RouterView } from 'virtual:sea-router';
        mount(() => RouterView({ router }), document.getElementById('app')!);
      `,
      'src/pages/index.sea': '<template><main><h1>Docs Home</h1></main></template>',
      'src/pages/index.server.ts': 'export const prerender = true;',
      'src/pages/docs/[slug].sea':
        '<script>import { useRouteData } from "@sea/kit"; const data = useRouteData();</script><template><main><h1>{data?.heading ?? "Doc"}</h1><p>{data?.summary ?? ""}</p></main></template>',
      'src/pages/docs/[slug].server.ts': `
        export const load = async ({ params }) => ({
          heading: 'Guide: ' + params.slug,
          summary: 'Details for ' + params.slug,
        });
      `,
    };

    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(root, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, 'utf8');
    }

    const nm = path.join(root, 'node_modules');
    const nmSea = path.join(nm, '@sea');
    fs.mkdirSync(nmSea, { recursive: true });
    const packagesDir = path.resolve(process.cwd(), 'packages');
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
    for (const dep of ['vite', 'magic-string', 'esbuild']) {
      const depSrc = path.resolve(process.cwd(), 'node_modules', dep);
      if (fs.existsSync(depSrc)) {
        fs.symlinkSync(depSrc, path.join(nm, dep), 'dir');
      }
    }

    const loaded = await loadSeaConfig(root);
    expect(loaded.contentNegotiation?.enabled).toBe(true);

    const buildRes = await buildFullstackProject({
      root,
      adapter: adapterNode(),
      log: () => {},
    });

    expect(buildRes.prerenderedCount).toBe(3);

    const buildDir = path.join(root, 'build');
    expect(fs.existsSync(path.join(buildDir, 'prerendered/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/index.md'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/docs/intro/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/docs/intro.md'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/docs/agents.md'))).toBe(true);

    const nodeMod = await import(`${pathToFileURL(path.join(buildDir, 'index.js')).href}?t=${Date.now()}`);
    const listener = nodeMod.createNodeRequestListener();

    // Browser gets HTML with Vary: Accept
    const htmlResp = await invokeNodeListener(listener, '/docs/intro', {
      accept: 'text/html',
    });
    expect(htmlResp.status).toBe(200);
    expect(String(htmlResp.headers['content-type'])).toContain('text/html');
    expect(String(htmlResp.headers['vary']).toLowerCase()).toContain('accept');
    expect(htmlResp.body).toContain('Guide: intro');

    // AI agent gets static .md via Accept: text/markdown
    const negResp = await invokeNodeListener(listener, '/docs/intro', {
      accept: 'text/markdown',
    });
    expect(negResp.status).toBe(200);
    expect(String(negResp.headers['content-type'])).toContain('text/markdown');
    expect(String(negResp.headers['vary']).toLowerCase()).toContain('accept');
    expect(negResp.body).toContain('# Guide: intro');
    expect(negResp.body).toContain('Details for intro');

    // AI agent gets static .md via /docs/agents.md
    const extResp = await invokeNodeListener(listener, '/docs/agents.md');
    expect(extResp.status).toBe(200);
    expect(String(extResp.headers['content-type'])).toContain('text/markdown');
    expect(extResp.body).toContain('# Guide: agents');
  });
});
