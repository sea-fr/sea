/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { normalizeBasePath } from './contracts';
import { SeaRouterError } from './errors';
import {
  BUILTIN_PARAM_MATCHERS,
  compareRouteRecords,
  computeRouteScore,
  parseRoutePath,
} from './matcher';
import type { CompiledRouteRecord, RouteSegment } from './types';

export interface DiscoveredRouteItem {
  readonly id: string;
  readonly filePath: string;
  readonly relativePath: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isIndex: boolean;
  readonly isCatchAll: boolean;
  readonly isNotFound: boolean;
  readonly layoutFiles: readonly string[];
  readonly layoutServerFiles: readonly string[];
  readonly serverFile?: string;
  readonly errorFile?: string;
}

export interface DiscoveredApiEndpoint {
  readonly id: string;
  readonly filePath: string;
  readonly relativePath: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isCatchAll: boolean;
  readonly kind: 'endpoint' | 'server-only';
}

export interface DiscoveredRoutes {
  readonly pagesDir: string;
  readonly base: string;
  readonly routes: readonly DiscoveredRouteItem[];
  readonly endpoints: readonly DiscoveredApiEndpoint[];
  readonly paramFiles: Readonly<Record<string, string>>;
  readonly notFoundFile?: string;
  readonly rootLayoutFile?: string;
  readonly rootLayoutServerFile?: string;
  readonly rootErrorFile?: string;
}

export interface DiscoveryOptions {
  /** Directory to scan for pages. Defaults to 'src/pages' relative to root. */
  readonly pagesDir?: string;
  /** Directory to scan for param matchers. Defaults to 'src/params' relative to root. */
  readonly paramsDir?: string;
  /** Project root directory. Defaults to process.cwd(). */
  readonly root?: string;
  /** Base URL path. Defaults to '/'. */
  readonly base?: string;
  /** Allowed file extensions. Defaults to ['.sea', '.ts', '.js', '.mts', '.mjs']. */
  readonly extensions?: readonly string[];
  /** Optional file list to parse without scanning filesystem (for in-memory tests). */
  readonly files?: readonly string[];
}

const DEFAULT_EXTENSIONS = ['.sea', '.ts', '.js', '.mts', '.mjs'] as const;
const PARAM_EXTENSIONS = ['.ts', '.mts', '.js', '.mjs'] as const;
const VALID_GROUP_NAME_RE = /^\(([a-zA-Z0-9_-]+)\)$/;
const VALID_MATCHER_NAME_RE = /^[a-zA-Z_$][a-zA-Z0-9_$-]*$/;

function isGroupSegment(seg: string): boolean {
  return seg.startsWith('(') || seg.endsWith(')');
}

function parseSegmentSyntax(rawSeg: string, fullFilePath: string): string {
  if (isGroupSegment(rawSeg)) {
    if (!VALID_GROUP_NAME_RE.test(rawSeg)) {
      throw new SeaRouterError(
        'INVALID_ROUTE_CONVENTION',
        `Invalid route group segment "${rawSeg}" in "${fullFilePath}". Expected "(groupName)" using alphanumeric, "-", or "_" characters.`
      );
    }
    return '';
  }

  // Reject optional segments or double brackets such as [[id]] before regex matching
  if (rawSeg.includes('[[') || rawSeg.includes(']]')) {
    throw new SeaRouterError(
      'INVALID_ROUTE_CONVENTION',
      `Optional or nested bracket segment "${rawSeg}" in "${fullFilePath}" is not supported.`
    );
  }

  // Check catch-all: [...slug] or [...slug=matcher]
  const catchAllMatch = /^\[\.\.\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?:=([a-zA-Z_$][a-zA-Z0-9_$-]*))?\]$/.exec(
    rawSeg
  );
  if (catchAllMatch) {
    return catchAllMatch[2] ? `*${catchAllMatch[1]}=${catchAllMatch[2]}` : `*${catchAllMatch[1]}`;
  }

  // Check dynamic: [id] or [id=matcher]
  const dynamicMatch = /^\[([a-zA-Z_$][a-zA-Z0-9_$]*)(?:=([a-zA-Z_$][a-zA-Z0-9_$-]*))?\]$/.exec(
    rawSeg
  );
  if (dynamicMatch) {
    return dynamicMatch[2] ? `:${dynamicMatch[1]}=${dynamicMatch[2]}` : `:${dynamicMatch[1]}`;
  }

  // Check for malformed brackets
  if (rawSeg.includes('[') || rawSeg.includes(']')) {
    throw new SeaRouterError(
      'INVALID_ROUTE_CONVENTION',
      `Invalid route segment "${rawSeg}" in "${fullFilePath}". Expected "[param]", "[param=matcher]", or "[...slug]".`
    );
  }

  return rawSeg;
}

interface DirectoryNode {
  readonly dirPath: string;
  readonly relDirPath: string;
  readonly segName: string;
  layoutFile?: string;
  layoutServerFile?: string;
  errorFile?: string;
  notFoundFile?: string;
  pageFiles: Map<string, string>; // baseName -> fullPath
  serverFiles: Map<string, string>; // baseName (without .server) -> fullPath
  endpointFiles: Map<string, string>; // baseName (e.g. api/*.ts or *.endpoint.ts) -> fullPath
  subDirs: Map<string, DirectoryNode>;
}

function createDirectoryNode(dirPath: string, relDirPath: string, segName: string): DirectoryNode {
  return {
    dirPath,
    relDirPath,
    segName,
    pageFiles: new Map(),
    serverFiles: new Map(),
    endpointFiles: new Map(),
    subDirs: new Map(),
  };
}

function toSafeId(pagesDir: string, filePath: string, suffix = ''): string {
  const rel = path.relative(pagesDir, filePath).replace(/\\/g, '/');
  const clean = rel.replace(/[^a-zA-Z0-9_$]/g, '_');
  return suffix ? `${clean}_${suffix}` : clean;
}

function isInApiDirectory(relDir: string): boolean {
  if (!relDir) return false;
  const parts = relDir.split('/');
  return parts.some((p) => p === 'api');
}

/**
 * Scans a file-based routing directory (`src/pages`) and compiles all routes,
 * paired `.server.ts` files, API endpoints, layouts, error boundaries, and 404 handlers
 * into deterministic discovered routes.
 */
const discoveryCache = new Map<string, { mtimeHash: string; result: DiscoveredRoutes }>();

