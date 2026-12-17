import {
  LineMap,
  parseSfc,
  parseTemplate,
  type AttributeNode,
  type ElementNode,
  type EventDirectiveNode,
  type TemplateChild,
} from '@sea/compiler';
import type { CompilerDiagnostic } from '@sea/shared';
import {
  type CodeAction,
  type CodeActionContext,
  CodeActionKind,
  type Diagnostic,
  DiagnosticSeverity,
  type Position,
  type Range,
  type TextEdit,
} from './types';

export const SEA_PACKAGE_PRIORITY = [
  '@sea/runtime',
  '@sea/kit',
  '@sea/router',
  '@sea/dom/actions',
  '@sea/motion',
  '@sea/interop',
  '@sea/forms',
  '@sea/dom',
] as const;

export type SeaPackageName = (typeof SEA_PACKAGE_PRIORITY)[number];

const RUNTIME_EXPORTS = new Set<string>([
  'mount',
  'unmount',
  'onMount',
  'MountedApp',
  'hydrate',
  'state',
  'derive',
  'props',
  'bindable',
  'ref',
  'RefObject',
  'context',
  'injectStyle',
  'fade',
  'fly',
  'scale',
  'slide',
  'flip',
  'blur',
  'draw',
  'stagger',
  'crossfade',
  'Image',
  'Picture',
  'ImageProps',
  'PictureProps',
  'PictureSource',
  'ComponentFn',
  'SlotFn',
  'SlotsMap',
  'ContextHandle',
  'EasingFn',
  'TransitionConfig',
  'TransitionResult',
  'TransitionFn',
  'AnimationConfig',
  'AnimateFn',
  'FadeParams',
  'FlyParams',
  'ScaleParams',
  'SlideParams',
  'FlipParams',
  'BlurParams',
  'DrawParams',
  'StaggerOptions',
  'CrossfadeParams',
  'PortalTarget',
  'ActionReturn',
  'ActionFn',
  'EventModifiers',
  'signal',
  'computed',
  'effect',
  'batch',
  'flushSync',
  'untrack',
  'createRoot',
  'getOwner',
  'runWithOwner',
  'onCleanup',
  'onError',
  'reactive',
  'raw',
  'isReactive',
  'createResource',
  'createOptimistic',
  'optimistic',
  'OptimisticEntry',
  'OptimisticHandle',
  'ResourceFetcher',
  'ResourceFetcherInfo',
  'ResourceOptions',
  'ResourceState',
  'Signal',
  'Computed',
  'EqualsFn',
  'EffectCleanup',
  'EffectDispose',
  'Owner',
]);

const KIT_EXPORTS = new Set<string>([
  'ActionFailure',
  'HttpError',
  'Redirect',
  'applyEventHeadersToResponse',
  'createCookies',
  'createRequestEvent',
  'error',
  'fail',
  'isActionFailure',
  'isHttpError',
  'isRedirect',
  'json',
  'redirect',
  'sequence',
  'text',
  'AppLocals',
  'ClientHandleError',
  'ClientHandleFetch',
  'ClientHooks',
  'CookieDeleteOptions',
  'CookieParseOptions',
  'CookieSerializeOptions',
  'Cookies',
  'Handle',
  'HandleError',
  'HandleFetch',
  'HookInit',
  'HttpErrorBody',
  'RequestEvent',
  'ResolveOptions',
  'ServerHooks',
  'StandardSchemaV1',
  'InferSchemaInput',
  'InferSchemaOutput',
  'isStandardSchema',
  'formatIssuePath',
  'formatIssueDotPath',
  'ActionValidationOptions',
  'ActionValidationErrorData',
  'ActionValidationResult',
  'ActionConfig',
  'Action',
  'Actions',
  'formDataToObject',
  'validateSchema',
  'validateAction',
  'action',
  'IsrInvalidationMode',
  'ServerInvalidateOptions',
  'ServerInvalidateTarget',
  'ServerLoadEvent',
  'useParentData',
  'useRouteData',
  'enhance',
  'ActionResultHandlerArgs',
  'EnhanceOptions',
  'EnhanceParam',
  'SubmitContext',
  'SubmitFunction',
  'SubmitResultCallback',
  'ssrIsland',
  'serializeIslandProps',
  'IslandHydrationStrategy',
  'SsrIslandOptions',
  'createSeaHandler',
  'SeaRequestHandler',
  'buildIsrCacheControlHeader',
  'buildIsrCacheKey',
  'createCloudflareIsrOptions',
  'createCloudflareIsrStore',
  'createIsrCoordinator',
  'createMemoryIsrStore',
  'createVercelIsrOptions',
  'createVercelIsrStore',
  'composeEdgeMiddleware',
  'createEdgeHandler',
  'matchesEdgeMatcher',
  'normalizeRouteIsrConfig',
  'withEdgeDynamicEnv',
  'CloudflareCacheLike',
  'CloudflareIsrHandlerConfig',
  'CloudflareIsrStoreOptions',
  'CloudflareKvNamespaceLike',
  'EdgeExecutionContext',
  'EdgeHandlerOptions',
  'EdgeMiddleware',
  'EdgeMiddlewareConfig',
  'EdgeMiddlewareMatcher',
  'EdgeMiddlewareModule',
  'EdgeRuntimeContext',
  'IsrCoordinator',
  'MemoryIsrStoreOptions',
  'NormalizedIsrConfig',
  'VercelIsrHandlerConfig',
  'VercelIsrStoreOptions',
  'createNodeIsrStore',
  'NodeIsrStoreOptions',
  'assertEdgeCleanOutput',
  'bundleEdgeMiddleware',
  'findClientEntryAssets',
  'findEdgeMiddlewareFile',
  'prebundleEdgeEntry',
  'ClientEntryAssets',
  'PrebundleEdgeOptions',
  'PrebundleEdgeResult',
  'prerenderSite',
  'PrerenderRunOptions',
  'htmlToMarkdown',
  'negotiateResponseFormat',
  'normalizeContentNegotiationConfig',
  'normalizeRoutePattern',
  'prefersMarkdownAccept',
  'resolveRouteEntrySeedToPath',
  'routePathToMdUrl',
  'serializeContentNegotiationConfig',
  'shouldPrerenderMarkdown',
  'stripDotMdExtension',
  'ContentNegotiationResult',
  'HtmlToMarkdownRuntimeOptions',
  'createSeaBuilder',
  'CreateSeaBuilderOptions',
  'defineConfig',
  'loadSeaConfig',
  'resolveSeaConfig',
  'adapterAuto',
  'detectTargetAdapter',
  'AutoAdapterOptions',
  'adapterNode',
  'NodeAdapterOptions',
  'NodeIsrAdapterOptions',
  'adapterStatic',
  'StaticAdapterOptions',
  'adapterBun',
  'BunAdapterOptions',
  'adapterDeno',
  'DenoAdapterOptions',
  'adapterCloudflare',
  'CloudflareAdapterOptions',
  'CloudflareIsrAdapterOptions',
  'adapterVercel',
  'VercelAdapterOptions',
  'VercelIsrAdapterOptions',
  'adapterNetlify',
  'NetlifyAdapterOptions',
  'BuilderLogger',
  'ContentNegotiationConfig',
  'IsrCacheEntry',
  'IsrCacheStatus',
  'IsrLookupResult',
  'IsrOption',
  'IsrRouteConfig',
  'IsrStore',
  'IsrStoreStats',
  'MarkdownRenderContext',
  'MarkdownTransformContext',
  'NormalizedContentNegotiationConfig',
  'PrerenderConfig',
  'PrerenderEntriesOption',
  'PrerenderEntrySeed',
  'PrerenderErrorInfo',
  'PrerenderFormat',
  'PrerenderMarkdownOptions',
  'PrerenderOption',
  'PrerenderParamValue',
  'PrerenderRouteEntriesInput',
  'PrerenderedPage',
  'RequestHandlerFn',
  'ResolvedSeaConfig',
  'SeaAdapter',
  'SeaBuilder',
  'SeaConfig',
  'SeaEnvConfig',
  'SeaKitConfig',
  'SeaKitHandlerOptions',
  'SeaKitIsrOptions',
  'ServerActionFn',
  'ServerLoadFn',
  'ServerManifest',
  'ServerManifestEndpoint',
  'ServerManifestLayoutServerEntry',
  'ServerManifestRoute',
  'ServerRouteModule',
]);

