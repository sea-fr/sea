import type { SeaComponent } from '@sea/types';
import { normalizeBasePath } from './contracts';
import { SeaRouterError } from './errors';
import { compareRouteRecords, parseRoutePath } from './matcher';
import {
  ROUTE_MANIFEST_VERSION,
  type CompiledRouteRecord,
  type RouteComponentEntry,
  type RouteDefinition,
  type RouteErrorComponent,
  type RouteErrorEntry,
  type RouteGuard,
  type RouteManifest,
} from './types';

interface NormalizerContext {
  readonly parentPath: string;
  readonly layoutChain: readonly RouteComponentEntry[];
  readonly guardChain: readonly RouteGuard[];
  readonly errorBoundary?: RouteErrorEntry;
  readonly meta: Readonly<Record<string, unknown>>;
}

let autoIdCounter = 0;

function generateRouteId(path: string, suffix = ''): string {
  const sanitized = path.replace(/[^a-zA-Z0-9_$]/g, '_').replace(/^_+|_+$/g, '');
  const base = sanitized || 'root';
  return `${base}${suffix ? `_${suffix}` : ''}_${++autoIdCounter}`;
}

function normalizeSegmentSyntax(rawPath: string): string {
  return rawPath
    .replace(/\[\.\.\.([a-zA-Z_$][a-zA-Z0-9_$]*)\]/g, '*$1')
    .replace(/\[([a-zA-Z_$][a-zA-Z0-9_$]*)\]/g, ':$1');
}

function combinePaths(parentPath: string, childPath: string): string {
  const normChild = normalizeSegmentSyntax(childPath.trim());
  if (!normChild || normChild === '/') {
    return parentPath || '/';
  }
  if (normChild.startsWith('/')) {
    return normChild.replace(/\/{2,}/g, '/');
  }
  const cleanParent = parentPath.replace(/\/+$/, '');
  const cleanChild = normChild.replace(/^\/+/, '');
  return `${cleanParent}/${cleanChild}`.replace(/\/{2,}/g, '/');
}

function toComponentEntry(
  id: string,
  syncComp?: SeaComponent<Record<string, unknown>>,
  lazyLoad?: RouteDefinition['lazy']
): RouteComponentEntry | undefined {
  if (syncComp) {
    return { kind: 'sync', id, component: syncComp };
  }
  if (lazyLoad) {
    return { kind: 'lazy', id, load: lazyLoad };
  }
  return undefined;
}

function toErrorEntry(
  id: string,
  syncErr?: RouteErrorComponent,
  lazyErr?: RouteDefinition['lazyError']
): RouteErrorEntry | undefined {
  if (syncErr) {
    return { kind: 'sync', id, component: syncErr };
  }
  if (lazyErr) {
    return { kind: 'lazy', id, load: lazyErr };
  }
  return undefined;
}

/**
 * Normalizes an arbitrary tree of declarative `RouteDefinition` items into a unified,
 * deterministic `RouteManifest` v1 with flattened records, layout chains, and guard chains.
 */
export function normalizeRoutes(
  routes: readonly RouteDefinition[],
  base = '/',
  notFoundComponent?: SeaComponent<Record<string, unknown>>
): RouteManifest {
  const normalizedBase = normalizeBasePath(base);
  const compiledRoutes: CompiledRouteRecord[] = [];
  let explicitNotFound: CompiledRouteRecord | undefined;

  function walk(defs: readonly RouteDefinition[], ctx: NormalizerContext): void {
    for (const def of defs) {
      const hasChildren = Array.isArray(def.children) && def.children.length > 0;
      const rawPath = def.path !== undefined ? def.path : def.index ? '' : undefined;

      const isPathless = rawPath === undefined && hasChildren;
      const effectivePath = isPathless ? ctx.parentPath : combinePaths(ctx.parentPath, rawPath ?? '');

      const routeId = def.id ?? generateRouteId(effectivePath);

      // Determine layout entry: explicit `layout` / `lazyLayout` or parent component with children
      let layoutEntry: RouteComponentEntry | undefined;
      if (def.layout || def.lazyLayout) {
        layoutEntry = toComponentEntry(`${routeId}__layout`, def.layout, def.lazyLayout);
      } else if (hasChildren && (def.component || def.lazy)) {
        layoutEntry = toComponentEntry(`${routeId}__layout`, def.component, def.lazy);
      }

      const nextLayoutChain = layoutEntry
        ? [...ctx.layoutChain, layoutEntry]
        : ctx.layoutChain;

      // Determine error boundary entry
      const errorEntry = toErrorEntry(`${routeId}__error`, def.error, def.lazyError) ?? ctx.errorBoundary;

      // Determine guards
      const nextGuardChain = def.guard ? [...ctx.guardChain, def.guard] : ctx.guardChain;

      // Determine metadata
      const nextMeta = def.meta ? { ...ctx.meta, ...def.meta } : ctx.meta;

      // Determine page component entry (only if not acting purely as a layout without self-component)
      let pageEntry: RouteComponentEntry | undefined;
      if (def.layout || def.lazyLayout) {
        pageEntry = toComponentEntry(routeId, def.component, def.lazy);
      } else if (!hasChildren) {
        pageEntry = toComponentEntry(routeId, def.component, def.lazy);
      }

      // Emit a matchable record if this is a leaf route or has its own page component/loader
      const shouldEmitRecord =
        !isPathless && (!hasChildren || Boolean(pageEntry) || Boolean(def.loader));

      if (shouldEmitRecord) {
        const isWildcard = rawPath === '*' || rawPath === '/*';
        const parsed = parseRoutePath(isWildcard ? '*' : effectivePath);

        const record: CompiledRouteRecord = {
          id: routeId,
          fullPath: parsed.fullPath,
          segments: parsed.segments,
          score: parsed.score,
          isIndex: def.index ?? (rawPath === '' || parsed.isIndex),
          isCatchAll: parsed.isCatchAll,
          isNotFound: parsed.isNotFound,
          layoutChain: nextLayoutChain,
          guardChain: nextGuardChain,
          errorBoundary: errorEntry,
          component: pageEntry,
          loader: def.loader,
          meta: nextMeta,
        };

        if (parsed.isNotFound) {
          explicitNotFound = record;
        } else {
          compiledRoutes.push(record);
        }
      }

      if (hasChildren && def.children) {
        walk(def.children, {
          parentPath: effectivePath,
          layoutChain: nextLayoutChain,
          guardChain: nextGuardChain,
          errorBoundary: errorEntry,
          meta: nextMeta,
        });
      }
    }
  }

  walk(routes, {
    parentPath: '',
    layoutChain: [],
    guardChain: [],
    errorBoundary: undefined,
    meta: {},
  });

  if (!explicitNotFound && notFoundComponent) {
    explicitNotFound = {
      id: '__sea_default_not_found__',
      fullPath: '*',
      segments: [],
      score: -1,
      isIndex: false,
      isCatchAll: false,
      isNotFound: true,
      layoutChain: [],
      guardChain: [],
      component: {
        kind: 'sync',
        id: '__sea_default_not_found_comp__',
        component: notFoundComponent,
      },
      meta: {},
    };
  }

  // Sort deterministically: Static > Dynamic > Catch-all > Not Found
  compiledRoutes.sort(compareRouteRecords);

  return {
    version: ROUTE_MANIFEST_VERSION,
    base: normalizedBase,
    routes: compiledRoutes,
    notFound: explicitNotFound,
  };
}
