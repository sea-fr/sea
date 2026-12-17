# Sea Hybrid Router Developer Guide (`@sea/router`)

`@sea/router` is Sea's optional, zero-Virtual-DOM router. It unifies **File-Based Routing** (`src/pages/**/*.sea`, zero-config default via `@sea/vite-plugin`) and **Declarative TypeScript Routing** (`createRouter({ routes })`) into a single deterministic `RouteManifest` engine powered by `@sea/reactivity` and native DOM `<slot />` + `dynamicComponent` layout preservation.

---

## 1. Installation & Architectural Guarantees

`@sea/router` is completely optional. Applications that do not import `@sea/router` pay **0 bytes**.

- **Main client & isomorphic core (`@sea/router`):** `createRouter`, `RouterView`, `Link`, reactive hooks (`useParams`, `useQuery`, `useLoaderData`, `useRevalidate`, `useRouteError`, `useIsNavigating`, `useCurrentRoute`, `useRouter`), and top-level navigation/signal helpers. Zero Node.js or `@sea/server` dependencies.
- **Node/Vite route discovery (`@sea/router/discovery`):** Incremental filesystem scanner (`discoverRoutes`, `clearDiscoveryCache`) with mtime-based hashing to prevent redundant disk walks, virtual module generator, and `.sea/routes.d.ts` type generator.
- **SSR & Request Resolution (`@sea/router/server`):** Request-scoped `resolveRouteRequest()`, `ssrRouterView()`, `ssrLink()`, `renderRouteToString()`, and `renderRouteToDocument()`.

---

## 2. File-Based Routing (`src/pages`)

`@sea/vite-plugin` includes Sea's file-based router integration automatically (`router: true` by default; pass `router: false` or customize `{ pagesDir, base, dts }` in `vite.config.ts`).

### File & Directory Conventions

| File Pattern | Matched URL | Behavior |
| :--- | :--- | :--- |
| `src/pages/index.sea` | `/` | Root index route |
| `src/pages/about.sea` | `/about` | Static route (O(1) lookup) |
| `src/pages/users/[id].sea` | `/users/:id` | Dynamic segment (`params('id')`) |
| `src/pages/users/[id=int].sea` | `/users/:id=int` | Dynamic segment validated by `int` matcher (`src/params/` or built-in) |
| `src/pages/docs/[...slug=alpha].sea` | `/docs/*slug=alpha` | Catch-all final segment with param matcher |
| `src/pages/(auth)/login.sea` | `/login` | Route group `(auth)` omitted from URL; scopes `layout.sea` & `error.sea` |
| `src/pages/(app)/(admin)/users.sea` | `/users` | Nested layout groups combine `(app)` + `(admin)` layouts without altering URL |
| `src/pages/**/layout.sea` | *(wrapper)* | Persistent layout wrapping child routes via `<slot />` |
| `src/pages/**/error.sea` | *(boundary)* | Nearest error boundary (`props.error`, `props.reset()`) |
| `src/pages/not-found.sea` | *(fallback)* | 404 fallback page |

Deterministic route priority always follows **Static (5) > Matched Dynamic (4) > Dynamic (3) > Matched Catch-all (2) > Catch-all (1) > Not Found**, independent of filesystem scan order. Duplicate routes or conflicting dynamic parameter/matcher names at the same branch position fail loudly at build time with `SeaRouterError`.

### Route Param Matchers (`[param=matcher]` & `src/params/*`)

Restrict dynamic and catch-all segments directly in filenames using `[id=int].sea` or `[...rest=alpha].sea`:

- **Built-in Matchers (`BUILTIN_PARAM_MATCHERS`):** `int`, `uuid`, `slug`, `alpha`, and `hex` work automatically with zero configuration.
- **Custom Matchers (`src/params/<name>.ts`):** Export a predicate `export const match = (param: string) => ...`, a `RegExp`, a `{ match }` object, or any synchronous **Standard Schema v1** schema (`~standard`, such as Zod or Valibot).
- **Specificity Fallthrough:** If `/users/[id=int].sea` rejects `/users/ada`, matching falls through deterministically to `/users/[slug].sea` instead of throwing an immediate 404.

```ts
// src/params/sku.ts — custom matcher usable via src/pages/shop/[code=sku].sea
export function match(param: string): boolean {
  return /^SEA-\d{4,}$/.test(param);
}
```

### Mounting via `virtual:sea-router`

```ts
// src/main.ts
import { mount } from '@sea/runtime';
import 'virtual:sea-router';
import App from './App.sea';

mount(App, document.getElementById('app')!);
```

