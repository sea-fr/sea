import { defineConfig } from '@sea-fr/kit';
import { adapterStatic } from '@sea-fr/kit/adapter-static';

export default defineConfig({
  kit: {
    adapter: adapterStatic({
      pages: 'dist/static',
      fallback: '404.html',
      precompress: true,
      sitemap: {
        hostname: 'https://docs.sea-example.dev',
        changefreq: 'weekly',
      },
      robots: {
        policy: [{ userAgent: '*', allow: '/' }],
        sitemap: true,
      },
    }),
    prerender: {
      enabled: true,
      crawl: true,
      entries: ['*', '/en', '/id', '/en/guides/routing', '/id/guides/routing', '/en/contact', '/id/contact'],
    },
    contentNegotiation: {
      enabled: true,
      defaultFormat: 'html',
      addVaryHeader: true,
    },
  },
});
