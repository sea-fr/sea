# Sea Framework — Official Benchmark & Performance Specification

**Status:** Completed & Verified (Phase 8)  
**Methodology:** Automated high-resolution `performance.now()` micro-benchmarks with warmup rounds, sample statistical distribution (mean, median, min, max, standard deviation, ops/sec), memory delta tracking (`process.memoryUsage()`), and environment recording.

---

## 1. Environment & Hardware Baseline

- **Node.js:** `v22.24.0`
- **V8 Engine:** `12.4.254.21-node.57`
- **OS / Architecture:** `linux` (`x64`)
- **Container Hardware:** 2 vCPU cores, 4,096 MB RAM
- **Tooling:** `vitest@5.1.2`, `happy-dom@21.0.4`, `esbuild@0.25.0`

---

## 2. Empirical Benchmark Results

### 2.1 Reactivity Engine Performance

Sea uses a pull-push reactive directed acyclic graph (DAG) with 2-way doubly linked subscription links, version counters, and 3-state dirty tracking (`CLEAN = 0`, `CHECK = 1`, `DIRTY = 2`).

| Benchmark | Category | Mean (ms) | Median (ms) | Min (ms) | Max (ms) | Throughput (Ops/sec) | Heap Δ (MB) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **100k Signal Writes/Reads** | Reactivity | 1.91 | 1.87 | 1.84 | 2.00 | **52,409,000 / sec** | 0.01 |
| **Diamond Graph (10k updates)** | Reactivity | 12.04 | 10.21 | 7.33 | 22.50 | **830,800 / sec** | 0.00 |
| **Deep 100-Level Chain (1k updates)** | Reactivity | 15.67 | 15.78 | 13.67 | 17.65 | **63,800 / sec** | 10.08 |
| **Dynamic Conditional Toggles (10k)** | Reactivity | 7.80 | 6.01 | 4.70 | 12.21 | **1,281,900 / sec** | 0.00 |
| **Batched Updates (10k writes/batch)** | Reactivity | 0.60 | 0.57 | 0.54 | 0.70 | **16,529,500 / sec** | 0.05 |

**Key Takeaways:**
1. **Raw throughput:** Signal cell updates without listeners exceed **52 million operations/sec** in standard V8.
2. **Glitch-free execution:** Diamond graphs ($A \to B, C \to D$) evaluate derived subscribers exactly once per update without intermediate inconsistency.
3. **Dynamic graph unlinking:** Switching conditional dependencies ($A ? B : C$) unlinks inactive subscriptions immediately, preventing memory leaks and zombie computations.
4. **Batched flushing:** Grouping mutations in `batch()` collapses redundant calculations, achieving over **16.5 million writes/sec**.

---

### 2.2 DOM & Keyed Reconciliation Performance (JS Framework Benchmark)

Sea avoids Virtual DOM diffing. Single File Components compile into static HTML strings cached in `<template>` tags and cloned via native `cloneNode(true)`. List reconciliation uses common prefix/suffix trimming combined with an $O(n \log n)$ Longest Increasing Subsequence (LIS) algorithm implemented with `Int32Array` buffers and direct array indexing.

| Benchmark Operation | Scale | Mean (ms) | Median (ms) | Min (ms) | Max (ms) | Notes |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Create 1,000 rows** | 1,000 items | 273.57 | 279.36 | 185.88 | 340.13 | Initial table build & 1,000 row cloning. |
| **Replace 1,000 rows** | 1,000 items | 253.61 | 243.98 | 220.62 | 298.24 | Replaces all 1,000 rows with fresh items. |
| **Update every 10th row** | 100 mutations | 0.37 | 0.33 | 0.29 | 0.47 | **273,300 ops/sec**; updates text nodes in place without touching other 900 rows. |
| **Select row** | 1 row | 0.00 | 0.00 | 0.00 | 0.01 | **352,500 ops/sec**; fine-grained class toggle. |
| **Swap 2 rows (4 & 992)** | 2 items | 0.87 | 0.89 | 0.73 | 1.07 | LIS detects 998 unchanged rows, moving only 2 DOM ranges. |
| **Remove single row** | 1 item | 0.43 | 0.35 | 0.32 | 0.98 | Removes targeted comment boundary range. |
| **Append 1,000 rows** | 1k to 2k | 296.67 | 262.46 | 250.45 | 408.24 | Appends 1,000 new rows without re-rendering existing 1,000. |
| **Clear 1,000 rows** | 1k to 0 | 219.19 | 211.58 | 198.13 | 266.72 | Disposes 1,000 item scopes and wipes DOM range. |
| **Create 10,000 rows (Stress)** | 10,000 items | 4,344.53 | 4,417.20 | 4,196.01 | 4,420.38 | Massive stress test cloning 10,000 4-column rows. |

