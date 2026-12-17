import { createI18n, type LocaleCode } from '@sea-fr/i18n';

export const APP_LOCALES = ['en', 'id'] as const;

export const messages = {
  en: {
    brand: 'fullstack-production',
    nav: {
      home: 'Overview',
      workspace: 'Workspace',
      login: 'Sign In',
    },
    hero: {
      badge: 'SeaKit Auth · @sea/forms · @sea/i18n · SQLite',
      title: 'Production Project & Billing Hub',
      subtitle:
        'Fullstack SSR with AES-256-GCM cookie sessions, Standard Schema validation, EN/ID localization, and SQLite persistence.',
    },
    form: {
      heading: 'Register New Project',
      titleLabel: 'Project Title',
      titlePlaceholder: 'e.g. Storefront Edge Migration',
      clientLabel: 'Client Name',
      clientPlaceholder: 'e.g. Nusantara Retail',
      budgetLabel: 'Budget (USD)',
      submit: 'Save to SQLite',
      saving: 'Saving...',
    },
    stats: {
      count: {
        one: '{count} active project',
        other: '{count} active projects',
      },
      empty: 'No projects recorded yet.',
    },
  },
  id: {
    brand: 'fullstack-production',
    nav: {
      home: 'Ringkasan',
      workspace: 'Ruang Kerja',
      login: 'Masuk',
    },
    hero: {
      badge: 'SeaKit Auth · @sea/forms · @sea/i18n · SQLite',
      title: 'Pusat Proyek & Penagihan Produksi',
      subtitle:
        'SSR Fullstack dengan sesi cookie AES-256-GCM, validasi Standard Schema, lokalisasi EN/ID, dan database SQLite.',
    },
    form: {
      heading: 'Daftarkan Proyek Baru',
      titleLabel: 'Judul Proyek',
      titlePlaceholder: 'mis. Migrasi Edge Etalase',
      clientLabel: 'Nama Klien',
      clientPlaceholder: 'mis. Nusantara Retail',
      budgetLabel: 'Anggaran (USD)',
      submit: 'Simpan ke SQLite',
      saving: 'Menyimpan...',
    },
    stats: {
      count: {
        one: '{count} proyek aktif',
        other: '{count} proyek aktif',
      },
      empty: 'Belum ada proyek tersimpan.',
    },
  },
} as const;

export function createAppI18n(initialLocale: LocaleCode = 'en') {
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
      cookieName: 'sea_locale',
    },
  });
}
