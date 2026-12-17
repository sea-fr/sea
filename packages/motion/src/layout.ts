import type { ActionReturn } from '@sea/dom';

const layoutRegistry = new Map<string, DOMRect>();

export interface LayoutOptions {
  readonly layoutId: string;
  readonly duration?: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Action supporting shared element transitions via layoutId bindings (FLIP animation technique).
 */
export function layout(
  node: HTMLElement,
  options: LayoutOptions | string
): ActionReturn<LayoutOptions | string> {
  let layoutId = typeof options === 'string' ? options : options.layoutId;
  let duration = typeof options === 'object' && options.duration !== undefined ? options.duration : 300;
  let destroyed = false;
  let rafId: number | null = null;
  let activeCleanup: (() => void) | null = null;

  const measureAndFlip = (): void => {
    if (destroyed || !layoutId || typeof node.getBoundingClientRect !== 'function') return;

    const prevRect = layoutRegistry.get(layoutId);
    const currentRect = node.getBoundingClientRect();

    if (
      prevRect &&
      !prefersReducedMotion() &&
      prevRect.width > 0 &&
      prevRect.height > 0 &&
      currentRect.width > 0 &&
      currentRect.height > 0
    ) {
      const dx = prevRect.left - currentRect.left;
      const dy = prevRect.top - currentRect.top;
      const dw = prevRect.width / currentRect.width;
      const dh = prevRect.height / currentRect.height;

      const hasMove = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
      const hasScale = Math.abs(dw - 1) > 0.01 || Math.abs(dh - 1) > 0.01;

      if (hasMove || hasScale) {
        if (activeCleanup) {
          activeCleanup();
          activeCleanup = null;
        }
        node.style.transform = `translate(${dx}px, ${dy}px) scale(${dw}, ${dh})`;
        node.style.transformOrigin = 'top left';

        const schedule = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 16) as unknown as number;
        rafId = schedule(() => {
          rafId = null;
          if (destroyed) return;
          void node.getBoundingClientRect();
          node.style.transition = `transform ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`;
          node.style.transform = 'none';

          const cleanupTransition = () => {
            node.style.transition = '';
            node.style.transformOrigin = '';
            node.style.transform = '';
            node.removeEventListener('transitionend', cleanupTransition);
            if (activeCleanup === cleanupTransition) {
              activeCleanup = null;
            }
          };
          activeCleanup = cleanupTransition;
          node.addEventListener('transitionend', cleanupTransition);
        });
      }
    }

    if (currentRect.width > 0 || currentRect.height > 0) {
      layoutRegistry.set(layoutId, currentRect);
    }
  };

  if (node.isConnected) {
    measureAndFlip();
  } else {
    queueMicrotask(measureAndFlip);
  }

  return {
    update(next: LayoutOptions | string) {
      layoutId = typeof next === 'string' ? next : next.layoutId;
      if (typeof next === 'object' && next.duration !== undefined) {
        duration = next.duration;
      }
      if (layoutId && typeof node.getBoundingClientRect === 'function') {
        const rect = node.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          layoutRegistry.set(layoutId, rect);
        }
      }
    },
    destroy() {
      destroyed = true;
      if (rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (activeCleanup) {
        activeCleanup();
        activeCleanup = null;
      }
      if (layoutId && node.isConnected && typeof node.getBoundingClientRect === 'function') {
        const rect = node.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          layoutRegistry.set(layoutId, rect);
        }
      }
    },
  };
}
