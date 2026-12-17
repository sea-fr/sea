import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  adapterStatic,
  buildCacheControlHeader,
  computeWeakEtag,
  createMemoryIsrStore,
  createSeaBuilder,
  createSeaHandler,
  json,
  matchesIfNoneMatch,
  prerenderSite,
  resolveSeaConfig,
  setCacheControlHeaders,
  type ServerManifest,
} from '../src/index';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'sea-static-cache-test-'): string {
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

describe('@sea/kit — Full Static Adapter (SSG) & Per-Route HTTP Caching / ETag / ISR', () => {
  it('supports wildcard entries:["*"] full SSG, trailingSlash:"never", 404.html, sitemap.xml, robots.txt & gzip/brotli precompression', async () => {
    const root = makeTempDir();
    const clientDir = path.join(root, 'dist/client');
    const serverDir = path.join(root, 'dist/server');
    const prerenderedDir = path.join(root, 'dist/prerendered');
    fs.mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
    fs.mkdirSync(serverDir, { recursive: true });
    fs.writeFileSync(
      path.join(clientDir, 'assets/app.js'),
      'export const boot = () => console.log("sea-ssg-ready-payload");\n'.repeat(20)
    );
    fs.writeFileSync(path.join(serverDir, 'manifest.mjs'), 'export default {};');

    const manifest: ServerManifest = {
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
          meta: { title: 'Home' },
          component: {
            kind: 'sync',
            id: 'home_cmp',
            component: () => '<main><h1>Home Page</h1><a href="/about">About</a></main>' as unknown as Node,
          },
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
          meta: { title: 'About Us' },
          component: {
            kind: 'sync',
            id: 'about_cmp',
            component: () => '<main><h1>About Sea</h1></main>' as unknown as Node,
          },
          // Note: NO explicit `export const prerender = true` — discovered via `entries: ['*']`
        },
        {
          id: 'internal',
          fullPath: '/internal',
          segments: [{ raw: 'internal', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'internal_cmp',
            component: () => '<main>Internal</main>' as unknown as Node,
          },
        },
      ],
      endpoints: [],
      notFound: {
        id: 'not_found',
        fullPath: '/404',
        segments: [{ raw: '404', kind: 'static' }],
        score: 0,
        isIndex: false,
        isCatchAll: false,
        isNotFound: true,
        layoutChain: [],
        guardChain: [],
        meta: { title: 'Custom 404' },
        component: {
          kind: 'sync',
          id: 'nf_cmp',
          component: () => '<main><h1>404 Missing Page</h1></main>' as unknown as Node,
        },
      },
    };

    const resolvedConfig = resolveSeaConfig(
      {
        kit: {
          prerender: {
            crawl: false,
            entries: ['*'],
            trailingSlash: 'never',
            emitNotFound: true,
          },
        },
      },
      root
    );

    const handler = createSeaHandler(manifest);
    const pages = await prerenderSite({
      manifest,
      handler,
      outDir: prerenderedDir,
      config: resolvedConfig.prerender,
    });

    expect(pages.map((p) => p.routePath).sort()).toEqual(['/', '/about', '/internal']);
    expect(fs.existsSync(path.join(prerenderedDir, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, 'about.html'))).toBe(true);
    expect(fs.existsSync(path.join(prerenderedDir, '404.html'))).toBe(true);
    expect(fs.readFileSync(path.join(prerenderedDir, '404.html'), 'utf8')).toContain(
      '404 Missing Page'
    );

    const builder = createSeaBuilder({
      config: resolvedConfig,
      manifest,
      prerendered: pages,
      clientDir,
      serverDir,
      prerenderedDir,
      log: { info: () => {}, warn: () => {}, error: () => {} },
    });

    await adapterStatic({
      pages: 'dist-static',
      strict: true,
      sitemap: {
        hostname: 'https://docs.sea.example',
        exclude: ['/internal', '/404'],
        changefreq: 'weekly',
        priority: 0.8,
        lastmod: '2026-12-15',
      },
      robots: {
        disallow: ['/internal'],
      },
      precompress: {
        minBytes: 64,
      },
    }).adapt(builder);

    const outDir = path.join(root, 'dist-static');
    expect(fs.existsSync(path.join(outDir, 'index.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'about.html'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, '404.html'))).toBe(true);

    const sitemapXml = fs.readFileSync(path.join(outDir, 'sitemap.xml'), 'utf8');
    expect(sitemapXml).toContain('<loc>https://docs.sea.example/</loc>');
    expect(sitemapXml).toContain('<loc>https://docs.sea.example/about</loc>');
    expect(sitemapXml).not.toContain('/internal');
    expect(sitemapXml).not.toContain('/404');
    expect(sitemapXml).toContain('<changefreq>weekly</changefreq>');
    expect(sitemapXml).toContain('<priority>0.8</priority>');

    const robotsTxt = fs.readFileSync(path.join(outDir, 'robots.txt'), 'utf8');
    expect(robotsTxt).toContain('Disallow: /internal');
    expect(robotsTxt).toContain('Sitemap: https://docs.sea.example/sitemap.xml');

    // Verify valid gzip and brotli precompressed companion assets
    const gzPath = path.join(outDir, 'assets/app.js.gz');
    const brPath = path.join(outDir, 'assets/app.js.br');
    expect(fs.existsSync(gzPath)).toBe(true);
    expect(fs.existsSync(brPath)).toBe(true);
    expect(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8')).toContain(
      'sea-ssg-ready-payload'
    );
    expect(zlib.brotliDecompressSync(fs.readFileSync(brPath)).toString('utf8')).toContain(
      'sea-ssg-ready-payload'
    );

    // Reject path traversal in fallback / sitemap filenames
    await expect(
      adapterStatic({ pages: 'bad-static', fallback: '../../etc/passwd', strict: false }).adapt(
        builder
      )
    ).rejects.toThrow(/unsafe output path/i);
  });

  it('supports layout-to-page cache inheritance, weak ETag + 304 Not Modified, varyHeaders ISR isolation & staleIfError', async () => {
    let clockMs = 5_000_000;
    let renderCount = 0;
    const isrStore = createMemoryIsrStore({ now: () => clockMs });

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'marketing_article',
          fullPath: '/articles/:slug',
          segments: [
            { raw: 'articles', kind: 'static' },
            { raw: ':slug', kind: 'dynamic', name: 'slug' },
          ],
          score: 20,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          layoutServerChain: [
            {
              id: 'root_layout',
              load: async () => ({
                cache: {
                  scope: 'public',
                  maxAge: 30,
                  sMaxAge: 300,
                  staleIfError: 600,
                  vary: ['Accept-Language'],
                },
                load: async () => ({ brand: 'Sea' }),
              }),
            },
          ],
          meta: {},
          component: {
            kind: 'sync',
            id: 'article_cmp',
            component: () => '<main><article>Article Body</article></main>' as unknown as Node,
          },
          loadServer: async () => ({
            load: async ({ params }) => ({ slug: params.slug }),
          }),
        },
        {
          id: 'account_page',
          fullPath: '/account',
          segments: [{ raw: 'account', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          layoutServerChain: [
            {
              id: 'root_layout',
              load: async () => ({
                cache: { scope: 'public', maxAge: 120, sMaxAge: 600 },
              }),
            },
          ],
          meta: {},
          component: {
            kind: 'sync',
            id: 'account_cmp',
            component: () => '<main>Account</main>' as unknown as Node,
          },
          loadServer: async () => ({
            // Override inherited public cache with strict no-store
            cache: 'no-store',
            load: async () => ({ account: 'secret' }),
          }),
        },
        {
          id: 'localized_isr',
          fullPath: '/localized',
          segments: [{ raw: 'localized', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'loc_cmp',
            component: () => '<main>Localized ISR</main>' as unknown as Node,
          },
          loadServer: async () => ({
            isr: {
              expiration: 30,
              staleWhileRevalidate: 120,
              staleIfError: 3600,
              varyHeaders: ['accept-language'],
            },
            load: async ({ request }) => {
              renderCount++;
              return {
                lang: request.headers.get('accept-language') ?? 'en',
                renderCount,
              };
            },
          }),
        },
      ],
      endpoints: [
        {
          id: 'imperative_cache_api',
          fullPath: '/api/config',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'config', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            GET: async (event) => {
              setCacheControlHeaders(event, {
                scope: 'public',
                maxAge: 60,
                sMaxAge: 600,
                vary: 'Accept-Encoding',
              });
              return json({ env: 'prod', version: 7 });
            },
          }),
        },
      ],
    };

    const handler = createSeaHandler(manifest, {
      streaming: false,
      etag: true,
      isr: { store: isrStore, now: () => clockMs },
      contentNegotiation: true,
    });

    // 1. Inherited HTTP Cache-Control + merged Vary (accept + Accept-Language) + weak ETag -> 304
    const artRes = await handler(new Request('https://cache.sea.test/articles/hello'));
    expect(artRes.status).toBe(200);
    expect(artRes.headers.get('cache-control')).toBe(
      buildCacheControlHeader({
        scope: 'public',
        maxAge: 30,
        sMaxAge: 300,
        staleIfError: 600,
      })
    );
    expect(artRes.headers.get('vary')?.toLowerCase()).toContain('accept-language');
    expect(artRes.headers.get('vary')?.toLowerCase()).toContain('accept');
    const artEtag = artRes.headers.get('etag');
    expect(artEtag).toMatch(/^W\/"[0-9a-f]+-[0-9a-f]+"$/);

    const art304 = await handler(
      new Request('https://cache.sea.test/articles/hello', {
        headers: { 'if-none-match': artEtag! },
      })
    );
    expect(art304.status).toBe(304);
    expect(art304.headers.get('etag')).toBe(artEtag);
    expect(await art304.text()).toBe('');

    // 2. Child page overrides layout public cache with `cache: 'no-store'` (and no ETag)
    const accRes = await handler(new Request('https://cache.sea.test/account'));
    expect(accRes.status).toBe(200);
    expect(accRes.headers.get('cache-control')).toBe('no-store');
    expect(accRes.headers.get('etag')).toBeNull();

    // 3. Per-route ISR `varyHeaders: ['accept-language']` + `stale-if-error` + ETag 304 on ISR HIT
    const enMiss = await handler(
      new Request('https://cache.sea.test/localized', {
        headers: { 'accept-language': 'en-US' },
      })
    );
    expect(enMiss.status).toBe(200);
    expect(enMiss.headers.get('x-sea-cache')).toBe('MISS');
    expect(enMiss.headers.get('cache-control')).toBe(
      'public, max-age=0, s-maxage=30, stale-while-revalidate=120, stale-if-error=3600'
    );
    expect(enMiss.headers.get('vary')?.toLowerCase()).toContain('accept-language');
    const enEtag = enMiss.headers.get('etag')!;
    expect(enEtag).toBeTruthy();
    expect(await enMiss.text()).toContain('"lang":"en-US"');

    // Different Accept-Language header gets isolated ISR entry (MISS, not poisoned by en-US!)
    const idMiss = await handler(
      new Request('https://cache.sea.test/localized', {
        headers: { 'accept-language': 'id-ID' },
      })
    );
    expect(idMiss.headers.get('x-sea-cache')).toBe('MISS');
    expect(await idMiss.text()).toContain('"lang":"id-ID"');
    expect(renderCount).toBe(2);

    // Same Accept-Language + matching If-None-Match returns 304 directly from ISR HIT without re-running loader
    const en304 = await handler(
      new Request('https://cache.sea.test/localized', {
        headers: {
          'accept-language': 'en-US',
          'if-none-match': enEtag,
        },
      })
    );
    expect(en304.status).toBe(304);
    expect(en304.headers.get('x-sea-cache')).toBe('HIT');
    expect(renderCount).toBe(2);

    // 4. Imperative setCacheControlHeaders() on endpoint + automatic ETag/304
    const apiRes = await handler(new Request('https://cache.sea.test/api/config'));
    expect(apiRes.status).toBe(200);
    expect(apiRes.headers.get('cache-control')).toBe('public, max-age=60, s-maxage=600');
    expect(apiRes.headers.get('vary')).toBe('Accept-Encoding');
    const apiEtag = apiRes.headers.get('etag');
    expect(apiEtag).toBe(computeWeakEtag(await apiRes.clone().text()));
    expect(matchesIfNoneMatch(`W/"deadbeef", ${apiEtag}`, apiEtag!)).toBe(true);

    const api304 = await handler(
      new Request('https://cache.sea.test/api/config', {
        headers: { 'if-none-match': apiEtag! },
      })
    );
    expect(api304.status).toBe(304);
  });
});
