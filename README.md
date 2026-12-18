# Sea Framework

**Compiler-first, fine-grained reactive TypeScript UI & fullstack framework — built without a Virtual DOM.**

<p align="left">
  <a href="https://github.com/sea-fr/sea/actions/workflows/ci.yml"><img src="https://github.com/sea-fr/sea/actions/workflows/ci.yml/badge.svg" alt="CI Status"></a>
  <a href="https://www.npmjs.com/package/@sea-fr/runtime"><img src="https://img.shields.io/npm/v/@sea-fr/runtime.svg?style=flat-square&color=cyan" alt="npm version"></a>
  <a href="https://github.com/sea-fr/sea/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square" alt="License"></a>
  <a href="https://sea.web.id"><img src="https://img.shields.io/badge/scope-%40sea--fr-cyan.svg?style=flat-square" alt="Scope"></a>
</p>

🌐 **Official Website & Docs:** [https://sea.web.id](https://sea.web.id)  
📦 **GitHub Repository:** [https://github.com/sea-fr/sea](https://github.com/sea-fr/sea)

Sea compiles `.sea` Single-File Components (`<script>`, `<template>`, `<style>`) into direct DOM mutations paired with a glitch-free pull-push signal graph, scoped CSS, streaming SSR, file-based hybrid routing, and edge-ready fullstack adapters.

---

## Highlights

- **Zero Virtual DOM:** Static HTML subtrees compile to cached `<template>` clones with direct `nodeValue` / `setAttribute` updates and an `Int32Array` LIS keyed list reconciler.
- **Tiny Client Footprint:** `@sea/runtime` is **~1.04 KB gzip** and a standalone compiled SPA starts at **~1.98 KB gzip** (zero router bytes when unused).
- **Minimal Primitive Surface:** Six ergonomic primitives in `.sea` scripts — `state`, `derive`, `effect`, `props`, `ref`, `context` — plus `bindable`, `createResource`, and `optimistic`.
- **Optional Hybrid Router & Fullstack SeaKit:** File-based routing (`src/pages/**/*.sea`) with nested layout groups (`(auth)`, `(app)`), route param matchers (`[id=int].sea` + `src/params/*` with Standard Schema/RegExp/built-ins), cascading `parent()` / `useParentData()` inheritance, `.server.ts` loaders & progressive `<Form>` / `use:enhance` actions, universal `hooks.server.ts` & `hooks.client.ts` (`init`, `handle`, `handleFetch`, `handleError`), Out-of-Order streaming SSR (`renderDocumentToReadableStream` with CSP `nonce` & `timeoutMs`), Selective Islands (`client:load|idle|visible|media|only` via `@sea/runtime/islands` & `@sea/server/islands`), built-in `@sea/router/seo`, and Node / Static / Bun / Deno / Cloudflare / Vercel / Netlify / Auto adapters (`@sea/kit`).
- **First-Class DX, Tooling, Testing & DevTools:** Official Testing Library (`@sea/testing`), Reactive Signal Graph Inspector (`@sea/devtools`), Prettier 3 plugin (`prettier-plugin-sea`), LSP 3.17 Language Server (`@sea/language-server`), and VS Code extension (`editors/vscode`).

---

## Quick Start

Scaffold a new SPA or fullstack Sea project immediately using `create-sea` / `@sea-fr/create` (preconfigured with `@sea-fr/*` packages for zero-404 `npm install`):

```bash
npm create sea@latest my-app
# or via the scoped organization initializer:
npm create @sea-fr@latest my-app

cd my-app
npm install
npm run dev
```

Or select a starter preset directly (passing `--scope @sea-fr` or `--scope @sea` if using `@sea/cli` directly):

```bash
# Minimal SPA
npm create sea@latest my-spa -- --mode spa --yes

# Multi-page SPA dashboard with @sea-fr/router & Tailwind v4
npm create sea@latest ops-panel -- --template spa-dashboard

# Fullstack SSR with SeaKit, Tailwind v4, sea-auth & Drizzle ORM
npm create sea@latest saas-app -- --template fullstack-auth-db

# Or invoke the CLI package directly (auto-detects @sea-fr when installed as @sea-fr/cli)
npx @sea-fr/cli create my-app
```

See [templates/README.md](./templates/README.md) for the complete starter matrix.

---

## Example Component (`.sea`)

```html
<script lang="ts">
  interface Props {
    initial?: number;
  }

  let { initial = 0 }: Props = props();
  let count = state(initial);
  const doubled = derive(() => count * 2);

  function increment() {
    count++;
  }
</script>

<template>
  <section class="counter">
    <p>Count: {count} (double: {doubled})</p>
    <button type="button" onclick={increment}>Increment</button>
  </section>
</template>

<style>
  .counter {
    display: inline-flex;
    gap: 0.75rem;
    align-items: center;
  }
</style>
```

---

## Packages

All libraries live under [`packages/`](./packages) and publish to npm cleanly as ESM-first packages with generated TypeScript declarations:

| Package | Version | Description | Directory |
| :--- | :---: | :--- | :--- |
| [`@sea/runtime`](./packages/runtime) | `1.0.0-rc.1` | Public component runtime, `mount`, `hydrate`, `Boundary`, `context` | `packages/runtime` |
| [`@sea/reactivity`](./packages/reactivity) | `1.0.0-rc.1` | **Frozen 1.0:** Zero-DOM pull-push signal graph, `computed`, `effect`, `batch`, `optimistic` | `packages/reactivity` |
| [`@sea/dom`](./packages/dom) | `1.0.0-rc.1` | **Frozen 1.0:** Direct DOM helpers, LIS diffing, `./transitions`, accessible `./actions` | `packages/dom` |
| [`@sea/router`](./packages/router) | `1.0.0-rc.1` | **Frozen 1.0:** File-based & declarative router, `./core`, `./discovery`, `./server`, `./seo`, `./enhance` | `packages/router` |
| [`@sea/kit`](./packages/kit) | `1.0.0-rc.1` | **Frozen 1.0:** Fullstack SeaKit runtime, HTTP cache/ISR, `./auth`, `./edge`, SSG & 8 adapters | `packages/kit` |
| [`@sea/forms`](./packages/forms) | `1.0.0-rc.1` | **Frozen 1.0:** Reactive form state, Standard Schema/Zod validation & server error mapping | `packages/forms` |
| [`@sea/i18n`](./packages/i18n) | `1.0.0-rc.1` | **Frozen 1.0:** Reactive translations, pluralization, cached `Intl` formatters & localized routes | `packages/i18n` |
| [`@sea/motion`](./packages/motion) | `1.0.0-rc.1` | Physics `spring`, `tweened` stores, and FLIP `use:layout` transitions | `packages/motion` |
| [`@sea/icons`](./packages/icons) | `1.0.0-rc.1` | Lightweight reactive SVG icons & official Lucide adapter (`@sea/icons/lucide`) | `packages/icons` |
| [`@sea/compiler`](./packages/compiler) | `1.0.0-rc.1` | `.sea` SFC parser, semantic analyzer, HTML5 invariants, CSS scoper, `dom` & `ssr` codegen | `packages/compiler` |
| [`@sea/server`](./packages/server) | `1.0.0-rc.1` | Request-isolated SSR, HTML/URL escaping, streaming & hydration markers | `packages/server` |
| [`@sea/vite-plugin`](./packages/vite-plugin) | `1.0.0-rc.1` | Vite integration, virtual CSS modules, HMR, image asset queries | `packages/vite-plugin` |
| [`@sea/cli`](./packages/cli) | `1.0.0-rc.1` | CLI (`sea create`, `dev`, `build`, `preview`, `check`, `sea-check`, `format`, `lint`) | `packages/cli` |
| [`@sea/create`](./packages/create) | `1.0.0-rc.1` | Project initializer meta-package (`@sea-fr/create` & `create-sea` for `npm create sea@latest`) | `packages/create` |
| [`@sea/devtools`](./packages/devtools) | `1.0.0-rc.1` | Signal graph DAG inspector, live state mutation, timeline ring-buffer & cycle diagnostics | `packages/devtools` |
| [`@sea/testing`](./packages/testing) | `1.0.0-rc.1` | Official test suite: `renderSea`, accessible queries, `userEvent`, `mockRouter` & SSR helpers | `packages/testing` |
| [`@sea/interop`](./packages/interop) | `1.0.0-rc.1` | Optional Web Components (`defineSeaElement`) & third-party adapters | `packages/interop` |
| [`@sea/language-server`](./packages/language-server) | `1.0.0-rc.1` | Standalone LSP 3.17 server (`sea-language-server`, `sea-lsp`) | `packages/language-server` |
| [`prettier-plugin-sea`](./packages/prettier-plugin) | `1.0.0-rc.1` | Official Prettier 3 formatter for `.sea` components | `packages/prettier-plugin` |
| [`@sea/shared`](./packages/shared) | `1.0.0-rc.1` | Shared HTML/SVG metadata, escapers, and compiler/runtime error types | `packages/shared` |
| [`@sea/types`](./packages/types) | `1.0.0-rc.1` | TypeScript helper contracts and ambient `.sea` declarations | `packages/types` |

- **Examples:** [`examples/`](./examples) — standalone reactive SPA, SSG docs portal, and fullstack SeaKit `.sea` demo apps.
- **Templates:** [`templates/`](./templates) — production starter presets wired with `@sea/kit`, `@sea/forms`, and `@sea/i18n`.
- **VS Code Extension:** [`editors/vscode`](./editors/vscode) — syntax grammar, snippets, formatting, and LSP integration.

---

## Documentation

- [API Stability & 1.0.0 Freeze Policy](./docs/architecture/STABILITY.md) & [Frozen API Contract (`api-freeze-1.0.json`)](./docs/architecture/api-freeze-1.0.json)
- [1.0.0 Migration & Upgrade Guide](./docs/guides/MIGRATION_1_0.md)
- [Technical Architecture & Specification](./docs/architecture/SPECIFICATION.md)
- [Architecture Decision Records (ADRs)](./docs/architecture/ADR.md)
- [Router Developer Guide](./docs/guides/ROUTER.md) & [Router Specification](./docs/architecture/ROUTER.md)
- [External Ecosystem & Interop Guide](./docs/guides/ECOSYSTEM.md)
- [Publishing, Changesets & 2-Way Sync Guide](./docs/guides/PUBLISHING.md)
- [Benchmarks & Bundle Size Audits](./docs/performance/BENCHMARKS.md)
- [Roadmap](./docs/architecture/ROADMAP.md)
- [Changelog](./CHANGELOG.md)

---

## Workspace Development

Requirements: **Node.js >= 20** (tested on Node 22) and `npm >= 10` (or `pnpm`).

```bash
# Install dependencies & link workspace packages
npm install

# Build all 21 packages in topological dependency order
npm run build:packages

# Type-check and run the full test suite
npm run lint
npm test

# Run the reproducible benchmark suite (micro-benchmarks + real HTTP load)
npm run bench

# Review PR code & security checks locally
npm run pr:review

# Create a Changeset, bump versions, and check release status
npm run changeset:add
npm run changeset:status
npm run changeset:version

# Verify npm tarballs & generate release artifacts (.tgz + SHA256SUMS.txt)
npm run publish:check
npm run publish:pack

# Sync public open-source repo (packages, docs, examples, OSS metadata -> https://github.com/sea-fr/sea)
npm run sync:public

# Sync verified public PR changes back to private workspace (2-way sync)
npm run sync:reverse -- --dry-run

# Staging npm (@sea-fr/*) & GitHub publish dry-runs
npm run publish:npm:staging:dry-run
npm run publish:github:dry-run
```

---

## Community, Governance, Security & License

- **Contributing:** See [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Governance:** See [GOVERNANCE.md](./GOVERNANCE.md) & [MAINTAINERS.md](./MAINTAINERS.md)
- **Support:** See [SUPPORT.md](./SUPPORT.md)
- **Code of Conduct:** See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- **Security Policy:** See [SECURITY.md](./SECURITY.md)
- **Third-Party Notices:** See [NOTICE](./NOTICE)
- **License:** [MIT](./LICENSE) © Sea Framework Authors
