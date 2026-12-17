import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export type SeaArchitectureMode = 'spa' | 'fullstack';

export type DeployPreset = 'auto' | 'node' | 'docker' | 'cloudflare';

export type StarterTemplateId =
  | 'spa'
  | 'spa-tailwind'
  | 'spa-dashboard'
  | 'spa-pwa'
  | 'spa-capacitor'
  | 'fullstack'
  | 'fullstack-tailwind'
  | 'fullstack-auth-db'
  | 'fullstack-docker'
  | 'fullstack-cloudflare'
  | 'fullstack-node'
  | 'fullstack-production';

export interface StarterTemplateMeta {
  readonly id: StarterTemplateId;
  readonly mode: SeaArchitectureMode;
  readonly label: string;
  readonly description: string;
  readonly aliases: readonly string[];
  readonly defaultDeploy?: DeployPreset;
}

export interface BuildTemplateOptions {
  readonly scope?: string;
  readonly deploy?: DeployPreset;
}

export const DEFAULT_CANONICAL_SCOPE = '@sea';
export const DEFAULT_PUBLIC_SCOPE = '@sea-fr';
export const SEA_TEMPLATE_VERSION = '1.0.0-rc.1';
const SEA_TEMPLATE_RANGE = `^${SEA_TEMPLATE_VERSION}`;

const SEA_SCOPED_PACKAGE_NAMES = [
  'cli',
  'compiler',
  'create',
  'devtools',
  'dom',
  'env',
  'forms',
  'i18n',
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

export function normalizeDeployPreset(raw?: string): DeployPreset | undefined {
  const val = raw?.trim().toLowerCase();
  if (!val) return undefined;
  if (val === 'docker' || val === 'container') return 'docker';
  if (
    val === 'cloudflare' ||
    val === 'cf' ||
    val === 'workers' ||
    val === 'pages' ||
    val === 'cloudflare-pages'
  ) {
    return 'cloudflare';
  }
  if (val === 'node' || val === 'nodejs' || val === 'ssr-node') return 'node';
  if (val === 'auto') return 'auto';
  throw new Error(
    `Unknown deploy preset "${raw}". Available deploy presets: auto, node, docker, cloudflare.`
  );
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
    id: 'spa-pwa',
    mode: 'spa',
    label: 'Offline-First PWA',
    description: 'Installable Progressive Web App with vite-plugin-pwa, Workbox offline caching, manifest, icons, and install prompt.',
    aliases: ['pwa', 'offline', 'offline-first', 'pwa-offline'],
  },
  {
    id: 'spa-capacitor',
    mode: 'spa',
    label: 'Capacitor Mobile App (iOS & Android)',
    description: 'Mobile-first SPA wrapped with Capacitor v7 (iOS/Android), safe-area viewport, and native bridge utilities.',
    aliases: ['capacitor', 'mobile', 'ios', 'android', 'ios-android', 'capacitor-mobile'],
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
    label: 'Fullstack + Kit Auth + Drizzle ORM',
    description: 'Production fullstack app with @sea/kit/auth (AES-256-GCM sessions, RBAC), @sea/forms, and Drizzle ORM (SQLite).',
    aliases: ['auth', 'auth-db', 'sea-auth', 'drizzle', 'fullstack-auth'],
  },
  {
    id: 'fullstack-docker',
    mode: 'fullstack',
    label: 'Fullstack + Docker Production',
    description: 'Production Node SSR server with multi-stage Dockerfile, .dockerignore, docker-compose.yml, and healthcheck.',
    aliases: ['docker', 'container', 'ssr-docker'],
    defaultDeploy: 'docker',
  },
  {
    id: 'fullstack-cloudflare',
    mode: 'fullstack',
    label: 'Fullstack + Cloudflare Pages / Workers',
    description: 'Edge SSR app preconfigured with @sea/kit/adapter-cloudflare, wrangler.toml, KV ISR support, and edge headers.',
    aliases: ['cloudflare', 'cf', 'workers', 'cloudflare-pages'],
    defaultDeploy: 'cloudflare',
  },
  {
    id: 'fullstack-node',
    mode: 'fullstack',
    label: 'Fullstack + Node.js Server',
    description: 'Standalone production Node.js HTTP SSR server via @sea/kit/adapter-node with env template and /api/health.',
    aliases: ['node', 'nodejs', 'ssr-node'],
    defaultDeploy: 'node',
  },
  {
    id: 'fullstack-production',
    mode: 'fullstack',
    label: 'Fullstack Production Stack (Kit Auth + Forms + i18n + SQLite)',
    description: 'Complete production fullstack app combining @sea/kit/auth, per-route ISR, @sea/forms Standard Schema, @sea/i18n EN/ID localization, SQLite DB, and Tailwind v4.',
    aliases: ['production', 'prod', 'kit-forms-i18n-db', 'fullstack-stack'],
    defaultDeploy: 'node',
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
  const isFullstack = includeDirs.includes('.sea/types');
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
          ...(isFullstack ? { rootDirs: ['.', '.sea/types'] } : {}),
          types: ['@sea/types/sea', '@sea/types/sfc'],
        },
        include: isFullstack ? ['src', '.sea/*.d.ts', '.sea/types'] : includeDirs,
      },
      null,
      2
    ) + '\n'
  );
}

function indexHtml(title: string, extraHead = '', viewport = 'width=device-width, initial-scale=1.0'): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="${viewport}" />
    <title>${title}</title>${extraHead}
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`;
}

function baseScripts(isFullstack: boolean, buildAdapter: string = 'node'): Record<string, string> {
  return {
    dev: 'sea dev',
    build: isFullstack ? `sea build --adapter ${buildAdapter}` : 'sea build',
    preview: 'sea preview',
    ...(isFullstack && buildAdapter !== 'cloudflare' ? { start: 'node build/index.js' } : {}),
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

function makeShortPwaName(projectName: string): string {
  const cleaned = projectName
    .replace(/[^a-z0-9\s-_]/gi, ' ')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!cleaned) return 'Sea PWA';
  return cleaned.slice(0, 12).trim();
}

function makeCapacitorAppId(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .replace(/^[0-9]+/, '');
  return `dev.sea.${slug || 'mobileapp'}`;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

/**
 * Generates a valid RGBA PNG icon buffer with the Sea ocean-cyan badge motif.
 * Zero runtime native dependencies (uses Node.js built-in zlib).
 */
export function generatePngIconBytes(
  size: number,
  options: { readonly maskable?: boolean } = {}
): Uint8Array {
  const width = Math.max(16, Math.floor(size));
  const height = width;
  const stride = 1 + width * 4;
  const raw = new Uint8Array(stride * height);
  const cx = width / 2;
  const cy = height / 2;
  const outerR = options.maskable ? width * 0.34 : width * 0.42;
  const innerR = outerR * 0.62;
  const waveAmp = width * 0.055;
  const cornerRadius = options.maskable ? 0 : width * 0.2;

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      let insideRounded = true;
      if (cornerRadius > 0) {
        const dxEdge = Math.max(cornerRadius - x, x - (width - 1 - cornerRadius), 0);
        const dyEdge = Math.max(cornerRadius - y, y - (height - 1 - cornerRadius), 0);
        if (dxEdge * dxEdge + dyEdge * dyEdge > cornerRadius * cornerRadius) {
          insideRounded = false;
        }
      }

      if (!insideRounded) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Deep slate background (#020617)
      let r = 2;
      let g = 6;
      let b = 23;
      const a = 255;

      // Cyan outer ring (#06b6d4)
      if (dist <= outerR && dist >= innerR) {
        r = 6;
        g = 182;
        b = 212;
      } else if (dist < innerR) {
        // Wave crest inside circle (#22d3ee / #0e7490)
        const waveY = cy + Math.sin((x / width) * Math.PI * 3) * waveAmp;
        if (y >= waveY) {
          r = 14;
          g = 116;
          b = 144;
        } else {
          r = 15;
          g = 23;
          b = 42;
        }
        if (Math.abs(y - waveY) < Math.max(2, width * 0.025)) {
          r = 103;
          g = 232;
          b = 249;
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = pngChunk('IHDR', ihdr);
  const idatChunk = pngChunk('IDAT', compressed);
  const iendChunk = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let offset = 0;
  out.set(signature, offset);
  offset += signature.length;
  out.set(ihdrChunk, offset);
  offset += ihdrChunk.length;
  out.set(idatChunk, offset);
  offset += idatChunk.length;
  out.set(iendChunk, offset);
  return out;
}

export function buildTemplateAssets(templateId: StarterTemplateId): Record<string, Uint8Array> {
  if (templateId === 'spa-pwa') {
    return {
      'public/pwa-192x192.png': generatePngIconBytes(192),
      'public/pwa-512x512.png': generatePngIconBytes(512),
      'public/pwa-maskable-512x512.png': generatePngIconBytes(512, { maskable: true }),
      'public/apple-touch-icon.png': generatePngIconBytes(180),
    };
  }
  if (templateId === 'spa-capacitor') {
    return {
      'public/icon.png': generatePngIconBytes(512),
    };
  }
  return {};
}

export function buildTemplateFiles(
  templateId: StarterTemplateId,
  projectName: string,
  options: BuildTemplateOptions = {}
): Record<string, string> {
  const scope = normalizePackageScope(options.scope) ?? detectCliPackageScope();
  const rawFiles = buildCanonicalTemplateFiles(templateId, projectName);
  const meta = STARTER_TEMPLATES.find((item) => item.id === templateId)!;
  if (options.deploy) {
    applyDeployPresetOverlay(rawFiles, templateId, meta.mode, projectName, options.deploy);
  }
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
    '@sea/cli': SEA_TEMPLATE_RANGE,
    '@sea/types': SEA_TEMPLATE_RANGE,
    '@sea/vite-plugin': SEA_TEMPLATE_RANGE,
    prettier: '^3.10.1',
    'prettier-plugin-sea': SEA_TEMPLATE_RANGE,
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
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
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
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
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
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/router': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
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

  if (templateId === 'spa-pwa') {
    const shortName = makeShortPwaName(projectName);
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(false),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
            },
            devDependencies: {
              ...commonDevDeps,
              '@tailwindcss/vite': '^4.3.3',
              tailwindcss: '^4.3.3',
              'vite-plugin-pwa': '^2.0.0',
            },
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src']),
      'src/vite-env.d.ts': `/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
