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

export interface IsrRouteConfig {
  /** Expiration / revalidation interval in seconds (`0` = always stale / immediate SWR, `false` = never time-expire / tag-only). Defaults to `60`. */
  readonly expiration?: number | false;
  /** Alias for `expiration` in seconds (familiar `revalidate: 60`). */
  readonly revalidate?: number | false;
  /** Optional stale window in seconds beyond `expiration` (`stale-while-revalidate=<N>`). When omitted, stale responses remain servable until invalidated or evicted. */
  readonly staleWhileRevalidate?: number;
  /** Static dependency tags registered for every cached entry of this route alongside runtime `event.depends(...)`. */
  readonly tags?: readonly string[];
  /** Query parameters that vary cache keys (`false` / `[]` = ignore query string, `true` = vary on all params, `string[]` = allowlisted query keys). */
  readonly allowQuery?: boolean | readonly string[];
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

export interface ServerRouteModule {
  readonly load?: ServerLoadFn;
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
  readonly ssr?: boolean;
  readonly csr?: boolean;
  readonly trailingSlash?: 'never' | 'always' | 'ignore';
  readonly entries?: () =>
    | Array<Record<string, string>>
    | Promise<Array<Record<string, string>>>;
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
  readonly streamTimeoutMs?: number;
  readonly onShellReady?: () => void;
  readonly onAllReady?: () => void;
  readonly onTimeout?: () => void;
  /** Server-side Incremental Static Regeneration (`stale-while-revalidate`) and `depends()` / `invalidate()` cache options. */
  readonly isr?: SeaKitIsrOptions | IsrStore | false;
}

export interface PrerenderedPage {
  readonly routePath: string;
  readonly htmlFile: string;
  readonly dataFile?: string;
  readonly status: number;
}

export interface PrerenderErrorInfo {
  readonly status: number;
  readonly path: string;
  readonly referrer?: string;
  readonly message: string;
}

export interface PrerenderConfig {
  readonly enabled?: boolean;
  readonly entries?: readonly string[];
  readonly crawl?: boolean;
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
  readonly prerender: Required<Omit<PrerenderConfig, 'handleHttpError'>> & {
    readonly handleHttpError: NonNullable<PrerenderConfig['handleHttpError']>;
  };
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
  compress?(dir: string): Promise<void>;
}

export interface SeaAdapter {
  readonly name: string;
  adapt(builder: SeaBuilder): void | Promise<void>;
}
