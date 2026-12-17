import fs from 'node:fs';
import path from 'node:path';
import {
  compile,
  validateCompilerPlugins,
  type CompileResult,
  type SeaCompilerPlugin,
  type WhitespaceMode,
} from '@sea/compiler';
import { formatDiagnostic } from '@sea/shared';
import MagicString from 'magic-string';
import type {
  HmrContext,
  ModuleNode,
  Plugin,
  ResolvedConfig,
  UserConfig,
  ViteDevServer,
} from 'vite';
import { attachDevSsrMiddleware } from './dev-ssr.ts';
import {
  RESOLVED_ENV_DYNAMIC_PRIVATE,
  RESOLVED_ENV_DYNAMIC_PUBLIC,
  RESOLVED_ENV_STATIC_PRIVATE,
  RESOLVED_ENV_STATIC_PUBLIC,
  VIRTUAL_ENV_DYNAMIC_PRIVATE,
  VIRTUAL_ENV_DYNAMIC_PUBLIC,
  VIRTUAL_ENV_STATIC_PRIVATE,
  VIRTUAL_ENV_STATIC_PUBLIC,
  collectClassifiedEnv,
  generateDynamicEnvModule,
  generateEnvDts,
  generateStaticEnvModule,
  resolveVirtualEnvId,
  writeEnvTypesIfChanged,
  type EnvModuleOptions,
} from './env.ts';
import {
  RESOLVED_VIRTUAL_SERVER_MANIFEST_ID,
  VIRTUAL_SERVER_MANIFEST_ID,
  createClientBoundaryError,
  isServerOnlySpecifier,
} from './guard.ts';
import {
  extractOptimizedImageMetadata,
  generateOptimizedImageModule,
  isImageAssetQuery,
  type OptimizedImageMetadata,
} from './assets.ts';

export {
  RESOLVED_ENV_DYNAMIC_PRIVATE,
  RESOLVED_ENV_DYNAMIC_PUBLIC,
  RESOLVED_ENV_STATIC_PRIVATE,
  RESOLVED_ENV_STATIC_PUBLIC,
  RESOLVED_VIRTUAL_SERVER_MANIFEST_ID,
  VIRTUAL_ENV_DYNAMIC_PRIVATE,
  VIRTUAL_ENV_DYNAMIC_PUBLIC,
  VIRTUAL_ENV_STATIC_PRIVATE,
  VIRTUAL_ENV_STATIC_PUBLIC,
  VIRTUAL_SERVER_MANIFEST_ID,
  collectClassifiedEnv,
  extractOptimizedImageMetadata,
  generateOptimizedImageModule,
  isImageAssetQuery,
  isServerOnlySpecifier,
  type EnvModuleOptions,
  type OptimizedImageMetadata,
};

export interface SeaRouterPluginOptions {
  /** Directory to scan for file-based routes. Defaults to `'src/pages'`. */
  pagesDir?: string;
  /** Directory to scan for param matchers. Defaults to `'src/params'`. */
  paramsDir?: string;
  /** Base URL path for discovered routes. Defaults to `'/'`. */
  base?: string;
  /** File extensions treated as route files. Defaults to `['.sea', '.ts', '.js', '.mts', '.mjs']`. */
  extensions?: readonly string[];
  /** Path to emit generated TypeScript route definitions, or `false` to disable. Defaults to `'.sea/routes.d.ts'`. */
  dts?: string | false;
}