`,
      'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [
    sea(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'offline.html'],
      manifest: {
        id: '/',
        name: ${sq(projectName)},
        short_name: ${sq(shortName)},
        description: ${sq(`${projectName} — Offline-first Sea Progressive Web App`)},
        theme_color: '#06b6d4',
        background_color: '#020617',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\\/api\\//],
        runtimeCaching: [
          {
            urlPattern: /\\.(?:png|jpg|jpeg|svg|gif|webp|woff2)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'sea-static-assets',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
          {
            urlPattern: /^https?:\\/\\/.*\\/api\\//i,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'sea-api-cache',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 32,
                maxAgeSeconds: 60 * 60 * 24,
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
});
`,
      'index.html': indexHtml(
        `${projectName} — Offline-First PWA`,
        `
    <meta name="theme-color" content="#06b6d4" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="${shortName}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />`
      ),
      'public/icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="108" fill="#020617" />
  <circle cx="256" cy="256" r="168" fill="none" stroke="#06b6d4" stroke-width="34" />
  <path
    d="M128 272c38-40 76-40 114 0s76 40 114 0 76-40 114 0"
    fill="none"
    stroke="#22d3ee"
    stroke-width="26"
    stroke-linecap="round"
  />
</svg>
`,
      'public/offline.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${projectName} — Offline</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #020617;
        color: #f8fafc;
        font-family: system-ui, sans-serif;
        padding: 24px;
      }
      .card {
        max-width: 420px;
        border: 1px solid #1e293b;
        border-radius: 16px;
        background: #0f172a;
        padding: 24px;
      }
      button {
        margin-top: 12px;
        background: #06b6d4;
        color: #020617;
        border: none;
        border-radius: 8px;
        padding: 10px 16px;
        font-weight: 600;
        cursor: pointer;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>You are currently offline</h1>
      <p>Cached Sea assets and local notes remain accessible until connectivity returns.</p>
      <button onclick="window.location.reload()">Retry Connection</button>
    </main>
  </body>
</html>
`,
      'src/index.css': `@import "tailwindcss";
`,
      'src/lib/offline-store.ts': `export interface OfflineNote {
  id: string;
  text: string;
  synced: boolean;
  updatedAt: string;
}

const STORAGE_KEY = 'sea-pwa-notes-v1';

export function loadOfflineNotes(): OfflineNote[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineNote[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineNotes(notes: OfflineNote[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function flushPendingSync(notes: OfflineNote[]): OfflineNote[] {
  const next = notes.map((note) => (note.synced ? note : { ...note, synced: true }));
  saveOfflineNotes(next);
  return next;
}
`,
      'src/components/OfflineIndicator.sea': `<script lang="ts">
  import { onDestroy, onMount } from '@sea/runtime';

  let { pendingCount = 0 }: { pendingCount?: number } = props();
  let online = state(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  function syncNetwork() {
    online = typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  onMount(() => {
    window.addEventListener('online', syncNetwork);
    window.addEventListener('offline', syncNetwork);
  });

  onDestroy(() => {
    window.removeEventListener('online', syncNetwork);
    window.removeEventListener('offline', syncNetwork);
  });
</script>

<template>
  <div
    class="rounded-xl border px-3.5 py-2 text-xs flex items-center justify-between gap-3"
    role="status"
    aria-live="polite"
  >
    <span
      class={online
        ? 'text-emerald-300 font-medium'
        : 'text-amber-300 font-medium'}
    >
      {online
        ? 'Online · Service Worker Ready'
        : 'Offline Mode · Working Locally'}
    </span>
    {#if pendingCount > 0}
      <span class="font-mono text-cyan-300">{pendingCount} queued</span>
    {/if}
  </div>
</template>
`,
      'src/components/PWAInstallButton.sea': `<script lang="ts">
  import { onDestroy, onMount } from '@sea/runtime';

  interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  }

  let deferredPrompt = state<BeforeInstallPromptEvent | null>(null);
  let installed = state(false);
  let showIosHint = state(false);

  const isIosSafari = () =>
    typeof navigator !== 'undefined' &&
    /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !/crios|fxios/i.test(navigator.userAgent);

  function handleBeforeInstall(event: Event) {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
  }

  function handleInstalled() {
    installed = true;
    deferredPrompt = null;
  }

  async function installApp() {
    if (!deferredPrompt) {
      if (isIosSafari()) {
        showIosHint = !showIosHint;
      }
      return;
    }
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      installed = true;
    }
    deferredPrompt = null;
  }

  onMount(() => {
    if (typeof window === 'undefined') return;
    installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
  });

  onDestroy(() => {
    if (typeof window === 'undefined') return;
    window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    window.removeEventListener('appinstalled', handleInstalled);
  });
</script>

<template>
  <div class="flex flex-col items-end gap-2">
    {#if !installed && (deferredPrompt || isIosSafari())}
      <button
        type="button"
        onclick={installApp}
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors cursor-pointer"
      >
        Install App
      </button>
    {:else if installed}
      <span class="text-xs font-mono text-emerald-400">Installed PWA</span>
    {/if}

    {#if showIosHint}
      <p
        class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 max-w-xs"
      >
        Tap Share in Safari and select Add to Home Screen to install.
      </p>
    {/if}
  </div>
</template>
`,
      'src/main.ts': `import './index.css';
import { mount } from '@sea/runtime';
import App from './App.sea';

mount(App, '#app');
`,
      'src/App.sea': `<script lang="ts">
  import { onDestroy, onMount } from '@sea/runtime';
  import OfflineIndicator from './components/OfflineIndicator.sea';
  import PWAInstallButton from './components/PWAInstallButton.sea';
  import {
    flushPendingSync,
    loadOfflineNotes,
    saveOfflineNotes,
    type OfflineNote,
  } from './lib/offline-store';

  const appName = ${sq(projectName)};
  let draft = state('');
  let notes = state<OfflineNote[]>(loadOfflineNotes());
  const pendingCount = derive(() => notes.filter((n) => !n.synced).length);

  function addNote() {
    const text = draft.trim();
    if (!text) return;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const next: OfflineNote[] = [
      {
        id: String(Date.now()),
        text,
        synced: online,
        updatedAt: new Date().toLocaleTimeString(),
      },
      ...notes,
    ];
    notes = next;
    saveOfflineNotes(next);
    draft = '';
  }

  function handleReconnect() {
    notes = flushPendingSync(notes);
  }

  onMount(() => {
    window.addEventListener('online', handleReconnect);
  });

  onDestroy(() => {
    window.removeEventListener('online', handleReconnect);
  });
</script>

<template>
  <main
    class="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-5"
  >
    <section
      class="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-5 shadow-xl"
    >
      <header class="flex items-start justify-between gap-4">
        <div>
          <p class="text-xs font-mono text-cyan-400">Sea Offline-First PWA</p>
          <h1 class="text-2xl font-bold text-white">{appName}</h1>
        </div>
        <PWAInstallButton />
      </header>

      <OfflineIndicator pendingCount={pendingCount} />

      <form onsubmit|preventDefault={addNote} class="flex gap-2">
        <input
          type="text"
          bind:value={draft}
          placeholder="Add an offline-ready note..."
          class="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
        />
        <button
          type="submit"
          class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
        >
          Save
        </button>
      </form>

      <ul class="space-y-2">
        {#each notes as note (note.id)}
          <li
            class="rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 flex items-center justify-between text-sm"
          >
            <span class="text-slate-100">{note.text}</span>
            <span
              class={note.synced
                ? 'text-xs font-mono text-emerald-400'
                : 'text-xs font-mono text-amber-300'}
            >
              {note.synced ? 'synced' : 'queued'}
            </span>
          </li>
        {:else}
          <li class="text-xs text-slate-400">
            Notes are cached locally and sync automatically when online.
          </li>
        {/each}
      </ul>
    </section>
  </main>
</template>
`,
    };
  }

  if (templateId === 'spa-capacitor') {
    const appId = makeCapacitorAppId(projectName);
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: {
              ...baseScripts(false),
              'mobile:sync': 'npm run build && cap sync',
              'mobile:add:android': 'cap add android',
              'mobile:add:ios': 'cap add ios',
              'mobile:android': 'npm run build && cap sync android && cap open android',
              'mobile:ios': 'npm run build && cap sync ios && cap open ios',
            },
            dependencies: {
              '@capacitor/app': '^7.0.0',
              '@capacitor/core': '^7.0.0',
              '@capacitor/status-bar': '^7.0.0',
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
            },
            devDependencies: {
              ...commonDevDeps,
              '@capacitor/android': '^7.0.0',
              '@capacitor/cli': '^7.0.0',
              '@capacitor/ios': '^7.0.0',
              '@tailwindcss/vite': '^4.3.3',
              tailwindcss: '^4.3.3',
            },
          },
          null,
          2
        ) + '\n',
      '.prettierrc': prettierrcJson(),
      'tsconfig.json': tsconfigJson(['src']),
      'capacitor.config.ts': `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: ${sq(appId)},
  appName: ${sq(projectName)},
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#020617',
      overlaysWebView: false,
    },
  },
};

export default config;
`,
      'vite.config.ts': `import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea(), tailwindcss()],
});
`,
      'index.html': indexHtml(
        `${projectName} — Mobile App`,
        `
    <meta name="theme-color" content="#020617" />
    <meta name="apple-mobile-web-app-capable" content="yes" />`,
        'width=device-width, initial-scale=1.0, viewport-fit=cover'
      ),
      'src/index.css': `@import "tailwindcss";

.safe-top {
  padding-top: max(16px, env(safe-area-inset-top));
}

.safe-bottom {
  padding-bottom: max(16px, env(safe-area-inset-bottom));
}
`,
      'src/lib/mobile.ts': `import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export interface MobileRuntimeInfo {
  platform: string;
  native: boolean;
}

export function getMobileRuntimeInfo(): MobileRuntimeInfo {
  try {
    return {
      platform: Capacitor.getPlatform(),
      native: Capacitor.isNativePlatform(),
    };
  } catch {
    return { platform: 'web', native: false };
  }
}

export async function initMobileBridge(onBackButton?: () => void): Promise<() => void> {
  let removeBackListener: (() => Promise<void>) | null = null;

  try {
    if (Capacitor.isNativePlatform()) {
      await StatusBar.setStyle({ style: Style.Dark });
      const handle = await App.addListener('backButton', ({ canGoBack }) => {
        if (onBackButton) {
          onBackButton();
          return;
        }
        if (canGoBack) {
          window.history.back();
        }
      });
      removeBackListener = () => handle.remove();
    }
  } catch {
    // Running outside Capacitor WebView (desktop browser preview)
  }

  return () => {
    if (removeBackListener) {
      void removeBackListener();
    }
  };
}
`,
      'src/main.ts': `import './index.css';
import { mount } from '@sea/runtime';
import App from './App.sea';

mount(App, '#app');
`,
      'src/App.sea': `<script lang="ts">
  import { onDestroy, onMount } from '@sea/runtime';
  import { getMobileRuntimeInfo, initMobileBridge } from './lib/mobile';

  type MobileTab = 'home' | 'device' | 'settings';

  const appName = ${sq(projectName)};
  const runtime = getMobileRuntimeInfo();
  let activeTab = state<MobileTab>('home');
  let hapticPulses = state(0);
  let cleanupBridge: (() => void) | null = null;

  function triggerPulse() {
    hapticPulses++;
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(15);
    }
  }

  onMount(async () => {
    cleanupBridge = await initMobileBridge(() => {
      activeTab = 'home';
    });
  });

  onDestroy(() => {
    cleanupBridge?.();
  });
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
    <header
      class="safe-top border-b border-slate-800 bg-slate-900/90 px-5 pb-3 flex items-center justify-between"
    >
      <div>
        <p class="text-xs font-mono text-cyan-400">Capacitor Mobile</p>
        <h1 class="text-lg font-bold text-white">{appName}</h1>
      </div>
      <span class="text-xs font-mono text-slate-300">
        {runtime.platform} · {runtime.native ? 'native' : 'browser'}
      </span>
    </header>

    <main class="flex-1 px-5 py-6 max-w-md w-full mx-auto space-y-4">
      {#if activeTab === 'home'}
        <section
          class="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
        >
          <h2 class="text-base font-semibold text-white">Mobile Workspace</h2>
          <p class="text-sm text-slate-300">
            Zero-VDOM reactivity running inside a safe-area Capacitor shell for iOS and Android.
          </p>
          <button
            type="button"
            onclick={triggerPulse}
            class="w-full rounded-xl bg-cyan-500 hover:bg-cyan-400 py-3 text-sm font-semibold text-slate-950 cursor-pointer"
          >
            Trigger Action ({hapticPulses})
          </button>
        </section>
      {:else if activeTab === 'device'}
        <section
          class="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2 text-sm"
        >
          <h2 class="text-base font-semibold text-white">Device Runtime</h2>
          <p class="text-slate-300">Platform: {runtime.platform}</p>
          <p class="text-slate-300">
            Native bridge active: {String(runtime.native)}
          </p>
        </section>
      {:else}
        <section
          class="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-2 text-sm"
        >
          <h2 class="text-base font-semibold text-white">Build Commands</h2>
          <p class="text-slate-300">
            Run npm run mobile:add:android or mobile:add:ios once, then npm run mobile:sync after changes.
          </p>
        </section>
      {/if}
    </main>

    <nav
      class="safe-bottom border-t border-slate-800 bg-slate-900/95 px-4 pt-2 grid grid-cols-3 gap-2"
    >
      <button
        type="button"
        onclick={() => {
          activeTab = 'home';
        }}
        class={activeTab === 'home'
          ? 'rounded-lg bg-cyan-500/15 py-2 text-xs font-semibold text-cyan-300 cursor-pointer'
          : 'rounded-lg py-2 text-xs font-medium text-slate-400 cursor-pointer'}
      >
        Home
      </button>
      <button
        type="button"
        onclick={() => {
          activeTab = 'device';
        }}
        class={activeTab === 'device'
          ? 'rounded-lg bg-cyan-500/15 py-2 text-xs font-semibold text-cyan-300 cursor-pointer'
          : 'rounded-lg py-2 text-xs font-medium text-slate-400 cursor-pointer'}
      >
        Device
      </button>
      <button
        type="button"
        onclick={() => {
          activeTab = 'settings';
        }}
        class={activeTab === 'settings'
          ? 'rounded-lg bg-cyan-500/15 py-2 text-xs font-semibold text-cyan-300 cursor-pointer'
          : 'rounded-lg py-2 text-xs font-medium text-slate-400 cursor-pointer'}
      >
        Setup
      </button>
    </nav>
  </div>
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
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(true),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/kit': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/router': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
              '@sea/server': SEA_TEMPLATE_RANGE,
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

export const load = (async () => {
  return {
    notes: [...notes],
  };
}) satisfies PageServerLoad;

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
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(true),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/kit': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/router': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
              '@sea/server': SEA_TEMPLATE_RANGE,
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

export const load = (async () => ({
  entries: [...entries],
})) satisfies PageServerLoad;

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

  if (templateId === 'fullstack-auth-db') {
    // fullstack-auth-db: Sea Fullstack + @sea/kit/auth + @sea/forms + Drizzle ORM (SQLite) + Tailwind v4
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: {
              ...baseScripts(true),
              'db:generate': 'drizzle-kit generate',
              'db:migrate': 'drizzle-kit migrate',
              'db:push': 'drizzle-kit push',
            },
            dependencies: {
              '@libsql/client': '^0.15.0',
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/forms': SEA_TEMPLATE_RANGE,
              '@sea/kit': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/router': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
              '@sea/server': SEA_TEMPLATE_RANGE,
              'drizzle-orm': '^0.43.0',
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
SESSION_SECRET=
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
      'index.html': indexHtml(`${projectName} — @sea/kit/auth + Drizzle ORM`),
      'src/index.css': `@import "tailwindcss";
