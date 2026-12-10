import { NOOP, escapeAttr, escapeHtml, generateSrcSet, isBooleanAttribute, isSafeUrl } from '@sea/shared';
import {
  createSsrRequestState,
  getActiveRequestState,
  runInRequestContext,
  withComponentContextScope,
  type PendingDeferredChunk,
  type SsrRequestState,
} from './context';
import type { SsrSignal } from './primitives';

export type SsrSlotFn = () => string;
export type SsrSlotsMap = Record<string, SsrSlotFn>;
export type SsrComponent<P extends object = Record<string, unknown>> = (
  props: P,
  slots?: SsrSlotsMap
) => string;

export interface SsrRenderResult {
  html: string;
  css: string;
  head: string;
}

export interface RenderDocumentOptions<P extends object = Record<string, unknown>> {
  component: SsrComponent<P>;
  props?: P;
  slots?: SsrSlotsMap;
  title?: string;
  lang?: string;
  head?: string;
  rootId?: string;
  clientScript?: string;
}

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);
const BLOCK_OPEN = '<!--[-->';
const BLOCK_CLOSE = '<!--]-->';
const BOUNDARY_ERR_OPEN = '<!--[!b]-->';

function isValidAttrName(name: string): boolean {
  return /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/.test(name);
}

export function ssrText(value: unknown): string {
  return `${BLOCK_OPEN}${escapeHtml(value)}${BLOCK_CLOSE}`;
}

export function ssrRawHtml(value: unknown): string {
  if (value === null || value === undefined) return `${BLOCK_OPEN}${BLOCK_CLOSE}`;
  return `${BLOCK_OPEN}${String(value)}${BLOCK_CLOSE}`;
}

function collectSsrClass(value: unknown, classes: Set<string>): void {
  if (!value) return;
  if (typeof value === 'string') {
    for (const part of value.trim().split(/\s+/)) {
      if (part) classes.add(part);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      collectSsrClass(item, classes);
    }
  } else if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v) classes.add(k);
      else classes.delete(k);
    }
  }
}

function collectSsrStyle(value: unknown, parts: string[]): void {
  if (typeof value === 'string') {
    if (value.trim()) parts.push(value.trim().replace(/;+$/, ''));
  } else if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined || v === false || v === '') continue;
      const prop = k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      const str = String(v);
      if (!/(?:expression\s*\(|javascript:|vbscript:)/i.test(str)) {
        parts.push(`${prop}:${str}`);
      }
    }
  }
}

export function ssrAttr(name: string, value: unknown): string {
  if (!isValidAttrName(name)) return '';
  if (name === 'class' && value && typeof value === 'object') {
    return ssrClassAttr(value);
  }
  if (name === 'style' && value && typeof value === 'object') {
    return ssrStyleAttr(value);
  }
  if (name.toLowerCase().startsWith('aria-')) {
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'boolean') {
      return ` ${name}="${value ? 'true' : 'false'}"`;
    }
  }
  if (value === null || value === undefined || value === false) {
    return '';
  }
  if (value === true || isBooleanAttribute(name)) {
    return value ? ` ${name}` : '';
  }
  const str = String(value);
  if (URL_ATTRS.has(name.toLowerCase()) && !isSafeUrl(str)) {
    return '';
  }
  return ` ${name}="${escapeAttr(str)}"`;
}

export function ssrClassAttr(
  baseClass: unknown,
  toggles: Array<[string, unknown]> = []
): string {
  const classes = new Set<string>();
  collectSsrClass(baseClass, classes);
  for (const [cls, active] of toggles) {
    if (active) {
      classes.add(cls);
    } else {
      classes.delete(cls);
    }
  }
  if (classes.size === 0) return '';
  return ` class="${escapeAttr(Array.from(classes).join(' '))}"`;
}

