export { SeaRouterError, type RouterErrorCode } from './errors';

export {
  assertValidRouteManifest,
  isRouteManifest,
  normalizeBasePath,
} from './contracts';

export {
  applyBasePath,
  buildPath,
  compareRouteRecords,
  computeRouteScore,
  createRouteMatcher,
  parseLocation,
  parseQueryString,
  parseRoutePath,
  stringifyQuery,
  type CompiledMatcher,
  type ParsedRoutePattern,
  type RouteMatchResult,
} from './matcher';

export {
  captureWindowScroll,
  createBrowserHistory,
  createMemoryHistory,
  getHistoryEntryKey,
  restoreWindowScroll,
  type BrowserHistoryOptions,
  type MemoryHistoryOptions,
} from './history';

export {
  installAnchorInterceptor,
  shouldInterceptAnchorClick,
  type AnchorInterceptorOptions,
} from './anchor';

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
} from './engine';

export {
  DEFAULT_HYDRATION_GLOBAL,
  createHydrationScriptTag,
  deserializeHydrationError,
  readHydrationState,
  serializeHydrationState,
  serializeRouterError,
} from './hydration';

export { normalizeRoutes } from './manifest';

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
  type RouterHydrationState,
  type RouterOptions,
  type RouterViewProps,
  type ScrollPosition,
  type ScrollRestorationMode,
  type SeaRouteMap,
  type SerializedRouterError,
  type SubmitOptions,
} from './types';


