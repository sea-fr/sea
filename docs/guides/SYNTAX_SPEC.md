# Verified `.sea` Syntax Specification & Migration Cheatsheet

Concise, compiler-verified specification for Sea Framework (`.sea` SFCs, `@sea/runtime`, and `@sea/kit`) designed for AI coding agents and developers migrating from **React 19 / Next.js** or **Svelte 5 / SvelteKit** so generated code compiles cleanly on the first attempt.

---

## 1. `@sea/runtime` vs `@sea/kit` Boundary

| Package | Where to Use | Key Exports | Never Mix |
| :--- | :--- | :--- | :--- |
| **`@sea/runtime`** | Browser entry (`src/main.ts`) & client `.sea` components | `mount`, `hydrate`, `unmount`, `onMount`, `context`, `state`, `derive`, `effect`, `props`, `bindable`, `ref`, `reactive`, `raw`, `createResource`, `optimistic`, `fade`/`fly`/`scale`/`slide`/`flip`/`blur`/`draw`, `Image`, `Picture` | Never import `action`, `fail`, `ServerLoadFn`, or `@sea/env/private/*` |
| **`@sea/kit`** | Server routes (`.server.ts`), `hooks.server.ts`, `sea.config.ts`, & fullstack form/route bridge in `.sea` | Server: `action`, `fail`, `error`, `redirect`, `json`, `text`, `sequence`, `defineConfig`, adapters (`@sea/kit/adapter-*`), `ServerLoadFn`, `RouteIsrPolicy`<br>Client bridge: `enhance` (`use:enhance`), `useRouteData`, `useParentData` | Never import `mount()` / `hydrate()` from `@sea/kit`; never import `action()` inside client `.sea` components |
| **`@sea/motion`** | Component animations, spring physics & layout morphing | `spring`, `tweened`, `layout` (`use:layout`) | Never use React Framer Motion hooks; use native `.get()`, `.set()`, or `use:layout` |

> **Auto-imported compiler macros inside `.sea` `<script lang="ts">`:** `state`, `derive`, `effect`, `props`, `bindable`, and `ref` work directly without explicit imports (or can be imported from `@sea/runtime` / `@sea/reactivity`).

---

## 2. Canonical `.sea` Component Anatomy

```html
<script lang="ts">
  const { initial = 0 } = props<{ initial?: number }>();
  let count = state(initial);
  let query = state('');
  const doubled = derive(() => count * 2);

  function handleSubmit() {
    if (!query.trim()) return;
    count++;
    query = '';
  }
</script>

<template>
  <section class="panel">
    <form on:submit|preventDefault={handleSubmit}>
      <input type="text" bind:value={query} placeholder="Type label..." />
      <button type="button" on:click|preventDefault={() => count++}>
        Count: {count} ({doubled})
      </button>
      <button type="submit">Apply</button>
    </form>
  </section>
</template>

<style>
  .panel { padding: 1rem; border-radius: 0.5rem; }
</style>
```

---

## 3. Verified Template Directives

### Events & Modifiers (`on:click|preventDefault` / `onclick|preventDefault`)
- Both `on:<event>` and lowercase `on<event>` are valid:
  - `on:click|preventDefault={handler}` / `onclick|preventDefault={handler}`
  - Shorthand aliases: `|prevent` (`preventDefault`), `|stop` (`stopPropagation`), `|stopImmediate` (`stopImmediatePropagation`)
  - Supported modifiers: `preventDefault`, `prevent`, `stopPropagation`, `stop`, `stopImmediate`, `stopImmediatePropagation`, `once`, `capture`, `passive`, `self`, `enter`, `escape`, `esc`, `space`, `tab`, `up`, `down`, `left`, `right`, `backspace`, `delete`, `ctrl`, `shift`, `alt`, `meta`, `cmd`
- **NEVER use React camelCase `onClick={fn}`** on HTML elements (it registers a literal `"Click"` listener instead of `"click"`).
- **NEVER use string handlers** (`onclick="fn()"` → `SEA213`) or **Vue/Angular prefixes** (`@click`, `:onclick` → `SEA212`).

### Two-Way Binding (`bind:value`)
- Standard inputs & selects: `<input bind:value={text} />`, `<input bind:value />` (shorthand when variable name is `value`), `<select bind:value={role}>`.
- Other bindings: `bind:checked={flag}`, `bind:group={selected}`, `bind:open={isOpen}`, `bind:this={elRef}` (with `let elRef = ref<HTMLElement>()`), `bind:clientWidth={w}`.
- Target MUST be writable (`state()`, `reactive()` field, or `bindable()` prop) — never `derive()` (`SEA207`).
- Child two-way props: declare `let { value = bindable('') } = props<{ value?: string }>()` in the child and pass `<Child bind:value={parentText} />`.

