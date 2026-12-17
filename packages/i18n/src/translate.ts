import { getPluralRules } from './format.js';
import type {
  LocaleCode,
  MessageDictionary,
  MessageValue,
  PluralMessage,
  TranslationParams,
} from './types.js';

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function isPluralMessage(value: unknown): value is PluralMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    'other' in value &&
    typeof (value as { other?: unknown }).other === 'string'
  );
}

export function lookupMessage(
  dictionary: MessageDictionary | undefined,
  key: string
): MessageValue | undefined {
  if (!dictionary || !key) return undefined;
  if (Object.prototype.hasOwnProperty.call(dictionary, key)) {
    const direct = dictionary[key];
    if (direct !== undefined) return direct;
  }

  const segments = key.split('.').filter((s) => s.length > 0);
  if (segments.length === 0) return undefined;

  let curr: unknown = dictionary;
  for (const seg of segments) {
    if (FORBIDDEN_SEGMENTS.has(seg)) return undefined;
    if (curr === null || typeof curr !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(curr, seg)) return undefined;
    curr = (curr as Record<string, unknown>)[seg];
  }

  return curr as MessageValue | undefined;
}

export function mergeDictionaries(
  base: MessageDictionary | undefined,
  incoming: MessageDictionary
): MessageDictionary {
  const out: Record<string, MessageValue> = {};
  if (base) {
    for (const [k, v] of Object.entries(base)) {
      if (!FORBIDDEN_SEGMENTS.has(k)) out[k] = v;
    }
  }
  for (const [k, v] of Object.entries(incoming)) {
    if (FORBIDDEN_SEGMENTS.has(k)) continue;
    const prev = out[k];
    if (
      prev !== null &&
      typeof prev === 'object' &&
      !isPluralMessage(prev) &&
      v !== null &&
      typeof v === 'object' &&
      !isPluralMessage(v)
    ) {
      out[k] = mergeDictionaries(prev as MessageDictionary, v as MessageDictionary);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Interpolates `{name}` and `{{name}}` placeholders safely using parameter values.
 */
export function interpolateMessage(
  template: string,
  params?: TranslationParams
): string {
  if (!params) return template;
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}|\{\s*([a-zA-Z0-9_.-]+)\s*\}/g, (full, doubleKey: string | undefined, singleKey: string | undefined) => {
    const key = doubleKey ?? singleKey;
    if (!key || FORBIDDEN_SEGMENTS.has(key)) return full;
    const val = params[key];
    if (val === undefined || val === null) return full;
    return String(val);
  });
}

export function resolvePluralTemplate(
  message: PluralMessage,
  locale: LocaleCode,
  count: number
): string {
  const exactKey = `=${count}` as `=${number}`;
  const exactMatch = message[exactKey];
  if (typeof exactMatch === 'string') {
    return exactMatch;
  }
  if (count === 0 && typeof message.zero === 'string') {
    return message.zero;
  }

  const category = getPluralRules(locale).select(count);
  const categoryMatch = message[category];
  if (typeof categoryMatch === 'string') {
    return categoryMatch;
  }
  return message.other;
}

/**
 * Resolves a translation message by key across primary and fallback dictionaries,
 * supporting nested objects, plural objects, `_one`/`_other` key suffixes, and interpolation.
 */
export function resolveTranslation(options: {
  readonly key: string;
  readonly locale: LocaleCode;
  readonly fallbackLocale: LocaleCode;
  readonly messages: Readonly<Record<string, MessageDictionary>>;
  readonly count?: number;
  readonly params?: TranslationParams;
  readonly defaultValue?: string;
  readonly missingKeyHandler?: (locale: LocaleCode, key: string) => string | undefined;
}): string {
  const {
    key,
    locale,
    fallbackLocale,
    messages,
    count,
    params,
    defaultValue,
    missingKeyHandler,
  } = options;

  const mergedParams: TranslationParams | undefined =
    count !== undefined
      ? { count, ...(params ?? {}) }
      : params;

  const tryResolveInLocale = (targetLocale: LocaleCode): string | undefined => {
    const dict = messages[targetLocale];
    if (!dict) return undefined;

    const found = lookupMessage(dict, key);
    if (typeof found === 'string') {
      return found;
    }
    if (isPluralMessage(found)) {
      const effectiveCount =
        count ??
        (typeof params?.count === 'number' ? params.count : 1);
      return resolvePluralTemplate(found, targetLocale, effectiveCount);
    }

    // Check suffix-based plural keys (`items_one`, `items_other`, `items_zero`)
    const effectiveCount =
      count ??
      (typeof params?.count === 'number' ? params.count : undefined);
    if (effectiveCount !== undefined) {
      if (effectiveCount === 0) {
        const zeroMsg = lookupMessage(dict, `${key}_zero`);
        if (typeof zeroMsg === 'string') return zeroMsg;
      }
      const category = getPluralRules(targetLocale).select(effectiveCount);
      const catMsg = lookupMessage(dict, `${key}_${category}`);
      if (typeof catMsg === 'string') return catMsg;
      const otherMsg = lookupMessage(dict, `${key}_other`);
      if (typeof otherMsg === 'string') return otherMsg;
    }

    return undefined;
  };

  let resolvedLocale = locale;
  let template = tryResolveInLocale(locale);

  if (template === undefined && fallbackLocale && fallbackLocale !== locale) {
    template = tryResolveInLocale(fallbackLocale);
    if (template !== undefined) {
      resolvedLocale = fallbackLocale;
    }
  }

  // Also check base subtag (e.g. `en-US` -> `en`) before giving up
  if (template === undefined && resolvedLocale.includes('-')) {
    const baseLang = resolvedLocale.split('-')[0]!;
    template = tryResolveInLocale(baseLang);
  }

  if (template === undefined) {
    const customMissing = missingKeyHandler?.(locale, key);
    const fallbackText = customMissing ?? defaultValue ?? key;
    return interpolateMessage(fallbackText, mergedParams);
  }

  return interpolateMessage(template, mergedParams);
}
