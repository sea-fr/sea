import { GlobalWindow } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effect, flushSync } from '@sea/reactivity';
import {
  createMemoryHistory,
  createRouter,
  setActiveRouter,
  type RouteDefinition,
} from '@sea/router';
import { createRequestEvent, sequence, text } from '@sea/server/kit';
import {
  createI18n,
  createI18nHandle,
  createLocalizedRoutes,
  delocalizePath,
  detectLocale,
  formatCurrency,
  formatDate,
  formatList,
  formatNumber,
  formatRelativeTime,
  localizePath,
  matchLocalePrefix,
  parseAcceptLanguage,
  runWithI18n,
  setActiveI18n,
  switchLocalePath,
  t,
  useLocale,
} from '@sea/i18n';

interface DomEnv {
  win: GlobalWindow;
  doc: Document;
  cleanup: () => void;
}

function setupDomEnv(url = 'https://example.test/'): DomEnv {
  const win = new GlobalWindow({ url });
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLocalStorage = globalThis.localStorage;
  const prevNavigator = globalThis.navigator;

  globalThis.window = win as unknown as Window & typeof globalThis;
  globalThis.document = win.document as unknown as Document;
  globalThis.localStorage = win.localStorage as unknown as Storage;
  Object.defineProperty(globalThis, 'navigator', {
    value: win.navigator,
    configurable: true,
    writable: true,
  });

  return {
    win,
    doc: win.document as unknown as Document,
    cleanup: () => {
      globalThis.window = prevWin;
      globalThis.document = prevDoc;
      globalThis.localStorage = prevLocalStorage;
      Object.defineProperty(globalThis, 'navigator', {
        value: prevNavigator,
        configurable: true,
        writable: true,
      });
      win.close();
    },
  };
}

