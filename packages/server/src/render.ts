import { NOOP, escapeAttr, escapeHtml, generateSrcSet, isBooleanAttribute, isSafeUrl } from '@sea/shared';
import {
  createSsrRequestState,
  getActiveRequestState,
  runInRequestContext,
  runInRestoredStreamingContext,
  withComponentContextScope,
  type DeferredSettlementResult,
  type SsrBoundaryScope,
  type SsrRequestState,
} from './context';
import type { SsrSignal } from './primitives';
import { getDiscoveredSsrIslands, serializeIslandsManifestScript } from './islands';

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
    if (!value.includes(' ')) {
      const trimmed = value.trim();
      if (trimmed) classes.add(trimmed);
      return;
    }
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
  if (toggles.length === 0) {
    if (!baseClass) return '';
    if (typeof baseClass === 'string') {
      const trimmed = baseClass.trim();
      return trimmed ? ` class="${escapeAttr(trimmed)}"` : '';
    }
  } else if (toggles.length === 1 && typeof baseClass === 'string' && !baseClass.includes(' ')) {
    const [cls, active] = toggles[0]!;
    if (active) {
      if (!baseClass) return ` class="${escapeAttr(cls)}"`;
      if (baseClass === cls) return ` class="${escapeAttr(baseClass)}"`;
      return ` class="${escapeAttr(`${baseClass} ${cls}`)}"`;
    } else {
      if (baseClass === cls) return '';
      return baseClass ? ` class="${escapeAttr(baseClass)}"` : '';
    }
  }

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

class SsrCell<T> implements SsrSignal<T> {
  constructor(public value: T) {}
  get(): T {
    return this.value;
  }
  peek(): T {
    return this.value;
  }
  set(next: T): void {
    this.value = next;
  }
  update(fn: (prev: T) => T): void {
    this.value = fn(this.value);
  }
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
  const len = items.length;
  for (let i = 0; i < len; i++) {
    const itemSig = new SsrCell(items[i]!);
    const indexSig = new SsrCell(i);
    out += `${BLOCK_OPEN}${renderItem(itemSig, indexSig)}${BLOCK_CLOSE}`;
  }
  out += BLOCK_CLOSE;
  return out;
}

const SEA_ERROR_SOURCE = Symbol.for('sea.error_source');

function attachSsrErrorSource(
  err: unknown,
  comp: { readonly name?: string; readonly __seaName?: string; readonly __seaSource?: string }
): void {
  const g = globalThis as { __SEA_DEV__?: unknown; process?: { env?: { NODE_ENV?: string } } };
  if (
    g.__SEA_DEV__ === false ||
    (g.__SEA_DEV__ !== true && g.process?.env?.NODE_ENV === 'production')
  ) {
    return;
  }
  if (!err || (typeof err !== 'object' && typeof err !== 'function')) return;
  const rec = err as Record<symbol, { component?: string; sourceFile?: string } | undefined>;
  if (rec[SEA_ERROR_SOURCE]) return;
  const rawName = comp.__seaName || comp.name;
  const component = rawName && rawName !== 'default' && rawName !== 'anonymous' ? rawName : undefined;
  const sourceFile = comp.__seaSource || undefined;
  if (!component && !sourceFile) return;
  try {
    rec[SEA_ERROR_SOURCE] = { component, sourceFile };
  } catch {
    // ignore non-extensible errors
  }
}