export function ssrStyleAttr(
  baseStyle: unknown,
  bindings: Array<[string, unknown, boolean?]> = []
): string {
  const parts: string[] = [];
  collectSsrStyle(baseStyle, parts);
  for (const [prop, val, important] of bindings) {
    if (val !== null && val !== undefined && val !== false && val !== '') {
      const str = String(val);
      if (!/(?:expression\s*\(|javascript:|vbscript:)/i.test(str)) {
        parts.push(`${prop}:${str}${important ? ' !important' : ''}`);
      }
    }
  }
  if (parts.length === 0) return '';
  return ` style="${escapeAttr(parts.join(';'))}"`;
}

export function ssrSpread(
  obj: Record<string, unknown> | null | undefined
): string {
  if (!obj) return '';
  const attrs: string[] = [];
  for (const key of Object.keys(obj)) {
    if (key.startsWith('on') || key === 'ref') continue;
    const val = obj[key];
    if (key === 'style' && typeof val === 'object' && val !== null) {
      const stylePairs = Object.entries(val as Record<string, unknown>);
      attrs.push(ssrStyleAttr(null, stylePairs));
    } else {
      attrs.push(ssrAttr(key, val));
    }
  }
  return attrs.join('');
}

export function ssrIf(branchIndex: number, branches: Array<() => string>): string {
  const body =
    branchIndex >= 0 && branchIndex < branches.length
      ? (branches[branchIndex]?.() ?? '')
      : '';
  return `${BLOCK_OPEN}${body}${BLOCK_CLOSE}`;
}

export function ssrEach<T>(
  list: Iterable<T> | null | undefined,
  renderItem: (item: SsrSignal<T>, index: SsrSignal<number>) => string,
  renderElse?: (() => string) | null
): string {
  const items = list ? (Array.isArray(list) ? list : Array.from(list)) : [];
  if (items.length === 0) {
    const elseHtml = renderElse ? renderElse() : '';
    return `${BLOCK_OPEN}${elseHtml}${BLOCK_CLOSE}`;
  }
  let out = BLOCK_OPEN;
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const idx = i;
    const itemSig: SsrSignal<T> = {
      get: () => item,
      peek: () => item,
      set: NOOP,
      update: NOOP,
    };
    const indexSig: SsrSignal<number> = {
      get: () => idx,
      peek: () => idx,
      set: NOOP,
      update: NOOP,
    };
    out += `${BLOCK_OPEN}${renderItem(itemSig, indexSig)}${BLOCK_CLOSE}`;
  }
  out += BLOCK_CLOSE;
  return out;
}

export function ssrComponent<P extends object>(
  Comp: SsrComponent<P>,
  props: P,
  slots: SsrSlotsMap = {}
): string {
  const inner = withComponentContextScope(() => Comp(props, slots));
  return `${BLOCK_OPEN}${inner}${BLOCK_CLOSE}`;
}

export function ssrDynamicComponent<P extends object>(
  getComp: () => SsrComponent<P> | null | undefined,
  props: P,
  slots: SsrSlotsMap = {}
): string {
  const Comp = getComp();
  if (typeof Comp !== 'function') {
    return `${BLOCK_OPEN}${BLOCK_CLOSE}`;
  }
  const inner = withComponentContextScope(() => Comp(props, slots));
  return `${BLOCK_OPEN}${inner}${BLOCK_CLOSE}`;
}

export function ssrSlot(
  slots: SsrSlotsMap | undefined,
  name = 'default',
  fallbackFn?: SsrSlotFn | null
): string {
  const slotFn = slots?.[name] ?? fallbackFn;
  const inner = slotFn ? slotFn() : '';
  return `${BLOCK_OPEN}${inner}${BLOCK_CLOSE}`;
}

function serializeFallbackValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return escapeHtml(val);
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if ('__seaHtml' in rec) {
      return String(rec.__seaHtml);
    }
    if ('outerHTML' in rec) {
      return String(rec.outerHTML);
    }
  }
  return escapeHtml(val);
}

export function ssrPortal(renderBody: () => string, disabled = false): string {
  if (disabled) {
    const active = getActiveRequestState();
    const body = active ? withComponentContextScope(renderBody) : renderBody();
    return `${BLOCK_OPEN}${body}${BLOCK_CLOSE}`;
  }
  return `${BLOCK_OPEN}${BLOCK_CLOSE}`;
}

export function ssrBoundary(
  renderBody: () => string,
  renderFallback?:
    | ((err: unknown, reset: () => void) => unknown)
    | string
    | number
    | boolean
    | null,
  onErrorCb?: ((err: unknown, reset: () => void) => void) | null
): string {
  const active = getActiveRequestState();
  try {
    const body = active ? withComponentContextScope(renderBody) : renderBody();
    return `${BLOCK_OPEN}${body}${BLOCK_CLOSE}`;
  } catch (err) {
    if (onErrorCb) {
      try {
        onErrorCb(err, NOOP);
      } catch {
        // ignore observer callback failures
      }
    }
    const fallbackHtml =
      renderFallback !== null && renderFallback !== undefined
        ? serializeFallbackValue(
            typeof renderFallback === 'function'
              ? active
                ? withComponentContextScope(() => renderFallback(err, NOOP))
                : renderFallback(err, NOOP)
              : renderFallback
          )
        : '';
    return `${BOUNDARY_ERR_OPEN}${fallbackHtml}${BLOCK_CLOSE}`;
  }
}

