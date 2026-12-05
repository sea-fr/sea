import { describe, expect, it } from 'vitest';
import {
  applyEventHeadersToResponse,
  createRequestEvent,
  error,
  fail,
  invokeHandleError,
  isActionFailure,
  isHttpError,
  isRedirect,
  json,
  redirect,
  sequence,
  text,
} from '../src/kit';
import { renderDocumentToReadableStream, ssrAwait } from '../src/index';

describe('@sea/server Phase 1 & 4 — RequestEvent, Cookies, Hooks & Out-of-Order Streaming', () => {
  it('manages cookies (get/getAll/set/delete/serialize) safely and merges Set-Cookie headers', async () => {
    const req = new Request('https://example.com/dashboard', {
      headers: {
        cookie: 'theme=dark; sid=old-session',
      },
    });
    const { event, cookieJar, extraHeaders } = createRequestEvent({ request: req });

    expect(event.cookies.get('theme')).toBe('dark');
    expect(event.cookies.get('sid')).toBe('old-session');

    // Updating existing cookie overwrites visible value within same request
    event.cookies.set('sid', 'new-session', { path: '/', maxAge: 3600 });
    expect(event.cookies.get('sid')).toBe('new-session');

    // Deleting cookie hides it on subsequent reads & emits Max-Age=0
    event.cookies.delete('theme', { path: '/' });
    expect(event.cookies.get('theme')).toBeUndefined();
    expect(event.cookies.getAll()).toEqual([{ name: 'sid', value: 'new-session' }]);

    // Rejects invalid cookie names / CR-LF injection
    expect(() => event.cookies.set('bad;name', '1', { path: '/' })).toThrow();
    expect(() => event.cookies.set('good', 'val\r\nEvil: 1', { path: '/' })).toThrow();

    event.setHeaders({ 'x-request-id': 'req-42' });
    const baseRes = json({ ok: true });
    const finalRes = applyEventHeadersToResponse(
      baseRes,
      extraHeaders,
      cookieJar.getSetCookieHeaders()
    );

    expect(finalRes.headers.get('x-request-id')).toBe('req-42');
    const setCookies = finalRes.headers.getSetCookie();
    expect(setCookies.length).toBe(2);
    expect(setCookies.some((c) => c.startsWith('sid=new-session') && c.includes('HttpOnly') && c.includes('Secure'))).toBe(true);
    expect(setCookies.some((c) => c.startsWith('theme=') && c.includes('Max-Age=0'))).toBe(true);
  });

  it('implements sequence(), event.fetch same-origin cookie forwarding, control flow helpers, and error sanitization', async () => {
    const order: string[] = [];
    const seenAuthHeaders: string[] = [];

    const combined = sequence(
      async ({ event, resolve }) => {
        order.push('mw1:before');
        event.locals.user = 'budi';
        const res = await resolve(event, {
          transformPageChunk: ({ html }) => html.replace('BODY', 'WRAPPED(BODY)'),
        });
        order.push('mw1:after');
        return res;
      },
      async ({ event, resolve }) => {
        order.push('mw2:before');
        const res = await resolve(event, {
          transformPageChunk: ({ html }) => html.replace('BODY', `${String(event.locals.user)}`),
        });
        order.push('mw2:after');
        return res;
      }
    );

    const { event } = createRequestEvent({
      request: new Request('http://localhost/app', {
        headers: { cookie: 'auth=secret-cookie' },
      }),
      baseFetch: async (reqInput) => {
        const r = reqInput as Request;
        seenAuthHeaders.push(`${new URL(r.url).origin}:${r.headers.get('cookie') ?? 'none'}`);
        return text('ok');
      },
    });

    // Same-origin forwards cookies; cross-origin never leaks cookies
    await event.fetch('/api/me');
    await event.fetch('https://external.example.com/public');
    expect(seenAuthHeaders).toEqual([
      'http://localhost:auth=secret-cookie',
      'https://external.example.com:none',
    ]);

    const res = await combined({
      event,
      resolve: async (_ev, opts) => {
        let html = '<div>BODY</div>';
        if (opts?.transformPageChunk) {
          html = await opts.transformPageChunk({ html, done: true });
        }
        return text(html);
      },
    });

    expect(order).toEqual(['mw1:before', 'mw2:before', 'mw2:after', 'mw1:after']);
    expect(await res.text()).toBe('<div>WRAPPED(budi)</div>');

    // Control flow helpers
    expect(() => error(404, 'Not here')).toThrow();
    try {
      error(404, 'Not here');
    } catch (e) {
      expect(isHttpError(e, 404)).toBe(true);
    }

    try {
      redirect(303, '/login');
    } catch (e) {
      expect(isRedirect(e)).toBe(true);
    }

    const failed = fail(422, { email: 'Required' });
    expect(isActionFailure(failed)).toBe(true);
    expect(failed.status).toBe(422);

    // Unexpected error never leaks stack/raw internal message unless handleError shapes it
    const rawErr = new Error('DB connection password=12345 failed');
    const safeDefault = await invokeHandleError(rawErr, event, 500);
    expect(safeDefault).toEqual({ status: 500, body: { message: 'Internal Error' } });
  });

  it('streams initial shell immediately and flushes deferred boundaries out-of-order as promises settle', async () => {
    const slow = new Promise<string>((r) => setTimeout(() => r('Slow Panel'), 35));
    const fast = new Promise<string>((r) => setTimeout(() => r('Fast Panel'), 5));
    const rejected = new Promise<string>((_, rej) => setTimeout(() => rej(new Error('Boom')), 10));

    const Page = () => {
      const a = ssrAwait(slow, {
        pending: () => '<span>loading-slow</span>',
        then: (val) => `<b>${val}</b>`,
      });
      const b = ssrAwait(fast, {
        pending: () => '<span>loading-fast</span>',
        then: (val) => `<i>${val}</i>`,
      });
      const c = ssrAwait(rejected, {
        pending: () => '<span>loading-err</span>',
        then: (val) => `<p>${val}</p>`,
        catch: (err) => `<em class="err">${(err as Error).message}</em>`,
      });
      return `<main>${a}|${b}|${c}</main>`;
    };

    const stream = renderDocumentToReadableStream({
      component: Page,
      title: 'Streaming Out-of-Order',
    });

    const reader = stream.getReader();
    const decoder = new TextDecoder();
    const chunks: string[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }

    const fullHtml = chunks.join('');
    // Initial shell placeholders exist
    expect(fullHtml).toContain('<!--sea-defer:d1--><span>loading-slow</span><!--/sea-defer:d1-->');
    expect(fullHtml).toContain('<!--sea-defer:d2--><span>loading-fast</span><!--/sea-defer:d2-->');

    // Out-of-order check: Fast (d2) and rejected (d3) chunks appear BEFORE Slow (d1)!
    const idxFast = fullHtml.indexOf('<template id="sea-chunk-d2"><i>Fast Panel</i></template>');
    const idxErr = fullHtml.indexOf('<template id="sea-chunk-d3"><em class="err">Boom</em></template>');
    const idxSlow = fullHtml.indexOf('<template id="sea-chunk-d1"><b>Slow Panel</b></template>');
    expect(idxFast).toBeGreaterThan(-1);
    expect(idxErr).toBeGreaterThan(-1);
    expect(idxSlow).toBeGreaterThan(-1);
    expect(idxFast).toBeLessThan(idxSlow);
    expect(idxErr).toBeLessThan(idxSlow);
  });
});
