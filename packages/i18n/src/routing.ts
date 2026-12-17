import {
  DEFAULT_COOKIE_NAME,
  detectLocale,
  getLocaleDirection,
  normalizeLocale,
  persistBrowserLocale,
} from './locale.js';
import type {
  I18nHandleOptions,
  I18nInstance,
  LocaleCode,
  LocaleRoutingStrategy,
  LocalizedRoutePathMap,
  LocalizedRoutesOptions,
  LocalizedRoutingConfig,
  MatchLocalePrefixResult,
  RequestEventLike,
  ResolveOptionsLike,
  RouteDefinitionLike,
} from './types.js';

function normalizeBase(base?: string): string {
  if (!base || base === '/') return '/';
  const trimmed = base.trim();
  const withLead = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLead.length > 1 ? withLead.replace(/\/+$/, '') : '/';
}

function stripBase(pathname: string, base?: string): string {
  const cleanBase = normalizeBase(base);
  const safePath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (cleanBase === '/') return safePath || '/';
  if (safePath === cleanBase || safePath === `${cleanBase}/`) return '/';
  if (safePath.startsWith(`${cleanBase}/`)) {
    return safePath.slice(cleanBase.length) || '/';
  }
  return safePath || '/';
}

function applyBase(pathname: string, base?: string): string {
  const cleanBase = normalizeBase(base);
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  if (cleanBase === '/') return cleanPath;
  if (cleanPath === '/') return cleanBase;
  return `${cleanBase}${cleanPath}`;
}

function splitUrlParts(rawUrl: string): {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
} {
  let rest = rawUrl || '/';
  let hash = '';
  const hashIdx = rest.indexOf('#');
  if (hashIdx !== -1) {
    hash = rest.slice(hashIdx);
    rest = rest.slice(0, hashIdx);
  }
  let search = '';
  const queryIdx = rest.indexOf('?');
  if (queryIdx !== -1) {
    search = rest.slice(queryIdx);
    rest = rest.slice(0, queryIdx);
  }
  const pathname = rest ? (rest.startsWith('/') ? rest : `/${rest}`) : '/';
  return { pathname, search, hash };
}

function isSameLocale(a: string, b: string): boolean {
  return normalizeLocale(a).toLowerCase() === normalizeLocale(b).toLowerCase();
}

function matchPatternAndApply(
  inputPath: string,
  fromPattern: string,
  toPattern: string
): string | undefined {
  const cleanInput = inputPath === '/' ? '/' : inputPath.replace(/\/+$/, '');
  const cleanFrom = fromPattern === '/' ? '/' : fromPattern.replace(/\/+$/, '');
  const cleanTo = toPattern === '/' ? '/' : toPattern.replace(/\/+$/, '');

  if (cleanInput === cleanFrom) {
    return cleanTo || '/';
  }

  const inputSegs = cleanInput === '/' ? [] : cleanInput.slice(1).split('/');
  const fromSegs = cleanFrom === '/' ? [] : cleanFrom.slice(1).split('/');

  if (inputSegs.length !== fromSegs.length) return undefined;

  const captured: Record<string, string> = {};
  for (let i = 0; i < fromSegs.length; i++) {
    const fSeg = fromSegs[i]!;
    const iSeg = inputSegs[i]!;
    if (fSeg.startsWith(':')) {
      const paramName = fSeg.slice(1).split('=')[0]!;
      captured[paramName] = iSeg;
    } else if (fSeg !== iSeg) {
      return undefined;
    }
  }

  const toSegs = cleanTo === '/' ? [] : cleanTo.slice(1).split('/');
  const built = toSegs.map((seg) => {
    if (seg.startsWith(':')) {
      const paramName = seg.slice(1).split('=')[0]!;
      return captured[paramName] ?? seg;
    }
    return seg;
  });

  return built.length === 0 ? '/' : `/${built.join('/')}`;
}

