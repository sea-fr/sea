import type {
  DateFormatPreset,
  FormatCurrencyOptions,
  FormatDateOptions,
  FormatListOptions,
  FormatNumberOptions,
  FormatRelativeTimeOptions,
  LocaleCode,
  NumberFormatPreset,
} from './types.js';

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();
const numberFormatterCache = new Map<string, Intl.NumberFormat>();
const relativeTimeFormatterCache = new Map<string, Intl.RelativeTimeFormat>();
const listFormatterCache = new Map<string, Intl.ListFormat>();
const pluralRulesCache = new Map<string, Intl.PluralRules>();

const MAX_FORMATTER_CACHE_SIZE = 250;

function getOrCache<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const existing = cache.get(key);
  if (existing !== undefined) return existing;
  if (cache.size >= MAX_FORMATTER_CACHE_SIZE) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) {
      cache.delete(firstKey);
    }
  }
  const created = create();
  cache.set(key, created);
  return created;
}

function stableOptionsKey(locale: LocaleCode, options?: object): string {
  if (!options) return locale;
  const keys = Object.keys(options).sort();
  const pairs: string[] = [];
  for (const k of keys) {
    const v = (options as Record<string, unknown>)[k];
    if (v !== undefined) {
      pairs.push(`${k}:${String(v)}`);
    }
  }
  return `${locale}|${pairs.join(',')}`;
}

export function getPluralRules(
  locale: LocaleCode,
  type: Intl.PluralRuleType = 'cardinal'
): Intl.PluralRules {
  const key = `${locale}|${type}`;
  return getOrCache(pluralRulesCache, key, () => new Intl.PluralRules(locale, { type }));
}

const DATE_PRESETS: Readonly<Record<DateFormatPreset, Intl.DateTimeFormatOptions>> = {
  short: { dateStyle: 'short' },
  medium: { dateStyle: 'medium' },
  long: { dateStyle: 'long' },
  full: { dateStyle: 'full' },
};

const TIME_PRESETS: Readonly<Record<DateFormatPreset, Intl.DateTimeFormatOptions>> = {
  short: { timeStyle: 'short' },
  medium: { timeStyle: 'medium' },
  long: { timeStyle: 'long' },
  full: { timeStyle: 'full' },
};

const NUMBER_PRESETS: Readonly<Record<NumberFormatPreset, Intl.NumberFormatOptions>> = {
  decimal: { style: 'decimal' },
  percent: { style: 'percent' },
  compact: { notation: 'compact' },
};

function toDate(value: Date | number | string): Date {
  if (value instanceof Date) return value;
  return new Date(value);
}

export function formatDateWithLocale(
  locale: LocaleCode,
  value: Date | number | string,
  options?: FormatDateOptions | DateFormatPreset
): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '';

  let intlOpts: Intl.DateTimeFormatOptions | undefined;
  let targetLocale = locale;

  if (typeof options === 'string') {
    intlOpts = DATE_PRESETS[options];
  } else if (options) {
    const { locale: optLocale, preset, ...rest } = options;
    if (optLocale) targetLocale = optLocale;
    intlOpts = preset ? { ...DATE_PRESETS[preset], ...rest } : rest;
  }

  const key = `d|${stableOptionsKey(targetLocale, intlOpts)}`;
  const formatter = getOrCache(dateFormatterCache, key, () => new Intl.DateTimeFormat(targetLocale, intlOpts));
  return formatter.format(date);
}

export function formatTimeWithLocale(
  locale: LocaleCode,
  value: Date | number | string,
  options?: FormatDateOptions | DateFormatPreset
): string {
  const date = toDate(value);
  if (Number.isNaN(date.getTime())) return '';

  let intlOpts: Intl.DateTimeFormatOptions;
  let targetLocale = locale;

  if (typeof options === 'string') {
    intlOpts = TIME_PRESETS[options];
  } else if (options) {
    const { locale: optLocale, preset, ...rest } = options;
    if (optLocale) targetLocale = optLocale;
    intlOpts = preset ? { ...TIME_PRESETS[preset], ...rest } : Object.keys(rest).length > 0 ? rest : TIME_PRESETS.short;
  } else {
    intlOpts = TIME_PRESETS.short;
  }

  const key = `t|${stableOptionsKey(targetLocale, intlOpts)}`;
  const formatter = getOrCache(dateFormatterCache, key, () => new Intl.DateTimeFormat(targetLocale, intlOpts));
  return formatter.format(date);
}

