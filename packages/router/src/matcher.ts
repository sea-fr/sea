import { isSafeUrl } from '@sea/shared';
import { SeaRouterError } from './errors';
import type {
  CompiledRouteRecord,
  ParamMatcher,
  RouteLocation,
  RouteManifest,
  RouteParams,
  RouteQuery,
  RouteSegment,
  RouteSegmentKind,
  StandardParamSchemaLike,
} from './types';

export interface ParsedRoutePattern {
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isIndex: boolean;
  readonly isCatchAll: boolean;
  readonly isNotFound: boolean;
}

export interface RouteMatchResult {
  readonly route: CompiledRouteRecord;
  readonly location: RouteLocation;
  readonly params: RouteParams;
  readonly isNotFound: boolean;
}

const VALID_PARAM_NAME_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;
const VALID_MATCHER_NAME_RE = /^[a-zA-Z_$][a-zA-Z0-9_$-]*$/;

export const BUILTIN_PARAM_MATCHERS: Readonly<Record<string, RegExp>> = {
  int: /^\d+$/,
  uuid: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  slug: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  alpha: /^[a-zA-Z]+$/,
  hex: /^[0-9a-fA-F]+$/,
};

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function splitPathSegments(pathname: string): string[] {
  const trimmed = pathname.replace(/^\/+|\/+$/g, '');
  if (!trimmed) return [];
  return trimmed.split('/').filter((seg) => seg.length > 0);
}

function splitParamMatcher(body: string): [string, string | undefined] {
  const eq = body.indexOf('=');
  return eq === -1 ? [body, undefined] : [body.slice(0, eq), body.slice(eq + 1)];
}

/**
 * Parses a normalized route path pattern such as `/`, `/about`, `/users/:id`, `/users/:id=int`,
 * `/docs/*slug`, or `*` (not-found wildcard) into typed segments and specificity score.
 */
export function parseRoutePath(rawPath: string): ParsedRoutePattern {
  const trimmed = rawPath.trim();
  if (trimmed === '*' || trimmed === '/*') {
    return {
      fullPath: '*',
      segments: [],
      score: -1,
      isIndex: false,
      isCatchAll: false,
      isNotFound: true,
    };
  }

  if (!trimmed.startsWith('/')) {
    throw new SeaRouterError(
      'INVALID_ROUTE_PATH',
      `Route path "${rawPath}" must start with "/" (or be "*" for not-found).`
    );
  }

  const rawSegments = splitPathSegments(trimmed);
  if (rawSegments.length === 0) {
    return {
      fullPath: '/',
      segments: [],
      score: 1_000_000,
      isIndex: true,
      isCatchAll: false,
      isNotFound: false,
    };
  }

  const segments: RouteSegment[] = [];
  let isCatchAll = false;

  for (let i = 0; i < rawSegments.length; i++) {
    const raw = rawSegments[i]!;
    let kind: RouteSegmentKind = 'static';
    let name: string | undefined;
    let matcher: string | undefined;

    if (raw.startsWith(':')) {
      kind = 'dynamic';
      [name, matcher] = splitParamMatcher(raw.slice(1));
      if (!VALID_PARAM_NAME_RE.test(name) || (matcher !== undefined && !VALID_MATCHER_NAME_RE.test(matcher))) {
        throw new SeaRouterError(
          'INVALID_ROUTE_PATH',
          `Invalid dynamic segment "${raw}" in route path "${rawPath}".`
        );
      }
    } else if (raw.startsWith('*')) {
      kind = 'catch-all';
      const body = raw.length > 1 ? raw.slice(1) : 'slug';
      [name, matcher] = body.startsWith('=') ? ['slug', body.slice(1)] : splitParamMatcher(body);
      if (!VALID_PARAM_NAME_RE.test(name) || (matcher !== undefined && !VALID_MATCHER_NAME_RE.test(matcher))) {
        throw new SeaRouterError(
          'INVALID_ROUTE_PATH',
          `Invalid catch-all segment "${raw}" in route path "${rawPath}".`
        );
      }
      if (i !== rawSegments.length - 1) {
        throw new SeaRouterError(
          'INVALID_CATCH_ALL_SEGMENT',
          `Catch-all segment "${raw}" in route path "${rawPath}" must be the final segment.`
        );
      }
      isCatchAll = true;
    }

    segments.push(
      name !== undefined
        ? matcher !== undefined
          ? { raw, kind, name, matcher }
          : { raw, kind, name }
        : { raw, kind }
    );
  }

  const normalizedSegments = segments.map((seg) =>
    seg.kind === 'catch-all'
      ? `*${seg.name}${seg.matcher ? `=${seg.matcher}` : ''}`
      : seg.raw
  );
  const fullPath = `/${normalizedSegments.join('/')}`;
  const score = computeRouteScore(segments, false);

  return {
    fullPath,
    segments,
    score,
    isIndex: false,
    isCatchAll,
    isNotFound: false,
  };
}

