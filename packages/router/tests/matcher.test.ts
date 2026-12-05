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
});
