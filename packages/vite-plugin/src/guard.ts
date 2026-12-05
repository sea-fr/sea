import {
  VIRTUAL_ENV_DYNAMIC_PRIVATE,
  VIRTUAL_ENV_STATIC_PRIVATE,
  RESOLVED_ENV_DYNAMIC_PRIVATE,
  RESOLVED_ENV_STATIC_PRIVATE,
} from './env.ts';

export const VIRTUAL_SERVER_MANIFEST_ID = 'virtual:sea-server-manifest';
export const RESOLVED_VIRTUAL_SERVER_MANIFEST_ID = '\0virtual:sea-server-manifest';

const SERVER_ONLY_FILE_RE =
  /(?:^|\/|\\)(?:hooks\.server|[^/\\]+\.server)(?:\.(?:[cm]?[jt]s))?$/i;
const SERVER_ONLY_DIR_RE = /(?:^|\/|\\)(?:\$lib|src\/lib)\/server(?:\/|\\|$)/i;

export function isServerOnlySpecifier(specifier: string): boolean {
  const clean = specifier.split('?')[0] ?? specifier;
  if (
    clean === VIRTUAL_ENV_STATIC_PRIVATE ||
    clean === '@sea-fr/env/static/private' ||
    clean === RESOLVED_ENV_STATIC_PRIVATE ||
    clean === VIRTUAL_ENV_DYNAMIC_PRIVATE ||
    clean === '@sea-fr/env/dynamic/private' ||
    clean === RESOLVED_ENV_DYNAMIC_PRIVATE ||
    clean === VIRTUAL_SERVER_MANIFEST_ID ||
    clean === RESOLVED_VIRTUAL_SERVER_MANIFEST_ID
  ) {
    return true;
  }
  if (clean.startsWith('$lib/server/') || clean === '$lib/server') {
    return true;
  }
  if (SERVER_ONLY_FILE_RE.test(clean) || SERVER_ONLY_DIR_RE.test(clean)) {
    return true;
  }
  return false;
}

export function createClientBoundaryError(
  specifier: string,
  importer?: string
): Error {
  const clean = specifier.split('?')[0] ?? specifier;
  const fromPart = importer ? ` (imported from "${importer}")` : '';
  return new Error(
    `[vite-plugin-sea] Security boundary violation: Server-only module "${clean}" cannot be imported into client-side code${fromPart}. Use a paired .server.ts loader, API route, or @sea/env/*/public instead.`
  );
}