export interface SsrAwaitCallbacks<T> {
  readonly pending?: () => string;
  readonly then?: (value: T) => string;
  readonly catch?: (err: unknown) => string;
}

function isPromiseLike<T>(val: unknown): val is PromiseLike<T> {
  return (
    val !== null &&
    (typeof val === 'object' || typeof val === 'function') &&
    typeof (val as { then?: unknown }).then === 'function'
  );
}

/**
 * Renders an asynchronous value or Promise for SSR.
 * Inside streaming SSR (`renderToReadableStream` / `renderDocumentToReadableStream`),
 * emits the pending placeholder immediately and queues the settled chunk for out-of-order delivery.
 */
export function ssrAwait<T>(
  value: T | PromiseLike<T>,
  callbacks: SsrAwaitCallbacks<T>
): string {
  if (!isPromiseLike<T>(value)) {
    const active = getActiveRequestState();
    const resolvedHtml = callbacks.then
      ? active
        ? withComponentContextScope(() => callbacks.then!(value))
        : callbacks.then(value)
      : '';
    return `${BLOCK_OPEN}${resolvedHtml}${BLOCK_CLOSE}`;
  }

  const reqState = getActiveRequestState();
  const pendingHtml = callbacks.pending
    ? reqState
      ? withComponentContextScope(() => callbacks.pending!())
      : callbacks.pending()
    : '';

  if (!reqState || !reqState.streaming) {
    // Attach a noop rejection handler so non-streaming renders never trigger UnhandledRejection
    Promise.resolve(value).catch(NOOP);
    return `<!--sea-defer:sync-->${pendingHtml}<!--/sea-defer:sync-->`;
  }

  const id = `d${++reqState.deferCounter}`;
  const chunkPromise = Promise.resolve(value).then(
    (resolved) => ({
      id,
      html: callbacks.then
        ? runInRequestContext(
            () => withComponentContextScope(() => callbacks.then!(resolved)),
            reqState
          )
        : '',
    }),
    (err) => ({
      id,
      html: callbacks.catch
        ? runInRequestContext(
            () => withComponentContextScope(() => callbacks.catch!(err)),
            reqState
          )
        : '',
    })
  );

  reqState.pendingDefers.push({ id, promise: chunkPromise });
  return `<!--sea-defer:${id}-->${pendingHtml}<!--/sea-defer:${id}-->`;
}

export function renderToString<P extends object = Record<string, unknown>>(
  Component: SsrComponent<P>,
  props: P = {} as P,
  slots: SsrSlotsMap = {}
): SsrRenderResult {
  const reqState = createSsrRequestState();
  const html = runInRequestContext(
    () => withComponentContextScope(() => Component(props, slots)),
    reqState
  );

  const styleParts: string[] = [];
  const headParts: string[] = [];
  for (const [id, css] of reqState.styles) {
    styleParts.push(css);
    headParts.push(`<style data-sea-style="${escapeAttr(id)}">${css}</style>`);
  }

  return {
    html,
    css: styleParts.join('\n'),
    head: headParts.join('\n'),
  };
}