`virtual:sea-router` instantiates the singleton `router` from `virtual:sea-routes`, reads any server-injected hydration payload (`readHydrationState()`), and accepts HMR route updates automatically when files are added or removed in `src/pages`.

```html
<!-- src/App.sea -->
<script>
  import { Link, RouterView } from '@sea/router';
</script>

<template>
  <nav>
    <Link to="/">Home</Link>
    <Link to="/users/:id" params={{ id: '42' }}>Profile</Link>
  </nav>
  <main>
    <RouterView />
  </main>
</template>
```

---

## 3. Declarative Routing (`createRouter`)

If you prefer explicit route tables (or want to combine them cleanly in tests or micro-apps), pass `routes` to `createRouter()`:

```ts
import { createRouter, RouterView } from '@sea/router';
import { mount } from '@sea/runtime';
import RootLayout from './layouts/RootLayout.sea';
import HomeView from './views/Home.sea';
import UserView from './views/User.sea';
import NotFoundView from './views/NotFound.sea';

export const router = createRouter({
  base: '/',
  scrollRestoration: 'auto',
  routes: [
    {
      path: '/',
      layout: RootLayout,
      children: [
        { index: true, component: HomeView },
        {
          path: 'users/:id',
          loader: ({ params, signal }) =>
            fetch(`/api/users/${params.id}`, { signal }).then((r) => r.json()),
          guard: ({ to }) => (to.params.id !== '0' ? true : '/'),
          component: UserView,
        },
      ],
    },
  ],
  notFoundComponent: NotFoundView,
});

mount(() => RouterView(), document.getElementById('app')!);
```

---

## 4. Persistent Nested Layouts (`<slot />`)

Layout components stay mounted across child route transitions whenever the outer `layoutChain` entry matches between the outgoing and incoming route. Local state inside a `layout.sea` (such as sidebar toggles, form drafts, or timers) is preserved without re-mounting the layout DOM:

```html
<!-- src/pages/dashboard/layout.sea -->
<script>
  import { state } from '@sea/runtime';
  let collapsed = state(false);
</script>

<template>
  <div class="dashboard-shell">
    <aside class={collapsed ? 'collapsed' : 'open'}>
      <button type="button" onclick={() => { collapsed = !collapsed; }}>Toggle</button>
    </aside>
    <section class="content">
      <slot />
    </section>
  </div>
</template>
```

---

## 5. Data Loaders, Route Guards, `AbortController`, Prefetch & Revalidation

Inside any `.sea` page file, named exports `loader`, `guard`, and `meta` are automatically hoisted by `@sea/compiler` onto the compiled module so routes can inspect metadata, run guards, and execute data loaders **before or in parallel without downloading/evaluating full component DOM setup twice**:

```html
<!-- src/pages/users/[id].sea -->
<script>
  import { useLoaderData, useParams, useRevalidate, useIsNavigating } from '@sea/router';

  export const meta = { title: 'User Profile' };

  export const guard = async ({ to, from, signal }) => {
    if (!to.params.id) return '/';
    return true;
  };

  export const loader = async ({ params, query, url, signal }) => {
    const res = await fetch(`/api/users/${params.id}?tab=${query.tab ?? 'all'}`, { signal });
    if (!res.ok) throw Object.assign(new Error('Failed to load user'), { status: res.status });
    return res.json();
  };

  const user = useLoaderData(); // reactive getter snapshot via Sea reactivity
  const userId = () => useParams('id');
  const revalidate = useRevalidate();
  const navigating = () => useIsNavigating();
</script>

<template>
  <div>
    <h1>{user()?.name} (#{userId()})</h1>
    <button type="button" onclick={() => revalidate()}>Refresh Data</button>
  </div>
</template>
```

### Key Runtime Guarantees

