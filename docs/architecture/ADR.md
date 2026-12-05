# Sea Architecture Decision Records (ADRs)

---

## ADR-001: Compiler-First Direct DOM Codegen vs. Virtual DOM

- **Status:** Accepted
- **Context:** Virtual DOM frameworks allocate VNode trees and diff previous/next snapshots on every update. While well-understood, VDOM introduces memory churn and O(subtree) traversal overhead.
- **Decision:** Compile `.sea` templates at build time into cloned static `<template>` fragments (`cloneNode(true)`) paired with direct node-traversal bindings and fine-grained effects.
- **Consequences:**
  - *Pros:* Near-zero update allocation, minimal runtime size, fast initial mount via native HTML parser.
  - *Cons:* Requires a dedicated compiler and source map pipeline; dynamic JSX-style arbitrary runtime tree generation is handled via `<component is={...} />` rather than inline VNodes.

---

## ADR-002: Lazy WeakMap-Cached Reactive Proxy for Objects & Arrays

- **Status:** Accepted
- **Context:** Deeply proxying every nested object eagerly on `state(data)` penalizes large datasets, whereas purely shallow signals (`state(obj)` only reacting to reassignment) create ergonomic friction for `user.name = 'Ada'` and `items.push(x)`.
- **Decision:**
  - Primitives use direct signal cells (`Object.is` equality).
  - Plain objects (`Object.getPrototypeOf(v) === Object.prototype || null`) and `Array` instances passed to `state()` are wrapped in a **lazy** proxy backed by a `WeakMap<object, Proxy>` cache and per-key signal cells.
  - Nested plain objects/arrays are wrapped *only when accessed* inside a tracking context.
  - Built-in / class instances (`Date`, `Map`, `Set`, `HTMLElement`, custom classes) are stored by reference without proxying.
  - Array mutators (`push`, `pop`, `splice`, `sort`, `reverse`, `shift`, `unshift`) execute inside an internal `batch()` and bump an iteration/length version signal once.
- **Consequences:**
  - *Pros:* Ergonomic direct mutation (`items.push(...)`), fine-grained property subscriptions, O(1) creation cost even for large initial payloads.
  - *Cons:* `===` identity comparison against the raw unproxied object differs from the proxy; `raw(proxy)` helper is provided for interop with external libraries.

---

## ADR-003: Compiler Strategy with `@babel/parser` + `magic-string` + `esbuild`

- **Status:** Accepted
- **Context:** Inspecting the workspace revealed `typescript@7.0.2` (native `tsc` CLI wrapper) does not export `ts.createSourceFile` or `ts.createProgram` JS AST APIs (`Object.keys(ts)` is `['version', 'versionMajorMinor']`).
- **Decision:**
  - Use `@babel/parser` (with `typescript` plugin) to parse `.sea` `<script>` blocks and template expressions with accurate byte/line/column offsets.
  - Use a custom lightweight recursive-descent parser for `.sea` template markup and a custom CSS selector scoper for `<style>`.
  - Use `magic-string` for surgical script lowering (`state`/`derive`/`props` transforms) and combined v3 source maps.
  - Use `esbuild` (already installed) for fast TypeScript type stripping / bundling in `@sea/cli` and `@sea/vite-plugin`, while `tsc --noEmit` performs full type checking.
- **Consequences:**
  - *Pros:* Immune to TS 7 JS-API removal, exact source locations for diagnostics and source maps, fast compilation.
  - *Cons:* Adds `@babel/parser` as a compiler-only (dev/build-time) dependency; never shipped in browser runtime bundles.

---

## ADR-004: Pull-Push Glitch-Free Reactive Graph & Microtask Scheduler

- **Status:** Accepted
- **Context:** Naive push-only reactivity suffers from the "diamond problem" (redundant recomputation when `C` depends on `A` and `B`, both derived from `S`). Naive synchronous effect execution causes repeated DOM writes during multi-field updates.
- **Decision:**
  - Adopt a 3-state (`CLEAN`, `CHECK`, `DIRTY`) pull-push DAG: signals push `DIRTY`/`CHECK` marks; `derive` evaluates lazily on read; `effect` runs synchronously on mount and coalesces subsequent re-runs into a deduplicated `queueMicrotask` flush (with explicit `batch()` and `flushSync()`).
  - Track ownership via `createRoot` so effects and child components dispose deterministically.