`,
      'src/main.ts': `import './index.css';
import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
`,
      'src/db/schema.ts': `import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull().default('member'),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});

export const projects = sqliteTable('projects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
});
`,
      'src/db/index.ts': `import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema';

const client = createClient({
  url: process.env.DATABASE_URL || 'file:./local.db',
});

export const db = drizzle(client, { schema });

let schemaReady = false;

export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  await client.executeMultiple(\`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );
  \`);
  schemaReady = true;
}
`,
      'src/lib/schemas.ts': `import type { StandardSchemaV1 } from '@sea/forms';

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface RegisterInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

export interface ProjectInput {
  readonly name: string;
}

export const loginSchema: StandardSchemaV1<Record<string, unknown>, LoginInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const email = String(obj.email ?? '').trim().toLowerCase();
      const password = String(obj.password ?? '');

      if (!email.includes('@')) {
        issues.push({ message: 'Enter a valid email address.', path: ['email'] });
      }
      if (password.length < 8) {
        issues.push({ message: 'Password must be at least 8 characters.', path: ['password'] });
      }

      return issues.length > 0 ? { issues } : { value: { email, password } };
    },
  },
};

export const registerSchema: StandardSchemaV1<Record<string, unknown>, RegisterInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const name = String(obj.name ?? '').trim();
      const email = String(obj.email ?? '').trim().toLowerCase();
      const password = String(obj.password ?? '');

      if (name.length < 2) {
        issues.push({ message: 'Name must be at least 2 characters.', path: ['name'] });
      }
      if (!email.includes('@')) {
        issues.push({ message: 'Enter a valid email address.', path: ['email'] });
      }
      if (password.length < 8) {
        issues.push({ message: 'Password must be at least 8 characters.', path: ['password'] });
      }

      return issues.length > 0 ? { issues } : { value: { name, email, password } };
    },
  },
};

export const projectSchema: StandardSchemaV1<Record<string, unknown>, ProjectInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const name = String(obj.name ?? '').trim();
      if (name.length < 2) {
        return {
          issues: [{ message: 'Project name must be at least 2 characters.', path: ['name'] }],
        };
      }
      return { value: { name } };
    },
  },
};
`,
      'src/lib/server/auth.ts': `import { count, eq } from 'drizzle-orm';
import {
  createAuthHandle,
  generateSecureToken,
  hashPassword,
  verifyPassword,
} from '@sea/kit/auth';
import { db, ensureSchema } from '../../db';
import { users } from '../../db/schema';

const SESSION_SECRET = process.env.SESSION_SECRET || generateSecureToken(32);

export const authHandle = createAuthHandle({
  secret: SESSION_SECRET,
  mode: 'encrypted',
  cookie: {
    name: 'sea_auth_sid',
    httpOnly: true,
    sameSite: 'lax',
  },
});

export interface PublicUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
}

export async function countUsers(): Promise<number> {
  await ensureSchema();
  const [row] = await db.select({ total: count() }).from(users);
  return row?.total ?? 0;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<PublicUser | null> {
  await ensureSchema();
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existing.length > 0) {
    return null;
  }

  const total = await countUsers();
  const role = total === 0 ? 'admin' : 'member';
  const id = \`usr_\${generateSecureToken(12)}\`;
  const passwordHash = await hashPassword(input.password);

  await db.insert(users).values({
    id,
    email: normalizedEmail,
    name: input.name.trim(),
    role,
    passwordHash,
    createdAt: new Date(),
  });

  return {
    id,
    email: normalizedEmail,
    name: input.name.trim(),
    role,
  };
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<PublicUser | null> {
  await ensureSchema();
  const normalizedEmail = email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}
`,
      'src/hooks.server.ts': `import { sequence, type Handle } from '@sea/kit';
import { authHandle } from './lib/server/auth';

const attachHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handle = sequence(authHandle, attachHeaders);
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
      Sea Fullstack · @sea/kit/auth + Drizzle ORM
    </p>
    <h1 class="text-3xl font-bold text-white">
      Ready for Production Auth &amp; Database
    </h1>
    <p class="text-slate-300 max-w-2xl">
      Encrypted sessions, RBAC checks, Standard Schema validation, and Drizzle ORM queries run strictly on the server while browser pages stay lean.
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
      'src/pages/login.server.ts': `import { action, fail, redirect } from '@sea/kit';
import { getAuthUser, getSession, sanitizeRedirectPath } from '@sea/kit/auth';
import { loginSchema, registerSchema } from '../lib/schemas';
import { authenticateUser, countUsers, registerUser } from '../lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  if (getAuthUser(event)) {
    throw redirect(302, '/dashboard');
  }
  const userCount = await countUsers();
  return { userCount };
}) satisfies PageServerLoad;