export function ssrComponent<P extends object>(
  Comp: SsrComponent<P>,
  props: P,
  slots: SsrSlotsMap = {}
): string {
  try {
    const inner = withComponentContextScope(() => Comp(props, slots));
    return `${BLOCK_OPEN}${inner}${BLOCK_CLOSE}`;
  } catch (err) {
    attachSsrErrorSource(err, Comp as { name?: string; __seaSource?: string });
    throw err;
  }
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
  try {
    const inner = withComponentContextScope(() => Comp(props, slots));
    return `${BLOCK_OPEN}${inner}${BLOCK_CLOSE}`;
  } catch (err) {
    attachSsrErrorSource(err, Comp as { name?: string; __seaSource?: string });
    throw err;
  }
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
  const reqState = getActiveRequestState();
  if (!reqState || !reqState.streaming) {
    try {
      const body = reqState ? withComponentContextScope(renderBody) : renderBody();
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
                ? reqState
                  ? withComponentContextScope(() => renderFallback(err, NOOP))
                  : renderFallback(err, NOOP)
                : renderFallback
            )
          : '';
      return `${BOUNDARY_ERR_OPEN}${fallbackHtml}${BLOCK_CLOSE}`;
    }
  }

  const parentBoundary =
    reqState.boundaryStack.length > 0
      ? reqState.boundaryStack[reqState.boundaryStack.length - 1]!
      : null;
  const boundaryScope: SsrBoundaryScope = {
    id: `b${++reqState.boundaryCounter}`,
    renderFallback,
    onErrorCb,
    contextSnapshot: [...reqState.contextStack],
    deferIds: new Set(),
    childBoundaryIds: new Set(),
    parentBoundary,
    failed: false,
  };
  if (parentBoundary) {
    parentBoundary.childBoundaryIds.add(boundaryScope.id);
  }
  reqState.activeBoundaries.set(boundaryScope.id, boundaryScope);
  reqState.boundaryStack.push(boundaryScope);

  try {
    const body = withComponentContextScope(renderBody);
    if (boundaryScope.deferIds.size > 0 || boundaryScope.childBoundaryIds.size > 0) {
      return `<!--sea-boundary:${boundaryScope.id}-->${body}<!--/sea-boundary:${boundaryScope.id}-->`;
    }
    reqState.activeBoundaries.delete(boundaryScope.id);
    if (parentBoundary) {
      parentBoundary.childBoundaryIds.delete(boundaryScope.id);
    }
    return `${BLOCK_OPEN}${body}${BLOCK_CLOSE}`;
  } catch (err) {
    reqState.activeBoundaries.delete(boundaryScope.id);
    if (parentBoundary) {
      parentBoundary.childBoundaryIds.delete(boundaryScope.id);
    }
    boundaryScope.failed = true;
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
              ? withComponentContextScope(() => renderFallback(err, NOOP))
              : renderFallback
          )
        : '';
    return `${BOUNDARY_ERR_OPEN}${fallbackHtml}${BLOCK_CLOSE}`;
  } finally {
    reqState.boundaryStack.pop();
  }
}

export class StreamTimeoutError extends Error {
  readonly code = 'SEA_STREAM_TIMEOUT';
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`SSR stream timed out after ${timeoutMs}ms.`);
    this.name = 'StreamTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function isBoundaryOrAncestorFailed(scope: SsrBoundaryScope | null): boolean {
  let curr = scope;
  while (curr) {
    if (curr.failed) return true;
    curr = curr.parentBoundary;
  }
  return false;
}

function markBoundarySubtreeFailed(
  reqState: SsrRequestState,
  boundary: SsrBoundaryScope
): void {
  boundary.failed = true;
  for (const childId of boundary.childBoundaryIds) {
    const childScope = reqState.activeBoundaries.get(childId);
    if (childScope && !childScope.failed) {
      markBoundarySubtreeFailed(reqState, childScope);
    }
  }
}

function renderBoundaryFallbackInContext(
  reqState: SsrRequestState,
  boundary: SsrBoundaryScope,
  err: unknown
): string {
  if (boundary.onErrorCb) {
    try {
      boundary.onErrorCb(err, NOOP);
    } catch {
      // ignore observer callback failures
    }
  }
  if (boundary.renderFallback === null || boundary.renderFallback === undefined) {
    return '';
  }
  return serializeFallbackValue(
    typeof boundary.renderFallback === 'function'
      ? runInRestoredStreamingContext(
          reqState,
          boundary.contextSnapshot,
          boundary.parentBoundary ? [boundary.parentBoundary] : [],
          () => withComponentContextScope(() => (boundary.renderFallback as (e: unknown, r: () => void) => unknown)(err, NOOP))
        )
      : boundary.renderFallback
  );
}

