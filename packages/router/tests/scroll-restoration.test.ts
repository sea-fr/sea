import { GlobalWindow } from 'happy-dom';
import { createRoot, flushSync } from '@sea/reactivity';
import { describe, expect, it, vi } from 'vitest';
import {
  Link,
  ROUTE_MANIFEST_VERSION,
  createBrowserHistory,
  createCoreRouterFromManifest,
  findHashTargetElement,
  parseRoutePath,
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
      makeRecord('docs', '/docs'),
      makeRecord('docs-slug', '/docs/:slug'),
      makeRecord('search', '/search'),
    ],
    notFound: makeRecord('not-found', '*'),
  };
}

function setWindowScroll(win: GlobalWindow, x: number, y: number): void {
  Object.defineProperty(win, 'scrollX', { value: x, configurable: true });
  Object.defineProperty(win, 'scrollY', { value: y, configurable: true });
}

describe('@sea/router Rich Scroll & Anchor Restoration', () => {
  it('smoothly scrolls to hash-fragment targets across routes and via relative #hash navigation', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const installSection = doc.createElement('section');
    installSection.id = 'install';
    const installScrollSpy = vi.fn();
    (installSection as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = installScrollSpy;
    doc.body.appendChild(installSection);

    const apiSection = doc.createElement('section');
    apiSection.id = 'api-ref';
    const apiScrollSpy = vi.fn();
    (apiSection as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = apiScrollSpy;
    doc.body.appendChild(apiSection);

    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });
    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      scrollRestoration: 'auto',
      setAsActive: false,
    });

    await router.navigate('/docs#install');
    expect(router.currentRoute().location.pathname).toBe('/docs');
    expect(router.currentRoute().location.hash).toBe('#install');
    expect(installScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Relative #hash navigation stays on /docs
    await router.navigate('#api-ref');
    expect(router.currentRoute().location.pathname).toBe('/docs');
    expect(router.currentRoute().location.hash).toBe('#api-ref');
    expect(win.location.pathname).toBe('/docs');
    expect(win.location.hash).toBe('#api-ref');
    expect(apiScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Re-navigating to same #hash re-triggers smooth scroll
    apiScrollSpy.mockClear();
    await router.navigate('#api-ref');
    expect(apiScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    router.dispose();
    await win.close();
  });

  it('supports URI-encoded IDs, <a name="..."> anchors, #top fallback, and selector-safe lookup', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const encodedTarget = doc.createElement('div');
    encodedTarget.id = 'section one';
    doc.body.appendChild(encodedTarget);

    const namedAnchor = doc.createElement('a');
    namedAnchor.setAttribute('name', 'legacy-anchor');
    const namedSpy = vi.fn();
    (namedAnchor as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = namedSpy;
    doc.body.appendChild(namedAnchor);

    // Selector-injection-like id should still be safe via getElementById
    expect(findHashTargetElement(doc as unknown as Document, '#section%20one')).toBe(encodedTarget);
    expect(findHashTargetElement(doc as unknown as Document, '#legacy-anchor')).toBe(namedAnchor);
    expect(() => findHashTargetElement(doc as unknown as Document, '#foo[bar="baz"]')).not.toThrow();

    const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});
    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });
    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      setAsActive: false,
    });

    await router.navigate('/docs#legacy-anchor');
    expect(namedSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    await router.navigate('/docs#top');
    expect(scrollToSpy).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'smooth' });

    router.dispose();
    await win.close();
  });

  it('applies fixed scrollOffset and respects prefers-reduced-motion', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const heading = doc.createElement('h2');
    heading.id = 'features';
    (heading as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
      ({ top: 500, left: 20, right: 0, bottom: 540, width: 100, height: 40, x: 20, y: 500, toJSON: () => ({}) }) as DOMRect;
    doc.body.appendChild(heading);

    setWindowScroll(win, 0, 100);
    const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});
    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });

    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      scrollOffset: { top: 80, left: 0 },
      setAsActive: false,
    });

    await router.navigate('/docs#features');
    // rect.top (500) + scrollY (100) - offset.top (80) = 520
    expect(scrollToSpy).toHaveBeenCalledWith({ left: 20, top: 520, behavior: 'smooth' });

    router.dispose();

    // Test prefers-reduced-motion: reduce downgrades smooth -> auto
    const origMatchMedia = win.matchMedia;
    (win as unknown as Window).matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as Window['matchMedia'];

    const plainEl = doc.createElement('div');
    plainEl.id = 'reduced';
    const reducedSpy = vi.fn();
    (plainEl as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = reducedSpy;
    doc.body.appendChild(plainEl);

    const r2 = createCoreRouterFromManifest(createSampleManifest(), {
      window: win as unknown as Window,
      setAsActive: false,
    });
    await r2.navigate('/about#reduced');
    expect(reducedSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });

    r2.dispose();
    win.matchMedia = origMatchMedia as unknown as typeof win.matchMedia;
    await win.close();
  });

  it('defers hash scroll when target element mounts asynchronously after navigation', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });
    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      setAsActive: false,
    });

    await router.navigate('/docs#late-target');

    const lateEl = doc.createElement('div');
    lateEl.id = 'late-target';
    const lateSpy = vi.fn();
    (lateEl as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = lateSpy;
    doc.body.appendChild(lateEl);

    await new Promise((r) => setTimeout(r, 40));
    expect(lateSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    router.dispose();
    await win.close();
  });

  it('synchronizes route hash and scrolls on native hashchange events', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/docs' });
    const doc = win.document;

    const sec = doc.createElement('div');
    sec.id = 'native-hash';
    const spy = vi.fn();
    (sec as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = spy;
    doc.body.appendChild(sec);

    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });
    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      setAsActive: false,
    });

    win.history.pushState(win.history.state, '', '/docs#native-hash');
    win.dispatchEvent(new win.Event('hashchange'));

    expect(router.currentRoute().location.hash).toBe('#native-hash');
    expect(spy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    router.dispose();
    await win.close();
  });

  it('restores per-route scroll positions on forward SPA navigations and history back/forward', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});
    const history = createBrowserHistory({ base: '/', window: win as unknown as Window });

    const router = createCoreRouterFromManifest(createSampleManifest(), {
      history,
      window: win as unknown as Window,
      scrollRestoration: 'per-route',
      setAsActive: false,
    });

    // Simulate passive window scroll event on '/'
    setWindowScroll(win, 10, 320);
    win.dispatchEvent(new win.Event('scroll'));
    expect(router.getScrollPosition('/')).toEqual({ x: 10, y: 320 });

    // Navigate to /docs -> resets to top because /docs not visited yet
    await router.navigate('/docs');
    expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);

    // Scroll inside /docs and capture before navigating
    setWindowScroll(win, 0, 540);
    await router.navigate('/search?q=1');
    expect(router.getScrollPosition('/docs')).toEqual({ x: 0, y: 540 });

    // Scroll inside /search?q=1 and navigate to /search?q=2 (distinct query key!)
    setWindowScroll(win, 0, 180);
    await router.navigate('/search?q=2');
    expect(scrollToSpy).toHaveBeenLastCalledWith(0, 0);
    expect(router.getScrollPosition('/search?q=1')).toEqual({ x: 0, y: 180 });

    // Forward SPA navigation back to /docs restores saved per-route scroll!
    scrollToSpy.mockClear();
    await router.navigate('/docs');
    expect(scrollToSpy).toHaveBeenCalledWith(0, 540);

    // Explicit scroll: false skips restoration
    scrollToSpy.mockClear();
    await router.navigate('/', { scroll: false });
    expect(scrollToSpy).not.toHaveBeenCalled();

    // Explicit scroll: true forces top even in per-route mode
    await router.navigate('/search?q=1', { scroll: true });
    expect(scrollToSpy).toHaveBeenCalledWith(0, 0);

    // History back returns to previous '/' entry (entry 5, where scroll was 0, 180)
    scrollToSpy.mockClear();
    win.history.back();
    await new Promise((r) => setTimeout(r, 20));
    expect(router.currentRoute().location.pathname).toBe('/');
    expect(scrollToSpy).toHaveBeenCalledWith(0, 180);

    // Jumping back to the initial '/' entry (entry 0) restores its distinct entry scroll (10, 320)
    scrollToSpy.mockClear();
    win.history.go(-5);
    await new Promise((r) => setTimeout(r, 20));
    expect(router.currentRoute().location.pathname).toBe('/');
    expect(scrollToSpy).toHaveBeenCalledWith(10, 320);

    router.dispose();
    await win.close();
  });

  it('persists scroll positions in sessionStorage when persistScroll is enabled and supports manual/save/clear APIs', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/docs' });
    const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});

    const r1 = createCoreRouterFromManifest(createSampleManifest(), {
      history: createBrowserHistory({ base: '/', window: win as unknown as Window }),
      window: win as unknown as Window,
      scrollRestoration: 'manual',
      persistScroll: true,
      setAsActive: false,
    });

    setWindowScroll(win, 5, 420);
    const saved = r1.saveScrollPosition();
    expect(saved).toEqual({ x: 5, y: 420 });

    // Manual mode does not auto-scroll on navigation unless explicit scroll option passed
    await r1.navigate('/about');
    expect(scrollToSpy).not.toHaveBeenCalled();

    await r1.navigate('/search', { scroll: { x: 0, y: 90 }, scrollBehavior: 'instant' });
    expect(scrollToSpy).toHaveBeenCalledWith(0, 90);

    r1.dispose();

    // New router instance with persistScroll: true restores saved route scroll from sessionStorage
    scrollToSpy.mockClear();
    const r2 = createCoreRouterFromManifest(createSampleManifest(), {
      history: createBrowserHistory({ base: '/', window: win as unknown as Window }),
      window: win as unknown as Window,
      scrollRestoration: 'per-route',
      persistScroll: true,
      setAsActive: false,
    });

    expect(r2.getScrollPosition('/docs')).toEqual({ x: 5, y: 420 });
    await r2.navigate('/docs');
    expect(scrollToSpy).toHaveBeenCalledWith(5, 420);

    r2.clearScrollPositions();
    expect(r2.getScrollPosition('/docs')).toBeUndefined();

    r2.dispose();
    await win.close();
  });

  it('supports <Link href="#section"> smooth anchor navigation and scroll props without leaking DOM attributes', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/docs/intro' });
    const doc = win.document;

    const origDocument = globalThis.document;
    const origNode = globalThis.Node;
    globalThis.document = doc as unknown as Document;
    globalThis.Node = win.Node as unknown as typeof Node;

    try {
      const targetEl = doc.createElement('section');
      targetEl.id = 'usage';
      const scrollSpy = vi.fn();
      (targetEl as unknown as { scrollIntoView: (arg: unknown) => void }).scrollIntoView = scrollSpy;
      doc.body.appendChild(targetEl);

      const scrollToSpy = vi.spyOn(win as unknown as Window, 'scrollTo').mockImplementation(() => {});
      const history = createBrowserHistory({ base: '/', window: win as unknown as Window });
      const router = createCoreRouterFromManifest(createSampleManifest(), {
        history,
        window: win as unknown as Window,
        scrollRestoration: 'per-route',
        setAsActive: true,
      });

      let disposeRoot = () => {};
      let hashAnchor!: HTMLAnchorElement;
      let routeAnchor!: HTMLAnchorElement;

      createRoot((dispose) => {
        disposeRoot = dispose;
        runWithRouter(router, () => {
          hashAnchor = Link({ href: '#usage', children: 'Jump to usage' });
          routeAnchor = Link({ href: '/about', scroll: false, scrollBehavior: 'instant', children: 'About' });
          doc.body.appendChild(hashAnchor as unknown as Parameters<typeof doc.body.appendChild>[0]);
          doc.body.appendChild(routeAnchor as unknown as Parameters<typeof doc.body.appendChild>[0]);
        });
      });

      expect(hashAnchor.getAttribute('href')).toBe('#usage');
      expect(routeAnchor.hasAttribute('scroll')).toBe(false);
      expect(routeAnchor.hasAttribute('scrollBehavior')).toBe(false);

      // Click #usage Link -> navigates relative to /docs/intro and smoothly scrolls
      const ev1 = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      hashAnchor.dispatchEvent(ev1 as unknown as MouseEvent);
      expect(ev1.defaultPrevented).toBe(true);
      await new Promise((r) => setTimeout(r, 10));
      flushSync();

      expect(router.currentRoute().location.pathname).toBe('/docs/intro');
      expect(router.currentRoute().location.hash).toBe('#usage');
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      expect(hashAnchor.classList.contains('router-link-exact-active')).toBe(true);

      // Click /about Link with scroll={false} -> navigates without calling window.scrollTo
      scrollToSpy.mockClear();
      const ev2 = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      routeAnchor.dispatchEvent(ev2 as unknown as MouseEvent);
      await new Promise((r) => setTimeout(r, 10));
      flushSync();

      expect(router.currentRoute().location.pathname).toBe('/about');
      expect(scrollToSpy).not.toHaveBeenCalled();

      disposeRoot();
      router.dispose();
    } finally {
      globalThis.document = origDocument;
      globalThis.Node = origNode;
      await win.close();
    }
  });
});