function segmentRank(seg: RouteSegment): number {
  if (seg.kind === 'static') return 5;
  if (seg.kind === 'dynamic') return seg.matcher ? 4 : 3;
  return seg.matcher ? 2 : 1;
}

/**
 * Computes a numeric priority score for telemetry and manifest inspection.
 * Exact priority ordering uses `compareRouteRecords`.
 */
export function computeRouteScore(
  segments: readonly RouteSegment[],
  isNotFound: boolean
): number {
  if (isNotFound) return -1;
  if (segments.length === 0) return 1_000_000;

  let score = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const rank = segmentRank(seg);
    const weight = Math.max(1, 100 - i);
    score += rank * 1000 * weight;
  }
  return score;
}

/**
 * Deterministic comparator:
 * 1. Static > Matched Dynamic > Dynamic > Matched Catch-all > Catch-all > Not Found
 * 2. Segment-by-segment rank comparison (left to right)
 * 3. Non-catch-all routes beat catch-all routes at shared prefix
 * 4. Shorter specific static vs deeper routes, then lexicographical `fullPath` & `id`
 */
export function compareRouteRecords(
  a: CompiledRouteRecord,
  b: CompiledRouteRecord
): number {
  if (a.isNotFound !== b.isNotFound) {
    return a.isNotFound ? 1 : -1;
  }
  if (a.isCatchAll !== b.isCatchAll) {
    return a.isCatchAll ? 1 : -1;
  }

  const minLen = Math.min(a.segments.length, b.segments.length);
  for (let i = 0; i < minLen; i++) {
    const segA = a.segments[i]!;
    const segB = b.segments[i]!;
    const rankDiff = segmentRank(segB) - segmentRank(segA);
    if (rankDiff !== 0) return rankDiff;
  }

  if (a.isCatchAll !== b.isCatchAll) {
    return a.isCatchAll ? 1 : -1;
  }

  if (a.segments.length !== b.segments.length) {
    return b.segments.length - a.segments.length;
  }

  const pathCmp = a.fullPath.localeCompare(b.fullPath);
  if (pathCmp !== 0) return pathCmp;
  return a.id.localeCompare(b.id);
}

/**
 * Parses URL query string (without leading `?` or with leading `?`) into `RouteQuery`.
 */
export function parseQueryString(search: string): RouteQuery {
  const query: RouteQuery = {};
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw) return query;

  const searchParams = new URLSearchParams(raw);
  for (const [key, value] of searchParams.entries()) {
    const existing = query[key];
    if (existing === undefined) {
      query[key] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      query[key] = [existing, value];
    }
  }
  return query;
}

/**
 * Serializes a query object to a `?key=value` string (or empty string if empty).
 */
export function stringifyQuery(
  query?: Record<string, string | number | boolean | null | undefined | readonly string[]>
): string {
  if (!query) return '';
  const searchParams = new URLSearchParams();
  for (const [key, rawVal] of Object.entries(query)) {
    if (rawVal === undefined || rawVal === null) continue;
    if (Array.isArray(rawVal)) {
      for (const item of rawVal) {
        if (item !== undefined && item !== null) {
          searchParams.append(key, String(item));
        }
      }
    } else {
      searchParams.append(key, String(rawVal));
    }
  }
  const str = searchParams.toString();
  return str ? `?${str}` : '';
}

function stripBasePath(pathname: string, base: string): string {
  if (!base || base === '/') return pathname;
  if (pathname === base) return '/';
  if (pathname.startsWith(`${base}/`)) {
    return pathname.slice(base.length) || '/';
  }
  return pathname;
}

export function applyBasePath(pathname: string, base: string): string {
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (!base || base === '/') return normalizedPath;
  if (normalizedPath === '/') return base;
  return `${base}${normalizedPath}`;
}

/**
 * Parses a URL/path string (relative or absolute same-origin) into a normalized `RouteLocation`.
 */
