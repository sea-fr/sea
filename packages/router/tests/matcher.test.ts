import { describe, expect, it } from 'vitest';
import {
  ROUTE_MANIFEST_VERSION,
  SeaRouterError,
  buildPath,
  compareRouteRecords,
  createRouteMatcher,
  parseLocation,
  parseQueryString,
  parseRoutePath,
  stringifyQuery,
  type CompiledRouteRecord,
  type RouteManifest,
} from '@sea/router';

function makeRecord(id: string, rawPath: string): CompiledRouteRecord {
  const parsed = parseRoutePath(rawPath);
  return {
    id,
    fullPath: parsed.fullPath,
    segments: parsed.segments,
    score: parsed.score,
    isIndex: parsed.isIndex,
    isCatchAll: parsed.isCatchAll,
    isNotFound: parsed.isNotFound,
    layoutChain: [],
    guardChain: [],
    meta: {},
  };
}

describe('@sea/router Phase 2 — Matcher & Path Parsing', () => {
  it('parses static, dynamic, catch-all, and wildcard paths', () => {
    expect(parseRoutePath('/').isIndex).toBe(true);
    expect(parseRoutePath('/users/:id').segments).toEqual([
      { raw: 'users', kind: 'static' },
      { raw: ':id', kind: 'dynamic', name: 'id' },
    ]);
    expect(parseRoutePath('/docs/*slug')).toMatchObject({
      fullPath: '/docs/*slug',
      isCatchAll: true,
      isNotFound: false,
    });
    expect(parseRoutePath('*')).toMatchObject({
      fullPath: '*',
      isNotFound: true,
    });
  });

  it('rejects invalid dynamic names and non-terminal catch-all segments', () => {
    expect(() => parseRoutePath('about')).toThrowError(SeaRouterError);
    expect(() => parseRoutePath('/users/:123')).toThrowError(SeaRouterError);
    expect(() => parseRoutePath('/docs/*slug/edit')).toThrowError(/must be the final segment/);
  });

  it('matches deterministically: Static > Dynamic > Catch-all > Not Found regardless of order', () => {
    // Deliberately put catch-all and dynamic BEFORE static in the input array
    const manifest: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      routes: [
        makeRecord('docs-catchall', '/docs/*slug'),
        makeRecord('user-dynamic', '/users/:id'),
        makeRecord('user-new-static', '/users/new'),
        makeRecord('docs-intro-static', '/docs/intro'),
        makeRecord('home', '/'),
      ],
      notFound: makeRecord('custom-404', '*'),
    };

    const matcher = createRouteMatcher(manifest);

    expect(matcher.match('/').route.id).toBe('home');
    expect(matcher.match('/users/new').route.id).toBe('user-new-static');

    const dynMatch = matcher.match('/users/ada%20lovelace');
    expect(dynMatch.route.id).toBe('user-dynamic');
    expect(dynMatch.params).toEqual({ id: 'ada lovelace' });

    expect(matcher.match('/docs/intro').route.id).toBe('docs-intro-static');

    const catchAllMatch = matcher.match('/docs/guides/getting-started/install');
    expect(catchAllMatch.route.id).toBe('docs-catchall');
    expect(catchAllMatch.params).toEqual({ slug: 'guides/getting-started/install' });

    const miss = matcher.match('/unknown/page');
    expect(miss.isNotFound).toBe(true);
    expect(miss.route.id).toBe('custom-404');
  });

  it('sorts segment ranks consistently when comparing records directly', () => {
    const a = makeRecord('a', '/org/settings');
    const b = makeRecord('b', '/org/:section');
    const c = makeRecord('c', '/:org/settings');
    const d = makeRecord('d', '/org/*rest');

    const sorted = [d, c, b, a].sort(compareRouteRecords).map((r) => r.id);
    expect(sorted).toEqual(['a', 'b', 'c', 'd']);
  });

  it('parses base paths, query strings, and hashes accurately', () => {
    const loc = parseLocation('/app/search/?q=sea&tag=fast&tag=ts#results', '/app');
    expect(loc.pathname).toBe('/search');
    expect(loc.search).toBe('?q=sea&tag=fast&tag=ts');
    expect(loc.hash).toBe('#results');
    expect(loc.fullPath).toBe('/search?q=sea&tag=fast&tag=ts#results');
    expect(loc.query).toEqual({ q: 'sea', tag: ['fast', 'ts'] });

    expect(parseLocation('/app', '/app').pathname).toBe('/');
    expect(parseQueryString('?a=1&b=two')).toEqual({ a: '1', b: 'two' });
    expect(stringifyQuery({ q: 'hello world', page: 2, empty: undefined })).toBe(
      '?q=hello+world&page=2'
    );
  });

  it('builds parameterized paths cleanly and throws on missing required params', () => {
    expect(
      buildPath('/users/:id', {
        params: { id: 'a/b' },
        query: { tab: 'posts' },
        hash: 'top',
      })
    ).toBe('/users/a%2Fb?tab=posts#top');

    expect(
      buildPath('/docs/*slug', {
        params: { slug: 'api/router/index' },
      })
    ).toBe('/docs/api/router/index');

    expect(() => buildPath('/users/:id')).toThrowError(/Missing required route parameter "id"/);
  });

  it('validates route parameters with built-in matchers, custom functions/RegExp, and Standard Schema v1', () => {
    expect(parseRoutePath('/users/:id=int').segments).toEqual([
      { raw: 'users', kind: 'static' },
      { raw: ':id=int', kind: 'dynamic', name: 'id', matcher: 'int' },
    ]);
    expect(parseRoutePath('/files/*path=alpha').fullPath).toBe('/files/*path=alpha');

    const manifest: RouteManifest = {
      version: ROUTE_MANIFEST_VERSION,
      base: '/',
      paramMatchers: {
        sku: (val) => /^SKU-\d{3}$/.test(val),
        versioned: {
          '~standard': {
            validate(v) {
              return typeof v === 'string' && /^v\d+$/.test(v)
                ? { value: v }
                : { issues: [{ message: 'Invalid version tag' }] };
            },
          },
        },
        even: { match: (v) => /^\d+$/.test(v) && Number(v) % 2 === 0 },
      },
      routes: [
        makeRecord('user_fallback', '/users/:slug'),
        makeRecord('user_int', '/users/:id=int'),
        makeRecord('item_uuid', '/items/:id=uuid'),
        makeRecord('product_sku', '/products/:code=sku'),
        makeRecord('api_ver', '/api/:ver=versioned/info'),
        makeRecord('even_num', '/even/:num=even'),
      ],
    };

    const matcher = createRouteMatcher(manifest);

    // Specific int matcher beats sibling unconstrained dynamic [slug]
    const intHit = matcher.match('/users/42');
    expect(intHit.route.id).toBe('user_int');
    expect(intHit.params).toEqual({ id: '42' });

    const slugHit = matcher.match('/users/ada-lovelace');
    expect(slugHit.route.id).toBe('user_fallback');
    expect(slugHit.params).toEqual({ slug: 'ada-lovelace' });

    // Built-in uuid matcher
    expect(matcher.match('/items/550e8400-e29b-41d4-a716-446655440000').route.id).toBe('item_uuid');
    expect(matcher.match('/items/not-a-uuid').isNotFound).toBe(true);

    // Custom function, Standard Schema, and `{ match }` matchers
    expect(matcher.match('/products/SKU-123').route.id).toBe('product_sku');
    expect(matcher.match('/products/abc').isNotFound).toBe(true);
    expect(matcher.match('/api/v2/info').route.id).toBe('api_ver');
    expect(matcher.match('/api/latest/info').isNotFound).toBe(true);
    expect(matcher.match('/even/8').route.id).toBe('even_num');
    expect(matcher.match('/even/7').isNotFound).toBe(true);

    // buildPath strips matcher suffixes cleanly
    expect(buildPath('/users/:id=int', { params: { id: '99' } })).toBe('/users/99');
    expect(buildPath('/files/*path=alpha', { params: { path: 'a/b' } })).toBe('/files/a/b');
  });
});
