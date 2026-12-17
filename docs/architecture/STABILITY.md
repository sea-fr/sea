# Sea Framework — API Stability & 1.0.0 Freeze Policy

This document defines the Semantic Versioning (SemVer 2.0.0) stability guarantees and public API freeze contract for **Sea Framework** as the core libraries transition into the **1.0.0** stable series.

The machine-verifiable export contract is locked in [`docs/architecture/api-freeze-1.0.json`](./api-freeze-1.0.json) and enforced automatically in CI via [`tests/api-freeze.test.ts`](../../tests/api-freeze.test.ts).

---

## 1. Frozen Core Packages (1.0.0 Scope)

Starting with the `1.0.0` freeze preparation (`0.1.3` baseline → `1.0.0`), the following **six core packages** and all of their declared `package.json` `"exports"` subpaths are **API-frozen**:

| Package | Frozen Subpaths | Primary Responsibility |
| :--- | :--- | :--- |
| **`@sea/reactivity`** | `.` | Signal graph (`signal`, `computed`, `effect`, `batch`, `flushSync`, `untrack`), ownership/context (`createRoot`, `onCleanup`, `onError`), `reactive` proxies, `createResource`, `createOptimistic` / `optimistic`. |
| **`@sea/dom`** | `.`, `./transitions`, `./actions` | Direct DOM helpers, `mountComponent`, `context`, `<Image>` / `<Picture>`, modular WAAPI transitions (`fade`, `fly`, `scale`, `slide`, `flip`, `blur`, `draw`, `stagger`, `crossfade`), accessible actions (`dialog`, `popover`, `dropdown`, `tabs`, `toast`, `tableGrid`, `escapeKey`, `focusTrap`, `clickOutside`, `inert`, `useAction`), and compiler DOM ABI. |
| **`@sea/router`** | `.`, `./core`, `./discovery`, `./server`, `./seo`, `./enhance` | Declarative & manifest router (`createRouter`), reactive hooks (`useParams`, `useLoaderData`, `useParentData`, `useRouteData`, `useOptimistic`, `invalidate`), components (`<RouterView>`, `<Link>`, `<Form>`, `<Await>`), tree-shaken SPA `./core`, discovery/typegen (`./discovery`), SSR route helpers (`./server`), SEO (`./seo`), and `use:enhance` (`./enhance`). |
| **`@sea/kit`** | `.`, `./edge`, `./auth`, `./adapter-node`, `./adapter-static`, `./adapter-bun`, `./adapter-deno`, `./adapter-cloudflare`, `./adapter-vercel`, `./adapter-netlify`, `./adapter-auto` | Fullstack HTTP handler (`createSeaHandler`), `defineConfig`, Standard Schema `action()`, `error`/`fail`/`redirect`/`json`/`text`/`sequence`, per-route HTTP `cache` & `isr` / `createIsrCoordinator`, Web Crypto auth & sessions (`./auth`), Edge runtime (`./edge`), SSG crawler (`prerenderSite`), and all 8 official adapters. |
| **`@sea/forms`** | `.` | Reactive form controller (`createForm`), dot/bracket path utilities (`formDataToValues`, `valuesToFormData`, `getByPath`, `setByPath`), and Standard Schema / Zod validation & server action error mappers (`validateSchema`, `extractValidationPayload`, `issuesToErrorMaps`). |
| **`@sea/i18n`** | `.` | Reactive translations (`createI18n`, `t`, `useI18n`, `useLocale`, `useT`), cached `Intl` formatters (`formatDate`, `formatTime`, `formatNumber`, `formatCurrency`, `formatRelativeTime`, `formatList`), locale negotiation (`detectLocale`, `negotiateLocale`), SSR middleware (`createI18nHandle`), and localized routing (`createLocalizedRoutes`, `localizePath`, `switchLocalePath`). |

