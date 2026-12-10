import { describe, expect, it } from 'vitest';
import {
  ROUTE_MANIFEST_VERSION,
  SeaRouterError,
  assertValidRouteManifest,
  isRouteManifest,
  normalizeBasePath,
  type RouteManifest,
} from '@sea/router';

describe('@sea/router Phase 1 — Architecture & Contracts', () => {
  it('normalizes base paths consistently', () => {
    expect(normalizeBasePath(undefined)).toBe('/');
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('app')).toBe('/app');
    expect(normalizeBasePath('/app/')).toBe('/app');
    expect(normalizeBasePath('/app/v1///')).toBe('/app/v1');
  });

  it('validates a well-formed RouteManifest v1', () => {
    const manifest: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      routes: [
        {
          id: 'home',
          fullPath: '/',
          segments: [],
          score: 0,
          isIndex: true,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
        },
        {
          id: 'user-detail',
          fullPath: '/users/:id',
          segments: [
            { raw: 'users', kind: 'static' },
            { raw: ':id', kind: 'dynamic', name: 'id' },
          ],
          score: 5000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: { auth: true },
        },
      ],
    };

    expect(isRouteManifest(manifest)).toBe(true);
    expect(() => assertValidRouteManifest(manifest)).not.toThrow();
  });

  it('rejects duplicate route IDs and invalid catch-all placement', () => {
    const duplicateManifest: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      routes: [
        {
          id: 'dup',
          fullPath: '/a',
          segments: [{ raw: 'a', kind: 'static' }],
          score: 3000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
        },
        {
          id: 'dup',
          fullPath: '/b',
          segments: [{ raw: 'b', kind: 'static' }],
          score: 3000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
        },
      ],
    };

    expect(() => assertValidRouteManifest(duplicateManifest)).toThrowError(SeaRouterError);

    const invalidCatchAll: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      routes: [
        {
          id: 'bad-catchall',
          fullPath: '/*slug/edit',
          segments: [
            { raw: '*slug', kind: 'catch-all', name: 'slug' },
            { raw: 'edit', kind: 'static' },
          ],
          score: 3001,
          isIndex: false,
          isCatchAll: true,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
        },
      ],
    };

    expect(() => assertValidRouteManifest(invalidCatchAll)).toThrowError(
      /must be the final segment/
    );
  });

  it('rejects non-manifest payloads with typed SeaRouterError', () => {
    expect(isRouteManifest(null)).toBe(false);
    expect(isRouteManifest({ version: 99, base: '/', routes: [] })).toBe(false);
    expect(() => assertValidRouteManifest({ version: 0 })).toThrowError(SeaRouterError);
  });

  it('exposes dedicated modular subpath @sea/router/core for lean client SPA routing and prunes server/internal utilities', async () => {
    const core = await import('@sea/router/core');
    expect(typeof core.createRouter).toBe('function');
    expect(typeof core.RouterView).toBe('function');
    expect(typeof core.Link).toBe('function');
    expect(typeof core.Form).toBe('function');
    expect(typeof core.Await).toBe('function');
    expect(typeof core.useParams).toBe('function');
    expect(typeof core.useLoaderData).toBe('function');
    expect(typeof core.useParentData).toBe('function');
    expect(typeof core.invalidate).toBe('function');
    expect(typeof core.navigate).toBe('function');
    expect(typeof core.readHydrationState).toBe('function');

    // Verify pruned server HTML/script generators and internal scoring/contract utilities are NOT exposed
    const raw = core as Record<string, unknown>;
    expect(raw.createHydrationScriptTag).toBeUndefined();
    expect(raw.serializeHydrationState).toBeUndefined();
    expect(raw.serializeRouterError).toBeUndefined();
    expect(raw.computeRouteScore).toBeUndefined();
    expect(raw.compareRouteRecords).toBeUndefined();
    expect(raw.assertValidRouteManifest).toBeUndefined();
    expect(raw.isRouteManifest).toBeUndefined();
    expect(raw.parseQueryString).toBeUndefined();
    expect(raw.stringifyQuery).toBeUndefined();
    expect(raw.getHistoryEntryKey).toBeUndefined();
  });
});

