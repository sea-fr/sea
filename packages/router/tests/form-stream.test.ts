// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { effect, flushSync } from '@sea/reactivity';
import {
  createMemoryHistory,
  createRouter,
  Form,
  useActionData,
  useIsSubmitting,
  useLoaderData,
  useSubmit,
  type RouteDefinition,
} from '../src/index';
import { renderRouteDocumentToReadableStream, resolveRouteRequest, ssrForm } from '../src/server';

describe('Advanced Full-Stack: Progressive <Form /> & Streaming SSR', () => {
  it('handles GET <Form /> submissions by navigating with serialized query parameters', async () => {
    const routes: RouteDefinition[] = [
      { path: '/search', component: () => document.createElement('div') },
    ];

    const router = createRouter({
      routes,
      history: createMemoryHistory('/search'),
      interceptLinks: false,
      setAsActive: true,
    });

    const input = document.createElement('input');
    input.name = 'q';
    input.value = 'sea router';

    const sortInput = document.createElement('input');
    sortInput.name = 'sort';
    sortInput.value = 'newest';

    const form = Form({
      action: '/search',
      method: 'get',
    });
    form.appendChild(input);
    form.appendChild(sortInput);

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();

    expect(router.currentRoute().location.pathname).toBe('/search');
    expect(router.currentRoute().query.q).toBe('sea router');
    expect(router.currentRoute().query.sort).toBe('newest');

    router.dispose();
  });

  it('handles POST <Form /> action, exposes useIsSubmitting/useActionData, resets form, and auto-revalidates loader', async () => {
    let items = ['Alpha', 'Beta'];
    let loaderRuns = 0;

    const routes: RouteDefinition[] = [
      {
        path: '/items',
        loader: async () => {
          loaderRuns++;
          return [...items];
        },
        component: () => document.createElement('div'),
      },
    ];

    const router = createRouter({
      routes,
      history: createMemoryHistory('/items'),
      interceptLinks: false,
      setAsActive: true,
    });
    await router.isReady();
    expect(loaderRuns).toBe(1);
    expect(useLoaderData<string[]>()).toEqual(['Alpha', 'Beta']);

    const submittingStates: boolean[] = [];
    effect(() => {
      submittingStates.push(useIsSubmitting());
    });

    const nameInput = document.createElement('input');
    nameInput.name = 'title';
    nameInput.value = 'Gamma';

    const form = Form({
      action: '/items',
      method: 'post',
      resetOnSuccess: true,
      onAction: async ({ formData }) => {
        const title = String(formData.get('title') ?? '');
        items.push(title);
        return { added: title, ok: true };
      },
    });
    form.appendChild(nameInput);

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    // Wait for async action + revalidation
    await new Promise((r) => setTimeout(r, 20));
    flushSync();

    expect(submittingStates).toContain(true);
    expect(useIsSubmitting()).toBe(false);
    expect(useActionData<{ added: string; ok: boolean }>()).toEqual({ added: 'Gamma', ok: true });
    expect(loaderRuns).toBe(2);
    expect(useLoaderData<string[]>()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(nameInput.value).toBe(''); // resetOnSuccess restored default empty value

    // Programmatic useSubmit() with FormData
    const submitFn = useSubmit();
    const fd = new FormData();
    fd.set('title', 'Delta');
    await submitFn(fd, {
      action: '/items',
      method: 'POST',
      onAction: async ({ formData }) => {
        const title = String(formData.get('title') ?? '');
        items.push(title);
        return { added: title, ok: true };
      },
    });

    expect(loaderRuns).toBe(3);
    expect(useLoaderData<string[]>()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);

    router.dispose();
  });

  it('renders <Form /> via ssrForm() delegate and streams route documents via ReadableStream', async () => {
    const routes: RouteDefinition[] = [
      {
        path: '/notes',
        loader: async () => ({ notes: ['First note'] }),
        component: () => {
          const data = useLoaderData<{ notes: string[] }>();
          const formHtml = ssrForm(
            { action: '/notes', method: 'post', class: 'note-form' },
            { default: () => '<input name="body" /><button type="submit">Save</button>' }
          );
          return `<main><p>${data.notes[0]}</p>${formHtml}</main>` as unknown as HTMLElement;
        },
      },
    ];

    const resolved = await resolveRouteRequest({
      routes,
      url: '/notes',
    });

    const stream = renderRouteDocumentToReadableStream(resolved.router, {
      title: 'Notes Stream',
      clientScript: '/assets/app.js',
    });

    const html = await new Response(stream).text();
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<title>Notes Stream</title>');
    expect(html).toContain('__SEA_ROUTER_STATE__');
    expect(html).toContain('First note');
    expect(html).toContain('<form action="/notes" method="post" class="note-form">');
    expect(html).toContain('<button type="submit">Save</button>');

    // Verify resolveRouteRequest convenience stream helpers also work
    const resStreamHtml = await new Response(
      resolved.renderDocumentToStream({ title: 'Via Helper' })
    ).text();
    expect(resStreamHtml).toContain('<title>Via Helper</title>');

    resolved.dispose();
  });
});
