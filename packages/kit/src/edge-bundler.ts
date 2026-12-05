import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export interface ClientEntryAssets {
  readonly clientScript?: string;
  readonly clientStylesheets: readonly string[];
}

export interface PrebundleEdgeOptions {
  /** Absolute path to the generated Edge entrypoint (`.js` / `.mjs`). */
  readonly entryFile: string;
  /** Output path for the self-contained pre-bundled file. Defaults to overwriting `entryFile`. */
  readonly outFile?: string;
  /** Project root used to resolve workspace/user dependencies when bundling from temp/output dirs. */
  readonly projectRoot?: string;
  /** Minify bundled Edge output. Defaults to `false`. */
  readonly minify?: boolean;
  /** Emit inline sourcemap into the pre-bundled worker. Defaults to `false`. */
  readonly sourcemap?: boolean;
}

export interface PrebundleEdgeResult {
  readonly outFile: string;
  readonly bytes: number;
  readonly bundledImportsCount: number;
}

const MIDDLEWARE_CANDIDATES = [
  'src/middleware.ts',
  'src/middleware.mts',
  'src/middleware.js',
  'src/middleware.mjs',
  'middleware.ts',
  'middleware.mts',
  'middleware.js',
  'middleware.mjs',
] as const;

/**
 * Discovers built client JS entry and CSS stylesheets under `clientDir/assets/`.
 */
export function findClientEntryAssets(clientDir: string): ClientEntryAssets {
  const assetsDir = path.join(clientDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    return { clientStylesheets: [] };
  }
  const files = fs.readdirSync(assetsDir).sort();
  const jsFiles = files.filter((f) => /\.[mc]?js$/.test(f) && !f.endsWith('.map'));
  const entryJs =
    jsFiles.find((f) => /^(?:main|index|app)(?:[-.].+)?\.[mc]?js$/.test(f)) ??
    jsFiles[0];
  const stylesheets = files
    .filter((f) => f.endsWith('.css'))
    .map((f) => `/assets/${f}`);

  return {
    clientScript: entryJs ? `/assets/${entryJs}` : undefined,
    clientStylesheets: stylesheets,
  };
}

/**
 * Resolves the user's Edge middleware file (`src/middleware.{ts,mts,js,mjs}`) unless disabled.
 */
export function findEdgeMiddlewareFile(
  root: string,
  middlewareOption?: string | boolean
): string | undefined {
  if (middlewareOption === false) {
    return undefined;
  }
  if (typeof middlewareOption === 'string') {
    const abs = path.resolve(root, middlewareOption);
    if (!fs.existsSync(abs)) {
      throw new Error(
        `[@sea/kit/edge-bundler] Specified Edge middleware file not found: ${abs}`
      );
    }
    return abs;
  }

  for (const rel of MIDDLEWARE_CANDIDATES) {
    const abs = path.resolve(root, rel);
    if (fs.existsSync(abs)) {
      return abs;
    }
  }
  return undefined;
}

function getKitPackageRoot(): string {
  const selfDir = path.dirname(fileURLToPath(import.meta.url));
  // Works whether loaded from `packages/kit/dist/` or `packages/kit/src/`
  if (path.basename(selfDir) === 'dist' || path.basename(selfDir) === 'src') {
    return path.dirname(selfDir);
  }
  return path.resolve(selfDir, '..');
}

function resolveWorkspaceSeaSpecifier(
  specifier: string,
  kitPkgRoot: string
): string | undefined {
  let withoutScope = '';
  if (specifier.startsWith('@sea/')) {
    withoutScope = specifier.slice('@sea/'.length);
  } else if (specifier.startsWith('@sea-fr/')) {
    withoutScope = specifier.slice('@sea-fr/'.length);
  } else {
    return undefined;
  }

  const slashIdx = withoutScope.indexOf('/');
  const pkgName = slashIdx === -1 ? withoutScope : withoutScope.slice(0, slashIdx);
  const subpath = slashIdx === -1 ? 'index' : withoutScope.slice(slashIdx + 1);

  const packagesParent = path.dirname(kitPkgRoot);
  const targetPkgDir =
    pkgName === 'kit' ? kitPkgRoot : path.join(packagesParent, pkgName);

  const distCandidate = path.join(targetPkgDir, 'dist', `${subpath}.mjs`);
  if (fs.existsSync(distCandidate)) {
    return distCandidate;
  }

  const srcTsCandidate = path.join(targetPkgDir, 'src', `${subpath}.ts`);
  if (fs.existsSync(srcTsCandidate)) {
    return srcTsCandidate;
  }

  return undefined;
}

