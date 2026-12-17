import { sequence, type Handle } from '@sea-fr/kit';
import { createAuthHandle } from '@sea-fr/kit/auth';
import { createI18nHandle } from '@sea-fr/i18n';
import { APP_LOCALES, messages } from './lib/i18n';

const i18nHandle = createI18nHandle({
  locales: APP_LOCALES,
  defaultLocale: 'en',
  messages,
  routingStrategy: 'no-prefix',
  detection: {
    order: ['query', 'cookie', 'header'],
    queryParam: 'lang',
    cookieName: 'sea_locale',
  },
});

const authHandle = createAuthHandle({
  secret: process.env.SESSION_SECRET || 'sea-example-saas-dev-secret-rotate-in-prod',
  mode: 'encrypted',
  cookie: {
    name: 'sea_saas_sid',
    httpOnly: true,
    sameSite: 'lax',
  },
});

const securityHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('x-frame-options', 'SAMEORIGIN');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handle = sequence(i18nHandle, authHandle, securityHeaders);
