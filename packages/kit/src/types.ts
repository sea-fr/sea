import type { StreamTimeoutBehavior } from '@sea/server';
import type {
  ActionFailure,
  IsrInvalidationMode,
  RequestEvent,
  ServerHooks,
  ServerInvalidateOptions,
  ServerInvalidateTarget,
  ServerLoadEvent,
  ServerLoadFn,
} from '@sea/server/kit';
import type {
  CompiledRouteRecord,
  ParamMatcher,
  RouteSegment,
} from '@sea/router';

export type PrerenderOption = boolean | 'auto';

export type { ServerLoadEvent, ServerLoadFn };

export type ServerActionFn<T = unknown> = (
  event: RequestEvent
) => T | ActionFailure<unknown> | Promise<T | ActionFailure<unknown>>;

export type Action<T = unknown> = ServerActionFn<T>;
export type Actions = Record<string, ServerActionFn>;

export type RequestHandlerFn = (
  event: RequestEvent
) => Response | Promise<Response>;

export type IsrCacheStatus = 'HIT' | 'MISS' | 'STALE' | 'BYPASS';

export interface RouteCacheConfig {
  /** Visibility scope: `'public'` (CDN + browser), `'private'` (browser only), or `'no-store'` (disable caching). */
  readonly scope?: 'public' | 'private' | 'no-store';
  /** Browser `max-age` in seconds. */
  readonly maxAge?: number;
  /** Shared proxy / CDN `s-maxage` in seconds. */
  readonly sMaxAge?: number;
  /** `stale-while-revalidate` window in seconds. */
  readonly staleWhileRevalidate?: number;
  /** `stale-if-error` window in seconds. */
  readonly staleIfError?: number;
  /** Emit `must-revalidate` directive. */
  readonly mustRevalidate?: boolean;
  /** Emit `immutable` directive. */
  readonly immutable?: boolean;
  /** Additional `Vary` header name(s) (e.g. `['Accept-Language', 'Accept-Encoding']`). */
  readonly vary?: string | readonly string[];
  /** Automatically compute weak `ETag` & respond `304 Not Modified` on matching `If-None-Match` GET/HEAD requests. Defaults to `true` when route caching is configured. */
  readonly etag?: boolean;
}

export type CacheControlOption = boolean | number | string | RouteCacheConfig;

export interface IsrRouteConfig {
  /** Expiration / revalidation interval in seconds (`0` = always stale / immediate SWR, `false` = never time-expire / tag-only). Defaults to `60`. */
  readonly expiration?: number | false;
  /** Alias for `expiration` in seconds (familiar `revalidate: 60`). */
  readonly revalidate?: number | false;
  /** Optional stale window in seconds beyond `expiration` (`stale-while-revalidate=<N>`). When omitted, stale responses remain servable until invalidated or evicted. */
  readonly staleWhileRevalidate?: number;
  /** Optional `stale-if-error=<N>` directive emitted in `Cache-Control`. */
  readonly staleIfError?: number;
  /** Static dependency tags registered for every cached entry of this route alongside runtime `event.depends(...)`. */
  readonly tags?: readonly string[];
  /** Query parameters that vary cache keys (`false` / `[]` = ignore query string, `true` = vary on all params, `string[]` = allowlisted query keys). */
  readonly allowQuery?: boolean | readonly string[];
  /** Request headers included in ISR cache key isolation (e.g. `['accept-language', 'x-tenant']`). */
  readonly varyHeaders?: readonly string[];
  /** Optional bypass secret token allowing on-demand cache regeneration (`x-sea-isr-bypass` / `x-prerender-revalidate`). */
  readonly bypassToken?: string;
}

export type IsrOption = boolean | number | IsrRouteConfig;

export interface IsrCacheEntry {
  readonly key: string;
  readonly body: string;
  readonly status: number;
  readonly headers: ReadonlyArray<readonly [string, string]>;
  readonly tags: readonly string[];
  readonly tagVersions: Readonly<Record<string, number>>;
  readonly createdAt: number;
  readonly staleAt: number | null;
  readonly expireAt: number | null;
  readonly invalidatedMode?: IsrInvalidationMode;
  readonly etag?: string;
}

