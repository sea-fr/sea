import path from 'node:path';
import type { IsrInvalidationMode } from '@sea/server/kit';
import { createNodeIsrStore, type NodeIsrStoreOptions } from './isr-node';
import { serializeContentNegotiationConfig } from './markdown';
import type { SeaAdapter, SeaBuilder } from './types';

export { createNodeIsrStore, type NodeIsrStoreOptions };

export interface NodeIsrAdapterOptions {
  /** Whether server-side ISR is enabled. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Optional relative or absolute directory for persistent disk ISR caching (e.g. `'.isr-cache'`). */
  readonly cacheDir?: string;
  /** Maximum entries in fast L1 memory LRU cache. Defaults to `500`. */
  readonly maxEntries?: number;
  /** Default expiration in seconds when route configures `isr: true`. Defaults to `60`. */
  readonly defaultExpiration?: number | false;
  /** Default stale-while-revalidate window in seconds. Defaults to `86400`. */
  readonly staleWhileRevalidate?: number;
  /** Default invalidation mode (`'purge'` or `'swr'`). Defaults to `'purge'`. */
  readonly invalidationMode?: IsrInvalidationMode;
  /** Optional secret bypass token (`SEA_REVALIDATE_TOKEN`) for `/_sea/revalidate`. */
  readonly bypassToken?: string;
}

export interface NodeAdapterOptions {
  /** Output directory for the standalone Node server build. Defaults to `'build'`. */
  readonly out?: string;
  /** Optional environment variable prefix passed to Node adapter config. Defaults to `''`. */
  readonly envPrefix?: string;
  /** Relative import specifier to compiled server manifest inside outDir. */
  readonly manifestImport?: string;
  /** Incremental Static Regeneration (`stale-while-revalidate`) and `depends()`/`invalidate()` cache options. */
  readonly isr?: NodeIsrAdapterOptions | false;
}

/**
 * Official SeaKit Node.js Production Adapter.
 * Generates a self-contained ESM HTTP server (`index.js`) with Web Request/Response bridge,
 * static + prerendered asset serving, server-side ISR (`stale-while-revalidate`),
 * multi-cookie header emission, and graceful shutdown.
 */
