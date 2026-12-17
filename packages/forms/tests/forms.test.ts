import { GlobalWindow } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effect, flushSync } from '@sea/reactivity';
import { action, fail, type RequestEvent } from '@sea/server/kit';
import {
  createMemoryHistory,
  createRouter,
  setActiveRouter,
  type ActionResultEnvelope,
} from '@sea/router';
import {
  createForm,
  formDataToValues,
  valuesToFormData,
  type StandardSchemaV1,
} from '@sea/forms';

function createSchema<TInput extends Record<string, unknown>, TOutput = TInput>(
  validator: (input: unknown) =>
    | { success: true; value: TOutput }
    | { success: false; issues: Array<{ message: string; path?: Array<PropertyKey | { key: PropertyKey }> }> }
    | Promise<
        | { success: true; value: TOutput }
        | { success: false; issues: Array<{ message: string; path?: Array<PropertyKey | { key: PropertyKey }> }> }
      >
): StandardSchemaV1<TInput, TOutput> {
  return {
    '~standard': {
      version: 1,
      vendor: 'zod-compat',
      validate: async (value: unknown) => {
        const res = await validator(value);
        return res.success ? { value: res.value } : { issues: res.issues };
      },
    },
  };
}

interface DomEnv {
  win: GlobalWindow;
  doc: Document;
  cleanup: () => void;
}

function setupDomEnv(): DomEnv {
  const win = new GlobalWindow({ url: 'https://example.test/signup' });
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevFormData = globalThis.FormData;

  globalThis.window = win as unknown as Window & typeof globalThis;
  globalThis.document = win.document as unknown as Document;
  globalThis.FormData = win.FormData as unknown as typeof FormData;

  return {
    win,
    doc: win.document as unknown as Document,
    cleanup: () => {
      globalThis.window = prevWin;
      globalThis.document = prevDoc;
      globalThis.FormData = prevFormData;
      win.close();
    },
  };
}

