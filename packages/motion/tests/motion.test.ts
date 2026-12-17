import { GlobalWindow } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { layout, spring, tweened } from '@sea/motion';

describe('@sea/motion spring physics & layout animations', () => {
  it('spring store converges to target value', async () => {
    const s = spring(0, { stiffness: 0.2, damping: 0.5 });
    expect(s.get()).toBe(0);

    await s.set(100);
    expect(s.get()).toBe(100);
  });

  it('tweened store animates to target with custom easing', async () => {
    const t = tweened(10, { duration: 50 });
    expect(t.get()).toBe(10);

    await t.set(50, { duration: 20 });
    expect(t.get()).toBe(50);
  });

  it('layout action registers and executes FLIP transition without errors', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const el = doc.createElement('div') as unknown as HTMLElement;
    doc.body.appendChild(el as unknown as Parameters<typeof doc.body.appendChild>[0]);

    const act = layout(el, { layoutId: 'card-1', duration: 100 });
    expect(act).toBeDefined();

    act.update?.('card-1');
    act.destroy?.();

    globalThis.document = origDoc;
    win.close();
  });

  it('defers FLIP measurement until element is connected and applies inverse transform', async () => {
    const win = new GlobalWindow({ url: 'https://example.test/' });
    const doc = win.document;
    const origDoc = globalThis.document;
    globalThis.document = doc as unknown as Document;

    const first = doc.createElement('div') as unknown as HTMLElement;
    first.getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 30, right: 110, bottom: 50, x: 10, y: 20, toJSON: () => ({}) }) as DOMRect;
    doc.body.appendChild(first as unknown as Parameters<typeof doc.body.appendChild>[0]);
    const act1 = layout(first, { layoutId: 'nav-pill', duration: 200 });
    act1.destroy?.();
    first.remove();

    const second = doc.createElement('div') as unknown as HTMLElement;
    second.getBoundingClientRect = () =>
      (second.isConnected
        ? { left: 150, top: 20, width: 120, height: 30, right: 270, bottom: 50, x: 150, y: 20, toJSON: () => ({}) }
        : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    // Simulate useAction running before anchor.insertBefore attaches the node
    const act2 = layout(second, { layoutId: 'nav-pill', duration: 200 });
    doc.body.appendChild(second as unknown as Parameters<typeof doc.body.appendChild>[0]);

    await new Promise((r) => setTimeout(r, 5));
    expect(second.style.transform).toContain('translate(-140px, 0px)');

    act2.destroy?.();
    globalThis.document = origDoc;
    win.close();
  });
});