export function clearDiscoveryCache(): void {
  discoveryCache.clear();
}

export function discoverRoutes(options: DiscoveryOptions = {}): DiscoveredRoutes {
  const root = options.root ? path.resolve(options.root) : process.cwd();
  const pagesDir = options.pagesDir
    ? path.resolve(root, options.pagesDir)
    : path.join(root, 'src/pages');
  const base = normalizeBasePath(options.base ?? '/');
  const extensions = options.extensions ?? DEFAULT_EXTENSIONS;

  let allFiles: Array<{ fullPath: string; relPath: string }> = [];
  let mtimeKeyParts: string[] = [];

  if (options.files) {
    allFiles = options.files.map((f) => {
      const fullPath = path.isAbsolute(f) ? f : path.join(pagesDir, f);
      let mtime = 0;
      try {
        mtime = fs.statSync(fullPath).mtimeMs;
      } catch {}
      mtimeKeyParts.push(`${fullPath}:${mtime}`);
      return {
        fullPath,
        relPath: (path.isAbsolute(f) ? path.relative(pagesDir, f) : f).replace(/\\/g, '/'),
      };
    });
  } else if (fs.existsSync(pagesDir)) {
    function walk(dir: string): void {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name);
          if (extensions.includes(ext)) {
            let mtime = 0;
            try {
              mtime = fs.statSync(full).mtimeMs;
            } catch {}
            mtimeKeyParts.push(`${full}:${mtime}`);
            const rel = path.relative(pagesDir, full).replace(/\\/g, '/');
            allFiles.push({ fullPath: full, relPath: rel });
          }
        }
      }
    }
    walk(pagesDir);
  }

  const paramsDir = options.paramsDir
    ? path.resolve(root, options.paramsDir)
    : path.join(root, 'src/params');

  const paramFiles: Record<string, string> = {};
  const paramMtimes: string[] = [];
  if (fs.existsSync(paramsDir)) {
    const paramEntries = fs.readdirSync(paramsDir, { withFileTypes: true });
    paramEntries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of paramEntries) {
      if (!entry.isFile() || entry.name.startsWith('.') || entry.name.endsWith('.d.ts')) continue;
      const ext = path.extname(entry.name);
      if (!(PARAM_EXTENSIONS as readonly string[]).includes(ext)) continue;
      const matcherName = entry.name.slice(0, -ext.length);
      if (!VALID_MATCHER_NAME_RE.test(matcherName)) {
        throw new SeaRouterError(
          'INVALID_ROUTE_CONVENTION',
          `Invalid param matcher filename "${entry.name}" in "${paramsDir}".`
        );
      }
      const full = path.join(paramsDir, entry.name);
      paramFiles[matcherName] = full;
      let mtime = 0;
      try {
        mtime = fs.statSync(full).mtimeMs;
      } catch {}
      paramMtimes.push(`${full}:${mtime}`);
    }
  }

  // Sort deterministically so conflict reporting is OS-independent
  allFiles.sort((a, b) => a.relPath.localeCompare(b.relPath));
  mtimeKeyParts.sort();
  const extKey = extensions.slice().sort().join('|');
  const cacheKey = `${pagesDir}|${paramsDir}|${base}|${extKey}|${mtimeKeyParts.join(',')}|${paramMtimes.join(',')}`;
  const cached = discoveryCache.get(cacheKey);
  if (cached) {
    return cached.result;
  }

  // Build directory tree
  const rootDirNode = createDirectoryNode(pagesDir, '', '');

  for (const file of allFiles) {
    const ext = path.extname(file.relPath);
    if (!extensions.includes(ext)) continue;

    // Ignore TypeScript declaration files inside src/pages
    if (file.relPath.endsWith('.d.ts')) continue;

    const parts = file.relPath.slice(0, -ext.length).split('/');
    const fileName = parts.pop()!;

    let current = rootDirNode;
    let accumulatedRel = '';

    for (const part of parts) {
      accumulatedRel = accumulatedRel ? `${accumulatedRel}/${part}` : part;
      let next = current.subDirs.get(part);
      if (!next) {
        next = createDirectoryNode(path.join(pagesDir, accumulatedRel), accumulatedRel, part);
        current.subDirs.set(part, next);
      }
      current = next;
    }

    // 1. Server-only paired modules: `*.server.{ts,js,mts,mjs}`
    if (ext !== '.sea' && fileName.endsWith('.server')) {
      const baseServerName = fileName.slice(0, -'.server'.length);
      if (baseServerName === 'layout') {
        if (current.layoutServerFile) {
          throw new SeaRouterError(
            'DUPLICATE_ROUTE',
            `Duplicate server layout file detected: "${path.relative(root, current.layoutServerFile)}" and "${path.relative(root, file.fullPath)}".`
          );
        }
        current.layoutServerFile = file.fullPath;
      } else {
        const existingServer = current.serverFiles.get(baseServerName);
        if (existingServer) {
          throw new SeaRouterError(
            'DUPLICATE_ROUTE',
            `Duplicate server route file detected: "${path.relative(root, existingServer)}" and "${path.relative(root, file.fullPath)}".`
          );
        }
        current.serverFiles.set(baseServerName, file.fullPath);
      }
      continue;
    }

    // 2. Explicit HTTP API endpoints: `src/pages/api/**/*.{ts,js}` or `*.endpoint.{ts,js}`
    if (
      ext !== '.sea' &&
      (isInApiDirectory(current.relDirPath) || fileName.endsWith('.endpoint'))
    ) {
      const endpointBase = fileName.endsWith('.endpoint')
        ? fileName.slice(0, -'.endpoint'.length)
        : fileName;
      const existingEndpoint = current.endpointFiles.get(endpointBase);
      if (existingEndpoint) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Duplicate API endpoint detected: "${path.relative(root, existingEndpoint)}" and "${path.relative(root, file.fullPath)}".`
        );
      }
      current.endpointFiles.set(endpointBase, file.fullPath);
      continue;
    }

    // 3. Page, Layout, Error, Not-found components
    if (fileName === 'layout') {
      if (current.layoutFile) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Duplicate layout file detected: "${path.relative(root, current.layoutFile)}" and "${path.relative(root, file.fullPath)}".`
        );
      }
      current.layoutFile = file.fullPath;
    } else if (fileName === 'error') {
      if (current.errorFile) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Duplicate error boundary file detected: "${path.relative(root, current.errorFile)}" and "${path.relative(root, file.fullPath)}".`
        );
      }
      current.errorFile = file.fullPath;
    } else if (fileName === 'not-found') {
      if (current.notFoundFile) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Duplicate not-found file detected: "${path.relative(root, current.notFoundFile)}" and "${path.relative(root, file.fullPath)}".`
        );
      }
      current.notFoundFile = file.fullPath;
    } else {
      const existingPage = current.pageFiles.get(fileName);
      if (existingPage) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Duplicate route file detected: "${path.relative(root, existingPage)}" and "${path.relative(root, file.fullPath)}".`
        );
      }
      current.pageFiles.set(fileName, file.fullPath);
    }
  }

  const discoveredItems: DiscoveredRouteItem[] = [];
  const discoveredEndpoints: DiscoveredApiEndpoint[] = [];
  const pathToSourceFile = new Map<string, string>();
  const endpointPathToSourceFile = new Map<string, string>();
  const dynamicParamAtPos = new Map<string, { param: string; file: string }>();
  let resolvedNotFoundFile = rootDirNode.notFoundFile;

  function validateRouteConflicts(
    parsed: ReturnType<typeof parseRoutePath>,
    fullPath: string,
    targetMap: Map<string, string>,
    kindLabel: string
  ): void {
    const existingFile = targetMap.get(parsed.fullPath);
    if (existingFile) {
      throw new SeaRouterError(
        'DUPLICATE_ROUTE',
        `${kindLabel} conflict detected: both "${path.relative(root, existingFile)}" and "${path.relative(root, fullPath)}" resolve to path "${parsed.fullPath}".`
      );
    }
    targetMap.set(parsed.fullPath, fullPath);

    for (let i = 0; i < parsed.segments.length; i++) {
      const seg = parsed.segments[i];
      if (!seg) continue;
      if (seg.matcher && !paramFiles[seg.matcher] && !BUILTIN_PARAM_MATCHERS[seg.matcher]) {
        throw new SeaRouterError(
          'INVALID_ROUTE_CONVENTION',
          `Unknown param matcher "=${seg.matcher}" in "${path.relative(root, fullPath)}". Create "${path.relative(root, path.join(paramsDir, `${seg.matcher}.ts`))}" or use a built-in matcher (${Object.keys(BUILTIN_PARAM_MATCHERS).join(', ')}).`
        );
      }
      if (seg.kind === 'dynamic' && seg.name) {
        const prefix = parsed.segments.slice(0, i).map((s) => s.raw).join('/');
        const key = `${prefix}/[${i}]=${seg.matcher ?? ''}`;
        const existing = dynamicParamAtPos.get(key);
        if (existing && existing.param !== seg.name) {
          throw new SeaRouterError(
            'CONFLICTING_DYNAMIC_SEGMENT',
            `Ambiguous dynamic route conflict: ":${seg.name}" in "${path.relative(root, fullPath)}" conflicts with ":${existing.param}" in "${path.relative(root, existing.file)}" at the same URL position.`
          );
        }
        if (!existing) {
          dynamicParamAtPos.set(key, { param: seg.name, file: fullPath });
        }
      }
    }
  }

  function traverse(
    node: DirectoryNode,
    urlSegments: string[],
    layoutChain: string[],
    layoutServerChain: string[],
    activeErrorFile?: string
  ): void {
    const nextLayouts = node.layoutFile ? [...layoutChain, node.layoutFile] : layoutChain;
    const nextLayoutServers = node.layoutServerFile
      ? [...layoutServerChain, node.layoutServerFile]
      : layoutServerChain;
    const nextError = node.errorFile ?? activeErrorFile;

    // Support not-found.sea inside root route groups `(group)/not-found.sea`
    if (node !== rootDirNode && urlSegments.length === 0 && node.notFoundFile) {
      if (resolvedNotFoundFile && resolvedNotFoundFile !== node.notFoundFile) {
        throw new SeaRouterError(
          'DUPLICATE_ROUTE',
          `Route conflict detected: multiple root not-found handlers "${path.relative(root, resolvedNotFoundFile)}" and "${path.relative(root, node.notFoundFile)}".`
        );
      }
      resolvedNotFoundFile = node.notFoundFile;
    }

    const pairedServerKeys = new Set<string>();

    // Process page files in this directory
    for (const [rawName, fullPath] of node.pageFiles.entries()) {
      const isIndex = rawName === 'index';
      const fileUrlPart = isIndex ? '' : parseSegmentSyntax(rawName, fullPath);

      const combinedSegments = fileUrlPart
        ? [...urlSegments, fileUrlPart]
        : [...urlSegments];

      const urlPath = combinedSegments.length === 0 ? '/' : `/${combinedSegments.join('/')}`;
      const parsed = parseRoutePath(urlPath);

      validateRouteConflicts(parsed, fullPath, pathToSourceFile, 'Route');

      const pairedServerFile = node.serverFiles.get(rawName);
      if (pairedServerFile) {
        pairedServerKeys.add(rawName);
      }

      const id = toSafeId(pagesDir, fullPath);

      discoveredItems.push({
        id,
        filePath: fullPath,
        relativePath: path.relative(pagesDir, fullPath).replace(/\\/g, '/'),
        fullPath: parsed.fullPath,
        segments: parsed.segments,
        score: computeRouteScore(parsed.segments, parsed.isNotFound),
        isIndex,
        isCatchAll: parsed.isCatchAll,
        isNotFound: parsed.isNotFound,
        layoutFiles: nextLayouts,
        layoutServerFiles: nextLayoutServers,
        serverFile: pairedServerFile,
        errorFile: nextError,
      });
    }

    // Process unpaired `.server.ts` files as server-only HTTP endpoints
    for (const [rawName, fullPath] of node.serverFiles.entries()) {
      if (pairedServerKeys.has(rawName)) continue;
      const isIndex = rawName === 'index';
      const fileUrlPart = isIndex ? '' : parseSegmentSyntax(rawName, fullPath);
      const combinedSegments = fileUrlPart
        ? [...urlSegments, fileUrlPart]
        : [...urlSegments];
      const urlPath = combinedSegments.length === 0 ? '/' : `/${combinedSegments.join('/')}`;
      const parsed = parseRoutePath(urlPath);

      validateRouteConflicts(parsed, fullPath, endpointPathToSourceFile, 'Endpoint');

      const id = toSafeId(pagesDir, fullPath, 'endpoint');
      discoveredEndpoints.push({
        id,
        filePath: fullPath,
        relativePath: path.relative(pagesDir, fullPath).replace(/\\/g, '/'),
        fullPath: parsed.fullPath,
        segments: parsed.segments,
        score: computeRouteScore(parsed.segments, false),
        isCatchAll: parsed.isCatchAll,
        kind: 'server-only',
      });
    }

    // Process explicit API endpoint files (`api/*.ts`, `*.endpoint.ts`)
    for (const [rawName, fullPath] of node.endpointFiles.entries()) {
      const isIndex = rawName === 'index';
      const fileUrlPart = isIndex ? '' : parseSegmentSyntax(rawName, fullPath);
      const combinedSegments = fileUrlPart
        ? [...urlSegments, fileUrlPart]
        : [...urlSegments];
      const urlPath = combinedSegments.length === 0 ? '/' : `/${combinedSegments.join('/')}`;
      const parsed = parseRoutePath(urlPath);

      validateRouteConflicts(parsed, fullPath, endpointPathToSourceFile, 'Endpoint');

      const id = toSafeId(pagesDir, fullPath, 'api');
      discoveredEndpoints.push({
        id,
        filePath: fullPath,
        relativePath: path.relative(pagesDir, fullPath).replace(/\\/g, '/'),
        fullPath: parsed.fullPath,
        segments: parsed.segments,
        score: computeRouteScore(parsed.segments, false),
        isCatchAll: parsed.isCatchAll,
        kind: 'endpoint',
      });
    }

    // Traverse subdirectories
    for (const [subName, subNode] of node.subDirs.entries()) {
      const segUrlPart = parseSegmentSyntax(subName, subNode.dirPath);
      const nextUrlSegments = segUrlPart
        ? [...urlSegments, segUrlPart]
        : [...urlSegments];

      traverse(subNode, nextUrlSegments, nextLayouts, nextLayoutServers, nextError);
    }
  }

  traverse(rootDirNode, [], [], [], undefined);

  // Deterministic sorting matching unified routing engine: Static > Dynamic > Catch-all > Not Found
  discoveredItems.sort((a, b) =>
    compareRouteRecords(
      a as unknown as CompiledRouteRecord,
      b as unknown as CompiledRouteRecord
    )
  );
  discoveredEndpoints.sort((a, b) =>
    compareRouteRecords(
      a as unknown as CompiledRouteRecord,
      b as unknown as CompiledRouteRecord
    )
  );

  const result: DiscoveredRoutes = {
    pagesDir,
    base,
    routes: discoveredItems,
    endpoints: discoveredEndpoints,
    paramFiles,
    notFoundFile: resolvedNotFoundFile,
    rootLayoutFile: rootDirNode.layoutFile,
    rootLayoutServerFile: rootDirNode.layoutServerFile,
    rootErrorFile: rootDirNode.errorFile,
  };

  discoveryCache.set(cacheKey, { mtimeHash: cacheKey, result });
  return result;
}

/**
 * Generates the JavaScript code for the client virtual module `virtual:sea-routes`.
 * Emits a `RouteManifest` v1 compliant object with code-split `() => import(...)` loaders.
 * Server-only files (`.server.ts`, `layout.server.ts`, and API endpoints) are strictly excluded.
 */
export function generateRouteManifestModule(
  discovered: DiscoveredRoutes,
  options: { projectRoot?: string } = {}
): string {
  const root = options.projectRoot ? path.resolve(options.projectRoot) : process.cwd();

  const toImportPath = (absPath: string): string => {
    const rel = path.relative(root, absPath).replace(/\\/g, '/');
    return rel.startsWith('.') ? rel : `/${rel}`;
  };

  const paramEntries = Object.entries(discovered.paramFiles).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const toParamIdent = (name: string): string =>
    `__seaParam_${name.replace(/[^a-zA-Z0-9_$]/g, '_')}`;

  const lines: string[] = [
    `// Auto-generated by @sea/router. Do not edit manually.`,
    `import { ROUTE_MANIFEST_VERSION } from '@sea/router';`,
    ...paramEntries.map(
      ([name, absPath]) =>
        `import * as ${toParamIdent(name)} from ${JSON.stringify(toImportPath(absPath))};`
    ),
    ``,
    `export const paramMatchers = {`,
    ...paramEntries.map(
      ([name]) =>
        `  ${JSON.stringify(name)}: ${toParamIdent(name)}.match ?? ${toParamIdent(name)}.default,`
    ),
    `};`,
    ``,
    `export const routes = [`,
  ];

  for (const item of discovered.routes) {
    const importSpec = toImportPath(item.filePath);
    const hasServerLoader = Boolean(item.serverFile || item.layoutServerFiles.length > 0);
    lines.push(`  {`);
    lines.push(`    id: ${JSON.stringify(item.id)},`);
    lines.push(`    fullPath: ${JSON.stringify(item.fullPath)},`);
    lines.push(`    segments: ${JSON.stringify(item.segments)},`);
    lines.push(`    score: ${item.score},`);
    lines.push(`    isIndex: ${item.isIndex},`);
    lines.push(`    isCatchAll: ${item.isCatchAll},`);
    lines.push(`    isNotFound: ${item.isNotFound},`);
    lines.push(`    hasServerLoader: ${hasServerLoader},`);

    if (item.layoutFiles.length > 0) {
      lines.push(`    layoutChain: [`);
      for (const layoutFile of item.layoutFiles) {
        const layoutId = toSafeId(discovered.pagesDir, layoutFile, 'layout');
        const layoutSpec = toImportPath(layoutFile);
        lines.push(`      {`);
        lines.push(`        kind: 'lazy',`);
        lines.push(`        id: ${JSON.stringify(layoutId)},`);
        lines.push(`        sourceFile: ${JSON.stringify(layoutSpec)},`);
        lines.push(`        load: () => import(${JSON.stringify(layoutSpec)}),`);
        lines.push(`      },`);
      }
      lines.push(`    ],`);
    } else {
      lines.push(`    layoutChain: [],`);
    }

    lines.push(`    guardChain: [],`);

    if (item.errorFile) {
      const errorId = toSafeId(discovered.pagesDir, item.errorFile, 'error');
      const errorSpec = toImportPath(item.errorFile);
      lines.push(`    errorBoundary: {`);
      lines.push(`      kind: 'lazy',`);
      lines.push(`      id: ${JSON.stringify(errorId)},`);
      lines.push(`      sourceFile: ${JSON.stringify(errorSpec)},`);
      lines.push(`      load: () => import(${JSON.stringify(errorSpec)}),`);
      lines.push(`    },`);
    }

    lines.push(`    component: {`);
    lines.push(`      kind: 'lazy',`);
    lines.push(`      id: ${JSON.stringify(`${item.id}_comp`)},`);
    lines.push(`      sourceFile: ${JSON.stringify(importSpec)},`);
    lines.push(`      load: () => import(${JSON.stringify(importSpec)}),`);
    lines.push(`    },`);
    lines.push(`    meta: {},`);
    lines.push(`  },`);
  }

  lines.push(`];`);
  lines.push(``);

  if (discovered.notFoundFile) {
    const notFoundSpec = toImportPath(discovered.notFoundFile);
    lines.push(`export const notFound = {`);
    lines.push(`  id: '__sea_not_found__',`);
    lines.push(`  fullPath: '*',`);
    lines.push(`  segments: [],`);
    lines.push(`  score: -1,`);
    lines.push(`  isIndex: false,`);
    lines.push(`  isCatchAll: false,`);
    lines.push(`  isNotFound: true,`);
    lines.push(`  layoutChain: [],`);
    lines.push(`  guardChain: [],`);
    lines.push(`  component: {`);
    lines.push(`    kind: 'lazy',`);
    lines.push(`    id: '__sea_not_found_comp__',`);
    lines.push(`    sourceFile: ${JSON.stringify(notFoundSpec)},`);
    lines.push(`    load: () => import(${JSON.stringify(notFoundSpec)}),`);
    lines.push(`  },`);
    lines.push(`  meta: {},`);
    lines.push(`};`);
  } else {
    lines.push(`export const notFound = undefined;`);
  }

  lines.push(``);
  lines.push(`export const manifest = {`);
  lines.push(`  version: ROUTE_MANIFEST_VERSION,`);
  lines.push(`  base: ${JSON.stringify(discovered.base)},`);
  lines.push(`  preSorted: true,`);
  lines.push(`  routes,`);
  lines.push(`  notFound,`);
  lines.push(`  paramMatchers,`);
  lines.push(`};`);
  lines.push(``);
  lines.push(`export default manifest;`);

  return lines.join('\n') + '\n';
}

export interface ServerManifestOptions {
  readonly projectRoot?: string;
  readonly hooksServerFile?: string;
  readonly hooksClientFile?: string;
}

/**
 * Generates the server-only fullstack manifest (`virtual:sea-server-manifest`)
 * pairing client routes with `.server.ts`, `layout.server.ts`, API endpoints, and `hooks.server`.
 * MUST NEVER be bundled into client assets.
 */
export function generateServerRouteManifestModule(
  discovered: DiscoveredRoutes,
  options: ServerManifestOptions = {}
): string {
  const root = options.projectRoot ? path.resolve(options.projectRoot) : process.cwd();

  const toImportPath = (absPath: string): string => {
    const rel = path.relative(root, absPath).replace(/\\/g, '/');
    return rel.startsWith('.') ? rel : `/${rel}`;
  };

  const paramEntries = Object.entries(discovered.paramFiles).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const toParamIdent = (name: string): string =>
    `__seaParam_${name.replace(/[^a-zA-Z0-9_$]/g, '_')}`;

  const lines: string[] = [
    `// Auto-generated server-only manifest by @sea/router. Do not edit manually.`,
    `import { ROUTE_MANIFEST_VERSION } from '@sea/router';`,
    ...paramEntries.map(
      ([name, absPath]) =>
        `import * as ${toParamIdent(name)} from ${JSON.stringify(toImportPath(absPath))};`
    ),
    ``,
    `export const paramMatchers = {`,
    ...paramEntries.map(
      ([name]) =>
        `  ${JSON.stringify(name)}: ${toParamIdent(name)}.match ?? ${toParamIdent(name)}.default,`
    ),
    `};`,
    ``,
    `export const routes = [`,
  ];

  for (const item of discovered.routes) {
    const importSpec = toImportPath(item.filePath);
    const hasServerLoader = Boolean(item.serverFile || item.layoutServerFiles.length > 0);
    lines.push(`  {`);
    lines.push(`    id: ${JSON.stringify(item.id)},`);
    lines.push(`    fullPath: ${JSON.stringify(item.fullPath)},`);
    lines.push(`    segments: ${JSON.stringify(item.segments)},`);
    lines.push(`    score: ${item.score},`);
    lines.push(`    isIndex: ${item.isIndex},`);
    lines.push(`    isCatchAll: ${item.isCatchAll},`);
    lines.push(`    isNotFound: ${item.isNotFound},`);
    lines.push(`    hasServerLoader: ${hasServerLoader},`);
    lines.push(`    layoutChain: [`);
    for (const layoutFile of item.layoutFiles) {
      const layoutId = toSafeId(discovered.pagesDir, layoutFile, 'layout');
      const layoutSpec = toImportPath(layoutFile);
      lines.push(`      {`);
      lines.push(`        kind: 'lazy',`);
      lines.push(`        id: ${JSON.stringify(layoutId)},`);
      lines.push(`        sourceFile: ${JSON.stringify(layoutSpec)},`);
      lines.push(`        load: () => import(${JSON.stringify(layoutSpec)}),`);
      lines.push(`      },`);
    }
    lines.push(`    ],`);
    lines.push(`    layoutServerChain: [`);
    for (const lsf of item.layoutServerFiles) {
      const lsfId = toSafeId(discovered.pagesDir, lsf, 'layout_server');
      lines.push(`      {`);
      lines.push(`        id: ${JSON.stringify(lsfId)},`);
      lines.push(`        load: () => import(${JSON.stringify(toImportPath(lsf))}),`);
      lines.push(`      },`);
    }
    lines.push(`    ],`);
    if (item.serverFile) {
      lines.push(`    loadServer: () => import(${JSON.stringify(toImportPath(item.serverFile))}),`);
    }
    lines.push(`    guardChain: [],`);
    if (item.errorFile) {
      const errorId = toSafeId(discovered.pagesDir, item.errorFile, 'error');
      const errorSpec = toImportPath(item.errorFile);
      lines.push(`    errorBoundary: {`);
      lines.push(`      kind: 'lazy',`);
      lines.push(`      id: ${JSON.stringify(errorId)},`);
      lines.push(`      sourceFile: ${JSON.stringify(errorSpec)},`);
      lines.push(`      load: () => import(${JSON.stringify(errorSpec)}),`);
      lines.push(`    },`);
    }
    lines.push(`    component: {`);
    lines.push(`      kind: 'lazy',`);
    lines.push(`      id: ${JSON.stringify(`${item.id}_comp`)},`);
    lines.push(`      sourceFile: ${JSON.stringify(importSpec)},`);
    lines.push(`      load: () => import(${JSON.stringify(importSpec)}),`);
    lines.push(`    },`);
    lines.push(`    meta: {},`);
    lines.push(`  },`);
  }

  lines.push(`];`);
  lines.push(``);
  lines.push(`export const endpoints = [`);
  for (const ep of discovered.endpoints) {
    lines.push(`  {`);
    lines.push(`    id: ${JSON.stringify(ep.id)},`);
    lines.push(`    fullPath: ${JSON.stringify(ep.fullPath)},`);
    lines.push(`    segments: ${JSON.stringify(ep.segments)},`);
    lines.push(`    score: ${ep.score},`);
    lines.push(`    isCatchAll: ${ep.isCatchAll},`);
    lines.push(`    kind: ${JSON.stringify(ep.kind)},`);
    lines.push(`    load: () => import(${JSON.stringify(toImportPath(ep.filePath))}),`);
    lines.push(`  },`);
  }
  lines.push(`];`);
  lines.push(``);

  if (discovered.notFoundFile) {
    const notFoundSpec = toImportPath(discovered.notFoundFile);
    lines.push(`export const notFound = {`);
    lines.push(`  id: '__sea_not_found__',`);
    lines.push(`  fullPath: '*',`);
    lines.push(`  segments: [],`);
    lines.push(`  score: -1,`);
    lines.push(`  isIndex: false,`);
    lines.push(`  isCatchAll: false,`);
    lines.push(`  isNotFound: true,`);
    lines.push(`  layoutChain: [],`);
    lines.push(`  guardChain: [],`);
    lines.push(`  component: {`);
    lines.push(`    kind: 'lazy',`);
    lines.push(`    id: '__sea_not_found_comp__',`);
    lines.push(`    sourceFile: ${JSON.stringify(notFoundSpec)},`);
    lines.push(`    load: () => import(${JSON.stringify(notFoundSpec)}),`);
    lines.push(`  },`);
    lines.push(`  meta: {},`);
    lines.push(`};`);
  } else {
    lines.push(`export const notFound = undefined;`);
  }

  if (options.hooksServerFile) {
    lines.push(
      `export const loadHooksServer = () => import(${JSON.stringify(toImportPath(options.hooksServerFile))});`
    );
  } else {
    lines.push(`export const loadHooksServer = undefined;`);
  }

  lines.push(``);
  lines.push(`export const serverManifest = {`);
  lines.push(`  version: ROUTE_MANIFEST_VERSION,`);
  lines.push(`  base: ${JSON.stringify(discovered.base)},`);
  lines.push(`  preSorted: true,`);
  lines.push(`  routes,`);
  lines.push(`  endpoints,`);
  lines.push(`  notFound,`);
  lines.push(`  paramMatchers,`);
  lines.push(`  loadHooksServer,`);
  lines.push(`};`);
  lines.push(``);
  lines.push(`export default serverManifest;`);

  return lines.join('\n') + '\n';
}

export interface StaticRouteManifestEntry {
  readonly id: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isIndex: boolean;
  readonly isCatchAll: boolean;
  readonly hasServerLoader: boolean;
  readonly layoutCount: number;
}

export interface StaticEndpointManifestEntry {
  readonly id: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isCatchAll: boolean;
  readonly kind: 'endpoint' | 'server-only';
}

export interface StaticRouteManifestJson {
  readonly version: number;
  readonly base: string;
  readonly preSorted: true;
  readonly zeroFs: true;
  readonly staticRoutes: Readonly<Record<string, string>>;
  readonly routes: readonly StaticRouteManifestEntry[];
  readonly endpoints: readonly StaticEndpointManifestEntry[];
  readonly paramMatchers: readonly string[];
  readonly hasNotFound: boolean;
  readonly hasHooksServer: boolean;
  readonly hasHooksClient: boolean;
}

/**
 * Produces a deterministic, Zero-FS static routing manifest JSON artifact at build time
 * so production servers and edge adapters never need runtime filesystem discovery.
 */
export function generateStaticRouteManifestJson(
  discovered: DiscoveredRoutes,
  options: { readonly hooksServerFile?: string; readonly hooksClientFile?: string } = {}
): string {
  const staticRoutes: Record<string, string> = {};
  const routes: StaticRouteManifestEntry[] = discovered.routes.map((r) => {
    const isStatic = r.segments.every((s) => s.kind === 'static');
    if (isStatic && !r.isNotFound && !(r.fullPath in staticRoutes)) {
      staticRoutes[r.fullPath] = r.id;
    }
    return {
      id: r.id,
      fullPath: r.fullPath,
      segments: r.segments,
      score: r.score,
      isIndex: r.isIndex,
      isCatchAll: r.isCatchAll,
      hasServerLoader: Boolean(r.serverFile || r.layoutServerFiles.length > 0),
      layoutCount: r.layoutFiles.length,
    };
  });

  const endpoints: StaticEndpointManifestEntry[] = discovered.endpoints.map((ep) => ({
    id: ep.id,
    fullPath: ep.fullPath,
    segments: ep.segments,
    score: ep.score,
    isCatchAll: ep.isCatchAll,
    kind: ep.kind,
  }));

  const payload: StaticRouteManifestJson = {
    version: 1,
    base: discovered.base,
    preSorted: true,
    zeroFs: true,
    staticRoutes,
    routes,
    endpoints,
    paramMatchers: Object.keys(discovered.paramFiles).sort(),
    hasNotFound: Boolean(discovered.notFoundFile),
    hasHooksServer: Boolean(options.hooksServerFile),
    hasHooksClient: Boolean(options.hooksClientFile),
  };

  return JSON.stringify(payload, null, 2) + '\n';
}

export interface RouterVirtualModuleOptions {
  readonly projectRoot?: string;
  readonly hooksClientFile?: string;
}

/**
 * Generates the JavaScript code for the virtual module `virtual:sea-router`.
 */
export function generateRouterVirtualModule(
  options: RouterVirtualModuleOptions = {}
): string {
  const root = options.projectRoot ? path.resolve(options.projectRoot) : process.cwd();
  const hooksImportLine = options.hooksClientFile
    ? (() => {
        const rel = path.relative(root, options.hooksClientFile).replace(/\\/g, '/');
        const spec = rel.startsWith('.') ? rel : `/${rel}`;
        return `import * as __seaHooksClient from ${JSON.stringify(spec)};`;
      })()
    : '';

  return [
    `// Auto-generated by @sea/router. Do not edit manually.`,
    `import { createRouter, readHydrationState } from '@sea/router';`,
    `import { manifest } from 'virtual:sea-routes';`,
    ...(hooksImportLine ? [hooksImportLine] : []),
    ``,
    `export const router = createRouter({`,
    `  manifest,`,
    ...(options.hooksClientFile ? [`  hooks: __seaHooksClient,`] : []),
    `  hydrationState: typeof window !== 'undefined' ? readHydrationState() : undefined,`,
    `});`,
    `if (import.meta.hot) {`,
    `  if (globalThis.__SEA_DEV__ === undefined) globalThis.__SEA_DEV__ = true;`,
    `  import.meta.hot.accept('virtual:sea-routes', (mod) => {`,
    `    if (mod && mod.manifest) {`,
    `      router.updateManifest(mod.manifest);`,
    `    }`,
    `  });`,
    `}`,
    `export default router;`,
    `export * from '@sea/router';`,
    ``,
  ].join('\n');
}

/**
 * Generates TypeScript ambient module declarations for compile-time route type safety.
 * Augments `@sea/router`'s `SeaRouteMap` interface.
 */
export function generateRouteTypes(discovered: DiscoveredRoutes): string {
  const lines: string[] = [
    `// Auto-generated by @sea/router. Do not edit manually.`,
    `import type { RouteManifest, RouteQuery, Router } from '@sea/router';`,
    ``,
    `declare module '@sea/router' {`,
    `  interface SeaRouteMap {`,
  ];

  for (const item of discovered.routes) {
    const paramNames: string[] = [];
    for (const seg of item.segments) {
      if (seg.kind === 'dynamic' && seg.name) {
        paramNames.push(seg.name);
      } else if (seg.kind === 'catch-all' && seg.name) {
        paramNames.push(seg.name);
      }
    }

    lines.push(`    ${JSON.stringify(item.fullPath)}: {`);
    if (paramNames.length > 0) {
      lines.push(`      params: {`);
      for (const p of paramNames) {
        lines.push(`        ${p}: string;`);
      }
      lines.push(`      };`);
    } else {
      lines.push(`      params: Record<string, never>;`);
    }
    lines.push(`      query: RouteQuery;`);
    lines.push(`    };`);
  }

  lines.push(`  }`);
  lines.push(`}`);
  lines.push(``);

  return lines.join('\n');
}

/**
 * Generates per-route `$types.d.ts` definitions under `.sea/types/...`
 * mirroring SvelteKit's `$types` ergonomics (`PageServerLoad`, `LayoutServerLoad`, `ParentData`, `PageData`, `Actions`, `ActionData`, `RequestHandler`).
 */
export function generatePerRouteTypes(
  discovered: DiscoveredRoutes,
  options: { projectRoot?: string } = {}
): Record<string, string> {
  const root = options.projectRoot ? path.resolve(options.projectRoot) : process.cwd();
  const files: Record<string, string> = {
    '.sea/types/virtual.d.ts': [
      `// Auto-generated ambient virtual module declarations by @sea/router`,
      `declare module 'virtual:sea-routes' {`,
      `  export const manifest: import('@sea/router').RouteManifest;`,
      `  export default manifest;`,
      `}`,
      ``,
      `declare module 'virtual:sea-router' {`,
      `  export const router: import('@sea/router').Router;`,
      `  export default router;`,
      `  export * from '@sea/router';`,
      `}`,
      ``,
    ].join('\n'),
  };

  const buildParamsType = (segments: readonly RouteSegment[]): string => {
    const names = segments
      .filter((s) => (s.kind === 'dynamic' || s.kind === 'catch-all') && s.name)
      .map((s) => s.name!);
    if (names.length === 0) return 'Record<string, never>';
    return `{ ${names.map((n) => `${n}: string`).join('; ')} }`;
  };

  const toRelImport = (fromOutPath: string, targetFile: string): string => {
    const rel = path
      .relative(path.dirname(path.join(root, fromOutPath)), targetFile)
      .replace(/\\/g, '/')
      .replace(/\.(ts|mts|js|mjs)$/, '');
    return rel.startsWith('.') ? rel : `./${rel}`;
  };

  const emitLoadHelpers = (): string[] => [
    `// Auto-generated per-route $types by @sea/router`,
    `import type { RequestEvent, ServerLoadEvent } from '@sea/server/kit';`,
    `type __SeaEmptyObj = Record<never, never>;`,
    `type __SeaNormalizeLoad<T> = T extends Record<string, unknown> ? T : __SeaEmptyObj;`,
    `type __SeaInferLoad<M> = M extends { load: (...args: any[]) => infer R } ? __SeaNormalizeLoad<Awaited<R>> : M extends { loader: (...args: any[]) => infer R2 } ? __SeaNormalizeLoad<Awaited<R2>> : __SeaEmptyObj;`,
  ];

  const layoutDirsCovered = new Set<string>();

  for (const item of discovered.routes) {
    const itemDirAbs = path.dirname(item.filePath);
    const dirRel = path.dirname(path.relative(root, item.filePath).replace(/\\/g, '/'));
    const outPath = `.sea/types/${dirRel === '.' ? '' : `${dirRel}/`}$types.d.ts`;
    const paramsType = buildParamsType(item.segments);
    const serverFileRel = item.serverFile ? toRelImport(outPath, item.serverFile) : null;

    const lines: string[] = [
      ...emitLoadHelpers(),
      `export type RouteParams = ${paramsType};`,
    ];

    const layoutModuleNames: string[] = [];
    for (let i = 0; i < item.layoutServerFiles.length; i++) {
      const lsf = item.layoutServerFiles[i]!;
      const modName = `LayoutServer${i}`;
      layoutModuleNames.push(modName);
      lines.push(`import type * as ${modName} from ${JSON.stringify(toRelImport(outPath, lsf))};`);
    }

    const parentDataExpr =
      layoutModuleNames.length > 0
        ? layoutModuleNames.map((n) => `__SeaInferLoad<typeof ${n}>`).join(' & ')
        : '__SeaEmptyObj';

    lines.push(`export type ParentData = ${parentDataExpr};`);

    const selfLayoutIdx = item.layoutServerFiles.findIndex(
      (lsf) => path.dirname(lsf) === itemDirAbs
    );
    if (selfLayoutIdx !== -1) {
      layoutDirsCovered.add(itemDirAbs);
      const ancestorNames = layoutModuleNames.slice(0, selfLayoutIdx);
      const layoutParentExpr =
        ancestorNames.length > 0
          ? ancestorNames.map((n) => `__SeaInferLoad<typeof ${n}>`).join(' & ')
          : '__SeaEmptyObj';
      lines.push(`export type LayoutParentData = ${layoutParentExpr};`);
      lines.push(
        `export type LayoutServerLoadEvent = ServerLoadEvent<RouteParams, LayoutParentData, ${JSON.stringify(item.fullPath)}>;`
      );
      lines.push(
        `export type LayoutServerLoad<T = Record<string, unknown>> = (event: LayoutServerLoadEvent) => T | Promise<T>;`
      );
      lines.push(
        `export type LayoutData = LayoutParentData & __SeaInferLoad<typeof ${layoutModuleNames[selfLayoutIdx]!}>;`
      );
    } else {
      lines.push(`export type LayoutParentData = ParentData;`);
      lines.push(
        `export type LayoutServerLoadEvent = ServerLoadEvent<RouteParams, LayoutParentData, ${JSON.stringify(item.fullPath)}>;`
      );
      lines.push(
        `export type LayoutServerLoad<T = Record<string, unknown>> = (event: LayoutServerLoadEvent) => T | Promise<T>;`
      );
      lines.push(`export type LayoutData = ParentData;`);
    }

    lines.push(
      `export type PageServerLoadEvent = ServerLoadEvent<RouteParams, ParentData, ${JSON.stringify(item.fullPath)}>;`
    );
    lines.push(
      `export type PageServerLoad<T = Record<string, unknown>> = (event: PageServerLoadEvent) => T | Promise<T>;`
    );

    if (serverFileRel) {
      lines.push(`import type * as ServerModule from ${JSON.stringify(serverFileRel)};`);
      lines.push(
        layoutModuleNames.length > 0
          ? `export type PageData = ParentData & __SeaInferLoad<typeof ServerModule>;`
          : `export type PageData = __SeaInferLoad<typeof ServerModule>;`
      );
      lines.push(
        `export type ActionData = typeof ServerModule extends { actions: Record<string, (...args: any[]) => infer AR> } ? Awaited<AR> : unknown;`
      );
    } else {
      lines.push(
        layoutModuleNames.length > 0
          ? `export type PageData = ParentData;`
          : `export type PageData = Record<string, unknown>;`
      );
      lines.push(`export type ActionData = unknown;`);
    }

    lines.push(
      `export type Action<T = unknown> = (event: RequestEvent<RouteParams, ${JSON.stringify(item.fullPath)}>) => T | Promise<T>;`
    );
    lines.push(`export type Actions = Record<string, Action>;`);
    lines.push(
      `export type RequestHandler = (event: RequestEvent<RouteParams, ${JSON.stringify(item.fullPath)}>) => Response | Promise<Response>;`
    );

    files[outPath] = lines.join('\n') + '\n';
  }

  // Emit $types.d.ts for layout.server.ts directories that have no direct page file in the same folder
  for (const item of discovered.routes) {
    for (let i = 0; i < item.layoutServerFiles.length; i++) {
      const lsf = item.layoutServerFiles[i]!;
      const lsfDirAbs = path.dirname(lsf);
      if (layoutDirsCovered.has(lsfDirAbs)) continue;
      layoutDirsCovered.add(lsfDirAbs);

      const dirRel = path.relative(root, lsfDirAbs).replace(/\\/g, '/');
      const outPath = `.sea/types/${dirRel === '.' || !dirRel ? '' : `${dirRel}/`}$types.d.ts`;
      if (files[outPath]) continue;

      const chainUpToSelf = item.layoutServerFiles.slice(0, i + 1);
      const lines: string[] = [
        ...emitLoadHelpers(),
        `export type RouteParams = Record<string, string>;`,
      ];
      const modNames: string[] = [];
      for (let j = 0; j < chainUpToSelf.length; j++) {
        const modName = `LayoutServer${j}`;
        modNames.push(modName);
        lines.push(
          `import type * as ${modName} from ${JSON.stringify(toRelImport(outPath, chainUpToSelf[j]!))};`
        );
      }
      const ancestorExpr =
        modNames.length > 1
          ? modNames
              .slice(0, -1)
              .map((n) => `__SeaInferLoad<typeof ${n}>`)
              .join(' & ')
          : '__SeaEmptyObj';
      lines.push(`export type LayoutParentData = ${ancestorExpr};`);
      lines.push(`export type ParentData = LayoutParentData;`);
      lines.push(
        `export type LayoutServerLoadEvent = ServerLoadEvent<RouteParams, LayoutParentData, string | null>;`
      );
      lines.push(
        `export type LayoutServerLoad<T = Record<string, unknown>> = (event: LayoutServerLoadEvent) => T | Promise<T>;`
      );
      lines.push(
        `export type LayoutData = LayoutParentData & __SeaInferLoad<typeof ${modNames[modNames.length - 1]!}>;`
      );
      files[outPath] = lines.join('\n') + '\n';
    }
  }

  for (const ep of discovered.endpoints) {
    const dirRel = path.dirname(path.relative(root, ep.filePath).replace(/\\/g, '/'));
    const outPath = `.sea/types/${dirRel === '.' ? '' : `${dirRel}/`}$types.d.ts`;
    if (files[outPath]) continue;
    const paramsType = buildParamsType(ep.segments);
    files[outPath] =
      [
        `// Auto-generated endpoint $types by @sea/router`,
        `import type { RequestEvent } from '@sea/server/kit';`,
        `export type RouteParams = ${paramsType};`,
        `export type RequestEventForEndpoint = RequestEvent<RouteParams, ${JSON.stringify(ep.fullPath)}>;`,
        `export type RequestHandler = (event: RequestEventForEndpoint) => Response | Promise<Response>;`,
      ].join('\n') + '\n';
  }

  return files;
}
