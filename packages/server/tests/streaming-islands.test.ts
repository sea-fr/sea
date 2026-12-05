// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@sea/compiler';
import {
  renderDocumentToReadableStream,
  renderToReadableStream,
  renderToString,
  ssrAwait,
} from '@sea/server';
import { serializeIslandProps, ssrIsland } from '@sea/server/islands';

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

  it('compiles client:* directives to @sea/server/islands ssrIsland wrappers with XSS-safe props', () => {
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

    const { html } = renderToString(() => {
      const onlyHtml = ssrIsland('Chart', renderedFn, { x: 1 }, { strategy: 'only', only: true });
      const visHtml = ssrIsland('Counter', renderedFn, { count: 4 }, { strategy: 'visible' });
      return `${onlyHtml}${visHtml}`;
    });

    expect(renderedFn).toHaveBeenCalledTimes(1); // skipped client:only!
    expect(html).toContain('data-sea-island="Chart" data-sea-hydrate="only"');
    expect(html).toContain('<!--sea-island-only-->');
    expect(html).not.toContain('<div>Server Body</div></sea-island><sea-island data-sea-island="Chart"');
    expect(html).toContain('data-sea-island="Counter" data-sea-hydrate="visible"');
    expect(html).toContain('><div>Server Body</div></sea-island>');
  });
});