export const actions: Actions = {
  login: action(loginSchema, async (data, event) => {
    const user = await authenticateUser(data.email, data.password);
    if (!user) {
      return fail(401, { message: 'Invalid email or password.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate(user);
      session.flash('notice', \`Welcome back, \${user.name}\`);
    }

    const next = sanitizeRedirectPath(event.url.searchParams.get('next'), '/dashboard');
    throw redirect(303, next);
  }),

  register: action(registerSchema, async (data, event) => {
    const created = await registerUser(data);
    if (!created) {
      return fail(409, { message: 'An account with this email already exists.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate(created);
      session.flash(
        'notice',
        created.role === 'admin'
          ? 'Created initial admin account.'
          : 'Account created and signed in.'
      );
    }

    throw redirect(303, '/dashboard');
  }),
};
`,
      'src/pages/login.sea': `<script lang="ts">
  import { createForm } from '@sea/forms';
  import { useLoaderData } from '@sea/router';
  import { loginSchema, registerSchema } from '../lib/schemas';
  import type { PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  let authMode = state<'login' | 'register'>('login');

  const loginForm = createForm({
    schema: loginSchema,
    initialValues: { email: '', password: '' },
    validateOn: 'blur',
    action: '?/login',
  });

  const registerForm = createForm({
    schema: registerSchema,
    initialValues: { name: '', email: '', password: '' },
    validateOn: 'blur',
    action: '?/register',
  });

  const loginEmail = loginForm.field<string>('email');
  const loginPassword = loginForm.field<string>('password');

  const regName = registerForm.field<string>('name');
  const regEmail = registerForm.field<string>('email');
  const regPassword = registerForm.field<string>('password');
</script>

<template>
  <section class="max-w-md space-y-4">
    <div class="flex gap-2">
      <button
        type="button"
        onclick={() => (authMode = 'login')}
        class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
      >
        Sign In
      </button>
      <button
        type="button"
        onclick={() => (authMode = 'register')}
        class="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
      >
        Create Account
      </button>
    </div>

    {#if data.userCount === 0}
      <p
        class="rounded-lg border border-cyan-800 bg-cyan-950/40 px-3 py-2 text-xs text-cyan-200"
      >
        No users in Drizzle yet. Switch to Create Account to register the first admin user.
      </p>
    {/if}

    {#if authMode === 'login'}
      <form
        method="post"
        action="?/login"
        use:loginForm.enhance
        class="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4"
      >
        <h1 class="text-xl font-bold text-white">Sign In</h1>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="login-email">
            Email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            use:loginEmail.input
            placeholder="ada@example.com"
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if loginEmail.error()}
            <p class="text-xs text-red-400">{loginEmail.error()}</p>
          {/if}
        </div>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="login-password">
            Password
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            use:loginPassword.input
            placeholder="Minimum 8 characters"
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if loginPassword.error()}
            <p class="text-xs text-red-400">{loginPassword.error()}</p>
          {/if}
        </div>

        {#if loginForm.formError()}
          <p class="text-xs text-red-400">{loginForm.formError()}</p>
        {/if}

        <button
          type="submit"
          disabled={loginForm.isSubmitting()}
          class="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
        >
          Sign In
        </button>
      </form>
    {:else}
      <form
        method="post"
        action="?/register"
        use:registerForm.enhance
        class="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-4"
      >
        <h1 class="text-xl font-bold text-white">Create Account</h1>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="reg-name">
            Full Name
          </label>
          <input
            id="reg-name"
            name="name"
            type="text"
            use:regName.input
            placeholder="Ada Lovelace"
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if regName.error()}
            <p class="text-xs text-red-400">{regName.error()}</p>
          {/if}
        </div>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="reg-email">
            Email
          </label>
          <input
            id="reg-email"
            name="email"
            type="email"
            use:regEmail.input
            placeholder="ada@example.com"
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if regEmail.error()}
            <p class="text-xs text-red-400">{regEmail.error()}</p>
          {/if}
        </div>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="reg-password">
            Password
          </label>
          <input
            id="reg-password"
            name="password"
            type="password"
            use:regPassword.input
            placeholder="Minimum 8 characters"
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if regPassword.error()}
            <p class="text-xs text-red-400">{regPassword.error()}</p>
          {/if}
        </div>

        {#if registerForm.formError()}
          <p class="text-xs text-red-400">{registerForm.formError()}</p>
        {/if}

        <button
          type="submit"
          disabled={registerForm.isSubmitting()}
          class="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
        >
          Create Account
        </button>
      </form>
    {/if}
  </section>
</template>
`,
      'src/pages/dashboard.server.ts': `import { and, desc, eq } from 'drizzle-orm';
import { action, fail, redirect } from '@sea/kit';
import { getSession, requireAuth, requireRole } from '@sea/kit/auth';
import { db, ensureSchema } from '../db';
import { projects } from '../db/schema';
import { projectSchema } from '../lib/schemas';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  const { user } = requireAuth(event, { redirectTo: '/login' });
  await ensureSchema();
  const session = getSession(event);
  const notice = session?.consumeFlash<string>('notice') ?? null;

  const rows =
    user.role === 'admin'
      ? await db.select().from(projects).orderBy(desc(projects.id))
      : await db
          .select()
          .from(projects)
          .where(eq(projects.ownerId, user.id))
          .orderBy(desc(projects.id));

  return { user, notice, projects: rows };
}) satisfies PageServerLoad;

export const actions: Actions = {
  createProject: action(projectSchema, async (data, event) => {
    const { user } = requireRole(event, ['admin', 'member']);
    await ensureSchema();

    await db.insert(projects).values({
      name: data.name,
      ownerId: user.id,
      createdAt: new Date(),
    });
    return { created: data.name };
  }),

  deleteProject: async (event) => {
    const { user } = requireAuth(event);
    await ensureSchema();

    const form = await event.request.formData();
    const id = Number(form.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return fail(400, { message: 'Valid project ID is required.' });
    }

    if (user.role === 'admin') {
      await db.delete(projects).where(eq(projects.id, id));
    } else {
      await db
        .delete(projects)
        .where(and(eq(projects.id, id), eq(projects.ownerId, user.id)));
    }
    return { deleted: id };
  },

  logout: async (event) => {
    const session = getSession(event);
    await session?.destroy();
    throw redirect(303, '/login');
  },
};
`,
      'src/pages/dashboard.sea': `<script lang="ts">
  import { createForm } from '@sea/forms';
  import { Form, useActionData, useLoaderData } from '@sea/router';
  import { projectSchema } from '../lib/schemas';
  import type { ActionData, PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  const form = derive(() => useActionData<ActionData & { message?: string }>());

  const projectForm = createForm({
    schema: projectSchema,
    initialValues: { name: '' },
    action: '?/createProject',
    resetOnSuccess: true,
  });

  const nameField = projectForm.field<string>('name');
</script>

<template>
  <section class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-white">Protected Dashboard</h1>
        <p class="text-sm text-slate-400">
          Signed in as {data.user.email} &middot; role: {data.user.role}
        </p>
      </div>
      <Form method="post" action="?/logout">
        <button
          type="submit"
          class="rounded-lg border border-slate-700 hover:border-red-500 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
        >
          Sign Out
        </button>
      </Form>
    </div>

    {#if data.notice}
      <p
        class="rounded-lg border border-cyan-800 bg-cyan-950/40 px-3 py-2 text-xs text-cyan-200"
      >
        {data.notice}
      </p>
    {/if}

    {#if form?.message}
      <p class="text-xs text-red-400">{form.message}</p>
    {/if}

    <form
      method="post"
      action="?/createProject"
      use:projectForm.enhance
      class="flex flex-col gap-2 sm:flex-row"
    >
      <div class="flex-1 space-y-1">
        <input
          name="name"
          use:nameField.input
          placeholder="New project name..."
          class="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
        />
        {#if nameField.error()}
          <p class="text-xs text-red-400">{nameField.error()}</p>
        {/if}
      </div>
      <button
        type="submit"
        disabled={projectForm.isSubmitting()}
        class="rounded-lg bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
      >
        Create
      </button>
    </form>

    <ul class="space-y-2">
      {#each data.projects as item (item.id)}
        <li
          class="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm text-slate-200"
        >
          <span>{item.name}</span>
          <Form method="post" action="?/deleteProject">
            <input type="hidden" name="id" value={String(item.id)} />
            <button
              type="submit"
              class="text-xs text-slate-400 hover:text-red-400 cursor-pointer"
            >
              Delete
            </button>
          </Form>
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
  return json({ ok: true, auth: '@sea/kit/auth', orm: 'drizzle' });
}
`,
    };
  }

  if (templateId === 'fullstack-production') {
    return {
      'package.json':
        JSON.stringify(
          {
            name: projectName,
            private: true,
            version: SEA_TEMPLATE_VERSION,
            type: 'module',
            scripts: baseScripts(true, 'node'),
            dependencies: {
              '@sea/dom': SEA_TEMPLATE_RANGE,
              '@sea/forms': SEA_TEMPLATE_RANGE,
              '@sea/i18n': SEA_TEMPLATE_RANGE,
              '@sea/kit': SEA_TEMPLATE_RANGE,
              '@sea/reactivity': SEA_TEMPLATE_RANGE,
              '@sea/router': SEA_TEMPLATE_RANGE,
              '@sea/runtime': SEA_TEMPLATE_RANGE,
              '@sea/server': SEA_TEMPLATE_RANGE,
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
      '.env.example': `HOST=0.0.0.0
PORT=3000
NODE_ENV=production
DATABASE_PATH=./data/workspace.db
SESSION_SECRET=replace-with-a-32-char-random-session-secret
ISR_REVALIDATE_TOKEN=replace-with-revalidate-webhook-secret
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
import { adapterNode } from '@sea/kit/adapter-node';

export default defineConfig({
  kit: {
    adapter: adapterNode({ out: 'build' }),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
`,
      'index.html': indexHtml(`${projectName} — Production Sea Stack`),
      'src/index.css': `@import "tailwindcss";
`,
      'src/main.ts': `import './index.css';
import { hydrate } from '@sea/runtime';
import router, { RouterView } from 'virtual:sea-router';

hydrate(() => RouterView({ router }), '#app');
`,
      'src/lib/schemas.ts': `import type { StandardSchemaV1 } from '@sea/forms';

export interface ProjectInput {
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export const projectSchema: StandardSchemaV1<Record<string, unknown>, ProjectInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const title = String(obj.title ?? '').trim();
      const client = String(obj.client ?? '').trim();
      const rawBudget = Number(obj.budgetUsd);

      if (title.length < 3) {
        issues.push({ message: 'Project title must be at least 3 characters.', path: ['title'] });
      }
      if (client.length < 2) {
        issues.push({ message: 'Client name is required.', path: ['client'] });
      }
      if (!Number.isFinite(rawBudget) || rawBudget < 100) {
        issues.push({ message: 'Budget must be at least $100 USD.', path: ['budgetUsd'] });
      }

      if (issues.length > 0) {
        return { issues };
      }

      return {
        value: {
          title,
          client,
          budgetUsd: Math.round(rawBudget),
        },
      };
    },
  },
};

export const loginSchema: StandardSchemaV1<Record<string, unknown>, LoginInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const email = String(obj.email ?? '').trim().toLowerCase();
      const password = String(obj.password ?? '');

      if (!email.includes('@')) {
        issues.push({ message: 'Enter a valid email address.', path: ['email'] });
      }
      if (password.length < 8) {
        issues.push({ message: 'Password must be at least 8 characters.', path: ['password'] });
      }

      if (issues.length > 0) {
        return { issues };
      }

      return { value: { email, password } };
    },
  },
};
`,
      'src/lib/i18n.ts': `import { createI18n, type LocaleCode } from '@sea/i18n';

export const APP_LOCALES = ['en', 'id'] as const;

export const messages = {
  en: {
    brand: ${sq(projectName)},
    nav: {
      home: 'Overview',
      workspace: 'Workspace',
      login: 'Sign In',
    },
    hero: {
      badge: 'SeaKit Auth · @sea/forms · @sea/i18n · SQLite',
      title: 'Production Project & Billing Hub',
      subtitle:
        'Fullstack SSR with AES-256-GCM cookie sessions, Standard Schema validation, EN/ID localization, and SQLite persistence.',
    },
    form: {
      heading: 'Register New Project',
      titleLabel: 'Project Title',
      titlePlaceholder: 'e.g. Storefront Edge Migration',
      clientLabel: 'Client Name',
      clientPlaceholder: 'e.g. Nusantara Retail',
      budgetLabel: 'Budget (USD)',
      submit: 'Save to SQLite',
      saving: 'Saving...',
    },
    stats: {
      count: {
        one: '{count} active project',
        other: '{count} active projects',
      },
      empty: 'No projects recorded yet.',
    },
  },
  id: {
    brand: ${sq(projectName)},
    nav: {
      home: 'Ringkasan',
      workspace: 'Ruang Kerja',
      login: 'Masuk',
    },
    hero: {
      badge: 'SeaKit Auth · @sea/forms · @sea/i18n · SQLite',
      title: 'Pusat Proyek & Penagihan Produksi',
      subtitle:
        'SSR Fullstack dengan sesi cookie AES-256-GCM, validasi Standard Schema, lokalisasi EN/ID, dan database SQLite.',
    },
    form: {
      heading: 'Daftarkan Proyek Baru',
      titleLabel: 'Judul Proyek',
      titlePlaceholder: 'mis. Migrasi Edge Etalase',
      clientLabel: 'Nama Klien',
      clientPlaceholder: 'mis. Nusantara Retail',
      budgetLabel: 'Anggaran (USD)',
      submit: 'Simpan ke SQLite',
      saving: 'Menyimpan...',
    },
    stats: {
      count: {
        one: '{count} proyek aktif',
        other: '{count} proyek aktif',
      },
      empty: 'Belum ada proyek tersimpan.',
    },
  },
} as const;

export function createAppI18n(initialLocale: LocaleCode = 'en') {
  return createI18n({
    locales: APP_LOCALES,
    defaultLocale: 'en',
    fallbackLocale: 'en',
    initialLocale,
    messages,
    routingStrategy: 'no-prefix',
    detection: {
      order: ['query', 'cookie', 'header'],
      queryParam: 'lang',
      cookieName: 'sea_locale',
    },
  });
}
`,
      'src/lib/server/db.ts': `import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '@sea/kit/auth';

export interface ProjectRecord {
  readonly id: number;
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
  readonly createdAt: string;
}

export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
  readonly passwordHash: string;
}

let dbInstance: DatabaseSync | null = null;
let initialized = false;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = process.env.DATABASE_PATH || './data/workspace.db';
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    dbInstance = new DatabaseSync(dbPath);
    dbInstance.exec(\`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        password_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        client TEXT NOT NULL,
        budget_usd INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    \`);
  }
  return dbInstance;
}

export async function ensureSeeded(): Promise<void> {
  if (initialized) return;
  const db = getDb();

  const existingUser = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get('admin@sea.dev') as { id?: string } | undefined;

  if (!existingUser) {
    const passwordHash = await hashPassword('sea-prod-demo-123');
    db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
    ).run('usr_admin', 'admin@sea.dev', 'Lead Operator', 'admin', passwordHash);
  }

  const rowCount = db.prepare('SELECT COUNT(*) as total FROM projects').get() as { total: number };
  if (rowCount.total === 0) {
    db.prepare(
      'INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)'
    ).run('Edge Checkout Launch', 'Kopi Nusantara', 14500, '2026-12-01T09:00:00.000Z');
    db.prepare(
      'INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)'
    ).run('Realtime Telemetry Portal', 'Garuda Cloud', 24000, '2026-12-10T14:30:00.000Z');
  }

  initialized = true;
}

export async function listProjects(): Promise<ProjectRecord[]> {
  await ensureSeeded();
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, title, client, budget_usd as budgetUsd, created_at as createdAt FROM projects ORDER BY id DESC'
    )
    .all() as Array<{
    id: number;
    title: string;
    client: string;
    budgetUsd: number;
    createdAt: string;
  }>;
  return rows;
}

export async function insertProject(input: {
  title: string;
  client: string;
  budgetUsd: number;
}): Promise<ProjectRecord> {
  await ensureSeeded();
  const db = getDb();
  const createdAt = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)')
    .run(input.title, input.client, input.budgetUsd, createdAt);

  return {
    id: Number(info.lastInsertRowid),
    title: input.title,
    client: input.client,
    budgetUsd: input.budgetUsd,
    createdAt,
  };
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  await ensureSeeded();
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, email, name, role, password_hash as passwordHash FROM users WHERE email = ?'
    )
    .get(email.toLowerCase()) as UserRecord | undefined;
  return row ?? null;
}
`,
      'src/hooks.server.ts': `import { sequence, type Handle } from '@sea/kit';
import { createAuthHandle } from '@sea/kit/auth';
import { createI18nHandle } from '@sea/i18n';
import { APP_LOCALES, messages } from './lib/i18n';

const i18nHandle = createI18nHandle({
  locales: APP_LOCALES,
  defaultLocale: 'en',
  messages,
  routingStrategy: 'no-prefix',
  detection: {
    order: ['query', 'cookie', 'header'],
    queryParam: 'lang',
    cookieName: 'sea_locale',
  },
});

const authHandle = createAuthHandle({
  secret: process.env.SESSION_SECRET || 'sea-dev-session-secret-change-in-prod',
  mode: 'encrypted',
  cookie: {
    name: 'sea_session',
    httpOnly: true,
    sameSite: 'lax',
  },
});

const securityHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handle = sequence(i18nHandle, authHandle, securityHeaders);
`,
      'src/pages/layout.sea': `<script lang="ts">
  import { Link } from '@sea/router';
  import { APP_LOCALES } from '../lib/i18n';

  const appName = ${sq(projectName)};
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header
      class="border-b border-slate-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4 max-w-5xl mx-auto"
    >
      <Link to="/" class="font-bold text-cyan-400">{appName}</Link>
      <nav class="flex items-center gap-4 text-sm text-slate-300">
        <Link to="/">Overview</Link>
        <Link to="/workspace">Workspace</Link>
        <Link to="/login">Sign In</Link>
        <div class="flex items-center gap-1 pl-2 border-l border-slate-800">
          {#each APP_LOCALES as loc}
            <a
              href="?lang={loc}"
              class="rounded px-2 py-0.5 text-xs uppercase border border-slate-700 hover:border-cyan-500 text-slate-300"
            >
              {loc}
            </a>
          {/each}
        </div>
      </nav>
    </header>
    <main class="max-w-5xl mx-auto px-6 py-8">
      <slot />
    </main>
  </div>
</template>
`,
      'src/pages/index.server.ts': `import { action } from '@sea/kit';
import { projectSchema } from '../lib/schemas';
import { insertProject, listProjects } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const isr = {
  expiration: 60,
  tags: ['projects:public'],
  allowQuery: ['lang'],
  varyHeaders: ['accept-language'],
};

export const load = (async ({ depends, locals }) => {
  depends('projects:public');
  const projects = await listProjects();
  return {
    locale: typeof locals.locale === 'string' ? locals.locale : 'en',
    projects,
  };
}) satisfies PageServerLoad;

export const actions: Actions = {
  create: action(projectSchema, async (data, event) => {
    const created = await insertProject(data);
    await event.invalidate('projects:public');
    return { created };
  }),
};
`,
      'src/pages/index.sea': `<script lang="ts">
  import { createForm } from '@sea/forms';
  import { useLoaderData } from '@sea/router';
  import { createAppI18n } from '../lib/i18n';
  import { projectSchema } from '../lib/schemas';
  import type { PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
  const i18n = createAppI18n(useLoaderData<PageData>()?.locale ?? 'en');

  effect(() => {
    const nextLocale = data.locale;
    if (nextLocale && nextLocale !== i18n.locale()) {
      void i18n.setLocale(nextLocale, { navigate: false, persist: false });
    }
  });

  const projectForm = createForm({
    schema: projectSchema,
    initialValues: {
      title: '',
      client: '',
      budgetUsd: '2500',
    },
    validateOn: 'blur',
    resetOnSuccess: true,
    action: '?/create',
  });

  const titleField = projectForm.field<string>('title');
  const clientField = projectForm.field<string>('client');
  const budgetField = projectForm.field<string>('budgetUsd');
</script>

<template>
  <section class="space-y-8">
    <div class="space-y-2">
      <p class="text-xs font-mono text-cyan-400">{i18n.t('hero.badge')}</p>
      <h1 class="text-3xl font-bold text-white">{i18n.t('hero.title')}</h1>
      <p class="text-sm text-slate-300 max-w-2xl">{i18n.t('hero.subtitle')}</p>
    </div>

    <div class="grid gap-6 md:grid-cols-2">
      <form
        method="post"
        action="?/create"
        use:projectForm.enhance
        class="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
      >
        <h2 class="text-lg font-semibold text-white">
          {i18n.t('form.heading')}
        </h2>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="project-title">
            {i18n.t('form.titleLabel')}
          </label>
          <input
            id="project-title"
            name="title"
            use:titleField.input
            placeholder={i18n.t('form.titlePlaceholder')}
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if titleField.error()}
            <p class="text-xs text-red-400">{titleField.error()}</p>
          {/if}
        </div>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="project-client">
            {i18n.t('form.clientLabel')}
          </label>
          <input
            id="project-client"
            name="client"
            use:clientField.input
            placeholder={i18n.t('form.clientPlaceholder')}
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if clientField.error()}
            <p class="text-xs text-red-400">{clientField.error()}</p>
          {/if}
        </div>

        <div class="space-y-1">
          <label class="block text-xs text-slate-300" for="project-budget">
            {i18n.t('form.budgetLabel')}
          </label>
          <input
            id="project-budget"
            name="budgetUsd"
            type="number"
            use:budgetField.input
            class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
          />
          {#if budgetField.error()}
            <p class="text-xs text-red-400">{budgetField.error()}</p>
          {/if}
        </div>

        {#if projectForm.formError()}
          <p class="text-xs text-red-400">{projectForm.formError()}</p>
        {/if}

        <button
          type="submit"
          disabled={projectForm.isSubmitting()}
          class="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
        >
          {projectForm.isSubmitting()
            ? i18n.t('form.saving')
            : i18n.t('form.submit')}
        </button>
      </form>

      <div class="space-y-3">
        <p class="text-xs font-mono text-slate-400">
          {i18n.t('stats.count', { count: data.projects.length })}
        </p>
        <ul class="space-y-2">
          {#each data.projects as item (item.id)}
            <li
              class="rounded-xl border border-slate-800 bg-slate-900/60 p-4 flex items-center justify-between gap-4"
            >
              <div>
                <p class="font-medium text-white">{item.title}</p>
                <p class="text-xs text-slate-400">
                  {item.client} &middot;
                  {i18n.formatDate(item.createdAt, 'medium')}
                </p>
              </div>
              <span class="font-mono text-sm text-cyan-300">
                {i18n.formatCurrency(item.budgetUsd, 'USD')}
              </span>
            </li>
          {:else}
            <li class="text-sm text-slate-400">{i18n.t('stats.empty')}</li>
          {/each}
        </ul>
      </div>
    </div>
  </section>
</template>
`,
      'src/pages/login.server.ts': `import { action, fail, redirect } from '@sea/kit';
import { getSession, sanitizeRedirectPath, verifyPassword } from '@sea/kit/auth';
import { loginSchema } from '../lib/schemas';
import { findUserByEmail } from '../lib/server/db';
import type { Actions } from './$types';

export const actions: Actions = {
  login: action(loginSchema, async (data, event) => {
    const user = await findUserByEmail(data.email);
    if (!user || !(await verifyPassword(data.password, user.passwordHash))) {
      return fail(401, { message: 'Invalid email or password.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });
      session.flash('notice', \`Signed in as \${user.email}\`);
    }

    const next = sanitizeRedirectPath(event.url.searchParams.get('next'), '/workspace');
    throw redirect(303, next);
  }),
};
`,
      'src/pages/login.sea': `<script lang="ts">
  import { createForm } from '@sea/forms';
  import { loginSchema } from '../lib/schemas';

  const loginForm = createForm({
    schema: loginSchema,
    initialValues: {
      email: 'admin@sea.dev',
      password: '',
    },
    validateOn: 'blur',
    action: '?/login',
  });

  const emailField = loginForm.field<string>('email');
  const passwordField = loginForm.field<string>('password');
</script>

<template>
  <form
    method="post"
    action="?/login"
    use:loginForm.enhance
    class="max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-4"
  >
    <h1 class="text-xl font-bold text-white">Operator Sign In</h1>
    <p class="text-xs text-slate-400">
      Demo account: admin@sea.dev / sea-prod-demo-123
    </p>

    <div class="space-y-1">
      <label class="block text-xs text-slate-300" for="login-email">
        Email
      </label>
      <input
        id="login-email"
        name="email"
        type="email"
        use:emailField.input
        class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
      />
      {#if emailField.error()}
        <p class="text-xs text-red-400">{emailField.error()}</p>
      {/if}
    </div>

    <div class="space-y-1">
      <label class="block text-xs text-slate-300" for="login-password">
        Password
      </label>
      <input
        id="login-password"
        name="password"
        type="password"
        use:passwordField.input
        class="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
      />
      {#if passwordField.error()}
        <p class="text-xs text-red-400">{passwordField.error()}</p>
      {/if}
    </div>

    {#if loginForm.formError()}
      <p class="text-xs text-red-400">{loginForm.formError()}</p>
    {/if}

    <button
      type="submit"
      disabled={loginForm.isSubmitting()}
      class="w-full rounded-lg bg-cyan-500 hover:bg-cyan-400 py-2 text-sm font-semibold text-slate-950 cursor-pointer"
    >
      Sign In
    </button>
  </form>
</template>
`,
      'src/pages/workspace.server.ts': `import { redirect } from '@sea/kit';
import { getSession, requireRole } from '@sea/kit/auth';
import { listProjects } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  const { user } = requireRole(event, ['admin', 'member'], { redirectTo: '/login' });
  const session = getSession(event);
  const notice = session?.consumeFlash<string>('notice') ?? null;
  const projects = await listProjects();
  return { user, notice, projects };
}) satisfies PageServerLoad;

export const actions: Actions = {
  logout: async (event) => {
    const session = getSession(event);
    await session?.destroy();
    throw redirect(303, '/');
  },
};
`,
      'src/pages/workspace.sea': `<script lang="ts">
  import { Form, useLoaderData } from '@sea/router';
  import type { PageData } from './$types';

  const data = derive(() => useLoaderData<PageData>());
</script>

<template>
  <section class="space-y-6">
    <div class="flex items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold text-white">Protected Workspace</h1>
        <p class="text-sm text-slate-400">
          {data.user.email} &middot; role: {data.user.role}
        </p>
      </div>
      <Form method="post" action="?/logout">
        <button
          type="submit"
          class="rounded-lg border border-slate-700 hover:border-red-500 px-3 py-1.5 text-xs text-slate-200 cursor-pointer"
        >
          Sign Out
        </button>
      </Form>
    </div>

    {#if data.notice}
      <p
        class="rounded-lg border border-cyan-800 bg-cyan-950/40 px-3 py-2 text-xs text-cyan-200"
      >
        {data.notice}
      </p>
    {/if}

    <p class="text-sm text-slate-300">
      Total persisted SQLite projects: {data.projects.length}
    </p>
  </section>
</template>
`,
      'src/pages/api/health.ts': `import { json, setCacheControlHeaders } from '@sea/kit';
import { listProjects } from '../../lib/server/db';

export async function GET(): Promise<Response> {
  const projects = await listProjects();
  const res = json({ ok: true, stack: 'kit-forms-i18n-sqlite', projects: projects.length });
  setCacheControlHeaders(res.headers, { scope: 'public', maxAge: 15, sMaxAge: 60 });
  return res;
}
`,
      'src/pages/api/projects.ts': `import { json, validateAction } from '@sea/kit';
import { requireAuth } from '@sea/kit/auth';
import { projectSchema } from '../../lib/schemas';
import { insertProject, listProjects } from '../../lib/server/db';

export async function GET() {
  const items = await listProjects();
  return json({ items });
}

export async function POST(event: Parameters<typeof requireAuth>[0]) {
  requireAuth(event);
  const validated = await validateAction(event, projectSchema);
  if (!validated.success) {
    return json({ error: validated.message, errors: validated.errors }, { status: 400 });
  }
  const created = await insertProject(validated.data);
  await event.invalidate('projects:public');
  return json({ created }, { status: 201 });
}
`,
    };
  }

  // Dedicated deploy-target Fullstack starters: fullstack-docker, fullstack-cloudflare, fullstack-node
  const files = buildCanonicalTemplateFiles('fullstack-tailwind', projectName);
  const targetDeploy: DeployPreset =
    templateId === 'fullstack-docker'
      ? 'docker'
      : templateId === 'fullstack-cloudflare'
        ? 'cloudflare'
        : 'node';
  applyDeployPresetOverlay(files, templateId, 'fullstack', projectName, targetDeploy);
  return files;
}

function fullstackDockerfile(projectName: string): string {
  return `# Multi-stage production Dockerfile for ${projectName} (SeaKit SSR)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "build/index.js"]
`;
}

function spaDockerfile(projectName: string): string {
  return `# Multi-stage Docker build for ${projectName} (Sea SPA)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build

FROM nginx:1.27-alpine AS runner
COPY --from=builder /app/dist /usr/share/nginx/html
RUN printf 'server {\\n  listen 3000;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / {\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf

EXPOSE 3000
CMD ["nginx", "-g", "daemon off;"]
`;
}

function dockerIgnoreFile(): string {
  return `node_modules
.git
.env
.env.*
!.env.example
.sea
build
dist
.cloudflare
*.log
`;
}

function dockerComposeFile(projectName: string, isFullstack: boolean): string {
  const serviceName = projectName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'sea-app';
  const envBlock = isFullstack
    ? `    environment:
      - NODE_ENV=production
      - HOST=0.0.0.0
      - PORT=3000
`
    : '';
  return `services:
  ${serviceName}:
    build:
      context: .
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
${envBlock}    restart: unless-stopped
`;
}

function wranglerToml(projectName: string, isFullstack: boolean): string {
  const workerName = projectName.replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'sea-app';
  const outputDir = isFullstack ? '.cloudflare' : 'dist';
  return `name = "${workerName}"
compatibility_date = "2026-01-01"
compatibility_flags = ["nodejs_compat"]
pages_build_output_dir = "${outputDir}"

# Uncomment to enable Cloudflare KV-backed Server ISR:
# [[kv_namespaces]]
# binding = "SEA_ISR_KV"
# id = "replace-with-your-kv-namespace-id"
`;
}

function applyDeployPresetOverlay(
  files: Record<string, string>,
  templateId: StarterTemplateId,
  mode: SeaArchitectureMode,
  projectName: string,
  deploy: DeployPreset
): void {
  const pkg = JSON.parse(files['package.json']!) as {
    scripts: Record<string, string>;
    devDependencies: Record<string, string>;
    dependencies?: Record<string, string>;
  };

  if (mode === 'fullstack') {
    if (deploy === 'cloudflare') {
      pkg.scripts.build = 'sea build --adapter cloudflare';
      delete pkg.scripts.start;
      pkg.scripts['cf:dev'] = 'wrangler pages dev .cloudflare';
      pkg.scripts['cf:deploy'] = 'wrangler pages deploy .cloudflare';
      pkg.devDependencies.wrangler = '^4.0.0';
      files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';

      files['sea.config.ts'] = `import { defineConfig } from '@sea/kit';
import { adapterCloudflare } from '@sea/kit/adapter-cloudflare';

export default defineConfig({
  kit: {
    adapter: adapterCloudflare({ out: '.cloudflare' }),
    outDir: '.cloudflare',
    csrf: { checkOrigin: true },
  },
});
`;
      files['wrangler.toml'] = wranglerToml(projectName, true);
      files['src/pages/api/health.ts'] = `import { json } from '@sea/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, framework: 'sea', runtime: 'cloudflare' });
}
`;
      if (files['index.html']) {
        files['index.html'] = files['index.html'].replace(
          /<title>.*<\/title>/,
          `<title>${projectName} — Cloudflare SSR</title>`
        );
      }
      return;
    }

    if (deploy === 'docker' || deploy === 'node') {
      pkg.scripts.build = 'sea build --adapter node';
      pkg.scripts.start = 'node build/index.js';
      if (deploy === 'docker') {
        const tag = projectName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'sea-app';
        pkg.scripts['docker:build'] = `docker build -t ${tag} .`;
        pkg.scripts['docker:run'] = `docker run --rm -p 3000:3000 ${tag}`;
        files['Dockerfile'] = fullstackDockerfile(projectName);
        files['.dockerignore'] = dockerIgnoreFile();
        files['docker-compose.yml'] = dockerComposeFile(projectName, true);
      }
      files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';

      files['sea.config.ts'] = `import { defineConfig } from '@sea/kit';
import { adapterNode } from '@sea/kit/adapter-node';

export default defineConfig({
  kit: {
    adapter: adapterNode({ out: 'build' }),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
`;
      if (!files['.env.example']) {
        files['.env.example'] = `HOST=0.0.0.0
PORT=3000
NODE_ENV=production
PUBLIC_APP_NAME=${projectName}
`;
      }
      files['src/pages/api/health.ts'] = `import { json } from '@sea/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, framework: 'sea', runtime: ${sq(deploy)} });
}
`;
      if (files['index.html'] && templateId.startsWith('fullstack-')) {
        const suffix = deploy === 'docker' ? 'Docker Production' : 'Node.js SSR';
        files['index.html'] = files['index.html'].replace(
          /<title>.*<\/title>/,
          `<title>${projectName} — ${suffix}</title>`
        );
      }
      return;
    }
    return;
  }

  // SPA + deploy overlay
  if (deploy === 'docker') {
    const tag = projectName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'sea-app';
    pkg.scripts['docker:build'] = `docker build -t ${tag} .`;
    pkg.scripts['docker:run'] = `docker run --rm -p 3000:3000 ${tag}`;
    files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';
    files['Dockerfile'] = spaDockerfile(projectName);
    files['.dockerignore'] = dockerIgnoreFile();
    files['docker-compose.yml'] = dockerComposeFile(projectName, false);
    return;
  }

  if (deploy === 'cloudflare') {
    pkg.scripts['cf:dev'] = 'wrangler pages dev dist';
    pkg.scripts['cf:deploy'] = 'wrangler pages deploy dist';
    pkg.devDependencies.wrangler = '^4.0.0';
    files['package.json'] = JSON.stringify(pkg, null, 2) + '\n';
    files['wrangler.toml'] = wranglerToml(projectName, false);
    files['public/_headers'] = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;
  }
}