export interface IsrLookupResult {
  readonly state: 'fresh' | 'stale';
  readonly entry: IsrCacheEntry;
}

export interface IsrStoreStats {
  readonly entries: number;
  readonly tags: number;
  readonly backend: string;
}

export interface IsrStore {
  readonly name: string;
  get(key: string): Promise<IsrLookupResult | null>;
  set(entry: IsrCacheEntry): Promise<void>;
  delete(key: string): Promise<boolean>;
  getTagVersion(tag: string): Promise<number>;
  getTagVersions(tags: readonly string[]): Promise<Record<string, number>>;
  invalidate(
    filter?: ServerInvalidateTarget,
    options?: ServerInvalidateOptions
  ): Promise<number>;
  invalidateAll(options?: ServerInvalidateOptions): Promise<number>;
  clear?(): Promise<void>;
  getStats?(): IsrStoreStats | Promise<IsrStoreStats>;
}

export interface SeaKitIsrOptions {
  /** Whether ISR is enabled. Defaults to `true`. */
  readonly enabled?: boolean;
  /** Storage backend or per-request resolver (Node FS/Memory, Cloudflare KV/Cache, Vercel). */
  readonly store?: IsrStore | ((event: RequestEvent) => IsrStore | Promise<IsrStore>);
  /** Default expiration in seconds when route sets `isr: true` without specifying expiration. Defaults to `60`. */
  readonly defaultExpiration?: number | false;
  /** Default stale-while-revalidate window in seconds emitted in `Cache-Control`. Defaults to `86400`. */
  readonly defaultStaleWhileRevalidate?: number;
  /** Default invalidation mode when `invalidate()` is called (`'purge'` clears immediately for next request; `'swr'` serves stale once while revalidating). Defaults to `'purge'`. */
  readonly invalidationMode?: IsrInvalidationMode;
  /** Optional bypass secret token (`SEA_REVALIDATE_TOKEN`) for on-demand revalidation webhooks and bypass headers. */
  readonly bypassToken?: string;
  /** Path for on-demand revalidation webhook endpoint. Defaults to `'/_sea/revalidate'`. Set to `false` to disable. */
  readonly revalidateEndpoint?: string | false;
  /** Optional adapter-specific response headers hook (e.g. Cloudflare `Cache-Tag`, Vercel `X-Vercel-Cache-Tags`). */
  readonly formatHeaders?: (
    headers: Headers,
    info: {
      readonly status: IsrCacheStatus;
      readonly tags: readonly string[];
      readonly expiration: number | false;
      readonly staleWhileRevalidate: number;
    }
  ) => void;
  /** Optional clock override for deterministic ISR expiration tests. */
  readonly now?: () => number;
}

export type PrerenderFormat = 'html' | 'md' | 'markdown';

export type PrerenderParamValue = string | readonly string[];

export type PrerenderEntrySeed =
  | string
  | Readonly<Record<string, PrerenderParamValue>>;

export type PrerenderRouteEntriesInput =
  | readonly PrerenderEntrySeed[]
  | (() =>
      | readonly PrerenderEntrySeed[]
      | Promise<readonly PrerenderEntrySeed[]>);

export type PrerenderEntriesOption =
  | readonly (
      | string
      | (() => string | readonly string[] | Promise<string | readonly string[]>)
    )[]
  | (() =>
      | readonly PrerenderEntrySeed[]
      | Promise<readonly PrerenderEntrySeed[]>)
  | Readonly<Record<string, PrerenderRouteEntriesInput>>;

export interface MarkdownRenderContext {
  readonly event: RequestEvent;
  readonly params: Readonly<Record<string, string>>;
  readonly url: URL;
  readonly routePath: string;
  readonly title?: string;
  readonly data?: Readonly<Record<string, unknown>>;
  readonly html: string;
}

