import { batch, computed, createRoot, effect, flushSync, signal } from '@sea/reactivity';
import {
  formatCurrencyWithLocale,
  formatDateWithLocale,
  formatListWithLocale,
  formatNumberWithLocale,
  formatRelativeTimeWithLocale,
  formatTimeWithLocale,
} from './format.js';
import {
  detectLocale,
  getLocaleDirection,
  matchSupportedLocale,
  persistBrowserLocale,
} from './locale.js';
import {
  createI18nHandle as createBaseI18nHandle,
  delocalizePath,
  getActiveI18n,
  localizePath,
  matchLocalePrefix,
  runWithI18n,
  setActiveI18n,
  switchLocalePath,
} from './routing.js';
import { lookupMessage, mergeDictionaries, resolveTranslation } from './translate.js';
import type {
  DateFormatPreset,
  FormatCurrencyOptions,
  FormatDateOptions,
  FormatListOptions,
  FormatNumberOptions,
  FormatRelativeTimeOptions,
  I18nHandle,
  I18nHandleOptions,
  I18nInstance,
  I18nOptions,
  LocaleCode,
  LocaleMessages,
  MessageDictionary,
  NumberFormatPreset,
  RouterLike,
  SwitchLocaleOptions,
  TranslateOptions,
  TranslationParams,
} from './types.js';

const ROUTER_STATE_KEY = Symbol.for('@sea/router.runtimeContext');

function getOptionalActiveRouter(): RouterLike | null {
  const g = globalThis as Record<symbol, unknown>;
  const state = g[ROUTER_STATE_KEY] as
    | { activeRouter?: RouterLike | null; routerStack?: RouterLike[] }
    | undefined;
  if (!state) return null;
  if (state.routerStack && state.routerStack.length > 0) {
    return state.routerStack[state.routerStack.length - 1] ?? null;
  }
  return state.activeRouter ?? null;
}

function cloneMessagesMap(input?: LocaleMessages): LocaleMessages {
  const out: LocaleMessages = {};
  if (!input) return out;
  for (const [loc, dict] of Object.entries(input)) {
    out[loc] = mergeDictionaries(undefined, dict);
  }
  return out;
}

/**
 * Creates a reactive i18n controller supporting nested dictionaries, pluralization,
 * lazy locale loading, Intl date/number/currency/relative-time formatting, automatic
 * browser/URL language detection, and `@sea/router` localized route synchronization.
 */
