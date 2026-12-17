import { GlobalWindow } from 'happy-dom';
import { describe, expect, it, vi } from 'vitest';
import { clickOutside, focusTrap, inert } from '@sea/dom';
import {
  dialog,
  dropdown,
  escapeKey,
  popover,
  tableGrid,
  tabs,
  toast,
} from '@sea/dom/actions';

describe('@sea/dom accessibility actions', () => {
  it('focusTrap traps focus and restores it on destroy', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const trigger = doc.createElement('button');
    trigger.textContent = 'Open';
    doc.body.appendChild(trigger as unknown as Parameters<typeof doc.body.appendChild>[0]);
    trigger.focus();
    expect(doc.activeElement).toBe(trigger);

    const modal = doc.createElement('div');
    const btn1 = doc.createElement('button');
    btn1.textContent = 'Inside 1';
    const btn2 = doc.createElement('button');
    btn2.textContent = 'Inside 2';
    modal.appendChild(btn1 as unknown as Parameters<typeof modal.appendChild>[0]);
    modal.appendChild(btn2 as unknown as Parameters<typeof modal.appendChild>[0]);
    doc.body.appendChild(modal as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const action = focusTrap(modal as unknown as HTMLElement, true);
    expect(doc.activeElement).toBe(btn1);

    // Simulate Tab key navigation
    const tabEvent = new win.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    doc.dispatchEvent(tabEvent);

    action.destroy?.();
    expect(doc.activeElement).toBe(trigger);

    globalThis.document = origDoc;
    await win.close();
  });

  it('clickOutside invokes callback when clicking outside element', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const container = doc.createElement('div');
    const inner = doc.createElement('span');
    container.appendChild(inner as unknown as Parameters<typeof container.appendChild>[0]);
    doc.body.appendChild(container as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const outside = doc.createElement('div');
    doc.body.appendChild(outside as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const cb = vi.fn();
    const action = clickOutside(container as unknown as HTMLElement, cb);

    // Click inside should not trigger cb
    const insideEvent = new win.MouseEvent('pointerdown', { bubbles: true });
    inner.dispatchEvent(insideEvent);
    expect(cb).not.toHaveBeenCalled();

    // Click outside should trigger cb
    const outsideEvent = new win.MouseEvent('pointerdown', { bubbles: true });
    outside.dispatchEvent(outsideEvent);
    expect(cb).toHaveBeenCalledTimes(1);

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });

  it('inert toggles inert attribute and aria-hidden', () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const el = doc.createElement('section');
    doc.body.appendChild(el as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const action = inert(el as unknown as HTMLElement, true);
    expect(el.getAttribute('inert')).toBe('');
    expect(el.getAttribute('aria-hidden')).toBe('true');

    action.update?.(false);
    expect(el.hasAttribute('inert')).toBe(false);
    expect(el.hasAttribute('aria-hidden')).toBe(false);

    action.destroy?.();
    win.close();
  });

  it('escapeKey invokes handler on Escape when enabled', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const el = doc.createElement('div');
    doc.body.appendChild(el as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const onEscape = vi.fn();
    const action = escapeKey(el as unknown as HTMLElement, onEscape);

    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onEscape).not.toHaveBeenCalled();

    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    action.update?.({ enabled: false, onEscape });
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });

  it('dialog sets ARIA role/modal, traps focus, locks scroll, closes on Escape/outside click, and restores focus', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const opener = doc.createElement('button');
    opener.textContent = 'Open Modal';
    doc.body.appendChild(opener as unknown as Parameters<typeof doc.body.appendChild>[0]);
    opener.focus();

    const modalEl = doc.createElement('div');
    const firstBtn = doc.createElement('button');
    firstBtn.textContent = 'First';
    const lastBtn = doc.createElement('button');
    lastBtn.textContent = 'Last';
    modalEl.appendChild(firstBtn as unknown as Parameters<typeof modalEl.appendChild>[0]);
    modalEl.appendChild(lastBtn as unknown as Parameters<typeof modalEl.appendChild>[0]);
    doc.body.appendChild(modalEl as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const outside = doc.createElement('div');
    doc.body.appendChild(outside as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const onClose = vi.fn();
    const action = dialog(modalEl as unknown as HTMLElement, {
      open: true,
      ariaLabelledBy: 'modal-title',
      onClose,
    });

    expect(modalEl.getAttribute('role')).toBe('dialog');
    expect(modalEl.getAttribute('aria-modal')).toBe('true');
    expect(modalEl.getAttribute('aria-labelledby')).toBe('modal-title');
    expect(doc.activeElement).toBe(firstBtn);
    expect(doc.body.style.overflow).toBe('hidden');

    // Shift+Tab from first wraps to last
    const shiftTab = new win.KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    doc.dispatchEvent(shiftTab);
    expect(doc.activeElement).toBe(lastBtn);

    // Outside click triggers onClose
    outside.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Escape triggers onClose
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);

    action.destroy?.();
    expect(doc.body.style.overflow).toBe('');
    expect(doc.activeElement).toBe(opener);

    globalThis.document = origDoc;
    await win.close();
  });

  it('popover syncs trigger ARIA attributes, ignores trigger clicks, and closes on outside click/Escape', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const trigger = doc.createElement('button');
    const pop = doc.createElement('div');
    const innerBtn = doc.createElement('button');
    pop.appendChild(innerBtn as unknown as Parameters<typeof pop.appendChild>[0]);
    const outside = doc.createElement('div');

    doc.body.appendChild(trigger as unknown as Parameters<typeof doc.body.appendChild>[0]);
    doc.body.appendChild(pop as unknown as Parameters<typeof doc.body.appendChild>[0]);
    doc.body.appendChild(outside as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const onClose = vi.fn();
    const action = popover(pop as unknown as HTMLElement, {
      open: true,
      trigger: trigger as unknown as HTMLElement,
      onClose,
    });

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(pop.id);

    // Clicking trigger does not invoke onClose
    trigger.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();

    // Clicking outside invokes onClose
    outside.dispatchEvent(new win.MouseEvent('pointerdown', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Escape restores focus to trigger if focus was inside popover
    innerBtn.focus();
    doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(doc.activeElement).toBe(trigger);

    action.update?.({ open: false, trigger: trigger as unknown as HTMLElement, onClose });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });

  it('dropdown sets role=menu, aria-haspopup, and supports Arrow/Home/End keyboard navigation', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const trigger = doc.createElement('button');
    const menu = doc.createElement('div');
    const item1 = doc.createElement('button');
    item1.setAttribute('role', 'menuitem');
    const item2 = doc.createElement('button');
    item2.setAttribute('role', 'menuitem');
    const item3 = doc.createElement('button');
    item3.setAttribute('role', 'menuitem');

    menu.appendChild(item1 as unknown as Parameters<typeof menu.appendChild>[0]);
    menu.appendChild(item2 as unknown as Parameters<typeof menu.appendChild>[0]);
    menu.appendChild(item3 as unknown as Parameters<typeof menu.appendChild>[0]);

    doc.body.appendChild(trigger as unknown as Parameters<typeof doc.body.appendChild>[0]);
    doc.body.appendChild(menu as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const onClose = vi.fn();
    const action = dropdown(menu as unknown as HTMLElement, {
      open: true,
      trigger: trigger as unknown as HTMLElement,
      autoFocusFirst: true,
      onClose,
    });

    expect(menu.getAttribute('role')).toBe('menu');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(doc.activeElement).toBe(item1);

    menu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(item2);

    menu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(item3);

    menu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(item1); // looped

    menu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(item1);

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });

  it('tabs sets roving tabindex, aria-selected, and handles ArrowRight/Left/Home/End', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const list = doc.createElement('div');
    const tabA = doc.createElement('button');
    tabA.setAttribute('data-tab-id', 'a');
    const tabB = doc.createElement('button');
    tabB.setAttribute('data-tab-id', 'b');
    const tabC = doc.createElement('button');
    tabC.setAttribute('data-tab-id', 'c');

    list.appendChild(tabA as unknown as Parameters<typeof list.appendChild>[0]);
    list.appendChild(tabB as unknown as Parameters<typeof list.appendChild>[0]);
    list.appendChild(tabC as unknown as Parameters<typeof list.appendChild>[0]);
    doc.body.appendChild(list as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const selected: string[] = [];
    const action = tabs(list as unknown as HTMLElement, {
      activeId: 'a',
      onSelect: (id) => selected.push(id),
    });

    expect(list.getAttribute('role')).toBe('tablist');
    expect(tabA.getAttribute('aria-selected')).toBe('true');
    expect(tabA.getAttribute('tabindex')).toBe('0');
    expect(tabB.getAttribute('aria-selected')).toBe('false');
    expect(tabB.getAttribute('tabindex')).toBe('-1');

    tabA.focus();
    tabA.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(tabB);
    expect(selected).toEqual(['b']);

    action.update?.({ activeId: 'b', onSelect: (id) => selected.push(id) });
    expect(tabA.getAttribute('aria-selected')).toBe('false');
    expect(tabB.getAttribute('aria-selected')).toBe('true');
    expect(tabB.getAttribute('tabindex')).toBe('0');

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });

  it('toast sets live region ARIA attributes, auto-dismisses, and pauses on hover', async () => {
    vi.useFakeTimers();
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;

    const el = doc.createElement('div');
    doc.body.appendChild(el as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const onDismiss = vi.fn();
    const action = toast(el as unknown as HTMLElement, {
      duration: 1000,
      live: 'assertive',
      onDismiss,
    });

    expect(el.getAttribute('role')).toBe('alert');
    expect(el.getAttribute('aria-live')).toBe('assertive');

    vi.advanceTimersByTime(600);
    el.dispatchEvent(new win.MouseEvent('mouseenter'));
    vi.advanceTimersByTime(2000);
    expect(onDismiss).not.toHaveBeenCalled();

    el.dispatchEvent(new win.MouseEvent('mouseleave'));
    vi.advanceTimersByTime(450);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    action.destroy?.();
    vi.useRealTimers();
    await win.close();
  });

  it('tableGrid sets role=grid, aria-sort, keyboard header sorting, and 2D cell arrow navigation', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const table = doc.createElement('table');
    table.innerHTML = `
      <thead>
        <tr>
          <th data-sort-key="name">Name</th>
          <th data-sort-key="score">Score</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Ada</td>
          <td>98</td>
        </tr>
        <tr>
          <td>Grace</td>
          <td>99</td>
        </tr>
      </tbody>
    `;
    doc.body.appendChild(table as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const sorts: string[] = [];
    const action = tableGrid(table as unknown as HTMLElement, {
      sortBy: 'score',
      sortDir: 'desc',
      onSort: (k) => sorts.push(k),
    });

    expect(table.getAttribute('role')).toBe('grid');
    const ths = Array.from(table.querySelectorAll('th'));
    const tds = Array.from(table.querySelectorAll('td'));
    expect(ths[0]!.getAttribute('aria-sort')).toBe('none');
    expect(ths[1]!.getAttribute('aria-sort')).toBe('descending');

    (ths[0] as unknown as HTMLElement).focus();
    ths[0]!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(sorts).toEqual(['name']);

    ths[0]!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(tds[0]);

    tds[0]!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(tds[1]);

    tds[1]!.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(doc.activeElement).toBe(tds[3]);

    action.destroy?.();
    globalThis.document = origDoc;
    await win.close();
  });
});

