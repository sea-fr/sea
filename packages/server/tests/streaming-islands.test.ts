// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { flushSync } from '@sea/reactivity';
import { hydrate } from '@sea/runtime';
import { compileSeaComponent, compileSeaSsrComponent } from '@sea/testing';
import { compile } from '@sea/compiler';
import {
  StreamTimeoutError,
  context,
  pushStyle,
  renderDocumentToReadableStream,
  renderToReadableStream,
  renderToString,
  ssrAwait,
  ssrBoundary,
} from '@sea/server';
import {
  getDiscoveredSsrIslands,
  serializeIslandProps,
  ssrIsland,
} from '@sea/server/islands';

async function readChunks(stream: ReadableStream<Uint8Array>): Promise<string[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(decoder.decode(value, { stream: true }));
  }
  const rest = decoder.decode();
  if (rest) chunks.push(rest);
  return chunks;
}

function executeInlineScripts(container: Element): void {
  const scripts = Array.from(container.querySelectorAll('script'));
  for (const script of scripts) {
    if (script.src || (script.type && script.type !== 'text/javascript')) continue;
    const code = script.textContent ?? '';
    if (!code.trim()) continue;
    // Execute inside window scope so window.__SEA_SWAP__ runs cleanly in happy-dom
    new Function(code)();
  }
}

