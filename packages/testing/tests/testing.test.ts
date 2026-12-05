import { afterEach, describe, expect, it } from 'vitest';
import { createSeaHandler, fail } from '@sea/kit';
import { renderToReadableStream, ssrAwait } from '@sea/server';
import {
  cleanup,
  createTestRequestEvent,
  fireEvent,
  mockRouter,
  readStream,
  renderSea,
  renderSsrSea,
  testAction,
  testHandler,
  userEvent,
  waitFor,
} from '@sea/testing';

afterEach(() => {
  cleanup();
});

describe('@sea/testing official utilities', () => {
  it('renders .sea components, queries by role/label/testid/text, handles user events and rerender', async () => {
    const view = renderSea<{ initial?: number }>(
      `
<script lang="ts">
  let { initial = 0 }: { initial?: number } = props();
  let count = state(initial);
  let name = state('');
  let submitted = state('');
</script>
<template>
  <section>
    <h2 data-testid="heading">Initial: {initial} / Count: {count}</h2>
    <label for="user-name">Full Name</label>
    <input id="user-name" placeholder="Enter your name" bind:value={name} />
    <button type="button" onclick={() => count++}>Increment</button>
    <button type="button" onclick={() => { submitted = name; }}>Submit Form</button>
    {#if submitted}
      <p>Hello, {submitted}!</p>
    {/if}
  </section>
</template>
`,
      { props: { initial: 2 } }
    );

    expect(view.getByTestId('heading').textContent).toBe('Initial: 2 / Count: 2');

    const incBtn = view.getByRole('button', { name: 'Increment' });
    await fireEvent.click(incBtn);
    expect(view.getByText(/Count: 3/)).toBeTruthy();

    // Test userEvent.type via label lookup and form submission state transition
    const input = view.getByLabelText('Full Name') as HTMLInputElement;
    expect(view.getByPlaceholderText('Enter your name')).toBe(input);

    await userEvent.type(input, 'Ada');
    await fireEvent.click(view.getByRole('button', { name: /Submit Form/ }));

    const greeting = await view.findByText('Hello, Ada!');
    expect(greeting.textContent).toBe('Hello, Ada!');

    // Reactive rerender updates prop bindings immediately
    view.rerender({ initial: 42 });
    await waitFor(() => {
      expect(view.getByTestId('heading').textContent).toBe('Initial: 42 / Count: 3');
    });
  });

  it('renders SSR .sea markup and exposes accessible DOM queries via renderSsrSea', () => {
    const ssrView = renderSsrSea(
      `
<script lang="ts">
  let { title = 'Sea Docs' } = props();
</script>
<template>
  <main>
    <h1>{title}</h1>
    <button type="button">Read More</button>
  </main>
</template>
`,
      { props: { title: 'Streaming SSR' } }
    );

    expect(ssrView.getByRole('heading', { name: 'Streaming SSR' })).toBeTruthy();
    expect(ssrView.getByRole('button', { name: 'Read More' })).toBeTruthy();
  });

  it('provides isolated mockRouter testing for routes, dynamic params, and async loaders', async () => {
    const routerMock = await mockRouter({
      initialUrl: '/posts/hello-sea',
      routes: [
        { id: 'home', path: '/', loader: async () => ({ welcome: true }) },
        {
          id: 'post',
          path: '/posts/:slug',
          loader: async ({ params }) => ({ slug: params.slug, title: `Post ${params.slug}` }),
        },
      ],
    });

    expect(routerMock.params()).toEqual({ slug: 'hello-sea' });
    expect(routerMock.data<{ title: string }>().title).toBe('Post hello-sea');

    await routerMock.navigate('/');
    expect(routerMock.currentRoute().route.id).toBe('home');
    expect(routerMock.data<{ welcome: boolean }>().welcome).toBe(true);
  });

  it('provides readStream, createTestRequestEvent, testAction, and testHandler helpers', async () => {
    // 1. readStream for Out-of-Order streaming chunks
    const stream = renderToReadableStream(() =>
      ssrAwait(
        new Promise<string>((r) => setTimeout(() => r('<b>Loaded</b>'), 5)),
        { pending: () => '<i>Loading</i>', then: (v) => v }
      )
    );
    const streamed = await readStream(stream);
    expect(streamed.chunks.length).toBeGreaterThanOrEqual(2);
    expect(streamed.chunks[0]).toContain('Loading');
    expect(streamed.html).toContain('Loaded');

    // 2. createTestRequestEvent & testAction
    const { event } = createTestRequestEvent('/api/items', {
      method: 'POST',
      body: { hello: 'world' },
      params: { org: 'sea' },
    });
    expect(event.params.org).toBe('sea');
    expect(await event.request.json()).toEqual({ hello: 'world' });

    const loginAction = async (ev: { request: Request }) => {
      const fd = await ev.request.formData();
      const email = String(fd.get('email') ?? '');
      if (!email.includes('@')) {
        return fail(422, { error: 'Invalid email' });
      }
      return { ok: true, email };
    };

    const bad = await testAction(loginAction, { email: 'not-an-email' });
    expect(bad.isFailure).toBe(true);
    expect(bad.status).toBe(422);
    expect(bad.data).toEqual({ error: 'Invalid email' });

    const good = await testAction(loginAction, { email: 'ada@sea.dev' });
    expect(good.isFailure).toBe(false);
    expect(good.status).toBe(200);
    expect(good.data).toEqual({ ok: true, email: 'ada@sea.dev' });

    // 3. testHandler with createSeaHandler
    const handler = createSeaHandler({
      version: 1,
      base: '/',
      routes: [
        {
          id: 'index',
          fullPath: '/',
          segments: [],
          score: 100,
          isIndex: true,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          loadServer: async () => ({
            load: async () => ({ message: 'Ready' }),
          }),
        },
      ],
      endpoints: [],
    });
    const res = await testHandler(handler, '/');
    expect(res.status).toBe(200);
    const body = await res.readStream();
    expect(body.html).toContain('"message":"Ready"');
  });
});
