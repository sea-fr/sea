// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { compile } from '@sea/compiler';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { flushSync, mount } from '@sea/runtime';

function instantiateSfc(
  source: string,
  filename: string,
  externalBindings: Record<string, unknown> = {}
) {
  const compiled = compile(source, { filename, target: 'dom', sourceMaps: false });
  expect(compiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

  const bodyLines: string[] = [];
  for (const line of compiled.code.split('\n')) {
    if (line.startsWith('import ') && line.includes('@sea/reactivity')) {
      const m = /^import\s+\{([^}]+)\}\s+from\s+['"]@sea\/reactivity['"];?$/.exec(line);
      if (m) {
        for (const spec of m[1]!.split(',')) {
          const [orig, alias] = spec.trim().split(/\s+as\s+/);
          if (orig && alias) bodyLines.push(`const ${alias} = SeaReactivity.${orig};`);
        }
      }
      continue;
    }
    if (line.startsWith('import ') && line.includes('@sea/dom')) {
      const m = /^import\s+\{([^}]+)\}\s+from\s+['"]@sea\/dom['"];?$/.exec(line);
      if (m) {
        for (const spec of m[1]!.split(',')) {
          const [orig, alias] = spec.trim().split(/\s+as\s+/);
          if (orig && alias) bodyLines.push(`const ${alias} = SeaDom.${orig};`);
        }
      }
      continue;
    }
    if (line.startsWith('import ')) continue;
    bodyLines.push(line);
  }

  const transformed = bodyLines
    .join('\n')
    .replace(/export\s+default\s+function\s+([a-zA-Z0-9_$]+)/, 'return function $1');

  const argNames = ['SeaReactivity', 'SeaDom', ...Object.keys(externalBindings)];
  const argVals = [SeaReactivity, SeaDom, ...Object.values(externalBindings)];
  const factory = new Function(...argNames, transformed);
  return factory(...argVals);
}

describe('Compiler + DOM runtime: SVG namespace inheritance & external reactive() stores', () => {
  it('mounts real SVG elements inside {#if}/{#each} with SVG namespaceURI and HTML namespaceURI inside <foreignObject>', () => {
    const source = `
<script lang="ts">
  let show = state(true);
  let points = state([{ id: 1, cx: 10 }, { id: 2, cx: 30 }]);
  let showHtml = state(true);
</script>
<template>
  <svg viewBox="0 0 100 100">
    {#if show}
      <circle cx="5" cy="5" r="3" />
      <rect x="10" y="10" width="8" height="8" />
    {/if}
    {#each points as pt (pt.id)}
      <circle class="pt" cx={pt.cx} cy="50" r="4" />
    {/each}
    <foreignObject width="60" height="40">
      {#if showHtml}
        <div class="fo-box">Inside SVG</div>
      {/if}
    </foreignObject>
  </svg>
</template>
`;
    const Comp = instantiateSfc(source, 'SvgRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    const svg = host.querySelector('svg');
    expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg');

    const circles = host.querySelectorAll('circle');
    expect(circles).toHaveLength(3);
    for (const c of circles) {
      expect(c.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }

    const rect = host.querySelector('rect');
    expect(rect?.namespaceURI).toBe('http://www.w3.org/2000/svg');

    const foBox = host.querySelector('.fo-box');
    expect(foBox?.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(foBox?.textContent).toBe('Inside SVG');

    app.unmount();
    host.remove();
  });

  it('reactively updates DOM when mutating external imported reactive() store properties and arrays without derive()', () => {
    const store = SeaReactivity.reactive({
      count: 1,
      active: false,
      title: 'Initial',
      items: [
        { id: 1, label: 'Alpha' },
        { id: 2, label: 'Beta' },
      ],
    });

    const childSource = `
<script lang="ts">
  let { total } = props();
</script>
<template>
  <span class="child-total">{total}</span>
</template>
`;
    const ChildComp = instantiateSfc(childSource, 'ChildStore.sea');

    const parentSource = `
<script lang="ts">
  import { store } from './store';
  import ChildStore from './ChildStore.sea';
</script>
<template>
  <div class="wrap" class:on={store.active}>
    <p class="count">{store.count}</p>
    <input class="title-input" bind:value={store.title} />
    <ChildStore total={store.count * 10} />
    {#if store.active}
      <span class="badge">Active</span>
    {/if}
    <ul class="list">
      {#each store.items as item (item.id)}
        <li>{item.label}</li>
      {/each}
    </ul>
  </div>
</template>
`;
    const ParentComp = instantiateSfc(parentSource, 'ParentStore.sea', {
      store,
      ChildStore: ChildComp,
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(ParentComp, host);

    expect(host.querySelector('.count')?.textContent).toBe('1');
    expect(host.querySelector('.child-total')?.textContent).toBe('10');
    expect(host.querySelector('.badge')).toBeNull();
    expect(host.querySelector('.wrap')?.classList.contains('on')).toBe(false);
    expect(Array.from(host.querySelectorAll('.list li')).map((n) => n.textContent)).toEqual([
      'Alpha',
      'Beta',
    ]);

    // Mutate external reactive() store properties & push to array
    flushSync(() => {
      store.count = 4;
      store.active = true;
      store.items.push({ id: 3, label: 'Gamma' });
    });

    expect(host.querySelector('.count')?.textContent).toBe('4');
    expect(host.querySelector('.child-total')?.textContent).toBe('40');
    expect(host.querySelector('.badge')?.textContent).toBe('Active');
    expect(host.querySelector('.wrap')?.classList.contains('on')).toBe(true);
    expect(Array.from(host.querySelectorAll('.list li')).map((n) => n.textContent)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);

    // Reverse and splice store array
    flushSync(() => {
      store.items.reverse();
      store.items.splice(1, 1);
    });
    expect(Array.from(host.querySelectorAll('.list li')).map((n) => n.textContent)).toEqual([
      'Gamma',
      'Alpha',
    ]);

    // Two-way bind:value={store.title} updates external store
    const input = host.querySelector('.title-input') as HTMLInputElement;
    expect(input.value).toBe('Initial');
    input.value = 'Updated Title';
    input.dispatchEvent(new Event('input'));
    expect(store.title).toBe('Updated Title');

    app.unmount();
    host.remove();
  });

  it('serializes boolean aria-* attributes as explicit "true" / "false" in compiled DOM and SSR templates', () => {
    const source = `
<script lang="ts">
  let open = state(false);
</script>
<template>
  <div>
    <button aria-expanded={open} aria-hidden={!open} onclick={() => { open = !open; }}>Toggle</button>
    <span aria-busy>Busy</span>
  </div>
</template>
`;
    const ssrCompiled = compile(source, { filename: 'AriaSsr.sea', target: 'ssr', sourceMaps: false });
    expect(ssrCompiled.code).toContain('aria-busy=\\"true\\"');

    const Comp = instantiateSfc(source, 'AriaRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    const btn = host.querySelector('button')!;
    const span = host.querySelector('span')!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-hidden')).toBe('true');
    expect(span.getAttribute('aria-busy')).toBe('true');

    btn.click();
    flushSync();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(btn.getAttribute('aria-hidden')).toBe('false');

    app.unmount();
    host.remove();
  });

  it('normalizes text nodes around {@const} directives in {#each} and elements so setAttr/listeners target elements 1:1 without crash', () => {
    const source = `
<script lang="ts">
  let items = state([{ id: 1, name: 'First' }, { id: 2, name: 'Second' }]);
  let activeId = state(2);
</script>
<template>
  <div class="container">
    {#each items as item (item.id)}
      {@const isActive = item.id === activeId}
      <button
        class="item-btn"
        class:active={isActive}
        data-id={item.id}
        aria-selected={isActive}
        on:click={() => { activeId = item.id; }}
      >
        <span>{item.name}</span>
      </button>
    {/each}
  </div>
</template>
`;
    const Comp = instantiateSfc(source, 'EachConstRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    const buttons = host.querySelectorAll('button');
    expect(buttons.length).toBe(2);

    const btn1 = buttons[0]!;
    const btn2 = buttons[1]!;

    expect(btn1.getAttribute('class')).toBe('item-btn');
    expect(btn1.getAttribute('data-id')).toBe('1');
    expect(btn1.getAttribute('aria-selected')).toBe('false');

    expect(btn2.getAttribute('class')).toContain('item-btn');
    expect(btn2.getAttribute('class')).toContain('active');
    expect(btn2.getAttribute('data-id')).toBe('2');
    expect(btn2.getAttribute('aria-selected')).toBe('true');

    // Click btn1 to trigger reactive updates on both buttons
    btn1.click();
    flushSync();

    expect(btn1.getAttribute('class')).toContain('active');
    expect(btn1.getAttribute('aria-selected')).toBe('true');
    expect(btn2.getAttribute('class')).toBe('item-btn');
    expect(btn2.getAttribute('aria-selected')).toBe('false');

    app.unmount();
    host.remove();
  });

  it('handles multiple {@const} tags surrounded by whitespace at element root without off-by-one DOM traversal', () => {
    const source = `
<script lang="ts">
  let count = state(5);
</script>
<template>
  <div class="box">
    {@const doubled = count * 2}
    {@const label = 'Total: ' + doubled}
    <p class="summary" title={label}>{label}</p>
    <button on:click={() => { count = 10; }}>Update</button>
  </div>
</template>
`;
    const Comp = instantiateSfc(source, 'MultipleConstRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    const p = host.querySelector('p')!;
    expect(p).not.toBeNull();
    expect(p.getAttribute('class')).toBe('summary');
    expect(p.getAttribute('title')).toBe('Total: 10');
    expect(p.textContent).toBe('Total: 10');

    const btn = host.querySelector('button')!;
    btn.click();
    flushSync();

    expect(p.getAttribute('title')).toBe('Total: 20');
    expect(p.textContent).toBe('Total: 20');

    app.unmount();
    host.remove();
  });

  it('trims template indentation whitespace inside <pre> around directives/expressions and collapses layout whitespace at runtime', () => {
    const source = `
<script lang="ts">
  let lines = state(['alpha', 'beta']);
  let title = state('Code');
</script>
<template whitespace="collapse">
  <section class="panel">
    <h2>
      {title}
      Block
    </h2>
    <pre class="code-out">
      {@const prefix = '> '}
      {#each lines as line}
        {prefix}{line}{'\\n'}
      {/each}
    </pre>
    <pre class="inline-space">{title}  {lines[0]}</pre>
    <button on:click={() => { lines = ['one', 'two', 'three']; }}>Update</button>
  </section>
</template>
`;
    const Comp = instantiateSfc(source, 'PreWhitespaceRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    expect(host.querySelector('h2')?.textContent).toBe('Code Block');
    expect(host.querySelector('.code-out')?.textContent).toBe('> alpha\n> beta\n');
    expect(host.querySelector('.inline-space')?.textContent).toBe('Code  alpha');

    host.querySelector('button')!.click();
    flushSync();
    expect(host.querySelector('.code-out')?.textContent).toBe('> one\n> two\n> three\n');
    expect(host.querySelector('.inline-space')?.textContent).toBe('Code  one');

    app.unmount();
    host.remove();
  });

  it('reactively renders and updates tuple and object destructuring in {#each} with normalized HTML entities at runtime', () => {
    const source = `
<script lang="ts">
  let entries = state<[string, number][]>([['apples', 3], ['bananas', 5]]);
  let users = state([{ id: 'u1', details: { name: 'Ada', tier: 'gold' } }]);
</script>
<template>
  <div class="shop">
    <p class="tagline">Fresh &amp; Organic &copy; 2026 &mdash; &lt;Best Quality&gt;</p>
    <ul class="entries">
      {#each entries as [item, count], idx (item)}
        <li data-item={item}>{idx + 1}. {item}: {count * 2}</li>
      {/each}
    </ul>
    <div class="user-card">
      {#each users as { id, details: { name, tier = 'free' } } (id)}
        <span class="user-name">{name}</span>
        <span class="user-tier">{tier}</span>
      {/each}
    </div>
    <button on:click={() => {
      entries = [['cherries', 8], ['dates', 12]];
      users = [{ id: 'u1', details: { name: 'Grace', tier: 'platinum' } }];
    }}>Change</button>
  </div>
</template>
`;
    const Comp = instantiateSfc(source, 'DestructureRuntime.sea');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Comp, host);

    expect(host.querySelector('.tagline')?.textContent).toBe('Fresh & Organic © 2026 — <Best Quality>');
    const lis = host.querySelectorAll('.entries li');
    expect(lis.length).toBe(2);
    expect(lis[0]!.textContent).toBe('1. apples: 6');
    expect(lis[1]!.textContent).toBe('2. bananas: 10');
    expect(host.querySelector('.user-name')?.textContent).toBe('Ada');
    expect(host.querySelector('.user-tier')?.textContent).toBe('gold');

    host.querySelector('button')!.click();
    flushSync();

    const updatedLis = host.querySelectorAll('.entries li');
    expect(updatedLis.length).toBe(2);
    expect(updatedLis[0]!.textContent).toBe('1. cherries: 16');
    expect(updatedLis[1]!.textContent).toBe('2. dates: 24');
    expect(host.querySelector('.user-name')?.textContent).toBe('Grace');
    expect(host.querySelector('.user-tier')?.textContent).toBe('platinum');

    app.unmount();
    host.remove();
  });
});
