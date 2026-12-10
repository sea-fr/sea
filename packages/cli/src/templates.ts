import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type SeaArchitectureMode = 'spa' | 'fullstack';

export type StarterTemplateId =
  | 'spa'
  | 'spa-tailwind'
  | 'spa-dashboard'
  | 'fullstack'
  | 'fullstack-tailwind'
  | 'fullstack-auth-db';

export interface StarterTemplateMeta {
  readonly id: StarterTemplateId;
  readonly mode: SeaArchitectureMode;
  readonly label: string;
  readonly description: string;
  readonly aliases: readonly string[];
}

export interface BuildTemplateOptions {
  readonly scope?: string;
}

export const DEFAULT_CANONICAL_SCOPE = '@sea';
export const DEFAULT_PUBLIC_SCOPE = '@sea-fr';

const SEA_SCOPED_PACKAGE_NAMES = [
  'cli',
  'compiler',
  'create',
  'devtools',
  'dom',
  'env',
  'icons',
  'interop',
  'kit',
  'language-server',
  'reactivity',
  'router',
  'runtime',
  'server',
  'shared',
  'testing',
  'types',
  'vite-plugin',
] as const;

const SCOPED_SEA_SPECIFIER_RE = new RegExp(
  `@(?:sea|sea-fr)/(?=(?:${SEA_SCOPED_PACKAGE_NAMES.join('|')})(?=[/"'\`]|$))`,
  'g'
);
const PRETTIER_PLUGIN_SPECIFIER_RE = /(^|['"\`])(?:@[a-z0-9._-]+\/)?prettier-plugin-sea(?=['"\`])/gi;
const VALID_SCOPE_RE = /^@[a-z0-9][a-z0-9._-]*$/i;

export function normalizePackageScope(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return undefined;
  if (trimmed.toLowerCase() === 'canonical' || trimmed === '@sea' || trimmed === 'sea') {
    return DEFAULT_CANONICAL_SCOPE;
  }
  const normalized = trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  if (!VALID_SCOPE_RE.test(normalized)) {
    throw new Error(
      `Invalid Sea package scope "${raw}". Expected an npm scope like "@sea-fr" or "@sea".`
    );
  }
  return normalized;
}

export function detectCliPackageScope(pkgJsonPath?: string): string {
  const envScope = normalizePackageScope(process.env.SEA_PACKAGE_SCOPE);
  if (envScope) {
    return envScope;
  }

  const candidates: string[] = [];
  if (pkgJsonPath) {
    candidates.push(path.resolve(pkgJsonPath));
  } else {
    try {
      const selfDir = path.dirname(fileURLToPath(import.meta.url));
      candidates.push(path.resolve(selfDir, '..', 'package.json'));
      candidates.push(path.resolve(selfDir, '..', '..', 'package.json'));
    } catch {
      // Fallback when bundled without file URL
    }
  }

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const pkg = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { name?: unknown };
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@')) {
        const slashIdx = pkg.name.indexOf('/');
        if (slashIdx > 1) {
          const scope = normalizePackageScope(pkg.name.slice(0, slashIdx));
          if (scope) return scope;
        }
      }
    } catch {
      // Ignore malformed/unreadable manifest and check next candidate
    }
  }

  return DEFAULT_CANONICAL_SCOPE;
}

export function rewriteTemplatePackageScope(content: string, scope: string): string {
  const normalized = normalizePackageScope(scope) ?? DEFAULT_CANONICAL_SCOPE;
  const targetPrettier =
    normalized === DEFAULT_CANONICAL_SCOPE
      ? 'prettier-plugin-sea'
      : `${normalized}/prettier-plugin-sea`;
  return content
    .replace(SCOPED_SEA_SPECIFIER_RE, `${normalized}/`)
    .replace(PRETTIER_PLUGIN_SPECIFIER_RE, `$1${targetPrettier}`);
}

