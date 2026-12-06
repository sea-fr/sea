// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { mount } from '@sea/runtime';
import { sea } from '@sea/vite-plugin';
import type { ComponentFn } from '@sea/dom';
import type { ResolvedConfig } from 'vite';

function evalPluginJs(
  transformedCode: string,
  hotData: Record<string, unknown>,
  acceptSpy: () => void
): ComponentFn {
  const paramNames: string[] = ['import_meta_hot'];
  const paramValues: unknown[] = [{ data: hotData, accept: acceptSpy }];

  let body = transformedCode
    .replace(/import\s+['"][^'"]+\?sea&type=style&lang\.css['"];\n?/g, '')
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*['"]@sea(?:-fr)?\/reactivity['"]\s*;?\n?/g,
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
      /import\s*\{([^}]+)\}\s*from\s*['"]@sea(?:-fr)?\/dom['"]\s*;?\n?/g,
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
    .replace(/import\.meta\.hot/g, 'import_meta_hot')
    .replace(/export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/, 'return function $1');

  const factory = new Function(...paramNames, body);
  return factory(...paramValues) as ComponentFn;
}

function getTransformHook(plugin: ReturnType<typeof sea>) {
  const hook = plugin.transform;
  const fn = typeof hook === 'function' ? hook : hook?.handler;
  if (!fn) throw new Error('Missing transform hook');
  return fn as unknown as (
    this: { warn: (msg: string) => void; error: (msg: string) => never },
    code: string,
    id: string
  ) => { code: string; map?: unknown } | null;
}

describe('@sea/vite-plugin', () => {
  it('compiles .sea files in production mode with virtual CSS modules and zero HMR overhead', () => {
    const plugin = sea();
    const configResolved = (
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    ) as (c: ResolvedConfig) => void;
    configResolved({ command: 'build' } as ResolvedConfig);

    const sfc = `
<script lang="ts">
  let count = state(1);
</script>
<template>
  <div class="card">{count}</div>
</template>
<style>
  .card { color: teal; }
</style>
`;
    const warn = vi.fn();
    const error = vi.fn((msg: string): never => {
      throw new Error(msg);
    });
    const transform = getTransformHook(plugin);

    const out = transform.call({ warn, error }, sfc, '/app/src/Card.sea');
    expect(out).not.toBeNull();
    expect(out!.code).toContain(`import "/app/src/Card.sea?sea&type=style&lang.css";`);
    expect(out!.code).not.toContain('import.meta.hot');
    expect(out!.code).not.toContain('$$injectStyle(');

    const resolveId = (
      typeof plugin.resolveId === 'function' ? plugin.resolveId : plugin.resolveId?.handler
    ) as (id: string) => string | null;
    const load = (
      typeof plugin.load === 'function' ? plugin.load : plugin.load?.handler
    ) as (id: string) => string | null;
    const cssId = '/app/src/Card.sea?sea&type=style&lang.css';
    expect(resolveId(cssId)).toBe(cssId);
    const loadedCss = load(cssId);
    expect(loadedCss).toMatch(/\.card\[data-sea-[0-9a-f]{6}\]\{color:teal\}/);
  });

  it('surfaces compiler diagnostics through Vite error hook', () => {
    const plugin = sea();
    const configResolved = (
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    ) as (c: ResolvedConfig) => void;
    configResolved({ command: 'build' } as ResolvedConfig);

    const badSfc = `
<script lang="ts">
  const x = state(1);
  const dbl = derive(() => x * 2);
  dbl = 4;
</script>
<template><p>{dbl}</p></template>
`;
    const warn = vi.fn();
    const error = vi.fn((msg: string): never => {
      throw new Error(msg);
    });
    const transform = getTransformHook(plugin);

    expect(() => transform.call({ warn, error }, badSfc, '/app/src/Bad.sea')).toThrow(/SEA301/);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('emits HMR boundary in serve mode that swaps component in-place, runs cleanup, and preserves parent state', () => {
    const plugin = sea();
    const configResolved = (
      typeof plugin.configResolved === 'function'
        ? plugin.configResolved
        : plugin.configResolved?.handler
    ) as (c: ResolvedConfig) => void;
    configResolved({ command: 'serve' } as ResolvedConfig);

    const warn = vi.fn();
    const error = vi.fn((msg: string): never => {
      throw new Error(msg);
    });
    const transform = getTransformHook(plugin);

    const v1Sfc = `
<script lang="ts">
  let { parentCount = 0 }: { parentCount?: number } = props();
  effect(() => {
    return () => {
      globalThis.__seaHmrCleaned = (globalThis.__seaHmrCleaned || 0) + 1;
    };
  });
</script>
<template>
  <span class="child">v1:{parentCount}</span>
</template>
`;
    const v2Sfc = `
<script lang="ts">
  let { parentCount = 0 }: { parentCount?: number } = props();
</script>
<template>
  <strong class="child">v2:{parentCount}</strong>
</template>
`;

    (globalThis as Record<string, unknown>).__seaHmrCleaned = 0;
    const hotData: Record<string, unknown> = {};
    const acceptSpy = vi.fn();

    const t1 = transform.call({ warn, error }, v1Sfc, '/app/src/Child.sea')!;
    expect(t1.code).toContain('import.meta.hot');
    const ChildComp = evalPluginJs(t1.code, hotData, acceptSpy);
    expect(acceptSpy).toHaveBeenCalledTimes(1);

    // Mount inside parent keeping local parent state
    const parentCount = SeaReactivity.signal(5);
    const ParentComp: ComponentFn = () => {
      const wrap = document.createElement('div');
      const anchor = document.createComment('');
      wrap.appendChild(anchor);
      SeaDom.mountComponent(anchor, ChildComp, {
        get parentCount() {
          return parentCount.get();
        },
      });
      return wrap;
    };

    const host = document.createElement('div');
    const app = mount(ParentComp, host);
    expect(host.querySelector('span.child')?.textContent).toBe('v1:5');

    // Update parent state before HMR
    SeaReactivity.flushSync(() => parentCount.set(9));
    expect(host.querySelector('span.child')?.textContent).toBe('v1:9');

    // Trigger HMR reload with v2
    const t2 = transform.call({ warn, error }, v2Sfc, '/app/src/Child.sea')!;
    evalPluginJs(t2.code, hotData, acceptSpy);
    SeaReactivity.flushSync();

    expect((globalThis as Record<string, unknown>).__seaHmrCleaned).toBe(1);
    expect(host.querySelector('span.child')).toBeNull();
    expect(host.querySelector('strong.child')?.textContent).toBe('v2:9');

    app.unmount();
    delete (globalThis as Record<string, unknown>).__seaHmrCleaned;
  });

  it('dedupes and excludes @sea/devtools & @sea-fr/devtools from Vite dev pre-bundling', () => {
    const plugin = sea();
    const configHook =
      typeof plugin.config === 'function' ? plugin.config : plugin.config?.handler;
    expect(configHook).toBeDefined();
    const userConfig = (configHook as () => {
      resolve?: { dedupe?: string[] };
      optimizeDeps?: { exclude?: string[] };
    })();

    expect(userConfig.resolve?.dedupe).toContain('@sea/devtools');
    expect(userConfig.resolve?.dedupe).toContain('@sea-fr/devtools');
    expect(userConfig.optimizeDeps?.exclude).toContain('@sea/devtools');
    expect(userConfig.optimizeDeps?.exclude).toContain('@sea-fr/devtools');
    expect(userConfig.optimizeDeps?.exclude).toContain('@sea-fr/router/seo');
    expect(userConfig.optimizeDeps?.exclude).toContain('@sea-fr/runtime/islands');
  });
});
