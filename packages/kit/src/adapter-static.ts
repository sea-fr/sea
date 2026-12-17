import fs from 'node:fs';
import path from 'node:path';
import {
  ROUTE_MANIFEST_VERSION,
  createRouteMatcher,
  type CompiledRouteRecord,
} from '@sea/router';
import type { PrerenderedPage, SeaAdapter, SeaBuilder } from './types';

export interface StaticPrecompressOptions {
  readonly gzip?: boolean;
  readonly brotli?: boolean;
  readonly minBytes?: number;
  readonly extensions?: readonly string[];
}

export interface StaticSitemapOptions {
  /** Canonical public site origin used in `<loc>` URLs (e.g. `'https://example.com'`). Defaults to `'https://example.com'` if omitted when `sitemap: true`. */
  readonly hostname?: string;
  /** Route path patterns or RegExps to exclude from `sitemap.xml` (e.g. `['/404', /^\/internal/]`). */
  readonly exclude?: readonly (string | RegExp)[];
  readonly changefreq?:
    | 'always'
    | 'hourly'
    | 'daily'
    | 'weekly'
    | 'monthly'
    | 'yearly'
    | 'never';
  readonly priority?: number;
  /** Output filename inside `pages`. Defaults to `'sitemap.xml'`. */
  readonly filename?: string;
  /** Optional ISO-8601 `lastmod` timestamp (defaults to build date `YYYY-MM-DD`). */
  readonly lastmod?: string;
}

export interface StaticRobotsOptions {
  readonly userAgent?: string;
  readonly allow?: readonly string[];
  readonly disallow?: readonly string[];
  /** Explicit sitemap URL or `true` to reference the generated `sitemap.xml`. */
  readonly sitemap?: boolean | string;
}

export interface StaticAdapterOptions {
  /** Destination directory for prerendered HTML pages. Defaults to `'build'`. */
  readonly pages?: string;
  /** Destination directory for built static assets. Defaults to `pages`. */
  readonly assets?: string;
  /** Optional SPA fallback filename (e.g. `'200.html'`, `'404.html'`, `'index.html'`). */
  readonly fallback?: string;
  /** Throw an error if dynamic non-prerendered routes exist without a fallback. Defaults to `true`. */
  readonly strict?: boolean;
  /** Emit `.gz` and `.br` precompressed companion assets for CDN / nginx / Caddy static serving. */
  readonly precompress?: boolean | StaticPrecompressOptions;
  /** Automatically generate `sitemap.xml` from all prerendered 2xx routes. */
  readonly sitemap?: boolean | StaticSitemapOptions;
  /** Automatically generate `robots.txt` alongside `sitemap.xml`. */
  readonly robots?: boolean | string | StaticRobotsOptions;
  /** Optional custom `404.html` HTML content or `true` to ensure a `404.html` file always exists if not prerendered. */
  readonly notFound?: boolean | string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function assertSafeChildPath(baseDir: string, relativeName: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeName);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
  ) {
    throw new Error(`@sea/kit/adapter-static: unsafe output path rejected ("${relativeName}").`);
  }
  return resolvedTarget;
}

function isExcludedFromSitemap(
  routePath: string,
  excludes?: readonly (string | RegExp)[]
): boolean {
  if (!excludes || excludes.length === 0) return false;
  for (const rule of excludes) {
    if (typeof rule === 'string') {
      if (routePath === rule || routePath.startsWith(`${rule.replace(/\/+$/, '')}/`)) {
        return true;
      }
    } else if (rule instanceof RegExp) {
      if (rule.global || rule.sticky) rule.lastIndex = 0;
      if (rule.test(routePath)) return true;
    }
  }
  return false;
}

