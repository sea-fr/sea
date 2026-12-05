# External Library, Dependency & Plugin Ecosystem

Sea integrates directly with the standard Node.js, npm, Vite/Rollup, and TypeScript ecosystems without requiring a custom package manager, proprietary module loader, or special library rewrites.

---

## 1. Native npm Dependencies

Standard `npm install` (as well as `pnpm` and `yarn`) packages work inside `.sea` `<script>` blocks, `.ts`/`.js` utility modules, and application entry points:

- **ESM & CommonJS interop:** Native ESM packages bundle directly; CommonJS packages (`dotenv`, legacy utilities) resolve through Vite/Rollup CommonJS interop.
- **Import forms preserved:** Named (`{ z }`), default (`axios`), mixed default + named (`MagicString, { SourceMap }`), namespace (`* as Parser`), `import type`, package subpath exports (`pkg/utils`), and conditional `package.json` `"exports"` (`import` / `require` / `types` / `style`) are preserved intact by `@sea/compiler`.
- **Type-only stripping & module augmentation:** TypeScript `import type` specifiers (both standalone and mixed inside value imports) and `declare module '...'` augmentations are stripped from runtime output while remaining visible to `tsc`.

---

## 2. Bundling, Tree Shaking, Code Splitting & Deduplication

`@sea/vite-plugin` configures Vite with:

- **Deduplication (`resolve.dedupe` & `optimizeDeps.exclude`):** Core `@sea/*` runtime packages (`@sea/reactivity`, `@sea/dom`, `@sea/runtime`, `@sea/shared`, `@sea/server`, `@sea/interop`) are deduplicated so multiple packages sharing the same app never instantiate duplicate reactive graphs.
- **Tree shaking & ESM minification:** Standard Rollup/esbuild dead-code elimination removes unused exports (for example unused icon components from `lucide-react`).
- **Dynamic imports & code splitting:** Standard `import('./LazyView.sea')` splits `.sea` components and their scoped virtual CSS into separate async chunks.
- **Source maps:** `@sea/compiler` produces v3 source maps chained cleanly through Vite/Rollup.

---

## 3. TypeScript Ecosystem Compatibility

- `.d.ts` declarations, generics, inference, `@types/*` packages, `declare module` augmentations, and `tsconfig.json` `paths` aliases work unchanged.
- Include `/// <reference types="@sea/types/sea" />` (or add `"@sea/types/sea"` to `tsconfig.json` `types`) to type `.sea` imports cleanly.
- Notice `@sea/cli` declares `typescript` as an optional `peerDependency` so lightweight installs work when typechecking is disabled and `sea check --tsc` runs against the project's own TypeScript version.

---

## 4. Three-Level External UI Component Integration

### Level A — Native Sea Components (`.sea`)
Import and compose `.sea` components directly with reactive getter props, `<slot>` projection, `<component is={...}>`, and `context()`.

### Level B — Web Components & Custom Elements
Sea compiles lowercase hyphenated tags (e.g. `<my-chart>`) as standard Custom Elements:

- **Direct DOM properties (`prop:*`):** Use `prop:items={list}` to assign values strictly as JavaScript properties via `@sea/dom`'s `setProp()`.
- **Smart Custom Element attributes:** On hyphenated tags (`tagName.includes('-')`), dynamic object, array, function, or known property bindings (excluding `data-*`, `aria-*`, `class`, `style`, `slot`) also route to `setProp()` automatically rather than coercing objects to `"[object Object]"`.
- **Custom events & native Shadow DOM slots:** `onselect={handler}` attaches DOM event listeners cleanly, and `<span slot="header">` preserves its `slot="header"` attribute on HTML/Custom Elements for Shadow DOM slot projection.
- **Exporting Sea components as Web Components (`@sea/interop`):** Use `defineSeaElement('my-badge', BadgeView, { props, events, styles, shadow })` from `@sea/interop`. Attributes, properties, custom events, and `<slot>` placeholders inside `.sea` templates bridge automatically into Shadow DOM custom elements.

### Level C — Optional Interoperability Adapters (`@sea/interop`)
External libraries (imperative DOM widgets like charts/editors/maps, or user-provided React components) can be wrapped using the **separate optional** `@sea/interop` package (`createMountAdapter`, `createReactAdapter`):

```ts
import { createMountAdapter, createReactAdapter } from '@sea/interop';
```

- **Zero core bloat:** `@sea/runtime`, `@sea/dom`, and `@sea/reactivity` have zero dependency on `@sea/interop` or third-party frameworks.
- **Honest documented boundaries:** Interop adapters bridge reactive prop snapshots (`mount` / `update` / `unmount`) cleanly inside Sea's `onCleanup` lifecycle, but do **not** claim universal compatibility with another framework's context trees, Suspense boundaries, or compiler-specific template slots.

---

## 5. External CSS & Styling Ecosystem

- Global CSS (`import './global.css'`), CSS variables, CSS Modules (`import styles from './Card.module.css'`), external package CSS exports (`import 'pkg/theme.css'`), Tailwind CSS, UnoCSS, PostCSS, and Sass work seamlessly via Vite's CSS pipeline.
- `.sea` `<style>` blocks are scoped at compile time using deterministic `[data-sea-<hash>]` attributes, while `<style global>` and `:global(...)` allow deliberate global styling without leaking scoped rules.

---

## 6. Standard Browser APIs

Sea does not wrap or restrict standard browser APIs. `fetch`, `WebSocket`, `IndexedDB`, `localStorage`/`sessionStorage`, `Web Workers`, `ResizeObserver`/`IntersectionObserver`, `Canvas`/`WebGL`, and `customElements` can be used directly inside event handlers, `onMount`, `effect` (with `onCleanup` teardown), or `.ts` modules.

---

## 7. Compiler Plugin & Extension Contract (`SeaCompilerPlugin`)

Extensions run **only when configured** (`plugins: [...]` in `compile()` or `sea({ plugins })` in Vite), adding zero overhead when unused:

- **Lifecycle hooks:** `setup`, `preprocessSource`, `preprocessScript`, `preprocessTemplate`, `preprocessStyle` (e.g. `lang="scss"` / `lang="postcss"`), `inspectAst`, and `postprocessResult`.
- **Versioning & validation:** `validateCompilerPlugins()` validates plugin names (`SEA801`) and `apiVersion` / `compatibility.seaCompilerVersion` semver compatibility (`SEA802`).
- **Error isolation:** Exceptions thrown inside plugins or via `ctx.error()` are captured as structured `SEA800` `CompilerDiagnostic` errors with file/plugin attribution.
