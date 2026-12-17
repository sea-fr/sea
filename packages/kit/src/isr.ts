import type {
  IsrInvalidationMode,
  RequestEvent,
  ServerInvalidateOptions,
  ServerInvalidateTarget,
} from '@sea/server/kit';
import type {
  CacheControlOption,
  IsrCacheEntry,
  IsrCacheStatus,
  IsrLookupResult,
  IsrOption,
  IsrRouteConfig,
  IsrStore,
  IsrStoreStats,
  RouteCacheConfig,
  SeaKitIsrOptions,
  ServerRouteModule,
} from './types';

export interface NormalizedIsrConfig {
  readonly expiration: number | false;
  readonly staleWhileRevalidate: number;
  readonly staleIfError?: number;
  readonly tags: readonly string[];
  readonly allowQuery: boolean | readonly string[];
  readonly varyHeaders: readonly string[];
  readonly bypassToken?: string;
}

export interface NormalizedRouteCacheConfig {
  readonly scope: 'public' | 'private' | 'no-store';
  readonly headerValue: string;
  readonly vary: readonly string[];
  readonly etag: boolean;
}

export interface CloudflareKvListResult {
  readonly keys: ReadonlyArray<{ readonly name: string }>;
  readonly list_complete?: boolean;
  readonly cursor?: string;
}

export interface CloudflareKvNamespaceLike {
  get(key: string, type?: 'text' | 'json'): Promise<unknown>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number }
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list?(options?: { prefix?: string; cursor?: string }): Promise<CloudflareKvListResult>;
}

export interface CloudflareCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
  delete(request: Request | string): Promise<boolean>;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export function normalizeDependsTag(
  tagOrUrl: string | URL,
  requestOrigin?: string
): string[] {
  if (tagOrUrl instanceof URL) {
    const out = [tagOrUrl.href];
    const rel = `${tagOrUrl.pathname}${tagOrUrl.search}`;
    if (!requestOrigin || tagOrUrl.origin === requestOrigin) {
      if (rel && rel !== tagOrUrl.href) out.push(rel);
      if (tagOrUrl.pathname && tagOrUrl.pathname !== rel) out.push(tagOrUrl.pathname);
    }
    return out;
  }
  const trimmed = String(tagOrUrl).trim();
  if (!trimmed) return [];
  return [trimmed];
}

export function extractTagIndexKeys(key: string): string[] {
  // Key format: `<variant>:<pathnameAndQuery>` e.g. `html:/posts?page=1`
  const sep = key.indexOf(':');
  const rawPath = sep >= 0 ? key.slice(sep + 1) : key;
  const qIdx = rawPath.indexOf('?');
  const pathname = qIdx >= 0 ? rawPath.slice(0, qIdx) : rawPath;
  const out = new Set<string>([key, rawPath]);
  if (pathname) out.add(pathname);
  return Array.from(out);
}

export function matchesInvalidateFilter(
  candidateTag: string,
  filter?: ServerInvalidateTarget,
  originHint?: string
): boolean {
  if (filter === undefined) return true;
  if (typeof filter === 'string') {
    const trimmed = filter.trim();
    if (!trimmed) return false;
    if (candidateTag === trimmed) return true;
    // Strip trailing slash equivalence for route paths like `/posts/` vs `/posts`
    if (trimmed.startsWith('/') && candidateTag.startsWith('/')) {
      const a = trimmed.length > 1 ? trimmed.replace(/\/+$/, '') : trimmed;
      const b = candidateTag.length > 1 ? candidateTag.replace(/\/+$/, '') : candidateTag;
      if (a === b) return true;
    }
    return false;
  }
  if (filter instanceof URL) {
    if (candidateTag === filter.href) return true;
    if (!originHint || filter.origin === originHint) {
      const rel = `${filter.pathname}${filter.search}`;
      if (candidateTag === rel || candidateTag === filter.pathname) return true;
    }
    return false;
  }
  if (filter instanceof RegExp) {
    if (filter.global || filter.sticky) filter.lastIndex = 0;
    return filter.test(candidateTag);
  }
  if (typeof filter === 'function') {
    return filter(candidateTag);
  }
  if (Array.isArray(filter)) {
    return filter.some((item) => matchesInvalidateFilter(candidateTag, item, originHint));
  }
  return false;
}