function buildSitemapXml(
  pages: readonly PrerenderedPage[],
  basePath: string,
  opts: StaticSitemapOptions
): { xml: string; sitemapUrl: string } {
  const cleanHost = (opts.hostname ?? 'https://example.com').replace(/\/+$/, '');
  const cleanBase = basePath && basePath !== '/' ? `/${basePath.replace(/^\/+|\/+$/g, '')}` : '';
  const filename = opts.filename ?? 'sitemap.xml';
  const lastmod = opts.lastmod ?? new Date().toISOString().slice(0, 10);
  const seenUrls = new Set<string>();
  const entries: string[] = [];

  for (const page of pages) {
    if (page.status < 200 || page.status >= 400) continue;
    if (isExcludedFromSitemap(page.routePath, opts.exclude)) continue;
    const rel = page.routePath === '/' ? '/' : `/${page.routePath.replace(/^\/+/, '')}`;
    const fullPath = `${cleanBase}${rel === '/' && cleanBase ? '/' : rel}`;
    const loc = `${cleanHost}${fullPath}`;
    if (seenUrls.has(loc)) continue;
    seenUrls.add(loc);

    const lines = [
      '  <url>',
      `    <loc>${escapeXml(loc)}</loc>`,
      `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
    ];
    if (opts.changefreq) {
      lines.push(`    <changefreq>${escapeXml(opts.changefreq)}</changefreq>`);
    }
    if (opts.priority !== undefined) {
      const clamped = Math.max(0, Math.min(1, opts.priority));
      lines.push(`    <priority>${clamped.toFixed(1)}</priority>`);
    }
    lines.push('  </url>');
    entries.push(lines.join('\n'));
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');

  const sitemapUrl = `${cleanHost}${cleanBase}/${filename.replace(/^\/+/, '')}`;
  return { xml, sitemapUrl };
}

function buildRobotsTxt(
  robotsOpt: boolean | string | StaticRobotsOptions,
  autoSitemapUrl?: string
): string {
  if (typeof robotsOpt === 'string') {
    return robotsOpt.endsWith('\n') ? robotsOpt : `${robotsOpt}\n`;
  }

  const cfg: StaticRobotsOptions = typeof robotsOpt === 'object' ? robotsOpt : {};
  const lines = [`User-agent: ${cfg.userAgent ?? '*'}`];

  const allows = cfg.allow ?? (cfg.disallow ? [] : ['/']);
  for (const a of allows) {
    lines.push(`Allow: ${a}`);
  }
  if (cfg.disallow) {
    for (const d of cfg.disallow) {
      lines.push(`Disallow: ${d}`);
    }
  }

  if (typeof cfg.sitemap === 'string') {
    lines.push(`Sitemap: ${cfg.sitemap}`);
  } else if (cfg.sitemap !== false && autoSitemapUrl) {
    lines.push(`Sitemap: ${autoSitemapUrl}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Official SeaKit Static Site Generation (SSG) Adapter.
 * Emits purely static HTML, `.md` companions (when configured), `/__data.json` payloads,
 * `404.html`, `sitemap.xml`, `robots.txt`, gzip/brotli precompressed assets, and optional SPA fallback.
 */
export function adapterStatic(options: StaticAdapterOptions = {}): SeaAdapter {
  const pagesDirName = options.pages ?? 'build';
  const assetsDirName = options.assets ?? pagesDirName;
  const strict = options.strict ?? true;

  return {
    name: '@sea/kit/adapter-static',
    async adapt(builder: SeaBuilder): Promise<void> {
      const prerenderedSet = new Set(builder.prerendered.map((p) => p.routePath));
      const prerenderedRouteIds = new Set(
        builder.prerendered
          .map((p) => p.routeId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      );

      if (builder.prerendered.length > 0 && builder.manifest.routes.length > 0) {
        const matcher = createRouteMatcher({
          version: ROUTE_MANIFEST_VERSION,
          base: builder.manifest.base ?? '/',
          routes: builder.manifest.routes as unknown as readonly CompiledRouteRecord[],
          paramMatchers: builder.manifest.paramMatchers,
          preSorted: true,
        });
        for (const page of builder.prerendered) {
          const matched = matcher.match(page.routePath);
          if (!matched.isNotFound) {
            prerenderedRouteIds.add(matched.route.id);
          }
        }
      }

      const dynamicRoutes = builder.manifest.routes.filter(
        (r) => !prerenderedSet.has(r.fullPath) && !prerenderedRouteIds.has(r.id)
      );

      if (
        strict &&
        !options.fallback &&
        (dynamicRoutes.length > 0 || builder.manifest.endpoints.length > 0)
      ) {
        const missing = dynamicRoutes
          .map((r) => r.fullPath)
          .concat(builder.manifest.endpoints.map((e) => e.fullPath));
        throw new Error(
          `@sea/kit/adapter-static: routes remain non-prerendered (${missing.join(', ')}). Export \`export const prerender = true\` on static pages, configure \`prerender.entries\`, or set \`fallback: 'index.html'\` / \`strict: false\`.`
        );
      }

      const pagesOut = path.resolve(builder.config.root, pagesDirName);
      const assetsOut = path.resolve(builder.config.root, assetsDirName);

      builder.rimraf(pagesOut);
      if (assetsOut !== pagesOut) {
        builder.rimraf(assetsOut);
      }
      builder.mkdirp(pagesOut);
      builder.mkdirp(assetsOut);

      builder.writeClient(assetsOut);
      builder.writePrerendered(pagesOut);

      if (options.fallback) {
        const fallbackDest = assertSafeChildPath(pagesOut, options.fallback);
        const indexClientHtml = path.join(assetsOut, 'index.html');
        if (fs.existsSync(indexClientHtml)) {
          builder.writeFile(fallbackDest, fs.readFileSync(indexClientHtml, 'utf8'));
        } else {
          builder.writeFile(
            fallbackDest,
            `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Sea App</title></head><body><div id="app"></div></body></html>`
          );
        }
      } else if (options.notFound) {
        const notFoundDest = path.join(pagesOut, '404.html');
        if (!fs.existsSync(notFoundDest)) {
          const content =
            typeof options.notFound === 'string'
              ? options.notFound
              : `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>404 Not Found</title></head><body><main><h1>404</h1><p>Page not found.</p></main></body></html>`;
          builder.writeFile(notFoundDest, content);
        }
      }

      let generatedSitemapUrl: string | undefined;
      if (options.sitemap) {
        const sitemapOpts: StaticSitemapOptions =
          typeof options.sitemap === 'object' ? options.sitemap : {};
        const sitemapDest = assertSafeChildPath(
          pagesOut,
          sitemapOpts.filename ?? 'sitemap.xml'
        );
        const { xml, sitemapUrl } = buildSitemapXml(
          builder.prerendered,
          builder.manifest.base ?? builder.config.base ?? '/',
          sitemapOpts
        );
        generatedSitemapUrl = sitemapUrl;
        builder.writeFile(sitemapDest, xml);
      }

      if (options.robots) {
        const robotsDest = path.join(pagesOut, 'robots.txt');
        const robotsTxt = buildRobotsTxt(options.robots, generatedSitemapUrl);
        builder.writeFile(robotsDest, robotsTxt);
      }

      if (options.precompress && builder.compress) {
        const compressOpts =
          typeof options.precompress === 'object' ? options.precompress : undefined;
        await builder.compress(pagesOut, compressOpts);
        if (assetsOut !== pagesOut) {
          await builder.compress(assetsOut, compressOpts);
        }
      }

      builder.log.info(
        `@sea/kit/adapter-static emitted ${builder.prerendered.length} prerendered page(s) to ${pagesDirName}`
      );
    },
  };
}

export default adapterStatic;
