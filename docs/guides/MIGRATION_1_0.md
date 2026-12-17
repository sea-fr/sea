# Sea Framework — 1.0.0 Migration & Upgrade Guide

This guide helps you upgrade existing **Sea `0.1.x`** applications to the **API-frozen `1.0.0` baseline** — and provides quick-reference tables if you are migrating a project from **React / Next.js** or **Svelte / SvelteKit**.

Before proceeding, review the [API Stability & 1.0.0 Freeze Policy](../architecture/STABILITY.md) and the machine-checked contract in [`docs/architecture/api-freeze-1.0.json`](../architecture/api-freeze-1.0.json).

---

## Part 1: Upgrading from Sea `0.1.x` to `1.0.0`

### 1.1 Align Package Versions & Scope (`@sea-fr/*` vs `@sea/*`)

All workspace and published packages now move in lockstep under unified versions (`0.1.3` pre-1.0 freeze → `1.0.0`).

- **External / npm-installed apps:** Always use `@sea-fr/*` packages (generated automatically by `npm create sea@latest`):

```json
{
  "dependencies": {
    "@sea-fr/dom": "^1.0.0",
    "@sea-fr/forms": "^1.0.0",
    "@sea-fr/i18n": "^1.0.0",
    "@sea-fr/kit": "^1.0.0",
    "@sea-fr/reactivity": "^1.0.0",
    "@sea-fr/router": "^1.0.0",
    "@sea-fr/runtime": "^1.0.0"
  },
  "devDependencies": {
    "@sea-fr/cli": "^1.0.0",
    "@sea-fr/vite-plugin": "^1.0.0"
  }
}
```

- **Monorepo maintainers cutting `1.0.0`:** Run the built-in version bumper and verify the freeze gate before publishing:

```bash
npm run version:bump -- 1.0.0
npm run build:packages
npm run test
npm run check
npm run pr:review -- --all
```

---

### 1.2 Router & `.server.ts` Canonical Conventions

1. **Rename legacy `.server.ts` `loader` → `load`:**
   `ServerRouteModule.loader` is deprecated (`@deprecated` in TypeScript) and scheduled for removal in `2.0.0`. Both page server files (`src/pages/index.server.ts`) and layout server files (`src/pages/layout.server.ts`) should export `load`:

```ts
// Before (0.1.0 / 0.1.1)
export const loader = async ({ params }) => ({ userId: params.id });

// After (1.0.0)
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, parent }) => {
  const layoutData = await parent();
  return { ...layoutData, userId: params.id };
};
```

2. **Use `@sea/router/core` for Lean Client-Only SPAs:**
   If you configure a manual client-only SPA router without SSR hydration generators or file-discovery manifest helpers, import from the pruned `@sea/router/core` subpath to minimize bundle size:

```ts
// Lean client SPA bundle
import { createRouter, RouterView, Link } from '@sea/router/core';
```

3. **Explicit Route Discovery & Matchers:**
   - Replace custom regex matching in `guard()` with built-in or `src/params/<name>.ts` matchers (`[id=int].sea`, `[slug=slug].sea`, `[token=uuid].sea`, `[color=hex].sea`).
   - Isolate shared chrome cleanly using nested layout groups `(auth)` / `(app)` without polluting URLs.

---

### 1.3 Modular `@sea/dom` Subpaths

Prefer the dedicated modular subpaths for animations and accessible UI primitives so Vite / Rollup only ship what your application imports:

```ts
// Transitions
import { fade, fly, scale, slide, flip, blur, draw, stagger, crossfade } from '@sea/dom/transitions';

// Accessible WAI-ARIA actions (focus trap, modal, popover, dropdown, tabs, toast, sortable grid)
import { dialog, popover, dropdown, tabs, toast, tableGrid, escapeKey, focusTrap, clickOutside } from '@sea/dom/actions';
```

> Direct re-exports on root `@sea/dom` remain frozen for backward compatibility, while `@sea/dom/actions` additionally exposes the full 1.0 widget primitives (`dialog`, `popover`, `dropdown`, `tabs`, `toast`, `tableGrid`, `escapeKey`).

---

### 1.4 SeaKit Production Features (`@sea/kit`)

#### A. Per-Route HTTP Caching & ISR (`cache` & `isr`)

Replace ad-hoc response header mutations or deprecated `cacheControl` exports with the canonical `cache` and `isr` route exports:

