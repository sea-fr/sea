import {
  error,
  redirect,
  type Handle,
  type RequestEvent,
} from '@sea/server/kit';

export interface SessionUser {
  readonly id: string;
  readonly email?: string;
  readonly name?: string;
  readonly role?: string;
  readonly roles?: readonly string[];
  readonly permissions?: readonly string[];
  readonly [key: string]: unknown;
}

export interface SessionPayload<
  TData extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id: string;
  readonly user: SessionUser | null;
  readonly data: TData;
  readonly flash?: Record<string, unknown>;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly rotatedAt?: number;
}

export interface SessionHandle<
  TData extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly id: string;
  readonly isNew: boolean;
  readonly isDirty: boolean;
  readonly isDestroyed: boolean;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly authMethod: 'cookie' | 'bearer' | 'none';
  readonly user: SessionUser | null;
  readonly data: Readonly<TData>;
  get<K extends keyof TData>(key: K): TData[K] | undefined;
  set<K extends keyof TData>(key: K, value: TData[K]): void;
  unset(key: keyof TData): void;
  setUser(user: SessionUser | null): void;
  flash(key: string, value: unknown): void;
  consumeFlash<T = unknown>(key: string): T | undefined;
  regenerate(nextUser?: SessionUser | null): Promise<string>;
  destroy(): Promise<void>;
  commit(): Promise<void>;
}

export interface SessionStore {
  get(sessionId: string): Promise<SessionPayload | null> | SessionPayload | null;
  set(
    sessionId: string,
    payload: SessionPayload,
    ttlSeconds: number
  ): Promise<void> | void;
  delete(sessionId: string): Promise<void> | void;
  clear?(): Promise<void> | void;
}

export interface MemorySessionStoreOptions {
  /** Maximum number of sessions kept in memory LRU before oldest entries are evicted. Defaults to `10000`. */
  readonly maxEntries?: number;
  /** Optional clock override for deterministic TTL tests. */
  readonly now?: () => number;
}

export interface SessionCookieOptions {
  /** Session cookie name. Defaults to `'sea_session'`. */
  readonly name?: string;
  /** Cookie path. Defaults to `'/'`. */
  readonly path?: string;
  /** Optional cookie domain. */
  readonly domain?: string;
  /** Keep cookie inaccessible to `document.cookie`. Defaults to `true`. */
  readonly httpOnly?: boolean;
  /** Restrict cookie to HTTPS. Defaults to auto-detection (`url.protocol === 'https:'`) or `true` if `sameSite === 'none'`. */
  readonly secure?: boolean;
  /** SameSite CSRF policy. Defaults to `'lax'`. */
  readonly sameSite?: 'lax' | 'strict' | 'none';
  /** Enable CHIPS `Partitioned` attribute (recommended when `sameSite: 'none'`). */
  readonly partitioned?: boolean;
  /** Session lifetime in seconds. Defaults to 7 days (`604800`). */
  readonly maxAge?: number;
}

export interface TokenSignOptions {
  /** Primary signing secret or ordered list of secrets (first signs). */
  readonly secret?: string;
  readonly secrets?: readonly string[];
  /** Expiration in seconds from now (`false` for non-expiring token). Defaults to `604800` (7 days). */
  readonly expiresInSeconds?: number | false;
  /** Optional `iss` claim. */
  readonly issuer?: string;
  /** Optional `aud` claim. */
  readonly audience?: string;
  /** Optional clock override in milliseconds. */
  readonly now?: () => number;
}

export interface TokenVerifyOptions {
  /** Verification secret or ordered list of secrets (for key rotation). */
  readonly secret?: string;
  readonly secrets?: readonly string[];
  /** Expected `iss` claim. */
  readonly issuer?: string;
  /** Expected `aud` claim. */
  readonly audience?: string;
  /** Allowed clock skew in seconds. Defaults to `0`. */
  readonly clockToleranceSeconds?: number;
  /** Optional clock override in milliseconds. */
  readonly now?: () => number;
}

export type TokenVerifyResult<T = Record<string, unknown>> =
  | { readonly valid: true; readonly payload: T }
  | {
      readonly valid: false;
      readonly reason:
        | 'malformed'
        | 'invalid_signature'
        | 'expired'
        | 'invalid_issuer'
        | 'invalid_audience';
    };

export interface CookieSessionStorageOptions {
  /** Secret(s) used for AES-GCM encryption or HMAC signing. First secret encrypts/signs; all secrets decrypt/verify for key rotation. */
  readonly secret?: string;
  readonly secrets?: readonly string[];
  /** Storage encoding mode: `'encrypted'` (AES-256-GCM authenticated encryption, default) or `'signed'` (HMAC-SHA256). */
  readonly mode?: 'encrypted' | 'signed';
  /** Cookie configuration. */
  readonly cookie?: SessionCookieOptions;
  /** Refresh session expiry automatically when remaining lifetime drops below threshold. Defaults to `true`. */
  readonly slidingExpiration?: boolean | number;
  /** Optional clock override in milliseconds. */
  readonly now?: () => number;
}

