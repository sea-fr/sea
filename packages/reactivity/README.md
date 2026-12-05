# `@sea/reactivity`

Zero-DOM, fine-grained pull-push reactive signal engine for **Sea Framework** (~2.67 KB gzip). Runs identically in browsers, Node.js, Cloudflare Workers, Vercel Edge, Deno, and Bun.

## Installation

```bash
npm install @sea/reactivity
```

## Key Primitives

- `signal(initial)` — Fine-grained reactive cell (`.get()`, `.set()`, `.update()`, `peek()`)
- `computed(fn)` — Lazy glitch-free derived signal with 3-state (`CLEAN`/`CHECK`/`DIRTY`) DAG evaluation
- `effect(fn)` — Coalesced microtask effect with deterministic `onCleanup()` disposal
- `reactive(obj)` / `raw(proxy)` — Lazy `WeakMap`-cached deep proxy for plain objects and arrays
- `createResource(source, fetcher)` — Reactive async fetcher with automatic `AbortSignal` cancellation
- `createOptimistic(source, reducer)` / `optimistic()` — Transient optimistic UI updates with automatic rollback
- `batch(fn)`, `flushSync(fn?)`, `untrack(fn)`, `createRoot(fn)`, `getOwner()`, `runWithOwner()`

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