```ts
// src/pages/pricing.server.ts
export const cache = {
  scope: 'public',
  maxAge: 60,
  sMaxAge: 300,
  staleWhileRevalidate: 3600,
  etag: true,
} as const;

export const isr = {
  expiration: 120,
  staleWhileRevalidate: 600,
  tags: ['pricing'],
} as const;

export const load = async ({ depends }) => {
  depends('pricing');
  return { plans: await getPlans() };
};
```

> Note: `cacheControl` on `ServerRouteModule` is marked `@deprecated` and will be removed in `2.0.0`. Use `cache` instead.

#### B. Official Auth, Sessions & RBAC (`@sea/kit/auth`)

Migrate hand-rolled cookie parsing/HMAC helpers to `@sea/kit/auth`, which provides AES-256-GCM encrypted cookies, rotating secrets, PBKDF2-SHA256 Web Crypto password hashing, Origin/Sec-Fetch-Site CSRF guards, and `requireAuth` / `requireRole` loaders:

```ts
// src/hooks.server.ts
import { sequence } from '@sea/kit';
import { createAuthHandle } from '@sea/kit/auth';

export const handle = sequence(
  createAuthHandle({
    secret: process.env.SEA_SESSION_SECRET,
    cookie: { name: 'app_session', sameSite: 'lax', maxAge: 60 * 60 * 24 * 7 },
  })
);
```

```ts
// src/pages/workspace.server.ts
import { requireAuth } from '@sea/kit/auth';

export const load = async (event) => {
  const { user } = requireAuth(event, { redirectTo: '/login' });
  return { user };
};
```

#### C. Full Pre-Rendering & Static Exports (`@sea/kit/adapter-static`)

For documentation portals and marketing sites, configure `sea.config.ts` with `adapterStatic` to generate HTML, optional `.md` AI-readable companions, `sitemap.xml`, `robots.txt`, `404.html`, and `.gz`/`.br` precompressed bundles:

```ts
// sea.config.ts
import { defineConfig } from '@sea/kit';
import { adapterStatic } from '@sea/kit/adapter-static';

export default defineConfig({
  kit: {
    adapter: adapterStatic({
      pages: 'build',
      sitemap: { hostname: 'https://docs.example.com', changefreq: 'weekly' },
      robots: true,
      notFound: true,
      precompress: { gzip: true, brotli: true },
    }),
    contentNegotiation: { enabled: true, formats: ['html', 'md'] },
  },
});
```

---

### 1.5 Forms & Standard Schema Validation (`@sea/forms` + `@sea/kit`)

Pair Standard Schema `action(schema, handler)` on the server with `createForm({ schema })` + `use:form.enhance` on the client:

```ts
// src/pages/login.server.ts
import { z } from 'zod';
import { action, fail, redirect } from '@sea/kit';

export const actions = {
  default: action(
    z.object({ email: z.string().email(), password: z.string().min(8) }),
    async ({ data, locals }) => {
      // `data` is fully typed and validated
      return redirect(303, '/workspace');
    }
  ),
};
```

```html
<!-- src/pages/login.sea -->
<script lang="ts">
  import { createForm } from '@sea/forms';
  import { z } from 'zod';

  const form = createForm({
    initialValues: { email: '', password: '' },
    schema: z.object({ email: z.string().email(), password: z.string().min(8) }),
  });
</script>

<template>
  <form method="POST" use:form.enhance>
    <input name="email" use:form.field('email').input />
    {#if form.getError('email')}
      <p>{form.getError('email')}</p>
    {/if}
    <button type="submit" disabled={form.isSubmitting()}>Sign In</button>
  </form>
</template>
```

---

### 1.6 Internationalization (`@sea/i18n`)

Combine `createI18n()` for reactive components + `Intl` formatters with `createI18nHandle()` in `src/hooks.server.ts` for SSR language negotiation:

```ts
import { createI18n, t, formatCurrency, createI18nHandle } from '@sea/i18n';
```

---

### 1.7 Resolve New Compiler Diagnostics (`SEA212`–`SEA218`)

Before cutting over to `1.0.0`, run `npx sea-check` to catch template issues that can cause DOM hydration or directive bugs:

| Code | What Changed / Trigger | Required Fix |
| :--- | :--- | :--- |
| **`SEA212`** | Leading Vue/Angular syntax (`:class`, `@click`) or empty directives (`use:`, `bind:`). | Use Sea attributes/directives (`class:active={cond}`, `onclick={fn}`, `use:enhance`, `bind:value={val}`). |
| **`SEA213`** | String-literal event handler or ref (`onclick="fn()"` instead of `onclick={fn}`). | Pass an expression `{fn}` or `{() => ...}`. |
| **`SEA214`** | `<table>` missing explicit `<tbody>` around `<tr>` rows. | Wrap data rows inside `<tbody>...</tbody>` so HTML5 parser tree construction matches SSR/DOM indices. |
| **`SEA215`** | Block element (`<div>`, `<p>`, `<table>`) nested inside `<p>`. | Replace outer `<p>` with `<div>` or avoid block children inside paragraphs. |
| **`SEA216`** | Self-closing syntax on non-void HTML tags (`<div />`, `<span />`). | Always use explicit closing tags (`<div></div>`, `<span></span>`). |
| **`SEA217`** | Misplaced text or invalid elements directly inside `<table>`, `<thead>`, `<tbody>`, or `<tr>`. | Place text inside `<td>`, `<th>`, or `<caption>`. |
| **`SEA218`** | Nested interactive elements (`<button>` inside `<button>` or `<a>` inside `<a>`). | Separate interactive targets into sibling elements. |

---

## Part 2: Migrating from React / Next.js or Svelte / SvelteKit

| Concept | React / Next.js | Svelte 5 / SvelteKit | Sea Framework `1.0` |
| :--- | :--- | :--- | :--- |
| Reactive State | `useState(0)` | `let count = $state(0)` | `let count = state(0)` |
| Derived Value | `useMemo(() => a * 2, [a])` | `let doubled = $derived(a * 2)` | `const doubled = derive(() => a * 2)` |
| Side Effect & Cleanup | `useEffect(() => { ... return cleanup; }, [deps])` | `$effect(() => ...)` | `effect(() => { ... onCleanup(cleanup); })` |
| Component Props | `function Card({ title }: Props)` | `let { title } = $props()` | `let { title }: Props = props()` |
| Two-Way Binding | Controlled `value` + `onChange` | `bind:value={name}` | `bind:value={name}` + `bindable()` |
| Store / Context | `createContext` / Zustand | `setContext` / `.svelte.ts` runes | `reactive()`, `context()`, `setContextValue()` |
| Keyed List | `items.map(i => <li key={i.id}>)` | `{#each items as i (i.id)}` | `{#each items as i (i.id)}` |
| Async / Suspense | `<Suspense>` + React Query | `{#await promise}` | `{#await promise}` + `<Await>` + `createResource()` |
| Server Data Loader | `page.tsx` Server Component | `+page.server.ts` (`load`) | `src/pages/*.server.ts` (`load`) + `parent()` |
| Progressive Form Actions | Server Actions + `useActionState` | `+page.server.ts` + `use:enhance` | `action(zodSchema, fn)` + `createForm()` + `use:enhance` |
| Middleware / Hooks | `middleware.ts` | `hooks.server.ts` | `hooks.server.ts` + `hooks.client.ts` + `sequence()` |
| Auth & Sessions | NextAuth / custom cookies | Custom hooks / Lucia | `@sea/kit/auth` (`createAuthHandle`, `requireAuth`) |
| Static Export & Sitemap | `output: 'export'` | `@sveltejs/adapter-static` | `@sea/kit/adapter-static` (`sitemap`, `robots`, `precompress`) |
| Testing | `@testing-library/react` | `@testing-library/svelte` | `@sea/testing` (`renderSea`, `userEvent`, `mockRouter`) |

---

## Part 3: Frozen Core API Matrix (1.0.0 Baseline)

- **`@sea/reactivity`:** `signal`, `computed`, `effect`, `batch`, `flushSync`, `untrack`, `isSignal`, `reactive`, `raw`, `isReactive`, `createRoot`, `createOwner`, `disposeOwner`, `getOwner`, `runWithOwner`, `onCleanup`, `onError`, `setContextValue`, `getContextValue`, `createResource`, `createOptimistic`, `optimistic` *(plus tooling hooks `setDevToolsHook`, `getDevToolsHook`, `resetNodeIdCounter`)*.
- **`@sea/dom`:**
  - `.`: `mountComponent`, `context`, `Image`, `Picture`, `useAction`, `restProps`, `mergeProps`, `focusTrap`, `clickOutside`, `inert`, plus all frozen compiler DOM/hydration/block/transition helpers.
  - `./transitions`: `fade`, `fly`, `scale`, `slide`, `flip`, `blur`, `draw`, `stagger`, `crossfade`.
  - `./actions`: `dialog`, `popover`, `dropdown`, `tabs`, `toast`, `tableGrid`, `escapeKey`, `focusTrap`, `clickOutside`, `inert`, `useAction`.