export function normalizeRouteIsrConfig(
  mod?: Pick<ServerRouteModule, 'isr' | 'revalidate'>,
  meta?: Readonly<Record<string, unknown>>,
  defaults?: {
    readonly defaultExpiration?: number | false;
    readonly defaultStaleWhileRevalidate?: number;
    readonly bypassToken?: string;
  }
): NormalizedIsrConfig | null {
  const rawIsr: IsrOption | undefined =
    mod?.isr !== undefined
      ? mod.isr
      : (meta?.isr as IsrOption | undefined);

  const rawRevalidate: number | false | undefined =
    mod?.revalidate !== undefined
      ? mod.revalidate
      : (meta?.revalidate as number | false | undefined);

  if (rawIsr === false) return null;
  if (rawIsr === undefined && (rawRevalidate === undefined || rawRevalidate === false)) {
    return null;
  }

  const defaultExp = defaults?.defaultExpiration ?? 60;
  const defaultSwr = defaults?.defaultStaleWhileRevalidate ?? 86400;

  if (rawIsr === true) {
    return {
      expiration: rawRevalidate !== undefined ? rawRevalidate : defaultExp,
      staleWhileRevalidate: defaultSwr,
      tags: [],
      allowQuery: false,
      varyHeaders: [],
      bypassToken: defaults?.bypassToken,
    };
  }

  if (typeof rawIsr === 'number') {
    return {
      expiration: Math.max(0, rawIsr),
      staleWhileRevalidate: defaultSwr,
      tags: [],
      allowQuery: false,
      varyHeaders: [],
      bypassToken: defaults?.bypassToken,
    };
  }

  if (rawIsr && typeof rawIsr === 'object') {
    const obj = rawIsr as IsrRouteConfig;
    let expiration: number | false;
    if (obj.expiration !== undefined) {
      expiration = obj.expiration === false ? false : Math.max(0, obj.expiration);
    } else if (obj.revalidate !== undefined) {
      expiration = obj.revalidate === false ? false : Math.max(0, obj.revalidate);
    } else if (rawRevalidate !== undefined) {
      expiration = rawRevalidate === false ? false : Math.max(0, rawRevalidate);
    } else if (obj.tags && obj.tags.length > 0) {
      // When only static tags are configured, behave as tag-driven ISR unless expiration is set
      expiration = false;
    } else {
      expiration = defaultExp;
    }

    return {
      expiration,
      staleWhileRevalidate:
        obj.staleWhileRevalidate !== undefined
          ? Math.max(0, obj.staleWhileRevalidate)
          : defaultSwr,
      ...(obj.staleIfError !== undefined
        ? { staleIfError: Math.max(0, obj.staleIfError) }
        : {}),
      tags: Array.isArray(obj.tags) ? obj.tags.filter((t) => typeof t === 'string' && t.length > 0) : [],
      allowQuery: obj.allowQuery ?? false,
      varyHeaders: Array.isArray(obj.varyHeaders)
        ? obj.varyHeaders
            .map((h) => h.trim().toLowerCase())
            .filter(Boolean)
        : [],
      bypassToken: obj.bypassToken ?? defaults?.bypassToken,
    };
  }

  // Only `revalidate: number` exported
  return {
    expiration: typeof rawRevalidate === 'number' ? Math.max(0, rawRevalidate) : defaultExp,
    staleWhileRevalidate: defaultSwr,
    tags: [],
    allowQuery: false,
    varyHeaders: [],
    bypassToken: defaults?.bypassToken,
  };
}

export function resolveInheritedRouteIsrConfig(
  layoutModules: ReadonlyArray<Pick<ServerRouteModule, 'isr' | 'revalidate'>>,
  pageMod?: Pick<ServerRouteModule, 'isr' | 'revalidate'>,
  meta?: Readonly<Record<string, unknown>>,
  defaults?: {
    readonly defaultExpiration?: number | false;
    readonly defaultStaleWhileRevalidate?: number;
    readonly bypassToken?: string;
  }
): NormalizedIsrConfig | null {
  let effective: IsrOption | undefined = undefined;
  let effectiveReval: number | false | undefined = undefined;

  for (const lm of layoutModules) {
    if (lm.isr !== undefined) {
      effective = lm.isr;
      effectiveReval = undefined;
    }
    if (lm.revalidate !== undefined) {
      effectiveReval = lm.revalidate;
    }
  }

  if (pageMod?.isr !== undefined) {
    effective = pageMod.isr;
    effectiveReval = undefined;
  }
  if (pageMod?.revalidate !== undefined) {
    effectiveReval = pageMod.revalidate;
  }

  if (effective === undefined && meta?.isr !== undefined) {
    effective = meta.isr as IsrOption;
  }
  if (effectiveReval === undefined && meta?.revalidate !== undefined) {
    effectiveReval = meta.revalidate as number | false;
  }

  return normalizeRouteIsrConfig(
    { isr: effective, revalidate: effectiveReval },
    undefined,
    defaults
  );
}