const ROUTER_EXPORTS = new Set<string>([
  'SeaRouterError',
  'RouterErrorCode',
  'assertValidRouteManifest',
  'isRouteManifest',
  'normalizeBasePath',
  'BUILTIN_PARAM_MATCHERS',
  'applyBasePath',
  'buildPath',
  'compareRouteRecords',
  'computeRouteScore',
  'createRouteMatcher',
  'parseLocation',
  'parseQueryString',
  'parseRoutePath',
  'stringifyQuery',
  'CompiledMatcher',
  'ParsedRoutePattern',
  'RouteMatchResult',
  'captureWindowScroll',
  'createBrowserHistory',
  'createMemoryHistory',
  'ensureHistoryEntryKey',
  'findHashTargetElement',
  'getHistoryEntryKey',
  'restoreWindowScroll',
  'scrollToHashTarget',
  'BrowserHistoryOptions',
  'MemoryHistoryOptions',
  'installAnchorInterceptor',
  'shouldInterceptAnchorClick',
  'AnchorInterceptorOptions',
  'actionData',
  'back',
  'createCoreRouterFromManifest',
  'createRouter',
  'currentRoute',
  'forward',
  'getActiveRouter',
  'go',
  'invalidate',
  'invalidateAll',
  'isNavigating',
  'isRevalidating',
  'isSubmitting',
  'loaderData',
  'navigate',
  'params',
  'prefetch',
  'query',
  'revalidate',
  'routeError',
  'runWithRouter',
  'setActiveRouter',
  'submit',
  'useParentData',
  'useRouteData',
  'DEFAULT_HYDRATION_GLOBAL',
  'createHydrationScriptTag',
  'deserializeHydrationError',
  'readHydrationState',
  'serializeHydrationState',
  'serializeRouterError',
  'normalizeRoutes',
  'Await',
  'Form',
  'Link',
  'RouterView',
  'useActionData',
  'useCurrentRoute',
  'useIsNavigating',
  'useIsRevalidating',
  'useIsSubmitting',
  'useLoaderData',
  'useOptimistic',
  'useParams',
  'useQuery',
  'useRevalidate',
  'useRouteError',
  'useRouter',
  'useSubmit',
  'isRouterDevMode',
  'resolveRouteErrorDetails',
  'ROUTE_MANIFEST_VERSION',
  'AwaitProps',
  'FormActionArgs',
  'FormActionHandler',
  'FormMethod',
  'FormProps',
  'GuardResult',
  'LinkProps',
  'MatchedRoute',
  'NavigateOptions',
  'ParamMatcher',
  'RouteDefinition',
  'RouteGuard',
  'RouteGuardArgs',
  'RouteLoader',
  'RouteLoaderArgs',
  'RouteLocation',
  'RouteManifest',
  'RouteModule',
  'RouteParams',
  'RouteQuery',
  'Router',
  'RouterOptions',
  'RouterViewProps',
  'SeaRouteMap',
  'SubmitOptions',
]);

const DOM_ACTIONS_EXPORTS = new Set<string>([
  'delegate',
  'useAction',
  'ActionFn',
  'ActionReturn',
  'focusTrap',
  'FocusTrapOptions',
  'clickOutside',
  'ClickOutsideCallback',
  'inert',
  'escapeKey',
  'EscapeKeyCallback',
  'EscapeKeyOptions',
  'dialog',
  'DialogOptions',
  'popover',
  'PopoverOptions',
  'PopoverPlacement',
  'dropdown',
  'DropdownOptions',
  'tabs',
  'TabsOptions',
  'toast',
  'ToastOptions',
  'tableGrid',
  'TableGridOptions',
]);

const MOTION_EXPORTS = new Set<string>([
  'spring',
  'SpringOptions',
  'SpringStore',
  'tweened',
  'TweenOptions',
  'TweenStore',
  'EasingFn',
  'layout',
  'LayoutOptions',
]);

const INTEROP_EXPORTS = new Set<string>([
  'defineSeaElement',
  'adaptCustomElement',
  'DefineSeaElementOptions',
  'AdaptCustomElementOptions',
  'SeaCustomElementClass',
  'createMountAdapter',
  'createReactAdapter',
  'MountAdapter',
  'MountAdapterOptions',
  'ReactLikeModule',
  'ReactDomClientLike',
  'ReactRootLike',
  'createActionAdapter',
  'ActionAdapterHooks',
]);

const FORMS_EXPORTS = new Set<string>([
  'createForm',
  'cloneDeep',
  'deepEqual',
  'formatBracketPath',
  'formatDotPath',
  'formDataToValues',
  'getByPath',
  'getPathAliases',
  'parsePathSegments',
  'setByPath',
  'valuesToFormData',
  'extractValidationPayload',
  'isStandardSchema',
  'issuesToErrorMaps',
  'validateSchema',
  'ExtractedServerResult',
  'ActionResultLike',
  'DirtyMap',
  'EnhanceFormActionOptions',
  'FieldAttrs',
  'FieldErrorsMap',
  'FieldHandle',
  'FormActionHandlerArgs',
  'FormErrors',
  'FormHandle',
  'FormOptions',
  'FormSubmitContext',
  'FormSubmitResult',
  'SchemaValidationOutcome',
  'TouchedMap',
  'ValidateTrigger',
]);

