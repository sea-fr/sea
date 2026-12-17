import type { ActionReturn } from './attrs';

export { delegate, useAction, type ActionFn, type ActionReturn } from './attrs';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

export interface FocusTrapOptions {
  readonly enabled?: boolean;
}

/**
 * Traps keyboard focus within a container element (ideal for modals, dialogs, drawers).
 * Automatically restores focus to the previously active element upon destruction or disablement.
 */
export function focusTrap(
  node: HTMLElement,
  optionsOrEnabled: boolean | FocusTrapOptions = true
): ActionReturn<boolean | FocusTrapOptions> {
  let isEnabled = typeof optionsOrEnabled === 'object' ? (optionsOrEnabled.enabled ?? true) : optionsOrEnabled;
  let previousActiveElement: HTMLElement | null = null;

  const activate = (): void => {
    if (!isEnabled) return;
    previousActiveElement = (document.activeElement as HTMLElement) ?? null;

    // Focus first focusable element inside node if focus isn't already inside
    if (!node.contains(document.activeElement)) {
      const focusables = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      const first = focusables[0];
      if (first) {
        first.focus();
      } else {
        node.setAttribute('tabindex', '-1');
        node.focus();
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (!isEnabled || e.key !== 'Tab') return;
    const focusables = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement
    );
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement as HTMLElement;

    if (e.shiftKey) {
      if (active === first || !node.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (active === last || !node.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  if (isEnabled) {
    activate();
    document.addEventListener('keydown', handleKeyDown, true);
  }

  return {
    update(next: boolean | FocusTrapOptions) {
      const nextEnabled = typeof next === 'object' ? (next.enabled ?? true) : next;
      if (nextEnabled !== isEnabled) {
        isEnabled = nextEnabled;
        if (isEnabled) {
          activate();
          document.addEventListener('keydown', handleKeyDown, true);
        } else {
          document.removeEventListener('keydown', handleKeyDown, true);
          if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
            previousActiveElement.focus();
            previousActiveElement = null;
          }
        }
      }
    },
    destroy() {
      if (isEnabled) {
        document.removeEventListener('keydown', handleKeyDown, true);
        if (previousActiveElement && typeof previousActiveElement.focus === 'function') {
          previousActiveElement.focus();
          previousActiveElement = null;
        }
      }
    },
  };
}

export type ClickOutsideCallback = (event: MouseEvent | PointerEvent) => void;

/**
 * Triggers a callback when a pointer/click event occurs outside the element boundary.
 */
export function clickOutside(
  node: HTMLElement,
  callback: ClickOutsideCallback
): ActionReturn<ClickOutsideCallback> {
  let cb = callback;

  const handlePointerDown = (e: MouseEvent | PointerEvent): void => {
    const target = e.target as Node | null;
    if (target && !node.contains(target) && node.isConnected) {
      cb(e);
    }
  };

  document.addEventListener('pointerdown', handlePointerDown, true);

  return {
    update(next: ClickOutsideCallback) {
      if (typeof next === 'function') {
        cb = next;
      }
    },
    destroy() {
      document.removeEventListener('pointerdown', handlePointerDown, true);
    },
  };
}

/**
 * Marks an element as inert (disabling interaction and hiding from accessibility tree).
 */
export function inert(
  node: HTMLElement,
  enabled: boolean = true
): ActionReturn<boolean> {
  let isEnabled = enabled;

  const apply = (val: boolean): void => {
    if (val) {
      node.setAttribute('inert', '');
      node.setAttribute('aria-hidden', 'true');
    } else {
      node.removeAttribute('inert');
      node.removeAttribute('aria-hidden');
    }
  };

  apply(isEnabled);

  return {
    update(next: boolean) {
      if (next !== isEnabled) {
        isEnabled = next;
        apply(isEnabled);
      }
    },
    destroy() {
      apply(false);
    },
  };
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

function getFocusableChildren(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => isElementVisible(el) && !(el as HTMLButtonElement).disabled
  );
}

let actionUid = 0;
function nextActionId(prefix: string): string {
  actionUid += 1;
  return `${prefix}-${actionUid}`;
}

export type EscapeKeyCallback = (event: KeyboardEvent) => void;

export interface EscapeKeyOptions {
  readonly enabled?: boolean;
  readonly onEscape?: EscapeKeyCallback;
}

/**
 * Invokes a handler when the Escape key is pressed while the target node is connected.
 */
export function escapeKey(
  node: HTMLElement,
  callbackOrOptions: EscapeKeyCallback | EscapeKeyOptions
): ActionReturn<EscapeKeyCallback | EscapeKeyOptions> {
  let cb: EscapeKeyCallback | undefined =
    typeof callbackOrOptions === 'function' ? callbackOrOptions : callbackOrOptions?.onEscape;
  let enabled =
    typeof callbackOrOptions === 'function' ? true : (callbackOrOptions?.enabled ?? true);

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (!enabled || e.key !== 'Escape' || !node.isConnected) return;
    cb?.(e);
  };

  document.addEventListener('keydown', handleKeyDown, true);

  return {
    update(next: EscapeKeyCallback | EscapeKeyOptions) {
      if (typeof next === 'function') {
        cb = next;
        enabled = true;
      } else {
        cb = next?.onEscape;
        enabled = next?.enabled ?? true;
      }
    },
    destroy() {
      document.removeEventListener('keydown', handleKeyDown, true);
    },
  };
}

export interface DialogOptions {
  readonly open?: boolean;
  readonly modal?: boolean;
  readonly ariaLabelledBy?: string;
  readonly ariaDescribedBy?: string;
  readonly closeOnEscape?: boolean;
  readonly closeOnOutsideClick?: boolean;
  readonly scrollLock?: boolean;
  readonly onClose?: () => void;
}

/**
 * Accessible dialog/modal action with ARIA semantics, focus trapping, focus restoration,
 * Escape dismissal, outside click dismissal, and optional body scroll locking.
 */
export function dialog(
  node: HTMLElement,
  options: DialogOptions = {}
): ActionReturn<DialogOptions> {
  let opts: DialogOptions = { ...options };
  let isActive = false;
  let previousActiveElement: HTMLElement | null = null;
  let previousBodyOverflow: string | null = null;
  let listenersAttached = false;

  const applyAria = (): void => {
    const isModal = opts.modal ?? true;
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', isModal ? 'true' : 'false');
    if (opts.ariaLabelledBy) {
      node.setAttribute('aria-labelledby', opts.ariaLabelledBy);
    } else {
      node.removeAttribute('aria-labelledby');
    }
    if (opts.ariaDescribedBy) {
      node.setAttribute('aria-describedby', opts.ariaDescribedBy);
    } else {
      node.removeAttribute('aria-describedby');
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (!isActive || !node.isConnected) return;
    if (e.key === 'Escape' && (opts.closeOnEscape ?? true)) {
      e.preventDefault();
      e.stopPropagation();
      opts.onClose?.();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusables = getFocusableChildren(node);
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (active === first || !active || !node.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (active === last || !active || !node.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const handlePointerDown = (e: MouseEvent | PointerEvent): void => {
    if (!isActive || !(opts.closeOnOutsideClick ?? true) || !node.isConnected) return;
    const target = e.target as Node | null;
    if (target && !node.contains(target)) {
      opts.onClose?.();
    }
  };

  const activate = (): void => {
    if (isActive) return;
    isActive = true;
    applyAria();
    previousActiveElement = (document.activeElement as HTMLElement) ?? null;

    const shouldLock = opts.scrollLock ?? (opts.modal ?? true);
    if (shouldLock && document.body) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    if (!node.contains(document.activeElement)) {
      const focusables = getFocusableChildren(node);
      if (focusables[0]) {
        focusables[0].focus();
      } else {
        if (!node.hasAttribute('tabindex')) {
          node.setAttribute('tabindex', '-1');
        }
        node.focus();
      }
    }

    if (!listenersAttached) {
      document.addEventListener('keydown', handleKeyDown, true);
      document.addEventListener('pointerdown', handlePointerDown, true);
      listenersAttached = true;
    }
  };

  const deactivate = (): void => {
    if (!isActive) return;
    isActive = false;

    if (listenersAttached) {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      listenersAttached = false;
    }

    if (previousBodyOverflow !== null && document.body) {
      document.body.style.overflow = previousBodyOverflow;
      previousBodyOverflow = null;
    }

    if (
      previousActiveElement &&
      previousActiveElement.isConnected &&
      typeof previousActiveElement.focus === 'function'
    ) {
      previousActiveElement.focus();
    }
    previousActiveElement = null;
  };

  applyAria();
  if (opts.open ?? true) {
    activate();
  }

  return {
    update(next: DialogOptions = {}) {
      opts = { ...next };
      applyAria();
      if (opts.open ?? true) {
        activate();
      } else {
        deactivate();
      }
    },
    destroy() {
      deactivate();
    },
  };
}

export type PopoverPlacement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';

export interface PopoverOptions {
  readonly open?: boolean;
  readonly trigger?: HTMLElement | null;
  readonly placement?: PopoverPlacement;
  readonly offset?: number;
  readonly position?: boolean;
  readonly closeOnEscape?: boolean;
  readonly closeOnOutsideClick?: boolean;
  readonly restoreFocusOnClose?: boolean;
  readonly onClose?: () => void;
}

/**
 * Accessible anchored popover action managing ARIA expansion state on a trigger,
 * viewport-aware fixed positioning, Escape dismissal, and outside click handling.
 */
export function popover(
  node: HTMLElement,
  options: PopoverOptions = {}
): ActionReturn<PopoverOptions> {
  let opts: PopoverOptions = { ...options };
  let isActive = false;
  let listenersAttached = false;

  if (!node.id) {
    node.id = nextActionId('sea-popover');
  }

  const syncTriggerAria = (open: boolean): void => {
    const trigger = opts.trigger;
    if (!trigger) return;
    trigger.setAttribute('aria-controls', node.id);
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  const updatePosition = (): void => {
    if (!isActive || opts.position === false) return;
    const trigger = opts.trigger;
    if (!trigger || typeof trigger.getBoundingClientRect !== 'function') return;

    const triggerRect = trigger.getBoundingClientRect();
    const popRect = node.getBoundingClientRect();
    const offset = opts.offset ?? 8;
    const placement = opts.placement ?? 'bottom-start';
    const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 0;

    let top = triggerRect.bottom + offset;
    let left = triggerRect.left;

    if (placement.startsWith('top')) {
      top = triggerRect.top - popRect.height - offset;
    }
    if (placement.endsWith('end')) {
      left = triggerRect.right - popRect.width;
    }

    if (vw > 0 && popRect.width > 0) {
      left = Math.max(8, Math.min(left, vw - popRect.width - 8));
    }
    if (vh > 0 && popRect.height > 0) {
      if (placement.startsWith('bottom') && top + popRect.height > vh - 8 && triggerRect.top - popRect.height - offset >= 8) {
        top = triggerRect.top - popRect.height - offset;
      } else if (placement.startsWith('top') && top < 8 && triggerRect.bottom + popRect.height + offset <= vh - 8) {
        top = triggerRect.bottom + offset;
      }
      top = Math.max(8, top);
    }

    node.style.position = 'fixed';
    node.style.top = `${Math.round(top)}px`;
    node.style.left = `${Math.round(left)}px`;
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (!isActive || !node.isConnected) return;
    if (e.key === 'Escape' && (opts.closeOnEscape ?? true)) {
      e.preventDefault();
      const wasFocusedInside = node.contains(document.activeElement);
      opts.onClose?.();
      if (
        wasFocusedInside &&
        (opts.restoreFocusOnClose ?? true) &&
        opts.trigger &&
        opts.trigger.isConnected
      ) {
        opts.trigger.focus();
      }
    }
  };

  const handlePointerDown = (e: MouseEvent | PointerEvent): void => {
    if (!isActive || !(opts.closeOnOutsideClick ?? true) || !node.isConnected) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (node.contains(target)) return;
    if (opts.trigger && opts.trigger.contains(target)) return;
    opts.onClose?.();
  };

  const handleViewportChange = (): void => {
    updatePosition();
  };

  const activate = (): void => {
    syncTriggerAria(true);
    if (!isActive) {
      isActive = true;
      if (!listenersAttached) {
        document.addEventListener('keydown', handleKeyDown, true);
        document.addEventListener('pointerdown', handlePointerDown, true);
        if (typeof window !== 'undefined') {
          window.addEventListener('resize', handleViewportChange, { passive: true });
          window.addEventListener('scroll', handleViewportChange, { capture: true, passive: true });
        }
        listenersAttached = true;
      }
    }
    updatePosition();
  };

  const deactivate = (): void => {
    syncTriggerAria(false);
    if (!isActive) return;
    isActive = false;
    if (listenersAttached) {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', handleViewportChange);
        window.removeEventListener('scroll', handleViewportChange, true);
      }
      listenersAttached = false;
    }
  };

  if (opts.open ?? true) {
    activate();
  } else {
    syncTriggerAria(false);
  }

  return {
    update(next: PopoverOptions = {}) {
      const prevTrigger = opts.trigger;
      opts = { ...next };
      if (prevTrigger && prevTrigger !== opts.trigger) {
        prevTrigger.setAttribute('aria-expanded', 'false');
      }
      if (opts.open ?? true) {
        activate();
      } else {
        deactivate();
      }
    },
    destroy() {
      deactivate();
    },
  };
}

export interface DropdownOptions extends PopoverOptions {
  readonly loop?: boolean;
  readonly autoFocusFirst?: boolean;
  readonly itemSelector?: string;
}

const DEFAULT_MENU_ITEM_SELECTOR =
  '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), button:not([disabled]):not([aria-disabled="true"]), a[href]:not([aria-disabled="true"])';

/**
 * Accessible dropdown menu action combining `popover` dismissal/anchoring with
 * `role="menu"` semantics and ArrowUp/ArrowDown/Home/End/Tab keyboard navigation.
 */
export function dropdown(
  node: HTMLElement,
  options: DropdownOptions = {}
): ActionReturn<DropdownOptions> {
  let opts: DropdownOptions = { ...options };
  node.setAttribute('role', 'menu');
  if (opts.trigger) {
    opts.trigger.setAttribute('aria-haspopup', 'menu');
  }

  const base = popover(node, opts);

  const getItems = (): HTMLElement[] => {
    const selector = opts.itemSelector ?? DEFAULT_MENU_ITEM_SELECTOR;
    return Array.from(node.querySelectorAll<HTMLElement>(selector)).filter((el) =>
      isElementVisible(el)
    );
  };

  const focusItemAt = (index: number): void => {
    const items = getItems();
    if (items.length === 0) return;
    const loop = opts.loop ?? true;
    let targetIndex = index;
    if (loop) {
      targetIndex = ((index % items.length) + items.length) % items.length;
    } else {
      targetIndex = Math.max(0, Math.min(index, items.length - 1));
    }
    items[targetIndex]?.focus();
  };

  const handleMenuKeyDown = (e: KeyboardEvent): void => {
    if (!(opts.open ?? true)) return;
    const items = getItems();
    if (items.length === 0) return;
    const activeIndex = items.indexOf(document.activeElement as HTMLElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusItemAt(activeIndex === -1 ? 0 : activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusItemAt(activeIndex === -1 ? items.length - 1 : activeIndex - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusItemAt(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusItemAt(items.length - 1);
    } else if (e.key === 'Tab') {
      opts.onClose?.();
    }
  };

  node.addEventListener('keydown', handleMenuKeyDown);

  if ((opts.open ?? true) && opts.autoFocusFirst) {
    focusItemAt(0);
  }

  return {
    update(next: DropdownOptions = {}) {
      const wasOpen = opts.open ?? true;
      opts = { ...next };
      if (opts.trigger) {
        opts.trigger.setAttribute('aria-haspopup', 'menu');
      }
      base.update?.(opts);
      if (!wasOpen && (opts.open ?? true) && opts.autoFocusFirst) {
        focusItemAt(0);
      }
    },
    destroy() {
      node.removeEventListener('keydown', handleMenuKeyDown);
      base.destroy?.();
    },
  };
}

export interface TabsOptions {
  readonly activeId?: string;
  readonly orientation?: 'horizontal' | 'vertical';
  readonly activateOnFocus?: boolean;
  readonly tabSelector?: string;
  readonly onSelect?: (id: string, index: number) => void;
}

const DEFAULT_TAB_SELECTOR = '[role="tab"], [data-tab-id], button';

/**
 * Accessible tablist action enforcing roving tabindex, `aria-selected`, `aria-orientation`,
 * and Arrow/Home/End keyboard navigation across tab buttons.
 */
export function tabs(
  node: HTMLElement,
  options: TabsOptions = {}
): ActionReturn<TabsOptions> {
  let opts: TabsOptions = { ...options };

  const getTabElements = (): HTMLElement[] => {
    const selector = opts.tabSelector ?? DEFAULT_TAB_SELECTOR;
    return Array.from(node.querySelectorAll<HTMLElement>(selector)).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true'
    );
  };

  const getTabId = (el: HTMLElement, index: number): string =>
    el.getAttribute('data-tab-id') ?? el.getAttribute('id') ?? String(index);

  const syncAttributes = (): void => {
    const orientation = opts.orientation ?? 'horizontal';
    node.setAttribute('role', 'tablist');
    node.setAttribute('aria-orientation', orientation);

    const items = getTabElements();
    let matchedAny = false;
    items.forEach((el, index) => {
      el.setAttribute('role', 'tab');
      const id = getTabId(el, index);
      const isSelected = opts.activeId !== undefined ? id === opts.activeId : index === 0;
      if (isSelected) matchedAny = true;
      el.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      el.setAttribute('tabindex', isSelected ? '0' : '-1');
    });

    if (!matchedAny && items[0]) {
      items[0].setAttribute('tabindex', '0');
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    const items = getTabElements();
    if (items.length === 0) return;

    const target = e.target as HTMLElement | null;
    const currentIndex = items.findIndex((el) => el === target || el.contains(target));
    if (currentIndex === -1) return;

    const isVertical = (opts.orientation ?? 'horizontal') === 'vertical';
    const nextKey = isVertical ? 'ArrowDown' : 'ArrowRight';
    const prevKey = isVertical ? 'ArrowUp' : 'ArrowLeft';

    let nextIndex = -1;
    if (e.key === nextKey) {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (e.key === prevKey) {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    } else if ((e.key === 'Enter' || e.key === ' ') && opts.activateOnFocus === false) {
      e.preventDefault();
      opts.onSelect?.(getTabId(items[currentIndex]!, currentIndex), currentIndex);
      return;
    } else {
      return;
    }

    e.preventDefault();
    const nextEl = items[nextIndex]!;
    nextEl.focus();
    if (opts.activateOnFocus ?? true) {
      opts.onSelect?.(getTabId(nextEl, nextIndex), nextIndex);
    }
  };

  syncAttributes();
  node.addEventListener('keydown', handleKeyDown);

  return {
    update(next: TabsOptions = {}) {
      opts = { ...next };
      syncAttributes();
    },
    destroy() {
      node.removeEventListener('keydown', handleKeyDown);
    },
  };
}

export interface ToastOptions {
  readonly duration?: number;
  readonly live?: 'polite' | 'assertive';
  readonly pauseOnHover?: boolean;
  readonly closeOnEscape?: boolean;
  readonly onDismiss?: () => void;
}

/**
 * Accessible toast notification action managing live region ARIA roles (`status`/`alert`),
 * auto-dismissal timers, pause-on-hover/focus, and optional Escape dismissal.
 */
export function toast(
  node: HTMLElement,
  options: ToastOptions = {}
): ActionReturn<ToastOptions> {
  let opts: ToastOptions = { ...options };
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let remaining = opts.duration ?? 4000;
  let startedAt = 0;
  let isPaused = false;
  let destroyed = false;

  const applyAria = (): void => {
    const live = opts.live ?? 'polite';
    node.setAttribute('role', live === 'assertive' ? 'alert' : 'status');
    node.setAttribute('aria-live', live);
    node.setAttribute('aria-atomic', 'true');
  };

  const clearTimer = (): void => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const startTimer = (ms: number): void => {
    clearTimer();
    if (destroyed || !Number.isFinite(ms) || ms <= 0) return;
    startedAt = Date.now();
    timerId = setTimeout(() => {
      timerId = null;
      if (!destroyed) {
        opts.onDismiss?.();
      }
    }, ms);
  };

  const pause = (): void => {
    if (isPaused || (opts.pauseOnHover ?? true) === false || timerId === null) return;
    isPaused = true;
    const elapsed = Date.now() - startedAt;
    remaining = Math.max(0, remaining - elapsed);
    clearTimer();
  };

  const resume = (): void => {
    if (!isPaused) return;
    isPaused = false;
    startTimer(remaining);
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (opts.closeOnEscape && e.key === 'Escape' && !destroyed) {
      e.preventDefault();
      opts.onDismiss?.();
    }
  };

  applyAria();
  startTimer(remaining);

  node.addEventListener('mouseenter', pause);
  node.addEventListener('mouseleave', resume);
  node.addEventListener('focusin', pause);
  node.addEventListener('focusout', resume);
  node.addEventListener('keydown', handleKeyDown);

  return {
    update(next: ToastOptions = {}) {
      const prevDuration = opts.duration ?? 4000;
      opts = { ...next };
      applyAria();
      const nextDuration = opts.duration ?? 4000;
      if (nextDuration !== prevDuration) {
        remaining = nextDuration;
        isPaused = false;
        startTimer(remaining);
      }
    },
    destroy() {
      destroyed = true;
      clearTimer();
      node.removeEventListener('mouseenter', pause);
      node.removeEventListener('mouseleave', resume);
      node.removeEventListener('focusin', pause);
      node.removeEventListener('focusout', resume);
      node.removeEventListener('keydown', handleKeyDown);
    },
  };
}

export interface TableGridOptions {
  readonly sortBy?: string;
  readonly sortDir?: 'asc' | 'desc';
  readonly onSort?: (key: string) => void;
}

/**
 * Accessible data table action providing `role="grid"`, reactive `aria-sort` state
 * on `[data-sort-key]` headers, keyboard sort activation, and 2D cell roving navigation.
 */
export function tableGrid(
  node: HTMLElement,
  options: TableGridOptions = {}
): ActionReturn<TableGridOptions> {
  let opts: TableGridOptions = { ...options };

  const syncAria = (): void => {
    node.setAttribute('role', 'grid');
    const headers = Array.from(node.querySelectorAll<HTMLElement>('[data-sort-key]'));
    for (const th of headers) {
      const key = th.getAttribute('data-sort-key');
      if (key && opts.sortBy === key) {
        th.setAttribute('aria-sort', opts.sortDir === 'desc' ? 'descending' : 'ascending');
      } else {
        th.setAttribute('aria-sort', 'none');
      }
      if (!th.hasAttribute('tabindex')) {
        th.setAttribute('tabindex', '0');
      }
    }
  };

  const focusCell = (cell: HTMLElement): void => {
    const interactive = cell.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    if (interactive) {
      interactive.focus();
      return;
    }
    if (!cell.hasAttribute('tabindex')) {
      cell.setAttribute('tabindex', '-1');
    }
    cell.focus();
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const currentCell = target.closest<HTMLElement>('th, td');
    if (!currentCell || !node.contains(currentCell)) return;

    const sortKey = currentCell.getAttribute('data-sort-key');
    if (sortKey && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      opts.onSort?.(sortKey);
      return;
    }

    const rows = Array.from(node.querySelectorAll<HTMLElement>('tr'));
    const currentRow = currentCell.closest<HTMLElement>('tr');
    if (!currentRow) return;
    const rowIdx = rows.indexOf(currentRow);
    const cellsInRow = Array.from(currentRow.querySelectorAll<HTMLElement>('th, td'));
    const colIdx = cellsInRow.indexOf(currentCell);
    if (rowIdx === -1 || colIdx === -1) return;

    let nextCell: HTMLElement | undefined;
    if (e.key === 'ArrowRight') {
      nextCell = cellsInRow[colIdx + 1];
    } else if (e.key === 'ArrowLeft') {
      nextCell = cellsInRow[colIdx - 1];
    } else if (e.key === 'ArrowDown') {
      const nextRow = rows[rowIdx + 1];
      if (nextRow) {
        const nextCells = Array.from(nextRow.querySelectorAll<HTMLElement>('th, td'));
        nextCell = nextCells[Math.min(colIdx, nextCells.length - 1)];
      }
    } else if (e.key === 'ArrowUp') {
      const prevRow = rows[rowIdx - 1];
      if (prevRow) {
        const prevCells = Array.from(prevRow.querySelectorAll<HTMLElement>('th, td'));
        nextCell = prevCells[Math.min(colIdx, prevCells.length - 1)];
      }
    } else if (e.key === 'Home') {
      nextCell = cellsInRow[0];
    } else if (e.key === 'End') {
      nextCell = cellsInRow[cellsInRow.length - 1];
    }

    if (nextCell) {
      e.preventDefault();
      focusCell(nextCell);
    }
  };

  syncAria();
  node.addEventListener('keydown', handleKeyDown);

  return {
    update(next: TableGridOptions = {}) {
      opts = { ...next };
      syncAria();
    },
    destroy() {
      node.removeEventListener('keydown', handleKeyDown);
    },
  };
}
