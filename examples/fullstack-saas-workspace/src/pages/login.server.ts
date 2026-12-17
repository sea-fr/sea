import { action, fail, redirect } from '@sea-fr/kit';
import { getSession, sanitizeRedirectPath, verifyPassword } from '@sea-fr/kit/auth';
import { loginSchema } from '../lib/schemas';
import { findUserByEmail } from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => ({
  locale: typeof locals.locale === 'string' ? locals.locale : 'en',
});

export const actions: Actions = {
  login: action(loginSchema, async (data, event) => {
    const user = await findUserByEmail(data.email);
    if (!user || !(await verifyPassword(data.password, user.passwordHash))) {
      return fail(401, { message: 'Invalid email or password.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      });
      session.flash('notice', `Signed in as ${user.email} (${user.role})`);
    }

    const next = sanitizeRedirectPath(event.url.searchParams.get('next'), '/workspace');
    throw redirect(303, next);
  }),
};
