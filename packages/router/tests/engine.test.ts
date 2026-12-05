import { GlobalWindow } from 'happy-dom';
import { createRoot, effect, flushSync } from '@sea/reactivity';
import { describe, expect, it, vi } from 'vitest';
import {
  ROUTE_MANIFEST_VERSION,
  SeaRouterError,
  createBrowserHistory,
  createCoreRouterFromManifest,
  createMemoryHistory,
  currentRoute,
  navigate,
  params,
  parseRoutePath,
  query,
  runWithRouter,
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
    meta: { title: id },
  };
}

function createSampleManifest(base = '/'): RouteManifest {
  return {
    version: ROUTE_MANIFEST_VERSION,
    base,
    routes: [
      makeRecord('home', '/'),
      makeRecord('about', '/about'),
      makeRecord('search', '/search'),
      makeRecord('user', '/users/:id'),
      makeRecord('docs', '/docs/*slug'),
    ],
    notFound: makeRecord('not-found', '*'),
  };
}

describe('@sea/router Phase 2 — Core Engine, Reactivity, History & Anchors', () => {
  it('updates reactive currentRoute, params, and query without full rerenders', async () => {
    const manifest = createSampleManifest();
    const memory = createMemoryHistory('/', { base: '/' });
    const router = createCoreRouterFromManifest(manifest, {
      history: memory,
      setAsActive: true,
    });

    const snapshots: string[] = [];
    let disposeRoot: () => void = () => {};

    createRoot((dispose) => {
      disposeRoot = dispose;
      effect(() => {
        const id = params('id') ?? 'none';
        const q = query('q') ?? '';
        snapshots.push(`${currentRoute().route.id}:${id}:${String(q)}`);
      });
    });

    expect(snapshots).toEqual(['home:none:']);

    await router.navigate('/users/:id', {
      params: { id: '42' },
      query: { q: 'sea' },
    });
    flushSync();

    expect(snapshots).toEqual(['home:none:', 'user:42:sea']);
    expect(currentRoute().location.fullPath).toBe('/users/42?q=sea');

    await navigate('/search?q=router', { replace: true });
    flushSync();

    expect(snapshots).toEqual(['home:none:', 'user:42:sea', 'search:none:router']);
    // Replace should keep history length 2 (home -> replaced entry)
    expect(memory.entries.length).toBe(2);

    router.back();
    flushSync();
    expect(currentRoute().route.id).toBe('home');

    router.forward();
    flushSync();
    expect(currentRoute().route.id).toBe('search');

    disposeRoot();
    router.dispose();
  });

  it('supports isolated router execution via runWithRouter()', async () => {
    const r1 = createCoreRouterFromManifest(createSampleManifest(), {
      initialUrl: '/about',
      setAsActive: false,
    });
    const r2 = createCoreRouterFromManifest(createSampleManifest(), {
      initialUrl: '/users/99',
      setAsActive: false,
    });

    expect(runWithRouter(r1, () => currentRoute().route.id)).toBe('about');
    expect(runWithRouter(r2, () => params('id'))).toBe('99');

    r1.dispose();
    r2.dispose();
  });

  it('blocks unsafe javascript: navigation URLs', async () => {
    const router = createCoreRouterFromManifest(createSampleManifest(), {
      initialUrl: '/',
      setAsActive: false,
    });

    await expect(router.navigate('javascript:alert(1)')).rejects.toThrowError(SeaRouterError);
    router.dispose();
  });

  it('integrates with Browser History API, scroll restoration, and base paths in Happy DOM', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/app/' });
    const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});

    const manifest = createSampleManifest('/app');
    const history = createBrowserHistory({
      base: '/app',
      window: win as unknown as Window,
    });
    const router = createCoreRouterFromManifest(manifest, {
      history,
      window: win as unknown as Window,
      interceptLinks: true,
      scrollRestoration: 'auto',
      setAsActive: false,
    });

    expect(router.currentRoute().route.id).toBe('home');

    // Simulate user scrolling before navigating
    Object.defineProperty(win, 'scrollX', { value: 0, configurable: true });
    Object.defineProperty(win, 'scrollY', { value: 240, configurable: true });

    await router.navigate('/users/123');
    expect(win.location.pathname).toBe('/app/users/123');
    expect(router.currentRoute().params.id).toBe('123');
    expect(scrollToSpy).toHaveBeenCalledWith(0, 0);

    // Trigger back navigation via popstate
    win.history.back();
    await new Promise((r) => setTimeout(r, 20));
    expect(router.currentRoute().route.id).toBe('home');

    router.dispose();
    await win.close();
  });

  it('intercepts internal <a> clicks while preserving external, modifier, download, target=_blank, and hash links', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const router = createCoreRouterFromManifest(createSampleManifest(), {
      window: win as unknown as Window,
      interceptLinks: true,
      setAsActive: false,
    });

    const navSpy = vi.spyOn(router, 'navigate');

    const createLink = (attrs: Record<string, string>, childHtml = 'Link') => {
      const a = doc.createElement('a');
      for (const [k, v] of Object.entries(attrs)) {
        a.setAttribute(k, v);
      }
      a.innerHTML = childHtml;
      doc.body.appendChild(a);
      return a;
    };

    const internalLink = createLink({ href: '/about' }, '<span>About</span>');
    const externalOrigin = createLink({ href: 'https://other.test/about' });
    const blankLink = createLink({ href: '/about', target: '_blank' });
    const downloadLink = createLink({ href: '/about', download: 'file.pdf' });
    const relExternal = createLink({ href: '/about', rel: 'external' });
    const nativeOptOut = createLink({ href: '/about', 'data-native': '' });
    const hashOnly = createLink({ href: '#section-1' });
    const mailtoLink = createLink({ href: 'mailto:hello@example.test' });

    // 1. Clicking nested child inside internal <a> should intercept
    const innerSpan = internalLink.querySelector('span')!;
    const okEvent = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    innerSpan.dispatchEvent(okEvent);
    expect(okEvent.defaultPrevented).toBe(true);
    expect(navSpy).toHaveBeenCalledWith('/about');

    navSpy.mockClear();

    // 2. Modifier keys (Ctrl / Meta / Shift / Alt) & non-left click must NOT intercept
    for (const mod of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'] as const) {
      const modEvent = new win.MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
        [mod]: true,
      });
      internalLink.dispatchEvent(modEvent);
      expect(modEvent.defaultPrevented).toBe(false);
    }

    const middleClick = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 1 });
    internalLink.dispatchEvent(middleClick);
    expect(middleClick.defaultPrevented).toBe(false);

    // 3. External, target=_blank, download, rel=external, data-native, hash-only, mailto must NOT intercept
    for (const el of [
      externalOrigin,
      blankLink,
      downloadLink,
      relExternal,
      nativeOptOut,
      hashOnly,
      mailtoLink,
    ]) {
      const ev = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      el.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }

    expect(navSpy).not.toHaveBeenCalled();

    router.dispose();
    await win.close();
  });
});