export function parseLocation(input: string, base = '/'): RouteLocation {
  if (!isSafeUrl(input)) {
    throw new SeaRouterError(
      'INVALID_ROUTE_PATH',
      `Unsafe URL blocked: "${input}".`
    );
  }
  const trimmed = input.trim() || '/';
  let pathPart = trimmed;
  let search = '';
  let hash = '';

  // Strip origin if full URL is passed (e.g. SSR Request URL)
  if (/^https?:\/\//i.test(pathPart)) {
    try {
      const parsed = new URL(pathPart);
      pathPart = parsed.pathname;
      search = parsed.search;
      hash = parsed.hash;
    } catch {
      // Fall back to string splitting below
    }
  } else {
    const hashIdx = pathPart.indexOf('#');
    if (hashIdx >= 0) {
      hash = pathPart.slice(hashIdx);
      pathPart = pathPart.slice(0, hashIdx);
    }
    const queryIdx = pathPart.indexOf('?');
    if (queryIdx >= 0) {
      search = pathPart.slice(queryIdx);
      pathPart = pathPart.slice(0, queryIdx);
    }
  }

  let pathname = pathPart || '/';
  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }
  pathname = pathname.replace(/\/{2,}/g, '/');
  pathname = stripBasePath(pathname, base);
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  const query = parseQueryString(search);
  const fullPath = `${pathname}${search}${hash}`;

  return {
    pathname,
    search,
    hash,
    fullPath,
    query,
  };
}

/**
 * Interpolates a parameterized route pattern such as `/users/:id` or `/docs/*slug`
 * with explicit `params`, `query`, and `hash`.
 */
export function buildPath(
  pattern: string,
  options?: {
    params?: Record<string, string>;
    query?: Record<string, string | number | boolean | null | undefined | readonly string[]>;
    hash?: string;
  }
): string {
  const { params, query, hash } = options ?? {};

  // Separate existing search/hash on `pattern` if caller passed `/search?q=1`
  const loc = parseLocation(pattern, '/');
  let resolvedPath = loc.pathname;

  if (params || resolvedPath.includes(':') || resolvedPath.includes('*')) {
    const rawSegments = splitPathSegments(resolvedPath);
    const outSegments: string[] = [];

    for (const seg of rawSegments) {
      if (seg.startsWith(':')) {
        const [key] = splitParamMatcher(seg.slice(1));
        const val = params?.[key];
        if (val === undefined || val === '') {
          throw new SeaRouterError(
            'INVALID_ROUTE_PATH',
            `Missing required route parameter "${key}" for path "${pattern}".`
          );
        }
        outSegments.push(encodeURIComponent(val));
      } else if (seg.startsWith('*')) {
        const rawKey = seg.length > 1 ? seg.slice(1) : 'slug';
        const [parsedKey] = splitParamMatcher(rawKey);
        const key = parsedKey || 'slug';
        const val = params?.[key] ?? '';
        const cleaned = val.replace(/^\/+|\/+$/g, '');
        if (cleaned) {
          for (const part of cleaned.split('/')) {
            outSegments.push(encodeURIComponent(part));
          }
        }
      } else {
        outSegments.push(seg);
      }
    }

    resolvedPath = outSegments.length > 0 ? `/${outSegments.join('/')}` : '/';
  }

  // Merge pattern query with explicit options.query
  let finalSearch = loc.search;
  if (query) {
    const merged = new URLSearchParams(loc.search.startsWith('?') ? loc.search.slice(1) : '');
    for (const [k, rawVal] of Object.entries(query)) {
      merged.delete(k);
      if (rawVal === undefined || rawVal === null) continue;
      if (Array.isArray(rawVal)) {
        for (const item of rawVal) {
          if (item !== undefined && item !== null) {
            merged.append(k, String(item));
          }
        }
      } else {
        merged.set(k, String(rawVal));
      }
    }
    const qs = merged.toString();
    finalSearch = qs ? `?${qs}` : '';
  }

  let finalHash = hash ?? loc.hash;
  if (finalHash && !finalHash.startsWith('#')) {
    finalHash = `#${finalHash}`;
  }

  return `${resolvedPath}${finalSearch}${finalHash}`;
}

export interface CompiledMatcher {
  match(inputUrl: string): RouteMatchResult;
}

const DEFAULT_NOT_FOUND_RECORD: CompiledRouteRecord = {
  id: '__sea_not_found__',
  fullPath: '*',
  segments: [],
  score: -1,
  isIndex: false,
  isCatchAll: false,
  isNotFound: true,
  layoutChain: [],
  guardChain: [],
  meta: {},
};

interface CompiledDynamicEntry {
  readonly record: CompiledRouteRecord;
  readonly segmentMatchers: readonly (ParamMatcher | undefined)[];
}

/**
 * Builds a fast matcher from a validated `RouteManifest`:
 * - Pure static routes are indexed in an O(1) Map lookup.
 * - Dynamic and catch-all routes are scanned in deterministic priority order with pre-resolved param matchers.
 * - Skips sorting overhead when `manifest.preSorted` is `true` (e.g. build-time precompiled manifests).
 */