export interface SeaPluginOptions {
  /** Custom file filter. Defaults to `.sea` files. */
  include?: RegExp | ((id: string) => boolean);
  /** Enable/disable component HMR wrapper in dev server. Defaults to `true` in serve mode. */
  hmr?: boolean;
  /** Minify compiled component CSS. Defaults to `true` in production builds. */
  minifyCss?: boolean;
  /** Optional Sea compiler plugins (preprocessors, AST inspectors, postprocessors). */
  plugins?: SeaCompilerPlugin[];
  /** Optional callback invoked after compiling each `.sea` module. */
  onCompile?: (result: CompileResult, id: string) => void;
  /** Configure or disable file-based routing (`virtual:sea-routes` / `virtual:sea-router`). */
  router?: boolean | SeaRouterPluginOptions;
  /** Environment variable module classification options (`@sea/env/*`). */
  env?: EnvModuleOptions;
  /** Enable/disable fullstack dev SSR + API/actions middleware (`'auto'`, `true`, `false`). */
  fullstack?: boolean | 'auto';
  /** Template whitespace handling (`'preserve'` or `'collapse'`). */
  whitespace?: WhitespaceMode;
  /** Enforce client-only security barrier against `.server.*` and private env imports. Defaults to `true`. */
  enforceServerBoundary?: boolean;
}

export const VIRTUAL_ROUTES_ID = 'virtual:sea-routes';
export const RESOLVED_VIRTUAL_ROUTES_ID = '\0virtual:sea-routes';
export const VIRTUAL_ROUTER_ID = 'virtual:sea-router';
export const RESOLVED_VIRTUAL_ROUTER_ID = '\0virtual:sea-router';

const VIRTUAL_CSS_SUFFIX = '?sea&type=style&lang.css';
const DEFAULT_ROUTE_EXTENSIONS = ['.sea', '.ts', '.js', '.mts', '.mjs'] as const;

const SEA_DEDUPE_PACKAGES = [
  '@sea/reactivity',
  '@sea/dom',
  '@sea/dom/transitions',
  '@sea/dom/actions',
  '@sea/runtime',
  '@sea/runtime/islands',
  '@sea/shared',
  '@sea/server',
  '@sea/interop',
  '@sea/router',
  '@sea/router/seo',
  '@sea/kit',
  '@sea/devtools',
  '@sea/devtools/ui',
  '@sea/devtools/hook',
  '@sea/compiler/dom',
  '@sea/motion',
  '@sea/forms',
  '@sea/i18n',
  '@sea/kit/auth',
  '@sea-fr/reactivity',
  '@sea-fr/dom',
  '@sea-fr/dom/transitions',
  '@sea-fr/dom/actions',
  '@sea-fr/runtime',
  '@sea-fr/runtime/islands',
  '@sea-fr/shared',
  '@sea-fr/server',
  '@sea-fr/interop',
  '@sea-fr/router',
  '@sea-fr/router/seo',
  '@sea-fr/kit',
  '@sea-fr/kit/auth',
  '@sea-fr/devtools',
  '@sea-fr/devtools/ui',
  '@sea-fr/devtools/hook',
  '@sea-fr/compiler/dom',
  '@sea-fr/motion',
  '@sea-fr/forms',
  '@sea-fr/i18n',
];

function stripQuery(id: string): string {
  const qIdx = id.indexOf('?');
  return qIdx >= 0 ? id.slice(0, qIdx) : id;
}

function isVirtualCssId(id: string): boolean {
  return id.includes('sea&type=style') && id.endsWith('.css');
}

function matchesSeaFile(id: string, include?: SeaPluginOptions['include']): boolean {
  const clean = stripQuery(id);
  if (include instanceof RegExp) return include.test(clean);
  if (typeof include === 'function') return include(clean);
  return clean.endsWith('.sea');
}

function findHooksServerFile(projectRoot: string): string | undefined {
  for (const name of [
    'src/hooks.server.ts',
    'src/hooks.server.mts',
    'src/hooks.server.js',
    'src/hooks.server.mjs',
  ]) {
    const abs = path.resolve(projectRoot, name);
    if (fs.existsSync(abs)) return abs;
  }
  return undefined;
}

function findHooksClientFile(projectRoot: string): string | undefined {
  for (const name of [
    'src/hooks.client.ts',
    'src/hooks.client.mts',
    'src/hooks.client.js',
    'src/hooks.client.mjs',
  ]) {
    const abs = path.resolve(projectRoot, name);
    if (fs.existsSync(abs)) return abs;
  }
  return undefined;
}

