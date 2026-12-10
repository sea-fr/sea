import { describe, expect, it } from 'vitest';
import {
  bindableProp,
  context,
  effect,
  pushStyle,
  renderDocumentToReadableStream,
  renderToDocument,
  renderToReadableStream,
  renderToString,
  signal,
  ssrAttr,
  ssrAwait,
  ssrBoundary,
  ssrClassAttr,
  ssrComponent,
  ssrEach,
  ssrIf,
  ssrPortal,
  ssrRawHtml,
  ssrSlot,
  ssrSpread,
  ssrStyleAttr,
  ssrText,
} from '@sea/server';

describe('@sea/server SSR engine', () => {
  it('escapes HTML text, attributes, spreads, and rejects unsafe URL schemes', () => {
    expect(ssrText('<script>alert("xss")</script> & more')).toBe(
      '<!--[-->&lt;script&gt;alert("xss")&lt;/script&gt; &amp; more<!--]-->'
    );
    expect(ssrRawHtml('<b>trusted</b>')).toBe('<!--[--><b>trusted</b><!--]-->');

    expect(ssrAttr('title', 'Say "hi" <1> & 2')).toBe(' title="Say &quot;hi&quot; &lt;1&gt; &amp; 2"');
    expect(ssrAttr('disabled', true)).toBe(' disabled');
    expect(ssrAttr('disabled', false)).toBe('');
    expect(ssrAttr('aria-expanded', true)).toBe(' aria-expanded="true"');
    expect(ssrAttr('aria-expanded', false)).toBe(' aria-expanded="false"');
    expect(ssrAttr('ARIA-HIDDEN', false)).toBe(' ARIA-HIDDEN="false"');
    expect(ssrAttr('aria-expanded', null)).toBe('');
    expect(ssrAttr('aria-expanded', undefined)).toBe('');
    expect(ssrAttr('aria-checked', 'mixed')).toBe(' aria-checked="mixed"');
    expect(ssrAttr('href', 'javascript:alert(1)')).toBe('');
    expect(ssrAttr('src', '  data:text/html,<script>1</script>')).toBe('');
    expect(ssrAttr('href', 'https://sea.dev/docs?a=1&b=2')).toBe(
      ' href="https://sea.dev/docs?a=1&amp;b=2"'
    );
    expect(ssrAttr('bad attr=1', 'x')).toBe('');

    const spreadOut = ssrSpread({
      id: 'btn-1',
      disabled: true,
      hidden: false,
      'aria-pressed': false,
      'aria-expanded': true,
      href: 'javascript:void(0)',
      onclick: () => {},
      ref: { current: null },
      style: { color: 'teal', 'font-size': '14px' },
    });
    expect(spreadOut).toContain(' id="btn-1"');
    expect(spreadOut).toContain(' disabled');
    expect(spreadOut).toContain(' aria-pressed="false"');
    expect(spreadOut).toContain(' aria-expanded="true"');
    expect(spreadOut).not.toContain('hidden');
    expect(spreadOut).not.toContain('javascript:');
    expect(spreadOut).not.toContain('onclick');
    expect(spreadOut).not.toContain('ref=');
    expect(spreadOut).toContain(' style="color:teal;font-size:14px"');

    expect(
      ssrClassAttr('card base', [
        ['active', true],
        ['base', false],
        ['"evil"', true],
      ])
    ).toBe(' class="card active &quot;evil&quot;"');
    expect(ssrStyleAttr('padding: 8px;', [['color', 'navy'], ['margin', null]])).toBe(
      ' style="padding: 8px;color:navy"'
    );
  });

  it('isolates context and collected styles per request and component scope', () => {
    const UserCtx = context<string>('user', 'guest');

    function Consumer(): string {
      return `<span class="u">${ssrText(UserCtx.inject())}</span>`;
    }

    function Layout(props: { name?: string; styleId?: string; leakThrow?: boolean }): string {
      if (props.styleId) {
        pushStyle(props.styleId, `.${props.styleId}{color:red}`);
      }
      if (props.name) {
        UserCtx.provide(props.name);
      }
      if (props.leakThrow) {
        throw new Error('Request failed');
      }
      const child = ssrComponent(Consumer, {});
      const siblingDefault = ssrComponent(() => {
        const InnerCtx = context<string>('local-only', 'default-local');
        return ssrComponent(
          () => {
            InnerCtx.provide('child-secret');
            return '';
          },
          {}
        ) + ssrText(InnerCtx.inject());
      }, {});
      return `${child}${siblingDefault}`;
    }

    // Request 1 throws after providing context + style
    expect(() =>
      renderToString(Layout, { name: 'Alice', styleId: 'req1', leakThrow: true })
    ).toThrow('Request failed');

    // Request 2 must not inherit Alice or req1 styles
    const res2 = renderToString(Layout, { styleId: 'req2' });
    expect(res2.html).toContain('guest');
    expect(res2.html).toContain('default-local');
    expect(res2.html).not.toContain('Alice');
    expect(res2.html).not.toContain('child-secret');
    expect(res2.css).toBe('.req2{color:red}');
    expect(res2.head).toContain('data-sea-style="req2"');
    expect(res2.head).not.toContain('req1');
  });

  it('skips effects on server, renders keyed lists, slots, and catches boundary errors', () => {
    let effectCalls = 0;
    function App(): string {
      const items = signal([
        { id: 1, label: 'One' },
        { id: 2, label: 'Two' },
      ]);
      effect(() => {
        effectCalls++;
      });
      const listHtml = ssrEach(
        items.get(),
        (item, idx) => `<li>${ssrText(idx.get())}:${ssrText(item.get().label)}</li>`,
        () => '<p>empty</p>'
      );
      const ifHtml = ssrIf(0, [() => '<span>yes</span>', () => '<span>no</span>']);
      const slotHtml = ssrSlot({ header: () => '<h1>Top</h1>' }, 'header');
      const boundaryHtml = ssrBoundary(
        () => {
          throw new Error('boom <bad>');
        },
        (err) => `Recovered: ${(err as Error).message}`
      );
      return `${slotHtml}${ifHtml}<ul>${listHtml}</ul>${boundaryHtml}`;
    }

    const doc = renderToDocument({
      component: App,
      title: 'Sea <SSR>',
      clientScript: '/entry-client.js',
    });

    expect(effectCalls).toBe(0);
    expect(doc).toContain('<title>Sea &lt;SSR&gt;</title>');
    expect(doc).toContain('<h1>Top</h1>');
    expect(doc).toContain('<!--[--><span>yes</span><!--]-->');
    expect(doc).toContain('<!--[--><li><!--[-->0<!--]-->:<!--[-->One<!--]--></li><!--]-->');
    expect(doc).toContain('<!--[!b]-->Recovered: boom &lt;bad&gt;<!--]-->');
    expect(doc).toContain('<script type="module" src="/entry-client.js"></script>');
  });

  it('streams fragment and HTML5 document chunks via ReadableStream and honors AbortSignal', async () => {
    function Hello(): string {
      return `<section>${ssrText('Streaming OK')}</section>`;
    }

    const fragStream = renderToReadableStream(Hello);
    const fragText = await new Response(fragStream).text();
    expect(fragText).toBe('<section><!--[-->Streaming OK<!--]--></section>');

    const docStream = renderDocumentToReadableStream({
      component: Hello,
      title: 'Stream Title',
      clientScript: '/client.js',
    });

    const reader = docStream.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
    expect(chunks.length).toBe(3);
    const fullHtml = chunks.join('');
    expect(fullHtml).toContain('<!doctype html>');
    expect(fullHtml).toContain('<title>Stream Title</title>');
    expect(fullHtml).toContain('<div id="app"><section><!--[-->Streaming OK<!--]--></section>');
    expect(fullHtml).toContain('<script type="module" src="/client.js"></script>');

    // Aborted stream rejects cleanly
    const ac = new AbortController();
    ac.abort();
    const abortedStream = renderToReadableStream(Hello, {}, {}, { signal: ac.signal });
    await expect(new Response(abortedStream).text()).rejects.toThrow('aborted');
  });

  it('renders ssrPortal (disabled vs enabled), ssrAwait sync/streaming, and ssrBoundary onError callback', async () => {
    // 1. ssrPortal
    expect(ssrPortal(() => '<div class="modal">Hi</div>', false)).toBe('<!--[--><!--]-->');
    expect(ssrPortal(() => '<div class="modal">Hi</div>', true)).toBe(
      '<!--[--><div class="modal">Hi</div><!--]-->'
    );

    // 2. ssrAwait in renderToString with rejected/pending promise (should emit sync marker and not crash)
    function SyncAsyncApp(): string {
      const pendingOut = ssrAwait(new Promise<string>(() => {}), {
        pending: () => '<span>loading</span>',
        then: (v) => `<span>${ssrText(v)}</span>`,
      });
      const rejectedOut = ssrAwait(Promise.reject(new Error('AsyncErr')), {
        pending: () => '<span>wait</span>',
        catch: (e) => `<span>${ssrText((e as Error).message)}</span>`,
      });
      const resolvedValOut = ssrAwait('immediate' as const, {
        then: (v) => `<b>${ssrText(v)}</b>`,
      });
      return `${pendingOut}${rejectedOut}${resolvedValOut}`;
    }

    const res = renderToString(SyncAsyncApp);
    expect(res.html).toContain('<!--sea-defer:sync--><span>loading</span><!--/sea-defer:sync-->');
    expect(res.html).toContain('<!--[--><b><!--[-->immediate<!--]--></b><!--]-->');

    // 3. ssrAwait streaming resolution
    function StreamAsyncApp(): string {
      return ssrAwait(Promise.resolve('StreamedData'), {
        pending: () => '<p>Loading...</p>',
        then: (v) => `<p>${ssrText(v)}</p>`,
      });
    }
    const stream = renderToReadableStream(StreamAsyncApp);
    const streamHtml = await new Response(stream).text();
    expect(streamHtml).toContain('<p>Loading...</p>');
    expect(streamHtml).toContain('StreamedData');

    // 4. ssrBoundary with onError callback and __seaHtml catch branch
    let observedErr: unknown = null;
    const bHtml = ssrBoundary(
      () => {
        throw new Error('BoundaryFailure');
      },
      (err) => ({ __seaHtml: `<p>${ssrText((err as Error).message)}</p>` }),
      (err) => {
        observedErr = err;
      }
    );
    expect((observedErr as Error).message).toBe('BoundaryFailure');
    expect(bHtml).toBe('<!--[!b]--><p><!--[-->BoundaryFailure<!--]--></p><!--]-->');
  });

  it('supports bindableProp and object/array/important formatting in ssrAttr, ssrClassAttr, and ssrStyleAttr', () => {
    let external = 'init';
    const propSig = bindableProp(
      {
        get text() {
          return external;
        },
        set text(v: string) {
          external = v;
        },
      },
      'text',
      () => 'default'
    );
    expect(propSig.get()).toBe('init');
    propSig.set('updated');
    expect(external).toBe('updated');

    const defaulted = bindableProp({}, 'text', () => 'fallback');
    expect(defaulted.get()).toBe('fallback');

    expect(ssrAttr('class', ['btn', { active: true, hidden: false }])).toBe(' class="btn active"');
    expect(ssrAttr('style', { backgroundColor: 'teal', '--gap': '8px' })).toBe(
      ' style="background-color:teal;--gap:8px"'
    );
    expect(ssrClassAttr({ base: true, off: false }, [['extra', true]])).toBe(' class="base extra"');
    expect(ssrStyleAttr({ marginTop: '4px' }, [['color', 'red', true]])).toBe(
      ' style="margin-top:4px;color:red !important"'
    );
  });
});

