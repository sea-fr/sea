import { json } from '@sea-fr/kit';

export async function GET(): Promise<Response> {
  return json({ ok: true, auth: '@sea/kit/auth', orm: 'drizzle' });
}
