import type { PageServerLoad } from './$types';

export const prerender = true;

export const load: PageServerLoad = async ({ locals }) => ({
  locale: typeof locals.locale === 'string' ? locals.locale : 'en',
  chapters: [
    { id: 'conventions', title: 'File Routing Conventions' },
    { id: 'loaders', title: 'Loaders and Server Actions' },
    { id: 'ssg', title: 'Static Site Pre-rendering' },
  ],
});
