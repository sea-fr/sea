import {
  getDevToolsHook,
  resetNodeIdCounter,
  setDevToolsHook,
  type Computed,
  type ComputedNode,
  type EffectDispose,
  type EffectNode,
  type SeaDevToolsHook,
  type Signal,
  type SourceNode,
} from '@sea/reactivity';
import type {
  DevToolsController,
  DevToolsEventType,
  DevToolsGraphEdge,
  DevToolsGraphNode,
  DevToolsGraphSnapshot,
  DevToolsGraphStats,
  DevToolsNodeKind,
  DevToolsNodeState,
  DevToolsTimelineEvent,
} from './types';

interface InternalTrackedNode {
  readonly id: number;
  readonly kind: DevToolsNodeKind;
  name?: string;
  sourceNode?: SourceNode;
  subscriberNode?: ComputedNode<unknown> | EffectNode;
  sig?: Signal<unknown>;
  comp?: Computed<unknown>;
  dispose?: EffectDispose;
  createdAt: number;
  updatedAt: number;
  runCount: number;
  lastDurationMs: number;
  disposed: boolean;
  lastValue: unknown;
}

function formatSafeValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'function') return `ƒ ${val.name || 'anonymous'}()`;
  if (typeof val === 'string') {
    const compact = val.length > 80 ? `${val.slice(0, 77)}...` : val;
    return JSON.stringify(compact);
  }
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    return `Array(${val.length})`;
  }
  if (typeof val === 'object') {
    try {
      const keys = Object.keys(val as object);
      return `{ ${keys.slice(0, 3).join(', ')}${keys.length > 3 ? '...' : ''} }`;
    } catch {
      return '[Object]';
    }
  }
  return String(val);
}

export class SeaDevToolsHookImpl implements SeaDevToolsHook, DevToolsController {
  private readonly nodes = new Map<number, InternalTrackedNode>();
  private readonly events: DevToolsTimelineEvent[] = [];
  private readonly listeners = new Set<(event: DevToolsTimelineEvent) => void>();
  private eventCounter = 0;
  private mutationCount = 0;
  private maxEvents = 200;
  private snapshotDepth = 0;

  constructor() {
    setDevToolsHook(this);
  }

