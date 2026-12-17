import { parse } from '@babel/parser';
import { describe, expect, it } from 'vitest';
import { compile } from '@sea/compiler';

function assertValidEsm(code: string): void {
  expect(() =>
    parse(code, {
      sourceType: 'module',
      plugins: [],
    })
  ).not.toThrow();
}

describe('@sea/compiler end-to-end compilation', () => {
  it('compiles a TypeScript counter component with state, derive, events, scoped CSS, and source map', () => {
    const source = `
<script lang="ts">
  interface Props {
    step?: number;
  }
  let { step = 1 }: Props = props();
  let count: number = state<number>(0);
  const double = derive(() => count * 2);

  function increment(amount: number = step): void {
    count += amount;
  }
</script>

<template>
  <div class="counter">
    <h1>{count}</h1>
    <p>Double: {double}</p>
    <button onclick|preventDefault={() => increment()}>+</button>
  </div>
</template>

<style>
  .counter { padding: 20px; }
</style>
`;

    const res = compile(source, { filename: 'Counter.sea' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);

    expect(res.meta.componentName).toBe('Counter');
    expect(res.meta.reactiveBindings).toEqual(['step', 'count', 'double']);
    expect(res.scopeId).toMatch(/^sea-[0-9a-f]{6}$/);
    expect(res.css).toContain(`.counter[data-${res.scopeId}]`);

    expect(res.code).toContain('$$signal(0)');
    expect(res.code).toContain('$$computed(() => count.get() * 2)');
    expect(res.code).toContain('count.update(($v) => $v + (amount))');
    expect(res.code).toContain(`data-${res.scopeId}`);
    expect(res.code).toContain('$$listen(');
    expect(res.code).toContain('"preventDefault":true');

    // Source map v3 validation
    expect(res.map?.version).toBe(3);
    expect(res.map?.sources).toContain('Counter.sea');
    expect(res.map?.mappings.length).toBeGreaterThan(0);
  });

  it('protects shadowed local variables from reactive rewriting', () => {
    const source = `
<script lang="ts">
  let count = state(0);
  function computeShadowed(count: number) {
    const local = count + 1;
    return local;
  }
  const obj = { count };
</script>
<template>
  <p>{count}</p>
</template>
`;
    const res = compile(source, { filename: 'Shadow.sea' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);
    expect(res.code).toContain('const local = count + 1;');
    expect(res.code).toContain('const obj = { count: count.get() };');
  });

  it('performs constant folding, dead-branch pruning, and static subtree hoisting', () => {
    const source = `
<script lang="ts">
  let count = state(0);
</script>
<template>
  <header class="hero">
    <h1>Static Title</h1>
    <p>{1 + 2} items</p>
  </header>
  {#if false}
    <span>Dead branch</span>
  {:else}
    <span>Live fallback</span>
  {/if}
  <main>{count}</main>
</template>
`;
    const res = compile(source, { filename: 'Optimize.sea' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);

    expect(res.meta.staticNodesHoisted).toBeGreaterThanOrEqual(2);
    expect(res.code).toContain('3 items');
    expect(res.code).not.toContain('Dead branch');
    expect(res.code).toContain('Live fallback');
    // Static header should not spawn any $$effect()
    const effectMatches = res.code.match(/\$\$effect\(/g) ?? [];
    expect(effectMatches).toHaveLength(1); // Only `<main>{count}</main>` is reactive!
  });

  it('compiles keyed #each, #if, slots, dynamic components, and error boundaries cleanly', () => {
    const source = `
<script lang="ts">
  import Card from './Card.sea';
  import type { User } from './types';

  let users = state<User[]>([{ id: 1, name: 'Ada' }]);
  let active = state(Card);
  let inputRef = ref<HTMLInputElement>();
</script>
<template>
  <boundary fallback={(err, reset) => err.message}>
    <input ref={inputRef} />
    <component is={active} title="Active" />
    <Card name={users[0]?.name}>
      <span slot="header">Users</span>
      <slot name="empty">No content</slot>
    </Card>
    {#each users as user, i (user.id)}
      <div class:odd={i % 2 === 1}>{user.name}</div>
    {/each}
  </boundary>
</template>
`;
    const res = compile(source, { filename: 'Complex.sea' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);

    expect(res.code).toContain("import Card from './Card.sea';");
    expect(res.code).not.toContain('import type');
    expect(res.code).toContain('$$errorBoundary(');
    expect(res.code).toContain('$$dynamicComponent(');
    expect(res.code).toContain('$$mountComponent(');
    expect(res.code).toContain('$$renderSlot(');
    expect(res.code).toContain('$$eachBlock(');
    expect(res.code).toContain('(user, i) => user.id');
    expect(res.code).toContain('user.get().name');
    expect(res.code).toContain('i.get() % 2 === 1');
  });

  it('emits compile-time diagnostic when attempting to mutate derive or prop bindings', () => {
    const source = `
<script lang="ts">
  let { title }: { title: string } = props();
  let count = state(1);
  const double = derive(() => count * 2);
  double = 10;
  title = 'nope';
</script>
<template><p>{title}: {double}</p></template>
`;
    const res = compile(source, { filename: 'MutateError.sea' });
    expect(res.diagnostics.filter((d) => d.code === 'SEA301')).toHaveLength(2);
  });

  it('strips interface Props without leaking $$props tokens when fields match reactive bindings', () => {
    const source = `
<script lang="ts">
  interface Props {
    title: string;
    count?: number;
  }
  type Helper = { title: string; count: number };
  export interface PublicProps {
    title: string;
  }
  let { title, count = 0 }: Props = props();
  let extra = state(0);
  function read(): number {
    interface LocalOnly {
      extra: number;
    }
    return count + extra;
  }
</script>
<template>
  <h2>{title}: {count} / {read()}</h2>
</template>
`;
    const res = compile(source, { filename: 'Card.sea' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);
    expect(res.code).not.toContain('$$props.title($$props.count');
    expect(res.code).not.toContain('interface Props');
    expect(res.code).not.toContain('interface LocalOnly');
    expect(res.code.match(/extra\.get\(\)/g)).toHaveLength(1);
    expect(res.code).toContain('const extra = $$signal(0);');
    expect(res.code).toContain('return ($$props.count !== undefined ? $$props.count : 0) + extra.get();');
  });

  it('handles hyphenated reactive props, ordered prop spreads, cssMode, global CSS, and dynamic component ref', () => {
    const source = `
<script lang="ts">
  import Child from './Child.sea';
  let label = state('Save');
  let defaults = state({ variant: 'ghost', title: 'Old' });
  let active = state(Child);
  let dynRef = ref<HTMLElement>();
</script>
<template>
  <Child aria-label={label} {...defaults} title="Override" />
  <component is={active} ref={dynRef} />
</template>
<style>
  .btn { color: teal; }
</style>
<style global>
  body { margin: 0; }
</style>
`;
    const injectRes = compile(source, { filename: 'Panel.sea' });
    expect(injectRes.diagnostics).toEqual([]);
    assertValidEsm(injectRes.code);
    expect(injectRes.code).toContain('get "aria-label"() { return label.get(); }');
    expect(injectRes.code).toContain('$$mergeProps({ get "aria-label"() { return label.get(); } }, () => defaults.get(), { "title": "Override" })');
    expect(injectRes.code).toContain('$$dynamicComponent(');
    expect(injectRes.code).toContain('dynRef)');
    expect(injectRes.code).toContain('$$injectStyle(');
    expect(injectRes.css).toContain(`.btn[data-${injectRes.scopeId}]`);
    expect(injectRes.css).toContain('body { margin: 0; }');

    const externalRes = compile(source, { filename: 'Panel.sea', cssMode: 'external' });
    expect(externalRes.diagnostics).toEqual([]);
    assertValidEsm(externalRes.code);
    expect(externalRes.code).not.toContain('$$injectStyle(');
    expect(externalRes.css).toBe(injectRes.css);
  });

  it('hoists exported loader, guard, and meta out of component setup with TypeScript stripped in DOM and SSR', () => {
    const source = `
<script lang="ts">
  interface UserData { id: string; name: string; }
  export const meta = { title: 'User Profile' } as const;
  export const guard = async ({ to }: { to: { params: { id: string } } }): Promise<boolean> => {
    return to.params.id !== 'blocked';
  };
  export async function loader({ params }: { params: { id: string } }): Promise<UserData> {
    return { id: params.id, name: 'Ada' };
  }
  let count = state(1);
</script>
<template>
  <h1>{meta.title}</h1>
  <span>{count}</span>
</template>
`;
    const domRes = compile(source, { filename: 'src/pages/users/[id].sea', target: 'dom' });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);

    const defaultIdx = domRes.code.indexOf('export default function');
    expect(defaultIdx).toBeGreaterThan(-1);
    expect(domRes.code.indexOf('export const meta')).toBeLessThan(defaultIdx);
    expect(domRes.code.indexOf('export const guard')).toBeLessThan(defaultIdx);
    expect(domRes.code.indexOf('export async function loader')).toBeLessThan(defaultIdx);
    expect(domRes.code).not.toContain('as const');
    expect(domRes.code).not.toContain('Promise<UserData>');
    expect(domRes.code).not.toContain('Promise<boolean>');
    expect(domRes.code).toContain('meta.title');

    const ssrRes = compile(source, { filename: 'src/pages/users/[id].sea', target: 'ssr' });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    const ssrDefaultIdx = ssrRes.code.indexOf('export default function');
    expect(ssrRes.code.indexOf('export const meta')).toBeLessThan(ssrDefaultIdx);
    expect(ssrRes.code.indexOf('export const guard')).toBeLessThan(ssrDefaultIdx);
    expect(ssrRes.code.indexOf('export async function loader')).toBeLessThan(ssrDefaultIdx);
  });

  it('compiles reactive {@const} with $$computed and disambiguates sibling {@const} scope collisions in DOM & SSR', () => {
    const source = `
<script lang="ts">
  let count = state(1);
</script>
<template>
  <div>
    {@const x = count * 2}
    <span>{x}</span>
  </div>
  <div>
    {@const x = count * 3}
    <span>{x}</span>
  </div>
</template>
`;
    const dom = compile(source, { filename: 'ConstTest.sea', target: 'dom' });
    expect(dom.diagnostics).toEqual([]);
    assertValidEsm(dom.code);
    expect(dom.code).toContain('const x = $$computed(() => count.get() * 2);');
    expect(dom.code).toContain('const _x_1 = $$computed(() => count.get() * 3);');
    expect(dom.code).toContain('x.get()');
    expect(dom.code).toContain('_x_1.get()');

    const ssr = compile(source, { filename: 'ConstTest.sea', target: 'ssr' });
    expect(ssr.diagnostics).toEqual([]);
    assertValidEsm(ssr.code);
    expect(ssr.code).toContain('const x = $$computed(() => count.get() * 2);');
    expect(ssr.code).toContain('const _x_1 = $$computed(() => count.get() * 3);');
  });

  it('detects transitive reactive helpers in script and wraps template calls in effects', () => {
    const source = `
<script lang="ts">
  let count = state(0);
  function direct() { return count + 1; }
  function indirect() { return direct() * 2; }
  function pure(n: number) { return n * 10; }
</script>
<template>
  <p>{indirect()}</p>
  <span>{pure(5)}</span>
</template>
`;
    const dom = compile(source, { filename: 'Transitive.sea' });
    expect(dom.diagnostics).toEqual([]);
    assertValidEsm(dom.code);
    // indirect() transitively reads count, so it must be reactive and wrapped in an effect
    expect(dom.code).toContain('$$effect(() => $$setText(');
    expect(dom.code).toContain('indirect()');
  });

  it('generates accurate v3 source maps mapping compiled JS lines back to .sea source lines', () => {
    const source = `<script lang="ts">
  let count = state(0);
  function inc() { count++; }
</script>
<template>
  <button onclick={inc}>{count}</button>
</template>`;

    const res = compile(source, { filename: 'SourceMapTest.sea' });
    expect(res.map).not.toBeNull();
    expect(res.map?.version).toBe(3);
    expect(res.map?.sources).toEqual(['SourceMapTest.sea']);
    expect(res.map?.sourcesContent?.[0]).toBe(source);
    expect(res.map?.mappings.length).toBeGreaterThan(0);

    const lines = res.map!.mappings.split(';');
    expect(lines.length).toBeGreaterThan(5);
  });

  it('compiles {#await} full and shorthand forms across DOM and SSR targets', () => {
    const source = `
<script lang="ts">
  let userPromise = state(Promise.resolve({ name: 'Ada' }));
</script>
<template>
  {#await userPromise}
    <p>Loading...</p>
  {:then user}
    <p>Hello {user.name}</p>
  {:catch err}
    <p>Failed: {err.message}</p>
  {/await}

  {#await userPromise then item}
    <span>{item.name}</span>
  {/await}

  {#await userPromise catch failure}
    <span>{failure}</span>
  {/await}
</template>
`;
    const domRes = compile(source, { filename: 'AsyncBlock.sea', target: 'dom' });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('$$awaitBlock(');
    expect(domRes.code).toContain('() => userPromise.get()');
    expect(domRes.code).toContain('pending:');
    expect(domRes.code).toContain('then: (user) =>');
    expect(domRes.code).toContain('catch: (err) =>');
    expect(domRes.code).toContain('then: (item) =>');
    expect(domRes.code).toContain('catch: (failure) =>');

    const ssrRes = compile(source, { filename: 'AsyncBlock.sea', target: 'ssr' });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('$$ssrAwait(');
  });

  it('compiles declarative <boundary>/<Boundary> with inline {:catch}, onerror, and <portal>/<Portal>', () => {
    const source = `
<script lang="ts">
  import CustomCard from './CustomCard.sea';
  let modalOpen = state(true);
  let portalDisabled = state(false);
  function logErr(e: unknown) { console.error(e); }
</script>
<template>
  <Boundary onerror={logErr}>
    <CustomCard />
  {:catch err, retry}
    <div class="err-box">{err.message}</div>
    <button onclick={retry}>Retry</button>
  </Boundary>

  {#if modalOpen}
    <portal target="#modal-root" disabled={portalDisabled}>
      <div class="dialog">Modal Content</div>
    </portal>
  {/if}
</template>
`;
    const domRes = compile(source, { filename: 'BoundaryPortal.sea', target: 'dom' });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('$$errorBoundary(');
    expect(domRes.code).toContain('(err, retry) =>');
    expect(domRes.code).toContain(', logErr)');
    expect(domRes.code).toContain('$$portal(');
    expect(domRes.code).toContain('() => "#modal-root"');
    expect(domRes.code).toContain('() => portalDisabled.get()');
    expect(domRes.code).not.toContain('$$mountComponent(_, Boundary');

    const ssrRes = compile(source, { filename: 'BoundaryPortal.sea', target: 'ssr' });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('$$ssrBoundary(');
    expect(ssrRes.code).toContain('__seaHtml');
    expect(ssrRes.code).toContain('$$ssrPortal(');
  });

  it('compiles built-in and custom transition/in/out/animate directives without triggering shadowed built-in imports', () => {
    const source = `
<script lang="ts">
  let visible = state(true);
  let items = state([{ id: 1, label: 'One' }]);
  function customFade(node: Element, params?: { ms?: number }) {
    return { duration: params?.ms ?? 100 };
  }
</script>
<template>
  {#if visible}
    <div transition:fade={{ duration: 150 }} in:fly={{ y: 20 }} out:scale|local>Box</div>
    <span transition:customFade={{ ms: 80 }}>Custom</span>
  {/if}
  {#each items as item (item.id)}
    <li animate:flip={{ duration: 200 }}>{item.label}</li>
  {/each}
</template>
`;
    const domRes = compile(source, { filename: 'Transitions.sea', target: 'dom' });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('fade as $$fade');
    expect(domRes.code).toContain('fly as $$fly');
    expect(domRes.code).toContain('scale as $$scale');
    expect(domRes.code).toContain('flip as $$flip');
    expect(domRes.code).toContain('$$registerTransition(');
    expect(domRes.code).toContain('"both", $$fade');
    expect(domRes.code).toContain('"in", $$fly');
    expect(domRes.code).toContain('"out", $$scale, undefined, { local: true }');
    expect(domRes.code).toContain('"both", customFade');
    expect(domRes.code).toContain('$$registerAnimate(');
    expect(domRes.code).toContain('$$flip');
  });

  it('compiles two-way bind: directives, component bindable() props, function pairs, and rejects read-only targets', () => {
    const parentSource = `
<script lang="ts">
  import TextInput from './TextInput.sea';
  let value = state('Ada');
  let agree = state(false);
  let form = state({ email: '' });
  let backing = 'raw';
  let divRef = ref<HTMLDivElement>();
  let width = state(0);
</script>
<template>
  <input bind:value />
  <input type="checkbox" bind:checked={agree} />
  <input bind:value={form.email} />
  <input bind:value={() => backing, (v) => (backing = v)} />
  <div bind:this={divRef} bind:clientWidth={width}>Box</div>
  <TextInput bind:value={form.email} />
</template>
`;
    const parentDom = compile(parentSource, { filename: 'ParentBind.sea', target: 'dom' });
    expect(parentDom.diagnostics).toEqual([]);
    assertValidEsm(parentDom.code);
    expect(parentDom.code).toContain('$$bindValue(');
    expect(parentDom.code).toContain('() => value.get(), ($v) => (value.set($v))');
    expect(parentDom.code).toContain('$$bindChecked(');
    expect(parentDom.code).toContain('() => form.get().email, ($v) => (form.get().email = $v)');
    expect(parentDom.code).toContain('() => backing, (v) => (backing = v)');
    expect(parentDom.code).toContain('$$attachRef(');
    expect(parentDom.code).toContain('$$bindSize(');
    expect(parentDom.code).toContain('get "value"() { return form.get().email; }, set "value"($v) { (($v) => (form.get().email = $v))($v); }');

    const parentSsr = compile(parentSource, { filename: 'ParentBind.sea', target: 'ssr' });
    expect(parentSsr.diagnostics).toEqual([]);
    assertValidEsm(parentSsr.code);
    expect(parentSsr.code).toContain('$$ssrAttr("value", value.get())');
    expect(parentSsr.code).toContain('$$ssrAttr("checked", Boolean(agree.get()))');

    const childSource = `
<script lang="ts">
  let { value = bindable<string>(''), label }: { value?: string; label: string } = props();
  function clear() {
    value = '';
  }
</script>
<template>
  <label>{label}<input bind:value /></label>
  <button onclick={clear}>Reset</button>
</template>
`;
    const childDom = compile(childSource, { filename: 'TextInput.sea', target: 'dom' });
    expect(childDom.diagnostics).toEqual([]);
    assertValidEsm(childDom.code);
    expect(childDom.code).toContain('$$bindableProp($$props, "value", () => \'\')');
    expect(childDom.code).toContain('value.set(\'\')');
    expect(childDom.code).toContain('$$bindValue(');

    const childSsr = compile(childSource, { filename: 'TextInput.sea', target: 'ssr' });
    expect(childSsr.diagnostics).toEqual([]);
    assertValidEsm(childSsr.code);
    expect(childSsr.code).toContain('$$bindableProp($$props, "value"');

    const badBind = `
<script lang="ts">
  let { title }: { title: string } = props();
  const doubled = derive(() => title.length * 2);
</script>
<template>
  <input bind:value={title} />
  <input bind:value={doubled} />
</template>
`;
    const badRes = compile(badBind, { filename: 'BadBind.sea', target: 'dom' });
    expect(badRes.diagnostics.filter((d) => d.code === 'SEA301')).toHaveLength(2);
  });

  it('compiles use: actions, directive shorthands, style units/!important, and ergonomic event modifiers', () => {
    const source = `
<script lang="ts">
  let active = state(true);
  let color = state('teal');
  let width = state(240);
  let disabled = state(false);
  function focusOnMount(node: HTMLElement) {
    return { destroy() {} };
  }
  function tooltip(node: HTMLElement, text: string) {
    return { update(_t: string) {}, destroy() {} };
  }
  function submit() {}
</script>
<template>
  <input
    use:focusOnMount
    use:tooltip={color}
    class:active
    style:color|important
    style:width.px={width}
    prop:disabled
    onkeydown|ctrl|enter|prevent={submit}
  />
</template>
`;
    const domRes = compile(source, { filename: 'Ergonomic.sea', target: 'dom' });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('$$useAction(');
    expect(domRes.code).toContain('focusOnMount, undefined');
    expect(domRes.code).toContain('tooltip, () => (color.get())');
    expect(domRes.code).toContain('$$toggleClass(');
    expect(domRes.code).toContain('$$setStyle(');
    expect(domRes.code).toContain('"color", color.get(), true');
    expect(domRes.code).toContain('_sv + "px"');
    expect(domRes.code).toContain('$$setProp(');
    expect(domRes.code).toContain('"ctrl":true');
    expect(domRes.code).toContain('"enter":true');
    expect(domRes.code).toContain('"prevent":true');

    const ssrRes = compile(source, { filename: 'Ergonomic.sea', target: 'ssr' });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('$$ssrClassAttr(');
    expect(ssrRes.code).toContain('$$ssrStyleAttr(');
    expect(ssrRes.code).toContain(', true]');
  });

  it('provides lean @sea/compiler/dom subpath matching compile(target: dom) without SSR or typecheck bloat', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { compileDom } = await import('../src/dom');

    const source = `<script lang="ts">
  let n = state(2);
  const squared = derive(() => n * n);
</script>
<template><p class="val">{squared}</p></template>
<style>.val { color: cyan; }</style>`;

    const domOnly = compileDom(source, { filename: 'LeanDom.sea' });
    const fullDom = compile(source, { filename: 'LeanDom.sea', target: 'dom' });
    expect(domOnly.diagnostics).toEqual([]);
    expect(domOnly.code).toBe(fullDom.code);
    expect(domOnly.css).toBe(fullDom.css);
    expect(domOnly.scopeId).toBe(fullDom.scopeId);

    const domDistPath = path.resolve(__dirname, '../dist/dom.mjs');
    if (fs.existsSync(domDistPath)) {
      const domCode = fs.readFileSync(domDistPath, 'utf8');
      expect(domCode).not.toContain('generateTypecheckModule');
      expect(domCode).not.toContain('generateSsrCode');
    }
  });

  it('emits $$template(..., true) for SVG control blocks regardless of whitespace or sibling count', () => {
    const source = `
<script lang="ts">
  let show = state(true);
  let points = state([{ id: 1, x: 10, y: 20 }]);
  let htmlActive = state(true);
</script>
<template>
  <svg viewBox="0 0 100 100">
    {#if show}
      <circle cx="10" cy="10" r="4" />
      <rect x="20" y="20" width="8" height="8" />
    {/if}
    {#each points as pt (pt.id)}
      <circle cx={pt.x} cy={pt.y} r="2" />
    {/each}
    <foreignObject width="40" height="40">
      {#if htmlActive}
        <span class="label">Overlay</span>
      {/if}
    </foreignObject>
  </svg>
</template>
`;
    const res = compile(source, { filename: 'SvgControl.sea', target: 'dom' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);

    // SVG control fragments must pass `, true` even with whitespace and multiple sibling SVG elements
    expect(res.code).toContain('<circle cx=\\"10\\" cy=\\"10\\" r=\\"4\\"></circle>');
    expect(res.code).toContain('<rect x=\\"20\\" y=\\"20\\" width=\\"8\\" height=\\"8\\"></rect>\\n    ", true)');
    expect(res.code).toContain('<circle r=\\"2\\"></circle>\\n    ", true)');
    // <foreignObject> children stay in HTML namespace (no `, true`)
    expect(res.code).toContain('<span class=\\"label\\">Overlay</span>\\n      ");');
  });

  it('automatically tracks local and imported reactive() store accesses across templates and helpers without derive()', () => {
    const source = `
<script lang="ts">
  import { counterStore } from './store';
  import Child from './Child.sea';
  import { reactive } from '@sea/runtime';

  const localStore = reactive({ label: 'Hi', items: [{ id: 1, text: 'First' }] });

  function getDoubleStoreCount() {
    return counterStore.count * 2;
  }
</script>
<template>
  <div class:active={counterStore.active} style:color={localStore.label}>
    <p>{counterStore.count}</p>
    <p>{getDoubleStoreCount()}</p>
    <input bind:value={counterStore.name} />
    <Child count={counterStore.count} />
    {#if counterStore.active}
      <span>Open</span>
    {/if}
    {#each counterStore.items as item (item.id)}
      <li>{item.text}</li>
    {/each}
    {#each localStore.items as l (l.id)}
      <span>{l.text}</span>
    {/each}
  </div>
</template>
`;
    const res = compile(source, { filename: 'StoreConsumer.sea', target: 'dom' });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);

    expect(res.meta.reactiveBindings).toContain('localStore');
    expect(res.code).toContain('$$effect(() => $$setText(');
    expect(res.code).toContain('counterStore.count');
    expect(res.code).toContain('getDoubleStoreCount()');
    expect(res.code).toContain('$$effect(() => $$toggleClass(');
    expect(res.code).toContain('$$effect(() => $$setStyle(');
    expect(res.code).toContain('get "count"() { return counterStore.count; }');
    expect(res.code).toContain('() => counterStore.name, ($v) => (counterStore.name = $v)');
    expect(res.code).toContain('$$eachBlock(');
  });

  it('supports whitespace: "collapse" via CompileOptions and <template whitespace="collapse"> across DOM & SSR while preserving explicit interpolations', () => {
    const source = `
<script lang="ts">
  let first = state('Ada');
  let last = state('Lovelace');
  let show = state(true);
</script>
<template whitespace="collapse">
  <div class="card">
    <h1>
      Hello
      {first}!
    </h1>
    <p>{first} {last}</p>
    <p>{first}{' '}{last}</p>
    {#if show}
      <span>Active</span>
    {/if}
    <span>Done</span>
  </div>
</template>
`;
    const domRes = compile(source, { filename: 'Collapse.sea', target: 'dom', sourceMaps: false });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('<div class=\\"card\\"><h1>Hello <!>!</h1><p><!> <!></p><p><!> <!></p><!><span>Done</span></div>');

    const ssrRes = compile(source, { filename: 'Collapse.sea', target: 'ssr', sourceMaps: false });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('"<div class=\\"card\\"><h1>Hello "');
    expect(ssrRes.code).toContain('"!</h1><p>"');
    expect(ssrRes.code).not.toContain('\\n    ');

    const overridePreserve = compile(
      `<template whitespace="preserve">\n  <div>\n    <span>Hi</span>\n  </div>\n</template>`,
      { filename: 'PreserveOverride.sea', whitespace: 'collapse', sourceMaps: false }
    );
    expect(overridePreserve.code).toContain('\\n    <span>Hi</span>\\n  ');
  });

  it('trims template indentation whitespace inside <pre> around expression and directive tags while preserving intentional <pre> text spacing', () => {
    const source = `
<script lang="ts">
  let a = state('one');
  let b = state('two');
  let items = state(['x', 'y']);
</script>
<template>
  <pre class="expr-pre">
    {@const upper = a.toUpperCase()}
    {upper}
    {b}
  </pre>
  <pre class="each-pre">
    {#each items as item}
      {item}{'\\n'}
    {/each}
  </pre>
  <pre class="literal-pre">  keep
    exact spacing  </pre>
  <pre class="raw-nl">{a}\n{b}</pre>
</template>
`;
    const domRes = compile(source, { filename: 'PreSmart.sea', target: 'dom', sourceMaps: false });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('<pre class=\\"expr-pre\\"><!><!></pre>');
    expect(domRes.code).toContain('<pre class=\\"each-pre\\"><!></pre>');
    expect(domRes.code).toContain('<pre class=\\"literal-pre\\">  keep\\n    exact spacing  </pre>');
    expect(domRes.code).toContain('<pre class=\\"raw-nl\\"><!>\\n<!></pre>');

    const ssrRes = compile(source, { filename: 'PreSmart.sea', target: 'ssr', sourceMaps: false });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('<pre class=\\"literal-pre\\">  keep\\n    exact spacing  </pre>');
  });

  it('compiles tuple/array and object destructuring with renaming and defaults in {#each} across DOM and SSR', () => {
    const source = `
<script lang="ts">
  let pairs = state<[string, number][]>([['alpha', 10], ['beta', 20]]);
  let users = state([{ id: 1, info: { name: 'Ada', role: 'admin' } }]);
</script>
<template>
  <ul>
    {#each pairs as [key, value], idx (key)}
      <li data-key={key}>{idx}: {key} = {value * 2}</li>
    {/each}
  </ul>
  <div>
    {#each users as { id, info: { name, role = 'member' } }, i (id)}
      <span class="user">{i}: {name} ({role})</span>
    {/each}
  </div>
</template>
`;
    const domRes = compile(source, { filename: 'DestructureEach.sea', target: 'dom', sourceMaps: false });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('([key, value], idx) => key');
    expect(domRes.code).toContain('const key = $$computed(');
    expect(domRes.code).toContain('const value = $$computed(');
    expect(domRes.code).toContain('key.get()');
    expect(domRes.code).toContain('value.get() * 2');
    expect(domRes.code).toContain('const name = $$computed(');
    expect(domRes.code).toContain('const role = $$computed(');
    expect(domRes.code).toContain('name.get()');
    expect(domRes.code).toContain('role.get()');

    const ssrRes = compile(source, { filename: 'DestructureEach.sea', target: 'ssr', sourceMaps: false });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('$$ssrEach(');
    expect(ssrRes.code).toContain('const key = $$computed(');
    expect(ssrRes.code).toContain('const value = $$computed(');
  });

  it('normalizes HTML entities on static text and attributes before escaping without double escaping', () => {
    const source = `
<template>
  <div title="Copyright &copy; 2026 &amp; &quot;Sea&quot;">
    <p>Copyright &copy; 2026 &amp; &lt;Sea Framework&gt; &trade; &mdash; &ndash;</p>
    <span>Price: 100 &#36; or &#x24; and &bull; &hellip;</span>
    <code>&lbrace;literalBraces&rbrace; &#123;code&#125;</code>
    <p>Raw &amp; and unencoded &amp; test</p>
  </div>
</template>
`;
    const domRes = compile(source, { filename: 'Entities.sea', target: 'dom', sourceMaps: false });
    expect(domRes.diagnostics).toEqual([]);
    assertValidEsm(domRes.code);
    expect(domRes.code).toContain('title=\\"Copyright © 2026 &amp; &quot;Sea&quot;\\"');
    expect(domRes.code).toContain('<p>Copyright © 2026 &amp; &lt;Sea Framework&gt; ™ — –</p>');
    expect(domRes.code).toContain('<span>Price: 100 $ or $ and • …</span>');
    expect(domRes.code).toContain('<code>{literalBraces} {code}</code>');
    expect(domRes.code).not.toContain('&amp;copy;');
    expect(domRes.code).not.toContain('&amp;amp;');
    expect(domRes.code).not.toContain('&amp;lt;');

    const ssrRes = compile(source, { filename: 'Entities.sea', target: 'ssr', sourceMaps: false });
    expect(ssrRes.diagnostics).toEqual([]);
    assertValidEsm(ssrRes.code);
    expect(ssrRes.code).toContain('Copyright © 2026 &amp; &quot;Sea&quot;');
    expect(ssrRes.code).toContain('Copyright © 2026 &amp; &lt;Sea Framework&gt; ™ — –');
    expect(ssrRes.code).not.toContain('&amp;copy;');
  });

  it('emits component, template, and attribute dev metadata in dev: true mode and omits it in production mode', () => {
    const source = `
<script lang="ts">
  let query = state('');
  let active = state(false);
  function submit() {}
</script>
<template>
  <form onsubmit={submit}>
    <input class={active ? 'on' : 'off'} bind:value={query} />
  </form>
</template>
`;
    const devRes = compile(source, { filename: 'SearchForm.sea', target: 'dom', dev: true, sourceMaps: false });
    expect(devRes.diagnostics).toEqual([]);
    assertValidEsm(devRes.code);
    expect(devRes.code).toContain('"SearchForm"');
    expect(devRes.code).toContain('<form onsubmit={submit}>');
    expect(devRes.code).toContain("<input class={active ? 'on' : 'off'} bind:value={query} />");
    expect(devRes.code).toContain('"attribute":"on:submit"');
    expect(devRes.code).toContain('"attribute":"class"');
    expect(devRes.code).toContain('"attribute":"bind:value"');

    const prodRes = compile(source, { filename: 'SearchForm.sea', target: 'dom', dev: false, sourceMaps: false });
    expect(prodRes.diagnostics).toEqual([]);
    assertValidEsm(prodRes.code);
    expect(prodRes.code).not.toContain('"attribute":"bind:value"');
    expect(prodRes.code).not.toContain('<form onsubmit={submit}>');
  });

  it('tracks spring(), tweened(), and zero-argument .get() store reads inside $$effect blocks', () => {
    const source = `
<script lang="ts">
  import { spring, tweened } from '@sea/motion';
  const scale = spring(1);
  const progress = tweened(0);
  const custom = createMotionStore();
  function readCustomScale() {
    return custom.get() * 100;
  }
</script>
<template>
  <div style="transform: scale({scale.get()})">{progress.get().toFixed(2)}</div>
  <span>{readCustomScale()}</span>
</template>
`;
    const res = compile(source, { filename: 'MotionStore.sea', target: 'dom', sourceMaps: false });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);
    expect(res.meta.reactiveBindings).toContain('scale');
    expect(res.meta.reactiveBindings).toContain('progress');
    expect(res.code).toContain('$$effect(() => $$setAttr(');
    expect(res.code).toContain('scale.get()');
    expect(res.code).toContain('$$effect(() => $$setText(');
    expect(res.code).toContain('progress.get().toFixed(2)');
    expect(res.code).toContain('readCustomScale()');
  });

  it('tracks aliased and namespace-created reactive stores and emits diagnostics SEA302/SEA303/SEA304 for invalid macro usage', () => {
    const validAliasSource = `
<script lang="ts">
  import * as motion from '@sea/motion';
  const s1 = motion.spring(1);
  const s1Alias = s1;
</script>
<template><p>{s1Alias.get()}</p></template>
`;
    const validRes = compile(validAliasSource, { filename: 'AliasStore.sea', target: 'dom', sourceMaps: false });
    expect(validRes.diagnostics).toEqual([]);
    expect(validRes.meta.reactiveBindings).toContain('s1');
    expect(validRes.meta.reactiveBindings).toContain('s1Alias');
    expect(validRes.code).toContain('$$effect(() => $$setText(');

    const badMacroSource = `
<script lang="ts">
  let { a } = state({ a: 1 });
  let { x } = reactive({ x: 2 });
  function makeInner() {
    let nested = state(0);
    return nested;
  }
</script>
<template><p>{x}</p></template>
`;
    const badRes = compile(badMacroSource, { filename: 'BadMacros.sea', target: 'dom', sourceMaps: false });
    expect(badRes.diagnostics.some((d) => d.code === 'SEA302' && d.severity === 'error')).toBe(true);
    expect(badRes.diagnostics.some((d) => d.code === 'SEA303' && d.severity === 'warning')).toBe(true);
    expect(badRes.diagnostics.some((d) => d.code === 'SEA304' && d.severity === 'error')).toBe(true);
  });

  it('preserves deep reactivity via $$reactive() when reassigning state() arrays or objects', () => {
    const source = `
<script lang="ts">
  let items = state([{ id: 1, done: false }]);
  let draft = state('');
  function add(title: string) {
    items = [...items, { id: 2, done: false }];
    draft = '';
  }
</script>
<template>
  <ul>
    {#each items as item (item.id)}
      <li class:done={item.done}>{item.id}</li>
    {/each}
  </ul>
</template>
`;
    const res = compile(source, { filename: 'ReassignReactive.sea', target: 'dom', sourceMaps: false });
    expect(res.diagnostics).toEqual([]);
    assertValidEsm(res.code);
    expect(res.code).toContain('items.set($$reactive([...items.get(), { id: 2, done: false }]))');
    expect(res.code).toContain("draft.set('')");
  });
});