export function adapterNode(options: NodeAdapterOptions = {}): SeaAdapter {
  const out = options.out ?? 'build';
  const isrCfg = options.isr;
  const isrEnabled = isrCfg !== false && isrCfg?.enabled !== false;

  return {
    name: '@sea/kit/adapter-node',
    async adapt(builder: SeaBuilder): Promise<void> {
      const targetOut = path.resolve(builder.config.root, out);
      builder.rimraf(targetOut);
      builder.mkdirp(targetOut);

      const clientDest = path.join(targetOut, 'client');
      const serverDest = path.join(targetOut, 'server');
      const prerenderedDest = path.join(targetOut, 'prerendered');

      builder.writeClient(clientDest);
      builder.writeServer(serverDest);
      builder.writePrerendered(prerenderedDest);

      const serializedNeg = serializeContentNegotiationConfig(builder.config.contentNegotiation);
      const negLine = serializedNeg
        ? `  contentNegotiation: ${JSON.stringify(serializedNeg)},`
        : null;
      const negEnabled = Boolean(serializedNeg);
      const negAcceptEnabled = Boolean(
        serializedNeg && builder.config.contentNegotiation?.markdownEnabled && builder.config.contentNegotiation?.acceptHeader
      );

      const isrInitLines: string[] = [];
      if (isrEnabled) {
        const cacheDirOpt = isrCfg && isrCfg.cacheDir ? JSON.stringify(isrCfg.cacheDir) : 'null';
        const maxEntriesOpt = isrCfg && isrCfg.maxEntries !== undefined ? isrCfg.maxEntries : 500;
        const defaultExpOpt =
          isrCfg && isrCfg.defaultExpiration !== undefined
            ? JSON.stringify(isrCfg.defaultExpiration)
            : '60';
        const swrOpt =
          isrCfg && isrCfg.staleWhileRevalidate !== undefined
            ? isrCfg.staleWhileRevalidate
            : 86400;
        const modeOpt = JSON.stringify(
          (isrCfg && isrCfg.invalidationMode) ?? 'purge'
        );
        const tokenOpt =
          isrCfg && isrCfg.bypassToken ? JSON.stringify(isrCfg.bypassToken) : 'undefined';

        isrInitLines.push(
          `const resolvedCacheDir = ${cacheDirOpt} ? path.resolve(__dirname, ${cacheDirOpt}) : undefined;`,
          `export const isrStore = createNodeIsrStore({`,
          `  cacheDir: resolvedCacheDir,`,
          `  maxEntries: ${maxEntriesOpt},`,
          `  defaultInvalidationMode: ${modeOpt},`,
          `});`,
          `const handler = createSeaHandler(serverManifest, {`,
          `  csrfCheckOrigin: ${JSON.stringify(builder.config.csrf.checkOrigin)},`,
          ...(negLine ? [negLine] : []),
          `  isr: {`,
          `    store: isrStore,`,
          `    defaultExpiration: ${defaultExpOpt},`,
          `    defaultStaleWhileRevalidate: ${swrOpt},`,
          `    invalidationMode: ${modeOpt},`,
          `    bypassToken: ${tokenOpt} ?? process.env.SEA_REVALIDATE_TOKEN,`,
          `  },`,
          `});`
        );
      } else {
        isrInitLines.push(
          `export const isrStore = null;`,
          `const handler = createSeaHandler(serverManifest, {`,
          `  csrfCheckOrigin: ${JSON.stringify(builder.config.csrf.checkOrigin)},`,
          ...(negLine ? [negLine] : []),
          `  isr: false,`,
          `});`
        );
      }

      const entryContent = `// Auto-generated by @sea/kit/adapter-node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createSeaHandler, createNodeIsrStore, prefersMarkdownAccept } from '@sea/kit';
import serverManifest from './server/manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.join(__dirname, 'client');
const prerenderedDir = path.join(__dirname, 'prerendered');
const NEG_ACCEPT_ENABLED = ${JSON.stringify(negAcceptEnabled)};
const NEG_ENABLED = ${JSON.stringify(negEnabled)};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function safeResolveAsset(baseDir, urlPathname, preferMarkdown = false) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  const normalizedRel = decoded.replace(/^\\/+/, '');
  const resolvedBase = path.resolve(baseDir);
  if (preferMarkdown && !normalizedRel.endsWith('.md') && !path.extname(normalizedRel)) {
    const mdCandidate = path.resolve(
      resolvedBase,
      normalizedRel ? normalizedRel.replace(/\\/+$/, '') + '.md' : 'index.md'
    );
    if (mdCandidate.startsWith(resolvedBase + path.sep) && fs.existsSync(mdCandidate) && fs.statSync(mdCandidate).isFile()) {
      return mdCandidate;
    }
    return null;
  }
  const candidate = path.resolve(resolvedBase, normalizedRel);
  if (candidate !== resolvedBase && !candidate.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  const indexHtml = path.join(candidate, 'index.html');
  if (indexHtml.startsWith(resolvedBase + path.sep) && fs.existsSync(indexHtml) && fs.statSync(indexHtml).isFile()) {
    return indexHtml;
  }
  return null;
}

${isrInitLines.join('\n')}

export function createNodeRequestListener(customHandler = handler) {
  return async (req, res) => {
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const proto = req.headers['x-forwarded-proto'] || 'http';
    const fullUrl = new URL(req.url || '/', \`\${proto}://\${host}\`);

    if (req.method === 'GET' || req.method === 'HEAD') {
      const wantsMarkdown = NEG_ACCEPT_ENABLED && prefersMarkdownAccept(req.headers.accept);
      const staticFile = wantsMarkdown
        ? safeResolveAsset(prerenderedDir, fullUrl.pathname, true)
        : (safeResolveAsset(prerenderedDir, fullUrl.pathname, false) || safeResolveAsset(clientDir, fullUrl.pathname, false));
      if (staticFile) {
        const ext = path.extname(staticFile).toLowerCase();
        const mime = MIME_TYPES[ext] || 'application/octet-stream';
        const stat = fs.statSync(staticFile);
        const etag = 'W/"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
        res.setHeader('ETag', etag);

        if (NEG_ENABLED && (ext === '.html' || ext === '.md')) {
          res.setHeader('Vary', 'Accept');
        }

        if (fullUrl.pathname.startsWith('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }

        const ifNoneMatch = req.headers['if-none-match'];
        if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === '*')) {
          res.statusCode = 304;
          res.end();
          return;
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', mime);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        fs.createReadStream(staticFile).pipe(res);
        return;
      }
    }

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (typeof v === 'string') {
        headers.set(k, v);
      }
    }

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const webRequest = new Request(fullUrl.toString(), {
      method: req.method,
      headers,
      body: hasBody ? Readable.toWeb(req) : undefined,
      duplex: hasBody ? 'half' : undefined,
      signal: abortController.signal,
    });

    const getClientAddress = () => {
      const addr = req.socket?.remoteAddress;
      return addr || '127.0.0.1';
    };

    const webResponse = await customHandler(webRequest, { nodeReq: req, nodeRes: res }, getClientAddress);
    res.statusCode = webResponse.status;

    const setCookies = typeof webResponse.headers.getSetCookie === 'function'
      ? webResponse.headers.getSetCookie()
      : [];
    if (setCookies.length > 0) {
      res.setHeader('Set-Cookie', setCookies);
    }

    webResponse.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      res.setHeader(key, value);
    });

    if (!webResponse.body || req.method === 'HEAD') {
      res.end();
      return;
    }

    Readable.fromWeb(webResponse.body).pipe(res);
  };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const server = http.createServer(createNodeRequestListener());
  server.listen(port, host, () => {
    console.log(\`SeaKit Node server listening on http://\${host}:\${port}\`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
`;

      builder.writeFile(path.join(targetOut, 'index.js'), entryContent);
      builder.log.info(`@sea/kit/adapter-node wrote production server to ${out}`);
    },
  };
}

export default adapterNode;