const DOM_EXPORTS = new Set<string>([
  'template',
  'insertText',
  'setText',
  'rawHtml',
  'removeRange',
  'moveRangeBefore',
  'removeInclusiveRange',
  'child',
  'sibling',
  'withHydrationScope',
  'getHydrationScope',
  'createHydrateHandle',
  'isHydrateHandle',
  'isHydrating',
  'isOpenMarker',
  'findMatchingCloseMarker',
  'findMatchingOpenMarker',
  'HydrationHandle',
  'HydrationScope',
  'setAttr',
  'setProp',
  'toggleClass',
  'setStyle',
  'setSpread',
  'listen',
  'delegate',
  'syncDelegatedRoots',
  'attachRef',
  'bindValue',
  'bindChecked',
  'bindGroup',
  'bindProp',
  'bindSize',
  'useAction',
  'restProps',
  'mergeProps',
  'EventModifiers',
  'ActionReturn',
  'ActionFn',
  'focusTrap',
  'clickOutside',
  'inert',
  'FocusTrapOptions',
  'ClickOutsideCallback',
  'ifBlock',
  'eachBlock',
  'awaitBlock',
  'AwaitBlockCallbacks',
  'context',
  'injectStyle',
  'mountComponent',
  'dynamicComponent',
  'renderSlot',
  'errorBoundary',
  'portal',
  'bindableProp',
  'withHmrState',
  'hmrSignal',
  'ComponentFn',
  'SlotFn',
  'SlotsMap',
  'ContextHandle',
  'HmrStateStore',
  'PortalTarget',
  'fade',
  'fly',
  'scale',
  'slide',
  'flip',
  'blur',
  'draw',
  'stagger',
  'crossfade',
  'registerTransition',
  'registerAnimate',
  'EasingFn',
  'TransitionConfig',
  'TransitionResult',
  'TransitionFn',
  'AnimationConfig',
  'AnimateFn',
  'FadeParams',
  'FlyParams',
  'ScaleParams',
  'SlideParams',
  'FlipParams',
  'BlurParams',
  'DrawParams',
  'StaggerOptions',
  'CrossfadeParams',
  'TransitionOptions',
  'Image',
  'Picture',
  'ImageProps',
  'PictureProps',
  'PictureSource',
  'isDevMode',
  'withDevComponent',
  'recordDevTemplate',
  'SeaDevMeta',
]);

export const SEA_PACKAGE_EXPORTS: ReadonlyMap<SeaPackageName, ReadonlySet<string>> = new Map([
  ['@sea/runtime', RUNTIME_EXPORTS],
  ['@sea/kit', KIT_EXPORTS],
  ['@sea/router', ROUTER_EXPORTS],
  ['@sea/dom/actions', DOM_ACTIONS_EXPORTS],
  ['@sea/motion', MOTION_EXPORTS],
  ['@sea/interop', INTEROP_EXPORTS],
  ['@sea/forms', FORMS_EXPORTS],
  ['@sea/dom', DOM_EXPORTS],
]);

export const REACT_EVENT_ATTRIBUTE_MAP: ReadonlyMap<string, string> = new Map([
  ['onClick', 'onclick'],
  ['onDoubleClick', 'ondblclick'],
  ['onChange', 'onchange'],
  ['onInput', 'oninput'],
  ['onSubmit', 'onsubmit'],
  ['onReset', 'onreset'],
  ['onInvalid', 'oninvalid'],
  ['onKeyDown', 'onkeydown'],
  ['onKeyUp', 'onkeyup'],
  ['onKeyPress', 'onkeypress'],
  ['onFocus', 'onfocus'],
  ['onBlur', 'onblur'],
  ['onFocusIn', 'onfocusin'],
  ['onFocusOut', 'onfocusout'],
  ['onMouseDown', 'onmousedown'],
  ['onMouseUp', 'onmouseup'],
  ['onMouseEnter', 'onmouseenter'],
  ['onMouseLeave', 'onmouseleave'],
  ['onMouseMove', 'onmousemove'],
  ['onMouseOver', 'onmouseover'],
  ['onMouseOut', 'onmouseout'],
  ['onPointerDown', 'onpointerdown'],
  ['onPointerUp', 'onpointerup'],
  ['onPointerMove', 'onpointermove'],
  ['onPointerEnter', 'onpointerenter'],
  ['onPointerLeave', 'onpointerleave'],
  ['onPointerCancel', 'onpointercancel'],
  ['onTouchStart', 'ontouchstart'],
  ['onTouchMove', 'ontouchmove'],
  ['onTouchEnd', 'ontouchend'],
  ['onTouchCancel', 'ontouchcancel'],
  ['onWheel', 'onwheel'],
  ['onScroll', 'onscroll'],
  ['onContextMenu', 'oncontextmenu'],
  ['onDrag', 'ondrag'],
  ['onDragStart', 'ondragstart'],
  ['onDragOver', 'ondragover'],
  ['onDragEnter', 'ondragenter'],
  ['onDragLeave', 'ondragleave'],
  ['onDragEnd', 'ondragend'],
  ['onDrop', 'ondrop'],
  ['onLoad', 'onload'],
  ['onError', 'onerror'],
  ['onCopy', 'oncopy'],
  ['onCut', 'oncut'],
  ['onPaste', 'onpaste'],
  ['onAnimationStart', 'onanimationstart'],
  ['onAnimationEnd', 'onanimationend'],
  ['onTransitionEnd', 'ontransitionend'],
]);

const VALID_MODIFIER_ALIASES: ReadonlyMap<string, string> = new Map([
  ['prevent', 'prevent'],
  ['preventDefault', 'prevent'],
  ['stop', 'stop'],
  ['stopPropagation', 'stop'],
  ['stopImmediate', 'stopImmediate'],
  ['once', 'once'],
  ['capture', 'capture'],
  ['passive', 'passive'],
  ['self', 'self'],
  ['enter', 'enter'],
  ['escape', 'escape'],
  ['esc', 'esc'],
  ['space', 'space'],
  ['tab', 'tab'],
  ['up', 'up'],
  ['down', 'down'],
  ['left', 'left'],
  ['right', 'right'],
  ['ctrl', 'ctrl'],
  ['shift', 'shift'],
  ['alt', 'alt'],
  ['meta', 'meta'],
  ['cmd', 'cmd'],
]);

export interface QuickFixEntry {
  diagnostic: Diagnostic;
  title: string;
  edits: TextEdit[];
  isPreferred?: boolean;
  offsetSpan: { start: number; end: number };
}

function toLspRange(lineMap: LineMap, startOffset: number, endOffset: number): Range {
  const s = lineMap.positionAt(startOffset);
  const e = lineMap.positionAt(endOffset);
  return {
    start: { line: s.line - 1, character: s.column - 1 },
    end: { line: e.line - 1, character: e.column - 1 },
  };
}

function positionToOffset(lineMap: LineMap, text: string, pos: Position): number {
  const lines = text.split('\n');
  const clampedLine = Math.max(0, Math.min(pos.line, lines.length - 1));
  let offset = 0;
  for (let i = 0; i < clampedLine; i++) {
    offset += (lines[i]?.length ?? 0) + 1;
  }
  const lineLen = lines[clampedLine]?.length ?? 0;
  return offset + Math.max(0, Math.min(pos.character, lineLen));
}

function comparePositions(a: Position, b: Position): number {
  if (a.line !== b.line) return a.line - b.line;
  return a.character - b.character;
}

function rangesOverlap(a: Range, b: Range): boolean {
  return comparePositions(a.start, b.end) <= 0 && comparePositions(b.start, a.end) <= 0;
}

function matchesCodeActionKind(only: string[] | undefined, kind: string): boolean {
  if (!only || only.length === 0) return true;
  return only.some((filter) => kind === filter || kind.startsWith(`${filter}.`));
}

export function resolveSeaPackageForSymbol(symbolName: string): SeaPackageName | null {
  for (const pkg of SEA_PACKAGE_PRIORITY) {
    const exportsSet = SEA_PACKAGE_EXPORTS.get(pkg);
    if (exportsSet?.has(symbolName)) {
      return pkg;
    }
  }
  return null;
}

