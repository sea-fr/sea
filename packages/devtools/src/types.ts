export type DevToolsNodeKind = 'signal' | 'computed' | 'effect';
export type DevToolsNodeState = 'clean' | 'check' | 'dirty';

export interface DevToolsGraphNode {
  readonly id: number;
  readonly name: string;
  readonly kind: DevToolsNodeKind;
  readonly state: DevToolsNodeState;
  readonly value: unknown;
  readonly formattedValue: string;
  readonly version: number;
  readonly runCount: number;
  readonly lastDurationMs: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly dependencies: readonly number[];
  readonly subscribers: readonly number[];
  readonly disposed: boolean;
}

export interface DevToolsGraphEdge {
  readonly id: string;
  readonly source: number;
  readonly target: number;
  readonly active: boolean;
}

export type DevToolsEventType =
  | 'signal:create'
  | 'signal:write'
  | 'computed:create'
  | 'computed:evaluate'
  | 'effect:create'
  | 'effect:run'
  | 'effect:dispose'
  | 'batch:start'
  | 'batch:end'
  | 'graph:flush';

export interface DevToolsTimelineEvent {
  readonly id: number;
  readonly timestamp: number;
  readonly type: DevToolsEventType;
  readonly nodeId?: number;
  readonly nodeName?: string;
  readonly nodeKind?: DevToolsNodeKind;
  readonly oldValue?: unknown;
  readonly newValue?: unknown;
  readonly durationMs?: number;
  readonly info?: string;
}

export interface DevToolsGraphStats {
  readonly totalNodes: number;
  readonly totalSignals: number;
  readonly totalComputeds: number;
  readonly totalEffects: number;
  readonly dirtyCount: number;
  readonly cleanCount: number;
  readonly checkCount: number;
  readonly mutationCount: number;
  readonly isAcyclic: boolean;
  readonly cycleWarning?: string;
}

export interface DevToolsGraphSnapshot {
  readonly timestamp: number;
  readonly nodes: readonly DevToolsGraphNode[];
  readonly edges: readonly DevToolsGraphEdge[];
  readonly stats: DevToolsGraphStats;
}

export interface DevToolsController {
  getSnapshot(): DevToolsGraphSnapshot;
  mutateSignal(id: number, nextValue: unknown): boolean;
  inspectNode(id: number): DevToolsGraphNode | undefined;
  onEvent(listener: (event: DevToolsTimelineEvent) => void): () => void;
  getEvents(limit?: number): readonly DevToolsTimelineEvent[];
  clearEvents(): void;
  reset(): void;
  destroy(): void;
}

export type DevToolsLocale = 'en' | 'id';

export type DomMutationKind = 'text' | 'attributes' | 'childList';

export interface DomMutationRecord {
  readonly id: number;
  readonly timestamp: number;
  readonly kind: DomMutationKind;
  readonly targetTag: string;
  readonly attributeName?: string;
  readonly detail: string;
  readonly count: number;
}

export interface DomMutationStats {
  readonly enabled: boolean;
  readonly totalMutations: number;
  readonly textMutations: number;
  readonly attributeMutations: number;
  readonly childListMutations: number;
  readonly activeHighlights: number;
}

export interface AttachDevToolsOptions {
  mountUi?: boolean;
  container?: HTMLElement | string;
  hotkey?: boolean;
  position?: 'bottom-right' | 'bottom-left';
  defaultOpen?: boolean;
  locale?: DevToolsLocale;
  lang?: DevToolsLocale;
  highlightMutations?: boolean;
  mutationHighlightDurationMs?: number;
  mutationRoot?: HTMLElement;
}

