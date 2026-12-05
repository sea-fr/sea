import {
  createRouter,
  type MatchedRoute,
  type RouteDefinition,
  type RouteManifest,
  type Router,
  type RouterOptions,
} from '@sea/router';
import { registerTestCleanup } from './env';

export interface MockRouterOptions {
  readonly routes?: readonly RouteDefinition[];
  readonly manifest?: RouteManifest;
  readonly initialUrl?: string;
  readonly base?: string;
  readonly initialActionData?: unknown;
  readonly notFoundComponent?: RouterOptions['notFoundComponent'];
}

export interface MockRouterResult {
  readonly router: Router;
  navigate(to: string, opts?: { replace?: boolean }): Promise<boolean>;
  currentRoute(): MatchedRoute;
  data<T = unknown>(): T;
  params<T extends Record<string, string> = Record<string, string>>(): T;
  error(): unknown;
  cleanup(): void;
}

/**
 * Creates an isolated in-memory Sea Router instance, awaits initial loader resolution,
 * and registers automatic cleanup with `afterEach(cleanup)`.
 */
export async function mockRouter(
  options: MockRouterOptions
): Promise<MockRouterResult> {
  const router = createRouter({
    routes: options.routes,
    manifest: options.manifest,
    base: options.base ?? '/',
    initialUrl: options.initialUrl ?? '/',
    initialActionData: options.initialActionData,
    notFoundComponent: options.notFoundComponent,
    setAsActive: true,
    interceptLinks: false,
    scrollRestoration: 'none',
    ssr: false,
  });

  await router.isReady();

  const dispose = (): void => {
    router.dispose();
  };
  const unregister = registerTestCleanup(dispose);

  return {
    router,
    navigate(to: string, opts?: { replace?: boolean }): Promise<boolean> {
      return router.navigate(to, opts);
    },
    currentRoute(): MatchedRoute {
      return router.currentRoute();
    },
    data<T = unknown>(): T {
      return router.currentRoute().data as T;
    },
    params<T extends Record<string, string> = Record<string, string>>(): T {
      return router.currentRoute().params as T;
    },
    error(): unknown {
      return router.error();
    },
    cleanup(): void {
      unregister();
      dispose();
    },
  };
}