- **`@sea/router`:**
  - `.` & `./core`: `createRouter`, `createCoreRouterFromManifest`, `RouterView`, `Link`, `Form`, `Await`, `useRouter`, `useCurrentRoute`, `useParams`, `useQuery`, `useLoaderData`, `useParentData`, `useRouteData`, `useActionData`, `useRouteError`, `useSubmit`, `useRevalidate`, `useOptimistic`, `useIsNavigating`, `useIsRevalidating`, `useIsSubmitting`, `navigate`, `prefetch`, `invalidate`, `invalidateAll`, `revalidate`, `submit`.
  - `./discovery`: `discoverRoutes`, `clearDiscoveryCache`, `generateRouteManifestModule`, `generateServerRouteManifestModule`, `generateStaticRouteManifestJson`, `generateRouterVirtualModule`, `generateRouteTypes`, `generatePerRouteTypes`.
  - `./server`: `resolveRouteRequest`, `renderRouteToString`, `renderRouteToDocument`, `renderRouteToReadableStream`, `renderRouteDocumentToReadableStream`, `ssrRouterView`, `ssrLink`, `ssrForm`, `ssrAwait`.
  - `./seo`: `useSeo`, `renderSeoToHead`, `applySeoToDocument`, `formatSeoTitle`.
  - `./enhance`: `enhance`.
- **`@sea/kit`:**
  - `.`: `defineConfig`, `loadSeaConfig`, `resolveSeaConfig`, `createSeaHandler`, `createSeaBuilder`, `prerenderSite`, `action`, `validateAction`, `validateSchema`, `fail`, `error`, `redirect`, `json`, `text`, `sequence`, plus all ISR, HTTP caching, Markdown negotiation, Edge, Auth helpers, and adapters.
  - `./edge`: `createEdgeHandler`, `composeEdgeMiddleware`, `matchesEdgeMatcher`, `withEdgeDynamicEnv`, `createCloudflareIsrOptions`, `createVercelIsrOptions`, `createIsrCoordinator`, `createMemoryIsrStore`, `createCloudflareIsrStore`, `createVercelIsrStore`, plus core HTTP/auth/cache primitives.
  - `./auth`: `createAuthHandle`, `createSessionManager`, `createCookieSessionStorage`, `createMemorySessionStore`, `getSession`, `getAuthUser`, `requireAuth`, `requireRole`, `hashPassword`, `verifyPassword`, `signToken`, `verifyToken`, `verifyTokenDetailed`, `generateSecureToken`, `constantTimeEqual`, `constantTimeEqualBytes`, `resolveSessionSecrets`, `sanitizeRedirectPath`.
  - `./adapter-*`: `adapterAuto` (`detectTargetAdapter`), `adapterNode` (`createNodeIsrStore`), `adapterStatic`, `adapterBun`, `adapterDeno`, `adapterCloudflare`, `adapterVercel`, `adapterNetlify`.
- **`@sea/forms`:** `createForm`, `validateSchema`, `extractValidationPayload`, `issuesToErrorMaps`, `isStandardSchema`, `formDataToValues`, `valuesToFormData`, `getByPath`, `setByPath`, `parsePathSegments`, `formatDotPath`, `formatBracketPath`, `getPathAliases`, `cloneDeep`, `deepEqual`.
- **`@sea/i18n`:** `createI18n`, `createI18nHandle`, `t`, `useI18n`, `useLocale`, `useT`, `detectLocale`, `negotiateLocale`, `normalizeLocale`, `matchSupportedLocale`, `getLocaleDirection`, `isRtlLocale`, `formatDate`, `formatTime`, `formatNumber`, `formatCurrency`, `formatRelativeTime`, `formatList`, `createLocalizedRoutes`, `localizePath`, `delocalizePath`, `switchLocalePath`, `translateCanonicalPath`, `resolveCanonicalPath`.