### Control Flow
- Conditionals: `{#if cond}...{:else if other}...{:else}...{/if}`
- Keyed loops (parenthesized key recommended/required): `{#each items as item, idx (item.id)}...{:else}...{/each}`
- Async promises: `{#await promise}...{:then val}...{:catch err}...{/await}`

---

## 4. Rules Without `{@const}`, HTML Entities & HTML5 Parser Invariants

1. **Avoid `{@const}` (use `<script>` `derive()` / helpers or inline `{...}` expressions)**:
   - Write derived values in `<script lang="ts">` with `derive(() => ...)` or compute inline inside `{#each}` via helper functions (`{formatRow(item)}`).
   - Unlike Svelte 5, `{@const}` does **not** support destructuring (`{@const { a } = item}` fails with `SEA208`) and accepts at most a single identifier (`{@const x = expr}`). Authoring templates without `{@const}` prevents destructuring errors and keeps DOM node layout minimal.
2. **HTML Entities & Expressions**:
   - In static `<template>` text/attributes, prefer plain UTF-8 characters (`©`, `—`, `×`) or standard named/numeric HTML entities (`&amp;`, `&lt;`, `&gt;`, `&copy;`, `&mdash;`).
   - **NEVER put HTML entities inside `{...}` JS strings**: `{'&copy;'}` renders literal `&copy;`, not `©`. Inside `{...}`, use plain Unicode/UTF-8 (`{'©'}`).
   - Always escape bare `<` in static text as `&lt;` (or `{'<'}`).
3. **HTML5 Parser DOM Invariants (Compiler Warnings `SEA214`–`SEA218`)**:
   - Close non-void HTML tags explicitly (`<div></div>`, never `<div />` → `SEA214`; void tags `<input />`, `<br />`, `<img />`, `<hr />` and SVG `<circle />` are valid self-closing).
   - Always wrap `<tr>` in `<tbody>`, `<thead>`, or `<tfoot>` inside `<table>` (`<table><tr>` triggers implicit `<tbody>` insertion → `SEA215`).
   - Never place block elements (`<div>`, `<ul>`, `<p>`, `<section>`, `<table>`, `<hr />`) inside `<p>` (`SEA216`) or nest `<a>`/`<button>`/`<form>` (`SEA218`), as browser HTML5 auto-closure shifts `$$child`/`$$sibling` traversal indices.

---

## 5. React / Svelte → Sea 1-to-1 Cheat Sheet

| Pattern | React 19 | Svelte 5 | Verified Sea (`.sea`) |
| :--- | :--- | :--- | :--- |
| State | `useState(0)` | `let x = $state(0)` | `let x = state(0)` |
| Computed | `useMemo(() => ..., [x])` | `let y = $derived(...)` | `const y = derive(() => ...)` |
| Effect | `useEffect(() => ..., [x])` | `$effect(() => ...)` | `effect(() => ...)` |
| Props | `function C({ title })` | `let { title } = $props()` | `const { title } = props<{ title: string }>()` |
| Bindable prop | `value` + `onChange` | `$bindable('')` | `bindable('')` + `bind:value={v}` |
| Click + prevent | `onClick={(e) => { e.preventDefault(); fn(); }}` | `onclick={(e) => { e.preventDefault(); fn(); }}` | `on:click|preventDefault={fn}` or `onclick|preventDefault={fn}` |
| Input binding | `value={v} onChange={...}` | `bind:value={v}` | `bind:value={v}` |
| Local block var | `const y = ...` in `.map()` | `{@const y = ...}` | Helper fn `{calc(item)}` / `derive()` (no `{@const}`) |
| Route files | `app/page.tsx` | `src/routes/+page.svelte` | `src/pages/index.sea` + `index.server.ts` |
| Client mount | `createRoot(el).render(<App />)` | `mount(App, { target })` | `mount(App, el)` from `@sea/runtime` |
| Form action | Server Action fn prop | `actions` + `use:enhance` | `action(Schema, ...)` + `use:enhance` from `@sea/kit` |
| Physics spring | `useSpring()` (Framer/react-spring) | `spring()` (`svelte/motion`) | `spring(0, { stiffness, damping })` from `@sea/motion` |
| FLIP layout | `layoutId="pill"` (Framer Motion) | `crossfade()` (`svelte/transition`) | `use:layout={'pill'}` from `@sea/motion` |
| Tween store | `animate()` (Framer Motion) | `tweened()` (`svelte/motion`) | `tweened(0, { duration, easing })` from `@sea/motion` |
