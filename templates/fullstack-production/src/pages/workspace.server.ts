import { redirect } from '@sea-fr/kit';
import { getSession, requireRole } from '@sea-fr/kit/auth';
import { listProjects } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  const { user } = requireRole(event, ['admin', 'member'], { redirectTo: '/login' });
  const session = getSession(event);
  const notice = session?.consumeFlash<string>('notice') ?? null;
  const projects = await listProjects();
  return { user, notice, projects };
}) satisfies PageServerLoad;

export const actions: Actions = {
  logout: async (event) => {
    const session = getSession(event);
    await session?.destroy();
    throw redirect(303, '/');
  },
};
