# Sea Framework — Technical Architecture & Specification (Phase 1)

**Status:** Approved Baseline (Phase 1)  
**Package Scope:** `@sea/*`  
**Component Extension:** `.sea`  
**CLI:** `sea`  

---

## 1. Design Philosophy

Sea is a compiler-first, fine-grained reactive TypeScript UI framework built around four non-negotiable engineering goals:

1. **Compiler-First Execution:** Static structure, dependency discovery, DOM template cloning, CSS scoping, and SSR serialization are resolved at build time. The browser receives direct DOM mutation instructions—never a Virtual DOM diffing engine or runtime template parser.
2. **Fine-Grained Signal Reactivity:** State changes propagate through a pull-push directed acyclic graph (DAG) directly to the exact text node, attribute, or control-flow anchor that depends on them. Component setup functions execute once on mount.
3. **Minimal Public Surface:** Six core primitives (`state`, `derive`, `effect`, `props`, `ref`, `context`) cover 95% of application state and composition needs without lifecycle sprawl or `.value` boilerplate inside `.sea` components.
4. **TypeScript-First Ergonomics:** `.sea` `<script lang="ts">` blocks type-check cleanly via standard TypeScript semantics. Reactive primitives preserve native value types in TypeScript signatures while the compiler lowers reads/writes into signal operations.

---

## 2. Environment Baseline & Workspace Strategy

Inspected runtime baseline:
- **Node.js:** `v22.23.5`
- **Package Manager:** `npm 10.9.9` (`pnpm` is not installed in the container; therefore **npm workspaces** in root `package.json` serve as the primary workspace runner, with `pnpm-workspace.yaml` also provided for external contributors).
- **TypeScript:** `7.0.2` (native `tsc` binary CLI; does not expose legacy JS `ts.createSourceFile` / `ts.createProgram` APIs at runtime).
- **Compiler Toolchain Choice:** Because `typescript@7.0.2` is CLI-only at runtime, `@sea/compiler` uses `@babel/parser` (TypeScript + ESM AST with exact source locations), `magic-string` (source-map-preserving surgical rewrites), and `esbuild` (fast TS type stripping and bundling), while `tsc --noEmit` handles type verification.

---

## 3. Public Component Syntax (`.sea` SFC)

A `.sea` file contains up to three top-level blocks: `<script>`, `<template>`, and `<style>`.

```html
<script lang="ts">
  interface Props {
    initial?: number;
    label?: string;
  }

  let { initial = 0, label = 'Counter' }: Props = props();
  let count = state(initial);
  const double = derive(() => count * 2);

  function increment() {
    count++;
  }
</script>

<template>
  <section class="counter">
    <h2>{label}</h2>
    <p>{count} (double: {double})</p>
    <button onclick={increment}>Increment</button>
  </section>
</template>

<style>
  .counter {
    padding: 1.25rem;
  }
</style>
```

### 3.1 Template Features

| Feature | Syntax | Semantics |
| :--- | :--- | :--- |
| Text interpolation | `<p>{expr}</p>` | Escaped text node update via `nodeValue` / `textContent`. |
| Raw HTML (opt-in) | `{@html expr}` | Explicit innerHTML insertion; never implied by `{expr}`. |
| Local constant | `{@const full = a + b}` | Block-scoped derived expression inside template blocks. |
| Dynamic attribute | `<button disabled={busy}>` | Updates attribute/property only when dependencies change. |
| Shorthand attribute | `<button {disabled}>` | Equivalent to `disabled={disabled}`. |
| Property binding | `<my-el prop:data={obj}>` | Assigns JS DOM/Custom Element property directly via `setProp()`. |
| Spread attributes | `<div {...rest}>` | Reactive attribute/event spread for wrapper components. |
| Class binding | `class:active={isActive}` | Toggles `classList.toggle('active', Boolean(val))`. |
| Style binding | `style:color={hex}` | Sets `el.style.setProperty('color', val)`. |
| Events & modifiers | `onclick\|preventDefault\|stopPropagation={fn}` | Supported modifiers: `preventDefault`, `stopPropagation`, `once`, `capture`, `passive`, `self`. |
| Conditionals | `{#if a}...{:else if b}...{:else}...{/if}` | Anchor-comment bounded branch swap with subtree disposal. |
| Keyed lists | `{#each list as item, i (item.id)}...{:else}...{/each}` | Keyed LIS reconciliation preserving DOM identity & child state. |
| DOM / Component ref | `<input ref={inputEl} />` | Assigns DOM element or component handle on mount, clears on unmount. |
| Slots | `<slot />`, `<slot name="title">Default</slot>` | Lightweight projection with `slot="name"` on children. |
| Dynamic component | `<component is={ActiveView} {...props} />` | Tears down previous component root and mounts new one reactively. |
| Error boundary | `<boundary fallback={(err, reset) => ...}>...</boundary>` | Catches synchronous render/effect errors inside subtree and allows recovery. |