export function renderToDocument<P extends object = Record<string, unknown>>(
  options: RenderDocumentOptions<P>
): string {
  const {
    component,
    props = {} as P,
    slots = {},
    title = 'Sea App',
    lang = 'en',
    head = '',
    rootId = 'app',
    clientScript,
  } = options;

  const { html, head: styleHead } = renderToString(component, props, slots);
  const scriptTag = clientScript
    ? `<script type="module" src="${escapeAttr(clientScript)}"></script>`
    : '';

  return [
    '<!doctype html>',
    `<html lang="${escapeAttr(lang)}">`,
    '<head>',
    '<meta charset="UTF-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `<title>${escapeHtml(title)}</title>`,
    styleHead,
    head,
    '</head>',
    '<body>',
    `<div id="${escapeAttr(rootId)}">${html}</div>`,
    scriptTag,
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n');
}

export interface RenderStreamOptions<P extends object = Record<string, unknown>>
  extends RenderDocumentOptions<P> {
  signal?: AbortSignal;
  onError?: (err: unknown) => void;
  nonce?: string;
  timeoutMs?: number;
  onShellReady?: () => void;
  onAllReady?: () => void;
  onTimeout?: () => void;
}

function nonceAttr(nonce?: string): string {
  return nonce ? ` nonce="${escapeAttr(nonce)}"` : '';
}

function buildSwapRuntime(nonce?: string): string {
  return `<script${nonceAttr(nonce)}>window.__SEA_SWAP__=window.__SEA_SWAP__||function(i,d){var t=document.getElementById(d),w=document.createTreeWalker(document.body,128),n,s,e;if(!t)return;while(n=w.nextNode())n.nodeValue=="sea-defer:"+i?s=n:n.nodeValue=="/sea-defer:"+i&&(e=n);if(s&&e){while(s.nextSibling!==e)s.nextSibling.remove();e.parentNode.insertBefore(t.content,e);s.remove();e.remove();t.remove()}}</script>`;
}

function renderStreamingShell<P extends object>(
  component: SsrComponent<P>,
  props: P,
  slots: SsrSlotsMap,
  nonce?: string
): { html: string; head: string; reqState: SsrRequestState } {
  const reqState = createSsrRequestState({ streaming: true });
  const html = runInRequestContext(
    () => withComponentContextScope(() => component(props, slots)),
    reqState
  );

  const headParts: string[] = [];
  const na = nonceAttr(nonce);
  for (const [id, css] of reqState.styles) {
    headParts.push(`<style data-sea-style="${escapeAttr(id)}"${na}>${css}</style>`);
  }

  return {
    html,
    head: headParts.join('\n'),
    reqState,
  };
}

async function flushPendingDefers(
  reqState: SsrRequestState,
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  isAborted: () => boolean,
  opts: { nonce?: string; timeoutMs?: number; onTimeout?: () => void }
): Promise<void> {
  const inflight = new Map<
    string,
    Promise<{ readonly id: string; readonly html: string }>
  >();

  const drainNewDefers = (): void => {
    while (reqState.pendingDefers.length > 0) {
      const next = reqState.pendingDefers.shift()!;
      inflight.set(
        next.id,
        next.promise.then((res) => {
          inflight.delete(next.id);
          return res;
        })
      );
    }
  };

  let swapSent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise =
    typeof opts.timeoutMs === 'number' && opts.timeoutMs >= 0
      ? new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), opts.timeoutMs);
        })
      : null;

  const na = nonceAttr(opts.nonce);
  drainNewDefers();

  try {
    while (inflight.size > 0) {
      if (isAborted()) return;
      const settled = await (timeoutPromise
        ? Promise.race([...inflight.values(), timeoutPromise])
        : Promise.race(inflight.values()));
      if (!settled) {
        opts.onTimeout?.();
        return;
      }
      if (isAborted()) return;

      const tplId = `sea-chunk-${settled.id}`;
      const runtimePrefix = !swapSent ? `${buildSwapRuntime(opts.nonce)}\n` : '';
      swapSent = true;

      controller.enqueue(
        encoder.encode(
          `${runtimePrefix}<template id="${escapeAttr(tplId)}">${settled.html}</template><script${na}>if(typeof window!=="undefined"&&window.__SEA_SWAP__)window.__SEA_SWAP__(${JSON.stringify(settled.id)},${JSON.stringify(tplId)});</script>\n`
        )
      );
      drainNewDefers();
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function runRenderStream(
  signal: AbortSignal | undefined,
  onError: ((err: unknown) => void) | undefined,
  runner: (
    controller: ReadableStreamDefaultController<Uint8Array>,
    encoder: TextEncoder,
    isAborted: () => boolean
  ) => Promise<void>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      if (signal?.aborted) {
        controller.error(new Error('Stream aborted.'));
        return;
      }
      let aborted = false;
      const onAbort = (): void => {
        aborted = true;
        try {
          controller.error(new Error('Stream aborted.'));
        } catch {}
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      try {
        await runner(controller, encoder, () => aborted);
        if (!aborted) controller.close();
      } catch (err) {
        onError?.(err);
        if (!aborted) controller.error(err);
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    },
  });
}

export function renderToReadableStream<P extends object = Record<string, unknown>>(
  component: SsrComponent<P>,
  props: P = {} as P,
  slots: SsrSlotsMap = {},
  options: Omit<RenderStreamOptions<P>, 'component' | 'props' | 'slots'> = {}
): ReadableStream<Uint8Array> {
  return runRenderStream(options.signal, options.onError, async (controller, encoder, isAborted) => {
    const { html, reqState } = renderStreamingShell(component, props, slots, options.nonce);
    controller.enqueue(encoder.encode(html));
    options.onShellReady?.();

    if (reqState.pendingDefers.length > 0) {
      await flushPendingDefers(reqState, controller, encoder, isAborted, options);
    }
    if (!isAborted()) options.onAllReady?.();
  });
}

export function renderDocumentToReadableStream<P extends object = Record<string, unknown>>(
  options: RenderStreamOptions<P>
): ReadableStream<Uint8Array> {
  return runRenderStream(options.signal, options.onError, async (controller, encoder, isAborted) => {
    const {
      component,
      props = {} as P,
      slots = {},
      title = 'Sea App',
      lang = 'en',
      head = '',
      rootId = 'app',
      clientScript,
      nonce,
    } = options;

    const { html, head: styleHead, reqState } = renderStreamingShell(
      component,
      props,
      slots,
      nonce
    );

    const openHeadChunk = [
      '<!doctype html>',
      `<html lang="${escapeAttr(lang)}">`,
      '<head>',
      '<meta charset="UTF-8" />',
      '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `<title>${escapeHtml(title)}</title>`,
      styleHead,
      head,
      '</head>',
      '<body>',
      `<div id="${escapeAttr(rootId)}">`,
    ]
      .filter(Boolean)
      .join('\n');

    const scriptTag = clientScript
      ? `<script type="module" src="${escapeAttr(clientScript)}"${nonceAttr(nonce)}></script>`
      : '';

    const closeBodyChunk = ['\n</div>', scriptTag, '</body>', '</html>']
      .filter(Boolean)
      .join('\n');

    controller.enqueue(encoder.encode(openHeadChunk));
    controller.enqueue(encoder.encode(html));
    options.onShellReady?.();

    if (reqState.pendingDefers.length > 0) {
      await flushPendingDefers(reqState, controller, encoder, isAborted, options);
    }

    if (!isAborted()) {
      controller.enqueue(encoder.encode(closeBodyChunk));
      options.onAllReady?.();
    }
  });
}

export interface SsrImageProps {
  readonly src: string;
  readonly alt?: string;
  readonly width?: number | string;
  readonly height?: number | string;
  readonly srcset?: string;
  readonly sizes?: string;
  readonly widths?: readonly number[];
  readonly priority?: boolean;
  readonly loading?: 'lazy' | 'eager';
  readonly decoding?: 'async' | 'sync' | 'auto';
  readonly placeholder?: 'blur' | 'empty';
  readonly blurDataURL?: string;
  readonly class?: string;
  readonly style?: string;
  readonly aspectRatio?: number | string;
  readonly [key: string]: unknown;
}

export interface SsrPictureSource {
  readonly srcset: string;
  readonly type?: string;
  readonly media?: string;
  readonly sizes?: string;
  readonly width?: number | string;
  readonly height?: number | string;
}

export interface SsrPictureProps extends SsrImageProps {
  readonly sources?: readonly SsrPictureSource[];
}

export function ssrImage(props: SsrImageProps): string {
  const ar =
    props.aspectRatio ??
    (props.width && props.height ? `${props.width} / ${props.height}` : undefined);
  let st = 'max-width:100%;height:auto;';
  if (ar) st += `aspect-ratio:${ar};`;
  if (props.placeholder === 'blur' && props.blurDataURL) {
    st += `background-image:url("${props.blurDataURL}");background-size:cover;background-position:center;`;
  }
  if (props.style) st += props.style;

  let attrs = `src="${escapeAttr(props.src)}" alt="${escapeAttr(props.alt ?? '')}"`;
  if (props.width != null) attrs += ` width="${props.width}"`;
  if (props.height != null) attrs += ` height="${props.height}"`;

  const srcset =
    props.srcset ?? (props.widths ? generateSrcSet(props.src, props.widths) : undefined);
  if (srcset) attrs += ` srcset="${escapeAttr(srcset)}"`;
  if (props.sizes) attrs += ` sizes="${escapeAttr(props.sizes)}"`;

  attrs += props.priority ? ' loading="eager" fetchpriority="high"' : ' loading="lazy"';
  attrs += ` decoding="${escapeAttr(props.decoding ?? 'async')}" style="${escapeAttr(st)}"`;
  if (props.class) attrs += ` class="${escapeAttr(props.class)}"`;

  return `<img ${attrs} />`;
}

export function ssrPicture(props: SsrPictureProps): string {
  let s = '';
  if (props.sources) {
    for (const src of props.sources) {
      let a = `srcset="${escapeAttr(src.srcset)}"`;
      if (src.type) a += ` type="${escapeAttr(src.type)}"`;
      if (src.media) a += ` media="${escapeAttr(src.media)}"`;
      if (src.sizes) a += ` sizes="${escapeAttr(src.sizes)}"`;
      if (src.width != null) a += ` width="${src.width}"`;
      if (src.height != null) a += ` height="${src.height}"`;
      s += `<source ${a} />`;
    }
  }
  return `<picture>${s}${ssrImage(props)}</picture>`;
}

