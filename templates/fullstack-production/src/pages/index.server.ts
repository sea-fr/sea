import { action } from '@sea-fr/kit';
import { projectSchema } from '../lib/schemas';
import { insertProject, listProjects } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const isr = {
  expiration: 60,
  tags: ['projects:public'],
  allowQuery: ['lang'],
  varyHeaders: ['accept-language'],
};

export const load = (async ({ depends, locals }) => {
  depends('projects:public');
  const projects = await listProjects();
  return {
    locale: typeof locals.locale === 'string' ? locals.locale : 'en',
    projects,
  };
}) satisfies PageServerLoad;

export const actions: Actions = {
  create: action(projectSchema, async (data, event) => {
    const created = await insertProject(data);
    await event.invalidate('projects:public');
    return { created };
  }),
};
