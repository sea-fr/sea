export type LocaleCode = string;

export type TextDirection = 'ltr' | 'rtl';

export type LocaleRoutingStrategy =
  | 'prefix-always'
  | 'prefix-except-default'
  | 'no-prefix';

export type DetectSource =
  | 'path'
  | 'query'
  | 'cookie'
  | 'storage'
  | 'header'
  | 'navigator';

export interface PluralMessage {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
  readonly [exactCount: `=${number}`]: string | undefined;
}

export type MessageValue = string | PluralMessage | MessageDictionary;

export interface MessageDictionary {
  readonly [key: string]: MessageValue;
}

export type LocaleMessages = Record<string, MessageDictionary>;

export type LocaleLoader = (
  locale: LocaleCode
) => Promise<MessageDictionary | { readonly default: MessageDictionary }>;

export type TranslationParams = Readonly<Record<string, string | number | boolean | null | undefined>>;

export interface TranslateOptions {
  readonly locale?: LocaleCode;
  readonly count?: number;
  readonly defaultValue?: string;
  readonly params?: TranslationParams;
}

export type DateFormatPreset = 'short' | 'medium' | 'long' | 'full';
export type NumberFormatPreset = 'decimal' | 'percent' | 'compact';

export interface FormatDateOptions extends Intl.DateTimeFormatOptions {
  readonly locale?: LocaleCode;
  readonly preset?: DateFormatPreset;
}

export interface FormatNumberOptions extends Intl.NumberFormatOptions {
  readonly locale?: LocaleCode;
  readonly preset?: NumberFormatPreset;
}

export interface FormatCurrencyOptions extends Intl.NumberFormatOptions {
  readonly locale?: LocaleCode;
}

export interface FormatRelativeTimeOptions extends Intl.RelativeTimeFormatOptions {
  readonly locale?: LocaleCode;
  readonly now?: Date | number;
}

export interface FormatListOptions extends Intl.ListFormatOptions {
  readonly locale?: LocaleCode;
}

export interface LocalizedRoutePathMap {
  readonly [canonicalPath: string]: Readonly<Record<LocaleCode, string>>;
}

export interface LocaleDetectionConfig {
  readonly order?: readonly DetectSource[];
  readonly queryParam?: string;
  readonly cookieName?: string;
  readonly storageKey?: string;
  readonly cookieMaxAge?: number;
  readonly cookiePath?: string;
}

export interface LocaleDetectionInput {
  readonly locales: readonly LocaleCode[];
  readonly defaultLocale: LocaleCode;
  readonly pathname?: string;
  readonly search?: string;
  readonly url?: string | URL;
  readonly cookieHeader?: string | null;
  readonly acceptLanguage?: string | null;
  readonly headers?: Headers | Readonly<Record<string, string | undefined>>;
  readonly navigatorLanguages?: readonly string[];
  readonly storage?: Pick<Storage, 'getItem'> | null;
  readonly detection?: LocaleDetectionConfig;
}

export interface LocaleDetectionResult {
  readonly locale: LocaleCode;
  readonly source: DetectSource | 'default';
  readonly matchedPrefix: boolean;
}

export interface LocalizedRoutingConfig {
  readonly locales: readonly LocaleCode[];
  readonly defaultLocale: LocaleCode;
  readonly strategy?: LocaleRoutingStrategy;
  readonly base?: string;
  readonly routeMap?: LocalizedRoutePathMap;
}

export interface MatchLocalePrefixResult {
  readonly locale: LocaleCode | undefined;
  readonly pathname: string;
  readonly hadLocalePrefix: boolean;
}

export interface RouterLike {
  readonly currentRoute: () => {
    readonly location: {
      readonly pathname: string;
      readonly search: string;
      readonly hash: string;
      readonly fullPath: string;
    };
    readonly meta?: Readonly<Record<string, unknown>>;
    readonly params?: Readonly<Record<string, string>>;
  };
  navigate(to: string, options?: { readonly replace?: boolean }): Promise<boolean>;
}

export interface RouteDefinitionLike {
  readonly id?: string;
  readonly path?: string;
  readonly component?: any;
  readonly errorBoundary?: any;
  readonly loader?: ((args: any) => any) | undefined;
  readonly guard?: ((args: any) => any) | undefined;
  readonly children?: readonly RouteDefinitionLike[];
  readonly meta?: Readonly<Record<string, unknown>>;
  readonly paramMatchers?: Readonly<Record<string, unknown>>;
}

export interface LocalizedRoutesOptions extends LocalizedRoutingConfig {
  readonly i18n?: I18nInstance;
  readonly localeParamName?: string;
  readonly syncLocaleOnMatch?: boolean;
  readonly includeNotFound?: boolean;
}

export interface SwitchLocaleOptions {
  readonly navigate?: boolean;
  readonly replace?: boolean;
  readonly persist?: boolean;
}

