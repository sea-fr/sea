import type { SeaComponent } from '@sea/types';

export const ROUTE_MANIFEST_VERSION = 1 as const;

export type RouteSegmentKind = 'static' | 'dynamic' | 'catch-all';

export interface RouteSegment {
  readonly raw: string;
  readonly kind: RouteSegmentKind;
  readonly name?: string;
  readonly matcher?: string;
}

export type ParamMatcherFn = (value: string) => boolean;

export interface StandardParamSchemaLike {
  readonly '~standard': {
    readonly validate: (
      value: unknown
    ) =>
      | { readonly issues?: readonly unknown[] }
      | Promise<{ readonly issues?: readonly unknown[] }>;
  };
}

export type ParamMatcher =
  | ParamMatcherFn
  | RegExp
  | StandardParamSchemaLike
  | { readonly match: ParamMatcherFn | RegExp | StandardParamSchemaLike };

export interface RouterClientHooks {
  readonly init?: () => void | Promise<void>;
  readonly handleError?: (input: {
    error: unknown;
    status: number;
    message: string;
    url?: URL;
    routeId?: string | null;
  }) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>;
  readonly handleFetch?: (input: {
    request: Request;
    fetch: typeof fetch;
  }) => Response | Promise<Response>;
}

export type RouteParams = Record<string, string>;
export type RouteQuery = Record<string, string | string[]>;

export interface RouteLocation {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly fullPath: string;
  readonly query: RouteQuery;
}

export interface RouteLoaderArgs<
  TParams extends RouteParams = RouteParams,
  TQuery extends RouteQuery = RouteQuery,
> {
  readonly params: TParams;
  readonly query: TQuery;
  readonly url: URL;
  readonly signal: AbortSignal;
  readonly routeId: string;
  readonly depends?: (tagOrUrl: string | URL) => void;
  readonly parent?: () => Promise<Record<string, unknown>>;
}

export type InvalidateFilter =
  | string
  | URL
  | RegExp
  | ((tagOrUrl: string) => boolean)
  | Array<string | URL>;


export type RouteLoader<
  TData = unknown,
  TParams extends RouteParams = RouteParams,
  TQuery extends RouteQuery = RouteQuery,
> = (args: RouteLoaderArgs<TParams, TQuery>) => TData | Promise<TData>;

export interface RouteGuardRedirect {
  readonly path: string;
  readonly replace?: boolean;
}

export type GuardResult = boolean | void | string | RouteGuardRedirect;

export interface RouteGuardArgs {
  readonly to: MatchedRoute;
  readonly from: MatchedRoute | null;
  readonly signal: AbortSignal;
}

export type RouteGuard = (args: RouteGuardArgs) => GuardResult | Promise<GuardResult>;

export type RouteErrorComponent = SeaComponent<{
  error: unknown;
  reset: () => void;
}>;

export interface RouteModule<TData = unknown> {
  readonly default: SeaComponent<Record<string, unknown>>;
  readonly loader?: RouteLoader<TData>;
  readonly guard?: RouteGuard;
  readonly meta?: Record<string, unknown>;
}

export type LazyRouteModuleLoader<TData = unknown> = () => Promise<RouteModule<TData>>;

export type LazyComponentLoader = () => Promise<{
  readonly default: SeaComponent<Record<string, unknown>>;
}>;

export interface RouteDefinition<
  TMeta extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id?: string;
  readonly path?: string;
  readonly index?: boolean;
  readonly component?: SeaComponent<Record<string, unknown>>;
  readonly lazy?: LazyRouteModuleLoader | LazyComponentLoader;
  readonly layout?: SeaComponent<Record<string, unknown>>;
  readonly lazyLayout?: LazyComponentLoader;
  readonly error?: RouteErrorComponent;
  readonly lazyError?: () => Promise<{ readonly default: RouteErrorComponent }>;
  readonly loader?: RouteLoader;
  readonly guard?: RouteGuard;
  readonly meta?: TMeta;
  readonly children?: readonly RouteDefinition[];
}

export type RouteComponentEntry =
  | {
      readonly kind: 'sync';
      readonly id: string;
      readonly component: SeaComponent<Record<string, unknown>>;
      readonly sourceFile?: string;
    }
  | {
      readonly kind: 'lazy';
      readonly id: string;
      readonly load: LazyComponentLoader | LazyRouteModuleLoader;
      readonly sourceFile?: string;
    };

export type RouteErrorEntry =
  | {
      readonly kind: 'sync';
      readonly id: string;
      readonly component: RouteErrorComponent;
      readonly sourceFile?: string;
    }
  | {
      readonly kind: 'lazy';
      readonly id: string;
      readonly load: () => Promise<{ readonly default: RouteErrorComponent }>;
      readonly sourceFile?: string;
    };

