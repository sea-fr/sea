import { action, fail, redirect } from '@sea-fr/kit';
import { getAuthUser, getSession, sanitizeRedirectPath } from '@sea-fr/kit/auth';
import { loginSchema, registerSchema } from '../lib/schemas';
import { authenticateUser, countUsers, registerUser } from '../lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

export const load = (async (event) => {
  if (getAuthUser(event)) {
    throw redirect(302, '/dashboard');
  }
  const userCount = await countUsers();
  return { userCount };
}) satisfies PageServerLoad;

export const actions: Actions = {
  login: action(loginSchema, async (data, event) => {
    const user = await authenticateUser(data.email, data.password);
    if (!user) {
      return fail(401, { message: 'Invalid email or password.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate(user);
      session.flash('notice', `Welcome back, ${user.name}`);
    }

    const next = sanitizeRedirectPath(event.url.searchParams.get('next'), '/dashboard');
    throw redirect(303, next);
  }),

  register: action(registerSchema, async (data, event) => {
    const created = await registerUser(data);
    if (!created) {
      return fail(409, { message: 'An account with this email already exists.' });
    }

    const session = getSession(event);
    if (session) {
      await session.regenerate(created);
      session.flash(
        'notice',
        created.role === 'admin'
          ? 'Created initial admin account.'
          : 'Account created and signed in.'
      );
    }

    throw redirect(303, '/dashboard');
  }),
};
