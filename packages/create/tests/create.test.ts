import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_PUBLIC_SCOPE, prepareCreateArgv, runCreateCli } from '@sea/create';
import { collectWorkspacePackages, stagePackages } from '../../../scripts/prepare-publish.mjs';

const tempDirs: string[] = [];
const WORKSPACE_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'packages/cli/package.json'), 'utf8')
).version as string;
const EXPECTED_RANGE = `^${WORKSPACE_VERSION}`;

function makeTempDir(prefix = 'sea-create-test-'): string {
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

describe('@sea/create / create-sea / @sea-fr/create', () => {
  it('prepares create argv defaulting to @sea-fr scope and stripping redundant create subcommand', () => {
    expect(DEFAULT_PUBLIC_SCOPE).toBe('@sea-fr');
    expect(prepareCreateArgv(['my-app'])).toEqual(['my-app', '--scope', '@sea-fr']);
    expect(prepareCreateArgv(['create', 'my-app', '--template', 'spa-tailwind'])).toEqual([
      'my-app',
      '--template',
      'spa-tailwind',
      '--scope',
      '@sea-fr',
    ]);
    expect(prepareCreateArgv(['my-app', '--scope', '@sea'])).toEqual([
      'my-app',
      '--scope',
      '@sea',
    ]);
    expect(prepareCreateArgv(['my-app', '--scope=@sea'])).toEqual([
      'my-app',
      '--scope=@sea',
    ]);
    expect(prepareCreateArgv(['--help'])).toEqual(['--help']);
  });

  it('scaffolds projects via runCreateCli with @sea-fr/* packages by default', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'npm-ready-app');
    const logs: string[] = [];
    const errors: string[] = [];

    const code = await runCreateCli(
      [projectDir, '--template', 'fullstack-tailwind', '--yes'],
      {
        log: (m) => logs.push(m),
        error: (m) => errors.push(m),
      }
    );

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(logs.join('\n')).toContain('scope: @sea-fr');

    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@sea-fr/runtime']).toBe(EXPECTED_RANGE);
    expect(pkg.dependencies['@sea-fr/kit']).toBe(EXPECTED_RANGE);
    expect(pkg.dependencies['@sea-fr/router']).toBe(EXPECTED_RANGE);
    expect(pkg.devDependencies['@sea-fr/cli']).toBe(EXPECTED_RANGE);
    expect(pkg.devDependencies['@sea-fr/types']).toBe(EXPECTED_RANGE);
    expect(pkg.devDependencies['@sea-fr/vite-plugin']).toBe(EXPECTED_RANGE);
    expect(pkg.devDependencies['@sea-fr/prettier-plugin-sea']).toBe(EXPECTED_RANGE);
    expect(pkg.devDependencies['prettier-plugin-sea']).toBeUndefined();

    const prettierrc = JSON.parse(fs.readFileSync(path.join(projectDir, '.prettierrc'), 'utf8'));
    expect(prettierrc.plugins).toEqual(['@sea-fr/prettier-plugin-sea']);

    const tsconfig = JSON.parse(fs.readFileSync(path.join(projectDir, 'tsconfig.json'), 'utf8'));
    expect(tsconfig.compilerOptions.types).toEqual(['@sea-fr/types/sea', '@sea-fr/types/sfc']);

    expect(fs.readFileSync(path.join(projectDir, 'sea.config.ts'), 'utf8')).toContain(
      "from '@sea-fr/kit/adapter-auto'"
    );
  });

  it('scaffolds deploy and mobile/PWA presets via runCreateCli with @sea-fr/* scope', async () => {
    const dir = makeTempDir();

    const cfDir = path.join(dir, 'cf-edge-app');
    const cfCode = await runCreateCli([cfDir, '--cloudflare', '--yes'], {
      log: () => {},
      error: () => {},
    });
    expect(cfCode).toBe(0);
    expect(fs.readFileSync(path.join(cfDir, 'sea.config.ts'), 'utf8')).toContain(
      "from '@sea-fr/kit/adapter-cloudflare'"
    );
    expect(fs.existsSync(path.join(cfDir, 'wrangler.toml'))).toBe(true);

    const pwaDir = path.join(dir, 'offline-app');
    const pwaCode = await runCreateCli([pwaDir, '--pwa', '--yes'], {
      log: () => {},
      error: () => {},
    });
    expect(pwaCode).toBe(0);
    const pwaPkg = JSON.parse(fs.readFileSync(path.join(pwaDir, 'package.json'), 'utf8'));
    expect(pwaPkg.dependencies['@sea-fr/runtime']).toBe(EXPECTED_RANGE);
    expect(pwaPkg.devDependencies['vite-plugin-pwa']).toBeTruthy();
    expect(fs.existsSync(path.join(pwaDir, 'public/pwa-192x192.png'))).toBe(true);

    const capDir = path.join(dir, 'pocket-app');
    const capCode = await runCreateCli([capDir, '--capacitor', '--yes'], {
      log: () => {},
      error: () => {},
    });
    expect(capCode).toBe(0);
    expect(fs.existsSync(path.join(capDir, 'capacitor.config.ts'))).toBe(true);
    const capPkg = JSON.parse(fs.readFileSync(path.join(capDir, 'package.json'), 'utf8'));
    expect(capPkg.dependencies['@sea-fr/runtime']).toBe(EXPECTED_RANGE);
    expect(capPkg.dependencies['@capacitor/core']).toBeTruthy();
  });

  it('executes staged `create-sea` / `@sea-fr/create` binary end-to-end and compiles & type-checks generated @sea-fr/* app', () => {
    const basePackages = collectWorkspacePackages();
    const { stagedMap, cleanup } = stagePackages(basePackages, {
      scope: '@sea-fr',
      includeCreateSeaAlias: true,
    });

    try {
      const stagedRoot = path.dirname(stagedMap.get('@sea-fr/cli')!.pkgDir);
      const nm = path.join(stagedRoot, 'node_modules');
      const nmSeaFr = path.join(nm, '@sea-fr');
      fs.mkdirSync(nmSeaFr, { recursive: true });

      for (const [pkgName, entry] of stagedMap.entries()) {
        if (pkgName.startsWith('@sea-fr/')) {
          const short = pkgName.slice('@sea-fr/'.length);
          fs.symlinkSync(entry.pkgDir, path.join(nmSeaFr, short), 'dir');
        } else {
          fs.symlinkSync(entry.pkgDir, path.join(nm, pkgName), 'dir');
        }
      }

      // Link shared runtime dependencies from monorepo root node_modules
      const rootNm = path.resolve(process.cwd(), 'node_modules');
      for (const dep of ['vite', 'typescript', 'prettier', 'magic-string', 'esbuild', '@babel']) {
        const srcDep = path.join(rootNm, dep);
        const destDep = path.join(nm, dep);
        if (fs.existsSync(srcDep) && !fs.existsSync(destDep)) {
          fs.symlinkSync(srcDep, destDep, 'dir');
        }
      }

      const appDir = path.join(stagedRoot, 'my-staged-app');
      const createSeaBin = path.join(stagedMap.get('create-sea')!.pkgDir, 'dist', 'bin.mjs');
      const scaffoldOutput = execFileSync(
        process.execPath,
        [createSeaBin, appDir, '--mode', 'spa', '--yes'],
        { encoding: 'utf8' }
      );
      expect(scaffoldOutput).toContain('scope: @sea-fr');

      const appPkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'));
      expect(appPkg.dependencies['@sea-fr/runtime']).toBe(EXPECTED_RANGE);
      expect(appPkg.dependencies['@sea/runtime']).toBeUndefined();

      // Run staged @sea-fr/cli `check --tsc` and `build` against the staged @sea-fr/* packages
      const stagedCliBin = path.join(stagedMap.get('@sea-fr/cli')!.pkgDir, 'dist', 'bin.mjs');
      const checkOut = execFileSync(process.execPath, [stagedCliBin, 'check', appDir, '--tsc'], {
        encoding: 'utf8',
      });
      expect(checkOut).toContain('Sea check passed');

      const lintOut = execFileSync(process.execPath, [stagedCliBin, 'lint', appDir], {
        encoding: 'utf8',
      });
      expect(lintOut).toContain('Sea lint passed');

      execFileSync(process.execPath, [stagedCliBin, 'build', appDir, '--outDir', 'dist'], {
        encoding: 'utf8',
      });
      expect(fs.existsSync(path.join(appDir, 'dist', 'index.html'))).toBe(true);
      const builtAssets = fs.readdirSync(path.join(appDir, 'dist', 'assets'));
      expect(builtAssets.some((f) => f.endsWith('.js'))).toBe(true);
      expect(builtAssets.some((f) => f.endsWith('.css'))).toBe(true);
    } finally {
      cleanup();
    }
  });
});
