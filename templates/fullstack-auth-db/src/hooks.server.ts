import { sequence, type Handle } from '@sea-fr/kit';
import { authHandle } from './lib/server/auth';

const attachHeaders: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handle = sequence(authHandle, attachHeaders);