- **Consequences:**
  - *Pros:* Zero redundant `derive` evaluations, zero diamond glitches, minimal DOM thrashing.
  - *Cons:* Tests or DOM measurement code expecting immediate post-write DOM state must call `flushSync()` or await microtask (`await Promise.resolve()`).

---

## ADR-005: Separate SSR Target & Marker-Based Hydration

- **Status:** Accepted
- **Context:** Bundling SSR string serialization into the client DOM runtime bloats browser bundles, while running `happy-dom`/`jsdom` on the server destroys SSR throughput.
- **Decision:**
  - `@sea/compiler` accepts `target: 'dom' | 'ssr'`.
  - `ssr` compiles `.sea` components to pure string concatenation with `escapeHtml` / `escapeAttr` via `@sea/server`.
  - Hydration uses comment markers emitted by SSR (`<!--[-->` / `<!--]-->` for blocks/text boundaries) and attaches reactive bindings directly to existing server DOM nodes without recreating elements.
- **Consequences:**
  - *Pros:* Minimal client bundle size, fast pure-JS SSR throughput, request-isolated server execution.
  - *Cons:* Compiler maintains two backend codegen emitters (`dom` and `ssr`), sharing the exact same AST & semantic analyzer.

---

## ADR-006: npm Workspaces with ESM-First Package Exports

- **Status:** Accepted
- **Context:** `pnpm` is not installed in the target container (`npm 10.9.9` and `Node v22.23.5` are present).
- **Decision:**
  - Configure `workspaces: ["packages/*", "playground", "examples/*", "benchmarks"]` in root `package.json` (and include `pnpm-workspace.yaml` for contributors using pnpm).
  - Publish every `@sea/*` package as ESM-first (`"type": "module"`, `"exports"` map pointing to `./dist/index.mjs` and `./dist/index.d.ts`, `"sideEffects": false`).
- **Consequences:**
  - *Pros:* Zero external package-manager setup required; clean tree-shaking and strict public API boundaries.
  - *Cons:* Inter-package imports must always target package entry points (`@sea/reactivity`), never deep internal paths.

---

## ADR-007: Hybrid Convention-Based & Declarative Router Architecture (`@sea/router`)

- **Status:** Accepted
- **Context:** Applications built with Sea need zero-config file-based routing (`src/pages/**/*.sea`) for standard productivity while preserving explicit TypeScript declarative routing (`createRouter({ routes })`) for custom architectures—without duplicating matching/navigation logic or bloating the core runtime.
- **Decision:**
  - Deliver routing as an optional package (`@sea/router`) with `peerDependencies` on `@sea/reactivity`, `@sea/dom`, and `@sea/runtime`, keeping core packages completely router-agnostic.
  - Normalize both file-based conventions (discovered at build time by Vite/compiler) and declarative `RouteDefinition[]` configs into a single flat, deterministically scored `RouteManifest` v1.
  - Implement layout nesting and preservation directly on top of Sea's native `<slot />` + `dynamicComponent` + `errorBoundary` primitives rather than introducing Virtual DOM abstractions or React-style `<Outlet />` components.
  - Isolate SSR route state per request (`resolveRouteRequest` + `runInRequestContext`) and use `SeaRouteMap` module augmentation generated at build time (`.sea/routes.d.ts`) for fast, zero-overhead TypeScript route validation.
- **Consequences:**
  - *Pros:* Single unified engine, zero runtime filesystem scanning, automatic code splitting for file-based routes, layout state preserved across child transitions, zero bundle overhead when `@sea/router` is unused.
  - *Cons:* Requires `@sea/compiler` to hoist route-level named exports (`loader`, `guard`, `meta`) to top-level ESM scope when defined inside `.sea` `<script>` blocks.