---

### 2.3 Server-Side Rendering (SSR) Throughput

Sea's SSR engine (`@sea/server` + `@sea/shared`) generates HTML via pure string interpolation with request-isolated contexts, shared `SsrCell` loop wrappers, fast-path HTML/attribute escaping, and marker comments (`<!--[-->` / `<!--]-->`) for client hydration.

| Benchmark | Scale | Mean (ms) | Median (ms) | Throughput | Memory Stability |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Simple Component** | 10,000 renders | 8.88 | 8.20 | **1,126,300 renders/sec** | 0.01 MB heap delta |
| **Complex Catalog Tree (100 items)** | 1,000 renders | 108.91 | 108.65 | **9,182 renders/sec** (~4.1x faster vs pre-opt 447.09 ms) | Clean per-request isolation |

---

### 2.4 Compiler Pipeline Throughput

`@sea/compiler` combines Babel AST parsing, static DOM hoisting, CSS scoping, and source map generation into a single unified build pass:

| Benchmark | Component Type | Mean (ms) | Median (ms) | Throughput |
| :--- | :--- | :---: | :---: | :---: |
| **SFC Block Extraction** | Medium SFC | 27.65 ms / 1k | 26.58 ms | **36,200 parses/sec** |
| **Small Component Compile** | `Button.sea` (state + button) | 195.88 ms / 1k | 186.82 ms | **5,100 compiles/sec** |
| **Medium Component Compile** | `TodoApp.sea` (props + each + styles) | 422.35 ms / 500 | 428.69 ms | **1,200 compiles/sec** |
| **Large Dashboard SFC** | `Dashboard.sea` (multi-view + layout + styles) | 301.80 ms / 200 | 310.01 ms | **663 compiles/sec** |

---

### 2.5 Bundle Size & Tree-Shaking Audit

Every package in the Sea monorepo is built as a strict ES module with type declarations and analyzed for raw, minified, gzip, and brotli footprint:

| Package | Raw Size | Minified | Gzip Size | Brotli Size | Role in Architecture |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`@sea/reactivity`** | 15.78 KB | 6.92 KB | **2.67 KB** | 2.47 KB | Zero-DOM signal, computed, effect, scheduler. |
| **`@sea/dom`** | 29.96 KB | 12.27 KB | **4.60 KB** | 4.15 KB | Direct DOM cloning, LIS list diffing, hydration. |
| **`@sea/runtime`** | 4.73 KB | 2.69 KB | **1.04 KB** | 0.91 KB | Public API, `mount()`, `hydrate()`, `context()`. |
| **`@sea/server`** | 10.83 KB | 5.52 KB | **2.39 KB** | 2.14 KB | SSR `renderToString()`, escaping, markers. |
| **`@sea/compiler`** | 123.99 KB | 56.61 KB | **17.11 KB** | 15.01 KB | SFC parser, Babel script analyzer, optimizer. |
| **`@sea/interop`** | 7.08 KB | 3.10 KB | **1.39 KB** | 1.21 KB | Optional Web Components & framework adapters. |
| **`@sea/router`** | 71.66 KB | 32.41 KB | **10.89 KB** | 9.79 KB | Optional hybrid router client core (`@sea/router/discovery` & `@sea/router/server` isolated in subpaths). |
| **`@sea/shared`** | 4.80 KB | 3.06 KB | **1.50 KB** | 1.32 KB | HTML/SVG tag tables, diagnostics, escaping. |
| **`@sea/types`** | 0.14 KB | 0.05 KB | **0.07 KB** | 0.05 KB | TypeScript SFC & runtime type contracts. |
| **Standalone Hello World App** | 4.52 KB | 4.52 KB | **1.98 KB** | 1.78 KB | **Real bundled application with runtime, signals, and 0 router bytes.** |

---

### 2.6 Hybrid Router Performance (`@sea/router`)