function tryResolveBareEsm(specifier: string, baseUrls: readonly string[]): string | undefined {
  for (const parentUrl of baseUrls) {
    try {
      const resolved = import.meta.resolve(specifier, parentUrl);
      if (resolved.startsWith('file://')) {
        return fileURLToPath(resolved);
      }
    } catch {
      // Try next base URL
    }
  }
  return undefined;
}

/**
 * Verifies that a bundled Edge artifact contains no Node.js built-in imports or bare `@sea/*` imports.
 */
export function assertEdgeCleanOutput(code: string, targetLabel: string): void {
  const forbiddenImportRe =
    /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'"\n;]*?\sfrom\s*)?['"](node:[^'"]+|@(?:sea|sea-fr)\/[^'"]+)['"]|\bimport\(\s*['"](node:[^'"]+|@(?:sea|sea-fr)\/[^'"]+)['"]\s*\)|\brequire\(\s*['"](node:[^'"]+|@(?:sea|sea-fr)\/[^'"]+)['"]\s*\)/gm;

  const offenders = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = forbiddenImportRe.exec(code)) !== null) {
    const spec = match[1] ?? match[2] ?? match[3];
    if (spec) {
      offenders.add(spec);
    }
  }

  if (offenders.size > 0) {
    throw new Error(
      `[@sea/kit/edge-bundler] Edge bundle validation failed for ${targetLabel}. ` +
        `Found non-Edge or unresolved imports: ${Array.from(offenders).join(', ')}`
    );
  }
}

/**
 * Pre-bundles an Edge adapter entrypoint (e.g. `_worker.js`, `render.func/index.js`, `_middleware.func/index.js`)
 * into a self-contained ESM artifact with zero `node:*` imports and zero bare `@sea/*` imports.
 */
function setupSeaDynamicEnvResolvers(build: import('esbuild').PluginBuild): void {
  build.onResolve({ filter: /^@(?:sea|sea-fr)\/env\/dynamic\/(?:private|public)$/ }, (args) => {
    return {
      path: args.path,
      namespace: 'sea-env-dynamic',
    };
  });

  build.onLoad({ filter: /.*/, namespace: 'sea-env-dynamic' }, (args) => {
    const isPublic = args.path.endsWith('/public');
    const contents = isPublic
      ? `const getRuntimeEnv = () => {
  const base = (typeof globalThis !== 'undefined' && globalThis.__SEA_DYNAMIC_ENV__) || {};
  const proc = (typeof process !== 'undefined' && process.env) || {};
  const merged = { ...proc, ...base };
  const out = {};
  for (const [k, v] of Object.entries(merged)) {
    if ((k.startsWith('PUBLIC_') || k.startsWith('SEA_PUBLIC_')) && typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
};
export const env = new Proxy({}, {
  get(_t, prop) { return typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined; },
  has(_t, prop) { return typeof prop === 'string' && prop in getRuntimeEnv(); },
  ownKeys() { return Reflect.ownKeys(getRuntimeEnv()); },
  getOwnPropertyDescriptor(_t, prop) {
    const val = typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined;
    return val !== undefined ? { enumerable: true, configurable: true, value: val } : undefined;
  }
});`
      : `const getRuntimeEnv = () => {
  const base = (typeof globalThis !== 'undefined' && globalThis.__SEA_DYNAMIC_ENV__) || {};
  const proc = (typeof process !== 'undefined' && process.env) || {};
  return { ...proc, ...base };
};
export const env = new Proxy({}, {
  get(_t, prop) { return typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined; },
  has(_t, prop) { return typeof prop === 'string' && prop in getRuntimeEnv(); },
  ownKeys() { return Reflect.ownKeys(getRuntimeEnv()); },
  getOwnPropertyDescriptor(_t, prop) {
    const val = typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined;
    return val !== undefined ? { enumerable: true, configurable: true, value: val } : undefined;
  }
});`;
    return { contents, loader: 'js' };
  });
}

/**
 * Compiles/bundles a standalone Edge middleware entry (`.ts`/`.mjs`) to ESM JS with `@sea/env/dynamic/*` virtual bindings resolved.
 */
