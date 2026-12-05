// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@sea/compiler';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { mount, onMount, unmount } from '@sea/runtime';
import type { ComponentFn } from '@sea/dom';

/**
 * Evaluates compiled ESM component code produced by `@sea/compiler` against the real
 * `@sea/reactivity` and `@sea/dom` modules (plus optional extra component dependencies).
 */
function loadCompiledComponent<P extends Record<string, unknown> = Record<string, unknown>>(
  sfcSource: string,
  filename: string,
  deps: Record<string, unknown> = {}
): ComponentFn<P> {
  const { code, diagnostics } = compile(sfcSource, { filename, sourceMaps: false });
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw new Error(`Compilation errors: ${errors.map((e) => e.message).join('; ')}`);
  }

  // Transform static ES imports & export default into a module factory bound to real packages
  const paramNames: string[] = [];
  const paramValues: unknown[] = [];

  let body = code
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*'@sea\/reactivity';\n?/g,
      (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          const local = (alias ?? imported)!.trim();
          paramNames.push(local);
          paramValues.push((SeaReactivity as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      }
    )
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*'@sea\/dom';\n?/g,
      (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          const local = (alias ?? imported)!.trim();
          paramNames.push(local);
          paramValues.push((SeaDom as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      }
    )
    .replace(
      /import\s+([a-zA-Z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];\n?/g,
      (_m, local: string, spec: string) => {
        paramNames.push(local);
        paramValues.push(deps[spec]);
        return '';
      }
    )
    .replace(/export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/, 'return function $1');

  const factory = new Function(...paramNames, body);
  return factory(...paramValues) as ComponentFn<P>;
}

describe('@sea/runtime compiler-to-DOM integration', () => {
  it('mounts a compiled counter .sea component and updates fine-grained DOM nodes on click', () => {
    const Counter = loadCompiledComponent(
      `
<script lang="ts">
  interface Props {
    initial?: number;
  }
  let { initial = 0 }: Props = props();
  let count = state(initial);
  const double = derive(() => count * 2);

  function inc() {
    count++;
  }
</script>

<template>
  <div class="counter" class:high={count >= 10}>
    <h1>{count}</h1>
    <p>Double: {double}</p>
    <button onclick|preventDefault={inc}>+</button>
  </div>
</template>

<style>
  .counter { padding: 12px; }
</style>
`,
      'Counter.sea'
    );

    const root = document.createElement('div');
    const app = mount(Counter, root, { initial: 8 });

    const h1 = root.querySelector('h1')!;
    const p = root.querySelector('p')!;
    const div = root.querySelector('.counter')!;
    const btn = root.querySelector('button')!;

    expect(h1.textContent).toBe('8');
    expect(p.textContent).toBe('Double: 16');
    expect(div.classList.contains('high')).toBe(false);
    // Scoped CSS attribute baked directly at compile time
    expect(Array.from(div.attributes).some((a) => a.name.startsWith('data-sea-'))).toBe(true);

    btn.click();
    btn.click();
    SeaReactivity.flushSync();

    // Exact same h1 DOM element updated in-place!
    expect(root.querySelector('h1')).toBe(h1);
    expect(h1.textContent).toBe('10');
    expect(p.textContent).toBe('Double: 20');
    expect(div.classList.contains('high')).toBe(true);

    unmount(app);
    expect(root.innerHTML).toBe('');
  });

  it('composes compiled components with reactive props, slots, context, and conditional branches', () => {
    const Card = loadCompiledComponent(
      `
<script lang="ts">
  interface Props {
    title: string;
    count?: number;
  }
  let { title, count = 0 }: Props = props();
  const theme = context('theme', 'light');
  const currentTheme = theme.inject();
</script>
<template>
  <article data-theme={currentTheme}>
    <header><slot name="header">Default Header</slot></header>
    <h2>{title}: {count}</h2>
    <main><slot /></main>
  </article>
</template>
`,
      'Card.sea'
    );

    const App = loadCompiledComponent(
      `
<script lang="ts">
  import Card from './Card.sea';
  const theme = context('theme', 'light');
  theme.provide('midnight');

  let title = state('Score');
  let n = state(1);
  let visible = state(true);
</script>
<template>
  <button id="toggle" onclick={() => { visible = !visible; }}>Toggle</button>
  <button id="bump" onclick={() => { n++; title = 'Updated'; }}>Bump</button>
  {#if visible}
    <Card title={title} count={n}>
      <strong slot="header">Leaderboard</strong>
      <span>Body content</span>
    </Card>
  {:else}
    <p class="hidden-msg">Hidden</p>
  {/if}
</template>
`,
      'App.sea',
      { './Card.sea': Card }
    );

    const container = document.createElement('div');
    const app = mount(App, container);

    expect(container.querySelector('article')?.getAttribute('data-theme')).toBe('midnight');
    expect(container.querySelector('header')?.textContent).toBe('Leaderboard');
    expect(container.querySelector('h2')?.textContent).toBe('Score: 1');
    expect(container.querySelector('main')?.textContent).toBe('Body content');

    (container.querySelector('#bump') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('h2')?.textContent).toBe('Updated: 2');

    (container.querySelector('#toggle') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('article')).toBeNull();
    expect(container.querySelector('.hidden-msg')?.textContent).toBe('Hidden');

    (container.querySelector('#toggle') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('h2')?.textContent).toBe('Updated: 2');

    app.unmount();
    expect(container.innerHTML).toBe('');
  });

  it('reconciles keyed #each lists in compiled .sea components preserving row DOM identity', () => {
    const ListApp = loadCompiledComponent(
      `
<script lang="ts">
  let items = state([
    { id: 1, name: 'One' },
    { id: 2, name: 'Two' },
    { id: 3, name: 'Three' }
  ]);
  function reverse() {
    items = [...items].reverse();
  }
  function renameFirst() {
    items[0].name = 'Renamed';
  }
</script>
<template>
  <button id="rev" onclick={reverse}>Reverse</button>
  <button id="ren" onclick={renameFirst}>Rename</button>
  <ul>
    {#each items as item, idx (item.id)}
      <li data-id={item.id}>{idx}-{item.name}</li>
    {/each}
  </ul>
</template>
`,
      'ListApp.sea'
    );

    const host = document.createElement('div');
    const app = mount(ListApp, host);

    const [li1, li2, li3] = Array.from(host.querySelectorAll('li'));
    expect(li1?.textContent).toBe('0-One');
    expect(li2?.textContent).toBe('1-Two');
    expect(li3?.textContent).toBe('2-Three');

    // Fine-grained nested property mutation on reactive proxy array item
    (host.querySelector('#ren') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(li1?.textContent).toBe('0-Renamed');

    // Reorder via immutable array spread reverse -> DOM nodes preserved!
    (host.querySelector('#rev') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    const afterRev = Array.from(host.querySelectorAll('li'));
    expect(afterRev[0]).toBe(li3);
    expect(afterRev[1]).toBe(li2);
    expect(afterRev[2]).toBe(li1);
    expect(afterRev.map((el) => el.textContent)).toEqual(['0-Three', '1-Two', '2-Renamed']);

    app.unmount();
    expect(host.innerHTML).toBe('');
  });

  it('runs onMount after DOM attachment and disposes cleanup on unmount', () => {
    const mountedSpy = vi.fn();
    const cleanupSpy = vi.fn();

    const Comp = () => {
      const el = document.createElement('div');
      onMount(() => {
        mountedSpy(el.isConnected);
        return cleanupSpy;
      });
      return el;
    };

    document.body.innerHTML = '<div id="app"></div>';
    const app = mount(Comp, '#app');
    expect(mountedSpy).toHaveBeenCalledWith(true);
    expect(cleanupSpy).not.toHaveBeenCalled();

    app.unmount();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('#app')?.innerHTML).toBe('');
  });

  it('forwards reactive props, defaults, renamed props, and {...rest} spreads across compiled .sea components', () => {
    const ActionButton = loadCompiledComponent(
      `
<script lang="ts">
  interface Props {
    label?: string;
    tone: string;
    [key: string]: unknown;
  }
  let { label = 'Default', tone: variant, ...rest }: Props = props();
</script>
<template>
  <button data-variant={variant} {...rest}>{label}</button>
</template>
`,
      'ActionButton.sea'
    );

    const Toolbar = loadCompiledComponent(
      `
<script lang="ts">
  import ActionButton from './ActionButton.sea';
  let busy = state(false);
  let extra = state<Record<string, unknown>>({ 'data-role': 'save', title: 'Initial' });
  let clicks = state(0);
</script>
<template>
  <button id="toggle-busy" onclick={() => { busy = !busy; }}>Busy</button>
  <button id="update-extra" onclick={() => { extra = { 'data-role': 'submit', title: 'Updated' }; }}>Extra</button>
  <ActionButton
    tone="primary"
    aria-label={busy ? 'Saving' : 'Ready'}
    disabled={busy}
    {...extra}
    label={busy ? 'Wait...' : 'Save'}
    onclick={() => { clicks++; }}
  />
  <span id="clicks">{clicks}</span>
</template>
`,
      'Toolbar.sea',
      { './ActionButton.sea': ActionButton }
    );

    const root = document.createElement('div');
    const app = mount(Toolbar, root);

    const actionBtn = root.querySelector('button[data-variant="primary"]') as HTMLButtonElement;
    expect(actionBtn).not.toBeNull();
    expect(actionBtn.textContent).toBe('Save');
    expect(actionBtn.getAttribute('aria-label')).toBe('Ready');
    expect(actionBtn.getAttribute('data-role')).toBe('save');
    expect(actionBtn.getAttribute('title')).toBe('Initial');
    expect(actionBtn.disabled).toBe(false);

    actionBtn.click();
    SeaReactivity.flushSync();
    expect(root.querySelector('#clicks')?.textContent).toBe('1');

    (root.querySelector('#toggle-busy') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(actionBtn.textContent).toBe('Wait...');
    expect(actionBtn.getAttribute('aria-label')).toBe('Saving');
    expect(actionBtn.disabled).toBe(true);

    (root.querySelector('#update-extra') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(actionBtn.getAttribute('data-role')).toBe('submit');
    expect(actionBtn.getAttribute('title')).toBe('Updated');

    app.unmount();
  });

  it('injects deduplicated scoped & global CSS and supports ref, <component is>, conditional <slot>, and <boundary> recovery in compiled .sea files', () => {
    document.head.innerHTML = '';

    const PanelA = loadCompiledComponent(
      `
<script lang="ts">
  let { open = true }: { open?: boolean } = props();
</script>
<template>
  <section class="panel-a">
    {#if open}
      <slot>FallbackA</slot>
    {/if}
  </section>
</template>
<style>
  .panel-a { border: 1px solid teal; }
</style>
<style global>
  .sea-global-marker { font-weight: 700; }
</style>
`,
      'PanelA.sea'
    );

    const BuggyPanel = loadCompiledComponent(
      `
<script lang="ts">
  let { fail = false }: { fail?: boolean } = props();
  let status = derive(() => {
    if (fail) throw new Error('PanelCrash');
    return 'Stable';
  });
</script>
<template>
  <div class="buggy">{status}</div>
</template>
`,
      'BuggyPanel.sea'
    );

    const Host = loadCompiledComponent(
      `
<script lang="ts">
  import PanelA from './PanelA.sea';
  import BuggyPanel from './BuggyPanel.sea';

  let useBuggy = state(false);
  let shouldCrash = state(false);
  let slotOpen = state(true);
  let slotCount = state(1);
  let panelRef = ref<HTMLElement>();
  let renderedTag = state('');

  function inspectRef() {
    renderedTag = panelRef.current ? panelRef.current.tagName : 'NONE';
  }
</script>
<template>
  <div class="host">
    <button id="inspect" onclick={inspectRef}>Inspect</button>
    <button id="toggle-slot" onclick={() => { slotOpen = !slotOpen; }}>ToggleSlot</button>
    <button id="inc-slot" onclick={() => { slotCount++; }}>IncSlot</button>
    <button id="swap" onclick={() => { useBuggy = !useBuggy; }}>Swap</button>
    <button id="crash" onclick={() => { shouldCrash = true; }}>Crash</button>

    <boundary fallback={(err, reset) => {
      const box = document.createElement('div');
      box.className = 'err-fallback';
      const msg = document.createTextNode('ERR:' + err.message);
      const btn = document.createElement('button');
      btn.id = 'recover';
      btn.textContent = 'Reset';
      btn.onclick = () => { shouldCrash = false; reset(); };
      box.append(msg, btn);
      return box;
    }}>
      <component
        is={useBuggy ? BuggyPanel : PanelA}
        ref={panelRef}
        open={slotOpen}
        fail={shouldCrash}
      >
        <span class="slotted">Count:{slotCount}</span>
      </component>
    </boundary>
    <output id="ref-tag">{renderedTag}</output>
  </div>
</template>
<style>
  .host { padding: 8px; }
</style>
`,
      'Host.sea',
      { './PanelA.sea': PanelA, './BuggyPanel.sea': BuggyPanel }
    );

    const container = document.createElement('div');
    const app = mount(Host, container);

    // Check scoped & global CSS injected cleanly into document.head
    const styles = Array.from(document.head.querySelectorAll('style[data-sea-style]'));
    expect(styles.length).toBe(2);
    const combinedCss = styles.map((s) => s.textContent ?? '').join('\n');
    expect(combinedCss).toMatch(/\.panel-a\[data-sea-[0-9a-f]{6}\]/);
    expect(combinedCss).toContain('.sea-global-marker { font-weight: 700; }');

    // Check ref attached to PanelA's root <section> element
    (container.querySelector('#inspect') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('#ref-tag')?.textContent).toBe('SECTION');
    expect(container.querySelector('.slotted')?.textContent).toBe('Count:1');

    // Update slotted reactive content, then toggle slot closed -> cleaned -> reopened
    (container.querySelector('#inc-slot') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('.slotted')?.textContent).toBe('Count:2');

    (container.querySelector('#toggle-slot') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('.slotted')).toBeNull();

    (container.querySelector('#toggle-slot') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('.slotted')?.textContent).toBe('Count:2');

    // Swap dynamic component to BuggyPanel and verify ref switches to DIV
    (container.querySelector('#swap') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    (container.querySelector('#inspect') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('#ref-tag')?.textContent).toBe('DIV');
    expect(container.querySelector('.buggy')?.textContent).toBe('Stable');

    // Trigger reactive crash inside BuggyPanel -> caught by <boundary> -> recover via reset()
    (container.querySelector('#crash') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('.err-fallback')?.textContent).toContain('ERR:PanelCrash');

    (container.querySelector('#recover') as HTMLButtonElement).click();
    SeaReactivity.flushSync();
    expect(container.querySelector('.buggy')?.textContent).toBe('Stable');

    app.unmount();
    expect(container.innerHTML).toBe('');
  });
});