export interface SessionManagerOptions extends CookieSessionStorageOptions {
  /** Optional server-side `SessionStore` (database, Redis, KV, or `createMemorySessionStore()`). When provided, cookies carry a compact signed session ID instead of full payload. */
  readonly store?: SessionStore;
  /** Accept `Authorization: Bearer <token>` tokens signed by the same secret(s) alongside cookies. Defaults to `true`. */
  readonly bearer?: boolean;
  /** Default lifetime in seconds for Bearer tokens minted via `createBearerToken()`. Defaults to cookie `maxAge` (`604800`). */
  readonly bearerMaxAge?: number;
}

export interface AuthHelpers<
  TData extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly session: SessionHandle<TData>;
  readonly user: SessionUser | null;
  readonly isAuthenticated: boolean;
  signIn(user: SessionUser, data?: Partial<TData>): Promise<string>;
  signOut(): Promise<void>;
  createBearerToken(
    user: SessionUser,
    extraData?: Partial<TData>,
    expiresInSeconds?: number | false
  ): Promise<string>;
}

export interface AuthHandleOptions<
  TData extends Record<string, unknown> = Record<string, unknown>,
> extends SessionManagerOptions {
  /** Key under `event.locals` storing the `SessionHandle`. Defaults to `'session'`. */
  readonly sessionLocalsKey?: string;
  /** Key under `event.locals` storing the `SessionUser | null`. Defaults to `'user'`. */
  readonly userLocalsKey?: string;
  /** Key under `event.locals` storing helper methods (`signIn`, `signOut`, `createBearerToken`). Defaults to `'auth'`. */
  readonly authLocalsKey?: string;
  /** Enforce CSRF `Origin`/`Sec-Fetch-Site` check on unsafe HTTP methods (`POST`/`PUT`/`PATCH`/`DELETE`) authenticated via cookie. Defaults to `true`. */
  readonly checkCsrfOrigin?: boolean;
  /** Additional trusted origins allowed for cookie-authenticated mutations (e.g. `['https://app.example.com']`). */
  readonly trustedOrigins?: readonly string[];
  /** Automatically apply `Cache-Control: private, no-store` and `Vary: Cookie` on responses for authenticated sessions. Defaults to `true`. */
  readonly noCacheAuthenticated?: boolean;
  /** Optional route authorization policy invoked after session load and before `resolve(event)`. */
  readonly authorize?: (
    event: RequestEvent,
    session: SessionHandle<TData>
  ) => Response | void | Promise<Response | void>;
}

export interface RequireAuthOptions {
  /** Redirect path for browser GET page requests when unauthenticated (e.g. `'/login'`). Throws `401` when omitted or for API/data/non-GET requests. */
  readonly redirectTo?: string;
  /** HTTP status for unauthenticated redirect. Defaults to `302`. */
  readonly redirectStatus?: number;
  /** Query parameter name preserving requested path (`?next=...`). Set `false` to disable. Defaults to `'next'`. */
  readonly redirectParam?: string | false;
  /** Custom 401 message. Defaults to `'Authentication required'`. */
  readonly message?: string;
  /** Force JSON/401 error instead of redirecting even on GET page requests. */
  readonly statusOnly?: boolean;
}

export interface RequireRoleOptions extends RequireAuthOptions {
  /** Require the user to possess ALL listed roles instead of ANY of them. Defaults to `false`. */
  readonly requireAll?: boolean;
  /** Custom 403 message. Defaults to `'Forbidden'`. */
  readonly forbiddenMessage?: string;
}

const DEFAULT_SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days
const DEFAULT_PBKDF2_ITERATIONS = 120_000;
const EPHEMERAL_SECRET_SYMBOL = Symbol.for('sea.kit.auth.ephemeralSecret');

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getWebCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('@sea/kit/auth requires Web Crypto API (`globalThis.crypto.subtle`).');
  }
  return c;
}

function toBase64Url(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9\-_]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < a.length ? a[i]! : 0;
    const bb = i < b.length ? b[i]! : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return constantTimeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(Math.max(16, byteLength));
  getWebCrypto().getRandomValues(bytes);
  return toBase64Url(bytes);
}

function getOrCreateEphemeralSecret(): string {
  const g = globalThis as Record<PropertyKey, unknown>;
  const existing = g[EPHEMERAL_SECRET_SYMBOL];
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  const generated = generateSecureToken(32);
  g[EPHEMERAL_SECRET_SYMBOL] = generated;
  return generated;
}

export function resolveSessionSecrets(options?: {
  readonly secret?: string;
  readonly secrets?: readonly string[];
}): readonly string[] {
  const collected: string[] = [];
  if (Array.isArray(options?.secrets)) {
    for (const s of options.secrets) {
      if (typeof s === 'string' && s.trim().length > 0) {
        collected.push(s.trim());
      }
    }
  }
  if (typeof options?.secret === 'string' && options.secret.trim().length > 0) {
    const trimmed = options.secret.trim();
    if (!collected.includes(trimmed)) {
      collected.unshift(trimmed);
    }
  }
  if (collected.length > 0) {
    return collected;
  }

  const envSources: Array<Record<string, unknown> | undefined> = [
    (globalThis as { __SEA_DYNAMIC_ENV__?: Record<string, unknown> }).__SEA_DYNAMIC_ENV__,
    typeof process !== 'undefined' ? (process.env as Record<string, unknown>) : undefined,
  ];

  for (const envObj of envSources) {
    if (!envObj) continue;
    const multi = envObj.SEA_SESSION_SECRETS;
    if (typeof multi === 'string' && multi.trim()) {
      for (const part of multi.split(',')) {
        const clean = part.trim();
        if (clean && !collected.includes(clean)) {
          collected.push(clean);
        }
      }
    }
    for (const key of ['SEA_SESSION_SECRET', 'SESSION_SECRET']) {
      const val = envObj[key];
      if (typeof val === 'string' && val.trim() && !collected.includes(val.trim())) {
        collected.push(val.trim());
      }
    }
    if (collected.length > 0) {
      return collected;
    }
  }

  return [getOrCreateEphemeralSecret()];
}