export interface MarkdownTransformContext {
  readonly html: string;
  readonly routePath: string;
  readonly title?: string;
  readonly data?: Readonly<Record<string, unknown>>;
  readonly params: Readonly<Record<string, string>>;
  readonly url: URL;
}

export interface PrerenderMarkdownOptions {
  /** Include YAML frontmatter (`title`, `description`, `url`, `canonical`) at top of generated `.md`. Defaults to `true`. */
  readonly frontmatter?: boolean;
  /** Target root element/selector when extracting main page content (e.g. `'main'`, `'article'`, `'.docs'`, `'#content'`, `'body'`). Defaults to `'main'`. */
  readonly mainSelector?: string;
  /** HTML tag names stripped before Markdown conversion. Defaults to `['script', 'style', 'noscript', 'template', 'svg', 'nav', 'footer']`. */
  readonly stripTags?: readonly string[];
  /** Optional site base URL used for canonical/frontmatter URLs. */
  readonly baseUrl?: string;
  /** Optional custom Markdown renderer or post-processor hook. */
  readonly transform?: (ctx: MarkdownTransformContext) => string | Promise<string>;
}

export interface ContentNegotiationConfig {
  /** Enable built-in content negotiation (`Accept: text/markdown` & `*.md` companion routes). Defaults to `true` when object is passed. */
  readonly enabled?: boolean;
  /** Supported response formats (`'html'`, `'md'`). Defaults to `['html', 'md']` when enabled. */
  readonly formats?: readonly PrerenderFormat[];
  /** Serve Markdown when URL ends with `.md` (e.g. `/docs/intro.md`, `/index.md`). Defaults to `true`. */
  readonly dotMdExtension?: boolean;
  /** Serve Markdown when `Accept` header prefers `text/markdown` over `text/html`. Defaults to `true`. */
  readonly acceptHeader?: boolean;
  /** Emit `<link rel="alternate" type="text/markdown" href="...">` in HTML `<head>` plus `Vary: Accept` header. Defaults to `true`. */
  readonly alternateLink?: boolean;
  /** Emit companion `.md` files during `prerenderSite` / `sea build`. Defaults to `true` when markdown is enabled. */
  readonly prerenderMarkdown?: boolean;
  /** HTML-to-Markdown conversion and frontmatter options. */
  readonly markdown?: boolean | PrerenderMarkdownOptions;
}

export interface NormalizedContentNegotiationConfig {
  readonly enabled: boolean;
  readonly formats: readonly ('html' | 'md')[];
  readonly markdownEnabled: boolean;
  readonly dotMdExtension: boolean;
  readonly acceptHeader: boolean;
  readonly alternateLink: boolean;
  readonly prerenderMarkdown: boolean;
  readonly markdown: {
    readonly frontmatter: boolean;
    readonly mainSelector: string;
    readonly stripTags: readonly string[];
    readonly baseUrl?: string;
    readonly transform?: (ctx: MarkdownTransformContext) => string | Promise<string>;
  };
}

export interface StreamRouteConfig {
  readonly enabled?: boolean;
  readonly timeoutMs?: number;
  readonly timeoutBehavior?: StreamTimeoutBehavior;
  readonly hydration?: 'full' | 'selective';
}

