import { SeaOwnerError } from '@sea/shared';

export interface Owner {
  readonly parent: Owner | null;
  readonly children: Set<Owner>;
  readonly cleanups: Array<() => void>;
  contextMap: Map<symbol | string, unknown> | null;
  errorHandlers: Array<(err: unknown) => void> | null;
  disposed: boolean;
}

let activeOwner: Owner | null = null;

export function createOwner(
  parent: Owner | null = activeOwner,
  attachToParent = true
): Owner {
  const owner: Owner = {
    parent,
    children: new Set(),
    cleanups: [],
    contextMap: null,
    errorHandlers: null,
    disposed: false,
  };
  if (attachToParent && parent && !parent.disposed) {
    parent.children.add(owner);
  }
  return owner;
}

export function disposeOwner(owner: Owner): void {
  if (owner.disposed) return;
  owner.disposed = true;

  if (owner.children.size > 0) {
    const children = Array.from(owner.children);
    owner.children.clear();
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child) disposeOwner(child);
    }
  }

  const { cleanups } = owner;
  if (cleanups.length > 0) {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      const fn = cleanups[i];
      if (fn) {
        try {
          fn();
        } catch {
          // Continue disposing remaining cleanups deterministically
        }
      }
    }
    cleanups.length = 0;
  }

  if (owner.parent && !owner.parent.disposed) {
    owner.parent.children.delete(owner);
  }
  owner.contextMap = null;
  owner.errorHandlers = null;
}

export function getOwner(): Owner | null {
  return activeOwner;
}

export function setActiveOwner(owner: Owner | null): Owner | null {
  const prev = activeOwner;
  activeOwner = owner;
  return prev;
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const prev = activeOwner;
  activeOwner = owner;
  try {
    return fn();
  } finally {
    activeOwner = prev;
  }
}

export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const root = createOwner(null);
  const dispose = (): void => disposeOwner(root);
  return runWithOwner(root, () => fn(dispose));
}

export function onCleanup(fn: () => void): void {
  if (!activeOwner || activeOwner.disposed) {
    return;
  }
  activeOwner.cleanups.push(fn);
}

export function setContextValue<T>(key: symbol | string, value: T): void {
  if (!activeOwner) {
    throw new SeaOwnerError('Cannot call context.provide() outside a component or reactive root.');
  }
  if (!activeOwner.contextMap) {
    activeOwner.contextMap = new Map();
  }
  activeOwner.contextMap.set(key, value);
}

export function getContextValue<T>(key: symbol | string): { found: boolean; value: T | undefined } {
  let curr: Owner | null = activeOwner;
  while (curr) {
    if (curr.contextMap && curr.contextMap.has(key)) {
      return { found: true, value: curr.contextMap.get(key) as T };
    }
    curr = curr.parent;
  }
  return { found: false, value: undefined };
}

export function onError(handler: (err: unknown) => void): void {
  if (!activeOwner || activeOwner.disposed) {
    return;
  }
  if (!activeOwner.errorHandlers) {
    activeOwner.errorHandlers = [];
  }
  activeOwner.errorHandlers.push(handler);
}

export function handleOwnerError(owner: Owner | null, err: unknown): boolean {
  let curr: Owner | null = owner;
  while (curr) {
    if (!curr.disposed && curr.errorHandlers && curr.errorHandlers.length > 0) {
      const handlers = curr.errorHandlers;
      for (let i = handlers.length - 1; i >= 0; i--) {
        const handler = handlers[i];
        if (!handler) continue;
        try {
          handler(err);
          return true;
        } catch (nextErr) {
          err = nextErr;
        }
      }
    }
    curr = curr.parent;
  }
  return false;
}
