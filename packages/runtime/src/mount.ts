import { removeInclusiveRange, syncDelegatedRoots, type ComponentFn, type SlotsMap } from '@sea/dom';
import {
  createRoot,
  getOwner,
  onCleanup,
  runWithOwner,
  type Owner,
} from '@sea/reactivity';
import { SeaError } from '@sea/shared';

export interface MountedApp {
  unmount(): void;
}

export interface MountQueueItem {
  owner: Owner | null;
  fn: () => void | (() => void);
}

let activeMountQueue: MountQueueItem[] | null = null;

export function runWithMountQueue<T>(fn: () => T): { result: T; queue: MountQueueItem[] } {
  const prevQueue = activeMountQueue;
  const queue: MountQueueItem[] = [];
  activeMountQueue = queue;
  try {
    const result = fn();
    return { result, queue };
  } finally {
    activeMountQueue = prevQueue;
  }
}

export function flushMountQueue(queue: MountQueueItem[]): void {
  for (const item of queue) {
    if (item.owner?.disposed) continue;
    runWithOwner(item.owner, () => {
      const cleanup = item.fn();
      if (typeof cleanup === 'function') {
        onCleanup(cleanup);
      }
    });
  }
}

export function onMount(fn: () => void | (() => void)): void {
  const owner = getOwner();
  if (activeMountQueue) {
    activeMountQueue.push({ owner, fn });
    return;
  }
  queueMicrotask(() => {
    if (owner?.disposed) return;
    runWithOwner(owner, () => {
      const cleanup = fn();
      if (typeof cleanup === 'function') {
        onCleanup(cleanup);
      }
    });
  });
}

export function mount<P extends object = Record<string, unknown>>(
  Component: ComponentFn<P>,
  target: Element | ShadowRoot | string,
  props: P = {} as P,
  slots: SlotsMap = {}
): MountedApp {
  const container =
    typeof target === 'string' ? document.querySelector(target) : target;

  if (!container) {
    throw new SeaError(
      'MOUNT_TARGET_NOT_FOUND',
      `Mount target "${String(target)}" was not found in the document.`
    );
  }

  let disposeRoot: (() => void) | null = null;
  let unmounted = false;
  const mountStart = document.createComment('');
  const mountEnd = document.createComment('');

  const { queue } = runWithMountQueue(() => {
    createRoot((dispose) => {
      disposeRoot = dispose;
      const output = Component(props, slots);
      container.appendChild(mountStart);
      container.appendChild(output);
      container.appendChild(mountEnd);
      syncDelegatedRoots(container);
    });
  });

  flushMountQueue(queue);

  return {
    unmount(): void {
      if (unmounted) return;
      unmounted = true;
      disposeRoot?.();
      removeInclusiveRange(mountStart, mountEnd);
    },
  };
}

export function unmount(app: MountedApp): void {
  app.unmount();
}