export interface CompiledRouteRecord {
  readonly id: string;
  readonly fullPath: string;
  readonly segments: readonly RouteSegment[];
  readonly score: number;
  readonly isIndex: boolean;
  readonly isCatchAll: boolean;
  readonly isNotFound: boolean;
  readonly layoutChain: readonly RouteComponentEntry[];
  readonly guardChain: readonly RouteGuard[];
  readonly errorBoundary?: RouteErrorEntry;
  readonly component?: RouteComponentEntry;
  readonly loader?: RouteLoader;
  readonly hasServerLoader?: boolean;
  readonly meta: Readonly<Record<string, unknown>>;
}

export interface RouteManifest {
  readonly version: typeof ROUTE_MANIFEST_VERSION;
  readonly base: string;
  readonly preSorted?: boolean;
  readonly routes: readonly CompiledRouteRecord[];
  readonly notFound?: CompiledRouteRecord;
  readonly paramMatchers?: Readonly<Record<string, ParamMatcher>>;
}

export interface MatchedRoute<
  TParams extends RouteParams = RouteParams,
  TData = unknown,
> {
  readonly route: CompiledRouteRecord;
  readonly location: RouteLocation;
  readonly params: TParams;
  readonly query: RouteQuery;
  readonly meta: Readonly<Record<string, unknown>>;
  readonly data: TData;
  readonly isNotFound: boolean;
  readonly resolved?: ResolvedRouteComponents;
}

export interface ResolvedRouteComponents {
  readonly layouts: readonly SeaComponent<Record<string, unknown>>[];
  readonly component?: SeaComponent<Record<string, unknown>>;
  readonly errorBoundary?: RouteErrorComponent;
}

export interface SerializedRouterError {
  readonly message: string;
  readonly name?: string;
  readonly code?: string;
  readonly status?: number;
  readonly stack?: string;
  readonly componentName?: string;
  readonly sourceFile?: string;
}

export interface RouterHydrationState {
  readonly url: string;
  readonly routeId: string;
  readonly data?: unknown;
  readonly error?: SerializedRouterError | null;
}

export interface ScrollPosition {
  readonly x: number;
  readonly y: number;
}

export type ScrollBehaviorMode = 'auto' | 'smooth' | 'instant';

export interface ScrollOffset {
  readonly top?: number;
  readonly left?: number;
}

export interface ScrollRestoreOptions {
  readonly behavior?: ScrollBehaviorMode;
  readonly offset?: number | ScrollOffset;
}

export type ScrollRestorationMode = 'auto' | 'per-route' | 'manual' | 'none';

export interface HistoryAdapter {
  readonly currentLocation: () => RouteLocation;
  push(fullPath: string, state?: unknown): void;
  replace(fullPath: string, state?: unknown): void;
  go(delta: number): void;
  listen(listener: (location: RouteLocation, state: unknown) => void): () => void;
}

