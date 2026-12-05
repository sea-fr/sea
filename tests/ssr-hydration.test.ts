// @vitest-environment happy-dom
import path from 'node:path';
import esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import { compile } from '@sea/compiler';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { flushSync } from '@sea/reactivity';
import { hydrate, mount } from '@sea/runtime';
import * as SeaServer from '@sea/server';
import { renderToString } from '@sea/server';
import type { ComponentFn } from '@sea/dom';
import type { SsrComponent } from '@sea/server';

function evalCompiledModule<T>(
  code: string,
  extraDeps: Record<string, unknown> = {}
): T {
  const paramNames: string[] = [];
  const paramValues: unknown[] = [];

  const nsMap: Record<string, Record<string, unknown>> = {
    '@sea/reactivity': SeaReactivity as unknown as Record<string, unknown>,
    '@sea/dom': SeaDom as unknown as Record<string, unknown>,
    '@sea/server': SeaServer as unknown as Record<string, unknown>,
  };

  let body = code.replace(
    /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];\n?/g,
    (_m, specs: string, source: string) => {
      const mod = nsMap[source];
      if (mod) {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          const local = (alias ?? imported)!.trim();
          paramNames.push(local);
          paramValues.push(mod[imported!.trim()]);
        }
        return '';
      }
      throw new Error(`Unexpected import "${source}" in test evaluator`);
    }
  );

  for (const [k, v] of Object.entries(extraDeps)) {
    paramNames.push(k);
    paramValues.push(v);
  }

  body = body
    .replace(/import\s+([a-zA-Z_$][\w$]*)\s+from\s+['"][^'"]+['"];\n?/g, '')
    .replace(/export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/, 'return function $1');

  const factory = new Function(...paramNames, body);
  return factory(...paramValues) as T;
}

