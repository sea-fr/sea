import fs from 'node:fs';
import path from 'node:path';
import type { SeaAdapter, SeaBuilder } from './types';

export interface StaticAdapterOptions {
  /** Destination directory for prerendered HTML pages. Defaults to `'build'`. */
  readonly pages?: string;
  /** Destination directory for built static assets. Defaults to `pages`. */
  readonly assets?: string;
  /** Optional SPA fallback filename (e.g. `'200.html'`, `'404.html'`, `'index.html'`). */
  readonly fallback?: string;
  /** Throw an error if dynamic non-prerendered routes exist without a fallback. Defaults to `true`. */
  readonly strict?: boolean;
}

/**
 * Official SeaKit Static Site Generation (SSG) Adapter.
 * Emits purely static HTML, `/__data.json` payloads, client assets, and optional SPA fallback.
 */
export function adapterStatic(options: StaticAdapterOptions = {}): SeaAdapter {
  const pagesDirName = options.pages ?? 'build';
  const assetsDirName = options.assets ?? pagesDirName;
  const strict = options.strict ?? true;

  return {
    name: '@sea/kit/adapter-static',
    async adapt(builder: SeaBuilder): Promise<void> {
      const prerenderedSet = new Set(builder.prerendered.map((p) => p.routePath));
      const dynamicRoutes = builder.manifest.routes.filter(
        (r) => !prerenderedSet.has(r.fullPath)
      );

      if (strict && !options.fallback && (dynamicRoutes.length > 0 || builder.manifest.endpoints.length > 0)) {
        const missing = dynamicRoutes.map((r) => r.fullPath).concat(
          builder.manifest.endpoints.map((e) => e.fullPath)
        );
        throw new Error(
          `@sea/kit/adapter-static: routes remain non-prerendered (${missing.join(', ')}). Export \`export const prerender = true\` on static pages or configure \`fallback: 'index.html'\` / \`strict: false\`.`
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
        const indexClientHtml = path.join(assetsOut, 'index.html');
        const fallbackDest = path.join(pagesOut, options.fallback);
        if (fs.existsSync(indexClientHtml)) {
          builder.writeFile(fallbackDest, fs.readFileSync(indexClientHtml, 'utf8'));
        } else {
          builder.writeFile(
            fallbackDest,
            `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>Sea App</title></head><body><div id="app"></div></body></html>`
          );
        }
      }

      builder.log.info(
        `@sea/kit/adapter-static emitted ${builder.prerendered.length} prerendered page(s) to ${pagesDirName}`
      );
    },
  };
}

export default adapterStatic;