export const STARTER_TEMPLATES: readonly StarterTemplateMeta[] = [
  {
    id: 'spa',
    mode: 'spa',
    label: 'Minimal SPA',
    description: 'Ultra-light browser SPA (~1.98 KB gzip) with reactive state and scoped CSS.',
    aliases: ['default', 'minimal', 'spa-minimal', 'basic'],
  },
  {
    id: 'spa-tailwind',
    mode: 'spa',
    label: 'SPA + Tailwind CSS v4',
    description: 'Browser SPA preconfigured with @tailwindcss/vite, Tailwind v4 utilities, and bind:* directives.',
    aliases: ['tailwind-spa', 'spa-tw'],
  },
  {
    id: 'spa-dashboard',
    mode: 'spa',
    label: 'SPA Dashboard',
    description: 'Multi-page analytics & operations dashboard with @sea/router, Tailwind v4, KPIs, and createResource().',
    aliases: ['dashboard', 'admin', 'spa-admin'],
  },
  {
    id: 'fullstack',
    mode: 'fullstack',
    label: 'Fullstack Base',
    description: 'SSR + src/pages/ file routing, .server.ts loaders, <Form> actions, hooks.server.ts, and @sea/kit.',
    aliases: ['kit', 'ssr', 'fullstack-base'],
  },
  {
    id: 'fullstack-tailwind',
    mode: 'fullstack',
    label: 'Fullstack + Tailwind CSS v4',
    description: 'Fullstack SSR app with src/pages/, Tailwind CSS v4 asset pipeline, and server form actions.',
    aliases: ['tailwind-fullstack', 'fullstack-tw'],
  },
  {
    id: 'fullstack-auth-db',
    mode: 'fullstack',
    label: 'Fullstack + Sea Auth + Drizzle ORM',
    description: 'Production fullstack app with @sea-auth/seakit RBAC authentication, @sea-auth/client, and Drizzle ORM (SQLite).',
    aliases: ['auth', 'auth-db', 'sea-auth', 'drizzle', 'fullstack-auth'],
  },
] as const;

export function resolveTemplateId(
  templateInput?: string,
  modeInput?: SeaArchitectureMode
): StarterTemplateId {
  const raw = templateInput?.trim().toLowerCase();
  if (!raw) {
    return modeInput === 'fullstack' ? 'fullstack' : 'spa';
  }

  if (raw === 'tailwind' || raw === 'tw' || raw === 'tailwindcss') {
    return modeInput === 'fullstack' ? 'fullstack-tailwind' : 'spa-tailwind';
  }

  for (const tpl of STARTER_TEMPLATES) {
    if (tpl.id === raw || tpl.aliases.includes(raw)) {
      if (modeInput === 'fullstack' && tpl.id === 'spa') return 'fullstack';
      if (modeInput === 'fullstack' && tpl.id === 'spa-tailwind') return 'fullstack-tailwind';
      if (modeInput === 'spa' && tpl.id === 'fullstack') return 'spa';
      if (modeInput === 'spa' && tpl.id === 'fullstack-tailwind') return 'spa-tailwind';
      return tpl.id;
    }
  }

  const validList = STARTER_TEMPLATES.map((t) => t.id).join(', ');
  throw new Error(
    `Unknown Sea starter template "${templateInput}". Available templates: ${validList}`
  );
}

function prettierrcJson(): string {
  return (
    JSON.stringify(
      {
        plugins: ['prettier-plugin-sea'],
        semi: true,
        singleQuote: true,
        tabWidth: 2,
        trailingComma: 'es5',
      },
      null,
      2
    ) + '\n'
  );
}

function tsconfigJson(includeDirs: string[]): string {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          types: ['@sea/types/sea', '@sea/types/sfc'],
        },
        include: includeDirs,
      },
      null,
      2
    ) + '\n'
  );
}

function indexHtml(title: string, extraHead = ''): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>${extraHead}
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`;
}

function baseScripts(isFullstack: boolean): Record<string, string> {
  return {
    dev: 'sea dev',
    build: isFullstack ? 'sea build --adapter node' : 'sea build',
    preview: 'sea preview',
    ...(isFullstack ? { start: 'node build/index.js' } : {}),
    check: 'sea check',
    'check:tsc': 'sea check --tsc',
    typecheck: 'sea-check',
    format: 'sea format',
    'format:check': 'sea format --check',
    lint: 'sea lint',
  };
}

function sq(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function buildTemplateFiles(
  templateId: StarterTemplateId,
  projectName: string,
  options: BuildTemplateOptions = {}
): Record<string, string> {
  const scope = normalizePackageScope(options.scope) ?? detectCliPackageScope();
  const rawFiles = buildCanonicalTemplateFiles(templateId, projectName);
  const rewritten: Record<string, string> = {};
  for (const [relPath, content] of Object.entries(rawFiles)) {
    rewritten[relPath] = rewriteTemplatePackageScope(content, scope);
  }
  return rewritten;
}

function buildCanonicalTemplateFiles(
  templateId: StarterTemplateId,
  projectName: string
): Record<string, string> {
  const commonDevDeps = {
    '@sea/cli': '^0.1.1',
    '@sea/types': '^0.1.1',
    '@sea/vite-plugin': '^0.1.1',
    prettier: '^3.10.1',
    'prettier-plugin-sea': '^0.1.1',
    typescript: '^7.0.2',
    vite: '^8.0.0',
  };

  if (templateId === 'spa') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: '0.1.1',
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': '^0.1.1',
              '@sea/reactivity': '^0.1.1',
              '@sea/runtime': '^0.1.1',
            },
            devDependencies: commonDevDeps,
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src']),
      'vite.config.ts': `import { defineConfig } from 'vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea()],
});
`,
      'index.html': indexHtml(projectName),
      'src/main.ts': `import { mount } from '@sea/runtime';
