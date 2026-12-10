# Sea Hybrid Router Architecture Specification (`@sea/router`)

**Status:** Complete (All 8 Phases Implemented & Verified)  
**Package:** `@sea/router`  
**Core Principle:** *One unified routing engine, two authoring modes (File-Based default + Declarative TypeScript), zero Virtual DOM.*

---

## 1. Architectural Boundaries

- **Optional Package:** `@sea/shared`, `@sea/reactivity`, `@sea/dom`, `@sea/runtime`, and `@sea/server` have zero dependency on `@sea/router`. Apps without routing pay 0 bytes.
- **Dependency Direction:** `@sea/router` depends on `@sea/shared` and consumes `@sea/reactivity`, `@sea/dom`, `@sea/runtime` (and optionally `@sea/server`) via `peerDependencies`.
- **Tree-Shaking & Subpaths:** Client navigation code stays free of Node/Bun filesystem scanners (`@sea/router/discovery`) and SSR helpers (`@sea/router/server`).

---

## 2. Unified Route Manifest Contract (`v1`)

Both file-based discovery (`src/pages/**/*.sea`) and declarative `createRouter({ routes })` normalize into a deterministic `RouteManifest`:

1. **`RouteManifest`**:
   - `routes`: deterministically ordered `CompiledRouteRecord[]`.
   - `paramMatchers`: optional dictionary of custom `ParamMatcher` validators resolved from `src/params/*.ts` alongside `BUILTIN_PARAM_MATCHERS` (`int`, `uuid`, `slug`, `alpha`, `hex`).
2. **`CompiledRouteRecord`**:
   - `id`: unique deterministic route identifier.
   - `fullPath`: normalized path pattern (e.g., `/`, `/users/:id=int`, `/docs/*slug`).
   - `segments`: parsed `RouteSegment[]` (`static` | `dynamic` | `catch-all`, with optional `matcher?: string`).
   - `score`: deterministic priority score (**Static > Matched Dynamic > Dynamic > Matched Catch-all > Catch-all > Not Found**), independent of filesystem order.
   - `layoutChain`: ordered array of layout components from outermost to innermost (including nested `(group)` layouts); rendered via Sea `<slot />` + `dynamicComponent` so shared layouts preserve state across child route transitions.
   - `guardChain`: ordered array of `RouteGuard` callbacks executed outer-to-inner before committing navigation.
   - `errorBoundary`: nearest `error.sea` / `error` fallback component.
   - `component` & `loader`: sync or lazy-loaded page entry and optional `AbortSignal`-aware `RouteLoader` (receiving `parent()`).

---

## 3. File-Based Conventions (`src/pages` & `src/params`)

| File Pattern | URL Path | Semantics |
| :--- | :--- | :--- |
| `src/pages/index.sea` | `/` (or `/dir`) | Directory index route |
| `src/pages/about.sea` | `/about` | Static route |
| `src/pages/[id].sea` | `/:id` | Dynamic route parameter (`params('id')`) |
| `src/pages/[id=int].sea` | `/:id=int` | Matched dynamic parameter (`int`, `uuid`, `slug`, `alpha`, `hex`, or `src/params/<name>.ts`) |
| `src/pages/[...slug=alpha].sea` | `/*slug=alpha` | Catch-all final segment with optional matcher (`params('slug')`) |
| `src/pages/(group)/...` | *(omitted from URL)* | Nested layout/error isolation without changing URL segments |
| `src/pages/**/layout.sea` | *(wrapper)* | Persistent layout wrapping sibling & nested routes via `<slot />` |
| `src/pages/**/error.sea` | *(boundary)* | Nearest error boundary fallback for route subtree |
| `src/pages/not-found.sea` | *(404)* | Closest Not Found page |
| `src/params/<name>.ts` | *(validator)* | Custom param matcher (function, `RegExp`, `{ match }`, or Standard Schema v1) |
| `src/hooks.client.ts` | *(lifecycle)* | Client router hooks (`init`, `handleFetch`, `handleError`) wired into `virtual:sea-router` |

---

## 4. Type-Safe Routing Contract (`SeaRouteMap`)

`@sea/router` exports an augmentable `SeaRouteMap` interface. Build-time route discovery emits `.sea/routes.d.ts` mapping each route pattern to `{ params, query? }`, enabling `navigate()`, `params()`, and `<Link>` autocomplete with minimal `tsc` overhead while preserving runtime string fallback.

---

## 5. Phased Implementation Plan

1. **Phase 1 — Architecture & Scaffold** *(Done)*: `@sea/router` package, workspace DAG integration, `RouteManifest` v1 contracts, `SeaRouterError`, manifest invariants, ADR-007.
2. **Phase 2 — Router Core** *(Done)*: Segment matcher, deterministic scoring, History adapters (Browser + Memory), scroll restoration, reactive `currentRoute`/`params`/`query`, delegated `<a>` interception.
3. **Phase 3 — Declarative Routing** *(Done)*: `createRouter()`, `RouteDefinition[]` normalizer, `RouterView` nested layout preservation, `<Link>`, error boundary & 404 fallback.
4. **Phase 4 — Compiler Hoisting & File-Based Discovery** *(Done)*: Hoisting `export const loader/guard/meta` in `@sea/compiler`, `src/pages` filesystem scanner, conflict & invalid-pattern diagnostics.
5. **Phase 5 — Vite Integration & Typegen** *(Done)*: `virtual:sea-routes`, `virtual:sea-router`, lazy route chunks, file watcher & HMR, `.sea/routes.d.ts` generator.
6. **Phase 6 — Advanced Features** *(Done)*: Chained async guards (allow/cancel/redirect + loop guard), parallel loaders with `AbortController`, `useLoaderData()`, `useRevalidate()`, `isNavigating()`, `prefetch()`.
7. **Phase 7 — SSR & Hydration Integration** *(Done)*: `@sea/router/server` request-scoped `resolveRouteRequest()`, initial loader payload hydration (`readHydrationState`), in-place DOM hydration in `RouterView`/`Link`, `await router.isReady()`.
8. **Phase 8 — Quality Assurance & Benchmarks** *(Done)*: Full unit/integration/`expectTypeOf`/`tsc` type-safety tests, matching/navigation/SSR benchmarks, bundle & tree-shaking verification (`10.89 KB gzip` client entry), and developer guide (`docs/guides/ROUTER.md`).