describe('Out-of-Order Streaming SSR & Selective Island Markers', () => {
  it('streams faster resolved boundaries ahead of slower boundaries with nonce & lifecycle hooks', async () => {
    const slowPromise = new Promise<string>((resolve) =>
      setTimeout(() => resolve('<p data-id="slow">Slow Data</p>'), 55)
    );
    const fastPromise = new Promise<string>((resolve) =>
      setTimeout(() => resolve('<p data-id="fast">Fast Data</p>'), 5)
    );

    const events: string[] = [];

    const App = () => {
      const slow = ssrAwait(slowPromise, {
        pending: () => '<span>Loading slow...</span>',
        then: (v) => v,
      });
      const fast = ssrAwait(fastPromise, {
        pending: () => '<span>Loading fast...</span>',
        then: (v) => v,
      });
      return `<main>${slow}${fast}</main>`;
    };

    const stream = renderDocumentToReadableStream({
      component: App,
      title: 'Streaming Nonce Test',
      clientScript: '/assets/client.js',
      nonce: 'csp-nonce-123',
      onShellReady: () => events.push('shell'),
      onAllReady: () => events.push('all'),
    });

    const chunks = await readChunks(stream);
    const fullHtml = chunks.join('');

    expect(events).toEqual(['shell', 'all']);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks[1]).toContain('Loading slow...');
    expect(chunks[1]).toContain('Loading fast...');

    // Fast chunk arrives before Slow chunk out-of-order
    const fastIdx = fullHtml.indexOf('Fast Data');
    const slowIdx = fullHtml.indexOf('Slow Data');
    expect(fastIdx).toBeGreaterThan(-1);
    expect(slowIdx).toBeGreaterThan(-1);
    expect(fastIdx).toBeLessThan(slowIdx);

    // Nonce propagates to runtime swap script, chunk scripts, and module entry script
    expect(fullHtml).toContain('<script nonce="csp-nonce-123">window.__SEA_SWAP__');
    expect(fullHtml).toContain('<script nonce="csp-nonce-123">if(typeof window!=="undefined"&&window.__SEA_SWAP__)');
    expect(fullHtml).toContain('<script type="module" src="/assets/client.js" nonce="csp-nonce-123"></script>');
  });

  it('aborts remaining slow chunks cleanly when stream timeoutMs expires', async () => {
    const fast = new Promise<string>((r) => setTimeout(() => r('<b>Fast Ready</b>'), 5));
    const neverFast = new Promise<string>((r) => setTimeout(() => r('<b>Too Late</b>'), 250));
    const onTimeout = vi.fn();
    const onShellReady = vi.fn();
    const onAllReady = vi.fn();

    const Page = () =>
      `<div>${ssrAwait(fast, { pending: () => '...', then: (v) => v })}${ssrAwait(neverFast, {
        pending: () => '...',
        then: (v) => v,
      })}</div>`;

    const stream = renderToReadableStream(Page, {}, {}, {
      timeoutMs: 30,
      onTimeout,
      onShellReady,
      onAllReady,
    });

    const chunks = await readChunks(stream);
    const html = chunks.join('');

    expect(onShellReady).toHaveBeenCalledTimes(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(onAllReady).toHaveBeenCalledTimes(1);
    expect(html).toContain('Fast Ready');
    expect(html).not.toContain('Too Late');
  });

  it('catches uncaught async {#await} rejections in enclosing <Boundary>, preserves context, and suppresses child defers', async () => {
    const ThemeCtx = context<string>('stream-theme', 'default');
    const onBoundaryError = vi.fn();
    const outerFail = new Promise<string>((_, rej) =>
      setTimeout(() => rej(new Error('Async DB failure')), 10)
    );
    const siblingSlow = new Promise<string>((res) =>
      setTimeout(() => res('<p>Should be suppressed</p>'), 40)
    );

    const Page = () => {
      ThemeCtx.provide('midnight');
      return ssrBoundary(
        () =>
          `<section>${ssrAwait(outerFail, {
            pending: () => '<span>loading fail</span>',
            then: (v) => v,
          })}${ssrAwait(siblingSlow, {
            pending: () => '<span>loading sibling</span>',
            then: (v) => v,
          })}</section>`,
        (err) => ({
          __seaHtml: `<div class="err-box" data-theme="${ThemeCtx.inject()}">${(err as Error).message}</div>`,
        }),
        onBoundaryError
      );
    };

    const stream = renderDocumentToReadableStream({ component: Page, title: 'Async Boundary' });
    const fullHtml = (await readChunks(stream)).join('');

    expect(onBoundaryError).toHaveBeenCalledTimes(1);
    expect(fullHtml).toContain('<!--sea-boundary:b1-->');
    expect(fullHtml).toContain('<!--/sea-boundary:b1-->');
    expect(fullHtml).toContain('<div class="err-box" data-theme="midnight">Async DB failure</div>');
    expect(fullHtml).toContain(',"boundary-error"');
    expect(fullHtml).not.toContain('Should be suppressed');

    // Execute streamed __SEA_SWAP__ scripts in real DOM and verify boundary replaced cleanly
    document.body.innerHTML = '';
    const host = document.createElement('div');
    host.innerHTML = fullHtml.slice(
      fullHtml.indexOf('<body>') + 6,
      fullHtml.indexOf('</body>')
    );
    document.body.appendChild(host);
    executeInlineScripts(host);

    const app = document.getElementById('app')!;
    expect(app.querySelector('.err-box')?.textContent).toBe('Async DB failure');
    expect(app.querySelector('.err-box')?.getAttribute('data-theme')).toBe('midnight');
    expect(app.textContent).not.toContain('loading sibling');
    // Boundary comment markers remain in [!b / ] form for client errorBoundary() hydration
    expect(app.innerHTML).toContain('<!--[!b-->');
  });

  it('preserves context across nested {#await} branches and flushes late scoped <style> tags before chunk swap', async () => {
    const UserCtx = context<string>('stream-user', 'anon');
    const outer = new Promise<string>((r) => setTimeout(() => r('Alice'), 5));
    const inner = new Promise<string>((r) => setTimeout(() => r('Admin Role'), 15));

    const Page = () => {
      UserCtx.provide('Alice-Scoped');
      return ssrAwait(outer, {
        pending: () => '<span>Loading profile...</span>',
        then: (name) => {
          pushStyle('late-card', '.late-card{color:red}');
          const nested = ssrAwait(inner, {
            pending: () => '<em>Loading role...</em>',
            then: (role) => {
              pushStyle('late-role', '.late-role{font-weight:700}');
              return `<strong class="late-role">${UserCtx.inject()}:${role}</strong>`;
            },
          });
          return `<div class="late-card">${name}:${nested}</div>`;
        },
      });
    };

    const html = (await readChunks(renderToReadableStream(Page, {}, {}, { nonce: 'n1' }))).join('');

    expect(html).toContain('<style data-sea-style="late-card" nonce="n1">.late-card{color:red}</style>');
    expect(html).toContain('<style data-sea-style="late-role" nonce="n1">.late-role{font-weight:700}</style>');
    expect(html).toContain('<strong class="late-role">Alice-Scoped:Admin Role</strong>');

    // Late style for nested chunk must appear BEFORE its template swap script
    const styleIdx = html.indexOf('data-sea-style="late-role"');
    const tplIdx = html.indexOf('Alice-Scoped:Admin Role');
    expect(styleIdx).toBeGreaterThan(-1);
    expect(styleIdx).toBeLessThan(tplIdx);
  });

  it('emits boundary fallback swap when timeoutBehavior is boundary-fallback', async () => {
    const never = new Promise<string>((r) => setTimeout(() => r('<p>Never</p>'), 300));
    const onTimeout = vi.fn();

    const Page = () =>
      ssrBoundary(
        () =>
          ssrAwait(never, {
            pending: () => '<p class="pending">Loading...</p>',
            then: (v) => v,
          }),
        (err) => ({
          __seaHtml: `<p class="timed-out">${err instanceof StreamTimeoutError ? err.code : 'ERR'}:${(err as Error).message}</p>`,
        })
      );

    const html = (
      await readChunks(
        renderDocumentToReadableStream({
          component: Page,
          timeoutMs: 25,
          timeoutBehavior: 'boundary-fallback',
          onTimeout,
        })
      )
    ).join('');

    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(html).toContain('SEA_STREAM_TIMEOUT');
    expect(html).toContain(',"boundary-error"');
    expect(html).not.toContain('Never');
  });

  it('hydrates client awaitBlock cleanly without flashing pending state after SSR __SEA_SWAP__ already resolved', async () => {
    const COMP_SOURCE = `
<script lang="ts">
  let { dataPromise }: { dataPromise: Promise<string> } = props();
  let clicks = state(0);
</script>
<template>
  <section class="wrap">
    {#await dataPromise}
      <p class="loading">Still loading...</p>
    {:then msg}
      <p class="resolved">{msg}</p>
    {/await}
    <button type="button" onclick={() => clicks++}>Hits: {clicks}</button>
  </section>
</template>
`;

    // Render streaming SSR where server promise resolves BEFORE client hydrates
    const serverPromise = new Promise<string>((r) => setTimeout(() => r('Streamed Greeting'), 5));
    const SsrComp = compileSeaSsrComponent(COMP_SOURCE, { filename: 'StreamHydrate.sea' });

    const streamedHtml = (
      await readChunks(
        renderDocumentToReadableStream({
          component: SsrComp,
          props: { dataPromise: serverPromise },
        })
      )
    ).join('');

    document.body.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.innerHTML = streamedHtml.slice(
      streamedHtml.indexOf('<body>') + 6,
      streamedHtml.indexOf('</body>')
    );
    document.body.appendChild(wrapper);
    executeInlineScripts(wrapper);

    const appEl = document.getElementById('app')!;
    expect(appEl.querySelector('.resolved')?.textContent).toBe('Streamed Greeting');
    expect(appEl.innerHTML).toContain('<!--sea-defer-done:d1-->');

    // Now client mounts/hydrates with an unresolved client-side promise:
    // DOM MUST retain "Streamed Greeting" (NOT flash "Still loading...") and sibling button MUST hydrate!
    let resolveClient!: (v: string) => void;
    const clientPromise = new Promise<string>((r) => {
      resolveClient = r;
    });
    const DomComp = compileSeaComponent(COMP_SOURCE, { filename: 'StreamHydrate.sea' });
    const mounted = hydrate(DomComp, appEl, { dataPromise: clientPromise });

    expect(appEl.querySelector('.loading')).toBeNull();
    expect(appEl.querySelector('.resolved')?.textContent).toBe('Streamed Greeting');

    const btn = appEl.querySelector('button')!;
    btn.click();
    flushSync();
    expect(btn.textContent).toBe('Hits: 1');

    // Once client promise resolves later, reactive updates keep working cleanly
    resolveClient('Updated Client Greeting');
    await new Promise((r) => setTimeout(r, 15));
    expect(appEl.querySelector('.resolved')?.textContent).toBe('Updated Client Greeting');

    mounted.unmount();
  });

  it('compiles client:* directives including client:interaction and emits __SEA_ISLANDS__ in selective mode', async () => {
    const parentSource = `
<script lang="ts">
  import Counter from './Counter.sea';
  const payload = { label: '</script><img onerror=alert(1)>', count: 7 };
</script>
<template>
  <section class="static-shell">
    <h1>Static Header</h1>
    <Counter initial={payload.count} title={payload.label} client:visible />
    <Counter initial={1} client:idle />
    <Counter initial={2} client:media="(min-width: 768px)" />
    <Counter initial={3} client:interaction />
    <Counter initial={9} client:only />
  </section>
</template>
`;

    const ssrCompiled = compile(parentSource, {
      filename: 'Page.sea',
      target: 'ssr',
      sourceMaps: false,
    });
    expect(ssrCompiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(ssrCompiled.code).toContain("import { ssrIsland as $$ssrIsland } from '@sea/server/islands'");
    expect(ssrCompiled.code).toContain('strategy: "visible"');
    expect(ssrCompiled.code).toContain('strategy: "idle"');
    expect(ssrCompiled.code).toContain('strategy: "interaction"');
    expect(ssrCompiled.code).toContain('media: "(min-width: 768px)"');
    expect(ssrCompiled.code).toContain('only: true');

    // DOM compilation strips client:* markers cleanly without passing them as DOM attrs
    const domCompiled = compile(parentSource, {
      filename: 'Page.sea',
      target: 'dom',
      sourceMaps: false,
    });
    expect(domCompiled.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(domCompiled.code).not.toContain('client:visible');
    expect(domCompiled.code).not.toContain('client:interaction');

    // Direct ssrIsland escaping & client:only skipping test
    const renderedFn = vi.fn(() => '<div>Server Body</div>');
    const serialized = serializeIslandProps({
      safe: 'ok',
      evil: '</script><script>alert(1)</script>',
      onClick: () => {},
    });
    expect(serialized).not.toContain('</script>');
    expect(serialized).not.toContain('onClick');
    expect(serialized).toContain('\\u003c/script\\u003e');

    let discoveredCount = 0;
    const { html } = renderToString(() => {
      const onlyHtml = ssrIsland('Chart', renderedFn, { x: 1 }, { strategy: 'only', only: true });
      const visHtml = ssrIsland('Counter', renderedFn, { count: 4 }, { strategy: 'visible' });
      const intHtml = ssrIsland(
        'SearchBox',
        renderedFn,
        { q: '' },
        { strategy: 'interaction', priority: 'high', on: 'focusin' }
      );
      discoveredCount = getDiscoveredSsrIslands().length;
      return `${onlyHtml}${visHtml}${intHtml}`;
    });

    expect(discoveredCount).toBe(3);
    expect(renderedFn).toHaveBeenCalledTimes(2); // skipped client:only!
    expect(html).toContain('data-sea-island="Chart" data-sea-hydrate="only"');
    expect(html).toContain('<!--sea-island-only-->');
    expect(html).toContain('data-sea-island="Counter" data-sea-hydrate="visible"');
    expect(html).toContain('data-sea-island="SearchBox" data-sea-hydrate="interaction" data-sea-priority="high"');
    expect(html).toContain('data-sea-on="focusin"');

    // Streaming document in selective hydration mode emits data-sea-hydration="selective" and __SEA_ISLANDS__ manifest
    const selectiveHtml = (
      await readChunks(
        renderDocumentToReadableStream({
          component: () => ssrIsland('HeroChart', () => '<svg></svg>', { v: 1 }, { strategy: 'interaction', priority: 'high' }),
          hydrationMode: 'selective',
        })
      )
    ).join('');

    expect(selectiveHtml).toContain('id="app" data-sea-hydration="selective"');
    expect(selectiveHtml).toContain('<script type="application/json" id="__SEA_ISLANDS__">');
    expect(selectiveHtml).toContain('"name":"HeroChart"');
  });
});

