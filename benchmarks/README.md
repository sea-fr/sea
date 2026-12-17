# Sea Benchmark Suite

Comprehensive, reproducible benchmark harness measuring the DOM runtime, fine-grained reactivity graph, server-side rendering (SSR), compiler throughput, and bundle sizes of the Sea frontend framework.

---

## 1. Running Benchmarks

### Full Benchmark Suite
```bash
npm run bench
# or
node --import tsx/esm benchmarks/runner.ts
```

### Filtered Benchmark Categories
```bash
node --import tsx/esm benchmarks/runner.ts reactivity
node --import tsx/esm benchmarks/runner.ts dom
node --import tsx/esm benchmarks/runner.ts ssr
node --import tsx/esm benchmarks/runner.ts compiler
node --import tsx/esm benchmarks/runner.ts router
node --import tsx/esm benchmarks/runner.ts bundle
node --import tsx/esm benchmarks/runner.ts http
```

### CLI Command
```bash
npx sea bench
```

### Interactive In-Browser Runner
Open the Sea Playground at `http://localhost:3000` (or `npm run dev`) and select the **Benchmark Runner** preset in the navigation bar. Click the interactive buttons to execute 1,000-row creations, updates, swaps, and 100k signal operations directly inside the browser with high-resolution performance badges.

---

## 2. Benchmark Categories & Methodology

All benchmarks use `performance.now()` high-resolution timers, unmeasured warm-up iterations (to allow V8 TurboFan tier-up and JIT stabilization), multiple measured sample rounds, and compute arithmetic mean, median, min, max, standard deviation, and operations per second.

### A. Keyed DOM Reconciliation (JS Framework Benchmark Style)
Located in `benchmarks/src/dom-benchmarks.ts`:
- **Create 1,000 rows:** Mounts a table and populates 1,000 rows with unique IDs and random labels.
- **Replace 1,000 rows:** Swaps the entire 1,000-row list with 1,000 fresh rows.
- **Update every 10th row:** Modifies the label of 100 rows in place (verifying fine-grained text node updates without tearing down rows).
- **Select row:** Selects a row, testing class toggle on the newly selected row and unselecting the previously selected row.
- **Swap 2 rows:** Swaps row 4 and row 992, testing Longest Increasing Subsequence (LIS) minimal 2-move DOM reconciliation.
- **Remove single row:** Deletes row 500 from the middle.
- **Append 1,000 rows:** Appends 1,000 rows to 1,000 existing rows (total 2,000 rows).
- **Clear all rows:** Clears 1,000 rows to 0.
- **Create 10,000 rows (Stress test):** Mounts 10,000 rows.

### B. Fine-Grained Reactivity Engine
Located in `benchmarks/src/reactivity-benchmarks.ts`:
- **100k Signal Writes/Reads:** Raw write/read cycle throughput on unlinked and linked signals.
- **Diamond Graph (10k updates):** 1 source signal -> 2 derived signals (`a * 2`, `a * 3`) -> 1 output computed (`left + right`), verifying glitch-free single evaluation per update.
- **Deep 100-Level Chain (1k updates):** 100 sequentially linked `computed()` nodes, measuring propagation from root to leaf.
- **Dynamic Conditional Toggles (10k):** Conditional branch expression ($A ? B : C$) toggling back and forth, verifying unneeded dependencies are cleanly unlinked with zero zombie subscriptions.
- **Batched Updates (10k writes/batch):** 1,000 writes grouped inside `batch()`, verifying a single unified effect execution.

### C. Server-Side Rendering (SSR)
Located in `benchmarks/src/ssr-benchmarks.ts`:
- **Simple Component:** 10,000 HTML string generations testing string building and escaping speed.
- **Complex Catalog (100-item loop):** 1,000 renders of a deep component tree featuring loops, conditionals, style injections, dynamic attributes, and child components.

### D. Compiler Micro-Benchmarks
Located in `benchmarks/src/compiler-benchmarks.ts`:
- **SFC Block Extraction:** 1,000 parses testing raw `<script>`, `<template>`, `<style>` block scanning.
- **Small Component Compile:** 1,000 full compilations (`Button.sea`).
- **Medium Component Compile:** 500 full compilations (`TodoApp.sea`).
- **Large Dashboard SFC:** 200 full compilations (`Dashboard.sea` with complex layout, filters, and reactive derives).

### E. Real HTTP Server Load & Latency
Located in `benchmarks/src/http-benchmarks.ts`:
- **JSON Baseline (`/api/ping`):** Measures baseline Node.js HTTP overhead with keep-alive connections.
- **SSR Simple Document (`/ssr/simple`):** Measures end-to-end HTML document generation and transmission over TCP sockets.
- **SSR Complex Catalog (`/ssr/complex`):** Measures high-concurrency throughput under heavy SSR workload (100-item table with fine-grained each loops, dynamic class attributes, and conditional badges).
- **SSR Streaming Chunked (`/ssr/stream`):** Measures chunked transfer streaming throughput via `renderDocumentToReadableStream`.
- Reports operations/sec, p50, p95, and p99 latency percentiles across concurrent worker pools.

### F. Bundle Size & Tree-Shaking Audit
Located in `benchmarks/src/bundle-size-benchmarks.ts`:
- Audits raw bytes, minified bytes, gzip bytes, and brotli bytes for all `@sea/*` workspace packages and a real standalone "Hello World" application bundle built with `esbuild`.

---

## 3. Reference Measurements

Recorded on Linux x64 (2 vCPU container, Node.js v22.23.5, V8 12.4.254.21):

| Package | Raw Size | Minified | Gzip | Brotli |
| :--- | :---: | :---: | :---: | :---: |
| `@sea/reactivity` | 15.70 KB | 6.89 KB | **2.65 KB** | 2.45 KB |
| `@sea/dom` | 29.85 KB | 12.15 KB | **4.55 KB** | 4.12 KB |
| `@sea/runtime` | 4.73 KB | 2.69 KB | **1.04 KB** | 0.91 KB |
| `@sea/server` | 10.83 KB | 5.52 KB | **2.39 KB** | 2.14 KB |
| `@sea/compiler` | 122.05 KB | 55.64 KB | **16.90 KB** | 14.81 KB |
| `@sea/interop` | 7.08 KB | 3.10 KB | **1.39 KB** | 1.21 KB |
| `@sea/shared` | 4.80 KB | 3.06 KB | **1.50 KB** | 1.32 KB |
| `@sea/types` | 0.14 KB | 0.05 KB | **0.07 KB** | 0.05 KB |
| **Standalone Hello World App** | 4.50 KB | 4.49 KB | **1.97 KB** | 1.77 KB |