export interface I18nOptions {
  readonly locales: readonly LocaleCode[];
  readonly defaultLocale: LocaleCode;
  readonly fallbackLocale?: LocaleCode;
  readonly initialLocale?: LocaleCode;
  readonly messages?: LocaleMessages;
  readonly loaders?: Readonly<Record<LocaleCode, LocaleLoader>>;
  readonly routingStrategy?: LocaleRoutingStrategy;
  readonly base?: string;
  readonly routeMap?: LocalizedRoutePathMap;
  readonly rtlLocales?: readonly LocaleCode[];
  readonly detection?: LocaleDetectionConfig;
  readonly syncDocument?: boolean;
  readonly setAsActive?: boolean;
  readonly router?: RouterLike;
  readonly missingKeyHandler?: (locale: LocaleCode, key: string) => string | undefined;
}

export interface I18nInstance {
  readonly locales: readonly LocaleCode[];
  readonly defaultLocale: LocaleCode;
  readonly fallbackLocale: LocaleCode;
  readonly routingStrategy: LocaleRoutingStrategy;
  readonly base: string;
  readonly routeMap: LocalizedRoutePathMap | undefined;

  readonly locale: () => LocaleCode;
  readonly dir: () => TextDirection;
  readonly isLoading: () => boolean;
  readonly loadedLocales: () => readonly LocaleCode[];
  readonly messages: () => LocaleMessages;

  setLocale(nextLocale: LocaleCode, options?: SwitchLocaleOptions): Promise<LocaleCode>;
  switchLocale(nextLocale: LocaleCode, options?: SwitchLocaleOptions): Promise<LocaleCode>;
  loadLocale(locale: LocaleCode): Promise<void>;
  addMessages(locale: LocaleCode, dictionary: MessageDictionary): void;
  hasMessage(key: string, locale?: LocaleCode): boolean;

  t(key: string, paramsOrOptions?: TranslationParams | TranslateOptions): string;
  localizePath(path: string, targetLocale?: LocaleCode): string;
  delocalizePath(path: string): string;
  switchLocalePath(fullPath: string, targetLocale: LocaleCode): string;

  formatDate(value: Date | number | string, options?: FormatDateOptions | DateFormatPreset): string;
  formatTime(value: Date | number | string, options?: FormatDateOptions | DateFormatPreset): string;
  formatNumber(value: number, options?: FormatNumberOptions | NumberFormatPreset): string;
  formatCurrency(value: number, currency: string, options?: FormatCurrencyOptions): string;
  formatRelativeTime(
    value: Date | number,
    unitOrOptions?: Intl.RelativeTimeFormatUnit | FormatRelativeTimeOptions,
    options?: FormatRelativeTimeOptions
  ): string;
  formatList(items: Iterable<string>, options?: FormatListOptions): string;

  attachRouter(router: RouterLike): () => void;
  dispose(): void;
}

export interface RequestEventLike {
  readonly request: Request;
  readonly url: URL;
  readonly locals: Record<string, unknown>;
  readonly cookies: {
    get(name: string): string | undefined;
    set(
      name: string,
      value: string,
      opts: {
        readonly path: string;
        readonly maxAge?: number;
        readonly httpOnly?: boolean;
        readonly sameSite?: 'lax' | 'strict' | 'none' | boolean;
      }
    ): void;
  };
  setHeaders(headers: Record<string, string>): void;
}

export interface ResolveOptionsLike {
  transformPageChunk?: (input: { html: string; done: boolean }) => string | Promise<string>;
}

export type I18nHandle = <
  TEvent extends RequestEventLike = RequestEventLike,
  TOpts extends ResolveOptionsLike = ResolveOptionsLike
>(input: {
  event: TEvent;
  resolve: (event: TEvent, opts?: TOpts) => Response | Promise<Response>;
}) => Response | Promise<Response>;

export interface I18nHandleOptions {
  readonly i18n?: I18nInstance;
  readonly locales: readonly LocaleCode[];
  readonly defaultLocale: LocaleCode;
  readonly fallbackLocale?: LocaleCode;
  readonly messages?: LocaleMessages;
  readonly loaders?: Readonly<Record<LocaleCode, LocaleLoader>>;
  readonly routingStrategy?: LocaleRoutingStrategy;
  readonly base?: string;
  readonly routeMap?: LocalizedRoutePathMap;
  readonly rtlLocales?: readonly LocaleCode[];
  readonly detection?: LocaleDetectionConfig;
  readonly redirectToLocalized?: boolean;
  readonly redirectStatus?: 302 | 303 | 307 | 308;
  readonly ignorePaths?: readonly (string | RegExp)[];
  readonly persistCookie?: boolean;
  readonly syncHtmlAttributes?: boolean;
}
