# `@sea/router`

Optional, zero-Virtual-DOM hybrid router for the **Sea** framework, unifying:

- **File-Based Routing (`src/pages/**/*.sea`)** as the default convention via `@sea/vite-plugin` (`virtual:sea-routes`, `virtual:sea-router`, and `.sea/routes.d.ts` type generation).
- **Declarative Routing (`createRouter({ routes })`)** with nested layouts, route guards, data loaders, and fallback components.
- **Persistent Nested Layouts** via Sea's native `<slot />` + `dynamicComponent` primitives.
- **Data Loaders, Guards & Cancellation** with cooperative `AbortController`, circular redirect protection, `error.sea` retry boundaries, `prefetch()`, and `revalidate()`.
- **Isolated Subpath Entry Points:**
  - `@sea/router` — Client/isomorphic core engine, `<RouterView />`, `<Link />`, and reactive hooks (`10.89 KB gzip`).
  - `@sea/router/discovery` — Node.js `src/pages` scanner with incremental mtime cache (`discoverRoutes`, `clearDiscoveryCache`), virtual module codegen, and `SeaRouteMap` `.d.ts` emitter.
  - `@sea/router/server` — Request-scoped SSR `resolveRouteRequest()`, `ssrRouterView()`, `ssrLink()`, `renderRouteToString()`, and `renderRouteToDocument()`.
  - `@sea/router/seo` — Built-in reactive SEO engine (`useSeo()`, `applySeoToDocument()`, `renderSeoToHead()`, `formatSeoTitle()`) for OpenGraph, Twitter Cards, canonical URLs, `hreflang`, and JSON-LD.

## Quick Start (Declarative)

```ts
import { createRouter, Link, RouterView, useParams } from '@sea/router';
import { mount } from '@sea/runtime';

const router = createRouter({
  routes: [
    { path: '/', component: () => document.createTextNode('Home') },
    {
      path: '/users/:id',
      component: () => document.createTextNode(`User ${useParams('id') ?? ''}`),
    },
  ],
});

mount(() => RouterView({ router }), document.getElementById('app')!);
```

## Documentation

- Repository: [https://github.com/sea-fr/sea](https://github.com/sea-fr/sea)
- Developer Guide: `docs/guides/ROUTER.md`
- Architecture Specification: `docs/architecture/ROUTER.md`
- ADR-007: `docs/architecture/ADR.md`
- Performance & Bundle Benchmarks: `docs/performance/BENCHMARKS.md`