function resolveBoundaryFailure(
  reqState: SsrRequestState,
  boundary: SsrBoundaryScope,
  err: unknown,
  originId: string
): DeferredSettlementResult {
  if (isBoundaryOrAncestorFailed(boundary)) {
    return {
      id: originId,
      kind: 'defer',
      html: '',
      boundaryId: boundary.id,
      suppressed: true,
    };
  }
  markBoundarySubtreeFailed(reqState, boundary);
  const html = renderBoundaryFallbackInContext(reqState, boundary, err);
  return {
    id: boundary.id,
    kind: 'boundary-error',
    html,
    boundaryId: boundary.id,
    error: err,
  };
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
  const contextSnapshot = [...reqState.contextStack];
  const boundarySnapshot = [...reqState.boundaryStack];
  const ownerBoundary =
    boundarySnapshot.length > 0 ? boundarySnapshot[boundarySnapshot.length - 1]! : null;

  for (const b of boundarySnapshot) {
    b.deferIds.add(id);
  }

  const chunkPromise: Promise<DeferredSettlementResult> = Promise.resolve(value).then(
    (resolved) => {
      if (isBoundaryOrAncestorFailed(ownerBoundary)) {
        return {
          id,
          kind: 'defer',
          html: '',
          boundaryId: ownerBoundary?.id,
          suppressed: true,
        };
      }
      return {
        id,
        kind: 'defer',
        boundaryId: ownerBoundary?.id,
        html: callbacks.then
          ? runInRestoredStreamingContext(reqState, contextSnapshot, boundarySnapshot, () =>
              withComponentContextScope(() => callbacks.then!(resolved))
            )
          : '',
      };
    },
    (err) => {
      if (isBoundaryOrAncestorFailed(ownerBoundary)) {
        return {
          id,
          kind: 'defer',
          html: '',
          boundaryId: ownerBoundary?.id,
          suppressed: true,
        };
      }
      if (callbacks.catch) {
        try {
          return {
            id,
            kind: 'defer',
            boundaryId: ownerBoundary?.id,
            html: runInRestoredStreamingContext(reqState, contextSnapshot, boundarySnapshot, () =>
              withComponentContextScope(() => callbacks.catch!(err))
            ),
          };
        } catch (catchErr) {
          if (ownerBoundary) {
            return resolveBoundaryFailure(reqState, ownerBoundary, catchErr, id);
          }
          return {
            id,
            kind: 'defer',
            html: '',
            error: catchErr,
          };
        }
      }
      if (ownerBoundary) {
        return resolveBoundaryFailure(reqState, ownerBoundary, err, id);
      }
      return {
        id,
        kind: 'defer',
        html: '',
        error: err,
      };
    }
  );

  reqState.pendingDefers.push({ id, boundary: ownerBoundary, promise: chunkPromise });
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

export type StreamTimeoutBehavior = 'abort-remaining' | 'boundary-fallback';

export interface RenderStreamOptions<P extends object = Record<string, unknown>>
  extends RenderDocumentOptions<P> {
  signal?: AbortSignal;
  onError?: (err: unknown) => void;
  nonce?: string;
  timeoutMs?: number;
  timeoutBehavior?: StreamTimeoutBehavior;
  onShellReady?: () => void;
  onAllReady?: () => void;
  onTimeout?: () => void;
  hydrationMode?: 'full' | 'selective';
}

function nonceAttr(nonce?: string): string {
  return nonce ? ` nonce="${escapeAttr(nonce)}"` : '';
}

function buildSwapRuntime(nonce?: string): string {
  return `<script${nonceAttr(nonce)}>window.__SEA_SWAP__=window.__SEA_SWAP__||function(i,d,m){var t=document.getElementById(d),w=document.createTreeWalker(document.body,128),n,s,e,o=m=="boundary-error"?"sea-boundary:"+i:"sea-defer:"+i,c="/"+o;if(!t)return;while(n=w.nextNode())n.nodeValue==o?s=n:n.nodeValue==c&&(e=n);if(s&&e){var p=e.parentNode;while(s.nextSibling&&s.nextSibling!==e)s.nextSibling.remove();p.insertBefore(t.content,e);if(m=="boundary-error"){s.nodeValue="[!b";e.nodeValue="]"}else{s.nodeValue="sea-defer-done:"+i;e.nodeValue="/sea-defer-done:"+i}t.remove();if(typeof window.__SEA_ISLANDS_NOTIFY__=="function")window.__SEA_ISLANDS_NOTIFY__(p)}else t.remove()}</script>`;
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

function collectNewStylesHtml(
  reqState: SsrRequestState,
  sentStyles: Set<string>,
  nonce?: string
): string {
  const na = nonceAttr(nonce);
  let out = '';
  for (const [id, css] of reqState.styles) {
    if (!sentStyles.has(id)) {
      sentStyles.add(id);
      out += `<style data-sea-style="${escapeAttr(id)}"${na}>${css}</style>`;
    }
  }
  return out;
}

async function flushPendingDefers(
  reqState: SsrRequestState,
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  isAborted: () => boolean,
  opts: {
    nonce?: string;
    timeoutMs?: number;
    timeoutBehavior?: StreamTimeoutBehavior;
    onTimeout?: () => void;
    onError?: (err: unknown) => void;
  },
  sentStyles: Set<string>
): Promise<void> {
  const inflight = new Map<
    string,
    {
      boundary: SsrBoundaryScope | null;
      promise: Promise<{ readonly entryId: string; readonly res: DeferredSettlementResult }>;
    }
  >();

  const drainNewDefers = (): void => {
    while (reqState.pendingDefers.length > 0) {
      const next = reqState.pendingDefers.shift()!;
      inflight.set(next.id, {
        boundary: next.boundary,
        promise: next.promise.then((res) => ({
          entryId: next.id,
          res,
        })),
      });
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

  const emitChunk = (settled: DeferredSettlementResult): void => {
    const stylePrefix = collectNewStylesHtml(reqState, sentStyles, opts.nonce);
    if (settled.kind === 'script') {
      controller.enqueue(encoder.encode(`${stylePrefix}<script${na}>${settled.html}</script>\n`));
      return;
    }

    if (settled.error !== undefined && settled.kind === 'defer') {
      opts.onError?.(settled.error);
    }

    const tplId = `sea-chunk-${settled.id}`;
    const runtimePrefix = !swapSent ? `${buildSwapRuntime(opts.nonce)}\n` : '';
    swapSent = true;
    const modeArg =
      settled.kind === 'boundary-error' ? `,"boundary-error"` : '';

    controller.enqueue(
      encoder.encode(
        `${runtimePrefix}${stylePrefix}<template id="${escapeAttr(tplId)}">${settled.html}</template><script${na}>if(typeof window!=="undefined"&&window.__SEA_SWAP__)window.__SEA_SWAP__(${JSON.stringify(settled.id)},${JSON.stringify(tplId)}${modeArg});</script>\n`
      )
    );
  };

  try {
    while (inflight.size > 0) {
      if (isAborted()) return;
      const racePool = Array.from(inflight.values(), (entry) => entry.promise);
      const winner = await (timeoutPromise
        ? Promise.race([...racePool, timeoutPromise])
        : Promise.race(racePool));
      if (!winner) {
        if (opts.timeoutBehavior === 'boundary-fallback') {
          const timeoutErr = new StreamTimeoutError(opts.timeoutMs ?? 0);
          const timedOutBoundaries = new Set<SsrBoundaryScope>();
          for (const entry of inflight.values()) {
            if (entry.boundary && !isBoundaryOrAncestorFailed(entry.boundary)) {
              timedOutBoundaries.add(entry.boundary);
            }
          }
          for (const boundary of timedOutBoundaries) {
            if (!isBoundaryOrAncestorFailed(boundary)) {
              const fbResult = resolveBoundaryFailure(
                reqState,
                boundary,
                timeoutErr,
                boundary.id
              );
              if (!fbResult.suppressed) {
                emitChunk(fbResult);
              }
            }
          }
        }
        opts.onTimeout?.();
        return;
      }
      inflight.delete(winner.entryId);
      const settled = winner.res;
      if (isAborted()) return;
      if (settled.suppressed) {
        drainNewDefers();
        continue;
      }

      emitChunk(settled);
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
    const sentStyles = new Set<string>(reqState.styles.keys());
    const initialStyles = collectNewStylesHtml(reqState, new Set(), options.nonce);
    controller.enqueue(encoder.encode(initialStyles ? `${initialStyles}${html}` : html));
    options.onShellReady?.();

    if (reqState.pendingDefers.length > 0) {
      await flushPendingDefers(reqState, controller, encoder, isAborted, options, sentStyles);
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
      hydrationMode,
    } = options;

    const { html, head: styleHead, reqState } = renderStreamingShell(
      component,
      props,
      slots,
      nonce
    );
    const sentStyles = new Set<string>(reqState.styles.keys());

    const hydrationAttr =
      hydrationMode === 'selective' ? ' data-sea-hydration="selective"' : '';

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
      `<div id="${escapeAttr(rootId)}"${hydrationAttr}>`,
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
      await flushPendingDefers(reqState, controller, encoder, isAborted, options, sentStyles);
    }

    if (!isAborted()) {
      let islandsManifestTag = '';
      if (hydrationMode === 'selective' && reqState.islands.size > 0) {
        const discovered = runInRequestContext(() => getDiscoveredSsrIslands(), reqState);
        if (discovered.length > 0) {
          islandsManifestTag = `\n${serializeIslandsManifestScript(discovered, { nonce })}`;
        }
      }
      controller.enqueue(encoder.encode(`${islandsManifestTag}${closeBodyChunk}`));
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