import App from './App.sea';

mount(App, '#app');
`,
      'src/App.sea': `<script lang="ts">
  let count = state(0);
  const doubled = derive(() => count * 2);

  function increment() {
    count++;
  }
</script>

<template>
  <main class="shell">
    <h1>${projectName}</h1>
    <p>Count: {count} (double: {doubled})</p>
    <button onclick={increment}>Increment</button>
  </main>
</template>

<style>
  .shell {
    font-family: system-ui, sans-serif;
    max-width: 640px;
    margin: 48px auto;
    padding: 24px;
  }
</style>
`,
    };
  }

  if (templateId === 'spa-tailwind') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: '0.1.1',
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': '^0.1.1',
              '@sea/reactivity': '^0.1.1',
              '@sea/runtime': '^0.1.1',
            },
            devDependencies: {
              ...commonDevDeps,
              '@tailwindcss/vite': '^4.3.3',
              tailwindcss: '^4.3.3',
            },
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src']),
      'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea(), tailwindcss()],
});
`,
      'index.html': indexHtml(`${projectName} — Sea + Tailwind v4`),
      'src/index.css': `@import "tailwindcss";
`,
      'src/main.ts': `import './index.css';
import { mount } from '@sea/runtime';
import App from './App.sea';

mount(App, '#app');
`,
      'src/App.sea': `<script lang="ts">
  import { fade } from '@sea/runtime';

  const appName = ${sq(projectName)};
  let name = state('Navigator');
  let count = state(1);
  let showTip = state(true);
  const summary = derive(() => \`Hello, \${name} · Step #\${count}\`);
</script>

<template>
  <main
    class="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6"
  >
    <section
      class="w-full max-w-lg rounded-2xl border border-cyan-900/60 bg-slate-900/90 p-7 space-y-5 shadow-xl"
    >
      <header class="space-y-1">
        <p class="text-xs font-mono text-cyan-400">Sea SPA · Tailwind CSS v4</p>
        <h1 class="text-2xl font-bold tracking-tight text-white">
          {appName}
        </h1>
        <p class="text-sm text-slate-300">{summary}</p>
      </header>

      <div class="space-y-2">
        <label
          class="block text-xs font-medium text-slate-400"
          for="pilot-name"
        >
          Your Name
        </label>
        <input
          id="pilot-name"
          type="text"
          bind:value={name}
          class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
        />
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onclick={() => {
            count++;
          }}
          class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors cursor-pointer"
        >
          Increment ({count})
        </button>
        <button
          type="button"
          onclick={() => {
            showTip = !showTip;
          }}
          class="rounded-lg border border-slate-700 hover:border-cyan-600 px-4 py-2 text-sm font-medium text-slate-200 transition-colors cursor-pointer"
        >
          {showTip ? 'Hide Tip' : 'Show Tip'}
        </button>
      </div>

      {#if showTip}
        <p
          transition:fade={{ duration: 150 }}
          class="rounded-lg border border-cyan-900/50 bg-cyan-950/30 p-3 text-xs text-cyan-200"
        >
          Edit src/App.sea to compose Tailwind v4 utilities alongside zero-VDOM signals.
        </p>
      {/if}
    </section>
  </main>
</template>
`,
    };
  }

  if (templateId === 'spa-dashboard') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: '0.1.1',
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': '^0.1.1',
              '@sea/reactivity': '^0.1.1',
              '@sea/router': '^0.1.1',
              '@sea/runtime': '^0.1.1',
            },
            devDependencies: {
              ...commonDevDeps,
              '@tailwindcss/vite': '^4.3.3',
              tailwindcss: '^4.3.3',
            },
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src']),
      'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea({ router: false }), tailwindcss()],
});
`,
      'index.html': indexHtml(`${projectName} — Sea SPA Dashboard`),
      'src/index.css': `@import "tailwindcss";
