/**
 * @sea/router/core
 *
 * Dedicated lightweight subpath for lean client-side SPA routing, navigation, loaders, and views.
 * Pruned of server-side HTML hydration generators, AST/manifest scoring, and discovery assertion utilities.
 */

// Error handling
export { SeaRouterError, type RouterErrorCode } from './errors';

// Path & Matching primitives
export {
  BUILTIN_PARAM_MATCHERS,
  applyBasePath,
  buildPath,
  createRouteMatcher,
  parseLocation,
  parseRoutePath,
  type CompiledMatcher,
  type ParsedRoutePattern,
  type RouteMatchResult,
} from './matcher';

// History & Navigation
export {
  captureWindowScroll,
  createBrowserHistory,
  createMemoryHistory,
  restoreWindowScroll,
  type BrowserHistoryOptions,
  type MemoryHistoryOptions,
} from './history';

// Anchor interception
export {
  installAnchorInterceptor,
  shouldInterceptAnchorClick,
  type AnchorInterceptorOptions,
} from './anchor';

// Core Routing Engine & Reactive State
export {
  actionData,
  back,
  createCoreRouterFromManifest,
  createRouter,
  currentRoute,
  forward,
  getActiveRouter,
  go,
  invalidate,
  invalidateAll,
  isNavigating,
  isRevalidating,
  isSubmitting,
  loaderData,
  navigate,
  params,
  prefetch,
  query,
  revalidate,
  routeError,
  runWithRouter,
  setActiveRouter,
  submit,
  useParentData,
  useRouteData,
} from './engine';

// Normalization
export { normalizeBasePath } from './contracts';
export { normalizeRoutes } from './manifest';

// Client Hydration State Reader (for hydrating initial SSR payload in browser)
export {
  DEFAULT_HYDRATION_GLOBAL,
  deserializeHydrationError,
  readHydrationState,
} from './hydration';

// UI Components & Reactive Hooks
export {
  Await,
  Form,
  Link,
  RouterView,
  useActionData,
  useCurrentRoute,
  useIsNavigating,
  useIsRevalidating,
  useIsSubmitting,
  useLoaderData,
  useOptimistic,
  useParams,
  useQuery,
  useRevalidate,
  useRouteError,
  useRouter,
  useSubmit,
} from './components';

// Public Types
export {
  ROUTE_MANIFEST_VERSION,
  type ActionResultEnvelope,
  type ActionResultType,
  type AwaitProps,
  type CompiledRouteRecord,
  type CoreRouterOptions,
  type FormActionArgs,
  type FormActionHandler,
  type FormMethod,
  type FormProps,
  type GuardResult,
  type HistoryAdapter,
  type InvalidateFilter,
  type KnownRoutePath,
  type LazyComponentLoader,
  type LazyRouteModuleLoader,
  type LinkProps,
  type MatchedRoute,
  type NavigateOptions,
  type ParamMatcher,
  type ParamMatcherFn,
  type ResolvedRouteComponents,
  type RouteComponentEntry,
  type RouteDefinition,
  type RouteErrorComponent,
  type RouteErrorEntry,
  type RouteGuard,
  type RouteGuardArgs,
  type RouteGuardRedirect,
  type RouteLoader,
  type RouteLoaderArgs,
  type RouteLocation,
  type RouteManifest,
  type RouteModule,
  type RouteParams,
  type RouteParamsFor,
  type RouteQuery,
  type RouteQueryFor,
  type RouteSegment,
  type RouteSegmentKind,
  type Router,
  type RouterClientHooks,
  type RouterHydrationState,
  type RouterOptions,
  type RouterViewProps,
  type ScrollPosition,
  type ScrollRestorationMode,
  type SeaRouteMap,
  type SerializedRouterError,
  type StandardParamSchemaLike,
  type SubmitOptions,
} from './types';