export function createRouteMatcher(manifest: RouteManifest): CompiledMatcher {
  const staticMap = new Map<string, CompiledRouteRecord>();
  const dynamicRoutes: CompiledDynamicEntry[] = [];

  const sorted = manifest.preSorted
    ? manifest.routes
    : [...manifest.routes].sort(compareRouteRecords);

  const customMatchers = manifest.paramMatchers;
  for (const record of sorted) {
    if (record.isNotFound) continue;
    const isPureStatic = record.segments.every((seg) => seg.kind === 'static');
    if (isPureStatic) {
      if (!staticMap.has(record.fullPath)) {
        staticMap.set(record.fullPath, record);
      }
    } else {
      const segmentMatchers = record.segments.map((seg) =>
        seg.matcher
          ? (customMatchers?.[seg.matcher] ?? BUILTIN_PARAM_MATCHERS[seg.matcher])
          : undefined
      );
      dynamicRoutes.push({ record, segmentMatchers });
    }
  }

  const notFoundRecord = manifest.notFound ?? DEFAULT_NOT_FOUND_RECORD;

  return {
    match(inputUrl: string): RouteMatchResult {
      const location = parseLocation(inputUrl, manifest.base);

      // 1. O(1) static fast-path (static routes always outrank dynamic/catch-all)
      const staticHit = staticMap.get(location.pathname);
      if (staticHit) {
        return {
          route: staticHit,
          location,
          params: {},
          isNotFound: false,
        };
      }

      // 2. Dynamic & catch-all matching in deterministic sorted order
      const incomingSegments = splitPathSegments(location.pathname);

      for (let rIdx = 0; rIdx < dynamicRoutes.length; rIdx++) {
        const entry = dynamicRoutes[rIdx]!;
        const matchedParams = matchRecordSegments(
          entry.record.segments,
          incomingSegments,
          entry.segmentMatchers,
          customMatchers
        );
        if (matchedParams !== null) {
          return {
            route: entry.record,
            location,
            params: matchedParams,
            isNotFound: false,
          };
        }
      }

      // 3. Not Found fallback
      return {
        route: notFoundRecord,
        location,
        params: {},
        isNotFound: true,
      };
    },
  };
}

function runParamMatcher(matcher: ParamMatcher | undefined, value: string): boolean {
  if (!matcher) return false;
  if (typeof matcher === 'function') return Boolean(matcher(value));
  if (matcher instanceof RegExp) {
    matcher.lastIndex = 0;
    return matcher.test(value);
  }
  if (typeof matcher === 'object') {
    if ('match' in matcher) return runParamMatcher(matcher.match, value);
    const out = (matcher as StandardParamSchemaLike)['~standard']?.validate(value);
    return Boolean(out && typeof out === 'object' && !('then' in out) && !out.issues?.length);
  }
  return false;
}

function matchRecordSegments(
  patternSegments: readonly RouteSegment[],
  incomingSegments: readonly string[],
  resolvedMatchers: readonly (ParamMatcher | undefined)[],
  customMatchers?: Readonly<Record<string, ParamMatcher>>
): RouteParams | null {
  const params: RouteParams = {};
  const pLen = patternSegments.length;

  for (let i = 0; i < pLen; i++) {
    const pSeg = patternSegments[i]!;

    if (pSeg.kind === 'catch-all') {
      const rest = incomingSegments.slice(i).map(safeDecode).join('/');
      if (pSeg.matcher) {
        const m = resolvedMatchers[i] ?? customMatchers?.[pSeg.matcher] ?? BUILTIN_PARAM_MATCHERS[pSeg.matcher];
        if (!runParamMatcher(m, rest)) return null;
      }
      if (pSeg.name) {
        params[pSeg.name] = rest;
      }
      return params;
    }

    if (i >= incomingSegments.length) {
      return null;
    }

    const decoded = safeDecode(incomingSegments[i]!);
    if (pSeg.kind === 'static') {
      if (decoded !== pSeg.raw) return null;
    } else if (pSeg.kind === 'dynamic') {
      if (pSeg.matcher) {
        const m = resolvedMatchers[i] ?? customMatchers?.[pSeg.matcher] ?? BUILTIN_PARAM_MATCHERS[pSeg.matcher];
        if (!runParamMatcher(m, decoded)) return null;
      }
      if (pSeg.name) {
        params[pSeg.name] = decoded;
      }
    }
  }

  return incomingSegments.length === pLen ? params : null;
}
