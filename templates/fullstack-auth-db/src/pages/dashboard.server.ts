import { and, desc, eq } from 'drizzle-orm';
import { action, fail, redirect } from '@sea-fr/kit';
import { getSession, requireAuth, requireRole } from '@sea-fr/kit/auth';
import { db, ensureSchema } from '../db';
import { projects } from '../db/schema';
import { projectSchema } from '../lib/schemas';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  const { user } = requireAuth(event, { redirectTo: '/login' });
  await ensureSchema();
  const session = getSession(event);
  const notice = session?.consumeFlash<string>('notice') ?? null;

  const rows =
    user.role === 'admin'
      ? await db.select().from(projects).orderBy(desc(projects.id))
      : await db
          .select()
          .from(projects)
          .where(eq(projects.ownerId, user.id))
          .orderBy(desc(projects.id));

  return { user, notice, projects: rows };
}) satisfies PageServerLoad;

export const actions: Actions = {
  createProject: action(projectSchema, async (data, event) => {
    const { user } = requireRole(event, ['admin', 'member']);
    await ensureSchema();

    await db.insert(projects).values({
      name: data.name,
      ownerId: user.id,
      createdAt: new Date(),
    });
    return { created: data.name };
  }),

  deleteProject: async (event) => {
    const { user } = requireAuth(event);
    await ensureSchema();

    const form = await event.request.formData();
    const id = Number(form.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      return fail(400, { message: 'Valid project ID is required.' });
    }

    if (user.role === 'admin') {
      await db.delete(projects).where(eq(projects.id, id));
    } else {
      await db
        .delete(projects)
        .where(and(eq(projects.id, id), eq(projects.ownerId, user.id)));
    }
    return { deleted: id };
  },

  logout: async (event) => {
    const session = getSession(event);
    await session?.destroy();
    throw redirect(303, '/login');
  },
};
