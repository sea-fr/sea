import { createI18n, type LocaleCode } from '@sea-fr/i18n';

export const APP_LOCALES = ['en', 'id'] as const;
const USD_TO_IDR = 16_000;

export const messages = {
  en: {
    brand: 'Sea Workspace',
    nav: {
      catalog: 'Public Catalog',
      workspace: 'Admin Workspace',
      login: 'Sign In',
    },
    hero: {
      badge: '@sea-fr/kit + @sea-fr/forms + @sea-fr/i18n + SQLite',
      title: 'SaaS Workspace & Invoice Ledger',
      subtitle:
        'Fullstack Sea architecture with encrypted cookie sessions, CSRF protection, Standard Schema forms, bilingual EN/ID UI, ISR tag invalidation, and SQLite persistence.',
    },
    form: {
      heading: 'Submit Project Proposal',
      title: 'Project Title',
      titlePlaceholder: 'e.g. Multi-Region Checkout Rollout',
      client: 'Client Organization',
      clientPlaceholder: 'e.g. Nusantara Retail Group',
      budget: 'Budget (USD)',
      submit: 'Create Project',
      saving: 'Saving...',
    },
    catalog: {
      count: {
        one: '{count} project persisted in SQLite',
        other: '{count} projects persisted in SQLite',
      },
      empty: 'No projects yet.',
    },
    invoice: {
      heading: 'Issue Invoice',
      project: 'Project',
      summary: 'Line Item Summary',
      amount: 'Amount (USD)',
      issue: 'Issue Invoice',
      statusPaid: 'Paid',
      statusOpen: 'Open',
      markPaid: 'Mark Paid',
    },
    auth: {
      title: 'Operator Sign In',
      hint: 'Admin: admin@sea.dev / sea-prod-demo-123 · Member: member@sea.dev / sea-member-demo-123',
      email: 'Email',
      password: 'Password',
      submit: 'Sign In',
    },
  },
  id: {
    brand: 'Sea Workspace',
    nav: {
      catalog: 'Katalog Publik',
      workspace: 'Ruang Admin',
      login: 'Masuk',
    },
    hero: {
      badge: '@sea-fr/kit + @sea-fr/forms + @sea-fr/i18n + SQLite',
      title: 'Ruang Kerja SaaS & Buku Besar Faktur',
      subtitle:
        'Arsitektur fullstack Sea dengan sesi cookie terenkripsi, proteksi CSRF, form Standard Schema, UI dwibahasa EN/ID, invalidasi tag ISR, dan database SQLite.',
    },
    form: {
      heading: 'Ajukan Proposal Proyek',
      title: 'Judul Proyek',
      titlePlaceholder: 'mis. Peluncuran Checkout Multi-Region',
      client: 'Nama Klien',
      clientPlaceholder: 'mis. Nusantara Retail Group',
      budget: 'Anggaran (USD)',
      submit: 'Simpan Proyek',
      saving: 'Menyimpan...',
    },
    catalog: {
      count: {
        one: '{count} proyek tersimpan di SQLite',
        other: '{count} proyek tersimpan di SQLite',
      },
      empty: 'Belum ada proyek.',
    },
    invoice: {
      heading: 'Terbitkan Faktur',
      project: 'Proyek',
      summary: 'Deskripsi Tagihan',
      amount: 'Nominal (USD)',
      issue: 'Terbitkan Faktur',
      statusPaid: 'Lunas',
      statusOpen: 'Terbuka',
      markPaid: 'Tandai Lunas',
    },
    auth: {
      title: 'Masuk Operator',
      hint: 'Admin: admin@sea.dev / sea-prod-demo-123 · Member: member@sea.dev / sea-member-demo-123',
      email: 'Email',
      password: 'Kata Sandi',
      submit: 'Masuk',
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

export function formatLocalizedBudget(
  i18n: ReturnType<typeof createAppI18n>,
  amountUsd: number
): string {
  if (i18n.locale() === 'id') {
    return i18n.formatCurrency(amountUsd * USD_TO_IDR, 'IDR', {
      maximumFractionDigits: 0,
    });
  }
  return i18n.formatCurrency(amountUsd, 'USD');
}