### 3.2 CSS Engine

- **Scoped by default:** `<style>` hashes selectors at compile time with a deterministic content hash (`[data-v-xxxxxx]` or `.v-xxxxxx` class on component elements).
- **Global opt-out:** `<style global>` or `:global(.selector)` emits unscoped selectors.
- **No runtime CSS-in-JS parser:** Zero runtime style parsing; compiled CSS is extracted into virtual `.css` modules for Vite or returned by `compile()` for SSR/bundlers.

---

## 4. Public Reactive & Component API

Inside `.sea` `<script>` blocks, the 6 core primitives are available with compiler lowering:

```ts
// TypeScript surface (exposed via @sea/runtime & @sea/types)
export declare function state<T>(initialValue: T): T;
export declare function derive<T>(computation: () => T): T;
export declare function effect(fn: () => void | (() => void)): () => void;
export declare function props<T extends Record<string, any>>(): T;
export declare function ref<T = Element>(): { current: T | null };
export declare function context<T>(key: symbol | string, defaultValue?: T): {
  provide(value: T): void;
  inject(): T;
};
```

Additional explicit runtime utilities in `@sea/reactivity` and `@sea/runtime`:
- `signal<T>(initial)` — explicit `.get()` / `.set()` / `.update()` primitive for `.ts` modules and compiler lowering.
- `computed<T>(fn)` — explicit lazy derived primitive.
- `batch(fn)` — coalesces multiple writes into a single microtask flush.
- `flushSync(fn?)` — synchronously flushes pending effects.
- `untrack(fn)` — reads signals without registering dependencies.
- `createRoot(fn)` / `onCleanup(fn)` / `onMount(fn)` — deterministic ownership & disposal primitives.
- `mount(Component, target, props?)` / `unmount(handle)` / `hydrate(Component, target, props?)`.

### 4.1 Reactive Object & Array Semantics