function collectTemplateQuickFixes(text: string, lineMap: LineMap): QuickFixEntry[] {
  const entries: QuickFixEntry[] = [];
  const sfc = parseSfc(text, 'Component.sea');
  if (!sfc.template) return entries;

  const compilerDiags: CompilerDiagnostic[] = [];
  const ast = parseTemplate(
    sfc.template.content,
    sfc.template.contentStart,
    lineMap,
    sfc.filename,
    compilerDiags
  );

  const inspectElement = (node: ElementNode): void => {
    const isNativeHtmlOrSvg =
      !node.isComponent &&
      !node.isDynamicComponent &&
      !node.isBoundary &&
      !node.isPortal &&
      !node.isSlot;

    if (isNativeHtmlOrSvg) {
      for (const prop of node.props) {
        if (prop.kind === 'attribute') {
          inspectNativeAttribute(prop, text, lineMap, entries);
        } else if (prop.kind === 'event') {
          inspectEventDirective(prop, text, lineMap, entries);
        }
      }
    }

    walkChildren(node.children);
    if (node.catchBranch) {
      walkChildren(node.catchBranch.children);
    }
  };

  const walkChildren = (nodes: TemplateChild[]): void => {
    for (const child of nodes) {
      if (child.kind === 'element') {
        inspectElement(child);
      } else if (child.kind === 'if') {
        for (const branch of child.branches) {
          walkChildren(branch.children);
        }
      } else if (child.kind === 'each') {
        walkChildren(child.children);
        if (child.elseChildren) {
          walkChildren(child.elseChildren);
        }
      } else if (child.kind === 'await') {
        if (child.pendingChildren) walkChildren(child.pendingChildren);
        if (child.thenChildren) walkChildren(child.thenChildren);
        if (child.catchChildren) walkChildren(child.catchChildren);
      }
    }
  };

  walkChildren(ast.children);
  return entries;
}

function inspectNativeAttribute(
  prop: AttributeNode,
  text: string,
  lineMap: LineMap,
  entries: QuickFixEntry[]
): void {
  const start = prop.span.start.offset;
  const end = prop.span.end.offset;
  const snippet = text.slice(start, end);

  if (prop.name === 'className') {
    if (prop.shorthand) {
      const range = toLspRange(lineMap, start, end);
      entries.push({
        diagnostic: {
          range,
          severity: DiagnosticSeverity.Warning,
          code: 'SEA220',
          source: 'sea',
          message: 'Sea templates use the HTML "class" attribute instead of React\'s "className".',
        },
        title: "Replace '{className}' with 'class={className}'",
        edits: [{ range, newText: 'class={className}' }],
        isPreferred: true,
        offsetSpan: { start, end },
      });
    } else if (snippet.startsWith('className')) {
      const nameEnd = start + 'className'.length;
      const range = toLspRange(lineMap, start, nameEnd);
      entries.push({
        diagnostic: {
          range,
          severity: DiagnosticSeverity.Warning,
          code: 'SEA220',
          source: 'sea',
          message: 'Sea templates use the HTML "class" attribute instead of React\'s "className".',
        },
        title: "Replace 'className' with 'class'",
        edits: [{ range, newText: 'class' }],
        isPreferred: true,
        offsetSpan: { start, end: nameEnd },
      });
    }
    return;
  }

  if (prop.name === 'htmlFor') {
    if (prop.shorthand) {
      const range = toLspRange(lineMap, start, end);
      entries.push({
        diagnostic: {
          range,
          severity: DiagnosticSeverity.Warning,
          code: 'SEA221',
          source: 'sea',
          message: 'Sea templates use the HTML "for" attribute instead of React\'s "htmlFor".',
        },
        title: "Replace '{htmlFor}' with 'for={htmlFor}'",
        edits: [{ range, newText: 'for={htmlFor}' }],
        isPreferred: true,
        offsetSpan: { start, end },
      });
    } else if (snippet.startsWith('htmlFor')) {
      const nameEnd = start + 'htmlFor'.length;
      const range = toLspRange(lineMap, start, nameEnd);
      entries.push({
        diagnostic: {
          range,
          severity: DiagnosticSeverity.Warning,
          code: 'SEA221',
          source: 'sea',
          message: 'Sea templates use the HTML "for" attribute instead of React\'s "htmlFor".',
        },
        title: "Replace 'htmlFor' with 'for'",
        edits: [{ range, newText: 'for' }],
        isPreferred: true,
        offsetSpan: { start, end: nameEnd },
      });
    }
    return;
  }

  const pipeIdx = prop.name.indexOf('|');
  const baseAttrName = pipeIdx === -1 ? prop.name : prop.name.slice(0, pipeIdx);
  const mappedLower = REACT_EVENT_ATTRIBUTE_MAP.get(baseAttrName);
  if (mappedLower && snippet.startsWith(baseAttrName)) {
    const nameEnd = start + baseAttrName.length;
    const range = toLspRange(lineMap, start, nameEnd);
    entries.push({
      diagnostic: {
        range,
        severity: DiagnosticSeverity.Warning,
        code: 'SEA222',
        source: 'sea',
        message: `Sea templates use lowercase DOM events ("${mappedLower}") instead of camelCase React event "${baseAttrName}".`,
      },
      title: `Replace '${baseAttrName}' with '${mappedLower}'`,
      edits: [{ range, newText: mappedLower }],
      isPreferred: true,
      offsetSpan: { start, end: nameEnd },
    });
  }
}

function inspectEventDirective(
  prop: EventDirectiveNode,
  text: string,
  lineMap: LineMap,
  entries: QuickFixEntry[]
): void {
  const start = prop.span.start.offset;
  const end = prop.span.end.offset;
  const snippet = text.slice(start, end);

  // Match `onClick` or `on:Click` prefix before `|` or `=`
  const match = /^(on:?)([A-Za-z][\w-]*)/.exec(snippet);
  if (!match) return;

  const prefix = match[1]!; // 'on:' or 'on'
  const rawEvent = match[2]!;
  const hasUppercase = /[A-Z]/.test(rawEvent);
  if (!hasUppercase) return;

  const fullRawEventAttr = prefix === 'on' ? `on${rawEvent}` : `on:${rawEvent}`;
  const mappedFromReact = prefix === 'on' ? REACT_EVENT_ATTRIBUTE_MAP.get(fullRawEventAttr) : undefined;
  const fixedText =
    mappedFromReact ??
    (prefix === 'on:' ? `on:${rawEvent.toLowerCase()}` : `on${rawEvent.toLowerCase()}`);

  const nameStart = start;
  const nameEnd = start + match[0].length;
  const range = toLspRange(lineMap, nameStart, nameEnd);

  entries.push({
    diagnostic: {
      range,
      severity: DiagnosticSeverity.Warning,
      code: 'SEA222',
      source: 'sea',
      message: `Sea templates use lowercase DOM events ("${fixedText}") instead of camelCase "${match[0]}".`,
    },
    title: `Replace '${match[0]}' with '${fixedText}'`,
    edits: [{ range, newText: fixedText }],
    isPreferred: true,
    offsetSpan: { start: nameStart, end: nameEnd },
  });
}

interface ParsedImportSpecifier {
  raw: string;
  importedName: string;
  isTypeOnly: boolean;
  startRel: number;
  endRel: number;
}

interface ParsedImportDecl {
  startRel: number;
  endRel: number;
  isTopLevelTypeOnly: boolean;
  defaultClause: string | null;
  specifiers: ParsedImportSpecifier[];
  moduleSpecifier: string;
  quote: "'" | '"';
  hasSemicolon: boolean;
}

function skipScriptWhitespaceAndComments(src: string, pos: number): number {
  let i = pos;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i + 2);
      i = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    break;
  }
  return i;
}

