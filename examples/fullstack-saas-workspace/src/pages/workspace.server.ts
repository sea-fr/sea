import { action, fail, redirect } from '@sea-fr/kit';
import { getSession, requireRole } from '@sea-fr/kit/auth';
import { invoiceSchema } from '../lib/schemas';
import {
  insertInvoice,
  listInvoices,
  listProjects,
  markInvoicePaid,
} from '../lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const { user } = requireRole(event, ['admin', 'member'], { redirectTo: '/login' });
  const session = getSession(event);
  const notice = session?.consumeFlash<string>('notice') ?? null;
  const [projects, invoices] = await Promise.all([listProjects(), listInvoices()]);
  return {
    locale: typeof event.locals.locale === 'string' ? event.locals.locale : 'en',
    user,
    notice,
    projects,
    invoices,
  };
};

export const actions: Actions = {
  issueInvoice: action(invoiceSchema, async (data, event) => {
    requireRole(event, 'admin');
    const created = await insertInvoice(data);
    const session = getSession(event);
    session?.flash('notice', `Issued invoice #${created.id} for ${created.projectTitle}`);
    return { created };
  }),
  markPaid: async (event) => {
    requireRole(event, 'admin');
    const formData = await event.request.formData();
    const invoiceId = Number(formData.get('invoiceId'));
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      return fail(400, { message: 'Valid invoiceId is required.' });
    }
    const updated = await markInvoicePaid(invoiceId);
    if (!updated) {
      return fail(404, { message: `Invoice #${invoiceId} not found.` });
    }
    return { paidId: invoiceId };
  },
  logout: async (event) => {
    const session = getSession(event);
    await session?.destroy();
    throw redirect(303, '/');
  },
};
