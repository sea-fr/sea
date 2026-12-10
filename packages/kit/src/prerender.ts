import fs from 'node:fs';
import path from 'node:path';
import type { SeaRequestHandler } from './handler';
import type {
  PrerenderConfig,
  PrerenderedPage,
  ServerManifest,
  ServerManifestRoute,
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

function buildPathFromParams(
  pattern: string,
  params: Record<string, string>
): string {
  let out = pattern;
  for (const [k, v] of Object.entries(params)) {
    out = out.replace(new RegExp(`:${k}(?:=[a-zA-Z_$][a-zA-Z0-9_$-]*)?`, 'g'), encodeURIComponent(v));
    out = out.replace(
      new RegExp(`\\*${k}(?:=[a-zA-Z_$][a-zA-Z0-9_$-]*)?`, 'g'),
      v.split('/').map(encodeURIComponent).join('/')
    );
  }
  return out;
}

function routePathToOutputFiles(
  routePath: string,
  outDir: string
): { htmlFile: string; dataFile: string } {
  const clean = routePath === '/' ? '' : routePath.replace(/^\/+|\/+$/g, '');
  const htmlRel = clean ? path.join(clean, 'index.html') : 'index.html';
  const dataRel = clean ? path.join(clean, '__data.json') : '__data.json';
  return {
    htmlFile: path.join(outDir, htmlRel),
    dataFile: path.join(outDir, dataRel),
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

export interface PrerenderRunOptions {
  readonly manifest: ServerManifest;
  readonly handler: SeaRequestHandler;
  readonly outDir: string;
  readonly config?: PrerenderConfig;
  readonly origin?: string;
}

/**
 * Crawls & prerenders static / SSG routes (`export const prerender = true | 'auto'`)
 * into HTML files + `/__data.json` payloads ready for static or hybrid adapters.
 */
export async function prerenderSite(
  options: PrerenderRunOptions
): Promise<PrerenderedPage[]> {
  const cfg = options.config ?? {};
  if (cfg.enabled === false) return [];

  const origin = options.origin ?? 'http://sea.prerender';
  const base = options.manifest.base ?? '/';
  const cleanBase = base === '/' ? '' : base.replace(/\/+$/, '');
  const crawl = cfg.crawl !== false;
  const handleHttpError = cfg.handleHttpError ?? 'fail';

  const queue: Array<{ path: string; referrer?: string; explicit: boolean }> = [];
  const seen = new Set<string>();
  const results: PrerenderedPage[] = [];

  const enqueue = (routePath: string, referrer?: string, explicit = false): void => {
    const normalized = routePath === '/' ? '/' : `/${routePath.replace(/^\/+|\/+$/g, '')}`;
    if (seen.has(normalized)) return;
    seen.add(normalized);
    queue.push({ path: normalized, referrer, explicit });
  };

  // Seed static prerenderable routes and dynamic `entries()` seeds
  const routePrerenderFlags = new Map<string, boolean | 'auto'>();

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

    const isStaticPattern = !route.fullPath.includes(':') && !route.fullPath.includes('*');

    if (prerenderFlag === true) {
      if (isStaticPattern) {
        enqueue(route.fullPath, undefined, true);
      } else if (routeMod?.entries) {
        const paramEntries = await routeMod.entries();
        for (const p of paramEntries) {
          enqueue(buildPathFromParams(route.fullPath, p), undefined, true);
        }
      }
    } else if (prerenderFlag === 'auto' && isStaticPattern) {
      enqueue(route.fullPath, undefined, false);
    }
  }

  // Seed user-configured explicit entries
  if (cfg.entries) {
    for (const entry of cfg.entries) {
      enqueue(entry, undefined, true);
    }
  }

  while (queue.length > 0) {
    const item = queue.shift()!;
    const reqPath = `${cleanBase}${item.path === '/' ? '/' : item.path}`;
    const res = await options.handler(new Request(`${origin}${reqPath}`));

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
    const explicitPrerender = routePrerenderFlags.get(item.path) === true;

    if (!isIsrManaged || explicitPrerender) {
      const { htmlFile, dataFile } = routePathToOutputFiles(item.path, options.outDir);
      safeWriteFile(options.outDir, htmlFile, html);

      // Fetch companion `/__data.json` if server loader exists
      let writtenDataFile: string | undefined;
      const dataPath = `${cleanBase}${item.path === '/' ? '' : item.path}/__data.json`;
      const dataRes = await options.handler(new Request(`${origin}${dataPath}`));
      if (dataRes.ok) {
        const dataText = await dataRes.text();
        safeWriteFile(options.outDir, dataFile, dataText);
        writtenDataFile = dataFile;
      }

      results.push({
        routePath: item.path,
        htmlFile,
        dataFile: writtenDataFile,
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

  return results;
}
