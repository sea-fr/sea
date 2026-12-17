import { computeWeakEtag, json, setCacheControlHeaders } from '@sea-fr/kit';
import { listInvoices, listProjects } from '../../lib/server/db';

export async function GET(): Promise<Response> {
  const [projects, invoices] = await Promise.all([listProjects(), listInvoices()]);
  const body = JSON.stringify({
    ok: true,
    database: 'sqlite',
    projects: projects.length,
    invoices: invoices.length,
  });
  const res = new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      etag: computeWeakEtag(body),
    },
  });
  setCacheControlHeaders(res.headers, {
    scope: 'public',
    maxAge: 15,
    sMaxAge: 60,
  });
  return res;
}