`,
      'src/stores/dashboard.ts': `import { computed, signal } from '@sea/reactivity';

export interface ServiceMetric {
  id: string;
  name: string;
  region: string;
  latencyMs: number;
  status: 'healthy' | 'degraded';
}

export const services = signal<ServiceMetric[]>([
  { id: 'edge-api', name: 'Edge Gateway', region: 'sin-01', latencyMs: 18, status: 'healthy' },
  { id: 'auth-core', name: 'Auth Session Store', region: 'fra-02', latencyMs: 24, status: 'healthy' },
  { id: 'media-cdn', name: 'Asset Optimizer', region: 'iad-01', latencyMs: 63, status: 'degraded' },
]);

export const healthyCount = computed(
  () => services.get().filter((item) => item.status === 'healthy').length
);

export function toggleServiceStatus(id: string): void {
  services.update((list) =>
    list.map((item) =>
      item.id === id
        ? { ...item, status: item.status === 'healthy' ? 'degraded' : 'healthy' }
        : item
    )
  );
}
`,
      'src/main.ts': `import './index.css';
import { mount } from '@sea/runtime';
import { createRouter } from '@sea/router';
import App from './App.sea';
import OverviewPage from './pages/Overview.sea';
import ActivityPage from './pages/Activity.sea';

export const router = createRouter({
  viewTransition: true,
  routes: [
    { path: '/', component: OverviewPage },
    { path: '/activity', component: ActivityPage },
  ],
});

mount(App, '#app');
`,
      'src/App.sea': `<script lang="ts">
  import { Link, RouterView } from '@sea/router';
  import { healthyCount, services } from './stores/dashboard';

  const appName = ${sq(projectName)};
  const healthy = derive(() => healthyCount.get());
  const total = derive(() => services.get().length);
</script>

<template>
  <div
    class="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row"
  >
    <aside
      class="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-800 bg-slate-900/80 p-5 flex flex-col justify-between gap-6"
    >
      <div class="space-y-5">
        <div>
          <p class="text-xs font-mono text-cyan-400">Sea SPA Dashboard</p>
          <h1 class="text-lg font-bold text-white">{appName}</h1>
        </div>
        <nav class="flex md:flex-col gap-2 text-sm">
          <Link
            to="/"
            activeClass="bg-cyan-500/15 text-cyan-300 border-cyan-700/60"
            class="rounded-lg border border-transparent px-3 py-2 font-medium text-slate-300 hover:bg-slate-800"
          >
            Overview
          </Link>
          <Link
            to="/activity"
            activeClass="bg-cyan-500/15 text-cyan-300 border-cyan-700/60"
            class="rounded-lg border border-transparent px-3 py-2 font-medium text-slate-300 hover:bg-slate-800"
          >
            Live Feed
          </Link>
        </nav>
      </div>
      <div
        class="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400"
      >
        Healthy nodes: <strong class="text-cyan-300 font-mono">
          {healthy}/{total}
        </strong>
      </div>
    </aside>
    <main class="flex-1 p-6 lg:p-8 max-w-5xl">
      <RouterView />
    </main>
  </div>
</template>
`,
      'src/pages/Overview.sea': `<script lang="ts">
  import { services, toggleServiceStatus } from '../stores/dashboard';

  let search = state('');

  const filtered = derive(() => {
    const q = search.trim().toLowerCase();
    const list = services.get();
    return q
      ? list.filter(
          (s) => s.name.toLowerCase().includes(q) || s.region.includes(q)
        )
      : list;
  });
</script>