export function resolveCanonicalPath(
  localizedPathname: string,
  locale: LocaleCode | undefined,
  routeMap?: LocalizedRoutePathMap
): string {
  const cleanPath = localizedPathname || '/';
  if (!routeMap || !locale) return cleanPath;

  for (const [canonicalPattern, localeEntries] of Object.entries(routeMap)) {
    const localizedPattern = localeEntries[locale];
    if (!localizedPattern) continue;
    const mapped = matchPatternAndApply(cleanPath, localizedPattern, canonicalPattern);
    if (mapped !== undefined) return mapped;
  }

  return cleanPath;
}

export function translateCanonicalPath(
  canonicalPathname: string,
  targetLocale: LocaleCode,
  routeMap?: LocalizedRoutePathMap
): string {
  const cleanPath = canonicalPathname || '/';
  if (!routeMap) return cleanPath;

  for (const [canonicalPattern, localeEntries] of Object.entries(routeMap)) {
    const targetPattern = localeEntries[targetLocale];
    if (!targetPattern) continue;
    const mapped = matchPatternAndApply(cleanPath, canonicalPattern, targetPattern);
    if (mapped !== undefined) return mapped;
  }

  return cleanPath;
}

/**
 * Extracts a leading locale segment from a pathname (e.g. `/id/about` -> `{ locale: 'id', pathname: '/about', hadLocalePrefix: true }`).
 */
export function matchLocalePrefix(
  pathname: string,
  locales: readonly LocaleCode[]
): MatchLocalePrefixResult {
  const safePath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const trimmed = safePath.replace(/^\/+/, '');
  if (!trimmed) {
    return { locale: undefined, pathname: '/', hadLocalePrefix: false };
  }

  const slashIdx = trimmed.indexOf('/');
  const firstSeg = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  const rest = slashIdx === -1 ? '/' : trimmed.slice(slashIdx) || '/';

  for (const loc of locales) {
    if (isSameLocale(firstSeg, loc)) {
      return {
        locale: loc,
        pathname: rest,
        hadLocalePrefix: true,
      };
    }
  }

  return {
    locale: undefined,
    pathname: safePath,
    hadLocalePrefix: false,
  };
}

/**
 * Removes any locale prefix (and optional base path) from a URL while preserving query/hash.
 */
export function delocalizePath(
  fullPath: string,
  locales: readonly LocaleCode[],
  options: { readonly base?: string; readonly routeMap?: LocalizedRoutePathMap } = {}
): string {
  const { pathname, search, hash } = splitUrlParts(fullPath);
  const withoutBase = stripBase(pathname, options.base);
  const matched = matchLocalePrefix(withoutBase, locales);
  const canonical = resolveCanonicalPath(matched.pathname, matched.locale, options.routeMap);
  return `${canonical}${search}${hash}`;
}

/**
 * Builds a localized URL path according to the configured routing strategy (`prefix-always`, `prefix-except-default`, or `no-prefix`).
 */
export function localizePath(
  fullPath: string,
  targetLocale: LocaleCode,
  config: LocalizedRoutingConfig
): string {
  const strategy: LocaleRoutingStrategy = config.strategy ?? 'prefix-always';
  const { pathname, search, hash } = splitUrlParts(fullPath);
  const withoutBase = stripBase(pathname, config.base);
  const matched = matchLocalePrefix(withoutBase, config.locales);
  const canonicalPath = resolveCanonicalPath(
    matched.pathname,
    matched.locale ?? config.defaultLocale,
    config.routeMap
  );
  const translatedPath = translateCanonicalPath(canonicalPath, targetLocale, config.routeMap);

  let localizedPathname: string;
  if (
    strategy === 'no-prefix' ||
    (strategy === 'prefix-except-default' && isSameLocale(targetLocale, config.defaultLocale))
  ) {
    localizedPathname = translatedPath;
  } else {
    localizedPathname =
      translatedPath === '/'
        ? `/${targetLocale}`
        : `/${targetLocale}${translatedPath.startsWith('/') ? translatedPath : `/${translatedPath}`}`;
  }

  return `${applyBase(localizedPathname, config.base)}${search}${hash}`;
}

