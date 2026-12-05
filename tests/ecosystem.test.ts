// @vitest-environment happy-dom
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { build as viteBuild } from 'vite';
import {
  compile,
  SEA_COMPILER_VERSION,
  validateCompilerPlugins,
  type SeaCompilerPlugin,
} from '@sea/compiler';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { mount, flushSync, type ComponentFn } from '@sea/runtime';
import seaPlugin from '@sea/vite-plugin';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDirs: string[] = [];

function createTempProject(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function linkWorkspaceNodeModules(targetProjectDir: string, packagesToLink: string[]): void {
  const targetNm = path.join(targetProjectDir, 'node_modules');
  fs.mkdirSync(path.join(targetNm, '@sea'), { recursive: true });

  // Symlink @sea/* workspace packages
  for (const name of ['shared', 'reactivity', 'dom', 'runtime', 'compiler', 'server', 'interop', 'types', 'vite-plugin']) {
    const src = path.join(repoRoot, 'packages', name);
    const dst = path.join(targetNm, '@sea', name);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.symlinkSync(src, dst, 'dir');
    }
  }

  // Symlink selected external packages installed in repo node_modules
  for (const pkg of packagesToLink) {
    const src = path.join(repoRoot, 'node_modules', pkg);
    const dst = path.join(targetNm, pkg);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.symlinkSync(src, dst, 'dir');
    }
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('External Library & Dependency Ecosystem', () => {
  it('preserves ESM, mixed default+named+type, namespace imports, and strips declare module augmentations in .sea scripts', () => {
    const sfc = `
<script lang="ts">
  import MagicString, { type MagicStringOptions, SourceMap } from 'magic-string';
  import * as BabelParser from '@babel/parser';
  import type { ParserOptions } from '@babel/parser';
  import dotenv from 'dotenv';

  declare module 'external-ui-kit' {
    export interface WidgetTheme {
      accent: string;
    }
  }

  let { text = 'hello sea' }: { text?: string } = props();
  const s = new MagicString(text);
  s.prepend('~');
  const parserRef = BabelParser.parse;
  const parsedEnv = dotenv.parse('SEA_MODE=ecosystem');
  const optsHint: MagicStringOptions | null = null;
  const parserOpts: ParserOptions | null = null;
</script>
<template>
  <p>{s.toString()}|{parsedEnv.SEA_MODE}|{typeof parserRef}|{typeof SourceMap}</p>
</template>
`;

    const res = compile(sfc, { filename: 'ImportsTest.sea', sourceMaps: false });
    const errors = res.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);

    // Runtime output keeps mixed default+named import cleanly and removes type-only / module augmentation
    expect(res.code).toContain('import MagicString, { SourceMap } from "magic-string";');
    expect(res.code).toContain("import * as BabelParser from '@babel/parser';");
    expect(res.code).toContain("import dotenv from 'dotenv';");
    expect(res.code).not.toContain('MagicStringOptions');
    expect(res.code).not.toContain('ParserOptions');
    expect(res.code).not.toContain('declare module');
    expect(res.code).not.toContain('WidgetTheme');
  });

  it('supports Custom Elements with prop:* directives, rich object attributes, custom events, and native Shadow DOM slot="..."', () => {
    class FakeDataWidget extends HTMLElement {
      private _items: string[] = [];
      private _config: Record<string, unknown> = {};
      public renders = 0;

      constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = `<header><slot name="header"></slot></header><div class="body"></div>`;
      }

      private syncBody(): void {
        const body = this.shadowRoot!.querySelector('.body')!;
        body.textContent = `${this._config.mode ?? 'default'}:${this._items.join(',')}`;
      }

      get items(): string[] {
        return this._items;
      }
      set items(val: string[]) {
        this._items = val;
        this.renders++;
        this.syncBody();
      }

      get config(): Record<string, unknown> {
        return this._config;
      }
      set config(val: Record<string, unknown>) {
        this._config = val;
        this.syncBody();
      }
    }

    if (!customElements.get('x-eco-widget')) {
      customElements.define('x-eco-widget', FakeDataWidget);
    }

    const sfc = `
<script lang="ts">
  let { onPicked }: { onPicked: (val: string) => void } = props();
  let items = state(['alpha', 'beta']);
  const cfg = { mode: 'live' };

  function handleSelect(e: Event) {
    const ce = e as CustomEvent<string>;
    onPicked(ce.detail);
  }
</script>
<template>
  <div class="host">
    <x-eco-widget
      prop:items={items}
      config={cfg}
      onselect={handleSelect}
    >
      <span slot="header">Header Label</span>
    </x-eco-widget>
    <button onclick={() => { items = [...items, 'gamma']; }}>Add</button>
  </div>
</template>
`;

    const res = compile(sfc, { filename: 'CustomElHost.sea', sourceMaps: false });
    const errors = res.diagnostics.filter((d) => d.severity === 'error');
    expect(errors).toEqual([]);
    expect(res.code).toContain('$$setProp(');

    const paramNames: string[] = [];
    const paramValues: unknown[] = [];
    const js = res.code
      .replace(/import\s*\{([^}]+)\}\s*from\s*'@sea\/reactivity';\n?/g, (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          paramNames.push((alias ?? imported)!.trim());
          paramValues.push((SeaReactivity as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      })
      .replace(/import\s*\{([^}]+)\}\s*from\s*'@sea\/dom';\n?/g, (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          paramNames.push((alias ?? imported)!.trim());
          paramValues.push((SeaDom as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      })
      .replace(/export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/, 'return function $1');

    const HostComp = new Function(...paramNames, js)(...paramValues) as ComponentFn<{
      onPicked: (val: string) => void;
    }>;

    const picked: string[] = [];
    const container = document.createElement('div');
    const app = mount(HostComp as ComponentFn<Record<string, unknown>>, container, {
      onPicked: (val: string) => picked.push(val),
    });

    const widget = container.querySelector('x-eco-widget') as FakeDataWidget;
    expect(widget).not.toBeNull();
    expect(widget.items).toEqual(['alpha', 'beta']);
    expect(widget.config).toEqual({ mode: 'live' });
    expect(widget.shadowRoot!.querySelector('.body')?.textContent).toBe('live:alpha,beta');

    // Light DOM child retains native slot="header" attribute for Shadow DOM projection
    const headerChild = widget.querySelector('span[slot="header"]');
    expect(headerChild?.textContent).toBe('Header Label');

    // Reactive prop:items update pushes new array directly as property
    container.querySelector('button')!.click();
    flushSync();
    expect(widget.items).toEqual(['alpha', 'beta', 'gamma']);
    expect(widget.shadowRoot!.querySelector('.body')?.textContent).toBe('live:alpha,beta,gamma');

    // CustomEvent handling
    widget.dispatchEvent(new CustomEvent('select', { detail: 'beta' }));
    expect(picked).toEqual(['beta']);

    app.unmount();
  });

  it('builds a real Vite production bundle with ESM, CJS interop, conditional exports, tree-shaking, code splitting, CSS Modules, global CSS, and sourcemaps', async () => {
    const projectDir = createTempProject('sea-eco-vite-');
    linkWorkspaceNodeModules(projectDir, ['lucide-react', 'dotenv']);

    // Create a local external npm package with CJS, ESM, conditional exports, subpath exports, and CSS export
    const extPkgDir = path.join(projectDir, 'node_modules', 'eco-dual-pkg');
    fs.mkdirSync(extPkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(extPkgDir, 'package.json'),
      JSON.stringify(
        {
          name: 'eco-dual-pkg',
          version: '1.0.0',
          type: 'commonjs',
          exports: {
            '.': {
              types: './index.d.ts',
              import: './index.mjs',
              require: './index.cjs',
            },
            './utils': {
              types: './utils.d.ts',
              import: './utils.mjs',
              require: './utils.cjs',
            },
            './theme.css': './theme.css',
          },
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'index.cjs'),
      `exports.greet = function(name) { return "CJS:" + name; };\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'index.mjs'),
      `export function greet(name) { return "ESM:" + name; }\nexport function unusedExportNeverShipped() { return "__UNUSED_ECO_DEAD_MARKER__"; }\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'index.d.ts'),
      `export declare function greet(name: string): string;\nexport declare function unusedExportNeverShipped(): string;\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'utils.cjs'),
      `module.exports = { formatTag: function(t) { return "[" + t + "]"; } };\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'utils.mjs'),
      `export function formatTag(t) { return "[" + t + "]"; }\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'utils.d.ts'),
      `export declare function formatTag(t: string): string;\n`
    );
    fs.writeFileSync(
      path.join(extPkgDir, 'theme.css'),
      `:root { --eco-accent: #0f766e; }\n.eco-ext-badge { color: var(--eco-accent); }\n`
    );

    // Pure CommonJS external package without exports map
    const cjsOnlyDir = path.join(projectDir, 'node_modules', 'eco-cjs-only');
    fs.mkdirSync(cjsOnlyDir, { recursive: true });
    fs.writeFileSync(
      path.join(cjsOnlyDir, 'package.json'),
      JSON.stringify({ name: 'eco-cjs-only', version: '1.0.0', main: 'index.js' })
    );
    fs.writeFileSync(
      path.join(cjsOnlyDir, 'index.js'),
      `module.exports = { doubleIt: function(n) { return n * 2; } };\n`
    );

    // App source files
    fs.mkdirSync(path.join(projectDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, 'index.html'),
      `<!doctype html><html><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>\n`
    );
    fs.writeFileSync(
      path.join(projectDir, 'src/global.css'),
      `body { margin: 0; font-family: system-ui, sans-serif; }\n`
    );
    fs.writeFileSync(
      path.join(projectDir, 'src/panel.module.css'),
      `.panelBox { border: 2px solid var(--eco-accent); }\n`
    );
    fs.writeFileSync(
      path.join(projectDir, 'src/LazyPanel.sea'),
      `<script lang="ts">
  import { formatTag } from 'eco-dual-pkg/utils';
  const label = formatTag('lazy-chunk');
</script>
<template>
  <aside class="lazy">{label}</aside>
</template>
<style>
  .lazy { padding: 8px; }
</style>
`
    );
    fs.writeFileSync(
      path.join(projectDir, 'src/App.sea'),
      `<script lang="ts">
  import { greet } from 'eco-dual-pkg';
  import cjsOnly from 'eco-cjs-only';
  import { Check } from 'lucide-react';
  import 'eco-dual-pkg/theme.css';
  import styles from './panel.module.css';

  let count = state(3);
  const doubled = derive(() => cjsOnly.doubleIt(count));

  async function loadLazy() {
    return import('./LazyPanel.sea');
  }
</script>
<template>
  <main class={styles.panelBox}>
    <h1>{greet('Sea')}</h1>
    <p>{doubled}</p>
    <button onclick={() => { count++; loadLazy(); }}>{String(Check)}</button>
  </main>
</template>
<style>
  main { padding: 12px; }
</style>
`
    );
    fs.writeFileSync(
      path.join(projectDir, 'src/main.ts'),
      `import './global.css';
import { mount } from '@sea/runtime';
import App from './App.sea';

const root = document.getElementById('app');
if (root) mount(App, root);
`
    );

    await viteBuild({
      root: projectDir,
      logLevel: 'silent',
      plugins: [seaPlugin()],
      build: {
        outDir: 'dist',
        sourcemap: true,
        minify: 'esbuild',
      },
    });

    const assetsDir = path.join(projectDir, 'dist', 'assets');
    const files = fs.readdirSync(assetsDir);
    const jsFiles = files.filter((f) => f.endsWith('.js'));
    const mapFiles = files.filter((f) => f.endsWith('.js.map'));
    const cssFiles = files.filter((f) => f.endsWith('.css'));

    // Dynamic import produced a code-split chunk (>1 JS files) + source maps + bundled CSS
    expect(jsFiles.length).toBeGreaterThanOrEqual(2);
    expect(mapFiles.length).toBeGreaterThanOrEqual(2);
    expect(cssFiles.length).toBeGreaterThanOrEqual(1);

    const combinedJs = jsFiles
      .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
      .join('\n');
    const combinedCss = cssFiles
      .map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8'))
      .join('\n');

    // Tree-shaken dead exports & unused lucide icons are absent
    expect(combinedJs).not.toContain('__UNUSED_ECO_DEAD_MARKER__');
    expect(combinedJs).not.toContain('Aperture');
    expect(combinedJs).toContain('ESM:');
    expect(combinedJs).toContain('lazy-chunk');

    // Global CSS, external CSS export, CSS Module scoped class, and scoped .sea style all present
    expect(combinedCss).toContain('--eco-accent:#0f766e');
    expect(combinedCss).toContain('margin:0');
    expect(combinedCss).toMatch(/_panelBox_[a-zA-Z0-9_-]+/);
    expect(combinedCss).toMatch(/main\[data-sea-[0-9a-f]{6}\]/);
  });

  it('passes tsc --noEmit on a project importing external npm types, generics, tsconfig paths, CSS, and .sea components', () => {
    const projectDir = createTempProject('sea-eco-tsc-');
    linkWorkspaceNodeModules(projectDir, ['magic-string', 'dotenv']);

    // Symlink TypeScript binary package so tsc is available inside temp project
    fs.symlinkSync(
      path.join(repoRoot, 'node_modules', 'typescript'),
      path.join(projectDir, 'node_modules', 'typescript'),
      'dir'
    );

    fs.mkdirSync(path.join(projectDir, 'src', 'utils'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, 'tsconfig.json'),
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'bundler',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            paths: {
              '@app/*': ['./src/*'],
              '@sea/runtime': ['./node_modules/@sea/runtime/dist/index.d.ts'],
              '@sea/types': ['./node_modules/@sea/types/dist/index.d.ts'],
              '@sea/interop': ['./node_modules/@sea/interop/dist/index.d.ts'],
            },
          },
          include: ['src/**/*'],
        },
        null,
        2
      )
    );

    fs.writeFileSync(
      path.join(projectDir, 'src', 'env.d.ts'),
      `/// <reference types="@sea/types/sea" />
declare module '*.css' {}
declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}
`
    );

    fs.writeFileSync(
      path.join(projectDir, 'src', 'utils', 'typed-helper.ts'),
      `import MagicString, { type MagicStringOptions } from 'magic-string';

export function wrapTyped<T extends string>(input: T, opts?: MagicStringOptions): string {
  const ms = new MagicString(input, opts);
  return ms.prepend('[').append(']').toString();
}
`
    );

    fs.writeFileSync(
      path.join(projectDir, 'src', 'Widget.sea'),
      `<script lang="ts">
  import { props } from '@sea/runtime';
  let { title }: { title: string } = props();
</script>
<template><div>{title}</div></template>
`
    );

    fs.writeFileSync(
      path.join(projectDir, 'src', 'entry.ts'),
      `import dotenv from 'dotenv';
import { mount } from '@sea/runtime';
import { createMountAdapter } from '@sea/interop';
import { wrapTyped } from '@app/utils/typed-helper';
import Widget from './Widget.sea';

const envMap = dotenv.parse('HELLO=WORLD');
const text: string = wrapTyped(envMap.HELLO ?? 'fallback');
const Adapted = createMountAdapter<{ label: string }>({
  mount(el, p) {
    el.textContent = p.label + text;
    return null;
  },
});

export { Widget, Adapted, mount };
`
    );

    const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    const out = execFileSync(process.execPath, [tscBin, '-p', projectDir], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    expect(out.trim()).toBe('');
  });

  it('supports contract-driven SeaCompilerPlugin lifecycle hooks, custom style preprocessing, AST inspection, error capture, and version checks', () => {
    const hookOrder: string[] = [];

    const miniScssPlugin: SeaCompilerPlugin = {
      name: 'mini-scss-preprocessor',
      apiVersion: 1,
      compatibility: {
        seaCompilerVersion: `^${SEA_COMPILER_VERSION}`,
      },
      setup() {
        hookOrder.push('setup');
      },
      preprocessStyle(style) {
        hookOrder.push(`style:${style.lang ?? 'css'}`);
        if (style.lang === 'scss') {
          // Compile simple `$var: val;` + nested `.card { .title { ... } }` syntax into standard CSS before Sea scoping
          return style.content
            .replace(/\$primary:\s*([^;]+);/g, '')
            .replace(/color:\s*\$primary;/g, 'color: #0284c7;')
            .replace(/\.card\s*\{\s*\.title\s*\{([^}]*)\}\s*\}/g, '.card .title {$1}');
        }
      },
      inspectAst(ast, ctx) {
        hookOrder.push(`inspect:${ast.children.length}`);
        ctx.warn('Custom AST audit passed.', 'SEA809');
      },
      postprocessResult(res) {
        hookOrder.push('postprocess');
        return {
          code: `/* plugin-banner */\n${res.code}`,
        };
      },
    };

    const sfc = `
<script lang="ts">
  let title = state('Plugins');
</script>
<template>
  <div class="card"><h2 class="title">{title}</h2></div>
</template>
<style lang="scss">
  $primary: #0284c7;
  .card {
    .title { color: $primary; }
  }
</style>
`;

    const result = compile(sfc, {
      filename: 'PluginCard.sea',
      plugins: [miniScssPlugin],
      sourceMaps: false,
    });

    expect(hookOrder).toEqual(['setup', 'style:scss', 'inspect:3', 'postprocess']);
    expect(result.code.startsWith('/* plugin-banner */\n')).toBe(true);
    expect(result.css).toMatch(/\.card\[data-sea-[0-9a-f]{6}\]\s+\.title\[data-sea-[0-9a-f]{6}\]/);
    expect(result.css).toContain('#0284c7');
    expect(result.diagnostics.some((d) => d.code === 'SEA809' && d.severity === 'warning')).toBe(true);

    // Throwing plugin turns into structured SEA800 error without crashing compiler
    const crashingPlugin: SeaCompilerPlugin = {
      name: 'crash-plugin',
      preprocessTemplate(_tmpl, ctx) {
        ctx.error('Template blocked by policy');
      },
    };
    const crashRes = compile('<template><p>hi</p></template>', {
      filename: 'Blocked.sea',
      plugins: [crashingPlugin],
    });
    expect(crashRes.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'SEA800',
          severity: 'error',
          message: expect.stringContaining('[plugin:crash-plugin] Template blocked by policy'),
        }),
      ])
    );

    // Version / contract validation
    const compatDiags = validateCompilerPlugins([
      {
        name: 'future-plugin',
        compatibility: { seaCompilerVersion: '^99.0.0' },
      },
    ]);
    expect(compatDiags[0]?.code).toBe('SEA802');
    expect(compatDiags[0]?.severity).toBe('error');
  });

  it('keeps @sea/runtime core bundle free of @sea/interop or compiler plugin bloat', () => {
    const runtimePkgJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'packages', 'runtime', 'package.json'), 'utf8')
    ) as { dependencies: Record<string, string> };

    expect(Object.keys(runtimePkgJson.dependencies)).toEqual([
      '@sea/dom',
      '@sea/reactivity',
      '@sea/shared',
    ]);
    expect(runtimePkgJson.dependencies['@sea/interop']).toBeUndefined();
    expect(runtimePkgJson.dependencies['@sea/compiler']).toBeUndefined();
  });
});