<template>
  <section class="space-y-6">
    <header
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div>
        <h2 class="text-2xl font-bold text-white">Service Overview</h2>
        <p class="text-sm text-slate-400">
          Filter nodes or toggle health status in real time.
        </p>
      </div>
      <input
        type="search"
        bind:value={search}
        placeholder="Filter by name or region..."
        class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
      />
    </header>

    <div
      class="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70"
    >
      <table class="w-full text-left text-sm">
        <thead
          class="border-b border-slate-800 text-xs font-mono uppercase text-slate-400"
        >
          <tr>
            <th class="px-4 py-3">Service</th>
            <th class="px-4 py-3">Region</th>
            <th class="px-4 py-3">Latency</th>
            <th class="px-4 py-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800/80">
          {#each filtered as item (item.id)}
            <tr>
              <td class="px-4 py-3 font-medium text-white">{item.name}</td>
              <td class="px-4 py-3 font-mono text-xs text-slate-400">
                {item.region}
              </td>
              <td class="px-4 py-3 font-mono tabular-nums text-cyan-300">
                {item.latencyMs} ms
              </td>
              <td class="px-4 py-3 text-right">
                <button
                  type="button"
                  onclick={() => toggleServiceStatus(item.id)}
                  class="rounded-md border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-cyan-500 cursor-pointer"
                >
                  {item.status}
                </button>
              </td>
            </tr>
          {:else}
            <tr>
              <td colspan="4" class="px-4 py-6 text-center text-slate-400">
                No matching nodes.
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
</template>
`,
      'src/pages/Activity.sea': `<script lang="ts">
  import { createResource } from '@sea/runtime';

  let refreshNonce = state(1);

  const snapshot = createResource(
    () => refreshNonce,
    async (tick) => {
      await new Promise((r) => setTimeout(r, 120));
      return {
        tick,
        checkedAt: new Date().toLocaleTimeString(),
      };
    }
  );
</script>

<template>
  <section class="space-y-4">
    <h2 class="text-2xl font-bold text-white">Live Telemetry Check</h2>
    <div
      class="rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
    >
      {#if snapshot.loading()}
        <p class="text-sm text-slate-400">Refreshing status...</p>
      {:else if snapshot()}
        <p class="text-sm text-slate-200">
          Check #{snapshot()!.tick} completed at {snapshot()!.checkedAt}.
        </p>
      {/if}
      <button
        type="button"
        onclick={() => {
          refreshNonce++;
        }}
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 cursor-pointer"
      >
        Run Check
      </button>
    </div>
  </section>
</template>
`,
    };
  }

  if (templateId === 'fullstack') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: '0.1.1',
            type: 'module',
            scripts: baseScripts(true),
            dependencies: {
              '@sea/dom': '^0.1.1',
              '@sea/kit': '^0.1.1',
              '@sea/reactivity': '^0.1.1',
              '@sea/router': '^0.1.1',
              '@sea/runtime': '^0.1.1',
              '@sea/server': '^0.1.1',
            },
            devDependencies: commonDevDeps,
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src', '.sea/types']),
      'vite.config.ts': `import { defineConfig } from 'vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea({ fullstack: 'auto' })],
});
`,
      'sea.config.ts': `import { defineConfig } from '@sea/kit';
import { adapterAuto } from '@sea/kit/adapter-auto';

