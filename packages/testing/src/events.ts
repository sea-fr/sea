import { flushSync } from '@sea/reactivity';
import type { WaitForOptions } from './queries';

export async function nextTick(): Promise<void> {
  flushSync();
  await Promise.resolve();
}

export async function act(fn: () => void | Promise<void>): Promise<void> {
  await fn();
  flushSync();
  await Promise.resolve();
}

export async function waitFor<T = void>(
  callback: () => T | Promise<T>,
  options: WaitForOptions = {}
): Promise<T> {
  const timeout = options.timeout ?? 1000;
  const interval = options.interval ?? 16;
  const deadline = Date.now() + timeout;
  let lastError: unknown;

  while (true) {
    try {
      flushSync();
      return await callback();
    } catch (err) {
      lastError = err;
      if (Date.now() >= deadline) {
        throw lastError;
      }
      await new Promise((r) => setTimeout(r, interval));
    }
  }
}

function createDomEvent(
  ctorName: string,
  type: string,
  init: Record<string, unknown> = {}
): Event {
  const g = globalThis as Record<string, unknown>;
  const win = g.window as Record<string, unknown> | undefined;
  const Ctor = (win?.[ctorName] ?? g[ctorName] ?? Event) as new (
    t: string,
    i?: Record<string, unknown>
  ) => Event;
  return new Ctor(type, init);
}

function dispatchDomEvent(el: Element | Document | Window, event: Event): boolean {
  const result = el.dispatchEvent(event);
  flushSync();
  return result;
}

export const fireEvent = {
  async click(el: Element, init: MouseEventInit = {}): Promise<boolean> {
    const ev = createDomEvent('MouseEvent', 'click', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async dblClick(el: Element, init: MouseEventInit = {}): Promise<boolean> {
    const ev = createDomEvent('MouseEvent', 'dblclick', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async input(
    el: Element,
    valueOrInit: string | (EventInit & { target?: Record<string, unknown> })
  ): Promise<boolean> {
    if (typeof valueOrInit === 'string') {
      if ('value' in el) {
        (el as HTMLInputElement).value = valueOrInit;
      }
    } else if (valueOrInit.target && typeof valueOrInit.target === 'object') {
      Object.assign(el, valueOrInit.target);
    }
    const ev = createDomEvent('InputEvent', 'input', {
      bubbles: true,
      cancelable: true,
      ...(typeof valueOrInit === 'string' ? {} : valueOrInit),
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async change(
    el: Element,
    valueOrInit?: string | boolean | (EventInit & { target?: Record<string, unknown> })
  ): Promise<boolean> {
    if (typeof valueOrInit === 'string') {
      if ('value' in el) (el as HTMLInputElement).value = valueOrInit;
    } else if (typeof valueOrInit === 'boolean') {
      if ('checked' in el) (el as HTMLInputElement).checked = valueOrInit;
    } else if (valueOrInit?.target && typeof valueOrInit.target === 'object') {
      Object.assign(el, valueOrInit.target);
    }
    const ev = createDomEvent('Event', 'change', {
      bubbles: true,
      cancelable: true,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async submit(el: Element, init: EventInit = {}): Promise<boolean> {
    const ev = createDomEvent('Event', 'submit', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async focus(el: Element): Promise<boolean> {
    const ev = createDomEvent('FocusEvent', 'focus', { bubbles: false });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async blur(el: Element): Promise<boolean> {
    const ev = createDomEvent('FocusEvent', 'blur', { bubbles: false });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async keyDown(el: Element, init: KeyboardEventInit = {}): Promise<boolean> {
    const ev = createDomEvent('KeyboardEvent', 'keydown', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async keyUp(el: Element, init: KeyboardEventInit = {}): Promise<boolean> {
    const ev = createDomEvent('KeyboardEvent', 'keyup', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },

  async dispatch(el: Element, eventName: string, detail?: unknown): Promise<boolean> {
    const ev = createDomEvent('CustomEvent', eventName, {
      bubbles: true,
      cancelable: true,
      detail,
    });
    const ok = dispatchDomEvent(el, ev);
    await nextTick();
    return ok;
  },
};

export const userEvent = {
  async click(el: Element): Promise<void> {
    if (el instanceof HTMLElement && typeof el.focus === 'function') {
      el.focus();
    }
    await fireEvent.click(el);
    if (
      el.tagName.toLowerCase() === 'input' &&
      ((el as HTMLInputElement).type === 'checkbox' ||
        (el as HTMLInputElement).type === 'radio')
    ) {
      const inp = el as HTMLInputElement;
      if (inp.type === 'checkbox') {
        inp.checked = !inp.checked;
      } else {
        inp.checked = true;
      }
      await fireEvent.change(el);
    }
  },

  async type(el: Element, text: string): Promise<void> {
    const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
    if (typeof inputEl.focus === 'function') {
      inputEl.focus();
    }
    for (const ch of text) {
      await fireEvent.keyDown(el, { key: ch });
      inputEl.value = `${inputEl.value ?? ''}${ch}`;
      await fireEvent.input(el, inputEl.value);
      await fireEvent.keyUp(el, { key: ch });
    }
    await fireEvent.change(el);
  },

  async clear(el: Element): Promise<void> {
    const inputEl = el as HTMLInputElement | HTMLTextAreaElement;
    inputEl.value = '';
    await fireEvent.input(el, '');
    await fireEvent.change(el);
  },

  async selectOptions(el: HTMLSelectElement, values: string | string[]): Promise<void> {
    const targetVals = Array.isArray(values) ? new Set(values) : new Set([values]);
    for (const opt of Array.from(el.options)) {
      opt.selected = targetVals.has(opt.value);
    }
    if (!Array.isArray(values)) {
      el.value = values;
    }
    await fireEvent.change(el);
  },
};
