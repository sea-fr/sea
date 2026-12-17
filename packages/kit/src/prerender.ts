import fs from 'node:fs';
import path from 'node:path';
import type { SeaRequestHandler } from './handler';
import {
  htmlToMarkdown,
  normalizeContentNegotiationConfig,
  normalizeRoutePattern,
  resolveRouteEntrySeedToPath,
  shouldPrerenderMarkdown,
} from './markdown';
import type {
  ContentNegotiationConfig,
  PrerenderConfig,
  PrerenderEntrySeed,
  PrerenderRouteEntriesInput,
  PrerenderedPage,
  ServerManifest,
  ServerManifestRoute,
  TrailingSlashMode,
} from './types';

const LINK_HREF_RE = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

function extractInternalLinks(
  html: string,
  origin: string,
  base: string
): string[] {
  const discovered: string[] = [];
  LINK_HREF_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = LINK_HREF_RE.exec(html)) !== null) {
    const rawHref = (match[1] ?? match[2] ?? '').trim();
    if (!rawHref) continue;
    if (
      rawHref.startsWith('#') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:') ||
      rawHref.startsWith('javascript:') ||
      rawHref.startsWith('data:')
    ) {
      continue;
    }

    try {
      const parsed = new URL(rawHref, origin);
      if (parsed.origin !== origin) continue;
      let pathname = parsed.pathname;
      if (base && base !== '/') {
        const cleanBase = base.replace(/\/+$/, '');
        if (!pathname.startsWith(cleanBase)) continue;
        pathname = pathname.slice(cleanBase.length) || '/';
      }
      // Skip obvious static asset links
      if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|pdf|zip)$/i.test(pathname)) {
        continue;
      }
      discovered.push(pathname);
    } catch {
      // Ignore malformed URLs
    }
  }

  return discovered;
}

function routePathToOutputFiles(
  routePath: string,
  outDir: string,
  trailingSlash: TrailingSlashMode = 'ignore'
): { htmlFile: string; dataFile: string; markdownFile: string } {
  const clean = routePath === '/' ? '' : routePath.replace(/^\/+|\/+$/g, '');
  const htmlRel = !clean
    ? 'index.html'
    : trailingSlash === 'never'
      ? `${clean}.html`
      : path.join(clean, 'index.html');
  const dataRel = clean ? path.join(clean, '__data.json') : '__data.json';
  const mdRel = clean ? `${clean}.md` : 'index.md';
  return {
    htmlFile: path.join(outDir, htmlRel),
    dataFile: path.join(outDir, dataRel),
    markdownFile: path.join(outDir, mdRel),
  };
}

function safeWriteFile(baseDir: string, targetFile: string, content: string): void {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetFile);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(`${resolvedBase}${path.sep}`)
  ) {
    throw new Error(`Unsafe prerender output path rejected: ${targetFile}`);
  }
  fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
  fs.writeFileSync(resolvedTarget, content, 'utf8');
}

async function resolveRouteEntriesInput(
  input: PrerenderRouteEntriesInput
): Promise<readonly PrerenderEntrySeed[]> {
  const raw = typeof input === 'function' ? await input() : input;
  return Array.isArray(raw) ? raw : [];
}

export interface PrerenderRunOptions {
  readonly manifest: ServerManifest;
  readonly handler: SeaRequestHandler;
  readonly outDir: string;
  readonly config?: PrerenderConfig;
  readonly contentNegotiation?: ContentNegotiationConfig | boolean;
  readonly origin?: string;
}

/**
 * Crawls & prerenders static / SSG routes (`export const prerender = true | 'auto'` and
 * dynamic `entries()` seeds from route modules or `sea.config.ts`) into HTML files,
 * `/__data.json` payloads, and optional companion `.md` documents for AI agents.
 */