/**
 * Transforms an existing localized (or unlocalized) URL into the target locale equivalent.
 */
export function switchLocalePath(
  currentFullPath: string,
  targetLocale: LocaleCode,
  config: LocalizedRoutingConfig
): string {
  return localizePath(currentFullPath, targetLocale, config);
}

function prefixRoutePattern(pattern: string, locale: LocaleCode): string {
  if (pattern === '*' || pattern === '/*') return pattern;
  if (pattern === '/' || pattern === '') return `/${locale}`;
  const clean = pattern.startsWith('/') ? pattern : `/${pattern}`;
  return `/${locale}${clean}`;
}

function localizeRouteDefinitionTree(
  route: RouteDefinitionLike,
  locale: LocaleCode,
  includePrefix: boolean,
  options: LocalizedRoutesOptions,
  isChild = false
): RouteDefinitionLike {
  const canonicalPath = route.path;
  let nextPath = canonicalPath;

  if (canonicalPath !== undefined && canonicalPath !== '*' && canonicalPath !== '/*') {
    if (!isChild) {
      const translated = translateCanonicalPath(canonicalPath, locale, options.routeMap);
      nextPath = includePrefix ? prefixRoutePattern(translated, locale) : translated;
    } else if (canonicalPath.startsWith('/')) {
      const translated = translateCanonicalPath(canonicalPath, locale, options.routeMap);
      nextPath = includePrefix ? prefixRoutePattern(translated, locale) : translated;
    }
  }

  const syncLocaleOnMatch = options.syncLocaleOnMatch ?? true;
  const origGuard = route.guard;
  const origLoader = route.loader;

  const wrappedGuard =
    syncLocaleOnMatch && options.i18n
      ? async (args: unknown) => {
          if (options.i18n && options.i18n.locale() !== locale) {
            await options.i18n.setLocale(locale, { navigate: false, persist: false });
          }
          return origGuard ? origGuard(args) : undefined;
        }
      : origGuard;

  const wrappedLoader =
    syncLocaleOnMatch && options.i18n
      ? async (args: unknown) => {
          if (options.i18n && options.i18n.locale() !== locale) {
            await options.i18n.setLocale(locale, { navigate: false, persist: false });
          }
          return origLoader ? origLoader(args) : undefined;
        }
      : origLoader;

  const nextChildren = route.children
    ? route.children.map((child) =>
        localizeRouteDefinitionTree(child, locale, includePrefix, options, true)
      )
    : undefined;

  return {
    ...route,
    id: route.id ? `${route.id}__${locale}` : undefined,
    ...(nextPath !== undefined ? { path: nextPath } : {}),
    guard: wrappedGuard,
    loader: wrappedLoader,
    meta: {
      ...(route.meta ?? {}),
      locale,
      ...(canonicalPath !== undefined ? { canonicalPath } : {}),
    },
    ...(nextChildren ? { children: nextChildren } : {}),
  };
}

/**
 * Expands Sea Router `RouteDefinition` entries into localized routes (e.g. `/id/...`, `/en/...`),
 * attaching locale metadata and automatic locale synchronization hooks.
 */
export function createLocalizedRoutes<TRoute extends RouteDefinitionLike>(
  routes: readonly TRoute[],
  options: LocalizedRoutesOptions
): TRoute[] {
  const strategy: LocaleRoutingStrategy = options.strategy ?? 'prefix-always';
  const result: RouteDefinitionLike[] = [];
  let notFoundRoute: RouteDefinitionLike | undefined;

  const contentRoutes: RouteDefinitionLike[] = [];
  for (const route of routes) {
    if (route.path === '*' || route.path === '/*') {
      if (!notFoundRoute) notFoundRoute = route;
      continue;
    }
    contentRoutes.push(route);
  }

  if (strategy === 'no-prefix') {
    for (const route of contentRoutes) {
      result.push(localizeRouteDefinitionTree(route, options.defaultLocale, false, options));
    }
  } else {
    for (const locale of options.locales) {
      const includePrefix =
        strategy === 'prefix-always' || !isSameLocale(locale, options.defaultLocale);
      for (const route of contentRoutes) {
        result.push(localizeRouteDefinitionTree(route, locale, includePrefix, options));
      }
    }
  }

  if (notFoundRoute && options.includeNotFound !== false) {
    result.push(notFoundRoute);
  }

  return result as TRoute[];
}