async function importHmacKey(secret: string, usage: KeyUsage): Promise<CryptoKey> {
  return getWebCrypto().subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

async function importAesGcmKey(secret: string, usage: KeyUsage): Promise<CryptoKey> {
  const subtle = getWebCrypto().subtle;
  const rawDigest = await subtle.digest(
    'SHA-256',
    encoder.encode(`sea-session-aes-gcm-v1:${secret}`)
  );
  return subtle.importKey('raw', rawDigest, { name: 'AES-GCM' }, false, [usage]);
}

async function signStringHmac(data: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret, 'sign');
  const sigBuf = await getWebCrypto().subtle.sign('HMAC', key, encoder.encode(data));
  return toBase64Url(new Uint8Array(sigBuf));
}

async function verifyStringHmac(
  data: string,
  signatureB64: string,
  secrets: readonly string[]
): Promise<boolean> {
  const sigBytes = fromBase64Url(signatureB64);
  if (!sigBytes) return false;
  const subtle = getWebCrypto().subtle;
  const dataBytes = encoder.encode(data);

  for (const secret of secrets) {
    try {
      const key = await importHmacKey(secret, 'verify');
      const ok = await subtle.verify(
        'HMAC',
        key,
        sigBytes as BufferSource,
        dataBytes
      );
      if (ok) return true;
    } catch {
      // Try next rotated secret
    }
  }
  return false;
}

/**
 * Signs a JSON payload into an HMAC-SHA256 compact token (`sea1.<payload>.<sig>`).
 */
export async function signToken<T extends Record<string, unknown>>(
  payload: T,
  options: TokenSignOptions = {}
): Promise<string> {
  const secrets = resolveSessionSecrets(options);
  const nowSec = Math.floor((options.now?.() ?? Date.now()) / 1000);
  const expiresIn =
    options.expiresInSeconds === undefined ? DEFAULT_SESSION_MAX_AGE : options.expiresInSeconds;

  const claims: Record<string, unknown> = {
    ...payload,
    iat: typeof payload.iat === 'number' ? payload.iat : nowSec,
  };
  if (expiresIn !== false) {
    claims.exp = nowSec + Math.max(0, Math.trunc(expiresIn));
  }
  if (options.issuer && claims.iss === undefined) {
    claims.iss = options.issuer;
  }
  if (options.audience && claims.aud === undefined) {
    claims.aud = options.audience;
  }

  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const body = `sea1.${encodedPayload}`;
  const sig = await signStringHmac(body, secrets[0]!);
  return `${body}.${sig}`;
}

/**
 * Verifies a compact `sea1.<payload>.<sig>` token across active and rotated secrets.
 */
export async function verifyTokenDetailed<
  T extends Record<string, unknown> = Record<string, unknown>,
>(token: string, options: TokenVerifyOptions = {}): Promise<TokenVerifyResult<T>> {
  if (typeof token !== 'string' || !token.startsWith('sea1.')) {
    return { valid: false, reason: 'malformed' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1] || !parts[2]) {
    return { valid: false, reason: 'malformed' };
  }

  const secrets = resolveSessionSecrets(options);
  const body = `sea1.${parts[1]}`;
  const verified = await verifyStringHmac(body, parts[2], secrets);
  if (!verified) {
    return { valid: false, reason: 'invalid_signature' };
  }

  const payloadBytes = fromBase64Url(parts[1]);
  if (!payloadBytes) {
    return { valid: false, reason: 'malformed' };
  }

  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(decoder.decode(payloadBytes));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { valid: false, reason: 'malformed' };
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  const nowSec = Math.floor((options.now?.() ?? Date.now()) / 1000);
  const skew = Math.max(0, options.clockToleranceSeconds ?? 0);
  if (typeof parsed.exp === 'number' && nowSec - skew >= parsed.exp) {
    return { valid: false, reason: 'expired' };
  }
  if (options.issuer && parsed.iss !== options.issuer) {
    return { valid: false, reason: 'invalid_issuer' };
  }
  if (options.audience && parsed.aud !== options.audience) {
    return { valid: false, reason: 'invalid_audience' };
  }

  return { valid: true, payload: parsed as T };
}

export async function verifyToken<
  T extends Record<string, unknown> = Record<string, unknown>,
>(token: string, options: TokenVerifyOptions = {}): Promise<T | null> {
  const res = await verifyTokenDetailed<T>(token, options);
  return res.valid ? res.payload : null;
}

async function encryptPayloadAesGcm(
  payload: unknown,
  secret: string
): Promise<string> {
  const cryptoApi = getWebCrypto();
  const key = await importAesGcmKey(secret, 'encrypt');
  const iv = new Uint8Array(12);
  cryptoApi.getRandomValues(iv);
  const plainBytes = encoder.encode(JSON.stringify(payload));
  const cipherBuf = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBytes
  );
  return `seae1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuf))}`;
}