export default defineConfig({
  kit: {
    adapter: adapterAuto(),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
`,
      'index.html': indexHtml(`${projectName} — Sea Fullstack`),
      'src/main.ts': `import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
`,
      'src/hooks.server.ts': `import type { Handle } from '@sea/kit';

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.startedAt = Date.now();
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  return response;
};
`,
      'src/pages/layout.sea': `<script lang="ts">
  import { Link } from '@sea/router';

  const appName = ${sq(projectName)};
</script>

<template>
  <div class="fs-shell">
    <header class="fs-header">
      <Link to="/" class="fs-brand">{appName}</Link>
      <a href="/api/health">API Health</a>
    </header>
    <main>
      <slot />
    </main>
  </div>
</template>

<style>
  .fs-shell {
    font-family: system-ui, sans-serif;
    max-width: 720px;
    margin: 0 auto;
    padding: 24px 16px 48px;
  }
  .fs-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    margin-bottom: 24px;
    border-bottom: 1px solid #cbd5e1;
  }
  .fs-brand {
    font-weight: 700;
    color: #0e7490;
    text-decoration: none;
  }
</style>
`,
      'src/pages/index.server.ts': `import { fail } from '@sea/server/kit';
import type { Actions, PageServerLoad } from './$types';

const notes: string[] = ['Welcome to Sea Fullstack'];

export const load: PageServerLoad = async () => {
  return {
    notes: [...notes],
  };
};

export const actions: Actions = {
  add: async ({ request }) => {
    const form = await request.formData();
    const text = String(form.get('note') ?? '').trim();
    if (!text) {
      return fail(400, { message: 'Please enter a short note.' });
    }
    notes.unshift(text);
    return { added: text };
  },
};
`,
      'src/pages/index.sea': `<script lang="ts">
  import { Form, useActionData, useLoaderData } from '@sea/router';
  import type { ActionData, PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  const form = derive(() => useActionData<ActionData & { message?: string }>());
</script>

<template>
  <section class="stack">
    <h1>Server-Rendered Notes</h1>
    {#if form?.message}
      <p class="error">{form.message}</p>
    {/if}
    <Form method="post" action="?/add" resetOnSuccess={true} class="row">
      <input name="note" placeholder="Write a note..." required />
      <button type="submit">Save</button>
    </Form>
    <ul>
      {#each data.notes as item}
        <li>{item}</li>
      {/each}
    </ul>
  </section>
</template>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .error {
    color: #dc2626;
    font-size: 13px;
  }
</style>
`,
      'src/pages/api/health.ts': `import { json } from '@sea/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, framework: 'sea', mode: 'fullstack' });
}
`,
    };
  }

  if (templateId === 'fullstack-tailwind') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: '0.1.1',
            type: 'module',
            scripts: baseScripts(true),
            dependencies: {
              '@sea/dom': '^0.1.1',
              '@sea/kit': '^0.1.1',
              '@sea/reactivity': '^0.1.1',
              '@sea/router': '^0.1.1',
              '@sea/runtime': '^0.1.1',
              '@sea/server': '^0.1.1',
            },
            devDependencies: {
              ...commonDevDeps,
              '@tailwindcss/vite': '^4.3.3',
              tailwindcss: '^4.3.3',
            },
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src', '.sea/types']),
      'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea({ fullstack: 'auto' }), tailwindcss()],
});
`,
      'sea.config.ts': `import { defineConfig } from '@sea/kit';
import { adapterAuto } from '@sea/kit/adapter-auto';

export default defineConfig({
  kit: {
    adapter: adapterAuto(),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
`,
      'index.html': indexHtml(`${projectName} — Fullstack + Tailwind v4`),
      'src/index.css': `@import "tailwindcss";
`,
      'src/main.ts': `import './index.css';
import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
`,
      'src/pages/layout.sea': `<script lang="ts">
  import { Link } from '@sea/router';

  const appName = ${sq(projectName)};
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header
      class="border-b border-slate-800 px-6 py-4 flex items-center justify-between max-w-4xl mx-auto"
    >
      <Link to="/" class="font-bold text-cyan-400">{appName}</Link>
      <span class="text-xs font-mono text-slate-400">
        SSR · Tailwind CSS v4
      </span>
    </header>
    <main class="max-w-4xl mx-auto px-6 py-8">
      <slot />
    </main>
  </div>
</template>
`,
      'src/pages/index.server.ts': `import { fail } from '@sea/server/kit';
import type { Actions, PageServerLoad } from './$types';

const entries: string[] = ['Built with Sea Fullstack + Tailwind v4'];

export const load: PageServerLoad = async () => ({
  entries: [...entries],
});

export const actions: Actions = {
  post: async ({ request }) => {
    const form = await request.formData();
    const message = String(form.get('message') ?? '').trim();
    if (message.length < 2) {
      return fail(400, { error: 'Message must be at least 2 characters.' });
    }
    entries.unshift(message);
    return { saved: true };
  },
};
`,
      'src/pages/index.sea': `<script lang="ts">
  import { Form, useActionData, useLoaderData } from '@sea/router';
  import type { ActionData, PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  const form = derive(() => useActionData<ActionData & { error?: string }>());
</script>

<template>
  <section class="space-y-6">
    <h1 class="text-2xl font-bold text-white">Fullstack + Tailwind v4</h1>
    {#if form?.error}
      <p
        class="rounded-lg border border-red-800 bg-red-950/40 px-3 py-2 text-xs text-red-300"
      >
        {form.error}
      </p>
    {/if}
    <Form
      method="post"
      action="?/post"
      resetOnSuccess={true}
      class="flex gap-2"
    >
      <input
        name="message"
        placeholder="Post an update..."
        class="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
      />
      <button
        type="submit"
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
      >
        Publish
      </button>
    </Form>
    <ul class="space-y-2">
      {#each data.entries as entry}
        <li
          class="rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-200"
        >
          {entry}
        </li>
      {/each}
    </ul>
  </section>
</template>
`,
      'src/pages/api/health.ts': `import { json } from '@sea/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, style: 'tailwind-v4' });
}
`,
    };
  }

  // fullstack-auth-db: Sea Fullstack + Sea Auth (@sea-auth/seakit) + Drizzle ORM (SQLite) + Tailwind v4
  return {
    'package.json':
      JSON.stringify(
        {
          name: projectName,
          private: true,
          version: '0.1.1',
          type: 'module',
          scripts: {
            ...baseScripts(true),
            'db:generate': 'drizzle-kit generate',
            'db:migrate': 'drizzle-kit migrate',
            'auth:schema':
              'sea-auth generate --orm drizzle --provider sqlite --out src/db/auth-schema.ts',
          },
          dependencies: {
            '@libsql/client': '^0.15.0',
            '@sea-auth/client': '^0.1.0',
            '@sea-auth/drizzle': '^0.1.0',
            '@sea-auth/rbac': '^0.1.0',
            '@sea-auth/seakit': '^0.1.0',
            '@sea/dom': '^0.1.1',
            '@sea/kit': '^0.1.1',
            '@sea/reactivity': '^0.1.1',
            '@sea/router': '^0.1.1',
            '@sea/runtime': '^0.1.1',
            '@sea/server': '^0.1.1',
            'drizzle-orm': '^0.43.0',
            'sea-auth': '^0.1.0',
          },
          devDependencies: {
            ...commonDevDeps,
            '@tailwindcss/vite': '^4.3.3',
            'drizzle-kit': '^0.31.0',
            tailwindcss: '^4.3.3',
          },
        },
        null,
        2
      ) + '\n',
    '.env.example': `DATABASE_URL=file:./local.db
SEA_AUTH_SECRET=replace-with-a-long-random-secret-key
PUBLIC_APP_NAME=${projectName}
`,
    '.prettierrc': prettierrcJson(),
    'tsconfig.json': tsconfigJson(['src', '.sea/types']),
    'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea({ fullstack: 'auto' }), tailwindcss()],
});
`,
    'sea.config.ts': `import { defineConfig } from '@sea/kit';