function scanScriptString(src: string, pos: number): number {
  const quote = src[pos]!;
  let i = pos + 1;
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2;
      continue;
    }
    if (src[i] === quote) {
      return i + 1;
    }
    i++;
  }
  return src.length;
}

function scanScriptTemplateLiteral(src: string, pos: number): number {
  let i = pos + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' && src[i + 1] === '{') {
      i += 2;
      let depth = 1;
      while (i < src.length && depth > 0) {
        const c = src[i]!;
        if (c === '"' || c === "'") {
          i = scanScriptString(src, i);
          continue;
        }
        if (c === '`') {
          i = scanScriptTemplateLiteral(src, i);
          continue;
        }
        if (c === '{') depth++;
        else if (c === '}') depth--;
        i++;
      }
      continue;
    }
    if (ch === '`') {
      return i + 1;
    }
    i++;
  }
  return src.length;
}

function parseScriptNamedImports(script: string): ParsedImportDecl[] {
  const decls: ParsedImportDecl[] = [];
  let i = 0;

  while (i < script.length) {
    i = skipScriptWhitespaceAndComments(script, i);
    if (i >= script.length) break;

    const ch = script[i]!;
    if (ch === '"' || ch === "'") {
      i = scanScriptString(script, i);
      continue;
    }
    if (ch === '`') {
      i = scanScriptTemplateLiteral(script, i);
      continue;
    }

    const prevCh = i > 0 ? script[i - 1]! : '\n';
    const isWordBoundaryBefore = !/[a-zA-Z0-9_$]/.test(prevCh);
    if (
      isWordBoundaryBefore &&
      script.startsWith('import', i) &&
      !/[a-zA-Z0-9_$]/.test(script[i + 6] ?? '')
    ) {
      const startRel = i;
      let j = skipScriptWhitespaceAndComments(script, i + 6);

      // Ignore dynamic `import(...)` or `import.meta`
      if (script[j] === '(' || script[j] === '.') {
        i = j + 1;
        continue;
      }

      let isTopLevelTypeOnly = false;
      if (
        script.startsWith('type', j) &&
        !/[a-zA-Z0-9_$]/.test(script[j + 4] ?? '')
      ) {
        const afterType = skipScriptWhitespaceAndComments(script, j + 4);
        if (script[afterType] === '{' || /[a-zA-Z_$]/.test(script[afterType] ?? '')) {
          isTopLevelTypeOnly = true;
          j = afterType;
        }
      }

      let defaultClause: string | null = null;
      if (/[a-zA-Z_$]/.test(script[j] ?? '')) {
        const idStart = j;
        while (j < script.length && /[a-zA-Z0-9_$]/.test(script[j]!)) j++;
        defaultClause = script.slice(idStart, j);
        j = skipScriptWhitespaceAndComments(script, j);
        if (script[j] === ',') {
          j = skipScriptWhitespaceAndComments(script, j + 1);
        } else {
          // Default-only import (`import Foo from '...'`)
          i = j;
          continue;
        }
      }

      if (script[j] !== '{') {
        i = j;
        continue;
      }

      const openBraceRel = j;
      const closeBraceRel = script.indexOf('}', openBraceRel + 1);
      if (closeBraceRel === -1) {
        i = j + 1;
        continue;
      }

      const afterBrace = skipScriptWhitespaceAndComments(script, closeBraceRel + 1);
      if (!script.startsWith('from', afterBrace)) {
        i = closeBraceRel + 1;
        continue;
      }
      const modPos = skipScriptWhitespaceAndComments(script, afterBrace + 4);
      const quoteChar = script[modPos];
      if (quoteChar !== "'" && quoteChar !== '"') {
        i = afterBrace + 4;
        continue;
      }
      const modEndPos = script.indexOf(quoteChar, modPos + 1);
      if (modEndPos === -1) {
        i = modPos + 1;
        continue;
      }

      const moduleSpecifier = script.slice(modPos + 1, modEndPos);
      let endRel = modEndPos + 1;
      const afterQuote = skipScriptWhitespaceAndComments(script, endRel);
      let hasSemicolon = false;
      if (script[afterQuote] === ';') {
        hasSemicolon = true;
        endRel = afterQuote + 1;
      }

      const inner = script.slice(openBraceRel + 1, closeBraceRel);
      const innerBaseRel = openBraceRel + 1;
      const specifiers: ParsedImportSpecifier[] = [];

      // Parse comma-separated specifiers inside `{ ... }`
      let partStart = 0;
      for (let k = 0; k <= inner.length; k++) {
        if (k === inner.length || inner[k] === ',') {
          const segment = inner.slice(partStart, k);
          const leadingWs = segment.length - segment.trimStart().length;
          const trimmed = segment.trim();
          if (trimmed.length > 0 && !trimmed.startsWith('//') && !trimmed.startsWith('/*')) {
            const segStartRel = innerBaseRel + partStart + leadingWs;
            const segEndRel = segStartRel + trimmed.length;
            const typePrefixMatch = /^type\s+([\s\S]+)$/.exec(trimmed);
            const isTypeOnly = Boolean(typePrefixMatch);
            const body = (typePrefixMatch ? typePrefixMatch[1]! : trimmed).trim();
            const asMatch = /^([a-zA-Z_$][\w$]*)(?:\s+as\s+([a-zA-Z_$][\w$]*))?$/.exec(body);
            if (asMatch) {
              specifiers.push({
                raw: trimmed,
                importedName: asMatch[1]!,
                isTypeOnly,
                startRel: segStartRel,
                endRel: segEndRel,
              });
            }
          }
          partStart = k + 1;
        }
      }

      decls.push({
        startRel,
        endRel,
        isTopLevelTypeOnly,
        defaultClause,
        specifiers,
        moduleSpecifier,
        quote: quoteChar,
        hasSemicolon,
      });

      i = endRel;
      continue;
    }

    if (/[a-zA-Z0-9_$]/.test(ch)) {
      while (i < script.length && /[a-zA-Z0-9_$]/.test(script[i]!)) i++;
    } else {
      i++;
    }
  }

  return decls;
}

function getLineIndentAtOffset(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const prefix = text.slice(lineStart, offset);
  const wsMatch = /^[\t ]*/.exec(prefix);
  return wsMatch ? wsMatch[0] : '';
}

function formatImportStatement(
  indent: string,
  isTopLevelTypeOnly: boolean,
  defaultClause: string | null,
  specifiers: string[],
  pkg: string,
  quote: "'" | '"',
  hasSemicolon: boolean,
  preferMultiline: boolean
): string {
  const semi = hasSemicolon ? ';' : '';
  const typeKw = isTopLevelTypeOnly ? ' type' : '';
  const defPart = defaultClause ? `${defaultClause}, ` : '';
  const namedSingle = `${indent}import${typeKw} ${defPart}{ ${specifiers.join(', ')} } from ${quote}${pkg}${quote}${semi}`;
  if (!preferMultiline && namedSingle.length <= 88) {
    return namedSingle;
  }
  const bodyIndent = `${indent}  `;
  const lines = specifiers.map((s) => `${bodyIndent}${s},`).join('\n');
  return `${indent}import${typeKw} ${defPart}{\n${lines}\n${indent}} from ${quote}${pkg}${quote}${semi}`;
}