- Primitive values (`number`, `string`, `boolean`, `symbol`, `bigint`, `null`, `undefined`) use direct `Object.is` comparison in signal cells.
- Plain objects and arrays passed to `state(...)` use a **lazy, WeakMap-cached reactive proxy**:
  - Nested objects/arrays are only wrapped when accessed inside a reactive tracking scope (`derive`, `effect`, or template expression).
  - Property reads subscribe only to that property key (not the whole object), preventing unrelated re-renders.
  - Array mutations (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`) batch index/length notifications atomically.
  - Non-plain objects (`Date`, `RegExp`, `Map`, `Set`, `HTMLElement`, class instances) are never proxied automatically unless explicitly replaced.

### 4.2 Scheduling & Execution Semantics

1. **Glitch-Free Pull-Push Graph:**
   - Writing a signal marks direct dependents `DIRTY` and transitive `computed` nodes `CHECK`, enqueueing affected `effect` nodes.
   - Reading a `computed` node in `CHECK` state verifies whether any upstream dependency actually changed value before recomputing (`CLEAN` fast-path).
2. **Microtask Flush & Batching:**
   - Effects execute synchronously once on initial `effect()` creation (to establish initial DOM state deterministically).
   - Subsequent updates caused by signal writes schedule a single microtask flush (`queueMicrotask`), deduplicating repeated effect triggers within the same tick.
   - `batch(fn)` defers effect scheduling until the outermost `batch` exits.
   - Infinite feedback loops are guarded (`MAX_FLUSH_ITERATIONS = 100`), throwing a descriptive `SeaReactiveCycleError` instead of hanging the browser tab.
3. **Deterministic Ownership:**
   - Every component instance creates an ownership scope (`createRoot`).
   - All `derive`, `effect`, event listeners, child components, and `onCleanup` callbacks created within that scope are disposed automatically in reverse order when the component or `#if`/`#each` branch unmounts.

---

## 5. Compiler Architecture (`@sea/compiler`)

The compiler transforms `.sea` source into standard ESM JavaScript + CSS + SourceMap v3 through a deterministic 7-phase pipeline:

1. **SFC Block Extraction:** Locate `<script>`, `<template>`, `<style>` blocks with exact byte offsets and line/column mappings.
2. **Script AST Parsing & Analysis:** Parse `<script>` via `@babel/parser` (`typescript` plugin). Identify `state()`, `derive()`, `props()`, `ref()`, `context()`, imported components, and reactive mutations (`++`, `--`, `=`, `+=`, property assignments).
3. **Template Parsing:** Recursive-descent parser producing a typed `TemplateNode` AST (`Element`, `Component`, `Text`, `Interpolation`, `IfBlock`, `EachBlock`, `Slot`, `Boundary`, `RawHtml`, `ConstTag`, `Comment`) with exact source spans.
4. **Style Parsing & Scoping:** Rewrite CSS selectors to append `[data-v-<hash>]` (respecting `:global(...)`, `@media`, `@keyframes`), minify optionally, and preserve CSS source maps.
5. **Semantic & Dependency Analysis:**
   - Cross-reference template expressions against script bindings to classify expressions as **static** (compile-time constant), **setup-time** (non-reactive local `const`), or **reactive** (depends on `state`, `derive`, or `props`).
   - Validate directives, duplicate keys, unclosed tags, and invalid `{#if}`/`{#each}` structure, emitting structured `CompilerDiagnostic` items.
6. **Optimization Pass:**
   - **Static DOM Hoisting:** Contiguous static HTML subtrees become module-level `template("<div>...</div>")` strings parsed once via `<template>.content` and cloned with `cloneNode(true)`.
   - **Constant Folding & Dead-Branch Pruning:** Compile-time constant `{#if false}` or `{#if true}` branches are simplified when pure.
   - **Direct Node Paths:** Dynamic nodes receive direct `firstChild` / `nextSibling` traversal paths rather than `querySelector` lookups.
7. **Code Generation (`dom` & `ssr` targets):**
   - `dom` target: Emits ESM component factory functions using `@sea/dom` and `@sea/reactivity` imports, plus `magic-string` combined source maps.
   - `ssr` target: Emits pure string-building `render(props, ctx)` functions using `@sea/server` escaping helpers, with zero DOM references.
8. **Optional Compiler Plugins (`SeaCompilerPlugin`):** Contract-driven hooks (`setup`, `preprocessSource`, `preprocessScript`, `preprocessTemplate`, `preprocessStyle`, `inspectAst`, `postprocessResult`) with `validateCompilerPlugins()` compatibility enforcement (`SEA801`/`SEA802`) and isolated `SEA800` error capture. Zero overhead when unused.

---

## 6. Runtime & Rendering Architecture

- `@sea/reactivity` (~2–3 KB min+gzip target): Pure JS/TS reactive graph. Zero DOM or browser globals; runs identically in Node, Workers, Deno, Bun, and browsers.
- `@sea/dom` (~3–4 KB min+gzip target):
  - `template(html, isSvg?)`: Lazily instantiates `<template>` and clones via `cloneNode(true)`.
  - `insertText(anchor)` / `setText(node, value)`: Direct `nodeValue` updates.
  - `setAttr`, `setProp`, `setClass`, `setStyle`, `listen(el, event, fn, opts)`.
  - `ifBlock(anchor, getBranch)`: Swaps comment-anchored branches cleanly inside isolated `createRoot` scopes.
  - `eachBlock(anchor, getList, getKey, renderItem)`: O(n) fast-path for append/prepend/clear plus Longest Increasing Subsequence (LIS) keyed DOM move minimization.
- `@sea/runtime`: Thin public entry combining `@sea/reactivity` + `@sea/dom` + component `mount` / `hydrate` / `Boundary` / `context`.
- `@sea/server`: Independent SSR engine using isolated per-request context stacks (`AsyncLocalStorage`-compatible or synchronous render context passed down tree), `escapeHtml`, `escapeAttr`, hydration comment markers (`<!--[-->` / `<!--]-->`), and `renderToString`.

---

## 7. Monorepo & Package Boundaries

```text
sea/
├── packages/
│   ├── shared/        # @sea/shared — HTML/SVG tables, escaping, diagnostic types
│   ├── reactivity/    # @sea/reactivity — zero-DOM signal/derive/effect/scheduler
│   ├── dom/           # @sea/dom — direct DOM helpers, keyed LIS list, template()
│   ├── runtime/       # @sea/runtime — public API, mount, hydrate, context, Boundary
│   ├── compiler/      # @sea/compiler — .sea parser, analyzer, optimizer, DOM/SSR codegen
│   ├── server/        # @sea/server — SSR renderToString, escaping, hydration markers
│   ├── interop/       # @sea/interop — optional Web Components (defineSeaElement) & adapters
│   ├── vite-plugin/   # @sea/vite-plugin — Vite transform, CSS virtual modules, HMR
│   ├── cli/           # @sea/cli — sea dev/build/preview/check/format/lint & project scaffold
│   └── types/         # @sea/types — .sea ambient declarations & TS helper types
├── playground/        # Interactive Vite playground & compiler inspector
├── examples/          # Reference apps (Counter, TodoMVC, Dashboard)
├── benchmarks/        # Reproducible benchmark suite (JS Framework Benchmark & SSR)
├── tests/             # Cross-package integration & Playwright E2E tests
└── docs/              # Architecture specs, ADRs, and user documentation
```

### Dependency DAG (Strictly Acyclic)
- `shared` ← *(no internal deps)*
- `reactivity` ← `shared`
- `dom` ← `reactivity`, `shared`
- `runtime` ← `reactivity`, `dom`, `shared`
- `interop` ← `runtime`, `dom`, `reactivity` *(optional peerDependencies)*
- `server` ← `shared`
- `compiler` ← `shared`
- `vite-plugin` ← `compiler`, `shared`
- `cli` ← `vite-plugin`, `compiler`, `shared`
- `types` ← *(type-only)*

---

## 8. Error Handling & Security

- **XSS-Safe Defaults:** `{expr}` always writes via `Text.nodeValue` on client and `escapeHtml()` on server. Dynamic attributes validate URL schemes or serialize safely via `escapeAttr()`. `{@html expr}` is explicitly opt-in.
- **No `eval` / `new Function`:** Compiler generates static ESM code at build time.
- **SSR Request Isolation:** No module-level mutable request state; context is scoped strictly to the active render call.
- **Diagnostics:** Compiler errors include `code`, `severity`, `message`, `file`, `line`, `column`, and source snippet frame.
- **Runtime Boundaries:** `<boundary>` captures synchronous errors in child setup/effects, disposes the broken subtree cleanly, and renders the fallback UI.

---

## 9. Testing, Benchmarking & Publishing Strategy

- **Unit & Integration:** Vitest + `happy-dom` / `jsdom` for `@sea/reactivity`, `@sea/compiler`, `@sea/dom`, `@sea/runtime`, `@sea/server`.
- **E2E:** Playwright across Chromium, Firefox, and WebKit for real DOM rendering, events, keyed lists, HMR, and hydration.
- **Benchmarks:** Reproducible harness comparing initial mount, 1k/10k keyed row creation/swap/delete, deep tree updates, bundle size (min+gzip), and SSR throughput—reporting exact hardware, Node, browser, and framework versions with zero fabricated numbers.
- **Publishing Readiness:** Every package ships ESM (`dist/index.mjs`) + `.d.ts` (`dist/index.d.ts`) + strict `"exports"` maps + `"files": ["dist"]` + Apache-2.0/MIT license + repository metadata, validated via `npm pack --dry-run` and CI (GitHub Actions with OIDC trusted publishing).
