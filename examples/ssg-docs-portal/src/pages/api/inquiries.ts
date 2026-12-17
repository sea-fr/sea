import { json, validateAction } from '@sea-fr/kit';
import { contactSchema } from '../../lib/schemas';
import { insertInquiry, listInquiries } from '../../lib/server/db';
import type { RequestEvent } from '@sea-fr/kit';

export async function GET(): Promise<Response> {
  const items = await listInquiries();
  return json({ inquiries: items });
}

export async function POST(event: RequestEvent): Promise<Response> {
  const validated = await validateAction(event, contactSchema);
  if (!validated.success) {
    return json({ error: validated.message, errors: validated.errors }, { status: 400 });
  }
  const created = await insertInquiry(validated.data);
  return json({ created }, { status: 201 });
}