/**
 * Module augmentation target populated by build-time route type generation (.sea/routes.d.ts).
 * Keys are route path patterns (e.g., '/users/:id') mapped to `{ params, query? }`.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SeaRouteMap {}

export type KnownRoutePath = keyof SeaRouteMap extends never
  ? string
  : Extract<keyof SeaRouteMap, string>;

export type RouteParamsFor<P extends string> = P extends keyof SeaRouteMap
  ? SeaRouteMap[P] extends { params: infer TParams extends RouteParams }
    ? TParams
    : RouteParams
  : RouteParams;

export type RouteQueryFor<P extends string> = P extends keyof SeaRouteMap
  ? SeaRouteMap[P] extends { query: infer TQuery extends RouteQuery }
    ? TQuery
    : RouteQuery
  : RouteQuery;

export interface NavigateOptions<P extends string = string> {
  readonly replace?: boolean;
  readonly params?: RouteParamsFor<P>;
  readonly query?: Record<string, string | number | boolean | null | undefined>;
  readonly hash?: string;
  readonly state?: unknown;
  readonly scroll?: ScrollPosition | boolean;
  readonly scrollBehavior?: ScrollBehaviorMode;
  readonly revalidate?: boolean;
  readonly viewTransition?: boolean;
}

export interface RouterOptions {
  readonly routes?: readonly RouteDefinition[];
  readonly manifest?: RouteManifest;
  readonly base?: string;
  readonly history?: HistoryAdapter;
  readonly scrollRestoration?: ScrollRestorationMode;
  readonly scrollBehavior?: ScrollBehaviorMode;
  readonly hashScrollBehavior?: ScrollBehaviorMode;
  readonly scrollOffset?: number | ScrollOffset;
  readonly persistScroll?: boolean;
  readonly initialUrl?: string;
  readonly initialData?: unknown;
  readonly initialActionData?: unknown;
  readonly initialError?: unknown;
  readonly hydrationState?: RouterHydrationState;
  readonly notFoundComponent?: SeaComponent<Record<string, unknown>>;
  readonly interceptLinks?: boolean;
  readonly window?: Window;
  readonly setAsActive?: boolean;
  readonly viewTransition?: boolean;
  readonly ssr?: boolean;
  readonly hooks?: RouterClientHooks;
}

export interface CoreRouterOptions {
  readonly ssr?: boolean;
  readonly base?: string;
  readonly history?: HistoryAdapter;
  readonly scrollRestoration?: ScrollRestorationMode;
  readonly scrollBehavior?: ScrollBehaviorMode;
  readonly hashScrollBehavior?: ScrollBehaviorMode;
  readonly scrollOffset?: number | ScrollOffset;
  readonly persistScroll?: boolean;
  readonly initialUrl?: string;
  readonly initialData?: unknown;
  readonly initialActionData?: unknown;
  readonly initialError?: unknown;
  readonly hydrationState?: RouterHydrationState;
  readonly interceptLinks?: boolean;
  readonly window?: Window;
  readonly setAsActive?: boolean;
  readonly viewTransition?: boolean;
  readonly hooks?: RouterClientHooks;
}

export interface Router {
  readonly manifest: RouteManifest;
  readonly base: string;
  readonly history: HistoryAdapter;
  readonly currentRoute: () => MatchedRoute;
  readonly isNavigating: () => boolean;
  readonly isSubmitting: () => boolean;
  readonly isRevalidating: () => boolean;
  readonly actionData: () => unknown;
  readonly error: () => unknown;
  getResolvedComponents(route: CompiledRouteRecord): ResolvedRouteComponents;
  navigate<P extends KnownRoutePath>(
    to: P | (string & {}),
    options?: NavigateOptions<P>
  ): Promise<boolean>;
  back(): void;
  forward(): void;
  go(delta: number): void;
  prefetch<P extends KnownRoutePath>(
    to: P | (string & {}),
    options?: NavigateOptions<P>
  ): Promise<void>;
  isReady(): Promise<void>;
  revalidate(): Promise<boolean>;
  invalidate(filter?: InvalidateFilter): Promise<boolean>;
  invalidateAll(): Promise<boolean>;
  submit(target: HTMLFormElement | FormData, options?: SubmitOptions): Promise<unknown>;
  getScrollPosition(pathOrRoute?: string): ScrollPosition | undefined;
  saveScrollPosition(pathOrRoute?: string): ScrollPosition | undefined;
  clearScrollPositions(): void;
  updateManifest(manifest: RouteManifest): void;
  dispose(): void;
}

export interface RouterViewProps {
  readonly router?: Router;
  readonly fallback?: SeaComponent<Record<string, unknown>>;
}

export interface LinkProps {
  readonly href?: string;
  readonly to?: string;
  readonly params?: RouteParams;
  readonly query?: Record<string, string | number | boolean | null | undefined>;
  readonly hash?: string;
  readonly replace?: boolean;
  readonly class?: string;
  readonly activeClass?: string;
  readonly exactActiveClass?: string;
  readonly ariaCurrent?: 'page' | 'step' | 'location' | 'date' | 'time' | 'true' | 'false';
  readonly prefetch?: 'mount' | 'hover' | false;
  readonly viewTransition?: boolean;
  readonly target?: string;
  readonly rel?: string;
  readonly download?: string;
  readonly title?: string;
  readonly id?: string;
  readonly style?: string;
  readonly scroll?: ScrollPosition | boolean;
  readonly scrollBehavior?: ScrollBehaviorMode;
  readonly [key: string]: unknown;
}

export type FormMethod =
  | 'get'
  | 'post'
  | 'put'
  | 'patch'
  | 'delete'
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE';

export interface FormActionArgs {
  readonly formData: FormData;
  readonly url: URL;
  readonly signal: AbortSignal;
}

export type FormActionHandler<T = unknown> = (args: FormActionArgs) => T | Promise<T>;

export interface SubmitOptions {
  readonly action?: string;
  readonly method?: FormMethod;
  readonly replace?: boolean;
  readonly revalidate?: boolean;
  readonly onAction?: FormActionHandler;
  readonly resetOnSuccess?: boolean;
  readonly signal?: AbortSignal;
  readonly invalidate?: InvalidateFilter;
  readonly optimistic?: (currentData: unknown, formData: FormData) => unknown;
}

export interface FormProps {
  readonly action?: string;
  readonly method?: FormMethod;
  readonly replace?: boolean;
  readonly revalidate?: boolean;
  readonly onAction?: FormActionHandler;
  readonly onSubmit?: (e: Event, formData: FormData) => boolean | void | Promise<unknown>;
  readonly resetOnSuccess?: boolean;
  readonly invalidate?: InvalidateFilter;
  readonly optimistic?: (currentData: unknown, formData: FormData) => unknown;
  readonly class?: string;
  readonly id?: string;
  readonly style?: string;
  readonly target?: string;
  readonly encType?: string;
  readonly children?: unknown;
  readonly [key: string]: unknown;
}

export interface AwaitProps<T = unknown> {
  readonly resolve: T | Promise<T>;
  readonly then?: (value: T) => unknown;
  readonly pending?: () => unknown;
  readonly catch?: (err: unknown) => unknown;
}

export type ActionResultType = 'success' | 'failure' | 'redirect' | 'error';

export interface ActionResultEnvelope {
  readonly __seaAction: true;
  readonly type: ActionResultType;
  readonly status: number;
  readonly data?: unknown;
  readonly location?: string;
  readonly error?: { readonly message: string; readonly [key: string]: unknown };
}