export interface ServerRouteModule {
  readonly load?: ServerLoadFn;
  /** @deprecated Use `load` instead for Sea 1.0 compatibility; `loader` will be removed in 2.0.0. */
  readonly loader?: ServerLoadFn;
  readonly actions?: Record<string, ServerActionFn>;
  readonly GET?: RequestHandlerFn;
  readonly POST?: RequestHandlerFn;
  readonly PUT?: RequestHandlerFn;
  readonly PATCH?: RequestHandlerFn;
  readonly DELETE?: RequestHandlerFn;
  readonly OPTIONS?: RequestHandlerFn;
  readonly HEAD?: RequestHandlerFn;
  readonly fallback?: RequestHandlerFn;
  readonly prerender?: PrerenderOption;
  readonly isr?: IsrOption;
  readonly revalidate?: number | false;
  readonly cache?: CacheControlOption;
  /** @deprecated Use `cache` instead for Sea 1.0 compatibility; `cacheControl` will be removed in 2.0.0. */
  readonly cacheControl?: CacheControlOption;
  readonly ssr?: boolean;
  readonly csr?: boolean;
  readonly stream?: boolean | StreamRouteConfig;
  readonly hydration?: 'full' | 'selective';
  readonly trailingSlash?: 'never' | 'always' | 'ignore';
  readonly entries?: () =>
    | readonly PrerenderEntrySeed[]
    | Promise<readonly PrerenderEntrySeed[]>;
  readonly markdown?:
    | string
    | ((ctx: MarkdownRenderContext) => string | Promise<string>);
}

export interface ServerManifestLayoutServerEntry {
  readonly id: string;
  readonly load: () => Promise<ServerRouteModule>;
}

export interface ServerManifestRoute extends CompiledRouteRecord {
  readonly layoutServerChain?: readonly ServerManifestLayoutServerEntry[];
  readonly loadServer?: () => Promise<ServerRouteModule>;
}

export interface ServerManifestEndpoint {
  readonly id: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isCatchAll: boolean;
  readonly kind: 'endpoint' | 'server-only';
  readonly load: () => Promise<ServerRouteModule>;
}

export interface ServerManifest {
  readonly version: number;
  readonly base: string;
  readonly routes: readonly ServerManifestRoute[];
  readonly endpoints: readonly ServerManifestEndpoint[];
  readonly notFound?: CompiledRouteRecord;
  readonly paramMatchers?: Readonly<Record<string, ParamMatcher>>;
  readonly loadHooksServer?: () => Promise<ServerHooks>;
}

export interface SeaKitHandlerOptions {
  /** Base template HTML or script tags to inject into rendered SSR documents. */
  readonly clientScript?: string;
  readonly clientStylesheets?: readonly string[];
  readonly title?: string;
  readonly lang?: string;
  readonly head?: string;
  readonly rootId?: string;
  readonly csrfCheckOrigin?: boolean;
  readonly hooks?: ServerHooks;
  readonly nonce?: string;
  /** Enable progressive HTML streaming (defaults to `true`). Set `false` or export `stream = false` per-route to buffer HTML. */
  readonly streaming?: boolean;
  readonly streamTimeoutMs?: number;
  readonly streamTimeoutBehavior?: StreamTimeoutBehavior;
  /** Hydration mode: `'full'` (default) or `'selective'` (islands-first partial hydration on large pages). */
  readonly hydration?: 'full' | 'selective';
  /** Optional map from island name to module script URL for `<link rel="modulepreload">` hints. */
  readonly islandScripts?: Readonly<Record<string, string>>;
  readonly onShellReady?: () => void;
  readonly onAllReady?: () => void;
  readonly onTimeout?: () => void;
  /** Server-side Incremental Static Regeneration (`stale-while-revalidate`) and `depends()` / `invalidate()` cache options. */
  readonly isr?: SeaKitIsrOptions | IsrStore | false;
  /** Default HTTP per-route cache policy (`Cache-Control` + automatic `ETag` / `304`) applied to GET/HEAD routes unless overridden per route. */
  readonly defaultCache?: CacheControlOption;
  /** Enable weak `ETag` & `304 Not Modified` conditional responses on buffered/ISR GET/HEAD routes globally. Defaults to `true` for cached/ISR routes. */
  readonly etag?: boolean;
  /** Built-in Content Negotiation & dual HTML + Markdown (`.md`) output configuration. */
  readonly contentNegotiation?: ContentNegotiationConfig | boolean;
}

export interface PrerenderedPage {
  readonly routePath: string;
  readonly routeId?: string;
  readonly htmlFile: string;
  readonly dataFile?: string;
  readonly markdownFile?: string;
  readonly status: number;
}

