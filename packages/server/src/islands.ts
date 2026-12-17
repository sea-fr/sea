import { escapeAttr } from '@sea/shared';
import {
  getActiveRequestState,
  recordSsrIsland,
  withComponentContextScope,
} from './context';

export type IslandHydrationStrategy =
  | 'load'
  | 'idle'
  | 'visible'
  | 'media'
  | 'interaction'
  | 'only';

export type IslandPriority = 'high' | 'normal' | 'low' | number;

export interface SsrIslandOptions {
  readonly strategy?: IslandHydrationStrategy;
  readonly media?: string;
  readonly only?: boolean;
  readonly rootMargin?: string;
  readonly id?: string;
  readonly priority?: IslandPriority;
  readonly on?: string | readonly string[];
  readonly module?: string;
}

export interface DiscoveredIslandSummary {
  readonly name: string;
  readonly count: number;
  readonly strategies: readonly string[];
  readonly priorities: readonly string[];
}

function escapeJsonForHtml(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function serializeIslandProps(
  props: Record<string, unknown> | null | undefined
): string {
  if (!props || typeof props !== 'object') return '{}';
  const serializable: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (key.startsWith('on') && key.length > 2 && typeof props[key] === 'function') {
      continue;
    }
    const val = props[key];
    if (typeof val === 'function' || typeof val === 'symbol' || val === undefined) {
      continue;
    }
    serializable[key] = val;
  }
  try {
    return escapeJsonForHtml(JSON.stringify(serializable));
  } catch {
    return '{}';
  }
}

export function getDiscoveredSsrIslands(): DiscoveredIslandSummary[] {
  const active = getActiveRequestState();
  if (!active || active.islands.size === 0) return [];
  const out: DiscoveredIslandSummary[] = [];
  for (const item of active.islands.values()) {
    out.push({
      name: item.name,
      count: item.count,
      strategies: Array.from(item.strategies),
      priorities: Array.from(item.priorities),
    });
  }
  return out;
}

export function serializeIslandsManifestScript(
  islands: readonly DiscoveredIslandSummary[],
  opts: { id?: string; nonce?: string } = {}
): string {
  const id = opts.id ?? '__SEA_ISLANDS__';
  const nonceAttr = opts.nonce ? ` nonce="${escapeAttr(opts.nonce)}"` : '';
  const payload = escapeJsonForHtml(JSON.stringify(islands));
  return `<script type="application/json" id="${escapeAttr(id)}"${nonceAttr}>${payload}</script>`;
}

/**
 * Renders a Selective Island SSR boundary wrapper around a component.
 * Emits `<sea-island>` with hydration metadata and serialized props while
 * leaving surrounding static parent HTML untouched on the client.
 */
export function ssrIsland<P extends object = Record<string, unknown>>(
  name: string,
  renderFn: () => string,
  props: P = {} as P,
  options: SsrIslandOptions = {}
): string {
  const strategy: IslandHydrationStrategy = options.strategy ?? 'load';
  const isClientOnly = Boolean(options.only) || strategy === 'only';
  const priorityLabel =
    options.priority !== undefined ? String(options.priority) : 'normal';

  recordSsrIsland(name, strategy, priorityLabel);

  let innerHtml = '<!--sea-island-only-->';
  if (!isClientOnly) {
    const active = getActiveRequestState();
    innerHtml = active ? withComponentContextScope(renderFn) : renderFn();
    if (innerHtml.startsWith('<!--[-->') && innerHtml.endsWith('<!--]-->')) {
      // Unwrap outer component boundary so `<sea-island>` matches top-level `hydrate(Comp, el)`
      innerHtml = innerHtml.slice('<!--[-->'.length, -'<!--]-->'.length);
    }
  }

  const attrs: string[] = [
    `data-sea-island="${escapeAttr(name)}"`,
    `data-sea-hydrate="${escapeAttr(strategy)}"`,
  ];

  if (options.id) {
    attrs.push(`id="${escapeAttr(options.id)}"`);
  }
  if (options.priority !== undefined) {
    attrs.push(`data-sea-priority="${escapeAttr(priorityLabel)}"`);
  }
  if (strategy === 'media' && options.media) {
    attrs.push(`data-sea-media="${escapeAttr(options.media)}"`);
  }
  if (strategy === 'visible' && options.rootMargin) {
    attrs.push(`data-sea-margin="${escapeAttr(options.rootMargin)}"`);
  }
  if (options.on) {
    const onEvents = Array.isArray(options.on) ? options.on.join(',') : options.on;
    if (onEvents) {
      attrs.push(`data-sea-on="${escapeAttr(onEvents)}"`);
    }
  }
  if (options.module) {
    attrs.push(`data-sea-module="${escapeAttr(options.module)}"`);
  }

  const serializedProps = serializeIslandProps(props as Record<string, unknown>);
  if (serializedProps !== '{}') {
    attrs.push(`data-sea-props="${escapeAttr(serializedProps)}"`);
  }

  attrs.push(strategy === 'visible' ? 'style="display:block"' : 'style="display:contents"');

  return `<sea-island ${attrs.join(' ')}>${innerHtml}</sea-island>`;
}
