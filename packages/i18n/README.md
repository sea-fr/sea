# @sea/i18n

Internationalization, Intl date/number/currency/relative-time formatting, automatic language detection, and localized routing (`/id/...`, `/en/...`) for the Sea framework.

## Quick Start

```ts
import { createI18n, createLocalizedRoutes } from '@sea/i18n';

export const i18n = createI18n({
  locales: ['id', 'en'],
  defaultLocale: 'id',
  routingStrategy: 'prefix-always',
  messages: {
    id: {
      greeting: 'Halo, {name}!',
      items: { one: '{count} barang', other: '{count} barang' },
    },
    en: {
      greeting: 'Hello, {name}!',
      items: { one: '{count} item', other: '{count} items' },
    },
  },
});
```

## Features

- **Reactive translations**: `t(key, params)` powered by `@sea/reactivity` signals, supporting nested keys, pluralization (`Intl.PluralRules`), fallback locales, and lazy async dictionary loaders.
- **Built-in Intl formatters**: Cached `formatDate`, `formatTime`, `formatNumber`, `formatCurrency`, `formatRelativeTime`, and `formatList` synced automatically to the active locale.
- **Localized routing**: `localizePath`, `delocalizePath`, `switchLocalePath`, `createLocalizedRoutes`, and `@sea/router` binding (`attachRouter`) with support for `'prefix-always'`, `'prefix-except-default'`, and `'no-prefix'` strategies plus localized route slug aliases.
- **Automatic language detection & SSR middleware**: `detectLocale`, `parseAcceptLanguage`, and `createI18nHandle` for `@sea/kit` request-scoped SSR isolation and `<html lang="..." dir="...">` synchronization.
