import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Await, createMemoryHistory, createRouter } from '../src/index';
import {
  discoverRoutes,
  generatePerRouteTypes,
  generateRouteManifestModule,
  generateServerRouteManifestModule,
} from '../src/discovery';
import { renderRouteDocumentToReadableStream, resolveRouteRequest } from '../src/server';

const tempDirs: string[] = [];

function makeTempProject(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-server-disc-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@sea/router — .server.ts Discovery, Client Isolation, /__data.json & <Await>', () => {
  it('pairs .server.ts & layout.server.ts with .sea pages, detects API endpoints, and excludes server code from client manifest', () => {
    const root = makeTempProject({
      'src/hooks.server.ts': 'export const handle = async ({ event, resolve }) => resolve(event);',
      'src/pages/layout.sea': '<template><slot /></template>',
      'src/pages/layout.server.ts': 'export const load = async () => ({ app: "SeaKit" });',
      'src/pages/index.sea': '<template><h1>Home</h1></template>',
      'src/pages/users/[id].sea': '<template><h1>User</h1></template>',
      'src/pages/users/[id].server.ts': 'export const load = async ({ params }) => ({ userId: params.id }); export const actions = { update: async () => ({ ok: true }) };',
      'src/pages/api/posts.ts': 'export const GET = async () => new Response("[]");',
      'src/pages/health.server.ts': 'export const GET = async () => new Response("ok");',
    });

    const discovered = discoverRoutes({ root });
    expect(discovered.rootLayoutServerFile).toBe(path.join(root, 'src/pages/layout.server.ts'));

    // Only UI page routes in client routes
    expect(discovered.routes.map((r) => r.fullPath).sort()).toEqual(['/', '/users/:id']);
    const userRoute = discovered.routes.find((r) => r.fullPath === '/users/:id')!;
    expect(userRoute.serverFile).toBe(path.join(root, 'src/pages/users/[id].server.ts'));
    expect(userRoute.layoutServerFiles).toEqual([path.join(root, 'src/pages/layout.server.ts')]);

    // API endpoints isolated in endpoints array
    expect(discovered.endpoints.map((e) => e.fullPath).sort()).toEqual(['/api/posts', '/health']);

    // Client manifest NEVER imports .server.ts or api endpoints, but marks hasServerLoader: true
    const clientManifest = generateRouteManifestModule(discovered, { projectRoot: root });
    expect(clientManifest).not.toContain('.server.ts');
    expect(clientManifest).not.toContain('/api/posts');
    expect(clientManifest).toContain('hasServerLoader: true');

    // Server manifest imports .server.ts, layout.server.ts, endpoints, and hooks.server
    const serverManifest = generateServerRouteManifestModule(discovered, {
      projectRoot: root,
      hooksServerFile: path.join(root, 'src/hooks.server.ts'),
    });
    expect(serverManifest).toContain('/src/pages/users/[id].server.ts');
    expect(serverManifest).toContain('/src/pages/layout.server.ts');
    expect(serverManifest).toContain('/src/pages/api/posts.ts');
    expect(serverManifest).toContain('/src/hooks.server.ts');

    // Per-route $types generation with cascading ParentData & ServerLoadEvent
    const typesMap = generatePerRouteTypes(discovered, { projectRoot: root });
    const userTypes = typesMap['.sea/types/src/pages/users/$types.d.ts'];
    expect(userTypes).toContain('export type RouteParams = { id: string }');
    expect(userTypes).toContain('export type ParentData');
    expect(userTypes).toContain('ServerLoadEvent<RouteParams, ParentData, "/users/:id">');
    expect(userTypes).toContain('export type PageServerLoad');
    expect(userTypes).toContain('export type PageData = ParentData &');
    expect(userTypes).toContain('export type ActionData');
    const rootTypes = typesMap['.sea/types/src/pages/$types.d.ts'];
    expect(rootTypes).toContain('export type LayoutServerLoad');
    expect(rootTypes).toContain('export type LayoutData');

    // Intermediate layout-only directory (no direct page file inside folder) still gets $types.d.ts
    const nestedRoot = makeTempProject({
      'src/pages/layout.server.ts': 'export const load = async () => ({ viewer: "Ada" });',
      'src/pages/admin/layout.server.ts': 'export const load = async () => ({ role: "superadmin" });',
      'src/pages/admin/audit/logs.sea': '<template><h1>Logs</h1></template>',
      'src/pages/admin/audit/logs.server.ts': 'export const load = async ({ parent }) => ({ p: await parent() });',
    });
    const nestedDiscovered = discoverRoutes({ root: nestedRoot });
    const nestedTypes = generatePerRouteTypes(nestedDiscovered, { projectRoot: nestedRoot });
    const adminLayoutTypes = nestedTypes['.sea/types/src/pages/admin/$types.d.ts'];
    expect(adminLayoutTypes).toBeDefined();
    expect(adminLayoutTypes).toContain('export type LayoutParentData');
    expect(adminLayoutTypes).toContain('export type LayoutServerLoad');
    const logsTypes = nestedTypes['.sea/types/src/pages/admin/audit/$types.d.ts'];
    expect(logsTypes).toContain('LayoutServer0');
    expect(logsTypes).toContain('LayoutServer1');
  });

  it('fetches /__data.json for hasServerLoader routes during SPA navigation and handles ActionResult envelopes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const raw = String(input);
      const url = raw.startsWith('http') ? `${new URL(raw).pathname}${new URL(raw).search}` : raw;
      if (url === '/users/42/__data.json') {
        return new Response(JSON.stringify({ type: 'data', data: { name: 'Rani', role: 'admin' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/users/42?/update') {
        return new Response(
          JSON.stringify({ __seaAction: true, type: 'failure', status: 400, data: { error: 'Invalid name' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/users/42?/delete') {
        return new Response(
          JSON.stringify({ __seaAction: true, type: 'redirect', status: 303, location: '/goodbye' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as typeof fetch;

    try {
      const router = createRouter({
        history: createMemoryHistory('/'),
        interceptLinks: false,
        manifest: {
          version: 1,
          base: '/',
          routes: [
            {
              id: 'home',
              fullPath: '/',
              segments: [],
              score: 1_000_000,
              isIndex: true,
              isCatchAll: false,
              isNotFound: false,
              layoutChain: [],
              guardChain: [],
              component: { kind: 'sync', id: 'h', component: () => ({} as Node) },
              meta: {},
            },
            {
              id: 'user',
              fullPath: '/users/:id',
              segments: [
                { raw: 'users', kind: 'static' },
                { raw: ':id', kind: 'dynamic', name: 'id' },
              ],
              score: 2,
              isIndex: false,
              isCatchAll: false,
              isNotFound: false,
              hasServerLoader: true,
              layoutChain: [],
              guardChain: [],
              component: { kind: 'sync', id: 'u', component: () => ({} as Node) },
              meta: {},
            },
            {
              id: 'bye',
              fullPath: '/goodbye',
              segments: [{ raw: 'goodbye', kind: 'static' }],
              score: 1_000_000,
              isIndex: false,
              isCatchAll: false,
              isNotFound: false,
              layoutChain: [],
              guardChain: [],
              component: { kind: 'sync', id: 'b', component: () => ({} as Node) },
              meta: {},
            },
          ],
        },
      });

      await router.isReady();
      await router.navigate('/users/42');
      expect(router.currentRoute().data).toEqual({ name: 'Rani', role: 'admin' });
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/users\/42\/__data\.json$/),
        expect.any(Object)
      );

      const fd = new FormData();
      fd.set('name', '');
      const failRes = await router.submit(fd, { action: '/users/42?/update', method: 'post' });
      expect((failRes as { __seaActionFailure: boolean }).__seaActionFailure).toBe(true);
      expect(router.actionData()).toEqual({ error: 'Invalid name' });

      await router.submit(fd, { action: '/users/42?/delete', method: 'post' });
      expect(router.currentRoute().location.pathname).toBe('/goodbye');

      router.dispose();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('streams <Await /> component chunks during SSR via @sea/router/server', async () => {
    const delayedStats = new Promise<{ count: number }>((r) =>
      setTimeout(() => r({ count: 99 }), 15)
    );

    const resolved = await resolveRouteRequest({
      url: '/stats',
      routes: [
        {
          path: '/stats',
          loader: () => ({ feed: delayedStats }),
          component: () => {
            const box = Await({
              resolve: delayedStats,
              pending: () => '<span>Loading stats...</span>',
              then: (val) => `<strong data-count="${val.count}">${val.count} items</strong>`,
            });
            return `<section>${String(box)}</section>` as unknown as Node;
          },
        },
      ],
    });

    const html = await new Response(
      renderRouteDocumentToReadableStream(resolved.router, { title: 'Stats' })
    ).text();
    resolved.dispose();

    expect(html).toContain('<span>Loading stats...</span>');
    expect(html).toContain('<template id="sea-chunk-d1"><strong data-count="99">99 items</strong></template>');
    expect(html).toContain('window.__SEA_SWAP__');
  });
});
