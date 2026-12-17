import { action } from '@sea-fr/kit';
import { contactSchema } from '../lib/schemas';
import { insertInquiry } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const prerender = true;

export const load: PageServerLoad = async ({ locals }) => ({
  locale: typeof locals.locale === 'string' ? locals.locale : 'en',
});

export const actions: Actions = {
  submit: action(contactSchema, async (data) => {
    const inquiry = await insertInquiry(data);
    return { ok: true, id: inquiry.id };
  }),
};