describe('Phase 7: SSR compilation, marker-based hydration node reuse & tree-shaking', () => {
  it('reuses existing SSR DOM nodes identically during client hydrate() and preserves reactivity', () => {
    const badgeSfc = `
<script lang="ts">
  let { text }: { text: string } = props();
</script>
<template>
  <span class="badge"><slot name="prefix">*</slot> {text}</span>
</template>
`;
    const appSfc = `
<script lang="ts">
  import Badge from './Badge.sea';

  interface Item {
    id: number;
    label: string;
  }

  let { initial = 2 }: { initial?: number } = props();
  let count = state(initial);
  let showPanel = state(true);
  let items = state<Item[]>([
    { id: 1, label: 'Alpha' },
    { id: 2, label: 'Beta' },
  ]);
  let headingRef = ref<HTMLHeadingElement>();
  let effectRuns = 0;

  effect(() => {
    void count;
    effectRuns++;
  });

  function bump() {
    count++;
  }

  function togglePanel() {
    showPanel = !showPanel;
  }

  function reverseAndAdd() {
    items = [
      { id: 2, label: 'Beta' },
      { id: 3, label: 'Gamma' },
      { id: 1, label: 'Alpha' },
    ];
  }
</script>

<template>
  <div class="shell" class:elevated={count >= 3}>
    <h1 ref={headingRef}>Count: {count}</h1>
    <Badge text={count >= 3 ? 'High' : 'Low'}>
      <em slot="prefix">#</em>
    </Badge>
    {#if showPanel}
      <p class="panel">Panel Active</p>
    {:else}
      <p class="panel-off">Panel Hidden</p>
    {/if}
    <ul class="list">
      {#each items as item (item.id)}
        <li data-id={item.id}>{item.label}</li>
      {/each}
    </ul>
    <button id="bump" onclick={bump}>Bump</button>
    <button id="toggle" onclick={togglePanel}>Toggle</button>
    <button id="reorder" onclick={reverseAndAdd}>Reorder</button>
  </div>
</template>

<style>
  .shell { padding: 12px; }
</style>
`;

    const badgeSsrCompile = compile(badgeSfc, { filename: 'Badge.sea', target: 'ssr' });
    const appSsrCompile = compile(appSfc, { filename: 'App.sea', target: 'ssr' });
    expect(badgeSsrCompile.diagnostics).toEqual([]);
    expect(appSsrCompile.diagnostics).toEqual([]);

    const BadgeSsr = evalCompiledModule<SsrComponent<{ text: string }>>(badgeSsrCompile.code);
    const AppSsr = evalCompiledModule<SsrComponent<{ initial?: number }>>(
      appSsrCompile.code.replace("import Badge from './Badge.sea';", ''),
      { Badge: BadgeSsr }
    );

    const ssrOut = renderToString(AppSsr, { initial: 2 });
    expect(ssrOut.css).toContain(`.shell[data-${appSsrCompile.scopeId}]`);
    expect(ssrOut.html).toContain('Count: <!--[-->2<!--]-->');
    expect(ssrOut.html).toContain('Panel Active');
    expect(ssrOut.html).toContain('Alpha');
    expect(ssrOut.html).toContain('Beta');

    // Inject SSR style & HTML into DOM container
    document.head.innerHTML = ssrOut.head;
    const container = document.createElement('div');
    container.innerHTML = ssrOut.html;
    document.body.appendChild(container);

    // Capture exact SSR DOM node references BEFORE hydration
    const ssrShell = container.querySelector('.shell')!;
    const ssrHeading = container.querySelector('h1')!;
    const ssrBadge = container.querySelector('.badge')!;
    const ssrPanel = container.querySelector('.panel')!;
    const ssrLi1 = container.querySelector('li[data-id="1"]')!;
    const ssrLi2 = container.querySelector('li[data-id="2"]')!;
    const ssrBumpBtn = container.querySelector('#bump') as HTMLButtonElement;

    // Compile DOM target and hydrate existing container
    const badgeDomCompile = compile(badgeSfc, { filename: 'Badge.sea', target: 'dom' });
    const appDomCompile = compile(appSfc, { filename: 'App.sea', target: 'dom' });
    const BadgeDom = evalCompiledModule<ComponentFn<{ text: string }>>(badgeDomCompile.code);
    const AppDom = evalCompiledModule<ComponentFn<{ initial?: number }>>(
      appDomCompile.code.replace("import Badge from './Badge.sea';", ''),
      { Badge: BadgeDom }
    );

    const app = hydrate(AppDom, container, { initial: 2 });

    // Strict DOM node identity check: zero elements recreated!
    expect(container.querySelector('.shell')).toBe(ssrShell);
    expect(container.querySelector('h1')).toBe(ssrHeading);
    expect(container.querySelector('.badge')).toBe(ssrBadge);
    expect(container.querySelector('.panel')).toBe(ssrPanel);
    expect(container.querySelector('li[data-id="1"]')).toBe(ssrLi1);
    expect(container.querySelector('li[data-id="2"]')).toBe(ssrLi2);
    expect(container.querySelector('#bump')).toBe(ssrBumpBtn);
    // Deduped <style> in <head> (must remain 1 tag!)
    expect(document.head.querySelectorAll('style[data-sea-style]').length).toBe(1);

    // Now trigger interactive client updates after hydration!
    ssrBumpBtn.click();
    flushSync();
    expect(ssrHeading.textContent).toBe('Count: 3');
    expect(ssrShell.classList.contains('elevated')).toBe(true);
    expect(ssrBadge.textContent).toContain('High');

    // Toggle #if branch
    (container.querySelector('#toggle') as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector('.panel')).toBeNull();
    expect(container.querySelector('.panel-off')?.textContent).toBe('Panel Hidden');

    // Keyed LIS reorder + insertion preserves original <li> elements!
    (container.querySelector('#reorder') as HTMLButtonElement).click();
    flushSync();
    const listItems = Array.from(container.querySelectorAll('li'));
    expect(listItems.map((li) => li.textContent)).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect(listItems[0]).toBe(ssrLi2);
    expect(listItems[2]).toBe(ssrLi1);

    app.unmount();
    expect(container.children.length).toBe(0);
    container.remove();
    document.head.innerHTML = '';
  });

  it('recovers gracefully when hydrating over empty or mismatched DOM and supports error boundaries', () => {
    const sfc = `
<script lang="ts">
  let fail = state(true);
</script>
<template>
  <div class="wrap">
    <boundary fallback={(err, reset) => 'Caught: ' + (err as Error).message}>
      <span>{fail ? (() => { throw new Error('ssr-fail'); })() : 'Recovered'}</span>
    </boundary>
  </div>
</template>
`;
    const ssrRes = compile(sfc, { filename: 'Safe.sea', target: 'ssr' });
    const domRes = compile(sfc, { filename: 'Safe.sea', target: 'dom' });
    const SafeSsr = evalCompiledModule<SsrComponent>(ssrRes.code);
    const SafeDom = evalCompiledModule<ComponentFn>(domRes.code);

    const rendered = renderToString(SafeSsr);
    expect(rendered.html).toContain('<!--[!b]-->Caught: ssr-fail<!--]-->');

    const container = document.createElement('div');
    container.innerHTML = rendered.html;
    const ssrWrap = container.querySelector('.wrap');
    const app = hydrate(SafeDom, container);
    expect(container.querySelector('.wrap')).toBe(ssrWrap);
    expect(container.textContent).toContain('Caught: ssr-fail');
    app.unmount();

    // Also verify empty container fallback during hydrate()
    const emptyContainer = document.createElement('div');
    const emptyApp = hydrate(SafeDom, emptyContainer);
    expect(emptyContainer.querySelector('.wrap')).not.toBeNull();
    emptyApp.unmount();
    expect(emptyContainer.children.length).toBe(0);
  });

  it('tree-shakes @sea/server and hydrate() out of client-only mount() bundles, and DOM out of server bundles', async () => {
    const rootDir = process.cwd();
    const aliases = {
      '@sea/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
      '@sea/reactivity': path.resolve(rootDir, 'packages/reactivity/src/index.ts'),
      '@sea/dom': path.resolve(rootDir, 'packages/dom/src/index.ts'),
      '@sea/runtime': path.resolve(rootDir, 'packages/runtime/src/index.ts'),
      '@sea/server': path.resolve(rootDir, 'packages/server/src/index.ts'),
    };

    const clientResult = await esbuild.build({
      stdin: {
        contents: `
          import { mount, state } from '@sea/runtime';
          import { template, insertText, setText, child } from '@sea/dom';
          const tmpl = template('<div><!></div>');
          export function start(el) {
            const count = state(1);
            return mount(() => {
              const r = tmpl();
              const d = child(r);
              const a = child(d);
              const t = insertText(a);
              setText(t, count);
              return r;
            }, el);
          }
        `,
        resolveDir: rootDir,
        loader: 'ts',
      },
      bundle: true,
      treeShaking: true,
      write: false,
      format: 'esm',
      minify: true,
      alias: aliases,
    });

    const clientCode = clientResult.outputFiles[0]!.text;
    expect(clientCode).not.toContain('renderToString');
    expect(clientCode).not.toContain('HYDRATE_TARGET_NOT_FOUND');
    expect(clientCode).not.toContain('ssrEach');

    const serverResult = await esbuild.build({
      stdin: {
        contents: `
          import { renderToString, ssrText } from '@sea/server';
          export function render(name) {
            return renderToString(() => '<p>' + ssrText(name) + '</p>');
          }
        `,
        resolveDir: rootDir,
        loader: 'ts',
      },
      bundle: true,
      treeShaking: true,
      write: false,
      format: 'esm',
      minify: true,
      alias: aliases,
    });

    const serverCode = serverResult.outputFiles[0]!.text;
    expect(serverCode).not.toContain('createDocumentFragment');
    expect(serverCode).not.toContain('querySelector');
  });

  it('compiles target: "ssr" with void elements, class/style directives, spreads, dynamic components, and source maps', () => {
    const viewASfc = `<template><p class="view-a">View A</p></template>`;
    const viewBSfc = `<template><p class="view-b">View B</p></template>`;
    const hostSfc = `
<script lang="ts">
  import ViewA from './ViewA.sea';
  import ViewB from './ViewB.sea';

  let active = state(ViewA);
  let accent = state('#0284c7');
  let extra = state({ 'data-role': 'primary', onclick: () => {} });
</script>
<template>
  <form class="box" class:accented={true} style:color={accent} {...extra}>
    <input type="text" disabled={false} readonly={true} />
    <br />
    <component is={active} />
  </form>
</template>
`;

    const viewASsr = evalCompiledModule<SsrComponent>(
      compile(viewASfc, { filename: 'ViewA.sea', target: 'ssr' }).code
    );
    const hostSsrRes = compile(hostSfc, { filename: 'Host.sea', target: 'ssr' });
    expect(hostSsrRes.diagnostics).toEqual([]);
    expect(hostSsrRes.map?.version).toBe(3);
    expect(hostSsrRes.code).not.toContain('@sea/dom');

    const HostSsr = evalCompiledModule<SsrComponent>(
      hostSsrRes.code
        .replace("import ViewA from './ViewA.sea';", '')
        .replace("import ViewB from './ViewB.sea';", ''),
      { ViewA: viewASsr, ViewB: viewASsr }
    );

    const { html } = renderToString(HostSsr);
    expect(html).toContain('class="box accented"');
    expect(html).toContain('style="color:#0284c7"');
    expect(html).toContain('data-role="primary"');
    expect(html).not.toContain('onclick');
    expect(html).toContain('<input type="text" readonly>');
    expect(html).not.toContain('</input>');
    expect(html).not.toContain('disabled');
    expect(html).toContain('<br>');
    expect(html).toContain('<p class="view-a">View A</p>');

    // Hydrate dynamic component and verify node reuse
    const ViewADom = evalCompiledModule<ComponentFn>(
      compile(viewASfc, { filename: 'ViewA.sea', target: 'dom' }).code
    );
    const ViewBDom = evalCompiledModule<ComponentFn>(
      compile(viewBSfc, { filename: 'ViewB.sea', target: 'dom' }).code
    );
    const HostDom = evalCompiledModule<ComponentFn>(
      compile(hostSfc, { filename: 'Host.sea', target: 'dom' })
        .code.replace("import ViewA from './ViewA.sea';", '')
        .replace("import ViewB from './ViewB.sea';", ''),
      { ViewA: ViewADom, ViewB: ViewBDom }
    );

    const container = document.createElement('div');
    container.innerHTML = html;
    const ssrForm = container.querySelector('form')!;
    const ssrViewA = container.querySelector('.view-a')!;
    const app = hydrate(HostDom, container);
    expect(container.querySelector('form')).toBe(ssrForm);
    expect(container.querySelector('.view-a')).toBe(ssrViewA);
    app.unmount();
  });
});
