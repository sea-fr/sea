import { createI18n, type LocaleCode } from '@sea-fr/i18n';

export const APP_LOCALES = ['en', 'id'] as const;

export const messages = {
  en: {
    brand: 'Sea SSG Docs',
    nav: {
      overview: 'Overview',
      routing: 'Routing Guide',
      contact: 'Inquiry',
    },
    hero: {
      badge: 'Static Pre-rendering · adapter-static · Zero-VDOM',
      title: 'Multilingual Sea Documentation Portal',
      subtitle:
        'Fully pre-rendered HTML, precompressed .gz/.br assets, sitemap.xml, robots.txt, and Markdown content negotiation.',
    },
    guide: {
      title: 'Fullstack File-System Routing in Sea',
      description:
        'Sea combines filesystem conventions (src/pages/) with compile-time zero-virtual-DOM templates and typed .server.ts loaders.',
      step1: '1. Create a page file: src/pages/about.sea',
      step2: '2. Pair with a loader: src/pages/about.server.ts with load() & actions',
      step3: '3. Enable SSG by exporting const prerender = true',
    },
    form: {
      heading: 'Contact Maintainers & Developer Relations',
      name: 'Your Name',
      namePlaceholder: 'Ada Lovelace',
      email: 'Work Email',
      emailPlaceholder: 'ada@example.com',
      topic: 'Topic',
      topicAdoption: 'Production Adoption',
      topicArchitecture: 'Architecture Review',
      topicContribution: 'Contribution & RFC',
      message: 'Message',
      messagePlaceholder: 'Tell us about your project requirements...',
      submit: 'Send Inquiry',
      submitting: 'Submitting...',
      success: 'Inquiry submitted! Stored in SQLite ledger.',
    },
  },
  id: {
    brand: 'Dokumentasi Sea SSG',
    nav: {
      overview: 'Ringkasan',
      routing: 'Panduan Routing',
      contact: 'Kontak',
    },
    hero: {
      badge: 'Pre-rendering Statis · adapter-static · Tanpa Virtual DOM',
      title: 'Portal Dokumentasi Multibahasa Sea',
      subtitle:
        'HTML pre-rendered penuh, aset terkompresi .gz/.br, sitemap.xml, robots.txt, serta negosiasi format Markdown.',
    },
    guide: {
      title: 'Routing Berbasis Berkas Fullstack di Sea',
      description:
        'Sea menggabungkan konvensi direktori berkas (src/pages/) dengan templat tanpa virtual DOM dan loader terketik di .server.ts.',
      step1: '1. Buat berkas halaman: src/pages/about.sea',
      step2: '2. Gandengkan dengan loader: src/pages/about.server.ts berisi load() & actions',
      step3: '3. Aktifkan SSG dengan mengekspor const prerender = true',
    },
    form: {
      heading: 'Hubungi Tim Pemelihara & Developer Relations',
      name: 'Nama Lengkap',
      namePlaceholder: 'Ada Lovelace',
      email: 'Email Kerja',
      emailPlaceholder: 'ada@example.com',
      topic: 'Topik',
      topicAdoption: 'Adopsi di Lingkungan Produksi',
      topicArchitecture: 'Ulasan Arsitektur',
      topicContribution: 'Kontribusi & RFC',
      message: 'Pesan',
      messagePlaceholder: 'Ceritakan kebutuhan proyek Anda...',
      submit: 'Kirim Pertanyaan',
      submitting: 'Mengirim...',
      success: 'Pertanyaan terkirim! Tersimpan dalam database SQLite.',
    },
  },
} as const;

export function createDocsI18n(initialLocale: LocaleCode = 'en') {
  return createI18n({
    locales: APP_LOCALES,
    defaultLocale: 'en',
    fallbackLocale: 'en',
    initialLocale,
    messages,
    routingStrategy: 'no-prefix',
    detection: {
      order: ['query', 'cookie', 'header'],
      queryParam: 'lang',
      cookieName: 'sea_docs_locale',
    },
  });
}
