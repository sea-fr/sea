import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build as viteBuild, type Plugin } from 'vite';
import sea from '../src/index';
import {
  collectClassifiedEnv,
  generateDynamicEnvModule,
  generateEnvDts,
  generateStaticEnvModule,
  VIRTUAL_ENV_DYNAMIC_PRIVATE,
  VIRTUAL_ENV_DYNAMIC_PUBLIC,
  VIRTUAL_ENV_STATIC_PRIVATE,
  VIRTUAL_ENV_STATIC_PUBLIC,
} from '../src/env';
import {
  createClientBoundaryError,
  isServerOnlySpecifier,
  VIRTUAL_SERVER_MANIFEST_ID,
} from '../src/guard';
import { buildFullstackProject } from '@sea/cli';

const tempDirs: string[] = [];

function makeTempProject(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-security-test-'));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@sea/vite-plugin — Security Boundary, @sea/env & Fullstack Build Pipeline', () => {
  it('correctly classifies server-only specifiers and enforces the client security boundary', () => {
    // Server-only specifiers
    expect(isServerOnlySpecifier(VIRTUAL_ENV_STATIC_PRIVATE)).toBe(true);
    expect(isServerOnlySpecifier(VIRTUAL_ENV_DYNAMIC_PRIVATE)).toBe(true);
    expect(isServerOnlySpecifier(VIRTUAL_SERVER_MANIFEST_ID)).toBe(true);
    expect(isServerOnlySpecifier('./db.server.ts')).toBe(true);
    expect(isServerOnlySpecifier('./db.server.js')).toBe(true);
    expect(isServerOnlySpecifier('./auth.server')).toBe(true);
    expect(isServerOnlySpecifier('src/hooks.server.ts')).toBe(true);
    expect(isServerOnlySpecifier('$lib/server/secret')).toBe(true);
    expect(isServerOnlySpecifier('$lib/server/database.ts')).toBe(true);

    // Public / Safe specifiers
    expect(isServerOnlySpecifier(VIRTUAL_ENV_STATIC_PUBLIC)).toBe(false);
    expect(isServerOnlySpecifier(VIRTUAL_ENV_DYNAMIC_PUBLIC)).toBe(false);
    expect(isServerOnlySpecifier('./button.sea')).toBe(false);
    expect(isServerOnlySpecifier('virtual:sea-routes')).toBe(false);
    expect(isServerOnlySpecifier('virtual:sea-router')).toBe(false);

    const boundaryErr = createClientBoundaryError('./db.server.ts', 'src/App.sea');
    expect(boundaryErr.message).toContain('Security boundary violation');
    expect(boundaryErr.message).toContain('db.server.ts');
  });

  it('classifies environment variables into static/dynamic public & private and generates .sea/env.d.ts', () => {
    const origEnv = { ...process.env };
    try {
      process.env.PUBLIC_API_URL = 'https://api.sea.dev';
      process.env.SEA_PUBLIC_APP_NAME = 'SeaKit App';
      process.env.DB_PASSWORD = 'super_secret_db_password_123';
      process.env.JWT_SECRET = 'jwt_secret_token_abc';

      const tempRoot = makeTempProject({
        '.env': 'PUBLIC_SITE_KEY=site_key_123\nSTRIPE_SECRET=sk_live_xyz\n',
      });

      const { publicEnv, privateEnv } = collectClassifiedEnv(tempRoot, 'development');

      // Public vars contain public prefixes
      expect(publicEnv.PUBLIC_API_URL).toBe('https://api.sea.dev');
      expect(publicEnv.SEA_PUBLIC_APP_NAME).toBe('SeaKit App');
      expect(publicEnv.PUBLIC_SITE_KEY).toBe('site_key_123');
      expect(publicEnv.DB_PASSWORD).toBeUndefined();

      // Private vars contain secret keys
      expect(privateEnv.DB_PASSWORD).toBe('super_secret_db_password_123');
      expect(privateEnv.JWT_SECRET).toBe('jwt_secret_token_abc');
      expect(privateEnv.STRIPE_SECRET).toBe('sk_live_xyz');

      // Generated static modules
      const staticPubMod = generateStaticEnvModule(publicEnv);
      expect(staticPubMod).toContain('export const PUBLIC_API_URL = "https://api.sea.dev";');
      expect(staticPubMod).not.toContain('super_secret_db_password_123');

      const staticPrivMod = generateStaticEnvModule(privateEnv);
      expect(staticPrivMod).toContain('export const DB_PASSWORD = "super_secret_db_password_123";');

      // Generated dynamic modules
      const dynPubMod = generateDynamicEnvModule(true, 'PUBLIC_');
      expect(dynPubMod).toContain('export const env = new Proxy');
      expect(dynPubMod).toContain('PUBLIC_');

      const dynPrivMod = generateDynamicEnvModule(false);
      expect(dynPrivMod).toContain('export const env = new Proxy');

      // TypeScript declarations (.sea/env.d.ts)
      const dts = generateEnvDts(publicEnv, privateEnv);
      expect(dts).toContain("declare module '@sea/env/static/public'");
      expect(dts).toContain("declare module '@sea/env/static/private'");
      expect(dts).toContain("declare module '@sea/env/dynamic/public'");
      expect(dts).toContain("declare module '@sea/env/dynamic/private'");
      expect(dts).toContain('export const PUBLIC_API_URL: string;');
      expect(dts).toContain('export const DB_PASSWORD: string;');
    } finally {
      process.env = origEnv;
    }
  });

  it('fails Vite client build when client-side code attempts to import server-only code', async () => {
    const root = makeTempProject({
      'index.html': '<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>',
      'src/main.ts': `import { SECRET_KEY } from './db.server';\nconsole.log(SECRET_KEY);`,
      'src/db.server.ts': `export const SECRET_KEY = 'super_secret';`,
    });

    let buildFailed = false;
    let errorMessage = '';

    try {
      await viteBuild({
        root,
        logLevel: 'silent',
        plugins: [sea({ enforceServerBoundary: true }) as Plugin],
        build: {
          outDir: path.join(root, 'dist'),
          write: false,
        },
      });
    } catch (err: unknown) {
      buildFailed = true;
      errorMessage = (err as Error).message;
    }

    expect(buildFailed).toBe(true);
    expect(errorMessage).toContain('Security boundary violation');
    expect(errorMessage).toContain('db.server');
  });

  it('runs buildFullstackProject through client bundling, SSR bundling, prerender crawler, and adapter', async () => {
    const root = makeTempProject({
      'sea.config.ts': `import { defineConfig } from '@sea/kit'; export default defineConfig({});`,
      'index.html': '<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.ts"></script></body></html>',
      'src/main.ts': `import { mount } from '@sea/runtime'; import router, { RouterView } from 'virtual:sea-router'; mount(() => RouterView({ router }), document.getElementById('app')!);`,
      'src/pages/layout.sea': '<template><nav><a href="/">Home</a> | <a href="/about">About</a></nav><slot /></template>',
      'src/pages/index.sea': '<template><h1>Welcome Home</h1></template>',
      'src/pages/index.server.ts': 'export const prerender = true; export const load = async () => ({ title: "Home" });',
      'src/pages/about.sea': '<template><h1>About Us</h1></template>',
      'src/pages/about.server.ts': 'export const prerender = true; export const load = async () => ({ title: "About" });',
      'src/pages/api/status.ts': 'export const GET = async () => new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });',
    });

    // Symlink workspace @sea/* packages and vite into temp project
    const nm = path.join(root, 'node_modules');
    const nmSea = path.join(nm, '@sea');
    fs.mkdirSync(nmSea, { recursive: true });
    for (const pkg of ['shared', 'reactivity', 'dom', 'runtime', 'compiler', 'router', 'kit', 'server', 'vite-plugin', 'interop', 'types']) {
      const pkgSrc = path.resolve(process.cwd(), 'packages', pkg);
      if (fs.existsSync(pkgSrc)) {
        fs.symlinkSync(pkgSrc, path.join(nmSea, pkg), 'dir');
      }
    }
    for (const dep of ['vite', 'magic-string']) {
      const depSrc = path.resolve(process.cwd(), 'node_modules', dep);
      if (fs.existsSync(depSrc)) {
        fs.symlinkSync(depSrc, path.join(nm, dep), 'dir');
      }
    }

    const result = await buildFullstackProject({
      root,
      adapter: 'node',
    });

    expect(result.adapterName).toBe('@sea/kit/adapter-node');
    expect(result.prerenderedCount).toBeGreaterThanOrEqual(2);

    // Verify output structure in build directory
    const buildDir = path.join(root, 'build');
    expect(fs.existsSync(path.join(buildDir, 'index.js'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'client'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'server/manifest.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'server/routes.manifest.json'))).toBe(true);
    const staticManifest = JSON.parse(
      fs.readFileSync(path.join(buildDir, 'server/routes.manifest.json'), 'utf8')
    );
    expect(staticManifest.zeroFs).toBe(true);
    expect(staticManifest.staticRoutes['/']).toBeDefined();
    expect(staticManifest.staticRoutes['/about']).toBeDefined();
    expect(fs.existsSync(path.join(buildDir, 'prerendered/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/__data.json'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/about/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(buildDir, 'prerendered/about/__data.json'))).toBe(true);
  });
});