> **Scope Mapping Note (`@sea/*` vs `@sea-fr/*`):** Canonical workspace packages use `@sea/*` locally, while public npm/GitHub Packages staging and `create-sea` scaffolding publish aligned artifacts under `@sea-fr/*` via `scripts/prepare-publish.mjs`. SemVer stability guarantees apply identically to both scopes.

---

## 2. Stability Tiers

Every runtime export in the six core packages belongs to one of three explicit stability tiers tracked in `api-freeze-1.0.json`:

1. **`public` (Application API — Frozen through 1.x):**
   - Signatures, required options, return shapes, and documented runtime semantics **will not break** in `1.x` minor or patch releases.
   - New optional configuration properties or additive subpath exports may be introduced in minor releases (`1.1.0`, `1.2.0`) while maintaining 100% backward compatibility.

2. **`compilerAbi` (Compiler ↔ Runtime Contract — Frozen within 1.x):**
   - Low-level DOM/SSR instructions emitted by `@sea/compiler` (e.g., `template`, `child`, `sibling`, `setText`, `ifBlock`, `eachBlock`, `hydrate`/`createHydrateHandle`, `ssrRouterView`, `assertEdgeCleanOutput`).
   - Application developers do not normally call these directly, **and** Sea guarantees minor-version ABI compatibility across `1.x` compiler & runtime packages sharing the same major version.

3. **`tooling` (DevTools, HMR & Test Isolation Hooks):**
   - Integration hooks used by `@sea/devtools`, `@sea/vite-plugin`, and unit harnesses (e.g., `setDevToolsHook`, `resetNodeIdCounter`, `withHmrState`, `hmrSignal`, `recordDevTemplate`, `isRouterDevMode`).
   - Kept backward-compatible throughout `1.x` so editor tooling and DevTools extensions remain decoupled from core patch releases.

---

## 3. SemVer & Deprecation Policy

- **Patch (`1.0.x`):** Bug fixes, security hardening, performance improvements, and compiler diagnostic accuracy improvements. Zero breaking API changes.
- **Minor (`1.x.0`):** Backward-compatible features, new optional options, additive exports, or compiler optimizations. Any API scheduled for retirement in `2.0.0` receives a formal `@deprecated` JSDoc tag, migration entry in the changelog, and runtime/type warning (when non-disruptive) for **at least one minor release cycle** before removal.
- **Major (`2.0.0+`):** Removal of explicitly deprecated aliases (such as legacy `loader` / `cacheControl` aliases on `.server.ts` files) or minimum Node.js LTS floor bumps.

### Currently Deprecated Aliases (Removed in 2.0.0)

| Package / File | Deprecated Symbol | Canonical Replacement |
| :--- | :--- | :--- |
| `.server.ts` (`ServerRouteModule`) | `export const loader = ...` | `export const load = ...` |
| `.server.ts` (`ServerRouteModule`) | `export const cacheControl = ...` | `export const cache = ...` |

---

## 4. Platform & Support Matrix

- **Node.js:** `>=20.0.0` (LTS) verified in CI on Node 20 and Node 22.
- **Module Format:** Pure ESM (`"type": "module"`, `"sideEffects": false`, Node `exports` conditions `"types"` + `"import"`).
- **TypeScript:** `>=5.4` (`"moduleResolution": "bundler"` or `"nodenext"`).
- **Browsers:** Baseline Evergreen Chromium, Firefox, and Safari (native ES2022, Web Crypto API, and progressive fallback when Web Animations / View Transitions APIs are absent).

---

## 5. Automated Verification Gate

Any pull request modifying a core package must pass:

```bash
npm run build:packages
npx vitest run tests/api-freeze.test.ts tests/release-sync.test.ts
npm run check
```

If an intentional minor-release export is added (or an export is modified before `1.0.0`), maintainers must explicitly update `docs/architecture/api-freeze-1.0.json` and document the addition in `CHANGELOG.md` and `docs/guides/MIGRATION_1_0.md`.
