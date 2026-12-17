import { action } from '@sea-fr/kit';
import { projectSchema } from '../lib/schemas';
import { insertProject, listProjects } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const isr = {
  expiration: 60,
  tags: ['workspace:catalog'],
  allowQuery: ['lang'],
  varyHeaders: ['accept-language'],
};

export const load: PageServerLoad = async ({ depends, locals }) => {
  depends('workspace:catalog');
  const projects = await listProjects();
  return {
    locale: typeof locals.locale === 'string' ? locals.locale : 'en',
    projects,
  };
};

export const actions: Actions = {
  create: action(projectSchema, async (data, event) => {
    const created = await insertProject(data);
    await event.invalidate('workspace:catalog');
    return { created };
  }),
};
