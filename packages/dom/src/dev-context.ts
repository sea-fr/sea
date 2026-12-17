import { getOwner, type Owner } from '@sea/reactivity';

export interface SeaDevMeta {
  component?: string;
  template?: string;
  attribute?: string;
}

export interface DevContextEntry {
  component?: string;
  template?: string;
}

const devStack: DevContextEntry[] = [];
const ownerDevMeta = new WeakMap<Owner, DevContextEntry>();

function getProcessNodeEnv(): string | undefined {
  const proc = (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process;
  return proc?.env?.NODE_ENV;
}

export function isExplicitProd(): boolean {
  const g = globalThis as { __SEA_DEV__?: unknown };
  if (typeof g.__SEA_DEV__ === 'boolean') {
    return !g.__SEA_DEV__;
  }
  try {
    const metaEnv = (import.meta as { env?: { DEV?: boolean; PROD?: boolean; MODE?: string } }).env;
    if (metaEnv) {
      if (metaEnv.PROD === true || metaEnv.MODE === 'production') return true;
      if (metaEnv.DEV === true) return false;
    }
  } catch {
    // ignore environments without import.meta
  }
  return getProcessNodeEnv() === 'production';
}

export function isDevMode(devMeta?: SeaDevMeta): boolean {
  const g = globalThis as { __SEA_DEV__?: unknown };
  if (typeof g.__SEA_DEV__ === 'boolean') {
    return g.__SEA_DEV__;
  }
  try {
    const metaEnv = (import.meta as { env?: { DEV?: boolean; PROD?: boolean; MODE?: string } }).env;
    if (metaEnv) {
      if (metaEnv.PROD === true || metaEnv.MODE === 'production') return false;
      if (metaEnv.DEV === true) return true;
      if (metaEnv.MODE) return metaEnv.MODE !== 'production';
    }
  } catch {
    // ignore environments without import.meta
  }
  const nodeEnv = getProcessNodeEnv();
  if (nodeEnv) {
    return nodeEnv !== 'production';
  }
  return devMeta !== undefined && !isExplicitProd();
}

export const SEA_ERROR_SOURCE = Symbol.for('sea.error_source');

export interface SeaErrorSourceInfo {
  component?: string;
  sourceFile?: string;
}

export interface SeaComponentMetaTarget {
  readonly name?: string;
  readonly __seaName?: string;
  readonly __seaSource?: string;
}

export type SeaComponentMetaInput =
  | ((props: never, slots?: never) => unknown)
  | SeaComponentMetaTarget;

export function attachSeaErrorSource(
  err: unknown,
  comp?: SeaComponentMetaInput | null,
  fallbackName?: string
): void {
  if (isExplicitProd() || !err || (typeof err !== 'object' && typeof err !== 'function')) {
    return;
  }
  const rec = err as Record<symbol, SeaErrorSourceInfo | undefined>;
  if (rec[SEA_ERROR_SOURCE]) {
    return;
  }
  const meta = comp as SeaComponentMetaTarget | null | undefined;
  const rawName = meta?.__seaName || meta?.name || fallbackName;
  const component = rawName && rawName !== 'default' && rawName !== 'anonymous' ? rawName : undefined;
  const sourceFile = meta?.__seaSource || undefined;
  if (!component && !sourceFile) {
    return;
  }
  try {
    rec[SEA_ERROR_SOURCE] = { component, sourceFile };
  } catch {
    // ignore non-extensible error objects
  }
}

export function withDevComponent<T>(
  componentName: string | undefined,
  fn: () => T,
  comp?: SeaComponentMetaInput
): T {
  if (isExplicitProd()) {
    return fn();
  }
  const meta = comp as SeaComponentMetaTarget | undefined;
  const entry: DevContextEntry = {
    component: meta?.__seaName || componentName || 'AnonymousComponent',
  };
  const owner = getOwner();
  if (owner) {
    const prevOwnerEntry = ownerDevMeta.get(owner);
    ownerDevMeta.set(owner, { ...prevOwnerEntry, component: entry.component });
  }
  devStack.push(entry);
  try {
    return fn();
  } catch (err) {
    attachSeaErrorSource(err, comp);
    throw err;
  } finally {
    devStack.pop();
  }
}

export function recordDevTemplate(html: string, componentName?: string): void {
  if (isExplicitProd()) return;
  if (!isDevMode() && !componentName) return;

  const top = devStack[devStack.length - 1];
  if (top) {
    top.template = html;
    if (componentName && !top.component) {
      top.component = componentName;
    }
  }
  const owner = getOwner();
  if (owner) {
    const existing = ownerDevMeta.get(owner);
    ownerDevMeta.set(owner, {
      component: existing?.component ?? componentName,
      template: html,
    });
  }
}

export function getInheritedDevContext(): DevContextEntry {
  const result: DevContextEntry = {};
  for (let i = devStack.length - 1; i >= 0; i--) {
    const frame = devStack[i]!;
    if (!result.component && frame.component) result.component = frame.component;
    if (!result.template && frame.template) result.template = frame.template;
    if (result.component && result.template) return result;
  }
  let curr = getOwner();
  while (curr) {
    const entry = ownerDevMeta.get(curr);
    if (entry) {
      if (!result.component && entry.component) result.component = entry.component;
      if (!result.template && entry.template) result.template = entry.template;
      if (result.component && result.template) return result;
    }
    curr = curr.parent;
  }
  return result;
}
