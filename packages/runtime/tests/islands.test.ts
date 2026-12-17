// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from '@sea/reactivity';
import { renderToString } from '@sea/server';
import { hydrateIslands, island } from '@sea/runtime/islands';
import { compileSeaComponent, compileSeaSsrComponent } from '@sea/testing';

const COUNTER_SOURCE = `
<script lang="ts">
  let { initial = 0 }: { initial?: number } = props();
  let count = state(initial);
</script>
<template>
  <div class="counter-island">
    <span data-testid="count">{count}</span>
    <button type="button" onclick={() => count++}>Increment</button>
  </div>
</template>
`;

const PARENT_SOURCE = `
<script lang="ts">
  import Counter from './Counter.sea';
</script>
<template>
  <main>
    <header><h1>Static Shell</h1></header>
    <Counter initial={5} client:visible />
    <Counter initial={10} client:load />
    <Counter initial={15} client:idle />
    <Counter initial={20} client:media="(min-width: 800px)" />
    <Counter initial={99} client:only />
  </main>
</template>
`;

describe('@sea/runtime/islands Selective Hydration', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const fn of cleanups.splice(0)) fn();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('hydrates islands selectively based on client:visible, client:load, client:media, and client:only', async () => {
    const CounterDom = compileSeaComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const CounterSsr = compileSeaSsrComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const ParentSsr = compileSeaSsrComponent(PARENT_SOURCE, {
      filename: 'Page.sea',
      imports: { './Counter.sea': { default: CounterSsr } },
    });

    const ssr = renderToString(ParentSsr);
    const root = document.createElement('div');
    root.innerHTML = ssr.html;
    document.body.appendChild(root);

    // Mock IntersectionObserver to control `visible` trigger explicitly
    let ioCallback: IntersectionObserverCallback | null = null;
    const observedEls = new Set<Element>();
    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe(el: Element): void {
        observedEls.add(el);
      }
      unobserve(el: Element): void {
        observedEls.delete(el);
      }
      disconnect(): void {
        observedEls.clear();
      }
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    // Mock matchMedia initially false until triggered
    const mediaListeners = new Set<(e: MediaQueryListEvent) => void>();
    const mockMql = {
      matches: false,
      media: '(min-width: 800px)',
      addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => mediaListeners.add(cb),
      removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => mediaListeners.delete(cb),
    };
    vi.spyOn(window, 'matchMedia').mockReturnValue(mockMql as unknown as MediaQueryList);

    const hydratedEvents: string[] = [];
    const handle = hydrateIslands({
      root,
      islands: {
        Counter: island(async () => ({ default: CounterDom })),
      },
      onHydrate: (ev) => hydratedEvents.push(`${ev.name}:${ev.strategy}`),
    });
    cleanups.push(() => handle.destroy());

    expect(handle.count).toBe(5);

    // Wait for immediate `load`, `only`, and scheduled `idle` callbacks to settle
    await new Promise((r) => setTimeout(r, 75));
    expect(hydratedEvents).toContain('Counter:load');
    expect(hydratedEvents).toContain('Counter:only');
    expect(hydratedEvents).toContain('Counter:idle');
    expect(hydratedEvents).not.toContain('Counter:visible');
    expect(hydratedEvents).not.toContain('Counter:media');

    // `client:only` was mounted cleanly with initial=99 even though SSR skipped rendering it
    const islands = Array.from(root.querySelectorAll('sea-island'));
    const visibleIsland = islands[0]!;
    const loadIsland = islands[1]!;
    const idleIsland = islands[2]!;
    const mediaIsland = islands[3]!;
    const onlyIsland = islands[4]!;

    expect(onlyIsland.textContent).toContain('99');
    expect(onlyIsland.getAttribute('data-sea-hydrated')).toBe('1');
    expect(idleIsland.getAttribute('data-sea-hydrated')).toBe('1');

    // Clicking button inside client:load island (initial=10) updates reactively
    const loadBtn = loadIsland.querySelector('button')!;
    loadBtn.click();
    flushSync();
    expect(loadIsland.querySelector('[data-testid="count"]')?.textContent).toBe('11');

    // Clicking button inside client:visible island BEFORE visible intersection should NOT update yet
    const visibleBtn = visibleIsland.querySelector('button')!;
    visibleBtn.click();
    flushSync();
    expect(visibleIsland.querySelector('[data-testid="count"]')?.textContent).toBe('5');

    // Trigger IntersectionObserver -> hydrates ONLY the visible island cleanly preserving SSR nodes!
    expect(observedEls.has(visibleIsland)).toBe(true);
    ioCallback!(
      [{ target: visibleIsland, isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver
    );
    await new Promise((r) => setTimeout(r, 20));

    expect(hydratedEvents).toContain('Counter:visible');
    visibleIsland.querySelector('button')!.click();
    flushSync();
    expect(visibleIsland.querySelector('[data-testid="count"]')?.textContent).toBe('6');

    // Trigger matchMedia change -> hydrates client:media island!
    mockMql.matches = true;
    for (const listener of mediaListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
    await new Promise((r) => setTimeout(r, 20));

    expect(hydratedEvents).toContain('Counter:media');
    mediaIsland.querySelector('button')!.click();
    flushSync();
    expect(mediaIsland.querySelector('[data-testid="count"]')?.textContent).toBe('21');
  });

  it('supports client:interaction lazy hydration without running module loader until user interacts', async () => {
    const CounterDom = compileSeaComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const CounterSsr = compileSeaSsrComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const INTERACTION_PARENT = `
<script lang="ts">
  import Counter from './Counter.sea';
</script>
<template>
  <main>
    <Counter initial={42} client:interaction />
  </main>
</template>
`;
    const ParentSsr = compileSeaSsrComponent(INTERACTION_PARENT, {
      filename: 'InteractionPage.sea',
      imports: { './Counter.sea': { default: CounterSsr } },
    });

    const ssr = renderToString(ParentSsr);
    const root = document.createElement('div');
    root.innerHTML = ssr.html;
    document.body.appendChild(root);

    const loaderSpy = vi.fn(async () => ({ default: CounterDom }));
    const handle = hydrateIslands({
      root,
      islands: { Counter: island(loaderSpy) },
    });
    cleanups.push(() => handle.destroy());

    await new Promise((r) => setTimeout(r, 30));
    expect(loaderSpy).not.toHaveBeenCalled();
    expect(handle.stats().pending).toBe(1);
    expect(handle.stats().hydrated).toBe(0);

    const islandEl = root.querySelector('sea-island')!;
    const btn = islandEl.querySelector('button')!;

    // First interaction triggers hydration cleanly
    btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 25));

    expect(loaderSpy).toHaveBeenCalledTimes(1);
    expect(handle.stats().hydrated).toBe(1);
    expect(islandEl.getAttribute('data-sea-hydrated')).toBe('1');

    // Subsequent click executes reactively on hydrated island
    btn.click();
    flushSync();
    expect(islandEl.querySelector('[data-testid="count"]')?.textContent).toBe('43');
  });

  it('deduplicates dynamic loaders, schedules large pages by priority with frameBudgetMs, and auto-discovers streamed islands', async () => {
    const { ssrIsland } = await import('@sea/server/islands');
    const CounterDom = compileSeaComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const CounterSsr = compileSeaSsrComponent(COUNTER_SOURCE, { filename: 'Counter.sea' });
    const loaderSpy = vi.fn(async () => ({ default: CounterDom }));

    const ssrResult = renderToString(() => {
      const parts: string[] = [];
      for (let i = 0; i < 10; i++) {
        parts.push(
          ssrIsland('LowCard', () => CounterSsr({ initial: i }), { initial: i }, { strategy: 'load', priority: 'low' })
        );
      }
      for (let i = 0; i < 3; i++) {
        parts.push(
          ssrIsland('MidCard', () => CounterSsr({ initial: i }), { initial: i }, { strategy: 'load', priority: 'normal' })
        );
      }
      for (let i = 0; i < 2; i++) {
        parts.push(
          ssrIsland('HeroCard', () => CounterSsr({ initial: i }), { initial: i }, { strategy: 'load', priority: 'high' })
        );
      }
      parts.push(
        ssrIsland('IgnoredWidget', () => CounterSsr({ initial: 1 }), { initial: 1 }, { strategy: 'load' })
      );
      parts.push(
        ssrIsland('LazyNamed', () => CounterSsr({ initial: 77 }), { initial: 77 }, { strategy: 'visible' })
      );
      return parts.join('');
    });

    const root = document.createElement('div');
    root.innerHTML = ssrResult.html;
    document.body.appendChild(root);

    // Mock IntersectionObserver so LazyNamed doesn't auto-hydrate on mount
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
        takeRecords(): IntersectionObserverEntry[] {
          return [];
        }
      }
    );

    const order: string[] = [];
    const errors: unknown[] = [];
    const handle = hydrateIslands({
      root,
      frameBudgetMs: 4,
      concurrency: 3,
      exclude: ['IgnoredWidget'],
      islands: {
        HeroCard: island(loaderSpy),
        MidCard: island(loaderSpy),
        LowCard: island(loaderSpy),
        IgnoredWidget: island(loaderSpy),
        LazyNamed: island(loaderSpy),
        StreamedCard: island(loaderSpy),
      },
      onHydrate: (ev) => order.push(`${ev.name}:${ev.priority ?? 'normal'}`),
      onError: (err) => errors.push(err),
    });
    cleanups.push(() => handle.destroy());

    // Wait for budgeted async queue to finish hydrating all 15 load islands
    await new Promise((r) => setTimeout(r, 150));

    expect(errors).toEqual([]);
    // Shared loader function called ONCE despite 15 hydrated islands!
    expect(loaderSpy).toHaveBeenCalledTimes(1);
    expect(handle.stats().hydrated).toBe(15);
    expect(order.filter((e) => e.startsWith('IgnoredWidget'))).toHaveLength(0);

    // High-priority HeroCard islands started hydrating before LowCard islands
    const firstHero = order.findIndex((e) => e.startsWith('HeroCard:'));
    const firstLow = order.findIndex((e) => e.startsWith('LowCard:'));
    expect(firstHero).toBeGreaterThan(-1);
    expect(firstLow).toBeGreaterThan(-1);
    expect(firstHero).toBeLessThan(firstLow);

    // Manual hydrateByName() activates pending LazyNamed island immediately
    await handle.hydrateByName('LazyNamed');
    expect(order).toContain('LazyNamed:normal');
    expect(handle.stats().hydrated).toBe(16);

    // Dynamically streamed `<sea-island>` discovered automatically via __SEA_ISLANDS_NOTIFY__ / MutationObserver
    const streamedHtml = renderToString(() =>
      ssrIsland('StreamedCard', () => CounterSsr({ initial: 12 }), { initial: 12 }, { strategy: 'load' })
    ).html;
    const tpl = document.createElement('template');
    tpl.innerHTML = streamedHtml;
    const streamed = tpl.content.firstElementChild!;
    root.appendChild(streamed);

    const notify = (window as unknown as { __SEA_ISLANDS_NOTIFY__?: (n: Node) => void })
      .__SEA_ISLANDS_NOTIFY__;
    notify?.(root);

    await new Promise((r) => setTimeout(r, 50));
    expect(errors).toEqual([]);
    expect(streamed.getAttribute('data-sea-hydrated')).toBe('1');
    expect(handle.stats().hydrated).toBe(17);
  });
});