export async function bundleEdgeMiddleware(
  entryFile: string,
  outFile: string
): Promise<void> {
  const esbuild = await import('esbuild');
  await esbuild.build({
    entryPoints: [path.resolve(entryFile)],
    outfile: path.resolve(outFile),
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['module', 'main'],
    conditions: ['bun', 'node', 'module', 'import', 'default'],
    external: ['node:*', 'bun:*', '@sea/*', '@sea-fr/*'],
    write: true,
    plugins: [
      {
        name: 'sea-middleware-env-virtual',
        setup(build) {
          setupSeaDynamicEnvResolvers(build);
        },
      },
    ],
  });
}

export async function prebundleEdgeEntry(
  options: PrebundleEdgeOptions
): Promise<PrebundleEdgeResult> {
  const esbuild = await import('esbuild');
  const entryFile = path.resolve(options.entryFile);
  const outFile = path.resolve(options.outFile ?? entryFile);
  const kitPkgRoot = getKitPackageRoot();

  const baseResolveUrls: string[] = [import.meta.url];
  if (options.projectRoot) {
    baseResolveUrls.push(
      pathToFileURL(path.join(path.resolve(options.projectRoot), 'package.json')).href
    );
  }

  const resolvedNodeImports = new Set<string>();
  const bundledSpecifiers = new Set<string>();

  const seaEdgeResolvePlugin = {
    name: 'sea-edge-prebundler',
    setup(build: import('esbuild').PluginBuild) {
      setupSeaDynamicEnvResolvers(build);

      build.onResolve({ filter: /^[^./\\]/ }, (args) => {
        if (args.path.startsWith('node:') || isBuiltin(args.path)) {
          resolvedNodeImports.add(args.path);
          throw new Error(
            `Node.js built-in "${args.path}" imported by "${args.importer}" cannot be bundled for Edge Runtime.`
          );
        }

        // First try resolving relative to workspace `@sea/*` packages (safe inside temp dirs without node_modules)
        const workspaceMatch = resolveWorkspaceSeaSpecifier(args.path, kitPkgRoot);
        if (workspaceMatch) {
          bundledSpecifiers.add(args.path);
          return { path: workspaceMatch };
        }

        // Next try standard ESM resolution from importer, @sea/kit, and projectRoot
        const importerBases = [
          ...(args.importer ? [pathToFileURL(args.importer).href] : []),
          ...baseResolveUrls,
        ];
        const esmResolved = tryResolveBareEsm(args.path, importerBases);
        if (esmResolved) {
          bundledSpecifiers.add(args.path);
          return { path: esmResolved };
        }

        return null;
      });
    },
  };

  const result = await esbuild.build({
    entryPoints: [entryFile],
    outfile: outFile,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    mainFields: ['browser', 'module', 'main'],
    conditions: ['edge-light', 'worker', 'workerd', 'browser', 'module', 'import', 'default'],
    minify: Boolean(options.minify),
    treeShaking: true,
    sourcemap: options.sourcemap ? 'inline' : false,
    allowOverwrite: true,
    metafile: true,
    write: true,
    plugins: [seaEdgeResolvePlugin],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
  });

  if (resolvedNodeImports.size > 0) {
    throw new Error(
      `[@sea/kit/edge-bundler] Forbidden Node.js built-ins detected: ${Array.from(resolvedNodeImports).join(', ')}`
    );
  }

  // Verify metafile has no dangling external node: or @sea/* imports
  if (result.metafile) {
    for (const outputMeta of Object.values(result.metafile.outputs)) {
      for (const imp of outputMeta.imports) {
        if (imp.external) {
          if (
            imp.path.startsWith('node:') ||
            isBuiltin(imp.path) ||
            imp.path.startsWith('@sea/') ||
            imp.path.startsWith('@sea-fr/')
          ) {
            throw new Error(
              `[@sea/kit/edge-bundler] Unbundled external import "${imp.path}" remained in Edge output "${outFile}".`
            );
          }
        }
      }
    }
  }

  const emittedCode = fs.readFileSync(outFile, 'utf8');
  assertEdgeCleanOutput(emittedCode, path.basename(outFile));

  return {
    outFile,
    bytes: Buffer.byteLength(emittedCode, 'utf8'),
    bundledImportsCount: bundledSpecifiers.size,
  };
}
