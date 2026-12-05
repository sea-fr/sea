import { describe, expect, it } from 'vitest';
import {
  action,
  createSeaHandler,
  fail,
  formDataToObject,
  formatIssueDotPath,
  formatIssuePath,
  isStandardSchema,
  redirect,
  validateAction,
  validateSchema,
  type ActionConfig,
  type Actions,
  type RequestEvent,
  type ServerManifest,
  type StandardSchemaV1,
} from '../src/index';

/**
 * Creates a mock Standard Schema v1 validator for testing.
 */
function createMockSchema<TInput, TOutput = TInput>(
  validator: (input: unknown) =>
    | { success: true; value: TOutput }
    | { success: false; issues: Array<{ message: string; path?: Array<PropertyKey | { key: PropertyKey }> }> },
  isAsync = false
): StandardSchemaV1<TInput, TOutput> {
  return {
    '~standard': {
      version: 1,
      vendor: 'mock-vendor',
      validate: (value: unknown) => {
        const res = validator(value);
        if (isAsync) {
          return Promise.resolve(
            res.success
              ? { value: res.value }
              : { issues: res.issues }
          );
        }
        return res.success ? { value: res.value } : { issues: res.issues };
      },
    },
  };
}

describe('Standard Schema Validation in SeaKit', () => {
  describe('isStandardSchema', () => {
    it('accurately identifies Standard Schema v1 implementations', () => {
      const validSchema = createMockSchema((v) => ({ success: true, value: v }));
      expect(isStandardSchema(validSchema)).toBe(true);

      expect(isStandardSchema(null)).toBe(false);
      expect(isStandardSchema(undefined)).toBe(false);
      expect(isStandardSchema('string')).toBe(false);
      expect(isStandardSchema({})).toBe(false);
      expect(isStandardSchema({ '~standard': null })).toBe(false);
      expect(isStandardSchema({ '~standard': { version: 2, validate: () => {} } })).toBe(false);
      expect(isStandardSchema({ '~standard': { version: 1 } })).toBe(false);
    });
  });

  describe('formDataToObject & security', () => {
    it('parses flat keys and multi-value arrays', () => {
      const fd = new FormData();
      fd.append('title', 'Introduction to Sea');
      fd.append('tag', 'framework');
      fd.append('tag', 'reactive');
      fd.append('tags[]', 'typescript');

      const parsed = formDataToObject<{ title: string; tag: string[]; tags: string[] }>(fd);
      expect(parsed.title).toBe('Introduction to Sea');
      expect(parsed.tag).toEqual(['framework', 'reactive']);
      expect(parsed.tags).toEqual(['typescript']);
    });

    it('parses deep dot and bracket notation paths with array indices', () => {
      const fd = new FormData();
      fd.append('user.name', 'Budi Santoso');
      fd.append('user[address][city]', 'Bandung');
      fd.append('user[address][postalCode]', '40115');
      fd.append('items[0].title', 'Item 1');
      fd.append('items[0][qty]', '2');
      fd.append('items[1].title', 'Item 2');
      fd.append('items[1][qty]', '5');

      const parsed = formDataToObject<any>(fd);
      expect(parsed.user.name).toBe('Budi Santoso');
      expect(parsed.user.address.city).toBe('Bandung');
      expect(parsed.user.address.postalCode).toBe('40115');
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items[0]).toEqual({ title: 'Item 1', qty: '2' });
      expect(parsed.items[1]).toEqual({ title: 'Item 2', qty: '5' });
    });

    it('sanitizes empty string to undefined when emptyStringToUndefined is true', () => {
      const fd = new FormData();
      fd.append('requiredField', 'present');
      fd.append('optionalBio', '');
      fd.append('user.nickname', '');

      const defaultParsed = formDataToObject<any>(fd, { emptyStringToUndefined: false });
      expect(defaultParsed.optionalBio).toBe('');
      expect(defaultParsed.user.nickname).toBe('');

      const sanitizedParsed = formDataToObject<any>(fd, { emptyStringToUndefined: true });
      expect(sanitizedParsed.requiredField).toBe('present');
      expect(sanitizedParsed.optionalBio).toBeUndefined();
      expect(sanitizedParsed.user.nickname).toBeUndefined();
    });

    it('prevents prototype pollution attacks', () => {
      const fd = new FormData();
      fd.append('__proto__.polluted', 'yes');
      fd.append('constructor.prototype.injected', 'yes');
      fd.append('prototype.hacked', 'yes');
      fd.append('safeField', 'safe');

      const parsed = formDataToObject<any>(fd);
      expect(parsed.safeField).toBe('safe');
      expect((Object.prototype as any).polluted).toBeUndefined();
      expect((Object.prototype as any).injected).toBeUndefined();
      expect((Object.prototype as any).hacked).toBeUndefined();
    });
  });

  describe('formatIssuePath & formatIssueDotPath', () => {
    it('formats paths with dot and bracket notations', () => {
      expect(formatIssuePath(['user', 'profile', 'name'])).toBe('user.profile.name');
      expect(formatIssuePath(['items', 0, 'title'])).toBe('items[0].title');
      expect(formatIssuePath(['items', { key: 1 }, { key: 'qty' }])).toBe('items[1].qty');
      expect(formatIssuePath([0, 'name'])).toBe('[0].name');
      expect(formatIssuePath([])).toBe('');
      expect(formatIssuePath(undefined)).toBe('');

      expect(formatIssueDotPath(['items', 0, 'title'])).toBe('items.0.title');
      expect(formatIssueDotPath(['user', { key: 'address' }, 'zip'])).toBe('user.address.zip');
    });
  });

  describe('validateSchema and validateAction', () => {
    interface SignupInput {
      username: string;
      email: string;
      age: number;
    }

    const signupSchema = createMockSchema<SignupInput>((input) => {
      const data = (input ?? {}) as Record<string, any>;
      const issues: Array<{ message: string; path?: PropertyKey[] }> = [];

      if (!data.username || typeof data.username !== 'string' || data.username.length < 3) {
        issues.push({ message: 'Username minimal 3 karakter', path: ['username'] });
      }
      if (!data.email || !String(data.email).includes('@')) {
        issues.push({ message: 'Email tidak valid', path: ['email'] });
      }
      const numAge = Number(data.age);
      if (isNaN(numAge) || numAge < 18) {
        issues.push({ message: 'Usia minimal 18 tahun', path: ['age'] });
      }

      if (issues.length > 0) {
        return { success: false, issues };
      }
      return {
        success: true,
        value: {
          username: String(data.username),
          email: String(data.email),
          age: numAge,
        },
      };
    });

    it('returns success: true and transformed data for valid inputs', async () => {
      const req = new Request('http://localhost/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          username: 'johndoe',
          email: 'john@example.com',
          age: '25',
        }),
      });

      const result = await validateAction(req, signupSchema);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          username: 'johndoe',
          email: 'john@example.com',
          age: 25,
        });
        expect(result.failure).toBeUndefined();
      }
    });

    it('returns success: false with formatted errors, fieldErrors, issues, and ActionFailure on invalid inputs', async () => {
      const fd = new FormData();
      fd.append('username', 'jo');
      fd.append('email', 'not-an-email');
      fd.append('age', '15');

      const req = new Request('http://localhost/signup', {
        method: 'POST',
        body: fd,
      });

      const result = await validateAction(req, signupSchema, {
        failureStatus: 422,
        errorMessage: 'Pendaftaran gagal diverifikasi',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.message).toBe('Pendaftaran gagal diverifikasi');
        expect(result.errors.username).toBe('Username minimal 3 karakter');
        expect(result.errors.email).toBe('Email tidak valid');
        expect(result.errors.age).toBe('Usia minimal 18 tahun');
        expect(result.fieldErrors.username).toEqual(['Username minimal 3 karakter']);
        expect(result.values.username).toBe('jo');
        expect(result.failure.status).toBe(422);
        expect(result.failure.data.message).toBe('Pendaftaran gagal diverifikasi');
        expect(result.failure.data.errors.username).toBe('Username minimal 3 karakter');
      }
    });

    it('supports asynchronous Standard Schemas', async () => {
      const asyncSchema = createMockSchema<{ code: string }>(
        (input) => {
          const val = (input as any)?.code;
          if (val === 'VALID123') {
            return { success: true, value: { code: val } };
          }
          return {
            success: false,
            issues: [{ message: 'Kode kupon kedaluwarsa', path: ['code'] }],
          };
        },
        true // isAsync
      );

      const resFail = await validateSchema({ code: 'EXPIRED' }, asyncSchema);
      expect(resFail.success).toBe(false);
      if (!resFail.success) {
        expect(resFail.errors.code).toBe('Kode kupon kedaluwarsa');
      }

      const resOk = await validateSchema({ code: 'VALID123' }, asyncSchema);
      expect(resOk.success).toBe(true);
      if (resOk.success) {
        expect(resOk.data.code).toBe('VALID123');
      }
    });
  });

  describe('higher-order action() wrapper', () => {
    interface TaskInput {
      title: string;
      priority?: string;
    }

    const taskSchema = createMockSchema<TaskInput>((input) => {
      const data = (input ?? {}) as any;
      if (!data.title || data.title.trim() === '') {
        return {
          success: false,
          issues: [{ message: 'Judul tugas wajib diisi', path: ['title'] }],
        };
      }
      return {
        success: true,
        value: {
          title: data.title.trim(),
          priority: data.priority ?? 'medium',
        },
      };
    });

    it('halts and returns ActionFailure without calling handler when invalid', async () => {
      let handlerCalled = false;

      const submitTask = action(taskSchema, async (data, event) => {
        handlerCalled = true;
        return { created: true, task: data };
      });

      const fd = new FormData();
      fd.append('title', '');

      const req = new Request('http://localhost/tasks', {
        method: 'POST',
        body: fd,
      });

      const fakeEvent = {
        request: req,
        url: new URL(req.url),
      } as unknown as RequestEvent;

      const actionOutput = await submitTask(fakeEvent);
      expect(handlerCalled).toBe(false);
      expect(typeof actionOutput).toBe('object');
      expect((actionOutput as any).status).toBe(400);
      expect((actionOutput as any).data.errors.title).toBe('Judul tugas wajib diisi');
    });

    it('calls handler with validated data and event on success', async () => {
      let receivedEvent: RequestEvent | undefined;

      const submitTask = action(taskSchema, async (data, event) => {
        receivedEvent = event;
        return { id: 'task-101', title: data.title, priority: data.priority };
      });

      const fd = new FormData();
      fd.append('title', 'Deploy to Sea Cloud');
      fd.append('priority', 'high');

      const req = new Request('http://localhost/tasks', {
        method: 'POST',
        body: fd,
      });

      const fakeEvent = {
        request: req,
        url: new URL(req.url),
      } as unknown as RequestEvent;

      const actionOutput = await submitTask(fakeEvent);
      expect(receivedEvent).toBe(fakeEvent);
      expect(actionOutput).toEqual({
        id: 'task-101',
        title: 'Deploy to Sea Cloud',
        priority: 'high',
      });
    });

    it('supports config object syntax with custom status and emptyStringToUndefined', async () => {
      const submitWithConfig = action(
        {
          schema: taskSchema,
          failureStatus: 422,
          errorMessage: 'Validasi form tugas gagal',
        },
        async (data) => ({ saved: true, task: data })
      );

      const fd = new FormData();
      fd.append('title', '');

      const req = new Request('http://localhost/tasks', {
        method: 'POST',
        body: fd,
      });

      const fakeEvent = {
        request: req,
        url: new URL(req.url),
      } as unknown as RequestEvent;

      const actionOutput = await submitWithConfig(fakeEvent);
      expect((actionOutput as any).status).toBe(422);
      expect((actionOutput as any).data.message).toBe('Validasi form tugas gagal');
    });
  });

  describe('Full-stack SeaKit Handler Integration', () => {
    const contactSchema = createMockSchema<{ name: string; email: string }>((input) => {
      const data = (input ?? {}) as any;
      const issues: Array<{ message: string; path?: PropertyKey[] }> = [];
      if (!data.name) issues.push({ message: 'Nama harus diisi', path: ['name'] });
      if (!data.email) issues.push({ message: 'Email harus diisi', path: ['email'] });
      if (issues.length > 0) return { success: false, issues };
      return { success: true, value: { name: data.name, email: data.email } };
    });

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'contact',
          fullPath: '/contact',
          segments: [{ raw: 'contact', kind: 'static' }],
          score: 100,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'contact_page',
            component: () => '<form method="POST"><input name="name" /></form>' as unknown as Node,
          },
          loadServer: async () => ({
            actions: {
              default: action(contactSchema, async (data) => {
                return { success: true, contact: data };
              }),
            } satisfies Actions,
          }),
        },
      ],
      endpoints: [],
    };

    it('handles JSON fetch action failure with 400 envelope', async () => {
      const handler = createSeaHandler(manifest, { csrfCheckOrigin: false });

      const fd = new FormData();
      fd.append('name', ''); // missing name & email

      const res = await handler(
        new Request('http://localhost/contact', {
          method: 'POST',
          headers: {
            accept: 'application/json',
          },
          body: fd,
        })
      );

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.__seaAction).toBe(true);
      expect(json.type).toBe('failure');
      expect(json.status).toBe(400);
      expect(json.data.errors.name).toBe('Nama harus diisi');
      expect(json.data.errors.email).toBe('Email harus diisi');
      expect(json.data.values.name).toBe('');
    });

    it('handles JSON fetch action success with 200 envelope', async () => {
      const handler = createSeaHandler(manifest, { csrfCheckOrigin: false });

      const fd = new FormData();
      fd.append('name', 'Dewi Sartika');
      fd.append('email', 'dewi@example.org');

      const res = await handler(
        new Request('http://localhost/contact', {
          method: 'POST',
          headers: {
            accept: 'application/json',
          },
          body: fd,
        })
      );

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.__seaAction).toBe(true);
      expect(json.type).toBe('success');
      expect(json.status).toBe(200);
      expect(json.data).toEqual({
        success: true,
        contact: {
          name: 'Dewi Sartika',
          email: 'dewi@example.org',
        },
      });
    });

    it('handles traditional HTML form submission failure by rendering page with 400 status', async () => {
      const handler = createSeaHandler(manifest, { csrfCheckOrigin: false });

      const fd = new FormData();
      fd.append('name', ''); // triggers failure

      const res = await handler(
        new Request('http://localhost/contact', {
          method: 'POST',
          headers: {
            accept: 'text/html',
          },
          body: fd,
        })
      );

      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toContain('<form');
    });
  });
});