function wrapHmrComponent(
  ms: MagicString,
  sourceCode: string,
  componentName: string
): boolean {
  const declPrefix = `export default function ${componentName}(`;
  const idx = sourceCode.indexOf(declPrefix);
  if (idx === -1) return false;

  const implName = `__seaImpl_${componentName}`;
  ms.overwrite(idx, idx + declPrefix.length, `function ${implName}(`);
  const sourceAssign = `${componentName}.__seaSource = `;
  const sourceAssignIdx = sourceCode.indexOf(sourceAssign, idx);
  if (sourceAssignIdx !== -1) {
    ms.overwrite(sourceAssignIdx, sourceAssignIdx + sourceAssign.length, `${implName}.__seaSource = `);
  }
  ms.prepend(
    `import { signal as __seaHmrSignal } from '@sea/reactivity';\n` +
      `import { dynamicComponent as __seaHmrDyn, withHmrState as __seaWithHmrState } from '@sea/dom';\n`
  );
  ms.append(
    `\nconst __seaHotSignal = (import.meta.hot && import.meta.hot.data && import.meta.hot.data.comp) || __seaHmrSignal(${implName});\n` +
      `if (import.meta.hot) {\n` +
      `  import.meta.hot.data.comp = __seaHotSignal;\n` +
      `  __seaHotSignal.set(${implName});\n` +
      `  import.meta.hot.accept();\n` +
      `}\n` +
      `export default function ${componentName}($$props = {}, $$slots = {}) {\n` +
      `  const __frag = document.createDocumentFragment();\n` +
      `  const __anchor = document.createComment('');\n` +
      `  __frag.appendChild(__anchor);\n` +
      `  const __hmrStore = { signals: new Map(), keysSeenInRender: new Set() };\n` +
      `  __seaHmrDyn(\n` +
      `    __anchor,\n` +
      `    () => {\n` +
      `      const comp = __seaHotSignal.get();\n` +
      `      if (!comp) return null;\n` +
      `      const wrapped = (props, slots) => __seaWithHmrState(__hmrStore, () => comp(props, slots));\n` +
      `      try { Object.defineProperty(wrapped, 'name', { value: comp.name || ${JSON.stringify(componentName)} }); } catch {}\n` +
      `      if (comp.__seaSource) wrapped.__seaSource = comp.__seaSource;\n` +
      `      return wrapped;\n` +
      `    },\n` +
      `    $$props,\n` +
      `    $$slots\n` +
      `  );\n` +
      `  return __frag;\n` +
      `}\n` +
      `if (${implName}.__seaSource) ${componentName}.__seaSource = ${implName}.__seaSource;\n`
  );
  return true;
}

type DiscoveryModule = typeof import('@sea/router/discovery');

async function loadRouterDiscovery(required: boolean): Promise<DiscoveryModule | null> {
  try {
    return await import('@sea/router/discovery');
  } catch (err) {
    if (required) {
      throw new Error(
        `[vite-plugin-sea] File-based routing ("virtual:sea-routes" / "virtual:sea-router") requires the optional "@sea/router" package. ` +
          `Install "@sea/router" or pass \`router: false\` to sea().`,
        { cause: err }
      );
    }
    return null;
  }
}

function writeIfChanged(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(targetPath)) {
    const existing = fs.readFileSync(targetPath, 'utf8');
    if (existing === content) return;
  }
  fs.writeFileSync(targetPath, content, 'utf8');
}

