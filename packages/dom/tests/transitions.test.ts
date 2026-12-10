// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  blur,
  crossfade,
  draw,
  eachBlock,
  ifBlock,
  registerTransition,
  stagger,
} from '@sea/dom';
import {
  blur as blurSubpath,
  crossfade as crossfadeSubpath,
  draw as drawSubpath,
  stagger as staggerSubpath,
} from '@sea/dom/transitions';
import { createRoot, flushSync, signal } from '@sea/reactivity';

function makeRect(left: number, top: number, width = 80, height = 32): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('@sea/dom/transitions helpers ({#if} / {#each} animations)', () => {
  it('exposes blur, draw, stagger, and crossfade from both @sea/dom and @sea/dom/transitions', () => {
    expect(blurSubpath).toBe(blur);
    expect(drawSubpath).toBe(draw);
    expect(staggerSubpath).toBe(stagger);
    expect(crossfadeSubpath).toBe(crossfade);
  });

  it('computes blur filter keyframes and stagger capped delays accurately', () => {
    const div = document.createElement('div');
    const cfg = blur(div, { amount: 12, opacity: 0, duration: 180 });
    expect(cfg.duration).toBe(180);
    expect(cfg.css?.(0, 1)).toContain('filter: blur(12px)');
    expect(cfg.css?.(0, 1)).toContain('opacity: 0');
    expect(cfg.css?.(1, 0)).toContain('filter: blur(0px)');
    expect(cfg.css?.(1, 0)).toContain('opacity: 1');

    expect(stagger(0)).toBe(0);
    expect(stagger(3, { step: 50, base: 20, max: 300 })).toBe(170);
    expect(stagger(20, { step: 50, base: 20, max: 300 })).toBe(300);
  });

  it('computes SVG stroke-dasharray / stroke-dashoffset draw transitions for <path> geometry', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path') as SVGPathElement & {
      getTotalLength?: () => number;
    };
    pathEl.setAttribute('d', 'M0 0 L100 0');
    pathEl.getTotalLength = () => 120;
    svg.appendChild(pathEl);

    const byDur = draw(pathEl, { duration: 350 });
    expect(byDur.duration).toBe(350);
    expect(byDur.css?.(0, 1)).toBe('stroke-dasharray: 120; stroke-dashoffset: 120;');
    expect(byDur.css?.(1, 0)).toBe('stroke-dasharray: 120; stroke-dashoffset: 0;');

    const bySpeed = draw(pathEl, { speed: 0.5 });
    expect(bySpeed.duration).toBe(240);
  });

  it('pairs send/receive crossfade transitions between dual {#each} blocks with fallback support', async () => {
    const host = document.createElement('div');
    const todoAnchor = document.createComment('');
    const doneAnchor = document.createComment('');
    host.append(todoAnchor, doneAnchor);

    const todos = signal([{ id: 't1', label: 'Write docs' }]);
    const done = signal<Array<{ id: string; label: string }>>([]);
    const events: string[] = [];

    const [send, receive] = crossfade({
      duration: 20,
      fallback: (node) => {
        events.push(`fallback:${(node as HTMLElement).dataset.id}`);
        return { duration: 15, css: (t) => `opacity: ${t}` };
      },
    });

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;

      eachBlock(
        todoAnchor,
        () => todos.get(),
        (item) => item.id,
        (itemSig) => {
          const item = itemSig.peek();
          const el = document.createElement('div');
          el.dataset.id = item.id;
          el.textContent = `todo:${item.label}`;
          el.getBoundingClientRect = () => makeRect(10, 20);
          el.addEventListener('introstart', () => events.push(`todo-in:${item.id}`));
          el.addEventListener('outroend', () => events.push(`todo-out:${item.id}`));
          registerTransition(el, 'in', receive, () => ({ key: item.id }));
          registerTransition(el, 'out', send, () => ({ key: item.id }));
          return el;
        }
      );

      eachBlock(
        doneAnchor,
        () => done.get(),
        (item) => item.id,
        (itemSig) => {
          const item = itemSig.peek();
          const el = document.createElement('div');
          el.dataset.id = item.id;
          el.textContent = `done:${item.label}`;
          el.getBoundingClientRect = () => makeRect(210, 20);
          el.addEventListener('introstart', () => events.push(`done-in:${item.id}`));
          el.addEventListener('outroend', () => events.push(`done-out:${item.id}`));
          registerTransition(el, 'in', receive, () => ({ key: item.id }));
          registerTransition(el, 'out', send, () => ({ key: item.id }));
          return el;
        }
      );
    });

    // Wait for initial microtask + fallback intro on unpaired item
    await new Promise((r) => setTimeout(r, 40));
    expect(events).toContain('fallback:t1');
    expect(events).toContain('todo-in:t1');

    // Move t1 from todos -> done in a single flushSync (should pair via crossfade, NOT trigger fallback!)
    const prevFallbackCount = events.filter((e) => e === 'fallback:t1').length;
    flushSync(() => {
      todos.set([]);
      done.set([{ id: 't1', label: 'Write docs' }]);
    });

    await new Promise((r) => setTimeout(r, 60));
    expect(events.filter((e) => e === 'fallback:t1')).toHaveLength(prevFallbackCount);
    expect(events).toContain('done-in:t1');
    expect(events).toContain('todo-out:t1');
    expect(host.textContent).toBe('done:Write docs');

    dispose();
  });

  it('pairs send/receive crossfade across {#if}/{:else} branch toggles', async () => {
    const host = document.createElement('div');
    const anchor = document.createComment('');
    host.appendChild(anchor);
    const active = signal(true);
    const matchedEvents: string[] = [];

    const [send, receive] = crossfade({
      duration: 15,
      fallback: () => {
        matchedEvents.push('fallback-used');
        return { duration: 10, css: (t) => `opacity: ${t}` };
      },
    });

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      ifBlock(anchor, () => (active.get() ? 0 : 1), [
        () => {
          const a = document.createElement('button');
          a.textContent = 'Tab A';
          a.getBoundingClientRect = () => makeRect(0, 0, 60, 24);
          a.addEventListener('outroend', () => matchedEvents.push('a-out'));
          registerTransition(a, 'out', send, () => ({ key: 'pill' }));
          return a;
        },
        () => {
          const b = document.createElement('button');
          b.textContent = 'Tab B';
          b.getBoundingClientRect = () => makeRect(100, 0, 60, 24);
          b.addEventListener('introend', () => matchedEvents.push('b-in'));
          registerTransition(b, 'in', receive, () => ({ key: 'pill' }));
          return b;
        },
      ]);
    });

    flushSync(() => active.set(false));
    await new Promise((r) => setTimeout(r, 60));
    expect(matchedEvents).not.toContain('fallback-used');
    expect(matchedEvents).toContain('a-out');
    expect(matchedEvents).toContain('b-in');
    dispose();
  });
});
