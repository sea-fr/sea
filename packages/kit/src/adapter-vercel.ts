import fs from 'node:fs';
import path from 'node:path';
import {
  findClientEntryAssets,
  findEdgeMiddlewareFile,
  prebundleEdgeEntry,
} from './edge-bundler';
import type { IsrInvalidationMode } from '@sea/server/kit';
import { serializeContentNegotiationConfig } from './markdown';
import type { SeaAdapter, SeaBuilder } from './types';

export interface VercelIsrAdapterOptions {
  /** Whether server-side ISR is enabled. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Default revalidation window in seconds (or `false` for on-demand only). Defaults to `60`. */
  readonly expiration?: number | false;
  /** Default stale-while-revalidate window in seconds. Defaults to `86400`. */
  readonly staleWhileRevalidate?: number;
  /** Default invalidation mode (`'purge'` or `'swr'`). Defaults to `'purge'`. */
  readonly invalidationMode?: IsrInvalidationMode;
  /** Secret bypass token (`x-prerender-revalidate` and `/_sea/revalidate`). */
  readonly bypassToken?: string;
  /** Optional deployment URL used when dispatching on-demand Vercel revalidation webhooks. */
  readonly deploymentUrl?: string;
  /** Query parameter keys forwarded in Vercel `render.prerender-config.json` (`allowQuery`). */
  readonly allowQuery?: readonly string[];
  /** Whether to emit Build Output API v3 `functions/render.prerender-config.json` when `isr` config object is provided. Defaults to `true`. */
  readonly prerenderConfig?: boolean;
}

export interface VercelAdapterOptions {
  /** Output directory adhering to Vercel Build Output API v3. Defaults to `'.vercel/output'`. */
  readonly out?: string;
  /** Target execution runtime for dynamic routes. Defaults to `'nodejs20.x'`. */
  readonly runtime?: 'edge' | 'nodejs20.x';
  readonly regions?: readonly string[];
  /** Pre-bundle Edge functions (`render.func` / `_middleware.func`). Defaults to `true` when `runtime === 'edge'`. */
  readonly bundle?: boolean;
  /** Minify pre-bundled Edge functions. Defaults to `false`. */
  readonly minify?: boolean;
  /** Path to Edge middleware file (`src/middleware.ts`), or `false` to disable auto-discovery. */
  readonly middleware?: string | boolean;
  /** Server-side ISR (`stale-while-revalidate`) and `depends()`/`invalidate()` configuration + Build Output v3 prerender config. */
  readonly isr?: VercelIsrAdapterOptions | false;
}

