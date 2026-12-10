import {
  isHydrateHandle,
  removeInclusiveRange,
  removeRange,
  syncDelegatedRoots,
  withHydrationScope,
  type ComponentFn,
  type SlotsMap,
} from '@sea/dom';
import { createRoot } from '@sea/reactivity';
import { SeaError } from '@sea/shared';
import { flushMountQueue, runWithMountQueue, type MountedApp } from './mount';

export function hydrate<P extends object = Record<string, unknown>>(
  Component: ComponentFn<P>,
  target: Element | string,
  props: P = {} as P,
  slots: SlotsMap = {}
): MountedApp {
  const container =
    typeof target === 'string' ? document.querySelector(target) : target;

  if (!container) {
    throw new SeaError(
      'HYDRATE_TARGET_NOT_FOUND',
      `Hydrate target "${String(target)}" was not found in the document.`
    );
  }

  let disposeRoot: (() => void) | null = null;
  let unmounted = false;
  const mountStart = document.createComment('');
  const mountEnd = document.createComment('');

  container.insertBefore(mountStart, container.firstChild);
  container.appendChild(mountEnd);

  const { queue } = runWithMountQueue(() => {
    createRoot((dispose) => {
      disposeRoot = dispose;
      const output = withHydrationScope(mountStart, mountEnd, () => Component(props, slots));
      if (!isHydrateHandle(output)) {
        removeRange(mountStart, mountEnd);
        container.insertBefore(output, mountEnd);
      }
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