const I18N_RUNTIME_KEY = Symbol.for('@sea/i18n.runtimeContext');

interface GlobalI18nRuntimeState {
  activeI18n: I18nInstance | null;
  stack: I18nInstance[];
}

export function getGlobalI18nRuntimeState(): GlobalI18nRuntimeState {
  const g = globalThis as Record<symbol, unknown>;
  let state = g[I18N_RUNTIME_KEY] as GlobalI18nRuntimeState | undefined;
  if (!state) {
    state = { activeI18n: null, stack: [] };
    g[I18N_RUNTIME_KEY] = state;
  }
  return state;
}

export function setActiveI18n(instance: I18nInstance | null): void {
  getGlobalI18nRuntimeState().activeI18n = instance;
}

export function getActiveI18n(): I18nInstance | null {
  const state = getGlobalI18nRuntimeState();
  if (state.stack.length > 0) {
    return state.stack[state.stack.length - 1] ?? null;
  }
  return state.activeI18n;
}

/**
 * Executes a callback (sync or async) with a specific `I18nInstance` bound as active,
 * guaranteeing request-level locale isolation during SSR.
 */
export function runWithI18n<T>(instance: I18nInstance, fn: () => T): T {
  const state = getGlobalI18nRuntimeState();
  state.stack.push(instance);
  let popped = false;
  const pop = (): void => {
    if (!popped) {
      popped = true;
      state.stack.pop();
    }
  };
  try {
    const res = fn();
    if (
      res !== null &&
      (typeof res === 'object' || typeof res === 'function') &&
      typeof (res as unknown as PromiseLike<unknown>).then === 'function'
    ) {
      return Promise.resolve(res).finally(pop) as unknown as T;
    }
    pop();
    return res;
  } catch (err) {
    pop();
    throw err;
  }
}

function shouldIgnorePathname(pathname: string, ignorePaths?: readonly (string | RegExp)[]): boolean {
  if (pathname.startsWith('/_sea/') || pathname.startsWith('/api/')) {
    return true;
  }
  if (!ignorePaths) return false;
  for (const rule of ignorePaths) {
    if (typeof rule === 'string') {
      if (pathname === rule || pathname.startsWith(rule)) return true;
    } else if (rule.test(pathname)) {
      return true;
    }
  }
  return false;
}

function injectHtmlLangAndDir(html: string, locale: LocaleCode, dir: 'ltr' | 'rtl'): string {
  return html.replace(/<html(\b[^>]*)>/i, (full, rawAttrs: string) => {
    let attrs = rawAttrs ?? '';
    if (/\blang\s*=\s*["'][^"']*["']/i.test(attrs)) {
      attrs = attrs.replace(/\blang\s*=\s*["'][^"']*["']/i, `lang="${locale}"`);
    } else {
      attrs = `${attrs} lang="${locale}"`;
    }
    if (/\bdir\s*=\s*["'][^"']*["']/i.test(attrs)) {
      attrs = attrs.replace(/\bdir\s*=\s*["'][^"']*["']/i, `dir="${dir}"`);
    } else {
      attrs = `${attrs} dir="${dir}"`;
    }
    return `<html${attrs}>`;
  });
}

/**
 * Creates a `@sea/kit` server `Handle` middleware for automatic language detection,
 * optional localized path redirects (`/about` -> `/id/about`), request-scoped `runWithI18n`,
 * cookie persistence, and automatic `<html lang="..." dir="...">` injection.
 */
