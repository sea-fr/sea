import type { Handle } from '@sea-fr/kit';

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.startedAt = Date.now();
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  return response;
};