function createRouterIntegration(routerOpt: boolean | SeaRouterPluginOptions | undefined) {
  let projectRoot = process.cwd();
  let lastDiscoveredHasServer = false;
  let lastStaticManifestJson: string | null = null;

  const isEnabled = (): boolean => routerOpt !== false;

  const getOpts = (): Required<SeaRouterPluginOptions> => {
    const obj = typeof routerOpt === 'object' ? routerOpt : {};
    return {
      pagesDir: obj.pagesDir ?? 'src/pages',
      paramsDir: obj.paramsDir ?? 'src/params',
      base: obj.base ?? '/',
      extensions: obj.extensions ?? DEFAULT_ROUTE_EXTENSIONS,
      dts: obj.dts !== undefined ? obj.dts : '.sea/routes.d.ts',
    };
  };

  const getAbsPagesDir = (): string => {
    return path.resolve(projectRoot, getOpts().pagesDir);
  };

  const getAbsParamsDir = (): string => {
    return path.resolve(projectRoot, getOpts().paramsDir);
  };

  const isFileInPagesDir = (filePath: string): boolean => {
    const clean = stripQuery(path.resolve(filePath));
    const pagesDir = getAbsPagesDir();
    const rel = path.relative(pagesDir, clean);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return false;
    }
    const ext = path.extname(clean);
    return getOpts().extensions.includes(ext);
  };

  const isFileInParamsDir = (filePath: string): boolean => {
    const clean = stripQuery(path.resolve(filePath));
    const paramsDir = getAbsParamsDir();
    const rel = path.relative(paramsDir, clean);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return false;
    }
    return ['.ts', '.mts', '.js', '.mjs'].includes(path.extname(clean));
  };

  const syncRoutesAndTypes = async (
    required: boolean,
    writeTypes: boolean
  ): Promise<{
    discovery: DiscoveryModule;
    manifestCode: string;
    serverManifestCode: string;
    staticManifestJson: string | null;
    dtsCode: string;
    hasServerFeatures: boolean;
  } | null> => {
    if (!isEnabled()) return null;
    const discovery = await loadRouterDiscovery(required);
    if (!discovery) return null;

    const opts = getOpts();
    const discovered = discovery.discoverRoutes({
      root: projectRoot,
      pagesDir: opts.pagesDir,
      paramsDir: opts.paramsDir,
      base: opts.base,
      extensions: opts.extensions,
    });

    const hooksServerFile = findHooksServerFile(projectRoot);
    const hooksClientFile = findHooksClientFile(projectRoot);
    const hasServerFeatures = Boolean(
      hooksServerFile ||
        discovered.endpoints.length > 0 ||
        discovered.routes.some(
          (r) => Boolean(r.serverFile) || r.layoutServerFiles.length > 0
        )
    );
    lastDiscoveredHasServer = hasServerFeatures;

    const dtsCode = discovery.generateRouteTypes(discovered);
    if (writeTypes && opts.dts !== false) {
      const dtsPath = path.resolve(projectRoot, opts.dts);
      writeIfChanged(dtsPath, dtsCode);

      if (typeof discovery.generatePerRouteTypes === 'function') {
        const perRouteTypes = discovery.generatePerRouteTypes(discovered, { projectRoot });
        for (const [relFile, content] of Object.entries(perRouteTypes)) {
          writeIfChanged(path.resolve(projectRoot, relFile), content);
        }
      }
    }

    const manifestCode = discovery.generateRouteManifestModule(discovered, { projectRoot });
    const serverManifestCode = discovery.generateServerRouteManifestModule(discovered, {
      projectRoot,
      hooksServerFile,
      hooksClientFile,
    });
    const staticManifestJson =
      typeof discovery.generateStaticRouteManifestJson === 'function'
        ? discovery.generateStaticRouteManifestJson(discovered, {
            hooksServerFile,
            hooksClientFile,
          })
        : null;
    lastStaticManifestJson = staticManifestJson;
    if (writeTypes && staticManifestJson && discovered.routes.length > 0) {
      writeIfChanged(path.resolve(projectRoot, '.sea/routes.manifest.json'), staticManifestJson);
    }

    return {
      discovery,
      manifestCode,
      serverManifestCode,
      staticManifestJson,
      dtsCode,
      hasServerFeatures,
    };
  };

  return {
    setRoot(root: string): void {
      projectRoot = root || process.cwd();
    },
    getRoot(): string {
      return projectRoot;
    },
    isEnabled,
    getAbsPagesDir,
    isFileInPagesDir,
    getStaticManifestJson(): string | null {
      return lastStaticManifestJson;
    },
    hasServerFeatures(): boolean {
      if (lastDiscoveredHasServer) return true;
      if (findHooksServerFile(projectRoot)) return true;
      return false;
    },
    syncRoutesAndTypes,
    async loadVirtualRoutes(): Promise<string> {
      const res = await syncRoutesAndTypes(true, true);
      if (!res) {
        throw new Error('[vite-plugin-sea] File-based routing is disabled.');
      }
      return res.manifestCode;
    },
    async loadVirtualServerManifest(): Promise<string> {
      const res = await syncRoutesAndTypes(true, true);
      if (!res) {
        throw new Error('[vite-plugin-sea] File-based routing is disabled.');
      }
      return res.serverManifestCode;
    },
    async loadVirtualRouter(): Promise<string> {
      const discovery = await loadRouterDiscovery(true);
      if (!discovery) {
        throw new Error('[vite-plugin-sea] Failed to load @sea/router/discovery.');
      }
      return discovery.generateRouterVirtualModule({
        projectRoot,
        hooksClientFile: findHooksClientFile(projectRoot),
      });
    },
    attachWatcher(server: ViteDevServer): void {
      if (!isEnabled() || !server.watcher) return;
      const pagesDir = getAbsPagesDir();
      if (fs.existsSync(pagesDir)) {
        server.watcher.add?.(pagesDir);
      }
      const paramsDir = getAbsParamsDir();
      if (fs.existsSync(paramsDir)) {
        server.watcher.add?.(paramsDir);
      }

      const handleRouteFileMutation = async (filePath: string): Promise<void> => {
        const isHooksServer = /hooks\.server\.(?:[cm]?[jt]s)$/i.test(filePath);
        const isHooksClient = /hooks\.client\.(?:[cm]?[jt]s)$/i.test(filePath);
        const isParamFile = isFileInParamsDir(filePath);
        if (!isHooksServer && !isHooksClient && !isParamFile && !isFileInPagesDir(filePath)) return;

        try {
          await syncRoutesAndTypes(false, true);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          server.ws?.send?.({
            type: 'error',
            err: {
              message,
              stack: err instanceof Error ? (err.stack ?? '') : '',
              plugin: 'vite-plugin-sea',
            },
          });
          return;
        }

        const serverMod = server.moduleGraph?.getModuleById(
          RESOLVED_VIRTUAL_SERVER_MANIFEST_ID
        );
        if (serverMod) {
          server.moduleGraph.invalidateModule(serverMod);
        }

        const routerMod = server.moduleGraph?.getModuleById(RESOLVED_VIRTUAL_ROUTER_ID);
        if (isHooksClient && routerMod) {
          server.moduleGraph.invalidateModule(routerMod);
        }

        const routesMod = server.moduleGraph?.getModuleById(RESOLVED_VIRTUAL_ROUTES_ID);
        if (routesMod) {
          if (typeof server.reloadModule === 'function') {
            await server.reloadModule(routesMod);
          } else {
            server.moduleGraph.invalidateModule(routesMod);
            if (routerMod) {
              server.moduleGraph.invalidateModule(routerMod);
            }
          }
        }
      };

      server.watcher.on?.('add', (filePath: string) => {
        void handleRouteFileMutation(filePath);
      });
      server.watcher.on?.('unlink', (filePath: string) => {
        void handleRouteFileMutation(filePath);
      });
    },
  };
}

