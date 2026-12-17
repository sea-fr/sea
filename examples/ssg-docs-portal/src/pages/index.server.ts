import type { PageServerLoad } from './$types';

export const prerender = true;

export const load: PageServerLoad = async ({ locals }) => ({
  locale: typeof locals.locale === 'string' ? locals.locale : 'en',
  generatedAt: new Date().toISOString(),
  features: [
    {
      title: 'Compiler-First Zero-VDOM',
      description: 'Zero runtime virtual DOM diff overhead; reactive state compiles directly to native DOM mutations.',
    },
    {
      title: 'Full Static Pre-rendering',
      description: 'adapter-static generates pre-rendered HTML, sitemap.xml, robots.txt, and precompressed gzip/brotli bundles.',
    },
    {
      title: 'Markdown Content Negotiation',
      description: 'Supports transparent text/markdown and .md content representation for AI agents and CLI readers.',
    },
  ],
});
