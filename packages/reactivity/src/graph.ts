import { SeaReactiveCycleError } from '@sea/shared';
import {
  createOwner,
  disposeOwner,
  getOwner,
  handleOwnerError,
  onCleanup,
  runWithOwner,
  type Owner,
} from './ownership';

const CLEAN = 0;
const CHECK = 1;
const DIRTY = 2;
type NodeState = typeof CLEAN | typeof CHECK | typeof DIRTY;

const MAX_FLUSH_ITERATIONS = 100;

export type EqualsFn<T> = (prev: T, next: T) => boolean;

export interface Signal<T> {
  get(): T;
  peek(): T;
  set(value: T): void;
  update(fn: (prev: T) => T): void;
}

export interface Computed<T> {
  get(): T;
  peek(): T;
}

export type EffectCleanup = void | (() => void);
export type EffectDispose = () => void;

export interface SeaDevToolsHook {
  registerSignal(
    id: number,
    node: SourceNode,
    name?: string,
    initialValue?: unknown,
    sig?: Signal<unknown>
  ): void;
  registerComputed(
    id: number,
    node: ComputedNode<unknown>,
    name?: string,
    comp?: Computed<unknown>
  ): void;
  registerEffect(
    id: number,
    node: EffectNode,
    name?: string,
    dispose?: EffectDispose
  ): void;
  onSignalWrite(id: number, oldValue: unknown, newValue: unknown): void;
  onComputedEvaluate(id: number, value: unknown, durationMs: number): void;
  onEffectRun(id: number, durationMs: number): void;
  onEffectDispose(id: number): void;
  onBatchStart(): void;
  onBatchEnd(): void;
  onFlush(iterations: number): void;
}

export type SignalOptions<T> = { equals?: EqualsFn<T>; name?: string };
export type ComputedOptions<T> = { equals?: EqualsFn<T>; name?: string };
export type EffectOptions = { name?: string };

export interface SourceNode {
  id: number;
  name?: string;
  subs: Link | null;
  subsTail: Link | null;
  version: number;
  lastSub: SubscriberNode | null;
  lastRunId: number;
}

export interface SubscriberNode {
  id: number;
  name?: string;
  kind: 'computed' | 'effect';
  deps: Link | null;
  depsTail: Link | null;
  state: NodeState;
  runId: number;
}

interface Link {
  source: SourceNode;
  sub: SubscriberNode;
  version: number;
  prevSub: Link | null;
  nextSub: Link | null;
  prevDep: Link | null;
  nextDep: Link | null;
}

export interface ComputedNode<T> extends SourceNode, SubscriberNode {
  kind: 'computed';
  fn: () => T;
  owner: Owner | null;
  value: T;
  initialized: boolean;
  equals: EqualsFn<T>;
  computing: boolean;
}

export interface EffectNode extends SubscriberNode {
  kind: 'effect';
  fn: () => EffectCleanup;
  owner: Owner;
  childScope: Owner | null;
  disposed: boolean;
  queued: boolean;
}

const SIGNAL_BRAND = Symbol('sea.signal');

let nextNodeId = 0;
let devHook: SeaDevToolsHook | null =
  typeof globalThis !== 'undefined' && (globalThis as any).__SEA_DEVTOOLS_HOOK__
    ? (globalThis as any).__SEA_DEVTOOLS_HOOK__
    : null;

export function setDevToolsHook(hook: SeaDevToolsHook | null): void {
  devHook = hook;
  if (typeof globalThis !== 'undefined') {
    (globalThis as any).__SEA_DEVTOOLS_HOOK__ = hook;
  }
}

export function getDevToolsHook(): SeaDevToolsHook | null {
  return devHook;
}