`@sea/router` partitions static routes into an O(1) lookup table while scoring dynamic, nested, and catch-all routes deterministically and keeping client transition state inside `@sea/reactivity` signals.

| Benchmark | Scale | Mean (ms) | Median (ms) | Min (ms) | Max (ms) | Throughput | Heap Δ (MB) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Static Route O(1) Match (200 routes)** | 10,000 lookups | 7.96 | 4.78 | 4.48 | 17.21 | **1,255,800 matches/sec** | 0.00 |
| **Dynamic Param + Query Match** | 10,000 lookups | 25.56 | 24.58 | 24.26 | 29.61 | **391,300 matches/sec** | 7.24 |
| **Catch-All & 404 Fallback Match** | 10,000 lookups | 26.01 | 25.12 | 24.11 | 30.62 | **384,500 matches/sec** | 0.00 |
| **Normalize Nested Manifest (100 routes)** | 100 manifests | 40.85 | 39.11 | 37.86 | 49.09 | **2,400 manifests/sec** | 28.43 |
| **Reactive Navigation Transitions** | 1,000 transitions | 22.74 | 18.43 | 12.13 | 41.98 | **44,000 navs/sec** | 0.00 |
| **SSR `resolveRouteRequest` + Render** | 250 isolated reqs | 22.73 | 22.14 | 20.77 | 25.86 | **11,000 reqs/sec** | 14.93 |

---

### 2.7 Real HTTP Server Load & Latency (`benchmarks/src/http-benchmarks.ts`)

End-to-end HTTP Keep-Alive load benchmark over Node.js `http.Server` measuring real socket round-trips, header serialization, full document rendering, and Web Streams chunked responses (`npx tsx benchmarks/runner.ts http`):

| Endpoint | Workload | p50 (ms) | p95 (ms) | p99 (ms) | Throughput | Heap Δ (MB) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`/api/ping`** | JSON API Baseline | 8.49 | 13.56 | 17.30 | **2,842 req/sec** | 10.42 |
| **`/ssr/simple`** | Full Document SSR | 6.77 | 11.94 | 39.64 | **3,294 req/sec** | 0.03 |
| **`/ssr/complex`** | 100-Item Catalog Document | 10.76 | 15.82 | 23.15 | **1,721 req/sec** | 0.00 |
| **`/ssr/stream`** | Streaming Chunked SSR (`ReadableStream`) | 6.59 | 12.05 | 22.67 | **2,733 req/sec** | 2.79 |

---

## 3. Core Optimization Techniques

1. **Zero Virtual DOM Overhead:**
   Unlike frameworks that reconstruct VNode trees on every state change, Sea compiles templates into direct DOM cloning (`template(html)`) and single-node paths (`child()`, `sibling()`). A reactive state change updates only the exact Text node or Attribute binding that subscribes to it.
2. **Longest Increasing Subsequence (LIS) with Typed Arrays:**
   `eachBlock` uses an $O(n \log n)$ LIS algorithm with flat `Int32Array` buffers and direct array lookups. When two rows are swapped in a 1,000-row list, only 2 DOM ranges move, while 998 rows remain completely untouched.
3. **Static DOM Hoisting:**
   Subtrees with no reactive interpolations or directives are hoisted to module scope and cloned directly as static fragments, eliminating runtime binding overhead.
4. **Clean Scope Disposal:**
   `createOwner` hierarchies tie all signals, effects, DOM nodes, event listeners, and cleanup handlers to their parent component. Unmounting an `#if` branch or `#each` item disposes all child resources in reverse order without lingering memory leaks.
5. **Contract-Driven Compiler Plugins:**
   `SeaCompilerPlugin` hooks run only when explicitly configured, adding zero runtime bytes and zero compiler overhead for standard projects.
6. **Separation of Interop Concerns:**
   `@sea/interop` resides in an independent package, ensuring that applications not using Web Components or external framework adapters do not pay a single byte of bundle size penalty.
7. **Zero-Allocation SSR Fast-Paths (`SsrCell` & Character-Scan Skip):**
   `ssrEach()` reuses a minimal prototype-backed `SsrCell` instead of allocating per-item closure wrappers, `collectSsrClass()` avoids `Set`/regex splits for single tokens, and `escapeHtml()`/`escapeAttr()` short-circuit immediately when strings contain no escapable HTML characters.
