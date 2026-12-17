import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Polyfill Map.groupBy and Object.groupBy for Node 20 environments (Vitest DefaultReporter compatibility)
if (typeof (Map as any).groupBy !== 'function') {
  (Map as any).groupBy = function <K, T>(items: Iterable<T>, callback: (item: T, index: number) => K): Map<K, T[]> {
    const map = new Map<K, T[]>();
    let index = 0;
    for (const item of items) {
      const key = callback(item, index++);
      const group = map.get(key);
      if (group) {
        group.push(item);
      } else {
        map.set(key, [item]);
      }
    }
    return map;
  };
}

if (typeof (Object as any).groupBy !== 'function') {
  (Object as any).groupBy = function <K extends PropertyKey, T>(
    items: Iterable<T>,
    callback: (item: T, index: number) => K
  ): Record<K, T[]> {
    const obj = Object.create(null) as Record<K, T[]>;
    let index = 0;
    for (const item of items) {
      const key = callback(item, index++);
      if (key in obj) {
        obj[key].push(item);
      } else {
        obj[key] = [item];
      }
    }
    return obj;
  };
}

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@sea/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
      '@sea/server/kit': path.resolve(rootDir, 'packages/server/src/kit.ts'),
      '@sea/server/islands': path.resolve(rootDir, 'packages/server/src/islands.ts'),
      '@sea/server': path.resolve(rootDir, 'packages/server/src/index.ts'),
      '@sea/reactivity': path.resolve(rootDir, 'packages/reactivity/src/index.ts'),
      '@sea/compiler/dom': path.resolve(rootDir, 'packages/compiler/src/dom.ts'),
      '@sea/compiler': path.resolve(rootDir, 'packages/compiler/src/index.ts'),
      '@sea/dom/transitions': path.resolve(rootDir, 'packages/dom/src/transitions.ts'),
      '@sea/dom/actions': path.resolve(rootDir, 'packages/dom/src/actions.ts'),
      '@sea/dom': path.resolve(rootDir, 'packages/dom/src/index.ts'),
      '@sea/icons/lucide': path.resolve(rootDir, 'packages/icons/src/lucide.ts'),
      '@sea/icons': path.resolve(rootDir, 'packages/icons/src/index.ts'),
      '@sea/runtime/islands': path.resolve(rootDir, 'packages/runtime/src/islands.ts'),
      '@sea/runtime': path.resolve(rootDir, 'packages/runtime/src/index.ts'),
      '@sea/router/discovery': path.resolve(rootDir, 'packages/router/src/discovery.ts'),
      '@sea/router/server': path.resolve(rootDir, 'packages/router/src/server.ts'),
      '@sea/router/seo': path.resolve(rootDir, 'packages/router/src/seo.ts'),
      '@sea/router/enhance': path.resolve(rootDir, 'packages/router/src/enhance.ts'),
      '@sea/router/core': path.resolve(rootDir, 'packages/router/src/core.ts'),
      '@sea/router': path.resolve(rootDir, 'packages/router/src/index.ts'),
      '@sea/kit/auth': path.resolve(rootDir, 'packages/kit/src/auth.ts'),
      '@sea/kit/edge': path.resolve(rootDir, 'packages/kit/src/edge.ts'),
      '@sea/kit': path.resolve(rootDir, 'packages/kit/src/index.ts'),
      '@sea/kit/adapter-node': path.resolve(rootDir, 'packages/kit/src/adapter-node.ts'),
      '@sea/kit/adapter-static': path.resolve(rootDir, 'packages/kit/src/adapter-static.ts'),
      '@sea/kit/adapter-bun': path.resolve(rootDir, 'packages/kit/src/adapter-bun.ts'),
      '@sea/kit/adapter-deno': path.resolve(rootDir, 'packages/kit/src/adapter-deno.ts'),
      '@sea/kit/adapter-cloudflare': path.resolve(rootDir, 'packages/kit/src/adapter-cloudflare.ts'),
      '@sea/kit/adapter-vercel': path.resolve(rootDir, 'packages/kit/src/adapter-vercel.ts'),
      '@sea/kit/adapter-netlify': path.resolve(rootDir, 'packages/kit/src/adapter-netlify.ts'),
      '@sea/kit/adapter-auto': path.resolve(rootDir, 'packages/kit/src/adapter-auto.ts'),
      '@sea/interop': path.resolve(rootDir, 'packages/interop/src/index.ts'),
      '@sea/types': path.resolve(rootDir, 'packages/types/src/index.ts'),
      '@sea/vite-plugin': path.resolve(rootDir, 'packages/vite-plugin/src/index.ts'),
      '@sea/cli': path.resolve(rootDir, 'packages/cli/src/index.ts'),
      '@sea/language-server': path.resolve(rootDir, 'packages/language-server/src/index.ts'),
      '@sea/testing': path.resolve(rootDir, 'packages/testing/src/index.ts'),
      '@sea/devtools/ui': path.resolve(rootDir, 'packages/devtools/src/ui.ts'),
      '@sea/devtools/hook': path.resolve(rootDir, 'packages/devtools/src/hook.ts'),
      '@sea/devtools': path.resolve(rootDir, 'packages/devtools/src/index.ts'),
      '@sea/motion': path.resolve(rootDir, 'packages/motion/src/index.ts'),
      '@sea/forms': path.resolve(rootDir, 'packages/forms/src/index.ts'),
      '@sea/i18n': path.resolve(rootDir, 'packages/i18n/src/index.ts'),
      '@sea-fr/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
      '@sea-fr/server/kit': path.resolve(rootDir, 'packages/server/src/kit.ts'),
      '@sea-fr/server/islands': path.resolve(rootDir, 'packages/server/src/islands.ts'),
      '@sea-fr/server': path.resolve(rootDir, 'packages/server/src/index.ts'),
      '@sea-fr/reactivity': path.resolve(rootDir, 'packages/reactivity/src/index.ts'),
      '@sea-fr/compiler/dom': path.resolve(rootDir, 'packages/compiler/src/dom.ts'),
      '@sea-fr/compiler': path.resolve(rootDir, 'packages/compiler/src/index.ts'),
      '@sea-fr/dom/transitions': path.resolve(rootDir, 'packages/dom/src/transitions.ts'),
      '@sea-fr/dom/actions': path.resolve(rootDir, 'packages/dom/src/actions.ts'),
      '@sea-fr/dom': path.resolve(rootDir, 'packages/dom/src/index.ts'),
      '@sea-fr/icons/lucide': path.resolve(rootDir, 'packages/icons/src/lucide.ts'),
      '@sea-fr/icons': path.resolve(rootDir, 'packages/icons/src/index.ts'),
      '@sea-fr/runtime/islands': path.resolve(rootDir, 'packages/runtime/src/islands.ts'),
      '@sea-fr/runtime': path.resolve(rootDir, 'packages/runtime/src/index.ts'),
      '@sea-fr/router/discovery': path.resolve(rootDir, 'packages/router/src/discovery.ts'),
      '@sea-fr/router/server': path.resolve(rootDir, 'packages/router/src/server.ts'),
      '@sea-fr/router/seo': path.resolve(rootDir, 'packages/router/src/seo.ts'),
      '@sea-fr/router/enhance': path.resolve(rootDir, 'packages/router/src/enhance.ts'),
      '@sea-fr/router/core': path.resolve(rootDir, 'packages/router/src/core.ts'),
      '@sea-fr/router': path.resolve(rootDir, 'packages/router/src/index.ts'),
      '@sea-fr/kit/auth': path.resolve(rootDir, 'packages/kit/src/auth.ts'),
      '@sea-fr/kit/edge': path.resolve(rootDir, 'packages/kit/src/edge.ts'),
      '@sea-fr/kit/adapter-node': path.resolve(rootDir, 'packages/kit/src/adapter-node.ts'),
      '@sea-fr/kit/adapter-static': path.resolve(rootDir, 'packages/kit/src/adapter-static.ts'),
      '@sea-fr/kit': path.resolve(rootDir, 'packages/kit/src/index.ts'),
      '@sea-fr/interop': path.resolve(rootDir, 'packages/interop/src/index.ts'),
      '@sea-fr/types': path.resolve(rootDir, 'packages/types/src/index.ts'),
      '@sea-fr/vite-plugin': path.resolve(rootDir, 'packages/vite-plugin/src/index.ts'),
      '@sea-fr/cli': path.resolve(rootDir, 'packages/cli/src/index.ts'),
      '@sea-fr/language-server': path.resolve(rootDir, 'packages/language-server/src/index.ts'),
      '@sea-fr/testing': path.resolve(rootDir, 'packages/testing/src/index.ts'),
      '@sea-fr/devtools/ui': path.resolve(rootDir, 'packages/devtools/src/ui.ts'),
      '@sea-fr/devtools/hook': path.resolve(rootDir, 'packages/devtools/src/hook.ts'),
      '@sea-fr/devtools': path.resolve(rootDir, 'packages/devtools/src/index.ts'),
      '@sea-fr/motion': path.resolve(rootDir, 'packages/motion/src/index.ts'),
      '@sea-fr/forms': path.resolve(rootDir, 'packages/forms/src/index.ts'),
      '@sea-fr/i18n': path.resolve(rootDir, 'packages/i18n/src/index.ts'),
      'prettier-plugin-sea': path.resolve(rootDir, 'packages/prettier-plugin/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.sea-public-repo/**', '**/.release-artifacts/**'],
    environment: 'node',
    globals: false,
    isolate: false,
    pool: 'threads',
    testTimeout: 60000,
  },
});
