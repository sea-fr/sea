import { json, validateAction } from '@sea-fr/kit';
import { requireAuth } from '@sea-fr/kit/auth';
import { projectSchema } from '../../lib/schemas';
import { insertProject, listProjects } from '../../lib/server/db';

export async function GET() {
  const items = await listProjects();
  return json({ items });
}

export async function POST(event: Parameters<typeof requireAuth>[0]) {
  requireAuth(event);
  const validated = await validateAction(event, projectSchema);
  if (!validated.success) {
    return json({ error: validated.message, errors: validated.errors }, { status: 400 });
  }
  const created = await insertProject(validated.data);
  await event.invalidate('projects:public');
  return json({ created }, { status: 201 });
}