export async function prerenderSite(
  options: PrerenderRunOptions
): Promise<PrerenderedPage[]> {
  const cfg = options.config ?? {};
  if (cfg.enabled === false) return [];

  const negConfig = normalizeContentNegotiationConfig(options.contentNegotiation, cfg);
  const emitMarkdown = shouldPrerenderMarkdown(cfg, negConfig);
  const emitHtml = !cfg.formats || cfg.formats.length === 0 || cfg.formats.includes('html');

  const origin = options.origin ?? 'http://sea.prerender';
  const base = options.manifest.base ?? '/';
  const cleanBase = base === '/' ? '' : base.replace(/\/+$/, '');
  const crawl = cfg.crawl !== false;
  const handleHttpError = cfg.handleHttpError ?? 'fail';

  const queue: Array<{ path: string; referrer?: string; explicit: boolean; routeId?: string }> = [];
  const seen = new Set<string>();
  const explicitPaths = new Set<string>();
  const results: PrerenderedPage[] = [];

  const enqueue = (
    routePath: string,
    referrer?: string,
    explicit = false,
    routeId?: string
  ): void => {
    const normalized = routePath === '/' ? '/' : `/${routePath.replace(/^\/+|\/+$/g, '')}`;
    if (explicit) explicitPaths.add(normalized);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    queue.push({ path: normalized, referrer, explicit, routeId });
  };

  // Parse config.entries (supports string[], () => string[], or { '/docs/[slug]': entries })
  const configRouteEntriesMap = new Map<
    string,
    { rawPattern: string; input: PrerenderRouteEntriesInput; consumed: boolean }
  >();
  const configFlatEntries: string[] = [];
  let prerenderAllStatic = cfg.default === true;

  if (cfg.entries) {
    if (typeof cfg.entries === 'function') {
      const generated = await cfg.entries();
      for (const item of generated) {
        if (typeof item === 'string' && item.trim()) {
          const t = item.trim();
          if (t === '*') prerenderAllStatic = true;
          else configFlatEntries.push(t);
        }
      }
    } else if (Array.isArray(cfg.entries)) {
      for (const item of cfg.entries) {
        if (typeof item === 'function') {
          const produced = await item();
          if (Array.isArray(produced)) {
            for (const sub of produced) {
              if (typeof sub === 'string' && sub.trim()) {
                const t = sub.trim();
                if (t === '*') prerenderAllStatic = true;
                else configFlatEntries.push(t);
              }
            }
          } else if (typeof produced === 'string' && produced.trim()) {
            const t = produced.trim();
            if (t === '*') prerenderAllStatic = true;
            else configFlatEntries.push(t);
          }
        } else if (typeof item === 'string' && item.trim()) {
          const t = item.trim();
          if (t === '*') prerenderAllStatic = true;
          else configFlatEntries.push(t);
        }
      }
    } else if (typeof cfg.entries === 'object') {
      for (const [pattern, entryInput] of Object.entries(cfg.entries)) {
        const normalizedPattern = normalizeRoutePattern(pattern);
        configRouteEntriesMap.set(normalizedPattern, {
          rawPattern: pattern,
          input: entryInput,
          consumed: false,
        });
      }
    }
  }

  // Seed static prerenderable routes and dynamic `entries()` seeds
  const routePrerenderFlags = new Map<string, boolean | 'auto'>();
  const routeTrailingSlashMap = new Map<string, TrailingSlashMode>();

  for (const route of options.manifest.routes) {
    let prerenderFlag: boolean | 'auto' | undefined = undefined;
    let routeMod: Awaited<ReturnType<NonNullable<ServerManifestRoute['loadServer']>>> | undefined;

    if (route.layoutServerChain && route.layoutServerChain.length > 0) {
      for (const lse of route.layoutServerChain) {
        const lMod = await lse.load();
        if (lMod.prerender !== undefined) {
          prerenderFlag = lMod.prerender;
        }
      }
    }

    if (route.loadServer) {
      routeMod = await route.loadServer();
      if (routeMod.prerender !== undefined) {
        prerenderFlag = routeMod.prerender;
      }
    }

    if (route.meta && typeof route.meta.prerender !== 'undefined' && prerenderFlag === undefined) {
      prerenderFlag = route.meta.prerender as boolean | 'auto';
    }

    if (prerenderFlag !== undefined) {
      routePrerenderFlags.set(route.fullPath, prerenderFlag);
    }

    if (prerenderFlag === false) {
      continue;
    }

    const isStaticPattern = !route.fullPath.includes(':') && !route.fullPath.includes('*');
    const normalizedRoutePattern = normalizeRoutePattern(route.fullPath);
    const configRouteEntry = configRouteEntriesMap.get(normalizedRoutePattern);
    const effectiveTrailingSlash = routeMod?.trailingSlash ?? cfg.trailingSlash;
    if (effectiveTrailingSlash && isStaticPattern) {
      routeTrailingSlashMap.set(route.fullPath, effectiveTrailingSlash);
    }

    if (isStaticPattern) {
      if (
        prerenderFlag === true ||
        (prerenderAllStatic && prerenderFlag === undefined)
      ) {
        enqueue(route.fullPath, undefined, true, route.id);
      } else if (prerenderFlag === 'auto') {
        enqueue(route.fullPath, undefined, false, route.id);
      }
    }

    // Dynamic or catch-all route entries() from `.server.ts`
    if (routeMod?.entries) {
      const paramEntries = await routeMod.entries();
      for (const seed of paramEntries) {
        const resolved = resolveRouteEntrySeedToPath(route.fullPath, seed);
        if (effectiveTrailingSlash) {
          routeTrailingSlashMap.set(resolved, effectiveTrailingSlash);
        }
        enqueue(resolved, undefined, true, route.id);
      }
    }

    // Dynamic or static entries from `sea.config.ts` (`prerender.entries['/docs/[slug]']`)
    if (configRouteEntry) {
      configRouteEntry.consumed = true;
      const paramEntries = await resolveRouteEntriesInput(configRouteEntry.input);
      for (const seed of paramEntries) {
        const resolved = resolveRouteEntrySeedToPath(route.fullPath, seed);
        if (effectiveTrailingSlash) {
          routeTrailingSlashMap.set(resolved, effectiveTrailingSlash);
        }
        enqueue(resolved, undefined, true, route.id);
      }
    }
  }

  // Seed unconsumed route-map entries (e.g., when config maps a pattern directly)
  for (const [normalizedPattern, entry] of configRouteEntriesMap.entries()) {
    if (entry.consumed) continue;
    const paramEntries = await resolveRouteEntriesInput(entry.input);
    for (const seed of paramEntries) {
      const resolved = resolveRouteEntrySeedToPath(normalizedPattern, seed);
      enqueue(resolved, undefined, true);
    }
  }

  // Seed flat user-configured explicit entries
  for (const entry of configFlatEntries) {
    enqueue(entry, undefined, true);
  }

  while (queue.length > 0) {
    const item = queue.shift()!;
    const reqPath = `${cleanBase}${item.path === '/' ? '/' : item.path}`;
    const res = await options.handler(
      new Request(`${origin}${reqPath}`, {
        headers: { accept: 'text/html' },
      })
    );

    if (res.status >= 400) {
      const errInfo = {
        status: res.status,
        path: item.path,
        referrer: item.referrer,
        message: `Prerender failed with HTTP ${res.status} for route "${item.path}"${item.referrer ? ` (linked from "${item.referrer}")` : ''}.`,
      };
      if (typeof handleHttpError === 'function') {
        handleHttpError(errInfo);
      } else if (handleHttpError === 'fail') {
        throw new Error(errInfo.message);
      }
      continue;
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) continue;

    const html = await res.text();
    const isIsrManaged = res.headers.has('x-sea-cache');
    const explicitPrerender =
      item.explicit ||
      explicitPaths.has(item.path) ||
      routePrerenderFlags.get(item.path) === true;

    if (!isIsrManaged || explicitPrerender) {
      const itemTrailingSlash =
        routeTrailingSlashMap.get(item.path) ?? cfg.trailingSlash ?? 'ignore';
      const { htmlFile, dataFile, markdownFile } = routePathToOutputFiles(
        item.path,
        options.outDir,
        itemTrailingSlash
      );
      if (emitHtml) {
        safeWriteFile(options.outDir, htmlFile, html);
      }

      // Fetch companion `/__data.json` if server loader exists
      let writtenDataFile: string | undefined;
      const dataPath = `${cleanBase}${item.path === '/' ? '' : item.path}/__data.json`;
      const dataRes = await options.handler(new Request(`${origin}${dataPath}`));
      if (dataRes.ok) {
        const dataText = await dataRes.text();
        safeWriteFile(options.outDir, dataFile, dataText);
        writtenDataFile = dataFile;
      }

      // Emit companion `.md` output when dual HTML + Markdown output is enabled
      let writtenMarkdownFile: string | undefined;
      if (emitMarkdown) {
        let mdContent: string | undefined;
        const mdRes = await options.handler(
          new Request(`${origin}${reqPath}`, {
            headers: { accept: 'text/markdown' },
          })
        );
        if (
          mdRes.ok &&
          (mdRes.headers.get('content-type') ?? '').toLowerCase().includes('text/markdown')
        ) {
          mdContent = await mdRes.text();
        } else if (negConfig.markdown.transform) {
          mdContent = await negConfig.markdown.transform({
            html,
            routePath: item.path,
            params: {},
            url: new URL(`${origin}${reqPath}`),
          });
        } else {
          mdContent = htmlToMarkdown(html, {
            ...negConfig.markdown,
            url: item.path,
          });
        }

        safeWriteFile(options.outDir, markdownFile, mdContent);
        writtenMarkdownFile = markdownFile;
      }

      results.push({
        routePath: item.path,
        ...(item.routeId ? { routeId: item.routeId } : {}),
        htmlFile,
        dataFile: writtenDataFile,
        markdownFile: writtenMarkdownFile,
        status: res.status,
      });
    }

    if (crawl) {
      const links = extractInternalLinks(html, origin, base);
      for (const linkPath of links) {
        if (!seen.has(linkPath)) {
          enqueue(linkPath, item.path, false);
        }
      }
    }
  }

  // Emit static 404.html when manifest defines a custom notFound (`404.sea`) page
  if (emitHtml && cfg.emitNotFound !== false && options.manifest.notFound) {
    const notFoundPath = `${cleanBase}/__sea_404_prerender_probe__`;
    const notFoundRes = await options.handler(
      new Request(`${origin}${notFoundPath}`, {
        headers: { accept: 'text/html' },
      })
    );
    const nfCt = notFoundRes.headers.get('content-type') ?? '';
    if (nfCt.includes('text/html')) {
      const nfHtml = await notFoundRes.text();
      safeWriteFile(options.outDir, path.join(options.outDir, '404.html'), nfHtml);
    }
  }

  return results;
}