/**
 * Standalone Vite plugin for Sea file-based routing (`virtual:sea-routes` & `virtual:sea-router`).
 * Note: `sea()` already includes this integration automatically when `router !== false`.
 */
export function seaRouter(options: SeaRouterPluginOptions = {}): Plugin {
  const integration = createRouterIntegration(options);

  return {
    name: 'vite-plugin-sea-router',
    enforce: 'pre',

    configResolved(config: ResolvedConfig): void {
      integration.setRoot(config.root || process.cwd());
    },

    async buildStart(): Promise<void> {
      if (fs.existsSync(integration.getAbsPagesDir())) {
        await integration.syncRoutesAndTypes(false, true);
      }
    },

    resolveId(id: string): string | null {
      if (id === VIRTUAL_ROUTES_ID) return RESOLVED_VIRTUAL_ROUTES_ID;
      if (id === VIRTUAL_ROUTER_ID) return RESOLVED_VIRTUAL_ROUTER_ID;
      if (id === VIRTUAL_SERVER_MANIFEST_ID) return RESOLVED_VIRTUAL_SERVER_MANIFEST_ID;
      return null;
    },

    load(id: string): Promise<string> | null {
      if (id === RESOLVED_VIRTUAL_ROUTES_ID) {
        return integration.loadVirtualRoutes();
      }
      if (id === RESOLVED_VIRTUAL_ROUTER_ID) {
        return integration.loadVirtualRouter();
      }
      if (id === RESOLVED_VIRTUAL_SERVER_MANIFEST_ID) {
        return integration.loadVirtualServerManifest();
      }
      return null;
    },

    configureServer(server: ViteDevServer): void {
      integration.attachWatcher(server);
    },

    generateBundle(): void {
      const staticManifest = integration.getStaticManifestJson();
      if (staticManifest) {
        this.emitFile({
          type: 'asset',
          fileName: 'routes.manifest.json',
          source: staticManifest,
        });
      }
    },
  };
}