async function decryptPayloadAesGcm<T = unknown>(
  token: string,
  secrets: readonly string[]
): Promise<T | null> {
  if (typeof token !== 'string' || !token.startsWith('seae1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;

  const iv = fromBase64Url(parts[1]);
  const cipherBytes = fromBase64Url(parts[2]);
  if (!iv || iv.length !== 12 || !cipherBytes) return null;

  const subtle = getWebCrypto().subtle;
  for (const secret of secrets) {
    try {
      const key = await importAesGcmKey(secret, 'decrypt');
      const plainBuf = await subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        cipherBytes as BufferSource
      );
      return JSON.parse(decoder.decode(new Uint8Array(plainBuf))) as T;
    } catch {
      // Try next secret
    }
  }
  return null;
}

export interface HashPasswordOptions {
  /** PBKDF2-SHA256 iterations. Defaults to `120000`. */
  readonly iterations?: number;
}

/**
 * Hashes a password with salted PBKDF2-SHA256 using Web Crypto (portable across Node & Edge runtimes).
 */
export async function hashPassword(
  password: string,
  options: HashPasswordOptions = {}
): Promise<string> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  const iterations = Math.max(10_000, Math.trunc(options.iterations ?? DEFAULT_PBKDF2_ITERATIONS));
  const cryptoApi = getWebCrypto();
  const salt = new Uint8Array(16);
  cryptoApi.getRandomValues(salt);

  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return `$sea-pbkdf2-sha256$v=1$i=${iterations}$${toBase64Url(salt)}$${toBase64Url(
    new Uint8Array(derivedBits)
  )}`;
}

/**
 * Verifies a plaintext password against a stored `$sea-pbkdf2-sha256$...` hash in constant time.
 */
export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (typeof password !== 'string' || typeof storedHash !== 'string' || !password) {
    return false;
  }
  const parts = storedHash.split('$');
  // ["", "sea-pbkdf2-sha256", "v=1", "i=120000", "<salt>", "<hash>"]
  if (parts.length !== 6 || parts[1] !== 'sea-pbkdf2-sha256' || parts[2] !== 'v=1') {
    return false;
  }
  const iterMatch = /^i=(\d+)$/.exec(parts[3] ?? '');
  if (!iterMatch) return false;
  const iterations = Number(iterMatch[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 5_000_000) {
    return false;
  }

  const salt = fromBase64Url(parts[4] ?? '');
  const expected = fromBase64Url(parts[5] ?? '');
  if (!salt || !expected || expected.length === 0) return false;

  const cryptoApi = getWebCrypto();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8
  );

  return constantTimeEqualBytes(new Uint8Array(derivedBits), expected);
}

/**
 * Generates an LRU-bounded in-memory `SessionStore` safe for Node & Edge isolates.
 */
export function createMemorySessionStore(
  options: MemorySessionStoreOptions = {}
): SessionStore {
  const maxEntries = Math.max(10, options.maxEntries ?? 10_000);
  const now = options.now ?? (() => Date.now());
  const entries = new Map<string, SessionPayload>();

  const pruneExpired = (): void => {
    const nowSec = Math.floor(now() / 1000);
    for (const [k, v] of entries.entries()) {
      if (v.expiresAt <= nowSec) {
        entries.delete(k);
      }
    }
  };

  return {
    get(sessionId: string): SessionPayload | null {
      const existing = entries.get(sessionId);
      if (!existing) return null;
      const nowSec = Math.floor(now() / 1000);
      if (existing.expiresAt <= nowSec) {
        entries.delete(sessionId);
        return null;
      }
      // Refresh LRU insertion order
      entries.delete(sessionId);
      entries.set(sessionId, existing);
      return existing;
    },

    set(sessionId: string, payload: SessionPayload): void {
      if (entries.has(sessionId)) {
        entries.delete(sessionId);
      } else if (entries.size >= maxEntries) {
        pruneExpired();
        while (entries.size >= maxEntries) {
          const oldestKey = entries.keys().next().value;
          if (oldestKey === undefined) break;
          entries.delete(oldestKey);
        }
      }
      entries.set(sessionId, payload);
    },

    delete(sessionId: string): void {
      entries.delete(sessionId);
    },

    clear(): void {
      entries.clear();
    },
  };
}

function normalizeCookieConfig(
  cookie: SessionCookieOptions | undefined,
  url: URL
): Required<Pick<SessionCookieOptions, 'name' | 'path' | 'httpOnly' | 'sameSite' | 'maxAge'>> &
  Omit<SessionCookieOptions, 'name' | 'path' | 'httpOnly' | 'sameSite' | 'maxAge'> {
  const sameSite = cookie?.sameSite ?? 'lax';
  const isHttps = url.protocol === 'https:';
  const secure =
    cookie?.secure ?? (sameSite === 'none' ? true : isHttps);

  return {
    name: cookie?.name ?? 'sea_session',
    path: cookie?.path ?? '/',
    domain: cookie?.domain,
    httpOnly: cookie?.httpOnly ?? true,
    secure,
    sameSite,
    partitioned: cookie?.partitioned,
    maxAge: Math.max(1, Math.trunc(cookie?.maxAge ?? DEFAULT_SESSION_MAX_AGE)),
  };
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}

function isSafeRedirectTarget(target: string): boolean {
  if (!target.startsWith('/')) return false;
  if (target.startsWith('//')) return false;
  if (/[\r\n\\]/.test(target)) return false;
  return true;
}

