import { fail } from '@sea-fr/server/kit';
import type { Actions, PageServerLoad } from './$types';

const notes: string[] = ['Welcome to Sea Fullstack'];

export const load = (async () => {
  return {
    notes: [...notes],
  };
}) satisfies PageServerLoad;

export const actions: Actions = {
  add: async ({ request }) => {
    const form = await request.formData();
    const text = String(form.get('note') ?? '').trim();
    if (!text) {
      return fail(400, { message: 'Please enter a short note.' });
    }
    notes.unshift(text);
    return { added: text };
  },
};
