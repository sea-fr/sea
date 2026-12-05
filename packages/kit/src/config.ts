import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { adapterAuto } from './adapter-auto';
import type { ResolvedSeaConfig, SeaConfig } from './types';

export function defineConfig(config: SeaConfig): SeaConfig {
  return config;
}

export function resolveSeaConfig(
  config: SeaConfig = {},
  root = process.cwd()
): ResolvedSeaConfig {
  const resolvedRoot = path.resolve(root);
  const kit = config.kit ?? {};

  return {
    root: resolvedRoot,
    outDir: kit.outDir ?? 'dist',
    pagesDir: kit.pagesDir ?? 'src/pages',
    base: kit.base ?? '/',
    env: {
      dir: kit.env?.dir ?? resolvedRoot,
      publicPrefix: kit.env?.publicPrefix ?? 'PUBLIC_',
      privatePrefix: kit.env?.privatePrefix ?? '',
    },
    prerender: {
      enabled: kit.prerender?.enabled ?? true,
      entries: kit.prerender?.entries ?? [],
      crawl: kit.prerender?.crawl ?? true,
      handleHttpError: kit.prerender?.handleHttpError ?? 'fail',
    },
    csrf: {
      checkOrigin: kit.csrf?.checkOrigin ?? true,
    },
    adapter: kit.adapter ?? adapterAuto(),
  };
}

export async function loadSeaConfig(root = process.cwd()): Promise<ResolvedSeaConfig> {
  const resolvedRoot = path.resolve(root);
  const candidates = ['sea.config.mjs', 'sea.config.js', 'sea.config.ts', 'sea.config.mts'];

  for (const filename of candidates) {
    const abs = path.join(resolvedRoot, filename);
    if (!fs.existsSync(abs)) continue;

    if (filename.endsWith('.js') || filename.endsWith('.mjs')) {
      const mod = await import(`${pathToFileURL(abs).href}?t=${Date.now()}`);
      return resolveSeaConfig((mod.default ?? mod) as SeaConfig, resolvedRoot);
    }

    // Load TS config via esbuild if available in workspace
    try {
      const esbuild = await import('esbuild');
      const compiled = await esbuild.build({
        entryPoints: [abs],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'node',
        target: 'es2022',
        packages: 'external',
      });
      const outCode = compiled.outputFiles?.[0]?.text ?? '';
      const tmpConfigFile = path.join(
        resolvedRoot,
        '.sea',
        `sea.config.compiled.${Date.now()}.mjs`
      );
      fs.mkdirSync(path.dirname(tmpConfigFile), { recursive: true });
      fs.writeFileSync(tmpConfigFile, outCode, 'utf8');
      try {
        const mod = await import(`${pathToFileURL(tmpConfigFile).href}?t=${Date.now()}`);
        return resolveSeaConfig((mod.default ?? mod) as SeaConfig, resolvedRoot);
      } finally {
        fs.rmSync(tmpConfigFile, { force: true });
      }
    } catch {
      return resolveSeaConfig({}, resolvedRoot);
    }
  }

  return resolveSeaConfig({}, resolvedRoot);
}
