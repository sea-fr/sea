# Changelog

All notable changes and architectural milestones in **Sea Framework** are documented in this file.

## [2.0.0] — 2026-12-18

- **@sea-fr/types@2.0.0** (`@sea/types`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/shared@2.0.0** (`@sea/shared`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/server@2.0.0** (`@sea/server`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/reactivity@2.0.0** (`@sea/reactivity`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/compiler@2.0.0** (`@sea/compiler`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/prettier-plugin-sea@2.0.0** (`prettier-plugin-sea`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/dom@2.0.0** (`@sea/dom`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/icons@2.0.0** (`@sea/icons`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/runtime@2.0.0** (`@sea/runtime`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/router@2.0.0** (`@sea/router`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/kit@2.0.0** (`@sea/kit`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/interop@2.0.0** (`@sea/interop`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/vite-plugin@2.0.0** (`@sea/vite-plugin`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/cli@2.0.0** (`@sea/cli`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/create@2.0.0** (`@sea/create`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/language-server@2.0.0** (`@sea/language-server`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/testing@2.0.0** (`@sea/testing`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/devtools@2.0.0** (`@sea/devtools`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/motion@2.0.0** (`@sea/motion`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/forms@2.0.0** (`@sea/forms`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.
- **@sea-fr/i18n@2.0.0** (`@sea/i18n`): Published Sea Framework 2.0.0 across all 21 @sea-fr/* packages and create-sea on npm, with unified workspace tooling, examples, and documentation.

## [1.0.0-rc.1] — 2026-12-17

### 1.0.0 Release Candidate Staging & Tarball Verification
- Prepared the \`1.0.0-rc.1\` release candidate across all 21 workspace packages, \`editors/vscode\`, \`packages/e2e\`, \`examples/*\`, \`templates/*\`, \`docs/architecture/api-freeze-1.0.json\`, and \`create-sea\` starter dependency pins.
- Verified real npm-packed \`@sea-fr/*@1.0.0-rc.1\` and \`create-sea@1.0.0-rc.1\` tarballs end-to-end inside an isolated consumer application (scaffolding, \`sea-check\`, Vite build, SSR, \`@sea-fr/kit\`, \`@sea-fr/forms\`, \`@sea-fr/i18n\`) ahead of full \`1.0.0\` cutover.

### Public API Freeze & 1.0.0 Migration Readiness (\`@sea/reactivity\`, \`@sea/dom\`, \`@sea/router\`, \`@sea/kit\`, \`@sea/forms\`, \`@sea/i18n\`)
- Frozen public ESM runtime and \`.d.ts\` TypeScript exports across all six core packages (22 entrypoints/subpaths) in [\`docs/architecture/api-freeze-1.0.json\`](./docs/architecture/api-freeze-1.0.json), governed by [\`docs/architecture/STABILITY.md\`](./docs/architecture/STABILITY.md).
- Added [\`docs/guides/MIGRATION_1_0.md\`](./docs/guides/MIGRATION_1_0.md) covering \`0.1.x → 1.0.0\` upgrade steps, React/Next.js and Svelte/SvelteKit parity tables, and HTML5 template invariant checks.
- Added automated CI contract gate [\`tests/api-freeze.test.ts\`](./tests/api-freeze.test.ts) verifying exact runtime exports, generated \`.d.ts\` symbols, and stability tiers on every build.

### SSR Engine Throughput Optimization & Real HTTP Load Benchmarks (\`@sea/server\`, \`@sea/shared\`, \`benchmarks/\`)
- Replaced per-item closure wrapper allocations in \`ssrEach()\` (\`packages/server/src/render.ts\`) with a shared \`SsrCell\` prototype class, added single-token fast-paths to \`collectSsrClass()\` / \`ssrClassAttr()\`, and added zero-scan \`!str.includes(...)\` fast-paths to \`escapeHtml()\` and \`escapeAttr()\` (\`packages/shared/src/html.ts\`).
- Delivered a **~4.1x–5.2x speedup** on complex 100-item catalog SSR trees (\`447.09 ms\` → \`108.91 ms\` in full-suite runs / \`~86 ms\` standalone) alongside \`>1.12M renders/sec\` simple SSR throughput.
- Added the live Real HTTP Server Load & Latency benchmark suite ([\`benchmarks/src/http-benchmarks.ts\`](./benchmarks/src/http-benchmarks.ts), runnable via \`npx tsx benchmarks/runner.ts http\`) measuring \`p50\`/\`p95\`/\`p99\` latencies and requests/sec across \`/api/ping\`, \`/ssr/simple\` (\`3,294 req/s\`, \`p50 6.77 ms\`), \`/ssr/complex\` (\`1,721 req/s\`), and \`/ssr/stream\` (\`2,733 req/s\` Web Streams).

### Cross-Browser Playwright E2E & Runtime Adapter Verification (\`packages/e2e\`, \`packages/kit\`)
- Expanded [\`packages/e2e/playwright.config.ts\`](./packages/e2e/playwright.config.ts) with \`mobile-chrome\` (Pixel 7) and \`mobile-safari-emulation\` (iPhone 14) profiles alongside Desktop Chromium.
- Added [\`packages/e2e/tests/cross-browser.spec.ts\`](./packages/e2e/tests/cross-browser.spec.ts) and View Transitions graceful fallback checks in [\`packages/e2e/tests/view-transitions.spec.ts\`](./packages/e2e/tests/view-transitions.spec.ts) (26 Playwright E2E tests passing).
- Added [\`packages/kit/tests/runtime-adapters.test.ts\`](./packages/kit/tests/runtime-adapters.test.ts) verifying build output, Web ESM handlers, and request execution across all 8 runtime adapters (\`node\`, \`bun\`, \`deno\`, \`cloudflare\`, \`vercel\`, \`netlify\`, \`static\`, \`auto\`).

### Examples & Templates Alignment
- Synchronized all starter templates (including \`templates/fullstack-auth-db\` with \`@sea-fr/kit/auth\` RBAC & Drizzle ORM) and standalone examples (\`examples/fullstack-saas-workspace\`, \`examples/ssg-docs-portal\`, etc.) to the unified release candidate baseline.

## [0.1.3] — 2026-12-12

### Reactive Form State Management & Validation (`@sea/forms`)
- Added dedicated standalone package `@sea/forms` (`createForm`, `extractValidationPayload`, `issuesToErrorMaps`, `formDataToValues`, `valuesToFormData`) for fine-grained reactive form management.
- Built-in reactive signals: `values`, `errors`, `fieldErrors`, `touched`, `dirty`, `isValid`, and `isSubmitting` powered by `@sea/reactivity`.
- Client-side validation triggered on `blur` and `submit` with automatic revalidation on input change for previously errored fields.
- Zero-config integration with `@sea/kit` server actions, automatically mapping server-side Zod and Standard Schema validation errors back to fields by path/name keys.
- Progressive enhancement DOM action `use:form.enhance` managing form lifecycle, `aria-invalid`, and accessibility attributes.

### Internationalization & Localized Routing (`@sea/i18n`)
- Added dedicated standalone package `@sea/i18n` (`createI18n`, `t`, `localizePath`, `delocalizePath`, `switchLocalePath`, `createLocalizedRoutes`, `createI18nHandle`, `detectLocale`, `formatDate`, `formatNumber`, `formatCurrency`, `formatRelativeTime`, `formatList`).
- Reactive translation dictionary lookup with parameter interpolation and ICU-style pluralization (`one`, `other`, `zero`).
- High-performance cached Intl formatters (`formatDate`, `formatTime`, `formatNumber`, `formatCurrency`, `formatRelativeTime`, `formatList`) synchronized to the active locale.
- Localized routing support (`prefix-always`, `prefix-except-default`, `no-prefix`) with route map translation and `@sea/router` integration (`attachRouter`).
- Automatic language detection across URL paths, query parameters, cookies, `localStorage`, and `Accept-Language` headers, plus SSR request middleware (`createI18nHandle`).

### HTML5 Parser Invariant Warnings & AST Text Merging Normalization (`@sea/compiler`)
- Added compile-time diagnostics `SEA214`–`SEA218` detecting HTML5 parser tree mutations that shift DOM child and sibling indices:
  - `<table>` without `<tbody>` (`SEA214`)
  - Block-level tags (`<div>`, `<p>`, `<table>`, etc.) nested inside `<p>` (`SEA215`)
  - Non-void elements written as self-closing `<div />` or `<span />` (`SEA216`)
  - Misplaced table elements outside table structures (`SEA217`)
  - Nested interactive elements like `<button>` inside `<button>` or `<a>` inside `<a>` (`SEA218`).
- Normalized adjacent AST text nodes after stripping compiler directives (`{@const}`, `{#if}`, `{#each}`) to ensure generated `$$child`/`$$sibling` indices strictly match the browser DOM 1:1.

### Hash-Fragment Smooth Scrolling & Scroll Restoration (`@sea/router`)
- Added built-in smooth hash-fragment scrolling (`#section-id`) with element discovery across asynchronous route renders.
- Added per-route and history-entry scroll position restoration during SPA navigation.

### Physics Spring Animations, Tween Stores & FLIP Layouts (`@sea/motion`)
- Added comprehensive documentation, API signatures, and interactive component examples for `@sea/motion` in the official guide and documentation site:
  - `spring(initialValue, options)`: Elastic Hooke's law physics simulation with `stiffness`, `damping`, and `precision`, naturally handling interruptions and momentum without jarring resets.
  - `tweened(initialValue, options)`: Fixed-duration numeric interpolation with custom easing curves (cubic-bezier, quad, bounce) for animated counters, progress meters, and dashboards.
  - `use:layout` action: First-Last-Invert-Play (FLIP) shared-element layout transition automatically animating moving elements, tab pills, and card morphing across mount/unmount and DOM changes.

### Package Version Bumping & Clean NPM Staging (`scripts/bump-version.mjs`, `scripts/changeset.mjs`, `.github/workflows/publish.yml`)
- Added `scripts/bump-version.mjs` and npm scripts (`npm run version:bump:patch`, `npm run version:bump:minor`, `npm run version:bump:major`, `npm run changeset:bump`) to cleanly bump all 21 workspace packages, internal `@sea/*` dependency pins, lockfile entries, and the VS Code extension manifest without requiring `.changeset` markdown notes.
- Removed automatic `-staging.<timestamp>` suffix from npm staging workflows and scripts so packages publish with clean semver release versions under the `staging` dist-tag.

## [0.1.2] — 2026-12-10

### Cascading Layout Data Inheritance (`@sea/router`, `@sea/kit`, `@sea/server/kit`)
- Added `await parent()` inside both server (`page.server.ts` / `layout.server.ts`) and client route loaders so nested layouts and child pages reuse parent-loaded session or tenant data without redundant queries.
- Added reactive `useParentData<T>()` and `useRouteData<T>()` hooks for consuming inherited layout data directly inside `.sea` components.

### Progressive Form Enhancement (`@sea/router/enhance`, `@sea/kit`)
- Added `use:enhance` action (`enhance()`) for native `<form method="POST" action="?/...">` elements with `submitter` capture, `cancel()` validation hooks, optimistic UI updates, pending tracking, and automatic form reset via `update()`.

### Nested Layout Groups & Route Param Matchers (`@sea/router`, `@sea/router/discovery`, `@sea/vite-plugin`, `@sea/kit`)
- Added nested `(group)` folder isolation (e.g. `src/pages/(auth)/login.sea`, `src/pages/(app)/(admin)/users.sea`) scoping `layout.sea` / `error.sea` chains without altering URL paths.
- Added automatic route parameter matchers (`[id=int].sea`, `[...slug=alpha].sea`) with built-in validators (`int`, `uuid`, `slug`, `alpha`, `hex`) and custom `src/params/<name>.ts` modules supporting functions, `RegExp`, `{ match }`, and synchronous Standard Schema v1 (`~standard`) schemas alongside deterministic priority ranking (`Static > Matched Dynamic > Dynamic > Matched Catch-all > Catch-all`).

### Universal Hooks Pipeline (`hooks.server.ts` & `hooks.client.ts`)
- Standardized server and client lifecycle hooks: `init()` (one-time startup initialization), `handle({ event, resolve })` + `sequence()`, `handleFetch()` (forwarding credentials/headers during SSR `event.fetch` and client SPA navigation/form submits), and `handleError()` (global server & client error formatting/reporting).
- Automatically discovers and wires `src/hooks.client.{ts,mts,js,mjs}` into `virtual:sea-router` via `@sea/vite-plugin`.

### Core Runtime, Compiler & Server Performance Optimizations (`@sea/dom`, `@sea/reactivity`, `@sea/compiler`, `@sea/router`, `@sea/kit`)
- **Event Delegation & Reactive Graph**: Centralized passive event delegation and detached root synchronization in `@sea/dom`, combined with bitwise SMI state flags in `@sea/reactivity` to reduce per-node memory and state-check overhead.
- **`eachBlock` Fast-Paths & Zero-Waste Cleanup**: Added `hasBlockOutros` tracking to skip subtree transition cleanup walks when no outro animations are active, skipped `indexSig` allocation when item renderers omit the index parameter (`renderItem.length < 2`), and fast-cleared empty lists via `textContent = ''`.
- **Lean `@sea/router/core` & Bundler Warning Elimination**: Pruned server-only HTML hydration script generators and manifest scoring utilities from `@sea/router/core`, added a pre-sorted static route manifest fast-path (`preSorted: true`), and eliminated cross-entrypoint `[ignored-bare-import]` warnings in `ssr-bridge.ts` / `server.ts` via lazy `Symbol.for()` resolution.
- **Compiler Hoisting & Server Handler Fast-Paths**: Added static attribute hoisting/deduplication in `@sea/compiler`, plus non-promise fast-paths in `resolveDeferredObject()`, loader-existence fast-paths in `runServerLoaders()`, precomputed `staticHeadStr` / `revalidatePath`, and deferred `allowedMethods` collection in `@sea/kit`'s handler.
- **Compiler AST Text Normalization & Directive Hoisting**: Hoisted `{@const}` declarations to block-scope setup and normalized text node merging across compiler directives in `@sea/compiler` (`optimizer.ts` and `codegen-dom.ts`), eliminating DOM child/sibling index drift and preventing `setAttr` from targeting text nodes.

### Bundle Size, Lazy Docs & Test Pipeline Speed (`playground`, `src/data/docs-index.ts`, `vitest.config.ts`)
- **Playground Bundle Reduction (-81%)**: Replaced wildcard `lucide-react` namespace import in `playground/src/sandbox.ts` with tree-shakeable named imports, trimming the production `sandbox` chunk from **1,094 KB (~281 KB gzip)** to **204 KB (~61 KB gzip)** with zero chunk-size warnings.
- **Per-Group Documentation Lazy-Loading**: Split documentation loading via lightweight `src/data/docs-index.ts` (~14 KB metadata index + per-group dynamic `import()` chunks in `App.sea` and `DocsView.sea`) instead of bundling all ~330 KB upfront, with background full-index loading triggered only on search.
- **Test Pipeline Throughput**: Tuned `vitest.config.ts` with `pool: 'threads'` and `isolate: false` alongside clean test teardown in `tests/website.test.ts` and normalized fetch assertions in `packages/router/tests/server-discovery.test.ts`.

### Standalone `sea-check` CLI & Extended Compiler/LSP Support (`@sea/cli`, `@sea/compiler`, `@sea/language-server`)
- Wrapped `generateTypecheckModule` into a dedicated `sea-check` executable (plus `sea sea-check` subcommand) via `generateProjectTypecheckModules()` and `runSeaCheckCli()`, defaulting to full `.sea` SFC + TypeScript `tsc` validation for drop-in `"lint": "sea-check"` workflows (`--no-tsc`, `--strict`, `--emit-typecheck`, `--json`, `--quiet`).
- Extended compiler virtual typecheck ambient declarations (`reactive`, `raw`, `isReactive`, `batch`, `flushSync`, `untrack`, `onCleanup`, `onError`, `crossfade`, `stagger`, `blur`, `draw`) and synchronized `@sea/language-server` completions and hover cards.

### Explicit Boolean `aria-*` Serialization (`@sea/dom`, `@sea/server`, `@sea/compiler`)
- Updated `setAttr()`, `ssrAttr()`, and DOM/SSR boolean attribute shorthands so `aria-*` attributes receiving boolean `true` or `false` always serialize `"true"` / `"false"` explicitly instead of stripping `false` or emitting empty values on `true`.

### Official Icons Package, Block Transitions & React Migration Matrix (`@sea/icons`, `@sea/dom/transitions`)
- Added the 18th workspace package `@sea/icons` (`Icon`, `defineIcon`, `renderIconSvg`, `ssrIcon`) with `@sea/icons/lucide` adapters (`createLucideIcon`, `adaptLucide`, `createLucideIcons`) supporting both `lucide` tuples and `lucide-react` exports.
- Added `crossfade()` (microtask-paired element handoff across `{#if}` and `{#each}` blocks with unpaired fallback), `blur()`, SVG path `draw()`, and `stagger()` in `@sea/dom/transitions` (re-exported via `@sea/dom` and `@sea/runtime`).
- Expanded the React → Sea migration guide (`migration-guide` in portal docs and `llms-full.txt`) with a full pattern mapping table (`Context` → `reactive()`/`context()`, Framer Motion → `transition:*`/`crossfade()`, `lucide-react` → `@sea/icons/lucide`, `sea-check`).

### Parent AST SVG Namespace Inheritance in Control Blocks (`@sea/compiler`)
- Inherited parent XML SVG namespace context directly onto `IfBlockNode`, `EachBlockNode`, and `AwaitBlockNode` in `template-parser.ts` and propagated it through `codegen-dom.ts`, so blocks inside `<svg>` emit `$$template(..., true)` regardless of whitespace text nodes, comments, `{@const}` nodes, or multiple sibling SVG elements.
- Automatically resets namespace context back to HTML inside `<foreignObject>`, `<portal>`, and component boundaries.

### Invalid Directive Diagnostics & Editor/Docs Synchronization (`@sea/compiler`, `@sea/language-server`, `editors/vscode`, `public/llms*.txt`)
- Added compiler diagnostics `SEA212` (error) and `SEA213` (warning) in `template-parser.ts` catching Vue/Angular leading `:`/`@` attributes (`:onclick`, `:class`, `:style`, `:bind`, `:ref`, `@click`), incomplete directives (`bind:`, `class:`, `style:`, `prop:`, `use:`, `transition:`, `in:`, `out:`, `animate:`, `on:`), string-literal event/`ref` values, and unrecognized attribute prefixes while preserving `xmlns:`, `xlink:`, and `xml:`.
- Synchronized `@sea/language-server` completions, VS Code extension snippets/TextMate grammar, AI agent rulebooks (`CLAUDE.md`, `.cursorrules`, `.cursor/rules/sea.mdc`, `skills/sea-framework/SKILL.md`), `/llms*.txt`, package READMEs, and portal documentation with canonical Sea syntax.

### Automatic External & Local `reactive()` Store Tracking (`@sea/compiler`, `@sea/dom`)
- Tracked member/subscript/spread reads of both imported external stores and local `const store = reactive(...)` bindings in `script-analyzer.ts` and `optimizer.ts` (including template expressions, helper callables, and `bind:value={store.title}` targets) without requiring boilerplate `derive()` wrappers.
- Updated `eachBlock()` in `@sea/dom` (`control.ts`) to inspect `isReactive()` list keys and indices inside the effect prior to `untrack()`, ensuring mutations such as `.push()`, `.splice()`, `.sort()`, and `.reverse()` on imported or local `reactive()` arrays update the DOM immediately.

### Modular `@sea/dom` Subpaths & Subpath Tree-Shaking (`@sea/dom/transitions`, `@sea/dom/actions`)
- Introduced dedicated subpath entry points `@sea/dom/transitions` (`fade`, `fly`, `scale`, `slide`, `flip`) and `@sea/dom/actions` (`useAction`, `ActionFn`, `ActionReturn`) configured in `packages/dom/package.json` (`exports` and `seaSubpaths`), allowing bundlers to tree-shake unused animation or action code when only importing specific primitives.
- Configured monorepo Vite deduplication (`SEA_DEDUPE_PACKAGES`) and dev pre-bundling exclusions to ensure seamless resolution in client bundles and unit test suites.

### Incremental Route Discovery Cache (`@sea/router/discovery`)
- Added mtime-based hashing to `discoverRoutes()` in `@sea/router/discovery`, caching parsed `DiscoveredRoutes` across repeated scans as long as route file paths, modifications (`mtimeMs`), and configured extensions remain unchanged.
- Exported `clearDiscoveryCache()` for programmatic cache busting, drastically speeding up rapid Vite Dev server rebuilds and SSR route matching cycles.

### Server-Side Rendering (SSR) Template Buffer Caching & Stream Shell Optimization (`@sea/server`, `@sea/kit`)
- Optimized SSR streaming shell and chunk generation in `@sea/server` and `@sea/kit` using reusable pre-compiled template buffers and TextEncoder passes, minimizing memory allocation churn during high-concurrency requests.

### Progressive Web App (PWA) Offline Integration & Web App Manifest (`vite-plugin-pwa`)
- Added `vite-plugin-pwa` with `registerType: 'autoUpdate'`, Web App Manifest (`id: '/'`, `standalone` display, `#070E1A` theme color, and valid square maskable icons at `192x192` and `512x512`), and Google Fonts `CacheFirst` runtime caching.
- Enriched `index.html` with mobile PWA meta tags (`mobile-web-app-capable`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`) and synchronized Schema.org JSON-LD repository and version metadata.

### Production DevTools Lazy-Loading & Vite Dev Pre-bundling (`@sea-fr/devtools`)
- Optimized `@sea-fr/devtools` bundle footprint: configured lazy-loading in production builds with separate Rollup manual chunking (`sea-devtools`), while excluding devtools from pre-bundling during Vite Dev for instant startup.

### Staged Publishing (`npm stage publish`) & 2FA Bypass Support (`scripts/prepare-publish.mjs`, `scripts/publish-public.mjs`)
- Integrated npm staged publishing (`npm stage publish`) across release publishing workflows, enabling CI uploads without interactive 2FA prompts (`EOTP`) with maintainer batch approval on npmjs.com. Added version checks (requires `npm >= 11.15.0`) with automatic `--no-stage` fallback for direct publishing environments.

## [0.1.1] — 2026-12-06

### Project Initializer (`create-sea` / `@sea-fr/create`) & Scope Auto-Detection (`@sea/create`, `@sea/cli`)
- Added dedicated `@sea/create` workspace package (`packages/create/`) published to npm as both `@sea-fr/create` and the unscoped `create-sea` initializer alias (`npm create sea@latest` / `npm create @sea-fr@latest`).
- Added `--scope <scope>` CLI flag and automatic package scope detection (`detectCliPackageScope()`) in `@sea/cli`'s `sea create`, automatically resolving `@sea-fr/*` dependencies, `prettier-plugin-sea` -> `@sea-fr/prettier-plugin-sea`, `@sea-fr/types`, and `@sea-fr/vite-plugin` so `npm install` succeeds cleanly with zero 404 errors.

### Vite 8 Native Config Loader Compatibility (`@sea/vite-plugin`)
- Updated internal relative module imports across `packages/vite-plugin/src/` (`index.ts`, `dev-ssr.ts`, `guard.ts`) with explicit `.ts` extensions and configured `"allowImportingTsExtensions": true` + `"moduleResolution": "bundler"` so Vite 8 `configLoader: 'native'` loads without fallback warnings.

### GitHub Releases & Automated Changelog Publishing (`scripts/publish-github.mjs`, `.github/workflows/publish.yml`)
- Added `extractChangelogNotes()` and CLI flags (`--extract-notes`, `--notes-out`, `--notes-file`) to `scripts/publish-github.mjs` to extract the matching release version section from `CHANGELOG.md` and populate GitHub Release notes automatically (creating or `PATCH`-updating existing releases alongside `.tgz`, `.vsix`, `.vsix.sha256`, `SHA256SUMS.txt`, and `release-manifest.json`).
- Enhanced `.github/workflows/publish.yml` with `github-release` dispatch target support, optional `release_tag` input, safe environment variable passing inside bash steps, and automatic GitHub Release creation with extracted `CHANGELOG.md` notes for both tag pushes (`v*`) and `workflow_dispatch` releases.

### README Status Badges & Documentation Alignment (`README.md`, `https://sea.web.id`)
- Added live CI build status, `@sea-fr/runtime` npm version, MIT license, and `@sea-fr` scope badges to `README.md`, and aligned canonical documentation links to `https://sea.web.id`.

## [0.1.0] — Initial Workspace Release & Core Feature Suite

### Standard Schema Server Action Validation (`@sea/kit`, `@sea/server/kit`)
- Added universal Standard Schema v1 (`~standard`) support to Server Actions via `action()`, `validateAction()`, and `validateSchema()`. Allows developers to pass schemas from Zod, Valibot, ArkType, or TypeBox directly without locking into a single validation vendor or bundling schemas into client JS.
- Shipped nested `formDataToObject()` parser supporting dot notation (`user.address.street`), array brackets (`tags[]`, `items[0]`), and defensive prototype pollution checks (`__proto__`, `constructor.prototype`).
- Integrated seamless 400 validation error responses with `<Form>` and `useFormState()` for automatic input error mapping (`errors.email`, `errors.message`).

### Server-Side Incremental Static Regeneration (ISR / SWR) (`@sea/kit`)
- Extended client-side `depends()` and `invalidate()` to server runtime caches via declarative route policies: `export const isr: RouteIsrPolicy = { expiration, staleWhileRevalidate, tags, allowQuery, bypassToken }`.
- Added multi-runtime persistent cache stores:
  - `createNodeIsrStore`: LRU cache with filesystem storage and atomic temporary file writes.
  - `createCloudflareIsrStore`: Cloudflare KV cache with global Cloudflare Cache API (`caches.default`) integration.
  - `createVercelIsrStore`: Vercel Build Output API v3 filesystem and prerender manifest integration.
- Shipped singleflight request deduplication via `createIsrCoordinator` to prevent thundering-herd stampedes during background cache revalidation.
- Added targeted server invalidation in server actions (`event.invalidate(tag, { mode: 'swr' | 'purge' })`).

### Sea DevTools DOM Mutation Highlight & Visual Paint Flashing (`@sea/devtools`)
- Added `DomMutationHighlighter` and `createDomMutationHighlighter` to `@sea/devtools`: visually flashes color-coded bounding overlays on active DOM elements whenever the reactive engine mutates the DOM tree.
- Configurable color cues: Emerald (`#10b981`) for text mutations, Amber (`#f59e0b`) for attribute/class changes, and Violet (`#8b5cf6`) for node additions/removals.
- Includes requestAnimationFrame batching, bounding client rect caching, mutation frequency throttling, and zero production runtime overhead.
- Added interactive toggle button directly inside the DevTools floating badge UI and programmatic control via `toggleMutationHighlight()`.

### Open-Source Compliance, Changesets Release Workflow (@sea-fr/*) & 2-Way Sync
- Added complete OSS governance standard documentation: `LICENSE` (MIT), `NOTICE`, `GOVERNANCE.md`, `MAINTAINERS.md`, `SECURITY.md`, and rich executable demo suites in `examples/`.
- Integrated automated Changesets release workflow (`scripts/changeset.mjs`, `scripts/prepare-publish.mjs`) configured for the `@sea-fr/*` scope on npm and GitHub Packages.
- Added dual-repo bidirectional sync scripts (`scripts/sync-to-public.mjs` and `scripts/sync-from-public-pr.mjs`) ensuring seamless synchronization between private development and public distribution repos.
- Added automated PR code review and security scanner (`scripts/review-public-pr.mjs`) for linting, secret detection, and vulnerability audits.

### Sea DevTools & Reactive Signal Graph Inspection (`@sea/devtools`, `@sea/reactivity`)
- Added zero-overhead instrumentation hook to `@sea/reactivity` (`graph.ts`): tracks reactive node IDs, pointer-based dependency traversal (`Link.source` and `Link.sub`), mutation/evaluation/run tracking, and batch cycle notifications without adding shadow state.
- Created dedicated 16th workspace package `@sea/devtools` (`packages/devtools/`): provides headless controller (`getOrCreateDevToolsController`), topological DAG layout calculator (`computeDagLayout`) emitting Bezier connection curves, timeline event ring-buffer, live state mutation API (`mutateSignal`), and Kahn's algorithm cycle detection.
- Shipped complete interactive in-app UI (`mountDevTools` and `attachDevTools`): includes floating badge widget (`🌊 Sea DevTools [N]`), `Ctrl+Shift+D` hotkey, and drawer panel with 4 tabs: Signal Graph DAG, State Table & Live Edit (with snapshot/rollback), Timeline event stream, and Cycle Diagnostics.
- Integrated DevTools tab directly into Sea Playground (`PlaygroundView.sea`) and floating overlay into documentation portal (`App.sea`).

### Official Testing Library (`@sea/testing`)
- Added dedicated `@sea/testing` package (`packages/testing/`) providing `render()`, `renderSea()` (on-the-fly `.sea` compilation + mount + reactive `rerender()`), `renderSsr()`, `renderSsrSea()`, `setupTestDom()`, and automatic `cleanup()`.
- Added accessible DOM query suite (`getByRole`, `getByText`, `getByTestId`, `getByLabelText`, `getByPlaceholderText`, plus `queryBy*`, `getAllBy*`, `queryAllBy*`, and async `findBy*`), reactive event helpers (`fireEvent`, `userEvent.type/clear/click`, `waitFor`, `nextTick`, `act` with automatic `flushSync()`).
- Added isolated router and fullstack SSR/SeaKit testing utilities: `mockRouter()` (in-memory navigation, dynamic params, loaders), `readStream()` & `streamToString()`, `createTestRequestEvent()`, `testAction()`, and `testHandler()`.

### Out-of-Order Streaming SSR & Selective Islands Architecture (`@sea/server`, `@sea/compiler`, `@sea/runtime`, `@sea/router`, `@sea/kit`)
- Upgraded Out-of-Order Streaming SSR in `@sea/server` (`renderDocumentToReadableStream`, `renderToReadableStream`), `@sea/router/server`, and `@sea/kit` (`createSeaHandler`): added CSP `nonce` forwarding across streamed `<style>`, runtime swap script, and `<script>` tags, `timeoutMs` / `streamTimeoutMs` race cancellation, and `onShellReady`, `onAllReady`, and `onTimeout` lifecycle hooks while keeping `@sea/server` core at **~4.48 KB gzip**.
- Added first-class `client:*` Island directives (`client:load`, `client:idle`, `client:visible`, `client:media="..."`, `client:only`) to `@sea/compiler` (parser, analyzer, SSR codegen, typechecker + diagnostic `SEA211`) and `prettier-plugin-sea`.
- Added tree-shakeable subpaths `@sea/server/islands` (`ssrIsland()`, `serializeIslandProps()` with XSS JSON escaping & server-only skipping for `client:only`) and `@sea/runtime/islands` (`hydrateIslands()`, `hydrateIsland()`, `island()`, `parseIslandProps()`) while keeping `@sea/runtime` core untouched at **~1.16 KB gzip**.

### New Runtime Deployment Adapters (`@sea/kit/adapter-bun`, `adapter-deno`, `adapter-netlify`)
- Added `@sea/kit/adapter-bun` (`packages/kit/src/adapter-bun.ts`): emits standalone `build-bun/index.js` powered by `Bun.serve()`, zero-copy `Bun.file()` asset serving with ETag/304 headers, stream-safe `Bun.env` dynamic env binding, and `bundleEdgeMiddleware` compilation for `src/middleware.ts`.
- Added `@sea/kit/adapter-deno` (`packages/kit/src/adapter-deno.ts`): pre-bundles a zero-Node ESM `main.js` entrypoint for Deno v2 & Deno Deploy (`Deno.serve()`, `Deno.readFile` `static/` serving, `Deno.env.toObject()`, and `deno.json` run config).
- Added `@sea/kit/adapter-netlify` (`packages/kit/src/adapter-netlify.ts`): supports both pre-bundled Netlify Edge Functions (`edge: true`, `edge-functions/sea-render.js` + `manifest.json` + `netlify.toml` with `Netlify.env` / `Deno.env` / `context.env`) and Node Functions v2 (`edge: false`).
- Updated `@sea/kit/adapter-auto` (`detectTargetAdapter`) and `@sea/cli` (`--adapter bun|deno|netlify|netlify-edge`) to auto-detect and build cleanly for all 8 deployment targets.

### Built-in SEO Engine, Social Cards & `llms.txt` (`@sea/router/seo`, `public/`)
- Added built-in SEO utilities in `@sea/router/seo` (`packages/router/src/seo.ts`): reactive `useSeo()` hook, `applySeoToDocument()`, `renderSeoToHead()` for SSR head tags, and `formatSeoTitle()`, supporting OpenGraph, Twitter Cards, canonical URLs, `hreflang` alternates, and Schema.org JSON-LD.
- Added `/llms.txt` and `/llms-full.txt` standard machine-readable references under `public/` along with AI crawler rules in `robots.txt`, expanded `sitemap.xml`, custom 1200x630 `public/og-image.png`, and `<link rel="alternate" type="text/plain">` discovery links in `index.html`.
- Connected `src/seo.ts` to `@sea/router/seo`'s `applySeoToDocument()` for unified bilingual SEO on the documentation portal.

### Official Language Server (LSP 3.17) & VS Code Extension (`@sea/language-server`, `editors/vscode`, `public/`)
- Built `@sea/language-server` package with full LSP 3.17 compliance: document synchronization, instant `@sea/compiler` syntax/semantic diagnostics, context-aware autocompletion (reactive primitives, directives, template control blocks, built-in components), rich hover cards, document outline symbols, definitions, and semantic tokens.
- Emitted standalone CLI executables (`sea-language-server` and `sea-lsp`) supporting `--stdio` JSON-RPC transport for VS Code, Neovim (`nvim-lspconfig`), Helix (`languages.toml`), and Zed.
- Created official Visual Studio Code extension (`editors/vscode`, `sea-fr.sea-vscode`) with high-resolution Sea brand logo icon (`images/sea-icon.png`), complete TextMate grammar (`syntaxes/sea.tmLanguage.json`) highlighting embedded TypeScript, CSS, and HTML template blocks, and productivity snippets (`sea-sfc`, `sea-state`, `sea-derive`, etc.).
- Synchronized browser favicons (`public/favicon.svg`, `public/favicon-32x32.png`, `public/apple-touch-icon.png`) with verified Sea brand logo curves and glowing crest.

### Official UI Starter Templates & Quick Migration Guide (`@sea/cli`, `prettier-plugin-sea`, `templates/`)
- Added interactive SPA vs Fullstack architecture and variant selection to `npx sea create <dir>`, alongside `--mode` (`-m`), `--template` (`-t`), `--tailwind`, `--dashboard`, `--auth-db`, `--spa`, `--fullstack`, and `-y`/`--yes` flags (`packages/cli/src/templates.ts`, `scaffold.ts`, `index.ts`).
- Shipped 6 production-ready official starter templates documented in `templates/README.md`: `spa`, `spa-tailwind`, `spa-dashboard` (`@sea/router`, Tailwind CSS v4, reactive stores, `createResource()`), `fullstack`, `fullstack-tailwind`, and `fullstack-auth-db` (`sea-auth` / `@sea-auth/seakit` RBAC, `@sea-auth/client`, `@sea-auth/drizzle`, and Drizzle ORM SQLite via `@libsql/client`).
- Fixed `shouldSelfCloseElement()` in `prettier-plugin-sea` so components whose lowercase names match HTML void elements (such as `<Link>`) keep their children intact during formatting.
- Added a bilingual **Svelte & React Quick Migration Guide** (`migration-guide`) and starter catalog on the documentation portal.

### Edge Pre-Bundling & Unified Middleware (`@sea/kit/edge`, `adapter-cloudflare`, `adapter-vercel`)
- Added unified Edge runtime & middleware helpers in `@sea/kit/edge`: `createEdgeHandler`, `composeEdgeMiddleware`, `matchesEdgeMatcher`, and stream-safe `withEdgeDynamicEnv`.
- Added automatic Edge pre-bundling via `prebundleEdgeEntry()` (`packages/kit/src/edge-bundler.ts`), producing zero-Node-builtin Web-standard workers:
  - `@sea/kit/adapter-cloudflare`: Pre-bundles standalone `_worker.js` with `env.ASSETS` handling, `_routes.json`, and `src/middleware.ts` discovery.
  - `@sea/kit/adapter-vercel`: Supports `runtime: 'edge'` (pre-bundled `functions/render.func/index.js` + standalone `functions/_middleware.func/index.js` with `x-sea-middleware-ran` deduplication) alongside `runtime: 'nodejs20.x'`.
- Made router and SSR request context stacks globally shared via `Symbol.for(...)` in `@sea/router` and `@sea/server` so bundled and external ESM instances share isolated request scopes safely.
- Externalized `@sea/*` runtime packages cleanly during CLI fullstack SSR builds (`packages/cli/src/build-kit.ts`) and added strict Web Edge VM integration tests (`packages/kit/tests/edge-adapters.test.ts`).

### Optimistic UI & Granular Cache Invalidation (`@sea/reactivity`, `@sea/router`)
- Added `createOptimistic()` and `optimistic()` in `@sea/reactivity` plus `useOptimistic()` in `@sea/router` for instant transient UI updates with ordered action folding and automatic rollback when base state revalidates or fails.
- Added `<Form optimistic={...} invalidate={...}>` and `submit(..., { optimistic, invalidate })` in `@sea/router` so form submissions can reflect UI updates immediately before server responses finish.
- Added dependency tracking (`depends(tagOrUrl)`) inside `RouteLoaderArgs` alongside targeted cache revalidation via `invalidate(filter)` and `invalidateAll()`.

### Image & Asset Optimization Pipeline (`@sea/dom`, `@sea/server`, `@sea/vite-plugin`, `@sea/shared`)
- Added `<Image>` and `<Picture>` in `@sea/dom` (`ImageProps`, `PictureProps`, `PictureSource`) and matching SSR helpers `ssrImage()` / `ssrPicture()` in `@sea/server` with zero-CLS `aspectRatio`, `widths`-based `srcset`, `priority` / `fetchpriority="high"`, and LQIP blur placeholders.
- Added `?optimize`, `?meta`, `?lqip`, `?w=...`, `?inline` static asset metadata extraction in `@sea/vite-plugin` (`extractOptimizedImageMetadata`, `generateOptimizedImageModule`, `isImageAssetQuery`) powered by `@sea/shared` dimension parsing (`parseImageDimensions`, `generateSrcSet`, `createSvgPlaceholder`).

### Ergonomic Two-Way Binding & Element Directives (`@sea/compiler`, `@sea/dom`, `@sea/runtime`, `@sea/types`)
- Added compiler & DOM support for `bind:value` (text, number/range coercion, multi-select), `bind:checked`, `bind:group` (checkbox & radio groups), `bind:open` / `bind:*` property bindings (`bindProp`), and `ResizeObserver`-backed size bindings (`bindSize`).
- Added two-way component props via `bindable<T>(defaultValue?)` in `.sea` scripts (`bindableProp()` in `@sea/dom` and `@sea/server`) and reactive getter/setter prop forwarding.
- Added `use:action` and `use:action={params}` custom element action directives (`useAction()` with `update()` and `destroy()` lifecycle hooks), plus keyboard/system event modifiers (`enter`, `escape`, `esc`, `space`, `tab`, `up`, `down`, `left`, `right`, `backspace`, `delete`, `ctrl`, `shift`, `alt`, `meta`, `cmd`, `prevent`, `stop`, `self`, `once`, `capture`, `passive`) and CSS style unit/important modifiers (`style:width.px={w}`, `style:color|important={c}`).

### Async Control Flow, Built-in Transitions & Portals (`@sea/compiler`, `@sea/dom`, `@sea/server`, `@sea/prettier-plugin`)
- Added declarative `{#await expr}...{:then val}...{:catch err}...{/await}` blocks (plus `then` and `catch` shorthand forms) in `@sea/compiler`, `awaitBlock()` in `@sea/dom` with stale-promise race cancellation, and `ssrAwait()` in `@sea/server`.
- Enhanced `<boundary>` / `<Boundary>` with inline `{:catch err, reset}` branch syntax alongside `fallback` and `onerror`.
- Added built-in Web Animations API transitions and FLIP animations in `@sea/dom` (`fade`, `fly`, `scale`, `slide`, `flip`, `registerTransition`, `registerAnimate`) with compiler support for `transition:`, `in:`, `out:` (`|local` modifier), and `animate:flip`.
- Added `<portal target="..." disabled={...}>` (`portal()` in `@sea/dom` and `ssrPortal()` in `@sea/server`) preserving reactive `context()` ownership across DOM teleportation targets.
- Updated `prettier-plugin-sea` to format `{#await}`, `<boundary>`, `<portal>`, `transition:`/`in:`/`out:`/`animate:`, `bind:`, `use:`, and modifier chains idempotently.

### Core Platform, SeaKit & Developer Tooling (`@sea/reactivity`, `@sea/dom`, `@sea/router`, `@sea/kit`, `@sea/cli`, `@sea/interop`)
- Built 13 zero-bloat workspace packages (`types`, `shared`, `reactivity`, `dom`, `runtime`, `compiler`, `server`, `router`, `kit`, `vite-plugin`, `cli`, `interop`, `prettier-plugin`).
- Implemented pull-push signal DAG (`1.04 KB` gzip `@sea/runtime`, `1.98 KB` gzip starter SPA), cached `<template>` cloning, `Int32Array` LIS keyed list diffing, scoped CSS hashing, streaming SSR (`renderDocumentToReadableStream`), file-based routing (`src/pages/`), `.server.ts` loaders & form actions, `@sea/env/*` server secret boundary guard, `@sea/interop` Web Components (`defineSeaElement`), and `@sea/cli` (`create`, `dev`, `build`, `preview`, `check`, `format`, `lint`).