function toPosixRelativeImport(fromDir: string, targetFile: string): string {
  const rel = path.relative(fromDir, targetFile).split(path.sep).join('/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

/**
 * Official SeaKit Vercel Edge & Serverless Adapter (Build Output API v3).
 */
export function adapterVercel(options: VercelAdapterOptions = {}): SeaAdapter {
  const out = options.out ?? '.vercel/output';
  const runtime = options.runtime ?? 'nodejs20.x';
  const shouldBundleEdge = runtime === 'edge' && options.bundle !== false;
  const isrCfg = options.isr;
  const isrEnabled = isrCfg !== false && isrCfg?.enabled !== false;

  const vercelIsrArgs: Record<string, unknown> = {
    expiration: (isrCfg && isrCfg.expiration) ?? 60,
    staleWhileRevalidate: (isrCfg && isrCfg.staleWhileRevalidate) ?? 86400,
    invalidationMode: (isrCfg && isrCfg.invalidationMode) ?? 'purge',
  };
  if (isrCfg && isrCfg.bypassToken) {
    vercelIsrArgs.bypassToken = isrCfg.bypassToken;
  }
  if (isrCfg && isrCfg.deploymentUrl) {
    vercelIsrArgs.deploymentUrl = isrCfg.deploymentUrl;
  }

  return {
    name: '@sea/kit/adapter-vercel',
    async adapt(builder: SeaBuilder): Promise<void> {
      const targetOut = path.resolve(builder.config.root, out);
      builder.rimraf(targetOut);
      builder.mkdirp(targetOut);

      const staticDir = path.join(targetOut, 'static');
      const funcDir = path.join(targetOut, 'functions', 'render.func');

      builder.writeClient(staticDir);
      builder.writePrerendered(staticDir);

      const { clientScript, clientStylesheets } = findClientEntryAssets(builder.clientDir);
      const middlewareFile =
        runtime === 'edge'
          ? findEdgeMiddlewareFile(builder.config.root, options.middleware)
          : undefined;

      const vcConfig =
        runtime === 'edge'
          ? {
              runtime: 'edge',
              entrypoint: 'index.js',
              ...(options.regions ? { regions: options.regions } : {}),
            }
          : {
              runtime: 'nodejs20.x',
              handler: 'index.js',
              launcherType: 'Nodejs',
              ...(options.regions ? { regions: options.regions } : {}),
            };

      builder.writeFile(
        path.join(funcDir, '.vc-config.json'),
        JSON.stringify(vcConfig, null, 2) + '\n'
      );

      if (
        isrEnabled &&
        typeof isrCfg === 'object' &&
        isrCfg !== null &&
        isrCfg.prerenderConfig !== false
      ) {
        const prerenderConfigObj: Record<string, unknown> = {
          expiration: isrCfg.expiration ?? 60,
        };
        if (isrCfg.bypassToken) {
          prerenderConfigObj.bypassToken = isrCfg.bypassToken;
        }
        if (isrCfg.allowQuery && isrCfg.allowQuery.length > 0) {
          prerenderConfigObj.allowQuery = [...isrCfg.allowQuery];
        }
        builder.writeFile(
          path.join(targetOut, 'functions', 'render.prerender-config.json'),
          JSON.stringify(prerenderConfigObj, null, 2) + '\n'
        );
      }

      if (runtime === 'edge') {
        const stagingDir = shouldBundleEdge
          ? builder.getBuildDirectory('vercel-edge-render')
          : funcDir;
        if (shouldBundleEdge) {
          builder.rimraf(stagingDir);
          builder.mkdirp(stagingDir);
        }

        builder.writeServer(path.join(stagingDir, 'server'));

        const mwImport = middlewareFile
          ? toPosixRelativeImport(stagingDir, middlewareFile)
          : null;

        const serializedNeg = serializeContentNegotiationConfig(builder.config.contentNegotiation);

        const handlerOptsLines: string[] = [
          `  runtime: 'vercel-edge',`,
          `  csrfCheckOrigin: ${JSON.stringify(builder.config.csrf.checkOrigin)},`,
        ];
        if (serializedNeg) {
          handlerOptsLines.push(`  contentNegotiation: ${JSON.stringify(serializedNeg)},`);
        }
        if (clientScript) {
          handlerOptsLines.push(`  clientScript: ${JSON.stringify(clientScript)},`);
        }
        if (clientStylesheets.length > 0) {
          handlerOptsLines.push(
            `  clientStylesheets: ${JSON.stringify(clientStylesheets)},`
          );
        }
        if (mwImport) {
          handlerOptsLines.push(`  middleware: edgeMiddleware,`);
        }
        if (isrEnabled) {
          handlerOptsLines.push(
            `  isr: createVercelIsrOptions(${JSON.stringify(vercelIsrArgs)}),`
          );
        } else {
          handlerOptsLines.push(`  isr: false,`);
        }

        const edgeRenderImports = isrEnabled
          ? `import { createEdgeHandler, createVercelIsrOptions } from '@sea/kit/edge';`
          : `import { createEdgeHandler } from '@sea/kit/edge';`;

        const edgeRenderEntry = `// Auto-generated by @sea/kit/adapter-vercel (Edge)
${edgeRenderImports}
import serverManifest from './server/manifest.mjs';
${mwImport ? `import * as edgeMiddleware from ${JSON.stringify(mwImport)};\n` : ''}
const handler = createEdgeHandler(serverManifest, {
${handlerOptsLines.join('\n')}
});

export default function (request, context) {
  return handler(request, context);
}
`;

        const renderOutFile = path.join(funcDir, 'index.js');
        if (shouldBundleEdge) {
          const stagedRenderEntry = path.join(stagingDir, 'render.entry.mjs');
          fs.writeFileSync(stagedRenderEntry, edgeRenderEntry, 'utf8');
          await prebundleEdgeEntry({
            entryFile: stagedRenderEntry,
            outFile: renderOutFile,
            projectRoot: builder.config.root,
            minify: options.minify,
          });
        } else {
          builder.writeFile(renderOutFile, edgeRenderEntry);
        }

        if (middlewareFile) {
          const mwFuncDir = path.join(targetOut, 'functions', '_middleware.func');
          builder.mkdirp(mwFuncDir);
          builder.writeFile(
            path.join(mwFuncDir, '.vc-config.json'),
            JSON.stringify(
              {
                runtime: 'edge',
                entrypoint: 'index.js',
                ...(options.regions ? { regions: options.regions } : {}),
              },
              null,
              2
            ) + '\n'
          );

          const mwStagingDir = shouldBundleEdge
            ? builder.getBuildDirectory('vercel-edge-middleware')
            : mwFuncDir;
          if (shouldBundleEdge) {
            builder.rimraf(mwStagingDir);
            builder.mkdirp(mwStagingDir);
          }
          const standaloneMwImport = toPosixRelativeImport(mwStagingDir, middlewareFile);

          const mwEntrySource = `// Auto-generated by @sea/kit/adapter-vercel (Edge Middleware)
import {
  composeEdgeMiddleware,
  matchesEdgeMatcher,
  withEdgeDynamicEnv,
} from '@sea/kit/edge';
import * as edgeMiddleware from ${JSON.stringify(standaloneMwImport)};

const mwExports = Object.assign({}, edgeMiddleware);
const mwFn = mwExports.default ?? mwExports.middleware;
const matcher = mwExports.config?.matcher;
const composed = typeof mwFn === 'function' ? composeEdgeMiddleware(mwFn) : null;

function createPassThroughResponse() {
  return new Response(null, {
    status: 200,
    headers: {
      'x-middleware-next': '1',
      'x-middleware-override-headers': 'x-sea-middleware-ran',
      'x-middleware-request-x-sea-middleware-ran': '1',
    },
  });
}

export default async function middleware(request, context = {}) {
  const env = (context && typeof context === 'object' && context.env) ? context.env : {};
  return withEdgeDynamicEnv(env, async () => {
    if (!composed) {
      return createPassThroughResponse();
    }
    const pathname = new URL(request.url, 'http://localhost').pathname;
    if (!matchesEdgeMatcher(pathname, matcher)) {
      return new Response(null, {
        status: 200,
        headers: { 'x-middleware-next': '1' },
      });
    }

    const edgeCtx = {
      env,
      ctx: context,
      runtime: 'vercel-edge',
      locals: {},
      next: async () => createPassThroughResponse(),
    };

    const res = await composed(request, edgeCtx, () => Promise.resolve(createPassThroughResponse()));
    if (res instanceof Response) {
      return res;
    }
    return createPassThroughResponse();
  });
}
`;

          const mwOutFile = path.join(mwFuncDir, 'index.js');
          if (shouldBundleEdge) {
            const stagedMwEntry = path.join(mwStagingDir, 'middleware.entry.mjs');
            fs.writeFileSync(stagedMwEntry, mwEntrySource, 'utf8');
            await prebundleEdgeEntry({
              entryFile: stagedMwEntry,
              outFile: mwOutFile,
              projectRoot: builder.config.root,
              minify: options.minify,
            });
          } else {
            builder.writeFile(mwOutFile, mwEntrySource);
          }
        }
      } else {
        builder.writeServer(path.join(funcDir, 'server'));

        const serializedNeg = serializeContentNegotiationConfig(builder.config.contentNegotiation);

        const nodeHandlerOpts: string[] = [
          `  csrfCheckOrigin: ${JSON.stringify(builder.config.csrf.checkOrigin)},`,
        ];
        if (serializedNeg) {
          nodeHandlerOpts.push(`  contentNegotiation: ${JSON.stringify(serializedNeg)},`);
        }
        if (clientScript) {
          nodeHandlerOpts.push(`  clientScript: ${JSON.stringify(clientScript)},`);
        }
        if (clientStylesheets.length > 0) {
          nodeHandlerOpts.push(
            `  clientStylesheets: ${JSON.stringify(clientStylesheets)},`
          );
        }
        if (isrEnabled) {
          nodeHandlerOpts.push(
            `  isr: createVercelIsrOptions(${JSON.stringify(vercelIsrArgs)}),`
          );
        } else {
          nodeHandlerOpts.push(`  isr: false,`);
        }

        const nodeImports = isrEnabled
          ? `import { createSeaHandler, createVercelIsrOptions } from '@sea/kit';`
          : `import { createSeaHandler } from '@sea/kit';`;

        const nodeEntry = `// Auto-generated by @sea/kit/adapter-vercel (Node.js)
${nodeImports}
import serverManifest from './server/manifest.mjs';

const handler = createSeaHandler(serverManifest, {
${nodeHandlerOpts.join('\n')}
});

export default async function (req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const url = new URL(req.url || '/', \`\${proto}://\${host}\`);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (Array.isArray(v)) v.forEach((item) => headers.append(k, item));
    else if (typeof v === 'string') headers.set(k, v);
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const chunks = [];
  if (hasBody) {
    for await (const c of req) chunks.push(c);
  }
  const webRes = await handler(
    new Request(url.toString(), {
      method: req.method,
      headers,
      body: hasBody && chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    }),
    { req, res, runtime: 'vercel-node' }
  );
  res.statusCode = webRes.status;
  const setCookies = typeof webRes.headers.getSetCookie === 'function' ? webRes.headers.getSetCookie() : [];
  if (setCookies.length > 0) res.setHeader('Set-Cookie', setCookies);
  webRes.headers.forEach((v, k) => {
    if (k.toLowerCase() !== 'set-cookie') res.setHeader(k, v);
  });
  const buf = Buffer.from(await webRes.arrayBuffer());
  res.end(buf);
}
`;
        builder.writeFile(path.join(funcDir, 'index.js'), nodeEntry);
      }

      const routes: Array<Record<string, unknown>> = [];
      if (middlewareFile) {
        routes.push({
          src: '/.*',
          middlewarePath: '_middleware',
          continue: true,
        });
      }
      const negCfg = builder.config.contentNegotiation;
      if (negCfg?.enabled && negCfg.markdownEnabled && negCfg.acceptHeader) {
        routes.push({
          src: '^/(?!assets/)(.*)$',
          has: [{ type: 'header', key: 'accept', value: '.*text/(?:x-)?markdown.*' }],
          dest: '/render',
        });
      }
      routes.push(
        {
          src: '^/assets/(.*)$',
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
          continue: true,
        },
        { handle: 'filesystem' },
        { src: '/.*', dest: '/render' }
      );

      const outputConfig = {
        version: 3,
        routes,
      };

      builder.writeFile(
        path.join(targetOut, 'config.json'),
        JSON.stringify(outputConfig, null, 2) + '\n'
      );

      builder.log.info(
        `@sea/kit/adapter-vercel generated Build Output v3 (${runtime}${shouldBundleEdge ? ', pre-bundled' : ''}) in ${out}`
      );
    },
  };
}

export default adapterVercel;
