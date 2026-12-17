import type { StandardSchemaV1 } from '@sea-fr/forms';

export interface ProjectInput {
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export const projectSchema: StandardSchemaV1<Record<string, unknown>, ProjectInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-app',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const title = String(obj.title ?? '').trim();
      const client = String(obj.client ?? '').trim();
      const rawBudget = Number(obj.budgetUsd);

      if (title.length < 3) {
        issues.push({ message: 'Project title must be at least 3 characters.', path: ['title'] });
      }
      if (client.length < 2) {
        issues.push({ message: 'Client name is required.', path: ['client'] });
      }
      if (!Number.isFinite(rawBudget) || rawBudget < 100) {
        issues.push({ message: 'Budget must be at least $100 USD.', path: ['budgetUsd'] });
      }

      if (issues.length > 0) {
        return { issues };
      }

      return {
        value: {
          title,
          client,
          budgetUsd: Math.round(rawBudget),
        },
      };
    },
  },
};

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

      if (issues.length > 0) {
        return { issues };
      }

      return { value: { email, password } };
    },
  },
};
