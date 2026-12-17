import { count, eq } from 'drizzle-orm';
import {
  createAuthHandle,
  generateSecureToken,
  hashPassword,
  verifyPassword,
} from '@sea-fr/kit/auth';
import { db, ensureSchema } from '../../db';
import { users } from '../../db/schema';

const SESSION_SECRET = process.env.SESSION_SECRET || generateSecureToken(32);

export const authHandle = createAuthHandle({
  secret: SESSION_SECRET,
  mode: 'encrypted',
  cookie: {
    name: 'sea_auth_sid',
    httpOnly: true,
    sameSite: 'lax',
  },
});

export interface PublicUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
}

export async function countUsers(): Promise<number> {
  await ensureSchema();
  const [row] = await db.select({ total: count() }).from(users);
  return row?.total ?? 0;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<PublicUser | null> {
  await ensureSchema();
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existing.length > 0) {
    return null;
  }

  const total = await countUsers();
  const role = total === 0 ? 'admin' : 'member';
  const id = `usr_${generateSecureToken(12)}`;
  const passwordHash = await hashPassword(input.password);

  await db.insert(users).values({
    id,
    email: normalizedEmail,
    name: input.name.trim(),
    role,
    passwordHash,
    createdAt: new Date(),
  });

  return {
    id,
    email: normalizedEmail,
    name: input.name.trim(),
    role,
  };
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<PublicUser | null> {
  await ensureSchema();
  const normalizedEmail = email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}
