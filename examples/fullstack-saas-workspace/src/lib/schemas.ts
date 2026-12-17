import type { StandardSchemaV1 } from '@sea-fr/forms';

export interface ProjectInput {
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
}

export interface InvoiceInput {
  readonly projectId: number;
  readonly summary: string;
  readonly amountUsd: number;
}

export interface LoginInput {
  readonly email: string;
  readonly password: string;
}

export const projectSchema: StandardSchemaV1<Record<string, unknown>, ProjectInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-example',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const title = String(obj.title ?? '').trim();
      const client = String(obj.client ?? '').trim();
      const budgetUsd = Number(obj.budgetUsd);

      if (title.length < 3) {
        issues.push({ message: 'Project title must be at least 3 characters.', path: ['title'] });
      }
      if (client.length < 2) {
        issues.push({ message: 'Client name must be at least 2 characters.', path: ['client'] });
      }
      if (!Number.isFinite(budgetUsd) || budgetUsd < 100) {
        issues.push({ message: 'Budget must be at least $100 USD.', path: ['budgetUsd'] });
      }

      if (issues.length > 0) return { issues };
      return {
        value: {
          title,
          client,
          budgetUsd: Math.round(budgetUsd),
        },
      };
    },
  },
};

export const invoiceSchema: StandardSchemaV1<Record<string, unknown>, InvoiceInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-example',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const projectId = Number(obj.projectId);
      const summary = String(obj.summary ?? '').trim();
      const amountUsd = Number(obj.amountUsd);

      if (!Number.isInteger(projectId) || projectId <= 0) {
        issues.push({ message: 'Select a valid project.', path: ['projectId'] });
      }
      if (summary.length < 3) {
        issues.push({ message: 'Invoice description must be at least 3 characters.', path: ['summary'] });
      }
      if (!Number.isFinite(amountUsd) || amountUsd < 50) {
        issues.push({ message: 'Invoice amount must be at least $50 USD.', path: ['amountUsd'] });
      }

      if (issues.length > 0) return { issues };
      return {
        value: {
          projectId,
          summary,
          amountUsd: Math.round(amountUsd),
        },
      };
    },
  },
};

export const loginSchema: StandardSchemaV1<Record<string, unknown>, LoginInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-example',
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

      if (issues.length > 0) return { issues };
      return { value: { email, password } };
    },
  },
};