export function sea(options: SeaPluginOptions = {}): Plugin {
  const styleCache = new Map<string, string>();
  const codeCache = new Map<string, string>();
  const routerIntegration = createRouterIntegration(options.router);
  let isDev = false;
  let isSsrBuild = false;
  let mode = 'development';
  let projectRoot = process.cwd();
  let configHmr = true;
  let isActive = true;

  const compileView = (
    source: string,
    filename: string,
    target: 'dom' | 'ssr' = 'dom'
  ): CompileResult => {
    const result = compile(source, {
      filename,
      target,
      dev: isDev,
      minifyCss: options.minifyCss ?? !isDev,
      sourceMaps: true,
      cssMode: target === 'ssr' ? 'inject' : 'external',
      whitespace: options.whitespace,
      plugins: options.plugins,
    });
    options.onCompile?.(result, filename);
    return result;
  };

  const syncEnvTypes = (): void => {
    const { publicEnv, privateEnv } = collectClassifiedEnv(projectRoot, mode, options.env);
    writeEnvTypesIfChanged(projectRoot, generateEnvDts(publicEnv, privateEnv));
  };

  const plugin: Plugin = {
    name: 'vite-plugin-sea',
    enforce: 'pre',

    config(): UserConfig {
      return {
        resolve: {
          dedupe: SEA_DEDUPE_PACKAGES,
        },
        optimizeDeps: {
          exclude: SEA_DEDUPE_PACKAGES,
        },
      };
    },

    configResolved(config: ResolvedConfig): void {
      isDev = config.command === 'serve';
      isSsrBuild = Boolean(config.build?.ssr);
      mode = config.mode ?? (isDev ? 'development' : 'production');
      projectRoot = config.root || process.cwd();
      configHmr = options.hmr ?? isDev;
      routerIntegration.setRoot(projectRoot);
      const firstSea = config.plugins?.find((p) => p.name === 'vite-plugin-sea');
      isActive = !firstSea || firstSea === plugin;

      if (isActive && options.plugins && options.plugins.length > 0) {
        const pluginDiags = validateCompilerPlugins(options.plugins);
        for (const diag of pluginDiags) {
          if (diag.severity === 'warning') {
            config.logger?.warn?.(formatDiagnostic(diag, ''));
          }
        }
        const fatal = pluginDiags.find((d) => d.severity === 'error');
        if (fatal) {
          throw new Error(formatDiagnostic(fatal, ''));
        }
      }
    },

    async buildStart(): Promise<void> {
      if (!isActive) return;
      if (fs.existsSync(routerIntegration.getAbsPagesDir())) {
        await routerIntegration.syncRoutesAndTypes(false, true);
        syncEnvTypes();
      }
    },

    resolveId(
      id: string,
      importer?: string,
      resolveOptions?: { ssr?: boolean }
    ): string | null {
      if (!isActive) return null;

      const isSsrRequest = Boolean(resolveOptions?.ssr || isSsrBuild);
      const enforceBoundary = options.enforceServerBoundary !== false;

      if (enforceBoundary && !isSsrRequest && isServerOnlySpecifier(id)) {
        throw createClientBoundaryError(id, importer);
      }

      const virtualEnvId = resolveVirtualEnvId(id);
      if (virtualEnvId) return virtualEnvId;

      if (isVirtualCssId(id)) {
        return id;
      }
      if (routerIntegration.isEnabled()) {
        if (id === VIRTUAL_ROUTES_ID) return RESOLVED_VIRTUAL_ROUTES_ID;
        if (id === VIRTUAL_ROUTER_ID) return RESOLVED_VIRTUAL_ROUTER_ID;
        if (id === VIRTUAL_SERVER_MANIFEST_ID) return RESOLVED_VIRTUAL_SERVER_MANIFEST_ID;
      }
      return null;
    },

    load(id: string, loadOptions?: { ssr?: boolean }): string | null | Promise<string | null> {
      if (!isActive) return null;

      const isSsrRequest = Boolean(loadOptions?.ssr || isSsrBuild);
      if (options.enforceServerBoundary !== false && !isSsrRequest && isServerOnlySpecifier(stripQuery(id))) {
        throw createClientBoundaryError(id);
      }

      if (id === RESOLVED_ENV_STATIC_PRIVATE) {
        const { privateEnv } = collectClassifiedEnv(projectRoot, mode, options.env);
        return generateStaticEnvModule(privateEnv);
      }
      if (id === RESOLVED_ENV_STATIC_PUBLIC) {
        const { publicEnv } = collectClassifiedEnv(projectRoot, mode, options.env);
        return generateStaticEnvModule(publicEnv);
      }
      if (id === RESOLVED_ENV_DYNAMIC_PRIVATE) {
        return generateDynamicEnvModule(false, options.env?.publicPrefix);
      }
      if (id === RESOLVED_ENV_DYNAMIC_PUBLIC) {
        return generateDynamicEnvModule(true, options.env?.publicPrefix);
      }

      if (isVirtualCssId(id)) {
        const cleanId = stripQuery(id);
        const cached = styleCache.get(cleanId);
        if (cached !== undefined) {
          return cached;
        }
        if (fs.existsSync(cleanId)) {
          const src = fs.readFileSync(cleanId, 'utf8');
          const compiled = compileView(src, cleanId, 'dom');
          const css = compiled.css ?? '';
          styleCache.set(cleanId, css);
          return css;
        }
        return '';
      }
      if (routerIntegration.isEnabled()) {
        if (id === RESOLVED_VIRTUAL_ROUTES_ID) {
          return routerIntegration.loadVirtualRoutes();
        }
        if (id === RESOLVED_VIRTUAL_ROUTER_ID) {
          return routerIntegration.loadVirtualRouter();
        }
        if (id === RESOLVED_VIRTUAL_SERVER_MANIFEST_ID) {
          return routerIntegration.loadVirtualServerManifest();
        }
      }
      if (isImageAssetQuery(id)) {
        return generateOptimizedImageModule(id, projectRoot);
      }
      return null;
    },

    transform(code: string, id: string, transformOptions?: { ssr?: boolean }) {
      if (!isActive) return null;
      const isSsrRequest = Boolean(transformOptions?.ssr || isSsrBuild);
      if (options.enforceServerBoundary !== false && !isSsrRequest && isServerOnlySpecifier(stripQuery(id))) {
        throw createClientBoundaryError(id);
      }
      if (isVirtualCssId(id)) return null;
      if (!matchesSeaFile(id, options.include)) return null;

      const cleanId = stripQuery(id);
      const target = transformOptions?.ssr ? 'ssr' : 'dom';
      const result = compileView(code, cleanId, target);

      for (const diag of result.diagnostics) {
        if (diag.severity === 'warning') {
          this.warn(formatDiagnostic(diag, code));
        }
      }
      const firstError = result.diagnostics.find((d) => d.severity === 'error');
      if (firstError) {
        this.error(formatDiagnostic(firstError, code));
      }

      const ms = new MagicString(result.code);
      if (target === 'dom') {
        codeCache.set(cleanId, result.code);
        if (result.css && result.css.trim()) {
          styleCache.set(cleanId, result.css);
          const virtualCssId = `${cleanId}${VIRTUAL_CSS_SUFFIX}`;
          ms.prepend(`import ${JSON.stringify(virtualCssId)};\n`);
        } else {
          styleCache.delete(cleanId);
        }

        if (configHmr) {
          wrapHmrComponent(ms, result.code, result.meta.componentName);
        }
      }

      return {
        code: ms.toString(),
        map: ms.generateMap({
          source: cleanId,
          file: `${cleanId}.mjs`,
          includeContent: true,
          hires: true,
        }),
      };
    },

    configureServer(server: ViteDevServer): void {
      if (!isActive) return;
      routerIntegration.attachWatcher(server);
      attachDevSsrMiddleware(server, {
        fullstack: options.fullstack,
        hasServerFeatures: () => routerIntegration.hasServerFeatures(),
      });
    },

    async handleHotUpdate(ctx: HmrContext): Promise<ModuleNode[] | void> {
      if (!isActive) return;
      if (!matchesSeaFile(ctx.file, options.include)) return;

      const nextSource = await ctx.read();
      const result = compileView(nextSource, ctx.file, 'dom');
      const nextCss = result.css?.trim() ?? '';
      const prevCss = styleCache.get(ctx.file)?.trim() ?? '';
      const prevCode = codeCache.get(ctx.file);
      codeCache.set(ctx.file, result.code);

      const virtualCssId = `${ctx.file}${VIRTUAL_CSS_SUFFIX}`;
      const cssMod = ctx.server.moduleGraph.getModuleById(virtualCssId);

      // CSS-only hot update optimization:
      // If compiled JS is unchanged and only CSS changed, invalidate only the CSS module!
      if (prevCode !== undefined && prevCode === result.code && nextCss !== prevCss) {
        if (nextCss) {
          styleCache.set(ctx.file, result.css ?? '');
        } else {
          styleCache.delete(ctx.file);
        }
        if (cssMod) {
          ctx.server.moduleGraph.invalidateModule(cssMod);
          return [cssMod];
        }
      }

      const updated: ModuleNode[] = [...ctx.modules];
      if (nextCss !== prevCss) {
        if (nextCss) {
          styleCache.set(ctx.file, result.css ?? '');
        } else {
          styleCache.delete(ctx.file);
        }
        if (cssMod) {
          ctx.server.moduleGraph.invalidateModule(cssMod);
          updated.push(cssMod);
        }
      }

      return updated;
    },

    generateBundle(): void {
      if (!isActive || isDev) return;
      const staticManifest = routerIntegration.getStaticManifestJson();
      if (staticManifest) {
        this.emitFile({
          type: 'asset',
          fileName: 'routes.manifest.json',
          source: staticManifest,
        });
      }
    },
  };

  return plugin;
}

export default sea;