export interface PrerenderErrorInfo {
  readonly status: number;
  readonly path: string;
  readonly referrer?: string;
  readonly message: string;
}

export type TrailingSlashMode = 'always' | 'never' | 'ignore';

export interface PrerenderConfig {
  readonly enabled?: boolean;
  readonly entries?: PrerenderEntriesOption;
  readonly crawl?: boolean;
  /** Prerender all static routes by default even without explicit `export const prerender = true` (equivalent to `entries: ['*']`). */
  readonly default?: boolean;
  /** Output file layout for prerendered pages: `'always'` / `'ignore'` writes `<route>/index.html`; `'never'` writes `<route>.html`. */
  readonly trailingSlash?: TrailingSlashMode;
  /** Automatically emit `404.html` when `manifest.notFound` (`404.sea`) is present. Defaults to `true`. */
  readonly emitNotFound?: boolean;
  /** Output formats to emit during prerendering (e.g. `['html', 'md']`). Defaults to `['html']`. */
  readonly formats?: readonly PrerenderFormat[];
  /** Shorthand to enable dual HTML + Markdown `.md` output during prerendering. */
  readonly markdown?: boolean | PrerenderMarkdownOptions;
  readonly handleHttpError?:
    | 'fail'
    | 'warn'
    | 'ignore'
    | ((details: PrerenderErrorInfo) => void);
}

export interface SeaEnvConfig {
  readonly dir?: string;
  readonly publicPrefix?: string;
  readonly privatePrefix?: string;
}

export interface SeaKitConfig {
  readonly adapter?: SeaAdapter;
  readonly outDir?: string;
  readonly pagesDir?: string;
  readonly base?: string;
  readonly env?: SeaEnvConfig;
  readonly prerender?: PrerenderConfig;
  readonly contentNegotiation?: ContentNegotiationConfig | boolean;
  readonly csrf?: {
    readonly checkOrigin?: boolean;
  };
}

export interface SeaConfig {
  readonly kit?: SeaKitConfig;
}

export interface ResolvedSeaConfig {
  readonly root: string;
  readonly outDir: string;
  readonly pagesDir: string;
  readonly base: string;
  readonly env: Required<SeaEnvConfig>;
  readonly prerender: {
    readonly enabled: boolean;
    readonly entries: PrerenderEntriesOption;
    readonly crawl: boolean;
    readonly default?: boolean;
    readonly trailingSlash?: TrailingSlashMode;
    readonly emitNotFound?: boolean;
    readonly formats?: readonly PrerenderFormat[];
    readonly markdown?: boolean | PrerenderMarkdownOptions;
    readonly handleHttpError: NonNullable<PrerenderConfig['handleHttpError']>;
  };
  readonly contentNegotiation?: NormalizedContentNegotiationConfig;
  readonly csrf: {
    readonly checkOrigin: boolean;
  };
  readonly adapter: SeaAdapter;
}

export interface BuilderLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export interface SeaBuilder {
  readonly config: ResolvedSeaConfig;
  readonly manifest: ServerManifest;
  readonly prerendered: readonly PrerenderedPage[];
  readonly clientDir: string;
  readonly serverDir: string;
  readonly prerenderedDir: string;
  readonly log: BuilderLogger;
  mkdirp(dir: string): void;
  rimraf(dir: string): void;
  copy(from: string, to: string, opts?: { filter?: (basename: string) => boolean }): string[];
  writeClient(destDir: string): string[];
  writeServer(destDir: string): string[];
  writePrerendered(destDir: string): string[];
  writeFile(destFile: string, content: string): string;
  getBuildDirectory(name: string): string;
  compress?(
    dir: string,
    opts?: {
      readonly gzip?: boolean;
      readonly brotli?: boolean;
      readonly minBytes?: number;
      readonly extensions?: readonly string[];
    }
  ): Promise<void>;
}

export interface SeaAdapter {
  readonly name: string;
  adapt(builder: SeaBuilder): void | Promise<void>;
}
