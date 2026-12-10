import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest';
import {
  buildPath,
  navigate,
  type KnownRoutePath,
  type NavigateOptions,
  type RouteParamsFor,
  type RouteQuery,
  type SeaRouteMap,
} from '@sea/router';
import { discoverRoutes, generateRouteTypes } from '@sea/router/discovery';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Phase 8: Type Safety, Module Augmentation & Package Isolation QA', () => {
  it('enforces fallback and conditional type contracts on SeaRouteMap helpers', () => {
    expectTypeOf<typeof navigate>().toBeFunction();
    expectTypeOf<typeof buildPath>().toBeFunction();
    expectTypeOf<KnownRoutePath>().toBeString();
    expectTypeOf<RouteParamsFor<'/users/:id'>>().toMatchTypeOf<Record<string, string>>();
    expectTypeOf<NavigateOptions<'/users/:id'>>().toBeObject();
    expectTypeOf<SeaRouteMap>().toBeObject();
    expectTypeOf<RouteQuery>().toMatchTypeOf<Record<string, string | string[]>>();
  });

  it('validates generated .sea/routes.d.ts SeaRouteMap augmentation with real tsc --noEmit', () => {
    const tmpDir = createTempDir('sea-router-typegen-');
    const pagesDir = path.join(tmpDir, 'src/pages');
    fs.mkdirSync(path.join(pagesDir, 'users'), { recursive: true });
    fs.mkdirSync(path.join(pagesDir, 'docs'), { recursive: true });

    fs.writeFileSync(path.join(pagesDir, 'index.sea'), '<template><div>Home</div></template>');
    fs.writeFileSync(path.join(pagesDir, 'users/[id].sea'), '<template><div>User</div></template>');
    fs.writeFileSync(path.join(pagesDir, 'docs/[...slug].sea'), '<template><div>Docs</div></template>');

    const discovered = discoverRoutes({ pagesDir });
    const dts = generateRouteTypes(discovered);

    const seaDir = path.join(tmpDir, '.sea');
    fs.mkdirSync(seaDir, { recursive: true });
    fs.writeFileSync(path.join(seaDir, 'routes.d.ts'), dts);

    fs.writeFileSync(
      path.join(tmpDir, 'app.ts'),
      `
import { buildPath, navigate, prefetch, type RouteParamsFor } from '@sea/router';

type UserParams = RouteParamsFor<'/users/:id'>;
const validUserParams: UserParams = { id: '42' };

// Valid typed route usages
void navigate('/');
void navigate('/users/:id', { params: validUserParams, query: { tab: 'posts' } });
void prefetch('/docs/*slug', { params: { slug: 'getting-started/ssr' } });
const built = buildPath('/users/:id', { params: { id: '99' } });
void built;

// Invalid param keys must fail type-checking via SeaRouteMap augmentation
// @ts-expect-error missing required "id" parameter
void navigate('/users/:id', { params: { wrongKey: '42' } });

// @ts-expect-error home route expects no dynamic parameters
const badHomeParams: RouteParamsFor<'/'> = { id: 'unexpected' };
void badHomeParams;
`
    );

    const tsconfig = {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        noUncheckedIndexedAccess: true,
        skipLibCheck: true,
        noEmit: true,
        paths: {
          '@sea/router': [path.join(repoRoot, 'packages/router/dist/index.d.ts')],
          '@sea/router/server': [path.join(repoRoot, 'packages/router/dist/server.d.ts')],
          '@sea/shared': [path.join(repoRoot, 'packages/shared/dist/index.d.ts')],
          '@sea/reactivity': [path.join(repoRoot, 'packages/reactivity/dist/index.d.ts')],
          '@sea/dom': [path.join(repoRoot, 'packages/dom/dist/index.d.ts')],
          '@sea/runtime': [path.join(repoRoot, 'packages/runtime/dist/index.d.ts')],
          '@sea/server': [path.join(repoRoot, 'packages/server/dist/index.d.ts')],
          '@sea/types': [path.join(repoRoot, 'packages/types/dist/index.d.ts')],
        },
      },
      include: ['.sea/routes.d.ts', 'app.ts'],
    };
    fs.writeFileSync(path.join(tmpDir, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));

    const tscBin = path.join(repoRoot, 'node_modules/typescript/bin/tsc');
    expect(() =>
      execFileSync(process.execPath, [tscBin, '-p', path.join(tmpDir, 'tsconfig.json')], {
        cwd: tmpDir,
        stdio: 'pipe',
      })
    ).not.toThrow();
  });

  it('keeps @sea/router client bundle free of Node/SSR code and core framework free of @sea/router', () => {
    const routerClientDist = path.join(repoRoot, 'packages/router/dist/index.mjs');
    const routerServerDist = path.join(repoRoot, 'packages/router/dist/server.mjs');
    const routerDiscoveryDist = path.join(repoRoot, 'packages/router/dist/discovery.mjs');

    expect(fs.existsSync(routerClientDist)).toBe(true);
    expect(fs.existsSync(routerServerDist)).toBe(true);
    expect(fs.existsSync(routerDiscoveryDist)).toBe(true);

    const clientCode = fs.readFileSync(routerClientDist, 'utf8');
    expect(clientCode).not.toContain('node:fs');
    expect(clientCode).not.toContain('node:path');
    expect(clientCode).not.toContain('@sea/server');

    // Verify core framework packages do NOT depend on @sea/router
    for (const corePkg of ['shared', 'reactivity', 'dom', 'runtime', 'server']) {
      const distFile = path.join(repoRoot, 'packages', corePkg, 'dist/index.mjs');
      const code = fs.readFileSync(distFile, 'utf8');
      expect(code).not.toContain('@sea/router');
    }

    // Verify npm pack contents cleanly include all three subpaths
    const packOut = execFileSync(
      'npm',
      ['pack', '--dry-run', '--json'],
      {
        cwd: path.join(repoRoot, 'packages/router'),
        encoding: 'utf8',
      }
    );
    const parsed = JSON.parse(packOut) as Array<{ files: Array<{ path: string }> }>;
    const filePaths = new Set(parsed[0]?.files.map((f) => f.path) ?? []);
    expect(filePaths.has('dist/index.mjs')).toBe(true);
    expect(filePaths.has('dist/core.mjs')).toBe(true);
    expect(filePaths.has('dist/discovery.mjs')).toBe(true);
    expect(filePaths.has('dist/server.mjs')).toBe(true);
    expect(filePaths.has('dist/index.d.ts')).toBe(true);
    expect(filePaths.has('dist/core.d.ts')).toBe(true);
    expect(filePaths.has('dist/discovery.d.ts')).toBe(true);
    expect(filePaths.has('dist/server.d.ts')).toBe(true);
    expect(filePaths.has('README.md')).toBe(true);
  });
});
