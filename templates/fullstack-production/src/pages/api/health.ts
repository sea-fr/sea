import { json, setCacheControlHeaders } from '@sea-fr/kit';
import { listProjects } from '../../lib/server/db';

export async function GET(): Promise<Response> {
  const projects = await listProjects();
  const res = json({ ok: true, stack: 'kit-forms-i18n-sqlite', projects: projects.length });
  setCacheControlHeaders(res.headers, { scope: 'public', maxAge: 15, sMaxAge: 60 });
  return res;
}
