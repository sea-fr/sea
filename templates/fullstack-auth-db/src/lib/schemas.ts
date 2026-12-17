import type { StandardSchemaV1 } from '@sea-fr/forms';

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export interface RegisterInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

export interface ProjectInput {
  readonly name: string;
}

export const loginSchema: StandardSchemaV1<Record<string, unknown>, LoginInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const email = String(obj.email ?? '').trim().toLowerCase();
      const password = String(obj.password ?? '');

      if (!email.includes('@')) {
        issues.push({ message: 'Enter a valid email address.', path: ['email'] });
      }
      if (password.length < 8) {
        issues.push({ message: 'Password must be at least 8 characters.', path: ['password'] });
      }

      return issues.length > 0 ? { issues } : { value: { email, password } };
    },
  },
};

export const registerSchema: StandardSchemaV1<Record<string, unknown>, RegisterInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const name = String(obj.name ?? '').trim();
      const email = String(obj.email ?? '').trim().toLowerCase();
      const password = String(obj.password ?? '');

      if (name.length < 2) {
        issues.push({ message: 'Name must be at least 2 characters.', path: ['name'] });
      }
      if (!email.includes('@')) {
        issues.push({ message: 'Enter a valid email address.', path: ['email'] });
      }
      if (password.length < 8) {
        issues.push({ message: 'Password must be at least 8 characters.', path: ['password'] });
      }

      return issues.length > 0 ? { issues } : { value: { name, email, password } };
    },
  },
};

export const projectSchema: StandardSchemaV1<Record<string, unknown>, ProjectInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const name = String(obj.name ?? '').trim();
      if (name.length < 2) {
        return {
          issues: [{ message: 'Project name must be at least 2 characters.', path: ['name'] }],
        };
      }
      return { value: { name } };
    },
  },
};