/**
 * Sanitizes redirect target paths to prevent open-redirect vulnerabilities.
 */
export function sanitizeRedirectPath(target: string | null | undefined, fallback = '/'): string {
  if (!target || typeof target !== 'string') return fallback;
  const trimmed = target.trim();
  if (isSafeRedirectTarget(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function verifyCookieMutationOrigin(
  request: Request,
  url: URL,
  trustedOrigins?: readonly string[]
): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') {
    if (!trustedOrigins || trustedOrigins.length === 0) {
      return false;
    }
  }

  const originHeader = request.headers.get('origin');
  if (!originHeader || originHeader === 'null') {
    return originHeader !== 'null';
  }

  if (trustedOrigins && trustedOrigins.includes(originHeader)) {
    return true;
  }

  const forwardedHost =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const forwardedProto =
    request.headers.get('x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
  const expectedOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : url.origin;

  return originHeader === expectedOrigin || originHeader === url.origin;
}

function generateSessionId(): string {
  const c = getWebCrypto();
  if (typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  return generateSecureToken(24);
}

export interface SessionManager<
  TData extends Record<string, unknown> = Record<string, unknown>,
> {
  load(event: RequestEvent): Promise<SessionHandle<TData>>;
  createBearerToken(
    user: SessionUser,
    extraData?: Partial<TData>,
    expiresInSeconds?: number | false
  ): Promise<string>;
  verifyBearerToken(token: string): Promise<SessionPayload<TData> | null>;
}

/**
 * Creates a stateless encrypted or signed cookie session storage helper (no external DB needed).
 */
export function createCookieSessionStorage<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(options: CookieSessionStorageOptions = {}): SessionManager<TData> {
  return createSessionManager<TData>({
    ...options,
    bearer: false,
  });
}

/**
 * Creates the official SeaKit session manager supporting:
 * - AES-256-GCM encrypted or HMAC-SHA256 signed cookies with key rotation
 * - Optional stateful `SessionStore` (revocation + compact signed session IDs)
 * - `Authorization: Bearer` stateless token support for mobile / API clients
 * - Flash messages, sliding expiration, and `regenerate()` session fixation protection
 */
export function createSessionManager<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(options: SessionManagerOptions = {}): SessionManager<TData> {
  const secrets = resolveSessionSecrets(options);
  const mode = options.mode ?? 'encrypted';
  const allowBearer = options.bearer !== false;
  const nowMs = options.now ?? (() => Date.now());
  const store = options.store;

  const encodeCookieToken = async (
    payload: SessionPayload<TData>,
    ttlSeconds: number
  ): Promise<string> => {
    if (store) {
      // Cookie stores signed compact session ID pointer; payload stays server-side
      return signToken(
        { sid: payload.id },
        {
          secrets,
          expiresInSeconds: ttlSeconds,
          now: nowMs,
        }
      );
    }
    if (mode === 'signed') {
      return signToken(
        payload as unknown as Record<string, unknown>,
        {
          secrets,
          expiresInSeconds: ttlSeconds,
          now: nowMs,
        }
      );
    }
    return encryptPayloadAesGcm(payload, secrets[0]!);
  };

  const decodeCookieToken = async (
    rawCookie: string
  ): Promise<SessionPayload<TData> | null> => {
    const nowSec = Math.floor(nowMs() / 1000);
    if (store) {
      const verified = await verifyToken<{ sid?: unknown }>(rawCookie, {
        secrets,
        now: nowMs,
      });
      if (!verified || typeof verified.sid !== 'string' || !verified.sid) {
        return null;
      }
      const stored = await store.get(verified.sid);
      if (!stored || stored.expiresAt <= nowSec) {
        return null;
      }
      return stored as SessionPayload<TData>;
    }

    let decoded: SessionPayload<TData> | null = null;
    if (mode === 'signed') {
      decoded = await verifyToken<SessionPayload<TData> & Record<string, unknown>>(
        rawCookie,
        { secrets, now: nowMs }
      );
    } else {
      decoded = await decryptPayloadAesGcm<SessionPayload<TData>>(rawCookie, secrets);
    }

    if (!decoded || typeof decoded.id !== 'string') return null;
    if (typeof decoded.expiresAt !== 'number' || decoded.expiresAt <= nowSec) {
      return null;
    }
    return {
      id: decoded.id,
      user: decoded.user ?? null,
      data: (decoded.data && typeof decoded.data === 'object' ? decoded.data : {}) as TData,
      ...(decoded.flash && typeof decoded.flash === 'object'
        ? { flash: { ...decoded.flash } }
        : {}),
      issuedAt: typeof decoded.issuedAt === 'number' ? decoded.issuedAt : nowSec,
      expiresAt: decoded.expiresAt,
      rotatedAt: decoded.rotatedAt,
    };
  };

  const createBearerToken = async (
    user: SessionUser,
    extraData: Partial<TData> = {},
    expiresInSeconds?: number | false
  ): Promise<string> => {
    const nowSec = Math.floor(nowMs() / 1000);
    const maxAge =
      expiresInSeconds === undefined
        ? (options.bearerMaxAge ?? options.cookie?.maxAge ?? DEFAULT_SESSION_MAX_AGE)
        : expiresInSeconds;

    return signToken(
      {
        sid: generateSessionId(),
        user,
        data: extraData,
        iat: nowSec,
      },
      {
        secrets,
        expiresInSeconds: maxAge,
        now: nowMs,
      }
    );
  };

  const verifyBearerToken = async (
    token: string
  ): Promise<SessionPayload<TData> | null> => {
    const claims = await verifyToken<Record<string, unknown>>(token, {
      secrets,
      now: nowMs,
    });
    if (!claims) return null;
    const nowSec = Math.floor(nowMs() / 1000);
    const user =
      claims.user && typeof claims.user === 'object'
        ? (claims.user as SessionUser)
        : null;
    const sid = typeof claims.sid === 'string' ? claims.sid : generateSessionId();
    const exp =
      typeof claims.exp === 'number' ? claims.exp : nowSec + DEFAULT_SESSION_MAX_AGE;
    const iat = typeof claims.iat === 'number' ? claims.iat : nowSec;
    const data =
      claims.data && typeof claims.data === 'object'
        ? (claims.data as TData)
        : ({} as TData);

    return {
      id: sid,
      user,
      data,
      issuedAt: iat,
      expiresAt: exp,
    };
  };

  return {
    createBearerToken,
    verifyBearerToken,

    async load(event: RequestEvent): Promise<SessionHandle<TData>> {
      const cookieCfg = normalizeCookieConfig(options.cookie, event.url);
      const nowSec = Math.floor(nowMs() / 1000);

      let authMethod: 'cookie' | 'bearer' | 'none' = 'none';
      let loaded: SessionPayload<TData> | null = null;

      if (allowBearer) {
        const bearerToken = extractBearerToken(event.request);
        if (bearerToken) {
          const bearerPayload = await verifyBearerToken(bearerToken);
          if (bearerPayload) {
            loaded = bearerPayload;
            authMethod = 'bearer';
          }
        }
      }

      if (!loaded) {
        const rawCookie = event.cookies.get(cookieCfg.name);
        if (rawCookie) {
          const cookiePayload = await decodeCookieToken(rawCookie);
          if (cookiePayload) {
            loaded = cookiePayload;
            authMethod = 'cookie';
          }
        }
      }

      const isNew = !loaded;
      let sessionId = loaded?.id ?? generateSessionId();
      let currentUser: SessionUser | null = loaded?.user ?? null;
      let currentData: Record<string, unknown> = loaded?.data
        ? { ...loaded.data }
        : {};
      const incomingFlash: Record<string, unknown> = loaded?.flash
        ? { ...loaded.flash }
        : {};
      const outgoingFlash: Record<string, unknown> = {};
      let issuedAt = loaded?.issuedAt ?? nowSec;
      let expiresAt = loaded?.expiresAt ?? nowSec + cookieCfg.maxAge;
      let rotatedAt = loaded?.rotatedAt;

      let dirty = false;
      let destroyed = false;
      let committed = false;
      const previousIdsToDelete = new Set<string>();

      // Detect sliding expiration refresh
      let shouldRefreshSliding = false;
      if (!isNew && authMethod === 'cookie' && options.slidingExpiration !== false) {
        const remaining = expiresAt - nowSec;
        const threshold =
          typeof options.slidingExpiration === 'number'
            ? Math.max(1, options.slidingExpiration)
            : Math.floor(cookieCfg.maxAge / 2);
        if (remaining > 0 && remaining <= threshold) {
          shouldRefreshSliding = true;
        }
      }

      const handle: SessionHandle<TData> = {
        get id() {
          return sessionId;
        },
        get isNew() {
          return isNew;
        },
        get isDirty() {
          return dirty || shouldRefreshSliding;
        },
        get isDestroyed() {
          return destroyed;
        },
        get issuedAt() {
          return issuedAt;
        },
        get expiresAt() {
          return expiresAt;
        },
        get authMethod() {
          return authMethod;
        },
        get user() {
          return currentUser;
        },
        get data() {
          return currentData as Readonly<TData>;
        },

        get<K extends keyof TData>(key: K): TData[K] | undefined {
          return currentData[key as string] as TData[K] | undefined;
        },

        set<K extends keyof TData>(key: K, value: TData[K]): void {
          destroyed = false;
          committed = false;
          currentData[key as string] = value;
          dirty = true;
        },

        unset(key: keyof TData): void {
          if (Object.prototype.hasOwnProperty.call(currentData, key as string)) {
            committed = false;
            delete currentData[key as string];
            dirty = true;
          }
        },

        setUser(user: SessionUser | null): void {
          destroyed = false;
          committed = false;
          currentUser = user;
          dirty = true;
        },

        flash(key: string, value: unknown): void {
          destroyed = false;
          committed = false;
          outgoingFlash[key] = value;
          dirty = true;
        },

        consumeFlash<T = unknown>(key: string): T | undefined {
          if (!Object.prototype.hasOwnProperty.call(incomingFlash, key)) {
            return undefined;
          }
          const val = incomingFlash[key] as T;
          delete incomingFlash[key];
          dirty = true;
          committed = false;
          return val;
        },

        async regenerate(nextUser?: SessionUser | null): Promise<string> {
          if (store && !isNew) {
            previousIdsToDelete.add(sessionId);
          }
          sessionId = generateSessionId();
          const curSec = Math.floor(nowMs() / 1000);
          issuedAt = curSec;
          expiresAt = curSec + cookieCfg.maxAge;
          rotatedAt = curSec;
          if (nextUser !== undefined) {
            currentUser = nextUser;
          }
          destroyed = false;
          committed = false;
          dirty = true;
          if (authMethod === 'none') {
            authMethod = 'cookie';
          }
          return sessionId;
        },

        async destroy(): Promise<void> {
          if (store) {
            previousIdsToDelete.add(sessionId);
          }
          currentUser = null;
          currentData = {};
          for (const k of Object.keys(incomingFlash)) delete incomingFlash[k];
          for (const k of Object.keys(outgoingFlash)) delete outgoingFlash[k];
          destroyed = true;
          committed = false;
          dirty = true;
        },

        async commit(): Promise<void> {
          if (committed) return;
          committed = true;

          if (store && previousIdsToDelete.size > 0) {
            for (const oldId of previousIdsToDelete) {
              await store.delete(oldId);
            }
            previousIdsToDelete.clear();
          }

          if (destroyed) {
            if (store) {
              await store.delete(sessionId);
            }
            if (!isNew || authMethod === 'cookie' || event.cookies.get(cookieCfg.name)) {
              event.cookies.delete(cookieCfg.name, {
                path: cookieCfg.path,
                domain: cookieCfg.domain,
                httpOnly: cookieCfg.httpOnly,
                secure: cookieCfg.secure,
                sameSite: cookieCfg.sameSite,
                partitioned: cookieCfg.partitioned,
              });
            }
            return;
          }

          // Do not emit cookies for stateless Bearer requests unless explicit cookie mutation happened
          if (authMethod === 'bearer' && !dirty) {
            return;
          }

          // Skip emitting cookies for untouched anonymous sessions unless incoming flash existed
          const hasOutgoingFlash = Object.keys(outgoingFlash).length > 0;
          if (!dirty && !shouldRefreshSliding && isNew) {
            return;
          }
          if (!dirty && !shouldRefreshSliding && Object.keys(incomingFlash).length === 0) {
            return;
          }

          const curSec = Math.floor(nowMs() / 1000);
          if (shouldRefreshSliding || isNew || dirty) {
            expiresAt = curSec + cookieCfg.maxAge;
          }
          const ttlSeconds = Math.max(1, expiresAt - curSec);

          const mergedFlash = { ...incomingFlash, ...outgoingFlash };
          const payloadToSave: SessionPayload<TData> = {
            id: sessionId,
            user: currentUser,
            data: currentData as TData,
            ...(hasOutgoingFlash || Object.keys(mergedFlash).length > 0
              ? { flash: mergedFlash }
              : {}),
            issuedAt,
            expiresAt,
            ...(rotatedAt !== undefined ? { rotatedAt } : {}),
          };

          if (store) {
            await store.set(sessionId, payloadToSave, ttlSeconds);
          }

          const cookieValue = await encodeCookieToken(payloadToSave, ttlSeconds);
          event.cookies.set(cookieCfg.name, cookieValue, {
            path: cookieCfg.path,
            domain: cookieCfg.domain,
            httpOnly: cookieCfg.httpOnly,
            secure: cookieCfg.secure,
            sameSite: cookieCfg.sameSite,
            partitioned: cookieCfg.partitioned,
            maxAge: ttlSeconds,
          });
        },
      };

      return handle;
    },
  };
}

function appendVaryHeader(headers: Headers, value: string): void {
  const existing = headers.get('vary');
  if (!existing) {
    headers.set('vary', value);
    return;
  }
  const tokens = existing
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const lower = tokens.map((s) => s.toLowerCase());
  if (!lower.includes(value.toLowerCase())) {
    tokens.push(value);
    headers.set('vary', tokens.join(', '));
  }
}

/**
 * Official SeaKit authentication & session middleware compatible with `sequence()` in `src/hooks.server.ts`.
 * - Loads encrypted/signed cookie or `Authorization: Bearer` sessions into `event.locals`
 * - Protects cookie-authenticated state-changing requests against cross-origin CSRF
 * - Auto-commits dirty / sliding / destroyed sessions and prevents shared cache leaks
 */
export function createAuthHandle<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(options: AuthHandleOptions<TData> = {}): Handle {
  const manager = createSessionManager<TData>(options);
  const sessionKey = options.sessionLocalsKey ?? 'session';
  const userKey = options.userLocalsKey ?? 'user';
  const authKey = options.authLocalsKey ?? 'auth';
  const checkCsrf = options.checkCsrfOrigin !== false;
  const noCacheAuth = options.noCacheAuthenticated !== false;

  return async ({ event, resolve }) => {
    const session = await manager.load(event);

    const helpers: AuthHelpers<TData> = {
      session,
      get user() {
        return session.user;
      },
      get isAuthenticated() {
        return session.user !== null;
      },
      async signIn(user: SessionUser, data?: Partial<TData>): Promise<string> {
        const nextId = await session.regenerate(user);
        if (data && typeof data === 'object') {
          for (const [k, v] of Object.entries(data)) {
            session.set(k as keyof TData, v as TData[keyof TData]);
          }
        }
        return nextId;
      },
      async signOut(): Promise<void> {
        await session.destroy();
      },
      createBearerToken: (user, extraData, expiresInSeconds) =>
        manager.createBearerToken(user, extraData, expiresInSeconds),
    };

    event.locals[sessionKey] = session;
    event.locals[userKey] = session.user;
    event.locals[authKey] = helpers;

    const method = event.request.method.toUpperCase();
    const isMutation =
      method === 'POST' ||
      method === 'PUT' ||
      method === 'PATCH' ||
      method === 'DELETE';

    if (checkCsrf && isMutation && session.authMethod === 'cookie') {
      if (
        !verifyCookieMutationOrigin(
          event.request,
          event.url,
          options.trustedOrigins
        )
      ) {
        return new Response(
          JSON.stringify({ error: 'Cross-site cookie mutation forbidden' }),
          {
            status: 403,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'cache-control': 'no-store',
            },
          }
        );
      }
    }

    if (options.authorize) {
      const authGate = await options.authorize(event, session);
      if (authGate instanceof Response) {
        await session.commit();
        return authGate;
      }
    }

    let response: Response;
    try {
      response = await resolve(event);
    } finally {
      // Sync user locals in case route loader/action signed in or signed out
      event.locals[userKey] = session.user;
      await session.commit();
    }

    if (noCacheAuth && (session.user !== null || session.authMethod !== 'none')) {
      const headers = new Headers(response.headers);
      if (session.authMethod === 'bearer') {
        appendVaryHeader(headers, 'Authorization');
      } else {
        appendVaryHeader(headers, 'Cookie');
      }
      const existingCc = (headers.get('cache-control') ?? '').toLowerCase();
      if (!existingCc.includes('private') && !existingCc.includes('no-store')) {
        headers.set('cache-control', 'private, no-store');
      }
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  };
}

/**
 * Retrieves the active `SessionHandle` attached by `createAuthHandle()`.
 */
export function getSession<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(event: RequestEvent, localsKey = 'session'): SessionHandle<TData> | null {
  const candidate = event.locals[localsKey];
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as SessionHandle).setUser === 'function'
  ) {
    return candidate as SessionHandle<TData>;
  }
  return null;
}

/**
 * Retrieves the authenticated `SessionUser | null` from `event.locals`.
 */
export function getAuthUser(
  event: RequestEvent,
  userLocalsKey = 'user',
  sessionLocalsKey = 'session'
): SessionUser | null {
  const sess = getSession(event, sessionLocalsKey);
  if (sess) return sess.user;
  const rawUser = event.locals[userLocalsKey];
  if (
    rawUser &&
    typeof rawUser === 'object' &&
    typeof (rawUser as SessionUser).id === 'string'
  ) {
    return rawUser as SessionUser;
  }
  return null;
}

function requestPrefersJson(request: Request): boolean {
  if (request.headers.get('x-sea-action') === '1') return true;
  if (request.headers.get('x-sea-data') === '1') return true;
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

/**
 * Guards a server loader, form action, or API endpoint by requiring an authenticated user.
 * Redirects unauthenticated browser page requests when `redirectTo` is configured, or throws HTTP 401.
 */
export function requireAuth<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(
  event: RequestEvent,
  options: RequireAuthOptions = {}
): { readonly user: SessionUser; readonly session: SessionHandle<TData> | null } {
  const session = getSession<TData>(event);
  const user = getAuthUser(event);
  if (user) {
    return { user, session };
  }

  const method = event.request.method.toUpperCase();
  const isPageGet =
    (method === 'GET' || method === 'HEAD') &&
    !event.isDataRequest &&
    !options.statusOnly &&
    !requestPrefersJson(event.request);

  if (options.redirectTo && isPageGet) {
    const cleanBaseTarget = sanitizeRedirectPath(options.redirectTo, '/');
    let finalLocation = cleanBaseTarget;
    if (options.redirectParam !== false) {
      const paramName = options.redirectParam ?? 'next';
      const returnPath = sanitizeRedirectPath(
        `${event.url.pathname}${event.url.search}`,
        '/'
      );
      const targetUrl = new URL(cleanBaseTarget, event.url.origin);
      targetUrl.searchParams.set(paramName, returnPath);
      finalLocation = `${targetUrl.pathname}${targetUrl.search}`;
    }
    redirect(options.redirectStatus ?? 302, finalLocation);
  }

  error(401, options.message ?? 'Authentication required');
}

/**
 * Guards a server loader, form action, or API endpoint by requiring an authenticated user
 * whose `roles` / `role` satisfies the allowed role(s). Throws HTTP 401 if unauthenticated or HTTP 403 if unauthorized.
 */
export function requireRole<
  TData extends Record<string, unknown> = Record<string, unknown>,
>(
  event: RequestEvent,
  requiredRoles: string | readonly string[],
  options: RequireRoleOptions = {}
): { readonly user: SessionUser; readonly session: SessionHandle<TData> | null } {
  const { user, session } = requireAuth<TData>(event, options);
  const expected = Array.isArray(requiredRoles)
    ? requiredRoles
    : [requiredRoles];

  const userRoles = new Set<string>();
  if (typeof user.role === 'string' && user.role) {
    userRoles.add(user.role);
  }
  if (Array.isArray(user.roles)) {
    for (const r of user.roles) {
      if (typeof r === 'string' && r) userRoles.add(r);
    }
  }

  const authorized =
    expected.length === 0
      ? true
      : options.requireAll
        ? expected.every((r) => userRoles.has(r))
        : expected.some((r) => userRoles.has(r));

  if (!authorized) {
    error(403, options.forbiddenMessage ?? 'Forbidden');
  }

  return { user, session };
}
