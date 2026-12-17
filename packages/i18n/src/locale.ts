import type {
  DetectSource,
  LocaleCode,
  LocaleDetectionConfig,
  LocaleDetectionInput,
  LocaleDetectionResult,
  TextDirection,
} from './types.js';

const DEFAULT_RTL_BASE_LANGS = new Set([
  'ar',
  'arc',
  'dv',
  'fa',
  'ha',
  'he',
  'iw',
  'khw',
  'ks',
  'ku',
  'ps',
  'sd',
  'ug',
  'ur',
  'yi',
]);

export const DEFAULT_DETECTION_ORDER: readonly DetectSource[] = [
  'path',
  'query',
  'cookie',
  'storage',
  'header',
  'navigator',
];

export const DEFAULT_COOKIE_NAME = 'sea_locale';
export const DEFAULT_STORAGE_KEY = 'sea_locale';
export const DEFAULT_QUERY_PARAM = 'lang';

export function normalizeLocale(locale: string): string {
  return locale.trim().replace(/_/g, '-');
}

export function getBaseLanguage(locale: string): string {
  const norm = normalizeLocale(locale).toLowerCase();
  const dashIdx = norm.indexOf('-');
  return dashIdx === -1 ? norm : norm.slice(0, dashIdx);
}

export function isRtlLocale(locale: LocaleCode, customRtlLocales?: readonly LocaleCode[]): boolean {
  const norm = normalizeLocale(locale).toLowerCase();
  if (customRtlLocales) {
    for (const rtl of customRtlLocales) {
      const target = normalizeLocale(rtl).toLowerCase();
      if (target === norm || getBaseLanguage(target) === getBaseLanguage(norm)) {
        return true;
      }
    }
  }
  return DEFAULT_RTL_BASE_LANGS.has(getBaseLanguage(norm));
}

export function getLocaleDirection(
  locale: LocaleCode,
  customRtlLocales?: readonly LocaleCode[]
): TextDirection {
  return isRtlLocale(locale, customRtlLocales) ? 'rtl' : 'ltr';
}

/**
 * Matches a candidate locale tag (e.g. "en-US", "id_ID", "id") against supported locales.
 * Performs exact (case-insensitive) match first, then base language subtag match.
 */
export function matchSupportedLocale(
  candidate: string | null | undefined,
  supportedLocales: readonly LocaleCode[]
): LocaleCode | undefined {
  if (!candidate || typeof candidate !== 'string') return undefined;
  const cleaned = normalizeLocale(candidate);
  if (!cleaned || cleaned === '*') return undefined;

  const lowerCandidate = cleaned.toLowerCase();
  for (const supported of supportedLocales) {
    if (normalizeLocale(supported).toLowerCase() === lowerCandidate) {
      return supported;
    }
  }

  const candidateBase = getBaseLanguage(cleaned);
  for (const supported of supportedLocales) {
    if (getBaseLanguage(supported) === candidateBase) {
      return supported;
    }
  }

  return undefined;
}

export function negotiateLocale(
  candidates: readonly (string | null | undefined)[],
  supportedLocales: readonly LocaleCode[],
  defaultLocale: LocaleCode
): LocaleCode {
  for (const candidate of candidates) {
    const matched = matchSupportedLocale(candidate, supportedLocales);
    if (matched) return matched;
  }
  return defaultLocale;
}

export interface AcceptLanguageEntry {
  readonly tag: string;
  readonly quality: number;
}

/**
 * Parses an HTTP Accept-Language header sorted descending by quality factor (`q=`).
 */
export function parseAcceptLanguageHeader(header: string | null | undefined): AcceptLanguageEntry[] {
  if (!header || typeof header !== 'string') return [];

  const entries: Array<AcceptLanguageEntry & { readonly index: number }> = [];
  const parts = header.split(',');

  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i]?.trim();
    if (!raw) continue;
    const segments = raw.split(';');
    const tag = segments[0]?.trim();
    if (!tag) continue;

    let quality = 1.0;
    for (let j = 1; j < segments.length; j++) {
      const param = segments[j]?.trim().toLowerCase();
      if (param && param.startsWith('q=')) {
        const parsedQ = Number(param.slice(2));
        if (Number.isFinite(parsedQ) && parsedQ >= 0 && parsedQ <= 1) {
          quality = parsedQ;
        }
      }
    }

    if (quality > 0) {
      entries.push({ tag, quality, index: i });
    }
  }

  entries.sort((a, b) => {
    if (b.quality !== a.quality) return b.quality - a.quality;
    return a.index - b.index;
  });

  return entries.map(({ tag, quality }) => ({ tag, quality }));
}

export function parseAcceptLanguage(
  header: string | null | undefined,
  supportedLocales: readonly LocaleCode[],
  defaultLocale?: LocaleCode
): LocaleCode | undefined {
  const entries = parseAcceptLanguageHeader(header);
  for (const entry of entries) {
    const matched = matchSupportedLocale(entry.tag, supportedLocales);
    if (matched) return matched;
  }
  return defaultLocale;
}

export function readCookieValue(cookieHeader: string | null | undefined, name: string): string | undefined {
  if (!cookieHeader || !name) return undefined;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (key !== name) continue;
    let val = trimmed.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1);
    }
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  }
  return undefined;
}