export function resetNodeIdCounter(val = 0): void {
  nextNodeId = val;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function parseEqOpt<T>(
  opt?: EqualsFn<T> | { equals?: EqualsFn<T>; name?: string },
  nameOverride?: string
): [EqualsFn<T>, string | undefined] {
  if (typeof opt === 'function') return [opt, nameOverride];
  return [opt?.equals ?? Object.is, nameOverride ?? opt?.name];
}

let activeSub: SubscriberNode | null = null;
let batchDepth = 0;
let flushScheduled = false;
let isFlushing = false;
let pendingQueue: EffectNode[] = [];

function linkSource(source: SourceNode, sub: SubscriberNode): void {
  if (source.lastSub === sub && source.lastRunId === sub.runId) {
    return;
  }
  source.lastSub = sub;
  source.lastRunId = sub.runId;

  const link: Link = {
    source,
    sub,
    version: source.version,
    prevSub: source.subsTail,
    nextSub: null,
    prevDep: sub.depsTail,
    nextDep: null,
  };

  if (source.subsTail) {
    source.subsTail.nextSub = link;
  } else {
    source.subs = link;
  }
  source.subsTail = link;

  if (sub.depsTail) {
    sub.depsTail.nextDep = link;
  } else {
    sub.deps = link;
  }
  sub.depsTail = link;
}

function unlinkDeps(sub: SubscriberNode): void {
  let link = sub.deps;
  sub.deps = null;
  sub.depsTail = null;

  while (link) {
    const nextDep = link.nextDep;
    const { source, prevSub, nextSub } = link;

    if (prevSub) {
      prevSub.nextSub = nextSub;
    } else {
      source.subs = nextSub;
    }

    if (nextSub) {
      nextSub.prevSub = prevSub;
    } else {
      source.subsTail = prevSub;
    }

    if (source.lastSub === sub) {
      source.lastSub = null;
    }

    link.prevSub = null;
    link.nextSub = null;
    link.prevDep = null;
    link.nextDep = null;
    link = nextDep;
  }
}

function markNode(sub: SubscriberNode, state: NodeState): void {
  if (sub.state < state) {
    const wasClean = sub.state === CLEAN;
    sub.state = state;
    if (sub.kind === 'effect') {
      const eff = sub as EffectNode;
      if (wasClean && !eff.disposed) {
        enqueueEffect(eff);
      }
    } else {
      const comp = sub as ComputedNode<unknown>;
      if (wasClean) {
        let link = comp.subs;
        while (link) {
          markNode(link.sub, CHECK);
          link = link.nextSub;
        }
      }
    }
  }
}

function notifySource(source: SourceNode): void {
  let link = source.subs;
  while (link) {
    markNode(link.sub, DIRTY);
    link = link.nextSub;
  }
  if (batchDepth === 0 && !isFlushing && pendingQueue.length > 0 && !flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushMicrotask);
  }
}

function enqueueEffect(eff: EffectNode): void {
  if (eff.queued || eff.disposed) return;
  eff.queued = true;
  pendingQueue.push(eff);
}

function flushMicrotask(): void {
  flushScheduled = false;
  if (batchDepth === 0 && !isFlushing) {
    drainQueue();
  }
}

function isSubscriberDirty(sub: SubscriberNode): boolean {
  if (sub.state === DIRTY) return true;
  if (sub.state === CLEAN) return false;

  let link = sub.deps;
  while (link) {
    const dep = link.source;
    if ('kind' in dep && (dep as ComputedNode<unknown>).kind === 'computed') {
      evaluateComputed(dep as ComputedNode<unknown>);
    }
    if (dep.version !== link.version) {
      sub.state = DIRTY;
      return true;
    }
    link = link.nextDep;
  }

  sub.state = CLEAN;
  return false;
}

function evaluateComputed<T>(node: ComputedNode<T>): void {
  if (!node.initialized) {
    node.state = DIRTY;
  } else if (!isSubscriberDirty(node)) {
    return;
  }

  if (node.computing) {
    throw new SeaReactiveCycleError(1, 'Cycle detected inside derive/computed evaluation');
  }

  node.computing = true;
  unlinkDeps(node);
  node.runId++;
  node.state = CLEAN;

  const prevSub = activeSub;
  activeSub = node;
  let nextValue: T;
  const startT = devHook ? now() : 0;
  try {
    nextValue = node.owner ? runWithOwner(node.owner, node.fn) : node.fn();
  } catch (err) {
    node.state = DIRTY;
    throw err;
  } finally {
    activeSub = prevSub;
    node.computing = false;
  }

  if (!node.initialized) {
    node.value = nextValue;
    node.initialized = true;
    node.version++;
  } else if (!node.equals(node.value, nextValue)) {
    node.value = nextValue;
    node.version++;
  }

  if (devHook) {
    devHook.onComputedEvaluate(node.id, node.value, now() - startT);
  }
}

function runEffect(eff: EffectNode): void {
  if (eff.disposed || eff.owner.disposed) return;

  cleanupEffectScope(eff);
  unlinkDeps(eff);
  eff.runId++;
  eff.state = CLEAN;

  const scope = createOwner(eff.owner, false);
  eff.childScope = scope;

  const prevSub = activeSub;
  activeSub = eff;
  const startT = devHook ? now() : 0;
  try {
    const cleanup = runWithOwner(scope, eff.fn);
    if (typeof cleanup === 'function') {
      scope.cleanups.push(cleanup);
    }
  } catch (err) {
    if (!handleOwnerError(scope, err)) {
      throw err;
    }
  } finally {
    activeSub = prevSub;
  }

  if (devHook) {
    devHook.onEffectRun(eff.id, now() - startT);
  }
}

function cleanupEffectScope(eff: EffectNode): void {
  if (eff.childScope) {
    const scope = eff.childScope;
    eff.childScope = null;
    disposeOwner(scope);
  }
}

function drainQueue(): void {
  if (isFlushing) return;
  isFlushing = true;
  let iterations = 0;

  try {
    while (pendingQueue.length > 0) {
      iterations++;
      if (iterations > MAX_FLUSH_ITERATIONS) {
        const remaining = pendingQueue;
        pendingQueue = [];
        for (let i = 0; i < remaining.length; i++) {
          const item = remaining[i];
          if (item) item.queued = false;
        }
        throw new SeaReactiveCycleError(MAX_FLUSH_ITERATIONS);
      }

      const batchList = pendingQueue;
      pendingQueue = [];

      for (let i = 0; i < batchList.length; i++) {
        const eff = batchList[i];
        if (!eff) continue;
        eff.queued = false;
        if (eff.disposed || eff.owner.disposed) continue;
        try {
          if (isSubscriberDirty(eff)) {
            runEffect(eff);
          }
        } catch (err) {
          if (!handleOwnerError(eff.childScope ?? eff.owner, err)) {
            throw err;
          }
        }
      }
    }
  } finally {
    isFlushing = false;
    flushScheduled = false;
    if (devHook) devHook.onFlush(iterations);
  }
}

