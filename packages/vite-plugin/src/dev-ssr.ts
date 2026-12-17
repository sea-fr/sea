import type { ViteDevServer } from 'vite';
import { VIRTUAL_SERVER_MANIFEST_ID } from './guard.ts';

export interface DevSsrMiddlewareOptions {
  readonly fullstack?: boolean | 'auto';
  readonly hasServerFeatures: () => boolean;
}

const SKIP_EXT_RE =
  /\.(?:css|js|mjs|ts|tsx|jsx|sea|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|wasm|txt|xml)$/i;

export function attachDevSsrMiddleware(
  server: ViteDevServer,
  options: DevSsrMiddlewareOptions
): void {
  if (options.fullstack === false || !server.middlewares || typeof server.middlewares.use !== 'function') {
    return;
  }

  server.middlewares.use(async (req, res, next) => {
    try {
      const enabled =
        options.fullstack === true || options.hasServerFeatures();
      if (!enabled) {
        next();
        return;
      }

      const rawUrl = req.url ?? '/';
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      const pathname = parsedUrl.pathname;

      // Skip Vite internal endpoints and raw source module imports
      if (
        pathname.startsWith('/@vite') ||
        pathname.startsWith('/@fs/') ||
        pathname.startsWith('/@id/') ||
        pathname.startsWith('/__vite') ||
        pathname.startsWith('/node_modules/') ||
        pathname.startsWith('/src/')
      ) {
        next();
        return;
      }

      const isDataJson =
        pathname === '/__data.json' || pathname.endsWith('/__data.json');
      if (!isDataJson && SKIP_EXT_RE.test(pathname)) {
        next();
        return;
      }

      const method = (req.method ?? 'GET').toUpperCase();
      const accept = req.headers.accept ?? '';
      const isApiReq =
        pathname.startsWith('/api/') ||
        pathname === '/api' ||
        isDataJson ||
        method !== 'GET';
      const isDocumentNav =
        method === 'GET' &&
        (accept.includes('text/html') ||
          accept.includes('text/markdown') ||
          accept.includes('text/x-markdown') ||
          pathname.endsWith('.md'));

      if (!isApiReq && !isDocumentNav) {
        next();
        return;
      }

      const [kitMod, manifestMod] = await Promise.all([
        import('@sea/kit'),
        server.ssrLoadModule(VIRTUAL_SERVER_MANIFEST_ID),
      ]);

      const seaConfig =
        typeof kitMod.loadSeaConfig === 'function'
          ? await kitMod.loadSeaConfig(server.config.root)
          : undefined;
      const manifest = manifestMod.serverManifest ?? manifestMod.default;
      const handler = kitMod.createSeaHandler(manifest, {
        clientScript: '/src/main.ts',
        contentNegotiation: seaConfig?.contentNegotiation,
      });

      const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
      const fullUrl = new URL(rawUrl, `http://${host}`);

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) {
          v.forEach((item) => headers.append(k, item));
        } else if (typeof v === 'string') {
          headers.set(k, v);
        }
      }

      let bodyBuf: Buffer | undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
        }
        if (chunks.length > 0) {
          bodyBuf = Buffer.concat(chunks);
        }
      }

      const webRequest = new Request(fullUrl.toString(), {
        method,
        headers,
        body: bodyBuf ? new Uint8Array(bodyBuf) : undefined,
      });

      const webResponse = await handler(webRequest, { viteServer: server });

      const contentType = webResponse.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        let html = await webResponse.text();
        if (typeof server.transformIndexHtml === 'function') {
          html = await server.transformIndexHtml(rawUrl, html);
        }
        res.statusCode = webResponse.status;
        const setCookies =
          typeof webResponse.headers.getSetCookie === 'function'
            ? webResponse.headers.getSetCookie()
            : [];
        if (setCookies.length > 0) {
          res.setHeader('Set-Cookie', setCookies);
        }
        webResponse.headers.forEach((value, key) => {
          const lower = key.toLowerCase();
          if (lower === 'set-cookie' || lower === 'content-length') return;
          res.setHeader(key, value);
        });
        res.end(html);
        return;
      }

      res.statusCode = webResponse.status;
      const setCookies =
        typeof webResponse.headers.getSetCookie === 'function'
          ? webResponse.headers.getSetCookie()
          : [];
      if (setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
      }
      webResponse.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') return;
        res.setHeader(key, value);
      });

      const ab = await webResponse.arrayBuffer();
      res.end(Buffer.from(ab));
    } catch (err) {
      if (typeof server.ssrFixStacktrace === 'function' && err instanceof Error) {
        server.ssrFixStacktrace(err);
      }
      next(err);
    }
  });
}