export function persistBrowserLocale(
  locale: LocaleCode,
  detection: LocaleDetectionConfig = {}
): void {
  const cookieName = detection.cookieName ?? DEFAULT_COOKIE_NAME;
  const storageKey = detection.storageKey ?? DEFAULT_STORAGE_KEY;
  const maxAge = detection.cookieMaxAge ?? 60 * 60 * 24 * 365;
  const cookiePath = detection.cookiePath ?? '/';

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, locale);
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  if (typeof document !== 'undefined') {
    try {
      const safePath = /[\r\n;]/.test(cookiePath) ? '/' : cookiePath;
      document.cookie = `${cookieName}=${encodeURIComponent(locale)}; Path=${safePath}; Max-Age=${Math.trunc(maxAge)}; SameSite=Lax`;
    } catch {
      // Ignore environments without writable document.cookie
    }
  }
}

function readHeaderValue(
  headers: Headers | Readonly<Record<string, string | undefined>> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name) ?? undefined;
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Record<string, string | undefined>)) {
    if (k.toLowerCase() === lower && typeof v === 'string') {
      return v;
    }
  }
  return undefined;
}

function extractUrlParts(input: LocaleDetectionInput): {
  readonly pathname: string;
  readonly search: string;
} {
  if (input.url) {
    try {
      const parsed =
        input.url instanceof URL
          ? input.url
          : new URL(input.url, 'http://localhost');
      return {
        pathname: input.pathname ?? parsed.pathname,
        search: input.search ?? parsed.search,
      };
    } catch {
      // Fallback below
    }
  }
  if (input.pathname !== undefined || input.search !== undefined) {
    return {
      pathname: input.pathname ?? '/',
      search: input.search ?? '',
    };
  }
  if (typeof window !== 'undefined' && window.location) {
    return {
      pathname: window.location.pathname || '/',
      search: window.location.search || '',
    };
  }
  return { pathname: '/', search: '' };
}

function matchPathLocaleSegment(
  pathname: string,
  supportedLocales: readonly LocaleCode[]
): LocaleCode | undefined {
  const trimmed = pathname.replace(/^\/+/, '');
  if (!trimmed) return undefined;
  const slashIdx = trimmed.indexOf('/');
  const firstSegment = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  if (!firstSegment) return undefined;

  // For path prefixes, require exact match (case-insensitive) so random words don't falsely match base subtags,
  // unless supported locale itself is exact match
  const lower = normalizeLocale(firstSegment).toLowerCase();
  for (const loc of supportedLocales) {
    if (normalizeLocale(loc).toLowerCase() === lower) {
      return loc;
    }
  }
  return undefined;
}

/**
 * Automatically detects the active locale across configurable sources:
 * URL path prefix (`/id/...`), query param (`?lang=id`), cookie, localStorage,
 * `Accept-Language` HTTP header, and browser `navigator.languages`.
 */
export function detectLocale(input: LocaleDetectionInput): LocaleDetectionResult {
  const { locales, defaultLocale, detection = {} } = input;
  const order = detection.order ?? DEFAULT_DETECTION_ORDER;
  const queryParam = detection.queryParam ?? DEFAULT_QUERY_PARAM;
  const cookieName = detection.cookieName ?? DEFAULT_COOKIE_NAME;
  const storageKey = detection.storageKey ?? DEFAULT_STORAGE_KEY;

  const { pathname, search } = extractUrlParts(input);

  for (const source of order) {
    if (source === 'path') {
      const pathLocale = matchPathLocaleSegment(pathname, locales);
      if (pathLocale) {
        return { locale: pathLocale, source: 'path', matchedPrefix: true };
      }
      continue;
    }

    if (source === 'query') {
      if (search) {
        const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
        const rawQuery = params.get(queryParam);
        const matched = matchSupportedLocale(rawQuery, locales);
        if (matched) {
          return { locale: matched, source: 'query', matchedPrefix: false };
        }
      }
      continue;
    }

    if (source === 'cookie') {
      const rawCookie =
        input.cookieHeader ??
        readHeaderValue(input.headers, 'cookie') ??
        (typeof document !== 'undefined' ? document.cookie : undefined);
      const cookieVal = readCookieValue(rawCookie, cookieName);
      const matched = matchSupportedLocale(cookieVal, locales);
      if (matched) {
        return { locale: matched, source: 'cookie', matchedPrefix: false };
      }
      continue;
    }

    if (source === 'storage') {
      const storage =
        input.storage !== undefined
          ? input.storage
          : typeof localStorage !== 'undefined'
            ? localStorage
            : null;
      if (storage) {
        try {
          const val = storage.getItem(storageKey);
          const matched = matchSupportedLocale(val, locales);
          if (matched) {
            return { locale: matched, source: 'storage', matchedPrefix: false };
          }
        } catch {
          // Ignore storage access errors
        }
      }
      continue;
    }

    if (source === 'header') {
      const acceptLang =
        input.acceptLanguage ?? readHeaderValue(input.headers, 'accept-language');
      const matched = parseAcceptLanguage(acceptLang, locales);
      if (matched) {
        return { locale: matched, source: 'header', matchedPrefix: false };
      }
      continue;
    }

    if (source === 'navigator') {
      const navLangs: readonly string[] | undefined =
        input.navigatorLanguages ??
        (typeof navigator !== 'undefined'
          ? navigator.languages && navigator.languages.length > 0
            ? navigator.languages
            : navigator.language
              ? [navigator.language]
              : undefined
          : undefined);
      if (navLangs) {
        for (const lang of navLangs) {
          const matched = matchSupportedLocale(lang, locales);
          if (matched) {
            return { locale: matched, source: 'navigator', matchedPrefix: false };
          }
        }
      }
    }
  }

  return {
    locale: defaultLocale,
    source: 'default',
    matchedPrefix: false,
  };
}