import { adapterAuto } from '@sea/kit/adapter-auto';

export default defineConfig({
  kit: {
    adapter: adapterAuto(),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
`,
    'drizzle.config.ts': `import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: process.env.DATABASE_URL || 'file:./local.db',
  },
});
`,
    'index.html': indexHtml(`${projectName} — Sea Auth + Drizzle ORM`),
    'src/index.css': `@import "tailwindcss";
`,
    'src/main.ts': `import './index.css';
import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
`,
    'src/db/schema.ts': `import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  ownerId: text('owner_id').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
`,
    'src/db/index.ts': `import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { env } from '@sea/env/dynamic/private';
import * as schema from './schema';

const client = createClient({
  url: env.DATABASE_URL || 'file:./local.db',
});

export const db = drizzle(client, { schema });
`,
    'src/lib/server/auth.ts': `import { SeaAuth } from 'sea-auth';
import { drizzleAdapter } from '@sea-auth/drizzle';
import { rbacPlugin } from '@sea-auth/rbac';
import { env } from '@sea/env/dynamic/private';
import { db } from '../../db';
import * as schema from '../../db/schema';

export const auth = SeaAuth({
  appName: '${projectName}',
  basePath: '/api/auth',
  secret: env.SEA_AUTH_SECRET || 'dev-secret-change-in-production',
  trustedOrigins: ['http://localhost:3000'],
  database: drizzleAdapter(db, {
    provider: 'sqlite',
    schema,
  }),
  emailAndPassword: { enabled: true },
  plugins: [rbacPlugin()],
});

await auth.init();
`,
    'src/hooks.server.ts': `import { sequence, type Handle } from '@sea/kit';
import { createSeaAuthHandle } from '@sea-auth/seakit';
import { auth } from './lib/server/auth';

const attachHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  return response;
};

export const handle = sequence(createSeaAuthHandle(auth), attachHeaders);
`,
    'src/pages/layout.sea': `<script lang="ts">
  import { Link } from '@sea/router';

  const appName = ${sq(projectName)};
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header
      class="border-b border-slate-800 px-6 py-4 flex items-center justify-between max-w-4xl mx-auto"
    >
      <Link to="/" class="font-bold text-cyan-400">{appName}</Link>
      <nav class="flex items-center gap-4 text-sm text-slate-300">
        <Link to="/">Home</Link>
        <Link to="/dashboard">Dashboard</Link>
        <Link to="/login">Sign In</Link>
      </nav>
    </header>
    <main class="max-w-4xl mx-auto px-6 py-8">
      <slot />
    </main>
  </div>
</template>
`,
    'src/pages/index.sea': `<script lang="ts">
  import { Link } from '@sea/router';