function findMatchingParenEnd(src: string, openParenIdx: number): number {
  let i = openParenIdx + 1;
  let depth = 1;
  while (i < src.length && depth > 0) {
    i = skipScriptWhitespaceAndComments(src, i);
    if (i >= src.length) break;
    const ch = src[i]!;
    if (ch === '"' || ch === "'") {
      i = scanScriptString(src, i);
      continue;
    }
    if (ch === '`') {
      i = scanScriptTemplateLiteral(src, i);
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function collectScriptQuickFixes(text: string, lineMap: LineMap): QuickFixEntry[] {
  const entries: QuickFixEntry[] = [];
  const sfc = parseSfc(text, 'Component.sea');
  if (!sfc.script) return entries;

  const script = sfc.script.content;
  const baseOffset = sfc.script.contentStart;

  // 1. Package-boundary import splitting / rewriting (`@sea/runtime` vs `@sea/kit`, `@sea/router`, etc.)
  const imports = parseScriptNamedImports(script);
  for (const decl of imports) {
    const sourceExports = SEA_PACKAGE_EXPORTS.get(decl.moduleSpecifier as SeaPackageName);
    if (!sourceExports || decl.specifiers.length === 0) continue;

    const grouped = new Map<string, ParsedImportSpecifier[]>();
    const mismatched: Array<{ spec: ParsedImportSpecifier; targetPkg: SeaPackageName }> = [];

    for (const spec of decl.specifiers) {
      if (sourceExports.has(spec.importedName)) {
        const list = grouped.get(decl.moduleSpecifier) ?? [];
        list.push(spec);
        grouped.set(decl.moduleSpecifier, list);
      } else {
        const resolved = resolveSeaPackageForSymbol(spec.importedName);
        if (resolved && resolved !== decl.moduleSpecifier) {
          mismatched.push({ spec, targetPkg: resolved });
          const list = grouped.get(resolved) ?? [];
          list.push(spec);
          grouped.set(resolved, list);
        } else {
          // Unknown symbol — leave in original package so nothing is lost
          const list = grouped.get(decl.moduleSpecifier) ?? [];
          list.push(spec);
          grouped.set(decl.moduleSpecifier, list);
        }
      }
    }

    if (mismatched.length === 0) continue;

    const declStartAbs = baseOffset + decl.startRel;
    const declEndAbs = baseOffset + decl.endRel;
    const indent = getLineIndentAtOffset(text, declStartAbs);
    const originalText = text.slice(declStartAbs, declEndAbs);
    const preferMultiline = originalText.includes('\n');

    // Keep source package first (if anything remains), then targets in encounter order
    const orderedPkgs: string[] = [];
    if (grouped.has(decl.moduleSpecifier)) {
      orderedPkgs.push(decl.moduleSpecifier);
    }
    for (const pkg of grouped.keys()) {
      if (pkg !== decl.moduleSpecifier) orderedPkgs.push(pkg);
    }

    const linesOut = orderedPkgs.map((pkg, idx) => {
      const specs = grouped.get(pkg)!;
      const stmtIndent = idx === 0 ? '' : indent;
      const defaultForPkg = pkg === decl.moduleSpecifier ? decl.defaultClause : null;
      return formatImportStatement(
        stmtIndent,
        decl.isTopLevelTypeOnly,
        defaultForPkg,
        specs.map((s) => s.raw),
        pkg,
        decl.quote,
        decl.hasSemicolon,
        preferMultiline
      );
    });

    const newText = linesOut.join('\n');
    const declRange = toLspRange(lineMap, declStartAbs, declEndAbs);
    const edit: TextEdit = { range: declRange, newText };

    const targetPkgs = orderedPkgs.filter((p) => p !== decl.moduleSpecifier);
    const title =
      orderedPkgs.length === 1
        ? `Change import source from '${decl.moduleSpecifier}' to '${targetPkgs[0]}'`
        : `Split '${decl.moduleSpecifier}' import into ${orderedPkgs.map((p) => `'${p}'`).join(' and ')}`;

    for (const { spec, targetPkg } of mismatched) {
      const specRange = toLspRange(
        lineMap,
        baseOffset + spec.startRel,
        baseOffset + spec.endRel
      );
      entries.push({
        diagnostic: {
          range: specRange,
          severity: DiagnosticSeverity.Error,
          code: 'SEA310',
          source: 'sea',
          message: `'${spec.importedName}' is exported by '${targetPkg}', not '${decl.moduleSpecifier}'.`,
        },
        title,
        edits: [edit],
        isPreferred: true,
        offsetSpan: { start: declStartAbs, end: declEndAbs },
      });
    }
  }

  // 2. Svelte 5 rune false-friends (`$state(...)`, `$derived(...)`, `$effect(...)`)
  let idx = 0;
  while (idx < script.length) {
    idx = skipScriptWhitespaceAndComments(script, idx);
    if (idx >= script.length) break;

    const ch = script[idx]!;
    if (ch === '"' || ch === "'") {
      idx = scanScriptString(script, idx);
      continue;
    }
    if (ch === '`') {
      idx = scanScriptTemplateLiteral(script, idx);
      continue;
    }

    const prevCh = idx > 0 ? script[idx - 1]! : '\n';
    const isBoundary = !/[a-zA-Z0-9_$]/.test(prevCh);

    if (ch === '$' && isBoundary) {
      const runeMatch = /^(\$state|\$derived(?:\.by)?|\$effect)(?=\s*(?:<[^>]*>\s*)?\()/.exec(
        script.slice(idx)
      );
      if (runeMatch) {
        const fullRune = runeMatch[1]!;
        const runeStartAbs = baseOffset + idx;
        const runeEndAbs = runeStartAbs + fullRune.length;

        if (fullRune === '$state' || fullRune === '$effect') {
          const replacement = fullRune.slice(1); // 'state' or 'effect'
          const range = toLspRange(lineMap, runeStartAbs, runeEndAbs);
          entries.push({
            diagnostic: {
              range,
              severity: DiagnosticSeverity.Warning,
              code: 'SEA311',
              source: 'sea',
              message: `Sea uses '${replacement}(...)' instead of Svelte's '${fullRune}(...)' rune.`,
            },
            title: `Replace '${fullRune}' with '${replacement}'`,
            edits: [{ range, newText: replacement }],
            isPreferred: true,
            offsetSpan: { start: runeStartAbs, end: runeEndAbs },
          });
        } else if (fullRune === '$derived.by') {
          const range = toLspRange(lineMap, runeStartAbs, runeEndAbs);
          entries.push({
            diagnostic: {
              range,
              severity: DiagnosticSeverity.Warning,
              code: 'SEA311',
              source: 'sea',
              message: "Sea uses 'derive(...)' instead of Svelte's '$derived.by(...)' rune.",
            },
            title: "Replace '$derived.by' with 'derive'",
            edits: [{ range, newText: 'derive' }],
            isPreferred: true,
            offsetSpan: { start: runeStartAbs, end: runeEndAbs },
          });
        } else if (fullRune === '$derived') {
          // `$derived(expr)` -> `derive(() => expr)` (preserving optional generic `<T>`)
          let parenPos = idx + fullRune.length;
          while (parenPos < script.length && script[parenPos] !== '(') parenPos++;
          const closeParen = parenPos < script.length ? findMatchingParenEnd(script, parenPos) : -1;
          if (closeParen !== -1) {
            const innerExpr = script.slice(parenPos + 1, closeParen).trim();
            const isAlreadyFn = /^(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>|^function\b/.test(innerExpr);
            if (isAlreadyFn) {
              const range = toLspRange(lineMap, runeStartAbs, runeEndAbs);
              entries.push({
                diagnostic: {
                  range,
                  severity: DiagnosticSeverity.Warning,
                  code: 'SEA311',
                  source: 'sea',
                  message: "Sea uses 'derive(...)' instead of Svelte's '$derived(...)' rune.",
                },
                title: "Replace '$derived' with 'derive'",
                edits: [{ range, newText: 'derive' }],
                isPreferred: true,
                offsetSpan: { start: runeStartAbs, end: runeEndAbs },
              });
            } else {
              const fullCallEndAbs = baseOffset + closeParen + 1;
              const genericBetween = script.slice(idx + fullRune.length, parenPos).trim();
              const needsParens = innerExpr.startsWith('{') && innerExpr.endsWith('}');
              const thunkBody = needsParens ? `(${innerExpr})` : innerExpr;
              const newText = `derive${genericBetween ? genericBetween : ''}(() => ${thunkBody})`;
              const callRange = toLspRange(lineMap, runeStartAbs, fullCallEndAbs);
              const runeRange = toLspRange(lineMap, runeStartAbs, runeEndAbs);
              entries.push({
                diagnostic: {
                  range: runeRange,
                  severity: DiagnosticSeverity.Warning,
                  code: 'SEA311',
                  source: 'sea',
                  message: "Sea uses 'derive(() => ...)' instead of Svelte's '$derived(...)' rune.",
                },
                title: "Replace '$derived(...)' with 'derive(() => ...)'",
                edits: [{ range: callRange, newText }],
                isPreferred: true,
                offsetSpan: { start: runeStartAbs, end: fullCallEndAbs },
              });
            }
          }
        }

        idx += fullRune.length;
        continue;
      }
    }

    if (/[a-zA-Z0-9_$]/.test(ch)) {
      while (idx < script.length && /[a-zA-Z0-9_$]/.test(script[idx]!)) idx++;
    } else {
      idx++;
    }
  }

  return entries;
}

function formatEventHandlerValue(rawValueWithQuotesOrBraces: string): string {
  const trimmed = rawValueWithQuotesOrBraces.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    return trimmed;
  }
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return '{() => {}}';
    if (/^[a-zA-Z_$][\w$.]*$/.test(inner)) {
      return `{${inner}}`;
    }
    return `{() => ${inner}}`;
  }
  return `{${trimmed}}`;
}

function buildCompilerDiagCodeActions(
  text: string,
  lineMap: LineMap,
  diag: Diagnostic
): Array<{ title: string; edits: TextEdit[]; isPreferred?: boolean; offsetSpan: { start: number; end: number }; diag: Diagnostic }> {
  const startOffset = positionToOffset(lineMap, text, diag.range.start);
  const endOffset = positionToOffset(lineMap, text, diag.range.end);
  const raw = text.slice(startOffset, endOffset);
  const code = String(diag.code ?? '');
  const results: Array<{ title: string; edits: TextEdit[]; isPreferred?: boolean; offsetSpan: { start: number; end: number }; diag: Diagnostic }> = [];

  // 1. SEA214: Self-closing non-void HTML tag `<div ... />` -> `<div ...></div>`
  if (code === 'SEA214') {
    const tagMatch = /^<([a-zA-Z][\w:-]*)\b/.exec(raw);
    const tailMatch = /(\s*\/>)$/.exec(raw);
    if (tagMatch && tailMatch) {
      const tag = tagMatch[1]!;
      const tailLen = tailMatch[1]!.length;
      const editStart = endOffset - tailLen;
      const editEnd = endOffset;
      const newText = `></${tag}>`;
      results.push({
        diag,
        title: `Convert '<${tag} />' to '<${tag}></${tag}>'`,
        edits: [{ range: toLspRange(lineMap, editStart, editEnd), newText }],
        isPreferred: true,
        offsetSpan: { start: editStart, end: editEnd },
      });
    }
  }

  // 2. SEA213: Event attribute with string literal (`onclick="fn"`) -> `onclick={fn}`
  if (code === 'SEA213' && diag.message.includes('uses a string literal')) {
    const eqMatch = /^([a-zA-Z_:][\w:.-]*)\s*=\s*(["'])([\s\S]*)\2$/.exec(raw);
    if (eqMatch) {
      const attrName = eqMatch[1]!;
      const mappedAttr = REACT_EVENT_ATTRIBUTE_MAP.get(attrName) ?? attrName.toLowerCase();
      const rhs = formatEventHandlerValue(`${eqMatch[2]}${eqMatch[3]}${eqMatch[2]}`);

      // Locate value start after `=` to keep non-overlapping with attribute rename if needed
      const eqIdx = raw.indexOf('=');
      const valRelStart = eqIdx + 1 + (raw.slice(eqIdx + 1).length - raw.slice(eqIdx + 1).trimStart().length);
      const valStartAbs = startOffset + valRelStart;

      results.push({
        diag,
        title: `Convert string event handler to '${rhs}'`,
        edits: [{ range: toLspRange(lineMap, valStartAbs, endOffset), newText: rhs }],
        isPreferred: true,
        offsetSpan: { start: valStartAbs, end: endOffset },
      });

      if (mappedAttr !== attrName) {
        const fullNewText = `${mappedAttr}=${rhs}`;
        results.push({
          diag,
          title: `Replace '${raw}' with '${fullNewText}'`,
          edits: [{ range: diag.range, newText: fullNewText }],
          offsetSpan: { start: startOffset, end: endOffset },
        });
      }
    }
  }

  // 3. SEA212: `@click={fn}` / `@click.prevent={fn}` / `:onclick={fn}` / `:bind:value={x}` / `:class={c}`
  if (code === 'SEA212') {
    if (raw.startsWith('@')) {
      const m = /^@([a-zA-Z][\w:-]*)((?:\.[a-zA-Z]+)*)(?:\s*=\s*([\s\S]+))?$/.exec(raw);
      if (m) {
        const ev = m[1]!.toLowerCase();
        const modDots = m[2] ?? '';
        const mods = modDots
          .split('.')
          .filter(Boolean)
          .map((mod) => VALID_MODIFIER_ALIASES.get(mod) ?? mod);
        const modSuffix = mods.length > 0 ? `|${mods.join('|')}` : '';
        const fixedAttr = modSuffix ? `on:${ev}${modSuffix}` : `on${ev}`;
        const rhs = m[3] ? `=${formatEventHandlerValue(m[3])}` : `={${ev}Handler}`;
        const newText = `${fixedAttr}${rhs}`;
        results.push({
          diag,
          title: `Replace '${raw.split('=')[0]}' with '${fixedAttr}'`,
          edits: [{ range: diag.range, newText }],
          isPreferred: true,
          offsetSpan: { start: startOffset, end: endOffset },
        });
      }
    } else if (raw.startsWith(':')) {
      const m = /^:([^\s=]+)(?:\s*=\s*([\s\S]+))?$/.exec(raw);
      if (m) {
        const bare = m[1]!;
        if (bare !== 'key') {
          const eventBare = REACT_EVENT_ATTRIBUTE_MAP.get(bare) ?? bare;
          const fixedName =
            eventBare.startsWith('on:') || /^on[A-Z]/.test(bare)
              ? eventBare.toLowerCase()
              : eventBare;
          const isEvent = fixedName.startsWith('on') || fixedName.startsWith('bind:');
          const rhs =
            m[2] !== undefined
              ? `=${isEvent ? formatEventHandlerValue(m[2]) : m[2].startsWith('{') ? m[2] : `{${m[2].replace(/^['"]|['"]$/g, '')}}`}`
              : '';
          const newText = `${fixedName}${rhs}`;
          results.push({
            diag,
            title: `Remove leading ':' -> '${fixedName}'`,
            edits: [{ range: diag.range, newText }],
            isPreferred: true,
            offsetSpan: { start: startOffset, end: endOffset },
          });
        }
      }
    }
  }

  return results;
}

export function getQuickFixDiagnostics(text: string): Diagnostic[] {
  const lineMap = new LineMap(text);
  const entries = [
    ...collectScriptQuickFixes(text, lineMap),
    ...collectTemplateQuickFixes(text, lineMap),
  ];

  // Deduplicate identical diagnostic entries on same range+code
  const seen = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const entry of entries) {
    const key = `${entry.diagnostic.code}:${entry.diagnostic.range.start.line}:${entry.diagnostic.range.start.character}:${entry.diagnostic.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      diagnostics.push(entry.diagnostic);
    }
  }
  return diagnostics;
}

export function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  const lineMap = new LineMap(text);
  const resolved = edits
    .map((edit) => ({
      start: positionToOffset(lineMap, text, edit.range.start),
      end: positionToOffset(lineMap, text, edit.range.end),
      newText: edit.newText,
    }))
    .sort((a, b) => b.start - a.start || b.end - a.end);

  let out = text;
  let lastStart = Infinity;
  for (const item of resolved) {
    if (item.end > lastStart) {
      // Skip overlapping edit to keep source coherent
      continue;
    }
    out = out.slice(0, item.start) + item.newText + out.slice(item.end);
    lastStart = item.start;
  }
  return out;
}

export function getCodeActionsForRange(
  uri: string,
  text: string,
  range: Range,
  context?: CodeActionContext,
  existingDiagnostics?: readonly Diagnostic[]
): CodeAction[] {
  const lineMap = new LineMap(text);
  const quickFixEntries = [
    ...collectScriptQuickFixes(text, lineMap),
    ...collectTemplateQuickFixes(text, lineMap),
  ];

  const candidateDiags =
    existingDiagnostics && existingDiagnostics.length > 0
      ? existingDiagnostics
      : context?.diagnostics ?? [];

  const compilerFixes: Array<{
    diag: Diagnostic;
    title: string;
    edits: TextEdit[];
    isPreferred?: boolean;
    offsetSpan: { start: number; end: number };
  }> = [];

  const seenCompilerFix = new Set<string>();
  for (const diag of candidateDiags) {
    const built = buildCompilerDiagCodeActions(text, lineMap, diag);
    for (const item of built) {
      const k = `${item.title}:${item.offsetSpan.start}:${item.offsetSpan.end}`;
      if (!seenCompilerFix.has(k)) {
        seenCompilerFix.add(k);
        compilerFixes.push(item);
      }
    }
  }

  const actions: CodeAction[] = [];
  const only = context?.only;

  // Individual Quick Fixes intersecting requested range
  if (matchesCodeActionKind(only, CodeActionKind.QuickFix)) {
    const emittedActionKeys = new Set<string>();

    for (const entry of quickFixEntries) {
      const matchedContextDiag = candidateDiags.find(
        (d) =>
          rangesOverlap(d.range, entry.diagnostic.range) &&
          (d.code === entry.diagnostic.code ||
            (d.source === 'sea-ts' &&
              entry.diagnostic.code === 'SEA310' &&
              d.message.includes('has no exported member')))
      );

      const intersects =
        rangesOverlap(range, entry.diagnostic.range) ||
        (matchedContextDiag !== undefined && rangesOverlap(range, matchedContextDiag.range));
      if (!intersects) continue;

      const editSig = entry.edits
        .map((e) => `${e.range.start.line}:${e.range.start.character}:${e.newText}`)
        .join('|');
      const actionKey = `${entry.title}::${editSig}`;
      if (emittedActionKeys.has(actionKey)) continue;
      emittedActionKeys.add(actionKey);

      actions.push({
        title: entry.title,
        kind: CodeActionKind.QuickFix,
        diagnostics: matchedContextDiag ? [matchedContextDiag] : [entry.diagnostic],
        isPreferred: entry.isPreferred ?? true,
        edit: {
          changes: {
            [uri]: entry.edits,
          },
        },
      });
    }

    for (const item of compilerFixes) {
      if (!rangesOverlap(range, item.diag.range)) continue;
      const editSig = item.edits
        .map((e) => `${e.range.start.line}:${e.range.start.character}:${e.newText}`)
        .join('|');
      const actionKey = `${item.title}::${editSig}`;
      if (emittedActionKeys.has(actionKey)) continue;
      emittedActionKeys.add(actionKey);

      actions.push({
        title: item.title,
        kind: CodeActionKind.QuickFix,
        diagnostics: [item.diag],
        isPreferred: Boolean(item.isPreferred),
        edit: {
          changes: {
            [uri]: item.edits,
          },
        },
      });
    }
  }

  // `source.fixAll`: combine all preferred non-overlapping quick fixes across the document
  const explicitSourceOnly = Boolean(
    only && only.some((f) => f === CodeActionKind.Source || f === CodeActionKind.SourceFixAll)
  );
  if (matchesCodeActionKind(only, CodeActionKind.SourceFixAll)) {
    const allPreferred: Array<{ edits: TextEdit[]; span: { start: number; end: number }; diag: Diagnostic }> = [];

    for (const entry of quickFixEntries) {
      allPreferred.push({
        edits: entry.edits,
        span: entry.offsetSpan,
        diag: entry.diagnostic,
      });
    }
    for (const item of compilerFixes) {
      if (item.isPreferred) {
        allPreferred.push({
          edits: item.edits,
          span: item.offsetSpan,
          diag: item.diag,
        });
      }
    }

    // Deduplicate identical spans (e.g. multiple SEA310 diagnostics sharing one import rewrite edit)
    const uniqueEdits: Array<{ edit: TextEdit; start: number; end: number; diag: Diagnostic }> = [];
    const seenSpan = new Set<string>();
    for (const item of allPreferred) {
      const spanKey = `${item.span.start}:${item.span.end}`;
      if (seenSpan.has(spanKey)) continue;
      seenSpan.add(spanKey);
      for (const edit of item.edits) {
        uniqueEdits.push({
          edit,
          start: positionToOffset(lineMap, text, edit.range.start),
          end: positionToOffset(lineMap, text, edit.range.end),
          diag: item.diag,
        });
      }
    }

    // Filter out any overlapping edits greedily (sorted by start offset)
    uniqueEdits.sort((a, b) => a.start - b.start || a.end - b.end);
    const nonOverlappingEdits: TextEdit[] = [];
    const fixedDiags: Diagnostic[] = [];
    let lastEnd = -1;
    for (const candidate of uniqueEdits) {
      if (candidate.start < lastEnd) continue;
      nonOverlappingEdits.push(candidate.edit);
      fixedDiags.push(candidate.diag);
      lastEnd = candidate.end;
    }

    if (nonOverlappingEdits.length >= (explicitSourceOnly ? 1 : 2)) {
      actions.push({
        title: 'Fix all auto-fixable Sea issues',
        kind: CodeActionKind.SourceFixAll,
        diagnostics: fixedDiags,
        edit: {
          changes: {
            [uri]: nonOverlappingEdits,
          },
        },
      });
    }
  }

  return actions;
}
