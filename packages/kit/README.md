# `@sea/kit`

Full-stack **SeaKit** runtime, HTTP request handler (`createSeaHandler`), static site generator (`prerenderSite`), unified Web-standard Edge middleware (`@sea/kit/edge`), edge pre-bundler (`prebundleEdgeEntry`), and official deployment adapters for **Sea Framework**.

## Installation

```bash
npm install @sea/kit
```

## Official Entry Points & Adapters

- `@sea/kit` — Core `createSeaHandler`, `defineConfig`, `loadSeaConfig`, `prerenderSite`, `createSeaBuilder`, `action`, `enhance`, `useParentData`, `useRouteData`, `json`, `redirect`, `fail`, `sequence`, plus `ServerHooks` / `ClientHooks` (`init`, `handle`, `handleFetch`, `handleError`) & route `paramMatchers`
- `@sea/kit/edge` — Edge helpers (`createEdgeHandler`, `composeEdgeMiddleware`, `matchesEdgeMatcher`, `withEdgeDynamicEnv`)
- `@sea/kit/adapter-node` — Standalone Node.js server (`node build/index.js`)
- `@sea/kit/adapter-static` — Static HTML / SPA / SSG build output
- `@sea/kit/adapter-bun` — Native `Bun.serve()` + zero-copy `Bun.file()` server (`bun run build-bun/index.js`)
- `@sea/kit/adapter-deno` — Pre-bundled zero-Node Deno v2 & Deno Deploy (`main.js`, `deno.json`, `Deno.serve()`)
- `@sea/kit/adapter-cloudflare` — Pre-bundled Cloudflare Pages / Workers (`_worker.js`, `_routes.json`)
- `@sea/kit/adapter-vercel` — Vercel Build Output API v3 (Node 20.x Serverless or pre-bundled Edge Functions + Edge Middleware)
- `@sea/kit/adapter-netlify` — Netlify Edge Functions (pre-bundled `edge-functions/sea-render.js`) or Node Functions v2 + `netlify.toml`
- `@sea/kit/adapter-auto` — Zero-config target detection (Vercel, Cloudflare, Netlify, Deno, Bun, Node)

## Configuration (`sea.config.ts`)

```ts
import { defineConfig } from '@sea/kit';
import adapterAuto from '@sea/kit/adapter-auto';

export default defineConfig({
  kit: {
    adapter: adapterAuto(),
  },
});
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