export function buildIsrCacheKey(
  pathname: string,
  searchParams: URLSearchParams,
  variant: 'html' | 'md' | 'data' | 'endpoint',
  allowQuery: boolean | readonly string[] = false,
  varyHeaderValues?: ReadonlyArray<readonly [string, string]>
): string {
  const cleanPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '') || '/';
  let queryPart = '';

  if (allowQuery === true) {
    const entries = Array.from(searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
    if (entries.length > 0) {
      queryPart = `?${new URLSearchParams(entries).toString()}`;
    }
  } else if (Array.isArray(allowQuery) && allowQuery.length > 0) {
    const allowed = new Set(allowQuery);
    const entries = Array.from(searchParams.entries())
      .filter(([k]) => allowed.has(k))
      .sort(([a], [b]) => a.localeCompare(b));
    if (entries.length > 0) {
      queryPart = `?${new URLSearchParams(entries).toString()}`;
    }
  }

  let headerPart = '';
  if (varyHeaderValues && varyHeaderValues.length > 0) {
    const sortedHeaders = [...varyHeaderValues]
      .filter(([k]) => Boolean(k))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k.toLowerCase()}=${encodeURIComponent(v)}`);
    if (sortedHeaders.length > 0) {
      headerPart = `|h:${sortedHeaders.join('&')}`;
    }
  }

  return `${variant}:${cleanPath}${queryPart}${headerPart}`;
}

export function buildIsrCacheControlHeader(
  expiration: number | false,
  staleWhileRevalidate: number,
  staleIfError?: number
): string {
  const sMaxAge = expiration === false ? 31536000 : Math.max(0, Math.trunc(expiration));
  const swr = Math.max(0, Math.trunc(staleWhileRevalidate));
  const parts = [`public`, `max-age=0`, `s-maxage=${sMaxAge}`, `stale-while-revalidate=${swr}`];
  if (staleIfError !== undefined) {
    parts.push(`stale-if-error=${Math.max(0, Math.trunc(staleIfError))}`);
  }
  return parts.join(', ');
}

export function buildCacheControlHeader(config: RouteCacheConfig): string {
  const scope = config.scope ?? 'public';
  if (scope === 'no-store') {
    return 'no-store';
  }

  const directives: string[] = [scope];
  if (config.maxAge !== undefined) {
    directives.push(`max-age=${Math.max(0, Math.trunc(config.maxAge))}`);
  } else if (config.sMaxAge !== undefined && scope === 'public') {
    directives.push('max-age=0');
  }

  if (config.sMaxAge !== undefined && scope === 'public') {
    directives.push(`s-maxage=${Math.max(0, Math.trunc(config.sMaxAge))}`);
  }
  if (config.staleWhileRevalidate !== undefined) {
    directives.push(`stale-while-revalidate=${Math.max(0, Math.trunc(config.staleWhileRevalidate))}`);
  }
  if (config.staleIfError !== undefined) {
    directives.push(`stale-if-error=${Math.max(0, Math.trunc(config.staleIfError))}`);
  }
  if (config.mustRevalidate) {
    directives.push('must-revalidate');
  }
  if (config.immutable) {
    directives.push('immutable');
  }
  return directives.join(', ');
}

export function normalizeRouteCacheConfig(
  opt?: CacheControlOption
): NormalizedRouteCacheConfig | null {
  if (opt === undefined || opt === false) return null;

  if (opt === true) {
    return {
      scope: 'public',
      headerValue: buildCacheControlHeader({
        scope: 'public',
        maxAge: 0,
        sMaxAge: 60,
        staleWhileRevalidate: 86400,
      }),
      vary: [],
      etag: true,
    };
  }

  if (typeof opt === 'number') {
    const sec = Math.max(0, Math.trunc(opt));
    return {
      scope: sec === 0 ? 'no-store' : 'public',
      headerValue:
        sec === 0
          ? 'no-store'
          : buildCacheControlHeader({ scope: 'public', maxAge: sec, sMaxAge: sec }),
      vary: [],
      etag: sec > 0,
    };
  }

  if (typeof opt === 'string') {
    const trimmed = opt.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    const scope: 'public' | 'private' | 'no-store' = lower.includes('no-store')
      ? 'no-store'
      : lower.includes('private')
        ? 'private'
        : 'public';
    return {
      scope,
      headerValue: trimmed,
      vary: [],
      etag: scope !== 'no-store',
    };
  }

  if (typeof opt === 'object') {
    const scope = opt.scope ?? 'public';
    const varyList = Array.isArray(opt.vary)
      ? opt.vary.map((v) => v.trim()).filter(Boolean)
      : typeof opt.vary === 'string' && opt.vary.trim()
        ? [opt.vary.trim()]
        : [];
    return {
      scope,
      headerValue: buildCacheControlHeader(opt),
      vary: varyList,
      etag: opt.etag !== undefined ? opt.etag : scope !== 'no-store',
    };
  }

  return null;
}

export function resolveInheritedRouteCacheConfig(
  layoutModules: ReadonlyArray<Pick<ServerRouteModule, 'cache' | 'cacheControl'>>,
  pageMod?: Pick<ServerRouteModule, 'cache' | 'cacheControl'>,
  meta?: Readonly<Record<string, unknown>>,
  defaultCache?: CacheControlOption
): NormalizedRouteCacheConfig | null {
  let effective: CacheControlOption | undefined = defaultCache;

  for (const lm of layoutModules) {
    const candidate = lm.cache ?? lm.cacheControl;
    if (candidate !== undefined) {
      effective = candidate;
    }
  }

  const pageCandidate = pageMod?.cache ?? pageMod?.cacheControl;
  if (pageCandidate !== undefined) {
    effective = pageCandidate;
  } else if (meta) {
    const metaCandidate = (meta.cache ?? meta.cacheControl) as CacheControlOption | undefined;
    if (metaCandidate !== undefined && pageCandidate === undefined && effective === defaultCache) {
      effective = metaCandidate;
    }
  }

  return normalizeRouteCacheConfig(effective);
}

/**
 * Computes a deterministic synchronous weak `ETag` (`W/"<lenHex>-<hashHex>"`) portable across Node & Edge isolates.
 */
export function computeWeakEtag(body: string | Uint8Array): string {
  const bytes =
    typeof body === 'string' ? new TextEncoder().encode(body) : body;
  // Dual 32-bit FNV-1a hashes with different seeds for collision resistance
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (b + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const h1Hex = h1.toString(16).padStart(8, '0');
  const h2Hex = h2.toString(16).padStart(8, '0');
  return `W/"${bytes.byteLength.toString(16)}-${h1Hex}${h2Hex}"`;
}

/**
 * Checks whether an incoming `If-None-Match` header matches the computed `ETag` per RFC 9110.
 */
export function matchesIfNoneMatch(
  ifNoneMatchHeader: string | null | undefined,
  etag: string
): boolean {
  if (!ifNoneMatchHeader || !etag) return false;
  const trimmed = ifNoneMatchHeader.trim();
  if (trimmed === '*') return true;

  const stripWeak = (tag: string): string => {
    const t = tag.trim();
    return t.startsWith('W/') || t.startsWith('w/') ? t.slice(2).trim() : t;
  };

  const targetCore = stripWeak(etag);
  const candidates = trimmed.split(',');
  for (const cand of candidates) {
    const c = cand.trim();
    if (!c) continue;
    if (c === '*' || stripWeak(c) === targetCore) {
      return true;
    }
  }
  return false;
}

export function mergeVaryHeaders(
  headers: Headers,
  varyNames: readonly string[]
): void {
  if (varyNames.length === 0) return;
  const existing = headers.get('vary');
  const tokens = existing
    ? existing
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const seenLower = new Set(tokens.map((t) => t.toLowerCase()));
  for (const name of varyNames) {
    const clean = name.trim();
    if (clean && !seenLower.has(clean.toLowerCase())) {
      seenLower.add(clean.toLowerCase());
      tokens.push(clean);
    }
  }
  if (tokens.length > 0) {
    headers.set('vary', tokens.join(', '));
  }
}

/**
 * Imperatively applies normalized `Cache-Control` and `Vary` headers inside loaders or API endpoints.
 */
export function setCacheControlHeaders(
  target: RequestEvent | Headers | { setHeaders(h: Record<string, string>): void },
  config: CacheControlOption
): void {
  const normalized = normalizeRouteCacheConfig(config);
  if (!normalized) return;

  if (target instanceof Headers) {
    target.set('cache-control', normalized.headerValue);
    mergeVaryHeaders(target, normalized.vary);
    return;
  }

  const hdrs: Record<string, string> = {
    'cache-control': normalized.headerValue,
  };
  if (normalized.vary.length > 0) {
    hdrs.vary = normalized.vary.join(', ');
  }
  target.setHeaders(hdrs);
}

function getAllCandidateMatchersForEntry(entry: Pick<IsrCacheEntry, 'key' | 'tags'>): string[] {
  const set = new Set<string>(entry.tags);
  for (const k of extractTagIndexKeys(entry.key)) {
    set.add(k);
  }
  return Array.from(set);
}

function resolveLookupFromEntry(
  entry: IsrCacheEntry,
  currentTagVersions: Record<string, number>,
  nowMs: number
): IsrLookupResult | null {
  if (entry.expireAt !== null && nowMs >= entry.expireAt) {
    return null;
  }

  for (const tag of entry.tags) {
    const currentVer = currentTagVersions[tag] ?? 0;
    const entryVer = entry.tagVersions[tag] ?? 0;
    if (currentVer > entryVer) {
      if (entry.invalidatedMode === 'swr') {
        return { state: 'stale', entry };
      }
      return null;
    }
  }

  if (entry.invalidatedMode === 'swr') {
    return { state: 'stale', entry };
  }

  if (entry.staleAt !== null && nowMs >= entry.staleAt) {
    return { state: 'stale', entry };
  }

  return { state: 'fresh', entry };
}

export interface MemoryIsrStoreOptions {
  readonly maxEntries?: number;
  readonly defaultInvalidationMode?: IsrInvalidationMode;
  readonly now?: () => number;
  readonly name?: string;
}

/**
 * High-speed bounded LRU in-memory ISR store supporting `depends()` tags,
 * `stale-while-revalidate` windows, and both `'purge'` & `'swr'` invalidation modes.
 * 100% Web-Standard with zero Node built-ins.
 */
export function createMemoryIsrStore(options: MemoryIsrStoreOptions = {}): IsrStore {
  const maxEntries = Math.max(10, options.maxEntries ?? 500);
  const defaultMode = options.defaultInvalidationMode ?? 'purge';
  const now = options.now ?? (() => Date.now());
  const name = options.name ?? 'memory';

  const entries = new Map<string, IsrCacheEntry>();
  const tagToKeys = new Map<string, Set<string>>();
  const tagVersions = new Map<string, number>();

  const unlinkKeyFromTags = (key: string, entry?: IsrCacheEntry): void => {
    const target = entry ?? entries.get(key);
    if (!target) return;
    for (const tag of getAllCandidateMatchersForEntry(target)) {
      const set = tagToKeys.get(tag);
      if (set) {
        set.delete(key);
        if (set.size === 0) tagToKeys.delete(tag);
      }
    }
  };

  const linkKeyToTags = (entry: IsrCacheEntry): void => {
    for (const tag of getAllCandidateMatchersForEntry(entry)) {
      let set = tagToKeys.get(tag);
      if (!set) {
        set = new Set<string>();
        tagToKeys.set(tag, set);
      }
      set.add(entry.key);
    }
  };

  return {
    name,

    async get(key: string): Promise<IsrLookupResult | null> {
      const entry = entries.get(key);
      if (!entry) return null;

      // Refresh LRU position
      entries.delete(key);
      entries.set(key, entry);

      const currentVersions: Record<string, number> = {};
      for (const tag of entry.tags) {
        currentVersions[tag] = tagVersions.get(tag) ?? 0;
      }

      const result = resolveLookupFromEntry(entry, currentVersions, now());
      if (!result) {
        unlinkKeyFromTags(key, entry);
        entries.delete(key);
        return null;
      }
      return result;
    },

    async set(entry: IsrCacheEntry): Promise<void> {
      // Abort cache population if a tag version already bumped during async loader execution
      for (const tag of entry.tags) {
        const currentVer = tagVersions.get(tag) ?? 0;
        const capturedVer = entry.tagVersions[tag] ?? 0;
        if (currentVer > capturedVer) {
          return;
        }
      }

      if (entries.has(entry.key)) {
        unlinkKeyFromTags(entry.key);
        entries.delete(entry.key);
      } else if (entries.size >= maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey !== undefined) {
          unlinkKeyFromTags(oldestKey);
          entries.delete(oldestKey);
        }
      }

      entries.set(entry.key, entry);
      linkKeyToTags(entry);
    },

    async delete(key: string): Promise<boolean> {
      const existing = entries.get(key);
      if (!existing) return false;
      unlinkKeyFromTags(key, existing);
      return entries.delete(key);
    },

    async getTagVersion(tag: string): Promise<number> {
      return tagVersions.get(tag) ?? 0;
    },

    async getTagVersions(tags: readonly string[]): Promise<Record<string, number>> {
      const out: Record<string, number> = {};
      for (const t of tags) {
        out[t] = tagVersions.get(t) ?? 0;
      }
      return out;
    },

    async invalidate(
      filter?: ServerInvalidateTarget,
      invOptions?: ServerInvalidateOptions
    ): Promise<number> {
      const mode = invOptions?.mode ?? defaultMode;
      if (filter === undefined) {
        return this.invalidateAll(invOptions);
      }

      const affectedKeys = new Set<string>();
      const matchedTags = new Set<string>();

      const bumpExplicitTag = (tag: string): void => {
        matchedTags.add(tag);
        tagVersions.set(tag, (tagVersions.get(tag) ?? 0) + 1);
      };

      if (typeof filter === 'string') {
        bumpExplicitTag(filter.trim());
      } else if (filter instanceof URL) {
        for (const t of normalizeDependsTag(filter)) bumpExplicitTag(t);
      } else if (Array.isArray(filter)) {
        for (const item of filter) {
          for (const t of normalizeDependsTag(item)) bumpExplicitTag(t);
        }
      }

      for (const [tag, keySet] of tagToKeys.entries()) {
        if (matchesInvalidateFilter(tag, filter)) {
          if (!matchedTags.has(tag)) {
            bumpExplicitTag(tag);
          }
          for (const k of keySet) affectedKeys.add(k);
        }
      }

      for (const [key, entry] of entries.entries()) {
        const candidates = getAllCandidateMatchersForEntry(entry);
        if (candidates.some((c) => matchesInvalidateFilter(c, filter))) {
          affectedKeys.add(key);
        }
      }

      let count = 0;
      for (const key of affectedKeys) {
        const entry = entries.get(key);
        if (!entry) continue;
        count++;
        if (mode === 'purge') {
          unlinkKeyFromTags(key, entry);
          entries.delete(key);
        } else {
          entries.set(key, {
            ...entry,
            staleAt: 0,
            invalidatedMode: 'swr',
          });
        }
      }

      return count;
    },

    async invalidateAll(invOptions?: ServerInvalidateOptions): Promise<number> {
      const mode = invOptions?.mode ?? defaultMode;
      const count = entries.size;
      for (const tag of tagVersions.keys()) {
        tagVersions.set(tag, (tagVersions.get(tag) ?? 0) + 1);
      }
      if (mode === 'purge') {
        entries.clear();
        tagToKeys.clear();
      } else {
        for (const [key, entry] of entries.entries()) {
          entries.set(key, {
            ...entry,
            staleAt: 0,
            invalidatedMode: 'swr',
          });
        }
      }
      return count;
    },

    async clear(): Promise<void> {
      entries.clear();
      tagToKeys.clear();
      tagVersions.clear();
    },

    getStats(): IsrStoreStats {
      return {
        entries: entries.size,
        tags: tagToKeys.size,
        backend: name,
      };
    },
  };
}

export interface CloudflareIsrStoreOptions {
  /** Cloudflare Workers KV namespace binding (e.g. `env.SEA_ISR_KV`). */
  readonly kv?: CloudflareKvNamespaceLike;
  /** Cloudflare / Web Cache API instance (defaults to `caches.default` when `useCacheApi !== false`). */
  readonly cache?: CloudflareCacheLike;
  /** Whether to utilize Cloudflare Cache API as L1 / primary edge cache. Defaults to `true`. */
  readonly useCacheApi?: boolean;
  /** Key prefix used inside Cloudflare KV / Cache API. Defaults to `'sea:isr:'`. */
  readonly prefix?: string;
  /** Default invalidation mode (`'purge'` or `'swr'`). Defaults to `'purge'`. */
  readonly defaultInvalidationMode?: IsrInvalidationMode;
  /** Optional clock override for testing. */
  readonly now?: () => number;
}

const CF_CACHE_ORIGIN = 'https://sea-isr.internal';

function encodeCfKeyPart(raw: string): string {
  return encodeURIComponent(raw);
}

/**
 * Cloudflare Workers ISR Store integrating Cloudflare KV (`KVNamespace`)
 * and Cloudflare Cache API (`caches.default`) with tag-epoch invalidation across edge POPs.
 */
export function createCloudflareIsrStore(options: CloudflareIsrStoreOptions = {}): IsrStore {
  const prefix = options.prefix ?? 'sea:isr:';
  const defaultMode = options.defaultInvalidationMode ?? 'purge';
  const now = options.now ?? (() => Date.now());
  const useCacheApi = options.useCacheApi !== false;

  const resolveCacheApi = (): CloudflareCacheLike | null => {
    if (!useCacheApi) return null;
    if (options.cache) return options.cache;
    const g = globalThis as unknown as { caches?: { default?: CloudflareCacheLike } };
    return g.caches?.default ?? null;
  };

  const kv = options.kv ?? null;
  const fallbackMemory = !kv && !resolveCacheApi()
    ? createMemoryIsrStore({ defaultInvalidationMode: defaultMode, now, name: 'cloudflare-memory' })
    : null;

  // In-isolate hot tag versions & reverse index for immediate same-isolate consistency
  const localTagState = new Map<string, { version: number; mode: IsrInvalidationMode }>();
  const localTagToKeys = new Map<string, Set<string>>();

  const cfEntryUrl = (key: string): string =>
    `${CF_CACHE_ORIGIN}/__entries/${encodeCfKeyPart(key)}`;
  const cfTagUrl = (tag: string): string =>
    `${CF_CACHE_ORIGIN}/__tags/${encodeCfKeyPart(tag)}`;
  const kvEntryKey = (key: string): string => `${prefix}entry:${key}`;
  const kvTagKey = (tag: string): string => `${prefix}tag:${tag}`;
  const kvIdxKey = (tag: string): string => `${prefix}idx:${tag}`;

  const readTagState = async (
    tag: string
  ): Promise<{ version: number; mode: IsrInvalidationMode }> => {
    let best = localTagState.get(tag) ?? { version: 0, mode: defaultMode };

    if (kv) {
      try {
        const raw = await kv.get(kvTagKey(tag), 'json');
        if (raw && typeof raw === 'object') {
          const parsed = raw as { version?: number; mode?: IsrInvalidationMode };
          if (typeof parsed.version === 'number' && parsed.version > best.version) {
            best = { version: parsed.version, mode: parsed.mode ?? defaultMode };
            localTagState.set(tag, best);
          }
        }
      } catch {
        // Ignore transient KV read failure
      }
    }

    const cache = resolveCacheApi();
    if (cache) {
      try {
        const matched = await cache.match(cfTagUrl(tag));
        if (matched) {
          const parsed = (await matched.json()) as {
            version?: number;
            mode?: IsrInvalidationMode;
          };
          if (typeof parsed.version === 'number' && parsed.version > best.version) {
            best = { version: parsed.version, mode: parsed.mode ?? defaultMode };
            localTagState.set(tag, best);
          }
        }
      } catch {
        // Ignore Cache API tag read failure
      }
    }

    return best;
  };

  const writeTagState = async (
    tag: string,
    state: { version: number; mode: IsrInvalidationMode }
  ): Promise<void> => {
    localTagState.set(tag, state);
    const writes: Promise<unknown>[] = [];
    if (kv) {
      writes.push(
        kv.put(kvTagKey(tag), JSON.stringify(state))
      );
    }
    const cache = resolveCacheApi();
    if (cache) {
      writes.push(
        cache.put(
          cfTagUrl(tag),
          new Response(JSON.stringify(state), {
            headers: {
              'content-type': 'application/json',
              'cache-control': 'public, max-age=31536000',
            },
          })
        )
      );
    }
    await Promise.all(writes);
  };

  const recordKeyForTags = async (entry: IsrCacheEntry): Promise<void> => {
    const allTags = getAllCandidateMatchersForEntry(entry);
    for (const tag of allTags) {
      let set = localTagToKeys.get(tag);
      if (!set) {
        set = new Set<string>();
        localTagToKeys.set(tag, set);
      }
      set.add(entry.key);
    }

    if (kv) {
      await Promise.all(
        allTags.map(async (tag) => {
          let existingKeys: string[] = [];
          try {
            const raw = await kv.get(kvIdxKey(tag), 'json');
            if (Array.isArray(raw)) {
              existingKeys = raw.filter((k): k is string => typeof k === 'string');
            }
          } catch {
            // ignore
          }
          if (!existingKeys.includes(entry.key)) {
            existingKeys.push(entry.key);
            if (existingKeys.length > 500) {
              existingKeys = existingKeys.slice(-500);
            }
            await kv.put(kvIdxKey(tag), JSON.stringify(existingKeys));
          }
        })
      );
    }
  };

  const evaluateEntry = async (entry: IsrCacheEntry): Promise<IsrLookupResult | null> => {
    const nowMs = now();
    if (entry.expireAt !== null && nowMs >= entry.expireAt) {
      return null;
    }

    let swrInvalidated = false;
    for (const tag of getAllCandidateMatchersForEntry(entry)) {
      const state = await readTagState(tag);
      const entryVer = entry.tagVersions[tag] ?? 0;
      if (state.version > entryVer) {
        if (state.mode === 'purge') {
          return null;
        }
        swrInvalidated = true;
      }
    }

    if (swrInvalidated || entry.invalidatedMode === 'swr') {
      return { state: 'stale', entry };
    }
    if (entry.staleAt !== null && nowMs >= entry.staleAt) {
      return { state: 'stale', entry };
    }
    return { state: 'fresh', entry };
  };

  const storeName =
    kv && resolveCacheApi()
      ? 'cloudflare-cache+kv'
      : kv
        ? 'cloudflare-kv'
        : resolveCacheApi()
          ? 'cloudflare-cache'
          : 'cloudflare-memory';

  return {
    name: storeName,

    async get(key: string): Promise<IsrLookupResult | null> {
      if (fallbackMemory) return fallbackMemory.get(key);

      // L1: Cloudflare Cache API
      const cache = resolveCacheApi();
      if (cache) {
        try {
          const cachedRes = await cache.match(cfEntryUrl(key));
          if (cachedRes) {
            const metaHeader = cachedRes.headers.get('x-sea-isr-meta');
            if (metaHeader) {
              const meta = JSON.parse(metaHeader) as Omit<IsrCacheEntry, 'body'>;
              const body = await cachedRes.text();
              const entry: IsrCacheEntry = { ...meta, body };
              const res = await evaluateEntry(entry);
              if (res) return res;
              await cache.delete(cfEntryUrl(key));
            }
          }
        } catch {
          // Fallback to KV on malformed cache item
        }
      }

      // L2: Cloudflare KV
      if (kv) {
        try {
          const raw = await kv.get(kvEntryKey(key), 'json');
          if (raw && typeof raw === 'object') {
            const entry = raw as IsrCacheEntry;
            const res = await evaluateEntry(entry);
            if (!res) {
              await kv.delete(kvEntryKey(key));
              return null;
            }
            // Warm L1 Cache API if fresh
            if (cache && res.state === 'fresh') {
              const { body, ...meta } = entry;
              await cache.put(
                cfEntryUrl(key),
                new Response(body, {
                  status: entry.status,
                  headers: {
                    'x-sea-isr-meta': JSON.stringify(meta),
                    'cache-control': 'public, max-age=31536000',
                  },
                })
              );
            }
            return res;
          }
        } catch {
          // Ignore KV miss/error
        }
      }

      return null;
    },

    async set(entry: IsrCacheEntry): Promise<void> {
      if (fallbackMemory) return fallbackMemory.set(entry);

      // Prevent stale-write race if a tag bumped mid-render
      for (const tag of getAllCandidateMatchersForEntry(entry)) {
        const state = await readTagState(tag);
        const captured = entry.tagVersions[tag] ?? 0;
        if (state.version > captured) {
          return;
        }
      }

      const writes: Promise<unknown>[] = [recordKeyForTags(entry)];

      const cache = resolveCacheApi();
      if (cache) {
        const { body, ...meta } = entry;
        writes.push(
          cache.put(
            cfEntryUrl(entry.key),
            new Response(body, {
              status: entry.status,
              headers: {
                'x-sea-isr-meta': JSON.stringify(meta),
                'cache-control': 'public, max-age=31536000',
              },
            })
          )
        );
      }

      if (kv) {
        let kvOpts: { expirationTtl?: number } | undefined;
        if (entry.expireAt !== null) {
          const ttlSec = Math.max(60, Math.ceil((entry.expireAt - now()) / 1000));
          kvOpts = { expirationTtl: ttlSec };
        }
        writes.push(kv.put(kvEntryKey(entry.key), JSON.stringify(entry), kvOpts));
      }

      await Promise.all(writes);
    },

    async delete(key: string): Promise<boolean> {
      if (fallbackMemory) return fallbackMemory.delete(key);
      let deleted = false;
      const cache = resolveCacheApi();
      if (cache) {
        if (await cache.delete(cfEntryUrl(key))) deleted = true;
      }
      if (kv) {
        await kv.delete(kvEntryKey(key));
        deleted = true;
      }
      return deleted;
    },

    async getTagVersion(tag: string): Promise<number> {
      if (fallbackMemory) return fallbackMemory.getTagVersion(tag);
      const state = await readTagState(tag);
      return state.version;
    },

    async getTagVersions(tags: readonly string[]): Promise<Record<string, number>> {
      if (fallbackMemory) return fallbackMemory.getTagVersions(tags);
      const out: Record<string, number> = {};
      await Promise.all(
        tags.map(async (t) => {
          out[t] = (await readTagState(t)).version;
        })
      );
      return out;
    },

    async invalidate(
      filter?: ServerInvalidateTarget,
      invOptions?: ServerInvalidateOptions
    ): Promise<number> {
      if (fallbackMemory) return fallbackMemory.invalidate(filter, invOptions);
      if (filter === undefined) return this.invalidateAll(invOptions);

      const mode = invOptions?.mode ?? defaultMode;
      const tagsToBump = new Set<string>();
      const keysToInvalidate = new Set<string>();

      const addExplicit = (t: string): void => {
        if (t) tagsToBump.add(t);
      };

      if (typeof filter === 'string') {
        addExplicit(filter.trim());
      } else if (filter instanceof URL) {
        for (const t of normalizeDependsTag(filter)) addExplicit(t);
      } else if (Array.isArray(filter)) {
        for (const item of filter) {
          for (const t of normalizeDependsTag(item)) addExplicit(t);
        }
      }

      for (const [tag, keySet] of localTagToKeys.entries()) {
        if (matchesInvalidateFilter(tag, filter)) {
          tagsToBump.add(tag);
          for (const k of keySet) keysToInvalidate.add(k);
        }
      }

      if (kv?.list) {
        try {
          const listed = await kv.list({ prefix: `${prefix}tag:` });
          for (const item of listed.keys) {
            const tagName = item.name.slice(`${prefix}tag:`.length);
            if (matchesInvalidateFilter(tagName, filter)) {
              tagsToBump.add(tagName);
            }
          }
          const idxListed = await kv.list({ prefix: `${prefix}idx:` });
          for (const item of idxListed.keys) {
            const tagName = item.name.slice(`${prefix}idx:`.length);
            if (matchesInvalidateFilter(tagName, filter)) {
              tagsToBump.add(tagName);
            }
          }
        } catch {
          // Ignore KV list failure
        }
      }

      if (kv) {
        await Promise.all(
          Array.from(tagsToBump).map(async (tag) => {
            try {
              const raw = await kv.get(kvIdxKey(tag), 'json');
              if (Array.isArray(raw)) {
                for (const k of raw) {
                  if (typeof k === 'string') keysToInvalidate.add(k);
                }
              }
            } catch {
              // Ignore
            }
          })
        );
      }

      await Promise.all(
        Array.from(tagsToBump).map(async (tag) => {
          const prev = await readTagState(tag);
          await writeTagState(tag, { version: prev.version + 1, mode });
        })
      );

      let invalidatedCount = 0;
      const cache = resolveCacheApi();

      for (const key of keysToInvalidate) {
        invalidatedCount++;
        if (mode === 'purge') {
          if (cache) await cache.delete(cfEntryUrl(key));
          if (kv) await kv.delete(kvEntryKey(key));
        } else {
          // For SWR mode, bump tag versions handles stale evaluation;
          // also update entry metadata if present so immediate reads see stale state.
          if (cache) await cache.delete(cfEntryUrl(key));
        }
      }

      if (mode === 'purge' && kv) {
        await Promise.all(
          Array.from(tagsToBump).map((tag) => kv.delete(kvIdxKey(tag)))
        );
      }

      return Math.max(invalidatedCount, tagsToBump.size);
    },

    async invalidateAll(invOptions?: ServerInvalidateOptions): Promise<number> {
      if (fallbackMemory) return fallbackMemory.invalidateAll(invOptions);
      const mode = invOptions?.mode ?? defaultMode;
      const keys = new Set<string>();
      for (const keySet of localTagToKeys.values()) {
        for (const k of keySet) keys.add(k);
      }
      for (const tag of Array.from(localTagState.keys())) {
        const prev = await readTagState(tag);
        await writeTagState(tag, { version: prev.version + 1, mode });
      }
      if (kv?.list) {
        try {
          const listedEntries = await kv.list({ prefix: `${prefix}entry:` });
          for (const item of listedEntries.keys) {
            keys.add(item.name.slice(`${prefix}entry:`.length));
          }
        } catch {
          // Ignore
        }
      }
      const cache = resolveCacheApi();
      for (const key of keys) {
        if (mode === 'purge') {
          if (cache) await cache.delete(cfEntryUrl(key));
          if (kv) await kv.delete(kvEntryKey(key));
        }
      }
      return Math.max(keys.size, localTagState.size);
    },

    getStats(): IsrStoreStats {
      if (fallbackMemory && fallbackMemory.getStats) {
        const s = fallbackMemory.getStats();
        return s instanceof Promise ? { entries: 0, tags: 0, backend: storeName } : s;
      }
      return {
        entries: localTagToKeys.size,
        tags: localTagState.size,
        backend: storeName,
      };
    },
  };
}

export interface VercelIsrStoreOptions {
  /** Backing store for runtime ISR entries (defaults to memory LRU store). */
  readonly store?: IsrStore;
  /** Optional Vercel on-demand revalidation token emitted in Build Output v3 (`bypassToken`). */
  readonly bypassToken?: string;
  /** Optional base deployment URL used when dispatching `x-prerender-revalidate` webhook calls. */
  readonly deploymentUrl?: string;
  /** Optional custom fetch implementation for on-demand revalidation webhooks. */
  readonly fetch?: typeof fetch;
  /** Optional callback invoked whenever tags or paths are invalidated on Vercel. */
  readonly onRevalidate?: (info: {
    readonly tags: readonly string[];
    readonly paths: readonly string[];
    readonly mode: IsrInvalidationMode;
  }) => void | Promise<void>;
  /** Default invalidation mode (`'purge'` or `'swr'`). Defaults to `'purge'`. */
  readonly defaultInvalidationMode?: IsrInvalidationMode;
  readonly now?: () => number;
}

/**
 * Vercel Build Output v3 ISR Store supporting CDN `Cache-Control: s-maxage, stale-while-revalidate`,
 * `x-vercel-cache-tags`, runtime tag invalidation via `depends()`/`invalidate()`,
 * and optional `x-prerender-revalidate` on-demand bypass dispatch.
 */
export function createVercelIsrStore(options: VercelIsrStoreOptions = {}): IsrStore {
  const backing =
    options.store ??
    createMemoryIsrStore({
      defaultInvalidationMode: options.defaultInvalidationMode ?? 'purge',
      now: options.now,
      name: 'vercel-isr',
    });

  const dispatchVercelPurge = async (
    filter: ServerInvalidateTarget | undefined,
    mode: IsrInvalidationMode
  ): Promise<void> => {
    const rawTags: string[] = [];
    const paths: string[] = [];

    const classify = (s: string): void => {
      if (s.startsWith('/')) paths.push(s);
      else rawTags.push(s);
    };

    if (typeof filter === 'string') classify(filter);
    else if (filter instanceof URL) paths.push(filter.pathname);
    else if (Array.isArray(filter)) {
      for (const item of filter) {
        if (item instanceof URL) paths.push(item.pathname);
        else classify(String(item));
      }
    }

    if (options.onRevalidate) {
      await options.onRevalidate({ tags: rawTags, paths, mode });
    }

    if (options.bypassToken && options.deploymentUrl && paths.length > 0) {
      const doFetch = options.fetch ?? globalThis.fetch;
      if (typeof doFetch === 'function') {
        await Promise.all(
          paths.map((p) =>
            doFetch(new URL(p, options.deploymentUrl).toString(), {
              method: 'HEAD',
              headers: {
                'x-prerender-revalidate': options.bypassToken!,
              },
            }).catch(() => {})
          )
        );
      }
    }
  };

  return {
    name: backing.name === 'memory' ? 'vercel-isr' : `vercel-${backing.name}`,
    get: (key) => backing.get(key),
    set: (entry) => backing.set(entry),
    delete: (key) => backing.delete(key),
    getTagVersion: (tag) => backing.getTagVersion(tag),
    getTagVersions: (tags) => backing.getTagVersions(tags),
    async invalidate(filter, invOptions) {
      const mode = invOptions?.mode ?? options.defaultInvalidationMode ?? 'purge';
      const count = await backing.invalidate(filter, invOptions);
      await dispatchVercelPurge(filter, mode);
      return count;
    },
    async invalidateAll(invOptions) {
      const mode = invOptions?.mode ?? options.defaultInvalidationMode ?? 'purge';
      const count = await backing.invalidateAll(invOptions);
      await dispatchVercelPurge(undefined, mode);
      return count;
    },
    clear: backing.clear ? () => backing.clear!() : undefined,
    getStats: backing.getStats ? () => backing.getStats!() : undefined,
  };
}

export interface IsrCoordinator {
  resolveStore(event: RequestEvent): Promise<IsrStore>;
  runSingleflightRevalidation(
    key: string,
    task: () => Promise<void>,
    waitUntil?: (promise: Promise<unknown>) => void
  ): Promise<void> | void;
  readonly options: SeaKitIsrOptions;
}

/**
 * Coordinates singleflight (`stale-while-revalidate`) background regeneration
 * and store resolution per incoming request across Node, Cloudflare, and Vercel.
 */
export function createIsrCoordinator(
  isrOptions: SeaKitIsrOptions | IsrStore = {}
): IsrCoordinator {
  const normalizedOpts: SeaKitIsrOptions =
    'get' in isrOptions && 'invalidate' in isrOptions
      ? { store: isrOptions }
      : isrOptions;

  let defaultStore: IsrStore | null = null;
  const inFlight = new Map<string, Promise<void>>();

  return {
    options: normalizedOpts,

    async resolveStore(event: RequestEvent): Promise<IsrStore> {
      const configured = normalizedOpts.store;
      if (typeof configured === 'function') {
        return configured(event);
      }
      if (configured) {
        return configured;
      }
      if (!defaultStore) {
        defaultStore = createMemoryIsrStore({
          defaultInvalidationMode: normalizedOpts.invalidationMode ?? 'purge',
          now: normalizedOpts.now,
        });
      }
      return defaultStore;
    },

    runSingleflightRevalidation(
      key: string,
      task: () => Promise<void>,
      waitUntil?: (promise: Promise<unknown>) => void
    ): void {
      if (inFlight.has(key)) return;
      const promise = Promise.resolve()
        .then(() => task())
        .catch(() => {
          // Swallow background regeneration failure so stale entry continues serving cleanly
        })
        .finally(() => {
          inFlight.delete(key);
        });
      inFlight.set(key, promise);
      if (typeof waitUntil === 'function') {
        waitUntil(promise);
      }
    },
  };
}