- **Cascading Layout Data (`parent()` & `useParentData()`):** Loaders run outer-to-inner with `await parent()` returning merged data from parent layouts cleanly (`page.server.ts` / `.sea` loaders). Components read inherited layout data via `useParentData<T>()` or merged `useRouteData<T>()`.
- **Chained Async Guards:** Guards execute outer-to-inner and may return `true` / `undefined` (allow), `false` (cancel), `'/login'` or `{ path: '/login', replace: true }` (redirect, protected by a 10-hop circular redirect limit).
- **Cooperative Cancellation:** Starting a new `navigate()` aborts any in-flight guard, lazy import, or loader `AbortController` from the previous navigation immediately.
- **Error Boundary Recovery (`error.sea`):** Errors thrown by guards, loaders, or page components render inside the nearest `error.sea` (`error` + `reset` props). Calling `reset()` on a loader/guard failure invokes `router.revalidate()` automatically, and navigating to another route clears active errors automatically.
- **Explicit Prefetching:** Use `prefetch('/users/:id', { params: { id: '42' } })` or `<Link to="/users/:id" params={{ id: '42' }} prefetch="hover" />` (also supports `"mount"`). Prefetched guards & loaders warm the short-lived transition cache cleanly without triggering zombie loads when a guard denies access.
- **Universal Client Hooks (`src/hooks.client.ts`):** Export `init()`, `handleFetch({ request, fetch })`, and `handleError({ error, url, routeId, status, message })` in `src/hooks.client.ts` (auto-wired into `virtual:sea-router` by `@sea/vite-plugin`, or pass `hooks` directly to `createRouter({ hooks })`).

---

## 6. Reactive Hooks & Navigation APIs

All router hooks read from the active router instance (using `RouterContext` or isolated `runWithRouter()` stacks):

| Hook / Helper | Purpose |
| :--- | :--- |
| `useRouter()` | Returns the active `Router` instance |
| `useCurrentRoute()` | Reactive getter snapshot for `{ route, location, params, query, meta, data, isNotFound }` |
| `useParams()` / `useParams('id')` | Reactive route parameter map or specific parameter |
| `useQuery()` / `useQuery('tab')` | Reactive query parameter map or value |
| `useLoaderData<T>()` | Reactive loader payload resolved for the current route |
| `useIsNavigating()` | Reactive boolean flag while async guards/loaders/lazy imports are in flight |
| `useRouteError()` | Reactive error captured during navigation or loader failure |
| `useRevalidate()` | Returns `() => Promise<boolean>` to re-run active route guards & loaders in place |
| `navigate(to, options?)` | Programmatic navigation (`params`, `query`, `hash`, `replace`, `state`, `scroll`, `revalidate`, `viewTransition`) |
| `back()` / `forward()` / `go(delta)` | History traversal helpers |

External `<a>` links with `href="https://..."`, `target="_blank"`, `download`, or modifier clicks (`Ctrl`/`Cmd`/`Shift`/`Alt`/middle click) are never intercepted.

### View Transitions API Integration

`@sea/router` supports the native browser [View Transitions API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transitions_API) for animated page transitions without external animation libraries:

- **Per-Link Opt-In:** `<Link to="/profile" viewTransition>Profile</Link>`
- **Programmatic Navigation:** `navigate('/profile', { viewTransition: true })`
- **Global Router Default:** `createRouter({ routes, viewTransition: true })`

When supported by the browser (`document.startViewTransition`), the router wraps route updates in `document.startViewTransition()` and flushes reactive DOM updates synchronously via `flushSync()`. If unsupported, navigation commits directly with zero errors.

### Component-Level Data Fetching with `createResource`

While route-level data loaders (`export const loader`) are ideal for pre-fetching data before rendering, component-level async state is easily managed with Sea's native `createResource` primitive (exported from `@sea/runtime` and `@sea/reactivity`):

```html
<script>
  import { createResource, state } from '@sea/runtime';

  let userId = state(1);

  // Dynamic resource tracking userId reactively with automatic AbortSignal cancellation
  const user = createResource(
    () => userId.get(),
    async (id, { signal }) => {
      const res = await fetch(`/api/users/${id}`, { signal });
      return res.json();
    }
  );
</script>

<template>
  <div>
    {#if user.loading()}
      <p>Loading user...</p>
    {/if}
    {#if user()}
      <h2>{user().name}</h2>
    {/if}
    <button type="button" onclick={() => user.refetch()}>Refetch</button>
  </div>
</template>
```

---

## 7. Type-Safe Routing (`.sea/routes.d.ts` & `SeaRouteMap`)

During `dev` and `build`, `@sea/vite-plugin` generates `.sea/routes.d.ts` augmenting `@sea/router`'s `SeaRouteMap` interface:

```ts
// Auto-generated in .sea/routes.d.ts
declare module '@sea/router' {
  interface SeaRouteMap {
    '/users/:id': {
      params: { id: string };
      query: RouteQuery;
    };
  }
}
```

Ensure `.sea/routes.d.ts` is covered by your `tsconfig.json` `include` array to get compile-time autocomplete and parameter validation in `navigate()`, `prefetch()`, `buildPath()`, and `RouteParamsFor<Path>`. If `.sea/routes.d.ts` is not present, `SeaRouteMap` falls back cleanly to `string` routes so declarative apps compile without ceremony.

