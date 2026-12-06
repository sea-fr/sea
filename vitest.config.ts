import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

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
      '@sea/runtime/islands': path.resolve(rootDir, 'packages/runtime/src/islands.ts'),
      '@sea/runtime': path.resolve(rootDir, 'packages/runtime/src/index.ts'),
      '@sea/router/discovery': path.resolve(rootDir, 'packages/router/src/discovery.ts'),
      '@sea/router/server': path.resolve(rootDir, 'packages/router/src/server.ts'),
      '@sea/router/seo': path.resolve(rootDir, 'packages/router/src/seo.ts'),
      '@sea/router': path.resolve(rootDir, 'packages/router/src/index.ts'),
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
      'prettier-plugin-sea': path.resolve(rootDir, 'packages/prettier-plugin/src/index.ts'),
    },
  },
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.sea-public-repo/**', '**/.release-artifacts/**'],
    environment: 'node',
    globals: false,
  },
});