</script>

<template>
  <section class="space-y-4">
    <p class="text-xs font-mono text-cyan-400">
      Sea Fullstack · Sea Auth + Drizzle ORM
    </p>
    <h1 class="text-3xl font-bold text-white">
      Ready for Production Auth &amp; Database
    </h1>
    <p class="text-slate-300 max-w-2xl">
      Sessions, RBAC permissions, and Drizzle ORM queries run strictly on the server while browser pages stay lean.
    </p>
    <div class="flex gap-3 pt-2">
      <Link
        to="/login"
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950"
      >
        Open Sign In
      </Link>
      <Link
        to="/dashboard"
        class="rounded-lg border border-slate-700 hover:border-cyan-500 px-4 py-2 text-sm font-medium text-slate-200"
      >
        Protected Dashboard
      </Link>
    </div>
  </section>
</template>
`,
    'src/pages/login.sea': `<script lang="ts">
  import { createAuthClient } from '@sea-auth/client';
  import { useRouter } from '@sea/router';

  const authClient = createAuthClient({ basePath: '/api/auth' });
  const router = useRouter();

  let email = state('');
  let password = state('');
  let errorMsg = state<string | null>(null);
  let busy = state(false);

  async function submitLogin() {
    busy = true;
    errorMsg = null;
    const { error } = await authClient.signIn({ email, password });
    busy = false;
    if (error) {
      errorMsg = error.message;
      return;
    }
    await router.navigate('/dashboard', { replace: true });
  }
</script>

<template>
  <form
    class="max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4"
    onsubmit|preventDefault={submitLogin}
  >
    <h1 class="text-xl font-bold text-white">Sign In</h1>
    {#if errorMsg}
      <p
        class="rounded-lg border border-red-800 bg-red-950/40 px-3 py-2 text-xs text-red-300"
      >
        {errorMsg}
      </p>
    {/if}
    <input
      type="email"
      bind:value={email}
      placeholder="ada@example.com"
      required
      class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
    />
    <input
      type="password"
      bind:value={password}
      placeholder="Password"
      required
      class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
    />
    <button
      type="submit"
      disabled={busy}
      class="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
    >
      {busy ? 'Signing in...' : 'Sign In'}
    </button>
  </form>
</template>
`,
    'src/pages/dashboard.server.ts': `import { fail, redirect } from '@sea/kit';
import { requirePermission, requireSession } from '@sea-auth/seakit';
import { db } from '../db';
import { projects } from '../db/schema';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { user } = requireSession(event, { redirectTo: '/login', redirect });
  const rows = await db.select().from(projects);
  return { user, projects: rows };
};

export const actions: Actions = {
  createProject: async (event) => {
    const check = await requirePermission(event, 'projects:create', {
      asActionFailure: true,
      fail,
    });
    if ('status' in check) return check;

    const form = await event.request.formData();
    const name = String(form.get('name') ?? '').trim();
    if (!name) {
      return fail(400, { message: 'Project name is required.' });
    }

    await db.insert(projects).values({
      name,
      ownerId: check.user.id,
      createdAt: new Date(),
    });
    return { created: name };
  },
};
`,
    'src/pages/dashboard.sea': `<script lang="ts">
  import { Form, useActionData, useLoaderData } from '@sea/router';
  import type { ActionData, PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  const form = derive(() => useActionData<ActionData & { message?: string }>());
</script>

<template>
  <section class="space-y-6">
    <div>
      <h1 class="text-2xl font-bold text-white">Protected Dashboard</h1>
      <p class="text-sm text-slate-400">Signed in as {data.user.email}</p>
    </div>

    {#if form?.message}
      <p class="text-xs text-red-400">{form.message}</p>
    {/if}

    <Form
      method="post"
      action="?/createProject"
      resetOnSuccess={true}
      class="flex gap-2"
    >
      <input
        name="name"
        placeholder="New project name..."
        required
        class="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
      />
      <button
        type="submit"
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
      >
        Create
      </button>
    </Form>

    <ul class="space-y-2">
      {#each data.projects as item (item.id)}
        <li
          class="rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-200"
        >
          {item.name}
        </li>
      {:else}
        <li class="text-sm text-slate-400">
          No projects stored in Drizzle yet.
        </li>
      {/each}
    </ul>
  </section>
</template>
`,
    'src/pages/api/health.ts': `import { json } from '@sea/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, auth: 'sea-auth', orm: 'drizzle' });
}
`,
  };
}