export function createI18n(options: I18nOptions): I18nInstance {
  const locales = [...options.locales];
  const defaultLocale = options.defaultLocale;
  const fallbackLocale = options.fallbackLocale ?? defaultLocale;
  const routingStrategy = options.routingStrategy ?? 'prefix-always';
  const base = options.base ?? '/';
  const syncDocument = options.syncDocument ?? true;
  const setAsActiveOpt = options.setAsActive ?? true;

  const detectedInitial =
    options.initialLocale ??
    detectLocale({
      locales,
      defaultLocale,
      detection: options.detection,
    }).locale;

  const resolvedInitialLocale =
    matchSupportedLocale(detectedInitial, locales) ?? defaultLocale;

  const localeSig = signal<LocaleCode>(resolvedInitialLocale);
  const messagesSig = signal<LocaleMessages>(cloneMessagesMap(options.messages));
  const loadingCountSig = signal<number>(0);

  const dirComputed = computed(() =>
    getLocaleDirection(localeSig.get(), options.rtlLocales)
  );
  const isLoadingComputed = computed(() => loadingCountSig.get() > 0);
  const loadedLocalesComputed = computed(() => Object.keys(messagesSig.get()));

  const inFlightLoads = new Map<LocaleCode, Promise<void>>();
  const loadedByLoader = new Set<LocaleCode>(
    Object.keys(options.messages ?? {})
  );

  let attachedRouter: RouterLike | null = options.router ?? null;
  let detachRouterCleanup: (() => void) | null = null;
  let disposeDocumentSync: (() => void) | null = null;

  const applyDocumentAttributes = (loc: LocaleCode): void => {
    if (!syncDocument || typeof document === 'undefined' || !document.documentElement) {
      return;
    }
    const dir = getLocaleDirection(loc, options.rtlLocales);
    document.documentElement.setAttribute('lang', loc);
    document.documentElement.setAttribute('dir', dir);
  };

  if (syncDocument && typeof document !== 'undefined') {
    createRoot((dispose) => {
      disposeDocumentSync = dispose;
      effect(() => {
        applyDocumentAttributes(localeSig.get());
      });
    });
  }

  const loadLocale = async (targetLocale: LocaleCode): Promise<void> => {
    const matched = matchSupportedLocale(targetLocale, locales) ?? targetLocale;
    const loader = options.loaders?.[matched];
    if (!loader || loadedByLoader.has(matched)) {
      return;
    }

    const existingPromise = inFlightLoads.get(matched);
    if (existingPromise) {
      return existingPromise;
    }

    loadingCountSig.set(loadingCountSig.peek() + 1);
    const loadPromise = (async () => {
      try {
        const mod = await loader(matched);
        const dict =
          mod && typeof mod === 'object' && 'default' in mod
            ? (mod as { readonly default: MessageDictionary }).default
            : (mod as MessageDictionary);
        if (dict && typeof dict === 'object') {
          const prevMap = messagesSig.peek();
          messagesSig.set({
            ...prevMap,
            [matched]: mergeDictionaries(prevMap[matched], dict),
          });
        }
        loadedByLoader.add(matched);
      } finally {
        inFlightLoads.delete(matched);
        loadingCountSig.set(Math.max(0, loadingCountSig.peek() - 1));
        flushSync();
      }
    })();

    inFlightLoads.set(matched, loadPromise);
    return loadPromise;
  };

  const addMessages = (targetLocale: LocaleCode, dictionary: MessageDictionary): void => {
    const prevMap = messagesSig.peek();
    messagesSig.set({
      ...prevMap,
      [targetLocale]: mergeDictionaries(prevMap[targetLocale], dictionary),
    });
    loadedByLoader.add(targetLocale);
    flushSync();
  };

  const setLocale = async (
    nextLocale: LocaleCode,
    opts: SwitchLocaleOptions = {}
  ): Promise<LocaleCode> => {
    const target = matchSupportedLocale(nextLocale, locales) ?? defaultLocale;
    await loadLocale(target);

    batch(() => {
      localeSig.set(target);
    });
    flushSync();

    applyDocumentAttributes(target);

    if (opts.persist !== false) {
      persistBrowserLocale(target, options.detection);
    }

    if (opts.navigate) {
      const router = attachedRouter ?? getOptionalActiveRouter();
      if (router) {
        const currentFullPath = router.currentRoute().location.fullPath;
        const nextUrl = switchLocalePath(currentFullPath, target, {
          locales,
          defaultLocale,
          strategy: routingStrategy,
          base,
          routeMap: options.routeMap,
        });
        if (nextUrl !== currentFullPath) {
          await router.navigate(nextUrl, { replace: opts.replace });
        }
      }
    }

    return target;
  };

  const routingConfig = {
    locales,
    defaultLocale,
    strategy: routingStrategy,
    base,
    routeMap: options.routeMap,
  };

  const instance: I18nInstance = {
    locales,
    defaultLocale,
    fallbackLocale,
    routingStrategy,
    base,
    routeMap: options.routeMap,

    locale: () => localeSig.get(),
    dir: () => dirComputed.get(),
    isLoading: () => isLoadingComputed.get(),
    loadedLocales: () => loadedLocalesComputed.get(),
    messages: () => messagesSig.get(),

    setLocale,
    switchLocale: (nextLocale, opts = { navigate: true }) =>
      setLocale(nextLocale, { navigate: true, ...opts }),

    loadLocale,
    addMessages,

    hasMessage(key: string, targetLocale?: LocaleCode): boolean {
      const dict = messagesSig.get()[targetLocale ?? localeSig.get()];
      if (lookupMessage(dict, key) !== undefined) return true;
      if (!targetLocale && fallbackLocale) {
        return lookupMessage(messagesSig.get()[fallbackLocale], key) !== undefined;
      }
      return false;
    },

    t(key: string, paramsOrOptions?: TranslationParams | TranslateOptions): string {
      let targetLocale = localeSig.get();
      let count: number | undefined;
      let defaultValue: string | undefined;
      let params: TranslationParams | undefined;

      if (paramsOrOptions) {
        const maybeOpts = paramsOrOptions as TranslateOptions;
        if (
          'locale' in maybeOpts ||
          'defaultValue' in maybeOpts ||
          'params' in maybeOpts
        ) {
          if (maybeOpts.locale) targetLocale = maybeOpts.locale;
          if (typeof maybeOpts.count === 'number') count = maybeOpts.count;
          if (typeof maybeOpts.defaultValue === 'string') defaultValue = maybeOpts.defaultValue;
          params = maybeOpts.params;
        } else {
          params = paramsOrOptions as TranslationParams;
          if (typeof params.count === 'number') {
            count = params.count;
          }
        }
      }

      return resolveTranslation({
        key,
        locale: targetLocale,
        fallbackLocale,
        messages: messagesSig.get(),
        count,
        params,
        defaultValue,
        missingKeyHandler: options.missingKeyHandler,
      });
    },

    localizePath(path: string, targetLocale?: LocaleCode): string {
      return localizePath(path, targetLocale ?? localeSig.get(), routingConfig);
    },

    delocalizePath(path: string): string {
      return delocalizePath(path, locales, {
        base,
        routeMap: options.routeMap,
      });
    },

    switchLocalePath(fullPath: string, targetLocale: LocaleCode): string {
      return switchLocalePath(fullPath, targetLocale, routingConfig);
    },

    formatDate(
      value: Date | number | string,
      opts?: FormatDateOptions | DateFormatPreset
    ): string {
      return formatDateWithLocale(localeSig.get(), value, opts);
    },

    formatTime(
      value: Date | number | string,
      opts?: FormatDateOptions | DateFormatPreset
    ): string {
      return formatTimeWithLocale(localeSig.get(), value, opts);
    },

    formatNumber(
      value: number,
      opts?: FormatNumberOptions | NumberFormatPreset
    ): string {
      return formatNumberWithLocale(localeSig.get(), value, opts);
    },

    formatCurrency(
      value: number,
      currency: string,
      opts?: FormatCurrencyOptions
    ): string {
      return formatCurrencyWithLocale(localeSig.get(), value, currency, opts);
    },

    formatRelativeTime(
      value: Date | number,
      unitOrOptions?: Intl.RelativeTimeFormatUnit | FormatRelativeTimeOptions,
      opts?: FormatRelativeTimeOptions
    ): string {
      return formatRelativeTimeWithLocale(localeSig.get(), value, unitOrOptions, opts);
    },

    formatList(items: Iterable<string>, opts?: FormatListOptions): string {
      return formatListWithLocale(localeSig.get(), items, opts);
    },

    attachRouter(router: RouterLike): () => void {
      detachRouterCleanup?.();
      attachedRouter = router;

      let disposeEffect: (() => void) | null = null;
      createRoot((dispose) => {
        disposeEffect = dispose;
        effect(() => {
          const matched = router.currentRoute();
          const metaLocale =
            matched.meta && typeof matched.meta.locale === 'string'
              ? matched.meta.locale
              : undefined;
          const prefixLocale = matchLocalePrefix(matched.location.pathname, locales).locale;
          const routeLocale = metaLocale ?? prefixLocale;
          if (routeLocale && routeLocale !== localeSig.peek()) {
            void setLocale(routeLocale, { navigate: false, persist: false });
          }
        });
      });

      const cleanup = (): void => {
        disposeEffect?.();
        if (attachedRouter === router) {
          attachedRouter = null;
        }
        if (detachRouterCleanup === cleanup) {
          detachRouterCleanup = null;
        }
      };

      detachRouterCleanup = cleanup;
      return cleanup;
    },

    dispose(): void {
      detachRouterCleanup?.();
      disposeDocumentSync?.();
      if (getActiveI18n() === instance) {
        setActiveI18n(null);
      }
    },
  };

  if (options.router) {
    instance.attachRouter(options.router);
  }

  if (setAsActiveOpt) {
    setActiveI18n(instance);
  }

  return instance;
}

