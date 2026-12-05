import { computeDagLayout } from './dag';
import { getOrCreateDevToolsController, SeaDevToolsHookImpl } from './hook';
import type {
  AttachDevToolsOptions,
  DevToolsController,
  DevToolsGraphNode,
  DevToolsGraphSnapshot,
  DevToolsLocale,
  DevToolsTimelineEvent,
} from './types';
import { mountDevTools, type DevToolsUiHandle } from './ui';

export { computeDagLayout, type DagLayoutResult, type LayoutedEdge, type LayoutedNode, type LayoutOptions } from './dag';
export { getOrCreateDevToolsController, SeaDevToolsHookImpl } from './hook';
export {
  DomMutationHighlighter,
  createDomMutationHighlighter,
  type DomMutationHighlighterOptions,
} from './mutation-highlighter';
export type {
  AttachDevToolsOptions,
  DevToolsController,
  DevToolsEventType,
  DevToolsGraphEdge,
  DevToolsGraphNode,
  DevToolsGraphSnapshot,
  DevToolsGraphStats,
  DevToolsLocale,
  DevToolsNodeKind,
  DevToolsNodeState,
  DevToolsTimelineEvent,
  DomMutationKind,
  DomMutationRecord,
  DomMutationStats,
} from './types';
export { mountDevTools, type DevToolsUiHandle } from './ui';

/**
 * Creates or retrieves the singleton Sea DevTools controller.
 */
export function createDevTools(): DevToolsController {
  return getOrCreateDevToolsController();
}

/**
 * Takes a synchronous snapshot of the current reactive dependency graph.
 */
export function getReactiveGraphSnapshot(): DevToolsGraphSnapshot {
  return getOrCreateDevToolsController().getSnapshot();
}

/**
 * Mutates a reactive signal by its ID directly from DevTools.
 */
export function mutateSignal(id: number, nextValue: unknown): boolean {
  return getOrCreateDevToolsController().mutateSignal(id, nextValue);
}

/**
 * Inspects a reactive node by its ID.
 */
export function inspectNode(id: number): DevToolsGraphNode | undefined {
  return getOrCreateDevToolsController().inspectNode(id);
}

/**
 * Subscribes to real-time reactivity lifecycle events.
 */
export function onDevToolsEvent(
  listener: (event: DevToolsTimelineEvent) => void
): () => void {
  return getOrCreateDevToolsController().onEvent(listener);
}

/**
 * Initializes Sea DevTools and mounts the interactive UI overlay.
 */
export function attachDevTools(
  options: AttachDevToolsOptions = {}
): DevToolsUiHandle {
  const controller = getOrCreateDevToolsController();
  if (options.mountUi !== false && typeof document !== 'undefined') {
    return mountDevTools(options.container, options);
  }
  const initialLocale = options.lang ?? options.locale;
  let currentLocale: DevToolsLocale = initialLocale === 'id' ? 'id' : 'en';
  return {
    element: {} as HTMLElement,
    open() {},
    close() {},
    hide() {},
    minimize() {},
    restore() {},
    toggle() {},
    refresh() {},
    setLocale(locale) {
      currentLocale = locale === 'id' ? 'id' : 'en';
    },
    getLocale() {
      return currentLocale;
    },
    toggleMutationHighlight() {
      return false;
    },
    isMutationHighlightEnabled() {
      return false;
    },
    getMutationStats() {
      return {
        enabled: false,
        totalMutations: 0,
        textMutations: 0,
        attributeMutations: 0,
        childListMutations: 0,
        activeHighlights: 0,
      };
    },
    clearMutationRecords() {},
    getMutationHighlighter() {
      return null;
    },
    destroy() {
      controller.destroy();
    },
  };
}
