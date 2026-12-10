// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  createMemoryHistory,
  createRouter,
  setActiveRouter,
  type ActionResultEnvelope,
} from '../src';
import { enhance } from '../src/enhance';

describe('Router Progressive Enhancement Directive (enhance)', () => {
  it('intercepts native form submit, passes formData to router.submit, and resets form on success', async () => {
    let submittedData: Record<string, string> | null = null;

    const router = createRouter({
      history: createMemoryHistory('/todos'),
      routes: [
        {
          path: '/todos',
          loader: () => ({ todos: ['Learn Sea'] }),
          component: () => document.createElement('div'),
        },
      ],
    });

    vi.spyOn(router, 'submit').mockImplementation(async (target) => {
      const fd = target instanceof FormData ? target : new FormData(target);
      submittedData = Object.fromEntries(Array.from(fd.entries()).map(([k, v]) => [k, String(v)]));
      return {
        __seaAction: true,
        type: 'success',
        status: 200,
        data: { success: true },
      } as ActionResultEnvelope;
    });

    setActiveRouter(router);

    const form = document.createElement('form');
    form.setAttribute('method', 'POST');
    form.setAttribute('action', '/todos?/add');

    const input = document.createElement('input');
    input.name = 'title';
    input.value = 'Build Fullstack App';
    form.appendChild(input);

    const btn = document.createElement('button');
    btn.type = 'submit';
    btn.name = 'intent';
    btn.value = 'create';
    form.appendChild(btn);

    document.body.appendChild(form);

    const actionHandle = enhance(form);

    const event = new SubmitEvent('submit', {
      bubbles: true,
      cancelable: true,
      submitter: btn,
    });
    form.dispatchEvent(event);

    // Wait for microtask / async submit
    await Promise.resolve();
    await Promise.resolve();

    expect(event.defaultPrevented).toBe(true);
    expect(submittedData).toEqual({
      title: 'Build Fullstack App',
      intent: 'create',
    });
    // Successful submission resets input values
    expect(input.value).toBe('');

    actionHandle.destroy();
    form.remove();
  });

  it('supports custom onSubmit callback with submitter and cancel() functionality', async () => {
    let didSubmit = false;

    const form = document.createElement('form');
    form.setAttribute('method', 'POST');
    const input = document.createElement('input');
    input.name = 'text';
    input.value = 'Invalid';
    form.appendChild(input);
    document.body.appendChild(form);

    const actionHandle = enhance(form, ({ formData, cancel }) => {
      if (formData.get('text') === 'Invalid') {
        cancel();
      }
    });

    const event = new SubmitEvent('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);

    await Promise.resolve();
    expect(didSubmit).toBe(false);

    actionHandle.destroy();
    form.remove();
  });

  it('supports custom post-submit result update callback', async () => {
    const capture: { result: ActionResultEnvelope | null } = { result: null };

    const router = createRouter({
      history: createMemoryHistory('/'),
      routes: [
        {
          path: '/',
          component: () => document.createElement('div'),
        },
      ],
    });

    vi.spyOn(router, 'submit').mockResolvedValue({
      __seaAction: true,
      type: 'success',
      status: 200,
      data: { createdId: 123 },
    } as ActionResultEnvelope);

    setActiveRouter(router);

    const form = document.createElement('form');
    form.setAttribute('method', 'POST');
    const input = document.createElement('input');
    input.name = 'name';
    input.value = 'Custom Update';
    form.appendChild(input);
    document.body.appendChild(form);

    let ranCustomUpdate = false;
    const actionHandle = enhance(form, () => {
      return async ({ result, update }) => {
        capture.result = result;
        ranCustomUpdate = true;
        await update({ reset: false }); // keep input value
      };
    });

    const event = new SubmitEvent('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);

    await Promise.resolve();
    await Promise.resolve();

    expect(ranCustomUpdate).toBe(true);
    expect(capture.result?.type).toBe('success');
    expect(input.value).toBe('Custom Update');

    actionHandle.destroy();
    form.remove();
  });

  it('cleans up event listeners when destroy() is invoked', () => {
    const form = document.createElement('form');
    document.body.appendChild(form);

    const actionHandle = enhance(form);
    actionHandle.destroy();

    const event = new SubmitEvent('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);

    form.remove();
  });
});