---

## 8. Server-Side Rendering (SSR) & Client Hydration

Import `@sea/router/server` inside server entry points so client bundles never import `@sea/server` or Node APIs:

```ts
import { resolveRouteRequest } from '@sea/router/server';

export async function handleRequest(request: Request): Promise<Response> {
  const result = await resolveRouteRequest({
    manifest, // or declarative routes: [...]
    url: request,
  });

  try {
    if (result.redirected && result.redirectTo) {
      return Response.redirect(result.redirectTo, 302);
    }

    const html = result.renderToDocument({
      title: String(result.matched.meta.title ?? 'Sea App'),
      clientScript: '/assets/client.js',
    });

    return new Response(html, {
      status: result.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  } finally {
    result.dispose();
  }
}
```

`renderRouteToDocument()` automatically injects an XSS-safe inline `<script>` (`window.__SEA_ROUTER_STATE__`) with `{ url, routeId, data, error }`. On the client, passing `hydrationState: readHydrationState()` (done automatically by `virtual:sea-router`) allows `hydrate()` + `RouterView` to adopt existing server-rendered DOM nodes and comment boundaries **in-place without wiping DOM state or re-running matching initial loaders**.

### Streaming SSR (`ReadableStream<Uint8Array>`)

Both `@sea/server` (`renderToReadableStream`, `renderDocumentToReadableStream`) and `@sea/router/server` (`result.renderToStream()`, `result.renderDocumentToStream()`) support streaming HTML5 chunks with `AbortSignal` support:

```ts
const stream = result.renderDocumentToStream({
  title: 'Sea Streaming SSR',
  clientScript: '/assets/client.js',
  signal: request.signal,
});

return new Response(stream, {
  status: result.status,
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
});
```

---

## 9. Progressive `<Form />` & Native `<form use:enhance>`

Use `<Form />` (or native HTML `<form method="POST" use:enhance>` via `@sea/router/enhance` / `@sea/kit`) for progressively enhanced submissions with submitter capture, cancellation, optimistic UI, automatic form reset on success, and `router.revalidate()` on completion:

```html
<script lang="ts">
  import { enhance, useParentData } from '@sea/kit';

  const parent = useParentData<{ viewer: { name: string } | null }>();
  let saving = state(false);
</script>

<template>
  <form
    method="POST"
    action="?/saveNote"
    use:enhance={({ cancel }) => {
      saving = true;
      return async ({ result, update }) => {
        saving = false;
        await update();
      };
    }}
  >
    <input name="body" required />
    <button type="submit" disabled={saving}>
      {saving ? 'Saving...' : 'Save'}
    </button>
  </form>
</template>
```

---

## 10. Hash-Fragment Smooth Scrolling & Scroll Restoration

`@sea/router` handles scroll position preservation and anchor scrolling out of the box:

- **Hash-Fragment Smooth Scrolling:** Navigating to URLs with hash anchors (e.g. `<Link to="/docs/getting-started#verified-syntax-spec">`) scrolls smoothly to the target element (`behavior: 'smooth'`), automatically waiting for dynamic and asynchronous route components to mount.
- **Per-Route Scroll Restoration:** Enabled by default (`scrollRestoration: 'auto'`). Remembers and restores window and container scroll coordinates when navigating backward and forward through browser history entries.

---

## 11. Internationalized & Localized Routing (`@sea/i18n`)

Pair `@sea/router` with `@sea/i18n` to build multi-lingual applications with localized URL paths (`/id/...`, `/en/...`):

```ts
import { createRouter } from '@sea/router';
import { createI18n, createLocalizedRoutes } from '@sea/i18n';

export const i18n = createI18n({
  locales: ['id', 'en'],
  defaultLocale: 'id',
  routingStrategy: 'prefix-always', // or 'prefix-except-default'
  messages: {
    id: { nav: { about: 'Tentang' } },
    en: { nav: { about: 'About' } },
  },
  routeMap: {
    about: { id: 'tentang', en: 'about' },
  },
});

export const router = createRouter({
  routes: createLocalizedRoutes(
    [
      { path: '/', component: HomePage },
      { path: '/about', component: AboutPage },
    ],
    {
      locales: i18n.locales,
      strategy: i18n.routingStrategy,
      routeMap: i18n.routeMap,
    }
  ),
});

// Sync router transitions with active locale:
i18n.attachRouter(router);
```


