import { describe, expect, it } from 'vitest';
import {
  action,
  fail,
  formDataToObject,
  formatIssueDotPath,
  formatIssuePath,
  isStandardSchema,
  validateAction,
  validateSchema,
  type StandardSchemaV1,
} from '../src/kit';

function createMockSchema<TInput, TOutput = TInput>(
  validator: (input: unknown) =>
    | { success: true; value: TOutput }
    | { success: false; issues: Array<{ message: string; path?: Array<PropertyKey | { key: PropertyKey }> }> }
): StandardSchemaV1<TInput, TOutput> {
  return {
    '~standard': {
      version: 1,
      vendor: 'sea-test',
      validate: (value: unknown) => {
        const res = validator(value);
        return res.success ? { value: res.value } : { issues: res.issues };
      },
    },
  };
}

describe('@sea/server/kit Standard Schema Validation', () => {
  it('exports all validation helpers and types from @sea/server/kit', () => {
    expect(typeof isStandardSchema).toBe('function');
    expect(typeof formDataToObject).toBe('function');
    expect(typeof formatIssuePath).toBe('function');
    expect(typeof formatIssueDotPath).toBe('function');
    expect(typeof validateSchema).toBe('function');
    expect(typeof validateAction).toBe('function');
    expect(typeof action).toBe('function');
  });

  it('validates nested objects and handles dot and bracket path aliases', async () => {
    const userProfileSchema = createMockSchema<{
      profile: {
        name: string;
      };
      skills: string[];
    }>((input) => {
      const data = (input ?? {}) as any;
      const issues: Array<{ message: string; path?: Array<PropertyKey | { key: PropertyKey }> }> = [];

      if (!data?.profile?.name) {
        issues.push({ message: 'Profile name is required', path: ['profile', 'name'] });
      }
      if (!Array.isArray(data?.skills) || data.skills.length === 0) {
        issues.push({ message: 'At least one skill is required', path: ['skills'] });
      } else if (!data.skills[0]) {
        issues.push({ message: 'Primary skill cannot be empty', path: ['skills', 0] });
      }

      if (issues.length > 0) return { success: false, issues };
      return { success: true, value: data };
    });

    const fd = new FormData();
    fd.append('profile.name', '');
    fd.append('skills[]', '');

    const req = new Request('http://localhost/test', {
      method: 'POST',
      body: fd,
    });

    const result = await validateAction(req, userProfileSchema, { emptyStringToUndefined: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors['profile.name']).toBe('Profile name is required');
      // Both canonical bracket notation skills[0] and dot notation skills.0 are populated
      expect(result.errors['skills[0]']).toBe('Primary skill cannot be empty');
      expect(result.errors['skills.0']).toBe('Primary skill cannot be empty');
      expect(result.fieldErrors['skills[0]']).toEqual(['Primary skill cannot be empty']);
      expect(result.fieldErrors['skills.0']).toEqual(['Primary skill cannot be empty']);
    }
  });

  it('allows action handler to return custom failures or responses', async () => {
    const simpleSchema = createMockSchema<{ pass: string }>((input) => {
      const data = (input ?? {}) as any;
      if (!data.pass) {
        return {
          success: false,
          issues: [{ message: 'Password is required', path: ['pass'] }],
        };
      }
      return { success: true, value: { pass: String(data.pass) } };
    });

    const customAction = action(simpleSchema, async (data) => {
      if (data.pass !== 'secret123') {
        return fail(401, { message: 'Incorrect credentials' });
      }
      return { authenticated: true };
    });

    const fdBad = new FormData();
    fdBad.append('pass', 'wrong');
    const outBad = await customAction({
      request: new Request('http://localhost', { method: 'POST', body: fdBad }),
      url: new URL('http://localhost'),
    } as any);

    expect((outBad as any).status).toBe(401);
    expect((outBad as any).data.message).toBe('Incorrect credentials');

    const fdGood = new FormData();
    fdGood.append('pass', 'secret123');
    const outGood = await customAction({
      request: new Request('http://localhost', { method: 'POST', body: fdGood }),
      url: new URL('http://localhost'),
    } as any);

    expect(outGood).toEqual({ authenticated: true });
  });
});
