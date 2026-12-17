import type { StandardSchemaV1 } from '@sea-fr/forms';

export interface ContactInput {
  readonly name: string;
  readonly email: string;
  readonly topic: string;
  readonly message: string;
}

export const contactSchema: StandardSchemaV1<Record<string, unknown>, ContactInput> = {
  '~standard': {
    version: 1,
    vendor: 'sea-docs',
    validate(raw) {
      const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const issues: Array<{ message: string; path: string[] }> = [];

      const name = String(obj.name ?? '').trim();
      const email = String(obj.email ?? '').trim().toLowerCase();
      const topic = String(obj.topic ?? '').trim();
      const message = String(obj.message ?? '').trim();

      if (name.length < 2) {
        issues.push({ message: 'Name must be at least 2 characters.', path: ['name'] });
      }
      if (!email.includes('@') || !email.includes('.')) {
        issues.push({ message: 'Valid email is required.', path: ['email'] });
      }
      if (!topic) {
        issues.push({ message: 'Select an inquiry topic.', path: ['topic'] });
      }
      if (message.length < 10) {
        issues.push({ message: 'Message must be at least 10 characters.', path: ['message'] });
      }

      if (issues.length > 0) return { issues };
      return { value: { name, email, topic, message } };
    },
  },
};
