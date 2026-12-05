import { createRoot, effect, flushSync } from '@sea/reactivity';
import {
  createRouteMatcher,
  createRouter,
  normalizeRoutes,
  params,
  type RouteDefinition,
} from '@sea/router';
import { resolveRouteRequest } from '@sea/router/server';
import type { SeaComponent } from '@sea/types';
import { runBenchmark, type BenchmarkMetric } from './harness.ts';

function buildBenchmarkRoutes(): RouteDefinition[] {
  const noopComp: SeaComponent = () => document.createElement('div');
  const routes: RouteDefinition[] = [
    { path: '/', component: noopComp },
    { path: '/about', component: noopComp },
  ];

  // 180 static routes across 6 sections
  for (let s = 0; s < 6; s++) {
    for (let p = 0; p < 30; p++) {
      routes.push({
        path: `/section-${s}/page-${p}`,
        component: noopComp,
      });
    }
  }

  // Dynamic, nested, and catch-all routes
  routes.push(
    { path: '/users/:id', component: noopComp },
    { path: '/users/:id/posts/:postId', component: noopComp },
    { path: '/orgs/:org/teams/:team/members/:memberId', component: noopComp },
    { path: '/docs/*slug', component: noopComp }
  );

  return routes;
}

export async function runRouterBenchmarks(): Promise<BenchmarkMetric[]> {
  const routes = buildBenchmarkRoutes();
  const manifest = normalizeRoutes(routes);
  const matcher = createRouteMatcher(manifest);

  const metrics: BenchmarkMetric[] = [];

  // 1. Static O(1) Lookup across 200 routes (10,000 matches)
  const staticOps = 10_000;
  metrics.push(
    await runBenchmark(
      'Static Route O(1) Match (10k / 200 routes)',
      'Router',
      () => {
        let count = 0;
        for (let i = 0; i < staticOps; i++) {
          const hit = matcher.match(`/section-${i % 6}/page-${i % 30}`);
          if (!hit.isNotFound) count++;
        }
        if (count !== staticOps) throw new Error('Unexpected miss');
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: staticOps }
    )
  );

  // 2. Dynamic multi-param & query extraction (10,000 matches)
  const dynOps = 10_000;
  metrics.push(
    await runBenchmark(
      'Dynamic Param + Query Match (10k lookups)',
      'Router',
      () => {
        for (let i = 0; i < dynOps; i++) {
          const hit = matcher.match(`/users/${i}/posts/${i * 2}?tab=overview`);
          if (hit.params.id === undefined) throw new Error('Missing param');
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: dynOps }
    )
  );

  // 3. Catch-all & 404 fallback matching (10,000 matches)
  const catchOps = 10_000;
  metrics.push(
    await runBenchmark(
      'Catch-All & 404 Fallback Match (10k)',
      'Router',
      () => {
        for (let i = 0; i < catchOps; i++) {
          if ((i & 1) === 0) {
            matcher.match(`/docs/guides/router/step-${i}`);
          } else {
            matcher.match(`/nonexistent/path/${i}`);
          }
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: catchOps }
    )
  );

  // 4. Declarative manifest normalization (100 nested routes)
  const nestedRoutes: RouteDefinition[] = [];
  const noopComp: SeaComponent = () => document.createElement('div');
  for (let i = 0; i < 20; i++) {
    nestedRoutes.push({
      path: `/group-${i}`,
      layout: noopComp,
      children: [
        { index: true, component: noopComp },
        { path: 'overview', component: noopComp },
        { path: ':itemId', component: noopComp },
        { path: ':itemId/settings', component: noopComp },
      ],
    });
  }
  const normOps = 100;
  metrics.push(
    await runBenchmark(
      'Normalize Nested Manifest (100 routes x 100)',
      'Router',
      () => {
        for (let i = 0; i < normOps; i++) {
          normalizeRoutes(nestedRoutes);
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: normOps }
    )
  );

  // 5. Reactive Programmatic Navigation (1,000 transitions with subscriber)
  const navOps = 1_000;
  metrics.push(
    await runBenchmark(
      'Reactive Navigation Transitions (1k navs)',
      'Router',
      async () => {
        const router = createRouter({
          routes: [
            { path: '/', component: noopComp },
            { path: '/users/:id', component: noopComp },
          ],
          initialUrl: '/',
          interceptLinks: false,
          scrollRestoration: 'none',
          setAsActive: true,
        });

        let observed = '';
        let disposeRoot = () => {};
        createRoot((dispose) => {
          disposeRoot = dispose;
          effect(() => {
            observed = params('id') ?? 'home';
          });
        });

        for (let i = 0; i < navOps; i++) {
          await router.navigate(`/users/${i}`);
        }
        flushSync();
        if (!observed) throw new Error('Subscriber did not run');

        disposeRoot();
        router.dispose();
      },
      { warmupRuns: 1, sampleRuns: 4, opsPerRun: navOps }
    )
  );

  // 6. SSR Request Resolution + String Render (250 isolated requests)
  const ssrOps = 250;
  const ssrManifest = normalizeRoutes([
    {
      path: '/users/:id',
      component: (() => `<div class="user">User</div>`) as unknown as SeaComponent,
    },
  ]);
  metrics.push(
    await runBenchmark(
      'SSR resolveRouteRequest + Render (250 reqs)',
      'Router',
      async () => {
        for (let i = 0; i < ssrOps; i++) {
          const res = await resolveRouteRequest({
            manifest: ssrManifest,
            url: `/users/${i}`,
          });
          res.render();
          res.dispose();
        }
      },
      { warmupRuns: 1, sampleRuns: 4, opsPerRun: ssrOps }
    )
  );

  return metrics;
}