function flushAsync(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const NativeFormData = globalThis.FormData;

function makeMockRequestEvent(url: URL, formData: FormData): RequestEvent {
  const nativeFd = new NativeFormData();
  formData.forEach((value, key) => {
    nativeFd.append(key, value as string | Blob);
  });
  const req = new Request(url.href, { method: 'POST', body: nativeFd as unknown as BodyInit });
  return {
    request: req,
    url,
    params: {},
    route: { id: '/signup' },
    locals: {},
    cookies: {
      get: () => undefined,
      getAll: () => [],
      set: () => {},
      delete: () => {},
      serialize: () => '',
    },
    fetch: globalThis.fetch,
    getClientAddress: () => '127.0.0.1',
    isDataRequest: false,
    isSubRequest: false,
    setHeaders: () => {},
    depends: () => {},
    invalidate: async () => 0,
  };
}

describe('@sea/forms Zod / Standard Schema reactive form validation', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    setActiveRouter(null);
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  const signupSchema = createSchema<{ email: string; password: string; bio?: string }>((raw) => {
    const data = (raw ?? {}) as Record<string, unknown>;
    const issues: Array<{ message: string; path?: PropertyKey[] }> = [];

    const email = typeof data.email === 'string' ? data.email : '';
    const password = typeof data.password === 'string' ? data.password : '';
    const bio = data.bio;

    if (!email.includes('@')) {
      issues.push({ message: 'Valid email is required', path: ['email'] });
    }
    if (password.length < 8) {
      issues.push({ message: 'Password must be at least 8 characters', path: ['password'] });
    }
    if (bio !== undefined && typeof bio === 'string' && bio.length > 0 && bio.length < 5) {
      issues.push({ message: 'Bio must be at least 5 characters when provided', path: ['bio'] });
    }

    if (issues.length > 0) return { success: false, issues };
    return { success: true, value: { email, password, bio: typeof bio === 'string' ? bio : undefined } };
  });

  it('validates on blur (only blurred field) and clears errors immediately on input fix', async () => {
    const env = setupDomEnv();
    cleanups.push(env.cleanup);

    const form = createForm({
      schema: signupSchema,
      initialValues: { email: '', password: '' },
    });

    const formEl = env.doc.createElement('form');
    const emailInput = env.doc.createElement('input');
    emailInput.name = 'email';
    emailInput.value = '';
    const passwordInput = env.doc.createElement('input');
    passwordInput.name = 'password';
    passwordInput.value = '';

    formEl.appendChild(emailInput);
    formEl.appendChild(passwordInput);
    env.doc.body.appendChild(formEl);

    const actionHandle = form.enhance(formEl);
    cleanups.push(() => actionHandle.destroy?.());

    // Typing before blur should NOT trigger validation errors by default
    emailInput.value = 'invalid';
    emailInput.dispatchEvent(new env.win.Event('input', { bubbles: true }) as unknown as Event);
    await flushAsync();

    expect(form.getValue('email')).toBe('invalid');
    expect(form.getError('email')).toBeUndefined();
    expect(form.isTouched('email')).toBe(false);
    expect(form.isFieldDirty('email')).toBe(true);
    expect(form.isDirty()).toBe(true);

    // Blurring email validates ONLY email, leaving untouched password without error
    emailInput.dispatchEvent(new env.win.FocusEvent('blur') as unknown as Event);
    await flushAsync();

    expect(form.isTouched('email')).toBe(true);
    expect(form.getError('email')).toBe('Valid email is required');
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    expect(form.isTouched('password')).toBe(false);
    expect(form.getError('password')).toBeUndefined();
    expect(passwordInput.hasAttribute('aria-invalid')).toBe(false);

    // Once email has an error, typing a valid email revalidates and clears error immediately
    emailInput.value = 'ada@sea.dev';
    emailInput.dispatchEvent(new env.win.Event('input', { bubbles: true }) as unknown as Event);
    await flushAsync();

    expect(form.getError('email')).toBeUndefined();
    expect(emailInput.hasAttribute('aria-invalid')).toBe(false);
  });

  it('validates entire schema on submit, halts handler if invalid, and focuses first invalid control', async () => {
    const env = setupDomEnv();
    cleanups.push(env.cleanup);

    const onSubmitSpy = vi.fn();
    const form = createForm({
      schema: signupSchema,
      initialValues: { email: '', password: '' },
      onSubmit: onSubmitSpy,
    });

    const formEl = env.doc.createElement('form');
    const emailInput = env.doc.createElement('input');
    emailInput.name = 'email';
    emailInput.value = 'bad';
    const passwordInput = env.doc.createElement('input');
    passwordInput.name = 'password';
    passwordInput.value = '123';

    formEl.appendChild(emailInput);
    formEl.appendChild(passwordInput);
    env.doc.body.appendChild(formEl);

    const focusSpy = vi.spyOn(emailInput, 'focus');
    const actionHandle = form.enhance(formEl);
    cleanups.push(() => actionHandle.destroy?.());

    const submitEvt = new env.win.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event;
    formEl.dispatchEvent(submitEvt);
    await flushAsync();

    expect(submitEvt.defaultPrevented).toBe(true);
    expect(onSubmitSpy).not.toHaveBeenCalled();
    expect(form.submitCount()).toBe(1);
    expect(form.isSubmitted()).toBe(false);
    expect(form.getError('email')).toBe('Valid email is required');
    expect(form.getError('password')).toBe('Password must be at least 8 characters');
    expect(form.isTouched('email')).toBe(true);
    expect(form.isTouched('password')).toBe(true);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    // Fix inputs and submit successfully
    emailInput.value = 'ada@sea.dev';
    passwordInput.value = 'super-secure-123';
    const okResult = await form.submit(formEl);

    expect(okResult.ok).toBe(true);
    expect(onSubmitSpy).toHaveBeenCalledTimes(1);
    expect(onSubmitSpy.mock.calls[0]?.[0]).toEqual({
      email: 'ada@sea.dev',
      password: 'super-secure-123',
      bio: undefined,
    });
    expect(form.isSubmitted()).toBe(true);
    expect(form.isValid()).toBe(true);
  });

  it('supports nested paths, array dot/bracket aliases, root refine errors, async schemas, and emptyStringToUndefined', async () => {
    const complexSchema = createSchema<{
      user: { email: string };
      items: Array<{ title: string }>;
      password: string;
      confirmPassword: string;
      optionalNote?: string;
    }>(async (raw) => {
      await Promise.resolve();
      const data = (raw ?? {}) as {
        user?: { email?: string };
        items?: Array<{ title?: string }>;
        password?: string;
        confirmPassword?: string;
        optionalNote?: unknown;
      };
      const issues: Array<{ message: string; path?: PropertyKey[] }> = [];

      if (!data.user?.email?.includes('@')) {
        issues.push({ message: 'Nested email invalid', path: ['user', 'email'] });
      }
      if (!data.items?.[0]?.title) {
        issues.push({ message: 'First item title required', path: ['items', 0, 'title'] });
      }
      if (data.optionalNote !== undefined && data.optionalNote !== '') {
        if (String(data.optionalNote).length < 3) {
          issues.push({ message: 'Note too short', path: ['optionalNote'] });
        }
      } else if (data.optionalNote === '') {
        issues.push({ message: 'Empty string leaked instead of undefined', path: ['optionalNote'] });
      }
      if (data.password !== data.confirmPassword) {
        issues.push({ message: 'Passwords must match', path: [] });
      }

      if (issues.length > 0) return { success: false, issues };
      return {
        success: true,
        value: {
          user: { email: data.user!.email! },
          items: data.items!.map((it) => ({ title: it.title! })),
          password: data.password!,
          confirmPassword: data.confirmPassword!,
          optionalNote: data.optionalNote as string | undefined,
        },
      };
    });

    const form = createForm({
      schema: complexSchema,
      emptyStringToUndefined: true,
      initialValues: {
        user: { email: 'bad' },
        items: [{ title: '' }],
        password: 'secret',
        confirmPassword: 'different',
        optionalNote: '',
      },
    });

    const outcome = await form.validate();
    expect(outcome.valid).toBe(false);
    expect(form.getError('user.email')).toBe('Nested email invalid');
    // Both bracket & dot notation resolve transparently
    expect(form.getError('items[0].title')).toBe('First item title required');
    expect(form.getError('items.0.title')).toBe('First item title required');
    expect(form.field('items[0].title').error()).toBe('First item title required');
    expect(form.getError('optionalNote')).toBeUndefined();
    expect(form.formError()).toBe('Passwords must match');
    expect(form.isValid()).toBe(false);

    // Fix nested values and revalidate
    form.setValue('user.email', 'team@sea.dev');
    form.setValue('items[0].title', 'Ship @sea/forms');
    form.setValue('confirmPassword', 'secret');
    const okOutcome = await form.validate();
    expect(okOutcome.valid).toBe(true);
    expect(form.formError()).toBeUndefined();
    expect(form.isValid()).toBe(true);
  });

  it('provides reactive field() handle with ARIA attrs and field.input action', async () => {
    const env = setupDomEnv();
    cleanups.push(env.cleanup);

    const form = createForm({
      schema: signupSchema,
      initialValues: { email: '', password: 'validpassword' },
    });

    const emailField = form.field<string>('email');
    const observedErrors: Array<string | undefined> = [];
    const eff = effect(() => {
      observedErrors.push(emailField.error());
    });
    cleanups.push(() => eff());

    const inputEl = env.doc.createElement('input');
    const inputAction = emailField.input(inputEl, { errorId: 'custom-email-err' });
    cleanups.push(() => inputAction.destroy?.());

    expect(inputEl.getAttribute('name')).toBe('email');
    expect(emailField.attrs()['aria-invalid']).toBeUndefined();

    // Blur invalid empty input
    inputEl.dispatchEvent(new env.win.FocusEvent('blur') as unknown as Event);
    await flushAsync();
    flushSync();

    expect(emailField.invalid()).toBe(true);
    expect(emailField.touched()).toBe(true);
    expect(emailField.attrs()['aria-invalid']).toBe('true');
    expect(emailField.attrs()['aria-describedby']).toBe('email-error');
    expect(inputEl.getAttribute('aria-invalid')).toBe('true');
    expect(inputEl.getAttribute('aria-describedby')).toBe('custom-email-err');
    expect(observedErrors).toContain('Valid email is required');

    // Fix via DOM input
    inputEl.value = 'grace@sea.dev';
    inputEl.dispatchEvent(new env.win.Event('input', { bubbles: true }) as unknown as Event);
    await flushAsync();

    expect(emailField.value()).toBe('grace@sea.dev');
    expect(emailField.valid()).toBe(true);
    expect(inputEl.hasAttribute('aria-invalid')).toBe(false);

    emailField.reset();
    expect(emailField.value()).toBe('');
    expect(emailField.touched()).toBe(false);
    expect(emailField.dirty()).toBe(false);
  });

  it('integrates end-to-end with @sea/server/kit action() + fail() and maps server errors automatically per field', async () => {
    const env = setupDomEnv();
    cleanups.push(env.cleanup);

    const takenEmails = new Set(['taken@sea.dev']);

    const registerServerAction = action(signupSchema, async (data) => {
      if (takenEmails.has(data.email)) {
        return fail(409, {
          message: 'Registration rejected',
          errors: {
            email: 'Email address is already taken',
          },
          fieldErrors: {
            email: ['Email address is already taken'],
          },
          values: { email: data.email },
        });
      }
      return { created: true, email: data.email };
    });

    const form = createForm({
      schema: signupSchema,
      initialValues: { email: '', password: '' },
      resetOnSuccess: true,
      onAction: async ({ formData, url }) => {
        const result = await registerServerAction(makeMockRequestEvent(url, formData));
        if (result && typeof result === 'object' && 'status' in result && 'data' in result) {
          return {
            __seaAction: true,
            type: 'failure',
            status: (result as { status: number }).status,
            data: (result as { data: unknown }).data,
          } satisfies ActionResultEnvelope;
        }
        return {
          __seaAction: true,
          type: 'success',
          status: 200,
          data: result,
        } satisfies ActionResultEnvelope;
      },
    });

    const formEl = env.doc.createElement('form');
    formEl.setAttribute('action', '/signup');
    formEl.setAttribute('method', 'POST');

    const emailInput = env.doc.createElement('input');
    emailInput.name = 'email';
    emailInput.value = 'taken@sea.dev';

    const passwordInput = env.doc.createElement('input');
    passwordInput.name = 'password';
    passwordInput.value = 'strong-password-99';

    formEl.appendChild(emailInput);
    formEl.appendChild(passwordInput);
    env.doc.body.appendChild(formEl);

    const actionHandle = form.enhance(formEl);
    cleanups.push(() => actionHandle.destroy?.());

    // First submit: passes client validation, hits @sea/kit server action, gets 409 fail()
    const failedSubmit = await form.submit(formEl);
    expect(failedSubmit.ok).toBe(false);
    expect(failedSubmit.serverStatus).toBe(409);
    expect(form.getError('email')).toBe('Email address is already taken');
    expect(form.getFieldErrors('email')).toEqual(['Email address is already taken']);
    expect(emailInput.getAttribute('aria-invalid')).toBe('true');
    // Values preserved on failure
    expect(emailInput.value).toBe('taken@sea.dev');
    expect(form.isSubmitted()).toBe(false);

    // Second submit: change to available email, server succeeds & resetOnSuccess clears form
    emailInput.value = 'fresh@sea.dev';
    const okSubmit = await form.submit(formEl);
    expect(okSubmit.ok).toBe(true);
    expect(okSubmit.data).toEqual({ created: true, email: 'fresh@sea.dev' });
    expect(form.data()).toEqual({ created: true, email: 'fresh@sea.dev' });
    expect(form.isSubmitted()).toBe(true);
    expect(form.getError('email')).toBeUndefined();
    expect(emailInput.value).toBe('');
  });

  it('delegates to active @sea/router and syncs router.actionData() validation failures', async () => {
    const env = setupDomEnv();
    cleanups.push(env.cleanup);

    const router = createRouter({
      history: createMemoryHistory('/profile'),
      interceptLinks: false,
      routes: [
        {
          path: '/profile',
          component: () => env.doc.createElement('div'),
        },
      ],
    });
    setActiveRouter(router);
    cleanups.push(() => router.dispose());

    vi.spyOn(router, 'submit').mockImplementation(async () => {
      return {
        __seaAction: true,
        type: 'failure',
        status: 400,
        data: {
          errors: { 'user.email': 'Server rejected domain' },
          fieldErrors: { 'user.email': ['Server rejected domain'] },
        },
      } satisfies ActionResultEnvelope;
    });

    const form = createForm<{ user: { email: string } }>({
      initialValues: { user: { email: 'user@blocked.test' } },
    });

    const formEl = env.doc.createElement('form');
    const input = env.doc.createElement('input');
    input.name = 'user.email';
    input.value = 'user@blocked.test';
    formEl.appendChild(input);
    env.doc.body.appendChild(formEl);

    const handle = form.enhance(formEl);
    cleanups.push(() => handle.destroy?.());

    const res = await form.submit(formEl);
    expect(res.ok).toBe(false);
    expect(form.getError('user.email')).toBe('Server rejected domain');
    expect(input.getAttribute('aria-invalid')).toBe('true');

    // Direct FormData <-> nested object roundtrip check (prototype-pollution safe)
    const fd = valuesToFormData({
      user: { email: 'safe@sea.dev' },
      tags: ['zod', 'forms'],
    });
    const parsed = formDataToValues<{ user: { email: string }; tags: string[] }>(fd);
    expect(parsed).toEqual({
      user: { email: 'safe@sea.dev' },
      tags: ['zod', 'forms'],
    });

    // Prototype pollution path ignored safely
    fd.append('__proto__.polluted', 'yes');
    const safeObj = formDataToValues<Record<string, unknown>>(fd);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(safeObj.polluted).toBeUndefined();
  });
});