export function createI18nHandle(
  options: I18nHandleOptions,
  createScopedInstance?: (locale: LocaleCode) => I18nInstance
): import('./types.js').I18nHandle {
  const strategy: LocaleRoutingStrategy = options.routingStrategy ?? 'prefix-always';
  const redirectToLocalized = options.redirectToLocalized ?? false;
  const redirectStatus = options.redirectStatus ?? 302;
  const syncHtmlAttributes = options.syncHtmlAttributes ?? true;
  const cookieName = options.detection?.cookieName ?? DEFAULT_COOKIE_NAME;
  const cookieMaxAge = options.detection?.cookieMaxAge ?? 60 * 60 * 24 * 365;
  const cookiePath = options.detection?.cookiePath ?? '/';

  return async <
    TEvent extends RequestEventLike = RequestEventLike,
    TOpts extends ResolveOptionsLike = ResolveOptionsLike
  >({
    event,
    resolve,
  }: {
    event: TEvent;
    resolve: (event: TEvent, opts?: TOpts) => Response | Promise<Response>;
  }) => {
    const pathnameWithoutBase = stripBase(event.url.pathname, options.base);
    if (shouldIgnorePathname(pathnameWithoutBase, options.ignorePaths)) {
      return resolve(event);
    }

    const detected = detectLocale({
      locales: options.locales,
      defaultLocale: options.defaultLocale,
      pathname: pathnameWithoutBase,
      search: event.url.search,
      headers: event.request.headers,
      detection: options.detection,
    });

    if (redirectToLocalized && event.request.method === 'GET') {
      if (strategy === 'prefix-always' && !detected.matchedPrefix) {
        const location = localizePath(
          `${pathnameWithoutBase}${event.url.search}`,
          detected.locale,
          {
            locales: options.locales,
            defaultLocale: options.defaultLocale,
            strategy,
            base: options.base,
            routeMap: options.routeMap,
          }
        );
        const headers = new Headers({ Location: location });
        if (detected.source === 'header') {
          headers.set('Vary', 'Accept-Language');
        }
        return new Response(null, { status: redirectStatus, headers });
      }

      if (
        strategy === 'prefix-except-default' &&
        detected.matchedPrefix &&
        isSameLocale(detected.locale, options.defaultLocale)
      ) {
        const location = localizePath(
          `${pathnameWithoutBase}${event.url.search}`,
          options.defaultLocale,
          {
            locales: options.locales,
            defaultLocale: options.defaultLocale,
            strategy,
            base: options.base,
            routeMap: options.routeMap,
          }
        );
        return new Response(null, {
          status: redirectStatus,
          headers: { Location: location },
        });
      }
    }

    const dir = getLocaleDirection(detected.locale, options.rtlLocales);
    event.locals.locale = detected.locale;
    event.locals.localeDirection = dir;
    event.locals.localeSource = detected.source;

    if (detected.source === 'header') {
      event.setHeaders({ Vary: 'Accept-Language' });
    }

    const shouldPersist =
      options.persistCookie ??
      (detected.source === 'path' || detected.source === 'query');
    if (shouldPersist) {
      event.cookies.set(cookieName, detected.locale, {
        path: cookiePath,
        maxAge: cookieMaxAge,
        httpOnly: false,
        sameSite: 'lax',
      });
    }

    let scopedInstance: I18nInstance | undefined;
    if (createScopedInstance) {
      scopedInstance = createScopedInstance(detected.locale);
      await scopedInstance.loadLocale(detected.locale);
      event.locals.i18n = scopedInstance;
    } else if (options.i18n) {
      await options.i18n.setLocale(detected.locale, { navigate: false, persist: false });
      scopedInstance = options.i18n;
      event.locals.i18n = options.i18n;
    }

    const resolveOpts = (syncHtmlAttributes
      ? {
          transformPageChunk: ({ html }: { html: string; done: boolean }) =>
            injectHtmlLangAndDir(html, detected.locale, dir),
        }
      : undefined) as TOpts | undefined;

    if (scopedInstance) {
      return runWithI18n(scopedInstance, () => resolve(event, resolveOpts));
    }

    return resolve(event, resolveOpts);
  };
}

export { persistBrowserLocale };