describe('@sea/i18n Internationalization & Localized Routing', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    setActiveRouter(null);
    setActiveI18n(null);
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('translates nested keys, interpolates params, handles plurals & fallback locales reactively', async () => {
    const i18n = createI18n({
      locales: ['en', 'id', 'ar'],
      defaultLocale: 'en',
      fallbackLocale: 'en',
      initialLocale: 'en',
      syncDocument: false,
      messages: {
        en: {
          common: {
            welcome: 'Welcome, {name}!',
            onlyEnglish: 'Fallback message in English',
          },
          cart: {
            zero: 'Your cart is empty',
            one: '{count} item in cart',
            other: '{count} items in cart',
          },
          notifications_one: '{count} alert',
          notifications_other: '{count} alerts',
        },
        id: {
          common: {
            welcome: 'Selamat datang, {name}!',
          },
          cart: {
            zero: 'Keranjang kosong',
            other: '{count} barang di keranjang',
          },
        },
        ar: {
          common: {
            welcome: 'مرحبا {name}',
          },
        },
      },
    });
    cleanups.push(() => i18n.dispose());

    const observed: string[] = [];
    const stop = effect(() => {
      observed.push(t('common.welcome', { name: 'Budi' }));
    });
    cleanups.push(stop);

    expect(useLocale()()).toBe('en');
    expect(i18n.dir()).toBe('ltr');
    expect(t('common.welcome', { name: 'Budi' })).toBe('Welcome, Budi!');
    expect(t('cart', { count: 0 })).toBe('Your cart is empty');
    expect(t('cart', { count: 1 })).toBe('1 item in cart');
    expect(t('cart', { count: 4 })).toBe('4 items in cart');
    expect(t('notifications', { count: 1 })).toBe('1 alert');
    expect(t('notifications', { count: 3 })).toBe('3 alerts');

    await i18n.setLocale('id', { persist: false });
    flushSync();

    expect(i18n.locale()).toBe('id');
    expect(i18n.dir()).toBe('ltr');
    expect(t('common.welcome', { name: 'Budi' })).toBe('Selamat datang, Budi!');
    expect(t('cart', { count: 3 })).toBe('3 barang di keranjang');
    // Falls back to fallbackLocale ('en') when missing in 'id'
    expect(t('common.onlyEnglish')).toBe('Fallback message in English');
    // Missing everywhere uses defaultValue or key
    expect(t('missing.key', { defaultValue: 'Default text' })).toBe('Default text');
    expect(t('missing.key')).toBe('missing.key');

    // RTL direction updates automatically
    await i18n.setLocale('ar', { persist: false });
    flushSync();
    expect(i18n.dir()).toBe('rtl');
    expect(observed).toEqual([
      'Welcome, Budi!',
      'Selamat datang, Budi!',
      'مرحبا Budi',
    ]);
  });

  it('supports lazy async locale loaders with deduplication and reactive loading state', async () => {
    let loaderCalls = 0;
    const i18n = createI18n({
      locales: ['en', 'id'],
      defaultLocale: 'en',
      initialLocale: 'en',
      syncDocument: false,
      messages: {
        en: { nav: { home: 'Home' } },
      },
      loaders: {
        id: async () => {
          loaderCalls++;
          await new Promise((r) => setTimeout(r, 15));
          return { default: { nav: { home: 'Beranda' } } };
        },
      },
    });
    cleanups.push(() => i18n.dispose());

    expect(i18n.hasMessage('nav.home', 'id')).toBe(false);
    const p1 = i18n.loadLocale('id');
    const p2 = i18n.loadLocale('id');
    expect(i18n.isLoading()).toBe(true);

    await Promise.all([p1, p2]);
    expect(loaderCalls).toBe(1);
    expect(i18n.isLoading()).toBe(false);
    expect(i18n.loadedLocales()).toContain('id');

    await i18n.setLocale('id', { persist: false });
    expect(i18n.t('nav.home')).toBe('Beranda');

    i18n.addMessages('id', { nav: { about: 'Tentang' } });
    expect(i18n.t('nav.about')).toBe('Tentang');
    expect(i18n.t('nav.home')).toBe('Beranda');
  });

  it('formats dates, numbers, currencies, relative time, and lists according to active locale', async () => {
    const i18n = createI18n({
      locales: ['en-US', 'id-ID'],
      defaultLocale: 'en-US',
      initialLocale: 'en-US',
      syncDocument: false,
    });
    cleanups.push(() => i18n.dispose());

    const sampleDate = new Date(Date.UTC(2026, 7, 17, 10, 30, 0));

    const enNum = formatNumber(1234567.89);
    const enCurr = formatCurrency(150000, 'USD');
    const enDate = formatDate(sampleDate, { preset: 'medium', timeZone: 'UTC' });
    const enRel = formatRelativeTime(-2, 'day');
    const enList = formatList(['React', 'Sea', 'TypeScript']);

    expect(enNum).toBe('1,234,567.89');
    expect(enCurr).toContain('$');
    expect(enDate).toContain('2026');
    expect(enRel.toLowerCase()).toContain('days ago');
    expect(enList).toContain('and');

    await i18n.setLocale('id-ID', { persist: false });
    const idNum = formatNumber(1234567.89);
    const idCurr = formatCurrency(150000, 'IDR', { maximumFractionDigits: 0 });
    const idRel = formatRelativeTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const idList = formatList(['Satu', 'Dua', 'Tiga']);

    expect(idNum).toBe('1.234.567,89');
    expect(idCurr).toContain('Rp');
    expect(idRel.toLowerCase()).toContain('hari');
    expect(idList).toContain('dan');
  });

  it('detects preferred locale automatically across URL path, query, cookie, storage, Accept-Language, and navigator', () => {
    const supported = ['en', 'id', 'ja'] as const;

    expect(parseAcceptLanguage('fr-FR,id-ID;q=0.9,en-US;q=0.8', supported)).toBe('id');
    expect(parseAcceptLanguage('ja;q=0.7, en-GB;q=0.95', supported)).toBe('en');

    // Path prefix wins first
    expect(
      detectLocale({
        locales: supported,
        defaultLocale: 'en',
        url: 'https://example.test/id/pricing?lang=ja',
        cookieHeader: 'sea_locale=en',
        acceptLanguage: 'en-US',
      })
    ).toEqual({ locale: 'id', source: 'path', matchedPrefix: true });

    // Query param wins over cookie & header when no path prefix
    expect(
      detectLocale({
        locales: supported,
        defaultLocale: 'en',
        url: 'https://example.test/pricing?lang=ja',
        cookieHeader: 'sea_locale=id',
        acceptLanguage: 'en-US',
      })
    ).toEqual({ locale: 'ja', source: 'query', matchedPrefix: false });

    // Cookie wins over Accept-Language
    expect(
      detectLocale({
        locales: supported,
        defaultLocale: 'en',
        pathname: '/pricing',
        cookieHeader: 'other=1; sea_locale=id',
        acceptLanguage: 'ja,en;q=0.8',
      })
    ).toEqual({ locale: 'id', source: 'cookie', matchedPrefix: false });

    // Accept-Language subtag match (`id-ID` -> `id`)
    expect(
      detectLocale({
        locales: supported,
        defaultLocale: 'en',
        pathname: '/pricing',
        acceptLanguage: 'es-ES;q=0.5, id-ID;q=0.9',
      })
    ).toEqual({ locale: 'id', source: 'header', matchedPrefix: false });

    // Navigator fallback
    expect(
      detectLocale({
        locales: supported,
        defaultLocale: 'en',
        pathname: '/pricing',
        navigatorLanguages: ['ko-KR', 'ja-JP'],
      })
    ).toEqual({ locale: 'ja', source: 'navigator', matchedPrefix: false });
  });

  it('localizes, delocalizes, and switches URLs across strategies and custom routeMap slugs', () => {
    const config = {
      locales: ['en', 'id'],
      defaultLocale: 'en',
      strategy: 'prefix-always' as const,
      routeMap: {
        '/about': { en: '/about', id: '/tentang' },
        '/products/:id': { en: '/products/:id', id: '/produk/:id' },
      },
    };

    expect(matchLocalePrefix('/id/tentang', ['en', 'id'])).toEqual({
      locale: 'id',
      pathname: '/tentang',
      hadLocalePrefix: true,
    });

    expect(localizePath('/about?tab=team#lead', 'id', config)).toBe('/id/tentang?tab=team#lead');
    expect(localizePath('/products/42', 'id', config)).toBe('/id/produk/42');
    expect(switchLocalePath('/id/produk/42?view=grid', 'en', config)).toBe('/en/products/42?view=grid');
    expect(delocalizePath('/id/tentang?tab=1', ['en', 'id'], { routeMap: config.routeMap })).toBe(
      '/about?tab=1'
    );

    // prefix-except-default hides default locale prefix while keeping non-default prefixes
    const exceptDefaultConfig = { ...config, strategy: 'prefix-except-default' as const };
    expect(localizePath('/about', 'en', exceptDefaultConfig)).toBe('/about');
    expect(localizePath('/about', 'id', exceptDefaultConfig)).toBe('/id/tentang');
    expect(switchLocalePath('/id/tentang', 'en', exceptDefaultConfig)).toBe('/about');

    // no-prefix strategy
    expect(
      localizePath('/about', 'id', { locales: ['en', 'id'], defaultLocale: 'en', strategy: 'no-prefix' })
    ).toBe('/about');
  });

  it('integrates localized routes with @sea/router, syncs document lang/dir, and switches locale via navigation', async () => {
    const env = setupDomEnv('https://example.test/en/about');
    cleanups.push(env.cleanup);

    const i18n = createI18n({
      locales: ['en', 'id'],
      defaultLocale: 'en',
      initialLocale: 'en',
      routingStrategy: 'prefix-always',
      routeMap: {
        '/about': { en: '/about', id: '/tentang' },
      },
      messages: {
        en: { aboutTitle: 'About Us' },
        id: { aboutTitle: 'Tentang Kami' },
      },
    });
    cleanups.push(() => i18n.dispose());

    const baseRoutes: RouteDefinition[] = [
      {
        path: '/',
        component: () => env.doc.createElement('div'),
      },
      {
        path: '/about',
        loader: () => ({ title: i18n.t('aboutTitle') }),
        component: () => env.doc.createElement('div'),
      },
      {
        path: '*',
        component: () => env.doc.createElement('div'),
      },
    ];

    const localizedRoutes = createLocalizedRoutes(baseRoutes, {
      locales: ['en', 'id'],
      defaultLocale: 'en',
      strategy: 'prefix-always',
      routeMap: i18n.routeMap,
      i18n,
    });

    const router = createRouter({
      routes: localizedRoutes,
      history: createMemoryHistory('/en/about'),
      interceptLinks: false,
      setAsActive: true,
    });
    cleanups.push(() => router.dispose());

    const detach = i18n.attachRouter(router);
    cleanups.push(detach);

    await router.isReady();
    expect(router.currentRoute().location.pathname).toBe('/en/about');
    expect(i18n.locale()).toBe('en');
    expect(i18n.t('aboutTitle')).toBe('About Us');
    expect(env.doc.documentElement.getAttribute('lang')).toBe('en');
    expect(env.doc.documentElement.getAttribute('dir')).toBe('ltr');

    // Switch locale and navigate automatically to localized alias `/id/tentang`
    await i18n.switchLocale('id', { navigate: true });
    expect(router.currentRoute().location.pathname).toBe('/id/tentang');
    expect(i18n.locale()).toBe('id');
    expect(i18n.t('aboutTitle')).toBe('Tentang Kami');
    expect(env.doc.documentElement.getAttribute('lang')).toBe('id');
    expect(env.doc.cookie).toContain('sea_locale=id');
    expect(env.win.localStorage.getItem('sea_locale')).toBe('id');
  });

  it('provides @sea/kit server Handle middleware for auto redirects, request-scoped runWithI18n, and HTML lang/dir injection', async () => {
    const sharedMessages = {
      en: { hello: 'Hello SSR' },
      id: { hello: 'Halo SSR' },
    };

    const i18nHandle = createI18nHandle({
      locales: ['en', 'id'],
      defaultLocale: 'en',
      routingStrategy: 'prefix-always',
      redirectToLocalized: true,
      messages: sharedMessages,
    });

    // 1. Unprefixed request `/` with `Accept-Language: id-ID` redirects cleanly to `/id`
    const rootUrl = new URL('https://example.test/products?sort=popular');
    const rootEventInternal = createRequestEvent({
      request: new Request(rootUrl.href, {
        headers: { 'accept-language': 'id-ID,en;q=0.7' },
      }),
      url: rootUrl,
    });

    const redirectResp = await i18nHandle({
      event: rootEventInternal.event,
      resolve: () => text('unreachable'),
    });

    expect(redirectResp.status).toBe(302);
    expect(redirectResp.headers.get('location')).toBe('/id/products?sort=popular');
    expect(redirectResp.headers.get('vary')).toBe('Accept-Language');

    // 2. Prefixed request `/id/products` runs inside isolated runWithI18n and rewrites <html lang="id" dir="ltr">
    const idUrl = new URL('https://example.test/id/products');
    const idEventInternal = createRequestEvent({
      request: new Request(idUrl.href),
      url: idUrl,
    });

    const ssrHandle = sequence(i18nHandle);
    const htmlResp = await ssrHandle({
      event: idEventInternal.event,
      resolve: async (ev, opts) => {
        expect(ev.locals.locale).toBe('id');
        expect(ev.locals.localeDirection).toBe('ltr');
        expect(t('hello')).toBe('Halo SSR');

        const rawHtml = '<!doctype html><html lang="en"><head></head><body><h1>Halo</h1></body></html>';
        const transformed = opts?.transformPageChunk
          ? await opts.transformPageChunk({ html: rawHtml, done: true })
          : rawHtml;

        return new Response(transformed, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      },
    });

    const body = await htmlResp.text();
    expect(htmlResp.status).toBe(200);
    expect(body).toContain('<html lang="id" dir="ltr">');

    // 3. Explicit runWithI18n isolates concurrent SSR callbacks
    const i18nEn = createI18n({
      locales: ['en', 'id'],
      defaultLocale: 'en',
      initialLocale: 'en',
      messages: sharedMessages,
      syncDocument: false,
      setAsActive: false,
    });
    const out = await runWithI18n(i18nEn, async () => {
      await Promise.resolve();
      return t('hello');
    });
    expect(out).toBe('Hello SSR');
  });
});