function requireActiveI18n(caller: string): I18nInstance {
  const active = getActiveI18n();
  if (!active) {
    throw new Error(
      `${caller}() was called without an active i18n instance. Create one with createI18n() first.`
    );
  }
  return active;
}

export function useI18n(): I18nInstance {
  return requireActiveI18n('useI18n');
}

export function useLocale(): () => LocaleCode {
  const inst = requireActiveI18n('useLocale');
  return () => inst.locale();
}

export function useT(): I18nInstance['t'] {
  const inst = requireActiveI18n('useT');
  return (key, paramsOrOptions) => inst.t(key, paramsOrOptions);
}

export function t(key: string, paramsOrOptions?: TranslationParams | TranslateOptions): string {
  return requireActiveI18n('t').t(key, paramsOrOptions);
}

export function formatDate(
  value: Date | number | string,
  options?: FormatDateOptions | DateFormatPreset
): string {
  return requireActiveI18n('formatDate').formatDate(value, options);
}

export function formatTime(
  value: Date | number | string,
  options?: FormatDateOptions | DateFormatPreset
): string {
  return requireActiveI18n('formatTime').formatTime(value, options);
}

export function formatNumber(
  value: number,
  options?: FormatNumberOptions | NumberFormatPreset
): string {
  return requireActiveI18n('formatNumber').formatNumber(value, options);
}

export function formatCurrency(
  value: number,
  currency: string,
  options?: FormatCurrencyOptions
): string {
  return requireActiveI18n('formatCurrency').formatCurrency(value, currency, options);
}

export function formatRelativeTime(
  value: Date | number,
  unitOrOptions?: Intl.RelativeTimeFormatUnit | FormatRelativeTimeOptions,
  options?: FormatRelativeTimeOptions
): string {
  return requireActiveI18n('formatRelativeTime').formatRelativeTime(
    value,
    unitOrOptions,
    options
  );
}

export function formatList(items: Iterable<string>, options?: FormatListOptions): string {
  return requireActiveI18n('formatList').formatList(items, options);
}

/**
 * Creates a `@sea/kit` server `Handle` middleware wired automatically to request-scoped `createI18n` instances.
 */
export function createI18nHandle(
  options: I18nHandleOptions
): I18nHandle {
  return createBaseI18nHandle(options, (detectedLocale) =>
    createI18n({
      locales: options.locales,
      defaultLocale: options.defaultLocale,
      fallbackLocale: options.fallbackLocale,
      initialLocale: detectedLocale,
      messages: options.messages ?? options.i18n?.messages(),
      loaders: options.loaders,
      routingStrategy: options.routingStrategy,
      base: options.base,
      routeMap: options.routeMap,
      rtlLocales: options.rtlLocales,
      detection: options.detection,
      syncDocument: false,
      setAsActive: false,
    })
  );
}

export { getActiveI18n, runWithI18n, setActiveI18n };
