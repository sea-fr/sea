import { describe, expect, it } from 'vitest';
import {
  createAuthHandle,
  createCookieSessionStorage,
  createMemoryIsrStore,
  createMemorySessionStore,
  createSeaHandler,
  createSessionManager,
  getAuthUser,
  getSession,
  hashPassword,
  json,
  requireAuth,
  requireRole,
  resolveSessionSecrets,
  sanitizeRedirectPath,
  sequence,
  signToken,
  verifyPassword,
  verifyToken,
  verifyTokenDetailed,
  type Handle,
  type ServerManifest,
} from '../src/index';

function extractSetCookieValue(res: Response, cookieName: string): string | null {
  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const rawList =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(res.headers)
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];
  for (const header of rawList) {
    const firstPart = header.split(';')[0] ?? '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0 && firstPart.slice(0, eqIdx).trim() === cookieName) {
      return decodeURIComponent(firstPart.slice(eqIdx + 1));
    }
  }
  return null;
}

describe('@sea/kit/auth — Official Session, Token, Password, CSRF & RBAC Guards', () => {
  it('encrypts & decrypts stateless cookies (AES-256-GCM), rejects tampering & supports secret rotation', async () => {
    let clockMs = 1_700_000_000_000;
    const oldSecret = 'old-rotation-secret-key-0001';
    const newSecret = 'new-rotation-secret-key-0002';

    const manifestV1: ServerManifest = {
      version: 1,
      base: '/',
      routes: [],
      endpoints: [
        {
          id: 'login',
          fullPath: '/api/login',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'login', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            POST: async (event) => {
              const session = getSession(event)!;
              await session.regenerate({
                id: 'u-1',
                email: 'ada@sea.dev',
                role: 'editor',
              });
              session.set('theme', 'dark');
              return json({ ok: true, id: session.id });
            },
          }),
        },
        {
          id: 'me',
          fullPath: '/api/me',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'me', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            GET: async (event) => {
              const session = getSession(event)!;
              return json({
                user: getAuthUser(event),
                theme: session.get('theme') ?? null,
              });
            },
          }),
        },
      ],
    };

    const handlerV1 = createSeaHandler(manifestV1, {
      hooks: {
        handle: createAuthHandle({
          secret: oldSecret,
          mode: 'encrypted',
          cookie: { name: 'sea_sid', maxAge: 3600 },
          now: () => clockMs,
        }),
      },
    });

    const loginRes = await handlerV1(
      new Request('https://app.sea.test/api/login', {
        method: 'POST',
        headers: { origin: 'https://app.sea.test' },
      })
    );
    expect(loginRes.status).toBe(200);
    const encryptedCookie = extractSetCookieValue(loginRes, 'sea_sid');
    expect(encryptedCookie).toBeTruthy();
    expect(encryptedCookie!).toMatch(/^seae1\./);
    // Plaintext user data must NOT leak inside encrypted AES-GCM cookie
    expect(encryptedCookie!).not.toContain('ada@sea.dev');

    // Tampered cookie is rejected cleanly
    const tampered = `${encryptedCookie!.slice(0, -4)}XXXX`;
    const tamperedRes = await handlerV1(
      new Request('https://app.sea.test/api/me', {
        headers: { cookie: `sea_sid=${encodeURIComponent(tampered)}` },
      })
    );
    expect(await tamperedRes.json()).toEqual({ user: null, theme: null });

    // Secret rotation: handlerV2 uses [newSecret, oldSecret] and still decrypts old cookie
    const handlerV2 = createSeaHandler(manifestV1, {
      hooks: {
        handle: createAuthHandle({
          secrets: [newSecret, oldSecret],
          mode: 'encrypted',
          cookie: { name: 'sea_sid', maxAge: 3600 },
          slidingExpiration: 3500,
          now: () => clockMs + 200_000,
        }),
      },
    });

    const rotatedRes = await handlerV2(
      new Request('https://app.sea.test/api/me', {
        headers: { cookie: `sea_sid=${encodeURIComponent(encryptedCookie!)}` },
      })
    );
    expect(await rotatedRes.json()).toEqual({
      user: { id: 'u-1', email: 'ada@sea.dev', role: 'editor' },
      theme: 'dark',
    });

    // Sliding refresh re-encrypted cookie under newSecret so even without oldSecret it works
    const refreshedCookie = extractSetCookieValue(rotatedRes, 'sea_sid');
    expect(refreshedCookie).toBeTruthy();
    const handlerV2Strict = createSeaHandler(manifestV1, {
      hooks: {
        handle: createAuthHandle({
          secrets: [newSecret],
          mode: 'encrypted',
          cookie: { name: 'sea_sid', maxAge: 3600 },
          now: () => clockMs + 200_000,
        }),
      },
    });
    const strictRes = await handlerV2Strict(
      new Request('https://app.sea.test/api/me', {
        headers: { cookie: `sea_sid=${encodeURIComponent(refreshedCookie!)}` },
      })
    );
    expect(await strictRes.json()).toEqual({
      user: { id: 'u-1', email: 'ada@sea.dev', role: 'editor' },
      theme: 'dark',
    });
  });

  it('supports stateful SessionStore (regenerate, destroy, revocation) & one-time flash messages', async () => {
    const store = createMemorySessionStore();
    const manager = createCookieSessionStorage({
      secret: 'stateful-test-secret',
      mode: 'signed',
    });
    expect(manager).toBeTruthy();

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [],
      endpoints: [
        {
          id: 'flash_set',
          fullPath: '/api/flash',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'flash', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            POST: async (event) => {
              const sess = getSession(event)!;
              const prevId = sess.id;
              const nextId = await sess.regenerate({ id: 'u-99', role: 'member' });
              sess.flash('notice', 'Welcome back!');
              return json({ prevId, nextId });
            },
            GET: async (event) => {
              const sess = getSession(event)!;
              return json({
                sid: sess.id,
                user: sess.user,
                notice: sess.consumeFlash('notice') ?? null,
              });
            },
            DELETE: async (event) => {
              const sess = getSession(event)!;
              await sess.destroy();
              return json({ loggedOut: true });
            },
          }),
        },
      ],
    };

    const handler = createSeaHandler(manifest, {
      hooks: {
        handle: createAuthHandle({
          secret: 'stateful-store-secret',
          store,
          cookie: { name: 'sid' },
        }),
      },
    });

    // 1. Login rotates session ID & queues flash
    const res1 = await handler(
      new Request('https://stateful.test/api/flash', {
        method: 'POST',
        headers: { origin: 'https://stateful.test' },
      })
    );
    const body1 = (await res1.json()) as { prevId: string; nextId: string };
    expect(body1.prevId).not.toBe(body1.nextId);
    const sidCookie = extractSetCookieValue(res1, 'sid');
    expect(sidCookie).toBeTruthy();
    // Cookie holds signed compact SID token, NOT user email/data
    expect(sidCookie!).toMatch(/^sea1\./);
    expect(await store.get(body1.nextId)).toMatchObject({
      id: body1.nextId,
      user: { id: 'u-99', role: 'member' },
    });

    // 2. First GET consumes flash message once
    const res2 = await handler(
      new Request('https://stateful.test/api/flash', {
        headers: { cookie: `sid=${encodeURIComponent(sidCookie!)}` },
      })
    );
    expect(await res2.json()).toEqual({
      sid: body1.nextId,
      user: { id: 'u-99', role: 'member' },
      notice: 'Welcome back!',
    });

    // 3. Second GET sees consumed flash === null
    const updatedCookie = extractSetCookieValue(res2, 'sid') ?? sidCookie!;
    const res3 = await handler(
      new Request('https://stateful.test/api/flash', {
        headers: { cookie: `sid=${encodeURIComponent(updatedCookie)}` },
      })
    );
    expect(await res3.json()).toEqual({
      sid: body1.nextId,
      user: { id: 'u-99', role: 'member' },
      notice: null,
    });

    // 4. Re-regenerating deletes previous SID in store (session fixation & clean eviction)
    const regenRes = await handler(
      new Request('https://stateful.test/api/flash', {
        method: 'POST',
        headers: {
          origin: 'https://stateful.test',
          cookie: `sid=${encodeURIComponent(updatedCookie)}`,
        },
      })
    );
    const regenBody = (await regenRes.json()) as { prevId: string; nextId: string };
    expect(regenBody.prevId).toBe(body1.nextId);
    expect(regenBody.nextId).not.toBe(body1.nextId);
    expect(await store.get(body1.nextId)).toBeNull();
    expect(await store.get(regenBody.nextId)).toBeTruthy();

    const regenCookie = extractSetCookieValue(regenRes, 'sid')!;

    // 5. Destroy deletes store entry & clears cookie
    const logoutRes = await handler(
      new Request('https://stateful.test/api/flash', {
        method: 'DELETE',
        headers: {
          origin: 'https://stateful.test',
          cookie: `sid=${encodeURIComponent(regenCookie)}`,
        },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(await store.get(regenBody.nextId)).toBeNull();
    expect(logoutRes.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('signs/verifies Bearer tokens, hashes PBKDF2-SHA256 passwords & resolves ephemeral fallback secrets', async () => {
    // Ephemeral secret fallback when env vars unset
    const fallbackSecrets = resolveSessionSecrets({});
    expect(fallbackSecrets.length).toBe(1);
    expect(fallbackSecrets[0]!.length).toBeGreaterThanOrEqual(20);

    // Password hashing & constant-time verification
    const hash = await hashPassword('s3cr3t-sea-passphrase!', { iterations: 10_000 });
    expect(hash).toMatch(/^\$sea-pbkdf2-sha256\$v=1\$i=10000\$/);
    expect(await verifyPassword('s3cr3t-sea-passphrase!', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
    expect(await verifyPassword('s3cr3t-sea-passphrase!', `${hash}x`)).toBe(false);

    // Compact HMAC token with iss, aud & expiration check
    let nowMs = 2_000_000;
    const token = await signToken(
      { sub: 'u-42', scope: 'write' },
      {
        secret: 'token-key-1',
        expiresInSeconds: 60,
        issuer: 'sea.app',
        audience: 'api',
        now: () => nowMs,
      }
    );

    expect(
      await verifyToken(token, {
        secret: 'token-key-1',
        issuer: 'sea.app',
        audience: 'api',
        now: () => nowMs + 10_000,
      })
    ).toMatchObject({ sub: 'u-42', scope: 'write' });

    expect(
      await verifyTokenDetailed(token, {
        secret: 'wrong-key',
        now: () => nowMs,
      })
    ).toEqual({ valid: false, reason: 'invalid_signature' });

    expect(
      await verifyTokenDetailed(token, {
        secret: 'token-key-1',
        issuer: 'other.app',
        now: () => nowMs,
      })
    ).toEqual({ valid: false, reason: 'invalid_issuer' });

    expect(
      await verifyTokenDetailed(token, {
        secret: 'token-key-1',
        issuer: 'sea.app',
        audience: 'admin',
        now: () => nowMs,
      })
    ).toEqual({ valid: false, reason: 'invalid_audience' });

    expect(
      await verifyTokenDetailed(token, {
        secret: 'token-key-1',
        issuer: 'sea.app',
        audience: 'api',
        now: () => nowMs + 61_000,
      })
    ).toEqual({ valid: false, reason: 'expired' });

    // Sanitize redirect paths against open-redirect vectors
    expect(sanitizeRedirectPath('/dashboard?tab=billing')).toBe('/dashboard?tab=billing');
    expect(sanitizeRedirectPath('https://evil.com/phish')).toBe('/');
    expect(sanitizeRedirectPath('//evil.com/phish')).toBe('/');
    expect(sanitizeRedirectPath('/foo\\evil')).toBe('/');
  });

  it('enforces CSRF on cookie mutations, allows cross-origin Bearer POSTs, prevents ISR poisoning & enforces requireAuth/requireRole', async () => {
    const secret = 'auth-guard-integration-secret';
    const isrStore = createMemoryIsrStore();
    let dashboardRenderCount = 0;

    const mgr = createSessionManager({ secret });
    const editorBearer = await mgr.createBearerToken({
      id: 'editor-1',
      email: 'ed@sea.dev',
      roles: ['editor', 'reader'],
    });
    const adminBearer = await mgr.createBearerToken({
      id: 'admin-1',
      email: 'adm@sea.dev',
      role: 'admin',
      roles: ['editor'],
    });

    const manifest: ServerManifest = {
      version: 1,
      base: '/',
      routes: [
        {
          id: 'dashboard',
          fullPath: '/dashboard',
          segments: [{ raw: 'dashboard', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'dash_cmp',
            component: () => '<main>Dashboard</main>' as unknown as Node,
          },
          loadServer: async () => ({
            // Intentionally misconfigured ISR on private route to verify AuthHandle safety override
            isr: { expiration: 120 },
            load: async (event) => {
              const { user } = requireAuth(event, { redirectTo: '/login' });
              dashboardRenderCount++;
              return { userId: user.id, dashboardRenderCount };
            },
          }),
        },
        {
          id: 'admin_panel',
          fullPath: '/admin',
          segments: [{ raw: 'admin', kind: 'static' }],
          score: 1_000_000,
          isIndex: false,
          isCatchAll: false,
          isNotFound: false,
          layoutChain: [],
          guardChain: [],
          meta: {},
          component: {
            kind: 'sync',
            id: 'admin_cmp',
            component: () => '<main>Admin</main>' as unknown as Node,
          },
          loadServer: async () => ({
            load: async (event) => {
              const { user } = requireRole(event, ['admin', 'editor'], {
                requireAll: true,
              });
              return { adminId: user.id };
            },
          }),
        },
      ],
      endpoints: [
        {
          id: 'auth_session',
          fullPath: '/api/session',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'session', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            POST: async (event) => {
              const auth = event.locals.auth as {
                signIn: (u: { id: string; role: string }) => Promise<string>;
              };
              const sid = await auth.signIn({ id: 'cookie-user', role: 'viewer' });
              return json({ sid });
            },
          }),
        },
        {
          id: 'mutate_item',
          fullPath: '/api/items',
          segments: [
            { raw: 'api', kind: 'static' },
            { raw: 'items', kind: 'static' },
          ],
          score: 1_000_000,
          isCatchAll: false,
          kind: 'endpoint',
          load: async () => ({
            POST: async (event) => {
              const { user } = requireAuth(event);
              return json({ updatedBy: user.id });
            },
          }),
        },
      ],
    };

    const addHeaderHandle: Handle = async ({ event, resolve }) => {
      const res = await resolve(event);
      res.headers.set('x-custom-mw', 'ok');
      return res;
    };

    const handler = createSeaHandler(manifest, {
      isr: { store: isrStore },
      hooks: {
        handle: sequence(
          createAuthHandle({ secret, cookie: { name: 'sea_auth' } }),
          addHeaderHandle
        ),
      },
    });

    // 1. Unauthenticated browser GET /dashboard -> 302 redirect to /login?next=%2Fdashboard
    const unauthPage = await handler(
      new Request('https://sec.sea.test/dashboard?view=compact', {
        headers: { accept: 'text/html' },
      })
    );
    expect(unauthPage.status).toBe(302);
    expect(unauthPage.headers.get('location')).toBe('/login?next=%2Fdashboard%3Fview%3Dcompact');

    // 2. Unauthenticated API request -> 401 JSON
    const unauthApi = await handler(
      new Request('https://sec.sea.test/api/items', {
        method: 'POST',
        headers: { accept: 'application/json' },
      })
    );
    expect(unauthApi.status).toBe(401);

    // 3. Sign in via cookie
    const signInRes = await handler(
      new Request('https://sec.sea.test/api/session', {
        method: 'POST',
        headers: { origin: 'https://sec.sea.test' },
      })
    );
    expect(signInRes.status).toBe(200);
    const cookieVal = extractSetCookieValue(signInRes, 'sea_auth')!;
    expect(cookieVal).toBeTruthy();

    // 4. Cross-site cookie mutation is blocked with 403 CSRF error
    const csrfBlocked = await handler(
      new Request('https://sec.sea.test/api/items', {
        method: 'POST',
        headers: {
          cookie: `sea_auth=${encodeURIComponent(cookieVal)}`,
          origin: 'https://evil.attacker',
          'sec-fetch-site': 'cross-site',
        },
      })
    );
    expect(csrfBlocked.status).toBe(403);

    // 5. Same-origin cookie mutation succeeds
    const sameOriginOk = await handler(
      new Request('https://sec.sea.test/api/items', {
        method: 'POST',
        headers: {
          cookie: `sea_auth=${encodeURIComponent(cookieVal)}`,
          origin: 'https://sec.sea.test',
        },
      })
    );
    expect(sameOriginOk.status).toBe(200);
    expect(await sameOriginOk.json()).toEqual({ updatedBy: 'cookie-user' });

    // 6. Cross-origin Bearer token POST is allowed cleanly (not cookie-CSRF vulnerable)
    const bearerMutation = await handler(
      new Request('https://sec.sea.test/api/items', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${editorBearer}`,
          origin: 'https://mobile-client.other',
        },
      })
    );
    expect(bearerMutation.status).toBe(200);
    expect(await bearerMutation.json()).toEqual({ updatedBy: 'editor-1' });

    // 7. Authenticated SSR page never caches into shared ISR (Cache-Control: private, no-store & Vary)
    const dash1 = await handler(
      new Request('https://sec.sea.test/dashboard', {
        headers: { authorization: `Bearer ${editorBearer}` },
      })
    );
    expect(dash1.status).toBe(200);
    expect(dash1.headers.get('cache-control')).toBe('private, no-store');
    expect(dash1.headers.get('vary')?.toLowerCase()).toContain('authorization');
    expect(dash1.headers.get('x-sea-cache')).toBeNull();
    expect(dash1.headers.get('x-custom-mw')).toBe('ok');

    const dash2 = await handler(
      new Request('https://sec.sea.test/dashboard', {
        headers: { authorization: `Bearer ${adminBearer}` },
      })
    );
    expect(dash2.status).toBe(200);
    // Must re-render per user, NOT serve editor's cached HTML
    expect(dashboardRenderCount).toBe(2);
    expect(await dash2.text()).toContain('"userId":"admin-1"');

    // 8. requireRole checks both missing role (403) and all required roles (200)
    const editorAdminDenied = await handler(
      new Request('https://sec.sea.test/admin', {
        headers: {
          authorization: `Bearer ${editorBearer}`,
          accept: 'application/json',
        },
      })
    );
    expect(editorAdminDenied.status).toBe(403);

    const adminAllowed = await handler(
      new Request('https://sec.sea.test/admin', {
        headers: { authorization: `Bearer ${adminBearer}` },
      })
    );
    expect(adminAllowed.status).toBe(200);
    expect(await adminAllowed.text()).toContain('"adminId":"admin-1"');
  });
});
