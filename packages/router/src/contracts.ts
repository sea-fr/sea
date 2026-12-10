import { SeaRouterError } from './errors';
import {
  ROUTE_MANIFEST_VERSION,
  type CompiledRouteRecord,
  type RouteManifest,
  type RouteSegment,
} from './types';

/**
 * Normalizes a router base path to start with `/` and have no trailing slash
 * (except for the root `'/'`).
 */
export function normalizeBasePath(base?: string): string {
  if (!base || base.trim() === '' || base.trim() === '/') {
    return '/';
  }
  let normalized = base.trim();
  if (!normalized.startsWith('/')) {
    normalized = `/${normalized}`;
  }
  normalized = normalized.replace(/\/+$/, '');
  return normalized || '/';
}

/**
 * Type guard checking structural compliance with `RouteManifest` v1.
 */
export function isRouteManifest(value: unknown): value is RouteManifest {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RouteManifest>;
  return (
    candidate.version === ROUTE_MANIFEST_VERSION &&
    typeof candidate.base === 'string' &&
    Array.isArray(candidate.routes)
  );
}

function validateSegment(segment: RouteSegment, routeId: string, index: number, total: number): void {
  if (!segment || typeof segment.raw !== 'string') {
    throw new SeaRouterError(
      'INVALID_ROUTE_MANIFEST',
      `Route "${routeId}" contains an invalid segment at index ${index}.`
    );
  }
  if (segment.kind === 'dynamic' && (!segment.name || !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(segment.name))) {
    throw new SeaRouterError(
      'INVALID_ROUTE_PATH',
      `Route "${routeId}" has invalid dynamic parameter name "${segment.name ?? ''}".`
    );
  }
  if (segment.kind === 'catch-all') {
    if (index !== total - 1) {
      throw new SeaRouterError(
        'INVALID_CATCH_ALL_SEGMENT',
        `Catch-all segment "${segment.raw}" in route "${routeId}" must be the final segment.`
      );
    }
    if (!segment.name || !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(segment.name)) {
      throw new SeaRouterError(
        'INVALID_ROUTE_PATH',
        `Route "${routeId}" has invalid catch-all parameter name "${segment.name ?? ''}".`
      );
    }
  }
  if (segment.matcher !== undefined && !/^[a-zA-Z_$][a-zA-Z0-9_$-]*$/.test(segment.matcher)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_PATH',
      `Route "${routeId}" has invalid param matcher name "${segment.matcher}".`
    );
  }
}

function validateCompiledRecord(record: CompiledRouteRecord, seenIds: Set<string>): void {
  if (!record.id || typeof record.id !== 'string') {
    throw new SeaRouterError('INVALID_ROUTE_MANIFEST', 'Compiled route record must have a non-empty string id.');
  }
  if (seenIds.has(record.id)) {
    throw new SeaRouterError('DUPLICATE_ROUTE', `Duplicate route id "${record.id}" in manifest.`);
  }
  seenIds.add(record.id);

  if (typeof record.fullPath !== 'string' || (!record.fullPath.startsWith('/') && !record.isNotFound)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_PATH',
      `Route "${record.id}" must have a leading "/" fullPath (got "${String(record.fullPath)}").`
    );
  }

  for (let i = 0; i < record.segments.length; i++) {
    validateSegment(record.segments[i]!, record.id, i, record.segments.length);
  }
}

/**
 * Validates that a `RouteManifest` satisfies all structural and routing invariants.
 */
export function assertValidRouteManifest(manifest: unknown): asserts manifest is RouteManifest {
  if (!isRouteManifest(manifest)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_MANIFEST',
      `Expected a valid RouteManifest v${ROUTE_MANIFEST_VERSION}.`
    );
  }
  const seenIds = new Set<string>();
  for (const record of manifest.routes) {
    validateCompiledRecord(record, seenIds);
  }
  if (manifest.notFound) {
    validateCompiledRecord(manifest.notFound, seenIds);
  }
}
