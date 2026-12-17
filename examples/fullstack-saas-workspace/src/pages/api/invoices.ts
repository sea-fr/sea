import { json, validateAction } from '@sea-fr/kit';
import { requireAuth, requireRole } from '@sea-fr/kit/auth';
import { invoiceSchema } from '../../lib/schemas';
import { insertInvoice, listInvoices } from '../../lib/server/db';
import type { RequestEvent } from '@sea-fr/kit';

export async function GET(event: RequestEvent): Promise<Response> {
  requireAuth(event);
  const items = await listInvoices();
  return json({ items });
}

export async function POST(event: RequestEvent): Promise<Response> {
  requireRole(event, 'admin');
  const validated = await validateAction(event, invoiceSchema);
  if (!validated.success) {
    return json({ error: validated.message, errors: validated.errors }, { status: 400 });
  }
  const created = await insertInvoice(validated.data);
  return json({ created }, { status: 201 });
}