export function signal<T>(
  initialValue: T,
  equalsOrOptions?: EqualsFn<T> | SignalOptions<T>,
  nameOverride?: string
): Signal<T> {
  const [equals, name] = parseEqOpt(equalsOrOptions, nameOverride);
  let current = initialValue;
  const id = ++nextNodeId;
  const source: SourceNode = {
    id,
    name,
    subs: null,
    subsTail: null,
    version: 0,
    lastSub: null,
    lastRunId: 0,
  };

  const sig: Signal<T> & { [SIGNAL_BRAND]: true } = {
    [SIGNAL_BRAND]: true,
    get(): T {
      if (activeSub) linkSource(source, activeSub);
      return current;
    },
    peek(): T {
      return current;
    },
    set(next: T): void {
      if (equals(current, next)) return;
      const prev = current;
      current = next;
      source.version++;
      if (devHook) devHook.onSignalWrite(id, prev, next);
      notifySource(source);
    },
    update(fn: (prev: T) => T): void {
      sig.set(fn(current));
    },
  };

  if (devHook) devHook.registerSignal(id, source, name, current, sig as Signal<unknown>);
  return sig;
}

export function computed<T>(
  fn: () => T,
  equalsOrOptions?: EqualsFn<T> | ComputedOptions<T>,
  nameOverride?: string
): Computed<T> {
  const [equals, name] = parseEqOpt(equalsOrOptions, nameOverride);
  const owner = getOwner();
  const id = ++nextNodeId;
  const node: ComputedNode<T> = {
    id,
    name,
    kind: 'computed',
    fn,
    owner,
    value: undefined as T,
    initialized: false,
    equals,
    computing: false,
    subs: null,
    subsTail: null,
    deps: null,
    depsTail: null,
    state: DIRTY,
    version: 0,
    runId: 0,
    lastSub: null,
    lastRunId: 0,
  };

  if (owner) {
    onCleanup(() => {
      unlinkDeps(node);
    });
  }

  const comp: Computed<T> = {
    get(): T {
      evaluateComputed(node);
      if (activeSub) linkSource(node, activeSub);
      return node.value;
    },
    peek(): T {
      evaluateComputed(node);
      return node.value;
    },
  };

  if (devHook) devHook.registerComputed(id, node as ComputedNode<unknown>, name, comp as Computed<unknown>);
  return comp;
}

export function effect(
  fn: () => EffectCleanup,
  optionsOrName?: EffectOptions | string
): EffectDispose {
  const name = typeof optionsOrName === 'string' ? optionsOrName : optionsOrName?.name;
  const owner = getOwner() ?? createOwner(null);
  const id = ++nextNodeId;
  const eff: EffectNode = {
    id,
    name,
    kind: 'effect',
    fn,
    owner,
    childScope: null,
    disposed: false,
    queued: false,
    deps: null,
    depsTail: null,
    state: DIRTY,
    runId: 0,
  };

  const dispose = (): void => {
    if (eff.disposed) return;
    eff.disposed = true;
    eff.queued = false;
    cleanupEffectScope(eff);
    unlinkDeps(eff);
    if (devHook) devHook.onEffectDispose(id);
  };

  if (getOwner()) onCleanup(dispose);
  if (devHook) devHook.registerEffect(id, eff, name, dispose);

  runEffect(eff);

  if (batchDepth === 0 && !isFlushing && pendingQueue.length > 0 && !flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushMicrotask);
  }

  return dispose;
}

export function batch<T>(fn: () => T): T {
  batchDepth++;
  if (devHook && batchDepth === 1) {
    devHook.onBatchStart();
  }
  try {
    return fn();
  } finally {
    batchDepth--;
    if (devHook && batchDepth === 0) {
      devHook.onBatchEnd();
    }
    if (batchDepth === 0 && !isFlushing && pendingQueue.length > 0 && !flushScheduled) {
      flushScheduled = true;
      queueMicrotask(flushMicrotask);
    }
  }
}

export function flushSync<T>(fn?: () => T): T {
  let result = undefined as T;
  if (fn) {
    batchDepth++;
    try {
      result = fn();
    } finally {
      batchDepth--;
    }
  }
  if (batchDepth === 0 && !isFlushing) {
    drainQueue();
  }
  return result;
}

export function untrack<T>(fn: () => T): T {
  const prev = activeSub;
  activeSub = null;
  try {
    return fn();
  } finally {
    activeSub = prev;
  }
}

export function isSignal(value: unknown): value is Signal<unknown> {
  return typeof value === 'object' && value !== null && SIGNAL_BRAND in value;
}