export function formatNumberWithLocale(
  locale: LocaleCode,
  value: number,
  options?: FormatNumberOptions | NumberFormatPreset
): string {
  if (!Number.isFinite(value)) return String(value);

  let intlOpts: Intl.NumberFormatOptions | undefined;
  let targetLocale = locale;

  if (typeof options === 'string') {
    intlOpts = NUMBER_PRESETS[options];
  } else if (options) {
    const { locale: optLocale, preset, ...rest } = options;
    if (optLocale) targetLocale = optLocale;
    intlOpts = preset ? { ...NUMBER_PRESETS[preset], ...rest } : rest;
  }

  const key = stableOptionsKey(targetLocale, intlOpts);
  const formatter = getOrCache(numberFormatterCache, key, () => new Intl.NumberFormat(targetLocale, intlOpts));
  return formatter.format(value);
}

export function formatCurrencyWithLocale(
  locale: LocaleCode,
  value: number,
  currency: string,
  options?: FormatCurrencyOptions
): string {
  if (!Number.isFinite(value)) return String(value);
  const targetLocale = options?.locale ?? locale;
  const { locale: _ignored, ...rest } = options ?? {};
  const intlOpts: Intl.NumberFormatOptions = {
    style: 'currency',
    currency,
    ...rest,
  };
  const key = stableOptionsKey(targetLocale, intlOpts);
  const formatter = getOrCache(numberFormatterCache, key, () => new Intl.NumberFormat(targetLocale, intlOpts));
  return formatter.format(value);
}

const RELATIVE_DIVISIONS: ReadonlyArray<{
  readonly amount: number;
  readonly unit: Intl.RelativeTimeFormatUnit;
}> = [
  { amount: 60, unit: 'second' },
  { amount: 60, unit: 'minute' },
  { amount: 24, unit: 'hour' },
  { amount: 7, unit: 'day' },
  { amount: 4.34524, unit: 'week' },
  { amount: 12, unit: 'month' },
  { amount: Number.POSITIVE_INFINITY, unit: 'year' },
];

export function formatRelativeTimeWithLocale(
  locale: LocaleCode,
  value: Date | number,
  unitOrOptions?: Intl.RelativeTimeFormatUnit | FormatRelativeTimeOptions,
  options?: FormatRelativeTimeOptions
): string {
  let explicitUnit: Intl.RelativeTimeFormatUnit | undefined;
  let resolvedOpts: FormatRelativeTimeOptions | undefined;

  if (typeof unitOrOptions === 'string') {
    explicitUnit = unitOrOptions;
    resolvedOpts = options;
  } else {
    resolvedOpts = unitOrOptions ?? options;
  }

  const targetLocale = resolvedOpts?.locale ?? locale;
  const { locale: _ignoredLoc, now, ...rtfOptions } = resolvedOpts ?? {};
  const finalRtfOpts: Intl.RelativeTimeFormatOptions = {
    numeric: 'auto',
    ...rtfOptions,
  };

  const key = stableOptionsKey(targetLocale, finalRtfOpts);
  const formatter = getOrCache(
    relativeTimeFormatterCache,
    key,
    () => new Intl.RelativeTimeFormat(targetLocale, finalRtfOpts)
  );

  if (explicitUnit !== undefined && typeof value === 'number') {
    return formatter.format(value, explicitUnit);
  }

  const targetMs = value instanceof Date ? value.getTime() : value;
  const nowMs = now instanceof Date ? now.getTime() : now ?? Date.now();
  let duration = (targetMs - nowMs) / 1000;

  for (const division of RELATIVE_DIVISIONS) {
    if (Math.abs(duration) < division.amount) {
      return formatter.format(Math.round(duration), division.unit);
    }
    duration /= division.amount;
  }

  return formatter.format(Math.round(duration), 'year');
}

export function formatListWithLocale(
  locale: LocaleCode,
  items: Iterable<string>,
  options?: FormatListOptions
): string {
  const targetLocale = options?.locale ?? locale;
  const { locale: _ignored, ...rest } = options ?? {};
  const listOpts: Intl.ListFormatOptions = {
    style: 'long',
    type: 'conjunction',
    ...rest,
  };
  const key = stableOptionsKey(targetLocale, listOpts);
  const formatter = getOrCache(listFormatterCache, key, () => new Intl.ListFormat(targetLocale, listOpts));
  return formatter.format(items);
}