  private emitEvent(
    type: DevToolsEventType,
    meta: {
      nodeId?: number;
      nodeName?: string;
      nodeKind?: DevToolsNodeKind;
      oldValue?: unknown;
      newValue?: unknown;
      durationMs?: number;
      info?: string;
    }
  ): void {
    if (this.snapshotDepth > 0) return;
    const event: DevToolsTimelineEvent = {
      id: ++this.eventCounter,
      timestamp: Date.now(),
      type,
      ...meta,
    };
    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore listener failures
      }
    }
  }

  registerSignal(
    id: number,
    node: SourceNode,
    name?: string,
    initialValue?: unknown,
    sig?: Signal<unknown>
  ): void {
    const trackedName = name || `signal#${id}`;
    this.nodes.set(id, {
      id,
      kind: 'signal',
      name: trackedName,
      sourceNode: node,
      sig,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      runCount: 0,
      lastDurationMs: 0,
      disposed: false,
      lastValue: initialValue,
    });
    this.emitEvent('signal:create', {
      nodeId: id,
      nodeName: trackedName,
      nodeKind: 'signal',
      newValue: initialValue,
    });
  }

  registerComputed(
    id: number,
    node: ComputedNode<unknown>,
    name?: string,
    comp?: Computed<unknown>
  ): void {
    const trackedName = name || `computed#${id}`;
    this.nodes.set(id, {
      id,
      kind: 'computed',
      name: trackedName,
      sourceNode: node,
      subscriberNode: node,
      comp,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      runCount: 0,
      lastDurationMs: 0,
      disposed: false,
      lastValue: undefined,
    });
    this.emitEvent('computed:create', {
      nodeId: id,
      nodeName: trackedName,
      nodeKind: 'computed',
    });
  }

  registerEffect(
    id: number,
    node: EffectNode,
    name?: string,
    dispose?: EffectDispose
  ): void {
    const trackedName = name || `effect#${id}`;
    this.nodes.set(id, {
      id,
      kind: 'effect',
      name: trackedName,
      subscriberNode: node,
      dispose,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      runCount: 0,
      lastDurationMs: 0,
      disposed: false,
      lastValue: undefined,
    });
    this.emitEvent('effect:create', {
      nodeId: id,
      nodeName: trackedName,
      nodeKind: 'effect',
    });
  }

  onSignalWrite(id: number, oldValue: unknown, newValue: unknown): void {
    this.mutationCount++;
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.updatedAt = Date.now();
      tracked.runCount++;
      tracked.lastValue = newValue;
      this.emitEvent('signal:write', {
        nodeId: id,
        nodeName: tracked.name,
        nodeKind: 'signal',
        oldValue,
        newValue,
      });
    }
  }

  onComputedEvaluate(id: number, value: unknown, durationMs: number): void {
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.updatedAt = Date.now();
      tracked.runCount++;
      tracked.lastDurationMs = durationMs;
      tracked.lastValue = value;
      this.emitEvent('computed:evaluate', {
        nodeId: id,
        nodeName: tracked.name,
        nodeKind: 'computed',
        newValue: value,
        durationMs,
      });
    }
  }

  onEffectRun(id: number, durationMs: number): void {
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.updatedAt = Date.now();
      tracked.runCount++;
      tracked.lastDurationMs = durationMs;
      this.emitEvent('effect:run', {
        nodeId: id,
        nodeName: tracked.name,
        nodeKind: 'effect',
        durationMs,
      });
    }
  }

  onEffectDispose(id: number): void {
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.disposed = true;
      tracked.updatedAt = Date.now();
      this.nodes.delete(id);
      this.emitEvent('effect:dispose', {
        nodeId: id,
        nodeName: tracked.name,
        nodeKind: 'effect',
      });
    }
  }

  onComputedDispose(id: number): void {
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.disposed = true;
      this.nodes.delete(id);
    }
  }

  onSignalDispose(id: number): void {
    const tracked = this.nodes.get(id);
    if (tracked) {
      tracked.disposed = true;
      this.nodes.delete(id);
    }
  }

  onBatchStart(): void {
    this.emitEvent('batch:start', { info: 'Batch started' });
  }

  onBatchEnd(): void {
    this.emitEvent('batch:end', { info: 'Batch ended' });
  }

  onFlush(iterations: number): void {
    this.emitEvent('graph:flush', {
      info: `Flushed microtask queue (${iterations} iterations)`,
    });
  }

  mutateSignal(id: number, nextValue: unknown): boolean {
    const tracked = this.nodes.get(id);
    if (!tracked || tracked.kind !== 'signal' || !tracked.sig) {
      return false;
    }
    tracked.sig.set(nextValue);
    return true;
  }

  inspectNode(id: number): DevToolsGraphNode | undefined {
    const tracked = this.nodes.get(id);
    if (!tracked || tracked.disposed) return undefined;
    this.snapshotDepth++;
    try {
      return this.toGraphNode(tracked);
    } finally {
      this.snapshotDepth--;
    }
  }

  private toGraphNode(tracked: InternalTrackedNode): DevToolsGraphNode {
    const dependencies: number[] = [];
    const subscribers: number[] = [];

    if (tracked.subscriberNode) {
      let dep = tracked.subscriberNode.deps;
      while (dep) {
        if (dep.source && typeof dep.source.id === 'number') {
          dependencies.push(dep.source.id);
        }
        dep = dep.nextDep;
      }
    }

    if (tracked.sourceNode) {
      let sub = tracked.sourceNode.subs;
      while (sub) {
        if (sub.sub && typeof sub.sub.id === 'number') {
          subscribers.push(sub.sub.id);
        }
        sub = sub.nextSub;
      }
    }

    let state: DevToolsNodeState = 'clean';
    if (tracked.subscriberNode) {
      const s = tracked.subscriberNode.state & 0b11;
      state = s === 2 ? 'dirty' : s === 1 ? 'check' : 'clean';
    }

    let currentVal = tracked.lastValue;
    if (!tracked.disposed) {
      if (tracked.sig) {
        try {
          currentVal = tracked.sig.peek();
        } catch {}
      } else if (tracked.comp) {
        try {
          currentVal = tracked.comp.peek();
        } catch {}
      }
    }

    return {
      id: tracked.id,
      name: tracked.name || `${tracked.kind}#${tracked.id}`,
      kind: tracked.kind,
      state,
      value: currentVal,
      formattedValue: formatSafeValue(currentVal),
      version: tracked.sourceNode?.version ?? 0,
      runCount: tracked.runCount,
      lastDurationMs: tracked.lastDurationMs,
      createdAt: tracked.createdAt,
      updatedAt: tracked.updatedAt,
      dependencies,
      subscribers,
      disposed: tracked.disposed,
    };
  }

  getSnapshot(): DevToolsGraphSnapshot {
    this.snapshotDepth++;
    try {
      const nodes: DevToolsGraphNode[] = [];
      const edges: DevToolsGraphEdge[] = [];
      const edgeSet = new Set<string>();

      let totalSignals = 0;
      let totalComputeds = 0;
      let totalEffects = 0;
      let dirtyCount = 0;
      let cleanCount = 0;
      let checkCount = 0;

      for (const tracked of this.nodes.values()) {
        if (tracked.disposed) continue;
        const graphNode = this.toGraphNode(tracked);
        nodes.push(graphNode);

        if (graphNode.kind === 'signal') totalSignals++;
        else if (graphNode.kind === 'computed') totalComputeds++;
        else if (graphNode.kind === 'effect') totalEffects++;

        if (graphNode.state === 'dirty') dirtyCount++;
        else if (graphNode.state === 'check') checkCount++;
        else cleanCount++;

        for (const depId of graphNode.dependencies) {
          const edgeId = `${depId}->${graphNode.id}`;
          if (!edgeSet.has(edgeId)) {
            edgeSet.add(edgeId);
            edges.push({
              id: edgeId,
              source: depId,
              target: graphNode.id,
              active: graphNode.state === 'dirty' || graphNode.state === 'check',
            });
          }
        }
      }

      const { isAcyclic, cycleWarning } = this.checkAcyclicity(nodes);

      const stats: DevToolsGraphStats = {
        totalNodes: nodes.length,
        totalSignals,
        totalComputeds,
        totalEffects,
        dirtyCount,
        cleanCount,
        checkCount,
        mutationCount: this.mutationCount,
        isAcyclic,
        cycleWarning,
      };

      return {
        timestamp: Date.now(),
        nodes,
        edges,
        stats,
      };
    } finally {
      this.snapshotDepth--;
    }
  }

  private checkAcyclicity(nodes: DevToolsGraphNode[]): {
    isAcyclic: boolean;
    cycleWarning?: string;
  } {
    const inDegree = new Map<number, number>();
    const adj = new Map<number, number[]>();

    for (const node of nodes) {
      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }

    for (const node of nodes) {
      for (const depId of node.dependencies) {
        if (adj.has(depId)) {
          adj.get(depId)!.push(node.id);
          inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1);
        }
      }
    }

    const queue: number[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    let visitedCount = 0;
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++]!;
      visitedCount++;
      for (const v of adj.get(u) ?? []) {
        const deg = (inDegree.get(v) ?? 1) - 1;
        inDegree.set(v, deg);
        if (deg === 0) queue.push(v);
      }
    }

    const isAcyclic = visitedCount === nodes.length;
    return {
      isAcyclic,
      cycleWarning: isAcyclic
        ? undefined
        : 'Cycle detected in reactive dependency graph!',
    };
  }

  onEvent(listener: (event: DevToolsTimelineEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getEvents(limit = 100): readonly DevToolsTimelineEvent[] {
    return this.events.slice(-limit);
  }

  clearEvents(): void {
    this.events.length = 0;
  }

  reset(): void {
    this.nodes.clear();
    this.events.length = 0;
    this.mutationCount = 0;
    this.eventCounter = 0;
    resetNodeIdCounter(0);
  }

  destroy(): void {
    this.reset();
    this.listeners.clear();
    if (getDevToolsHook() === this) {
      setDevToolsHook(null);
    }
    if (activeController === this) {
      activeController = null;
    }
  }
}

let activeController: SeaDevToolsHookImpl | null = null;

export function getOrCreateDevToolsController(): SeaDevToolsHookImpl {
  if (!activeController) {
    activeController = new SeaDevToolsHookImpl();
  } else if (getDevToolsHook() !== activeController) {
    setDevToolsHook(activeController);
  }
  return activeController;
}
