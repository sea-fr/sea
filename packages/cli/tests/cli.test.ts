import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkProject,
  detectCliPackageScope,
  formatProject,
  normalizePackageScope,
  parseCliArgs,
  resolveTemplateId,
  runCli,
  scaffoldProject,
  scaffoldProjectDetailed,
  STARTER_TEMPLATES,
} from '@sea/cli';
import { SEA_TEMPLATE_VERSION } from '../src/templates';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@sea/cli', () => {
  it('parses CLI commands and options cleanly', () => {
    const devArgs = parseCliArgs(['dev', './playground', '--port', '4173', '--host', '0.0.0.0', '--open']);
    expect(devArgs).toMatchObject({
      command: 'dev',
      target: './playground',
      port: 4173,
      host: '0.0.0.0',
      open: true,
    });

    const checkArgs = parseCliArgs(['check', '.', '--strict', '--tsc']);
    expect(checkArgs).toMatchObject({
      command: 'check',
      target: '.',
      strict: true,
      tsc: true,
    });

    const formatArgs = parseCliArgs(['format', './src', '--check']);
    expect(formatArgs).toMatchObject({
      command: 'format',
      target: './src',
      check: true,
    });

    const lintArgs = parseCliArgs(['lint', '.', '--strict', '--fix']);
    expect(lintArgs).toMatchObject({
      command: 'lint',
      target: '.',
      strict: true,
      fix: true,
    });

    const benchArgs = parseCliArgs(['bench', 'dom']);
    expect(benchArgs).toMatchObject({
      command: 'bench',
      target: 'dom',
    });

    const createArgs = parseCliArgs([
      'create',
      './my-portal',
      '--mode',
      'fullstack',
      '--tailwind',
      '--scope',
      '@sea-fr',
      '-y',
    ]);
    expect(createArgs).toMatchObject({
      command: 'create',
      target: './my-portal',
      mode: 'fullstack',
      template: 'tailwind',
      scope: '@sea-fr',
      yes: true,
    });

    expect(parseCliArgs(['create', 'app', '--scope=sea-fr']).scope).toBe('sea-fr');
    expect(parseCliArgs(['create', 'app', '--pwa']).template).toBe('spa-pwa');
    expect(parseCliArgs(['create', 'app', '--capacitor']).template).toBe('spa-capacitor');
    expect(parseCliArgs(['create', 'app', '--mobile']).template).toBe('spa-capacitor');
    expect(parseCliArgs(['create', 'app', '--docker']).deploy).toBe('docker');
    expect(parseCliArgs(['create', 'app', '--cloudflare']).deploy).toBe('cloudflare');
    expect(parseCliArgs(['create', 'app', '--node']).deploy).toBe('node');
    expect(parseCliArgs(['create', 'app', '--deploy=docker']).deploy).toBe('docker');
    expect(normalizePackageScope('sea-fr')).toBe('@sea-fr');
    expect(normalizePackageScope('canonical')).toBe('@sea');
    expect(() => normalizePackageScope('invalid scope!')).toThrow(/Invalid Sea package scope/);
  });

  it('resolves SPA, Mobile/PWA, and Fullstack deploy starter template aliases accurately', () => {
    expect(resolveTemplateId(undefined, 'spa')).toBe('spa');
    expect(resolveTemplateId(undefined, 'fullstack')).toBe('fullstack');
    expect(resolveTemplateId('tailwind', 'spa')).toBe('spa-tailwind');
    expect(resolveTemplateId('tailwind', 'fullstack')).toBe('fullstack-tailwind');
    expect(resolveTemplateId('dashboard')).toBe('spa-dashboard');
    expect(resolveTemplateId('auth-db')).toBe('fullstack-auth-db');
    expect(resolveTemplateId('pwa')).toBe('spa-pwa');
    expect(resolveTemplateId('offline-first')).toBe('spa-pwa');
    expect(resolveTemplateId('capacitor')).toBe('spa-capacitor');
    expect(resolveTemplateId('mobile')).toBe('spa-capacitor');
    expect(resolveTemplateId('docker')).toBe('fullstack-docker');
    expect(resolveTemplateId('cloudflare')).toBe('fullstack-cloudflare');
    expect(resolveTemplateId('cf')).toBe('fullstack-cloudflare');
    expect(resolveTemplateId('node')).toBe('fullstack-node');
  });

  it('scaffolds production deploy adapters (Docker, Cloudflare, Node) and --deploy overlays', async () => {
    const dir = makeTempDir();

    // 1. --docker shortcut defaults to fullstack-docker
    const dockerDir = path.join(dir, 'docker-app');
    const dockerLogs: string[] = [];
    const dockerCode = await runCli(['create', dockerDir, '--docker', '-y'], {
      log: (m) => dockerLogs.push(m),
    });
    expect(dockerCode).toBe(0);
    expect(dockerLogs.join('\n')).toContain('Created fullstack Sea project (fullstack-docker)');
    expect(dockerLogs.join('\n')).toContain('docker:build');
    expect(fs.readFileSync(path.join(dockerDir, 'Dockerfile'), 'utf8')).toContain(
      'CMD ["node", "build/index.js"]'
    );
    expect(fs.existsSync(path.join(dockerDir, '.dockerignore'))).toBe(true);
    expect(fs.existsSync(path.join(dockerDir, 'docker-compose.yml'))).toBe(true);
    expect(fs.readFileSync(path.join(dockerDir, 'sea.config.ts'), 'utf8')).toContain(
      'adapterNode'
    );

    // 2. --cloudflare shortcut defaults to fullstack-cloudflare
    const cfDir = path.join(dir, 'cf-app');
    const cfCode = await runCli(['create', cfDir, '--cloudflare', '-y'], { log: () => {} });
    expect(cfCode).toBe(0);
    expect(fs.readFileSync(path.join(cfDir, 'wrangler.toml'), 'utf8')).toContain(
      'pages_build_output_dir = ".cloudflare"'
    );
    expect(fs.readFileSync(path.join(cfDir, 'sea.config.ts'), 'utf8')).toContain(
      'adapterCloudflare'
    );
    const cfPkg = JSON.parse(fs.readFileSync(path.join(cfDir, 'package.json'), 'utf8'));
    expect(cfPkg.scripts.build).toBe('sea build --adapter cloudflare');
    expect(cfPkg.devDependencies.wrangler).toBeTruthy();

    // 3. --node shortcut defaults to fullstack-node
    const nodeDir = path.join(dir, 'node-app');
    const nodeCode = await runCli(['create', nodeDir, '--node', '-y'], { log: () => {} });
    expect(nodeCode).toBe(0);
    expect(fs.existsSync(path.join(nodeDir, '.env.example'))).toBe(true);
    expect(fs.readFileSync(path.join(nodeDir, 'sea.config.ts'), 'utf8')).toContain(
      'adapterNode'
    );

    // 4. --deploy overlay works with existing templates (e.g. fullstack-auth-db + --deploy docker, spa + --deploy docker)
    const authDockerDir = path.join(dir, 'auth-docker');
    const authDockerResult = scaffoldProjectDetailed(authDockerDir, {
      template: 'fullstack-auth-db',
      deploy: 'docker',
    });
    expect(authDockerResult.templateId).toBe('fullstack-auth-db');
    expect(authDockerResult.deploy).toBe('docker');
    expect(fs.existsSync(path.join(authDockerDir, 'Dockerfile'))).toBe(true);
    expect(fs.existsSync(path.join(authDockerDir, 'drizzle.config.ts'))).toBe(true);
    expect(fs.readFileSync(path.join(authDockerDir, 'sea.config.ts'), 'utf8')).toContain(
      'adapterNode'
    );

    const spaDockerDir = path.join(dir, 'spa-docker');
    const spaDockerResult = scaffoldProjectDetailed(spaDockerDir, {
      mode: 'spa',
      deploy: 'docker',
    });
    expect(spaDockerResult.templateId).toBe('spa');
    expect(fs.readFileSync(path.join(spaDockerDir, 'Dockerfile'), 'utf8')).toContain('nginx');
  });

  it('scaffolds offline-first PWA (`spa-pwa`) and Capacitor mobile (`spa-capacitor`) with valid PNG icons', async () => {
    const dir = makeTempDir();
    const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    // 1. Offline-first PWA
    const pwaDir = path.join(dir, 'my-offline-pwa');
    const pwaCode = await runCli(['create', pwaDir, '--pwa', '-y'], { log: () => {} });
    expect(pwaCode).toBe(0);

    const pwaVite = fs.readFileSync(path.join(pwaDir, 'vite.config.ts'), 'utf8');
    expect(pwaVite).toContain('VitePWA');
    expect(pwaVite).toContain("display: 'standalone'");
    expect(pwaVite).toContain('devOptions');
    expect(fs.readFileSync(path.join(pwaDir, 'index.html'), 'utf8')).toContain(
      'apple-touch-icon'
    );
    expect(fs.existsSync(path.join(pwaDir, 'src/components/PWAInstallButton.sea'))).toBe(true);
    expect(fs.existsSync(path.join(pwaDir, 'src/components/OfflineIndicator.sea'))).toBe(true);
    expect(fs.readFileSync(path.join(pwaDir, 'src/App.sea'), 'utf8')).toContain(
      '<PWAInstallButton'
    );
    for (const iconRel of [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
    ]) {
      const iconBuf = fs.readFileSync(path.join(pwaDir, iconRel));
      expect(iconBuf.subarray(0, 8).equals(pngMagic), `${iconRel} valid PNG`).toBe(true);
    }

    // 2. Capacitor Mobile wrapper
    const capDir = path.join(dir, 'sea-pocket');
    const capLogs: string[] = [];
    const capCode = await runCli(['create', capDir, '--mobile', '-y'], {
      log: (m) => capLogs.push(m),
    });
    expect(capCode).toBe(0);
    expect(capLogs.join('\n')).toContain('mobile:sync');

    const capPkg = JSON.parse(fs.readFileSync(path.join(capDir, 'package.json'), 'utf8'));
    expect(capPkg.dependencies['@capacitor/core']).toBeTruthy();
    expect(capPkg.devDependencies['@capacitor/cli']).toBeTruthy();
    expect(capPkg.scripts['mobile:android']).toContain('cap open android');
    expect(capPkg.scripts['mobile:ios']).toContain('cap open ios');
    expect(fs.readFileSync(path.join(capDir, 'capacitor.config.ts'), 'utf8')).toContain(
      "webDir: 'dist'"
    );
    expect(fs.readFileSync(path.join(capDir, 'index.html'), 'utf8')).toContain(
      'viewport-fit=cover'
    );
    expect(
      fs.readFileSync(path.join(capDir, 'public/icon.png')).subarray(0, 8).equals(pngMagic)
    ).toBe(true);
  });

  it('scaffolds a new Sea project with .sea and .prettierrc and passes `sea check` & `sea lint` cleanly', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'hello-sea');
    const created = scaffoldProject(projectDir, 'hello-sea');
    expect(created).toContain('src/App.sea');
    expect(created).toContain('.prettierrc');
    expect(created).toContain('vite.config.ts');

    const logs: string[] = [];
    const errors: string[] = [];
    const exitCode = await runCli(['check', projectDir], {
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
    });

    expect(exitCode).toBe(0);
    expect(errors).toEqual([]);
    expect(logs.join('\n')).toContain('1 .sea file(s)');

    const lintLogs: string[] = [];
    const lintErrors: string[] = [];
    const lintCode = await runCli(['lint', projectDir], {
      log: (m) => lintLogs.push(m),
      error: (m) => lintErrors.push(m),
    });
    expect(lintCode).toBe(0);
    expect(lintErrors).toEqual([]);
    expect(lintLogs.join('\n')).toContain('0 formatting issues');
  });

  it('formats unformatted .sea files via `sea format` and enforces formatting in `sea lint`', async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.prettierrc'),
      JSON.stringify({ plugins: ['prettier-plugin-sea'], singleQuote: true, semi: true }),
      'utf8'
    );
    const messyFile = path.join(dir, 'src/Widget.sea');
    fs.writeFileSync(
      messyFile,
      `<style>
.box{color:blue;}
</style>
<template><div class="box"><span>{ count }</span></div></template>
<script lang="ts">
let count=state(0)
</script>`,
      'utf8'
    );

    const checkBefore = await formatProject(dir, { check: true });
    expect(checkBefore.filesChecked).toBe(1);
    expect(checkBefore.changedFiles).toHaveLength(1);

    const lintFailLogs: string[] = [];
    const lintFailErrors: string[] = [];
    const lintFailCode = await runCli(['lint', dir], {
      log: (m) => lintFailLogs.push(m),
      error: (m) => lintFailErrors.push(m),
    });
    expect(lintFailCode).toBe(1);
    expect(lintFailErrors.join('\n')).toContain('Formatting issue');

    const fmtLogs: string[] = [];
    const fmtErrors: string[] = [];
    const fmtCode = await runCli(['format', dir], {
      log: (m) => fmtLogs.push(m),
      error: (m) => fmtErrors.push(m),
    });
    expect(fmtCode).toBe(0);
    expect(fmtErrors).toEqual([]);
    expect(fmtLogs.join('\n')).toContain('Formatted 1 of 1 .sea file(s)');

    const formattedSource = fs.readFileSync(messyFile, 'utf8');
    expect(formattedSource).toContain(`<script lang="ts">\n  let count = state(0);\n</script>`);
    expect(formattedSource).toContain(`.box {\n    color: blue;\n  }`);

    const checkAfterCode = await runCli(['format', dir, '--check']);
    expect(checkAfterCode).toBe(0);

    // Mess it up again and verify `sea lint --fix` auto-fixes and passes
    fs.writeFileSync(messyFile, `<script>let   x=state( 1 )</script><template><p>{x}</p></template>`, 'utf8');
    const fixCode = await runCli(['lint', dir, '--fix']);
    expect(fixCode).toBe(0);
  });

  it('reports formatted .sea compiler diagnostics and exits with code 1 when invalid', async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'src/Broken.sea'),
      `<script lang="ts">
  let { name }: { name: string } = props();
  name = 'illegal';
</script>
<template><p>{name}</p></template>
`,
      'utf8'
    );

    const report = checkProject(dir);
    expect(report.filesChecked).toBe(1);
    expect(report.errors).toBe(1);
    expect(report.formatted[0]).toContain('SEA301');

    const logs: string[] = [];
    const errors: string[] = [];
    const code = await runCli(['check', dir], {
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
    });
    expect(code).toBe(1);
    expect(errors.join('\n')).toContain('SEA301');
  });

  it('builds a real .sea application bundle via `sea build` and Vite', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'build-sea');
    scaffoldProject(projectDir, 'build-sea');

    // Symlink workspace @sea/* packages and Vite/compiler deps into temp project's node_modules
    const nm = path.join(projectDir, 'node_modules');
    const nmSea = path.join(nm, '@sea');
    const nmBabel = path.join(nm, '@babel');
    fs.mkdirSync(nmSea, { recursive: true });
    fs.mkdirSync(nmBabel, { recursive: true });
    for (const pkg of ['shared', 'reactivity', 'dom', 'runtime', 'compiler', 'vite-plugin']) {
      fs.symlinkSync(
        path.resolve(process.cwd(), 'packages', pkg),
        path.join(nmSea, pkg),
        'dir'
      );
    }
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/vite'),
      path.join(nm, 'vite'),
      'dir'
    );
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/magic-string'),
      path.join(nm, 'magic-string'),
      'dir'
    );
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/@babel/parser'),
      path.join(nmBabel, 'parser'),
      'dir'
    );

    const exitCode = await runCli(['build', projectDir, '--outDir', 'dist']);
    expect(exitCode).toBe(0);

    const distAssets = path.join(projectDir, 'dist/assets');
    expect(fs.existsSync(path.join(projectDir, 'dist/index.html'))).toBe(true);
    const assetFiles = fs.readdirSync(distAssets);
    expect(assetFiles.some((f) => f.endsWith('.js'))).toBe(true);
    expect(assetFiles.some((f) => f.endsWith('.css'))).toBe(true);
  });

  it('type-checks .sea files via `sea check --tsc` and accurately remaps TypeScript diagnostics', async () => {
    const dir = makeTempDir();
    const projectDir = path.join(dir, 'typecheck-test');
    scaffoldProject(projectDir, 'typecheck-test');

    const nm = path.join(projectDir, 'node_modules');
    const nmSea = path.join(nm, '@sea');
    const nmBabel = path.join(nm, '@babel');
    fs.mkdirSync(nmSea, { recursive: true });
    fs.mkdirSync(nmBabel, { recursive: true });
    for (const pkg of ['shared', 'reactivity', 'dom', 'runtime', 'compiler', 'types', 'cli']) {
      fs.symlinkSync(
        path.resolve(process.cwd(), 'packages', pkg),
        path.join(nmSea, pkg),
        'dir'
      );
    }
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/typescript'),
      path.join(nm, 'typescript'),
      'dir'
    );
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/@babel/parser'),
      path.join(nmBabel, 'parser'),
      'dir'
    );

    // 1. Scaffolded project passes check with --tsc
    const cleanReport = checkProject(projectDir, { tsc: true });
    expect(cleanReport.errors).toBe(0);
    expect(cleanReport.tscOk).toBe(true);

    // 2. Introduce TS error in <script lang="ts"> and verify remapped file:line:col
    const appSea = path.join(projectDir, 'src/App.sea');
    fs.writeFileSync(
      appSea,
      `<script lang="ts">
  let text: string = 12345;
  let count = state(0);
</script>
<template>
  <p>{text}: {count}</p>
</template>
`,
      'utf8'
    );

    const failReport = checkProject(projectDir, { tsc: true });
    expect(failReport.tscOk).toBe(false);
    expect(failReport.errors).toBeGreaterThan(0);
    expect(failReport.tscOutput).toMatch(/src[/\\]App\.sea:2:7 - error TS2322/);

    // 3. Introduce TS error in <template> expression and verify remapped line
    fs.writeFileSync(
      appSea,
      `<script lang="ts">
  let count = state(0);
</script>
<template>
  <p>{count.toUpperCase()}</p>
</template>
`,
      'utf8'
    );

    const tmplFailReport = checkProject(projectDir, { tsc: true });
    expect(tmplFailReport.tscOk).toBe(false);
    expect(tmplFailReport.tscOutput).toMatch(/src[/\\]App\.sea:5:13 - error TS2339/);
  });

  it('prompts user to choose SPA or Fullstack and variant during interactive `sea create`', async () => {
    const dir = makeTempDir();
    const fullstackDir = path.join(dir, 'saas-starter');
    const answers = ['2', '3']; // 2 = Fullstack, 3 = fullstack-auth-db
    const logs: string[] = [];
    const errors: string[] = [];

    const exitCode = await runCli(['create', fullstackDir], {
      log: (m) => logs.push(m),
      error: (m) => errors.push(m),
      prompt: async () => answers.shift() ?? '1',
    });

    expect(exitCode).toBe(0);
    expect(errors).toEqual([]);
    expect(logs.join('\n')).toContain('Created fullstack Sea project (fullstack-auth-db)');
    expect(fs.existsSync(path.join(fullstackDir, 'src/lib/server/auth.ts'))).toBe(true);
    expect(fs.existsSync(path.join(fullstackDir, 'drizzle.config.ts'))).toBe(true);

    const spaDir = path.join(dir, 'ops-dash');
    const spaAnswers = ['1', '3']; // 1 = SPA, 3 = spa-dashboard
    const spaLogs: string[] = [];
    const spaCode = await runCli(['create', spaDir], {
      log: (m) => spaLogs.push(m),
      error: (m) => errors.push(m),
      prompt: async () => spaAnswers.shift() ?? '1',
    });

    expect(spaCode).toBe(0);
    expect(spaLogs.join('\n')).toContain('Created spa Sea project (spa-dashboard)');
    expect(fs.existsSync(path.join(spaDir, 'src/pages/Overview.sea'))).toBe(true);
  });

  it('scaffolds every official SPA and Fullstack template and passes `sea lint` with 0 errors', async () => {
    const dir = makeTempDir();

    for (const tpl of STARTER_TEMPLATES) {
      const projectDir = path.join(dir, `proj-${tpl.id}`);
      const result = scaffoldProjectDetailed(projectDir, {
        mode: tpl.mode,
        template: tpl.id,
      });
      expect(result.templateId).toBe(tpl.id);
      expect(result.mode).toBe(tpl.mode);
      expect(fs.existsSync(path.join(projectDir, 'package.json'))).toBe(true);
      expect(fs.existsSync(path.join(projectDir, '.prettierrc'))).toBe(true);

      const lintLogs: string[] = [];
      const lintErrors: string[] = [];
      const lintCode = await runCli(['lint', projectDir], {
        log: (m) => lintLogs.push(m),
        error: (m) => lintErrors.push(m),
      });

      expect(lintErrors, `Template ${tpl.id} lint errors:\n${lintErrors.join('\n')}`).toEqual([]);
      expect(lintCode, `Template ${tpl.id} failed sea lint`).toBe(0);
      expect(lintLogs.join('\n')).toContain('0 formatting issues');
    }
  });

  it('auto-detects CLI scope from package manifest and rewrites all starter templates to @sea-fr/*', async () => {
    const dir = makeTempDir();

    const scopedPkgManifest = path.join(dir, 'scoped-package.json');
    fs.writeFileSync(scopedPkgManifest, JSON.stringify({ name: '@sea-fr/cli' }), 'utf8');
    expect(detectCliPackageScope(scopedPkgManifest)).toBe('@sea-fr');

    const canonicalPkgManifest = path.join(dir, 'canonical-package.json');
    fs.writeFileSync(canonicalPkgManifest, JSON.stringify({ name: '@sea/cli' }), 'utf8');
    expect(detectCliPackageScope(canonicalPkgManifest)).toBe('@sea');

    for (const tpl of STARTER_TEMPLATES) {
      const projectDir = path.join(dir, `scoped-${tpl.id}`);
      const logs: string[] = [];
      const errors: string[] = [];
      const code = await runCli(
        ['create', projectDir, '--mode', tpl.mode, '--template', tpl.id, '--scope', '@sea-fr', '-y'],
        {
          log: (m) => logs.push(m),
          error: (m) => errors.push(m),
        }
      );

      expect(code, `Scoped create failed for ${tpl.id}: ${errors.join('\n')}`).toBe(0);
      expect(logs.join('\n')).toContain('scope: @sea-fr');

      const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
      const expectedRange = `^${SEA_TEMPLATE_VERSION}`;
      expect(pkg.version).toBe(SEA_TEMPLATE_VERSION);
      expect(pkg.devDependencies['@sea-fr/cli']).toBe(expectedRange);
      expect(pkg.devDependencies['@sea-fr/types']).toBe(expectedRange);
      expect(pkg.devDependencies['@sea-fr/vite-plugin']).toBe(expectedRange);
      expect(pkg.devDependencies['@sea-fr/prettier-plugin-sea']).toBe(expectedRange);
      expect(pkg.devDependencies['prettier-plugin-sea']).toBeUndefined();
      expect(Object.keys(pkg.dependencies).some((d) => d.startsWith('@sea/'))).toBe(false);

      const prettierrc = JSON.parse(fs.readFileSync(path.join(projectDir, '.prettierrc'), 'utf8'));
      expect(prettierrc.plugins).toEqual(['@sea-fr/prettier-plugin-sea']);

      const tsconfig = JSON.parse(fs.readFileSync(path.join(projectDir, 'tsconfig.json'), 'utf8'));
      expect(tsconfig.compilerOptions.types).toEqual(['@sea-fr/types/sea', '@sea-fr/types/sfc']);

      const viteConfig = fs.readFileSync(path.join(projectDir, 'vite.config.ts'), 'utf8');
      expect(viteConfig).toContain("import sea from '@sea-fr/vite-plugin'");

      if (tpl.id === 'fullstack-auth-db') {
        expect(pkg.dependencies['@sea-fr/kit']).toBe(expectedRange);
        expect(pkg.dependencies['@sea-fr/forms']).toBe(expectedRange);
        expect(pkg.dependencies['drizzle-orm']).toBeTruthy();
        expect(pkg.dependencies['sea-auth']).toBeUndefined();
        expect(pkg.dependencies['@sea-auth/seakit']).toBeUndefined();
        expect(fs.readFileSync(path.join(projectDir, 'src/lib/server/auth.ts'), 'utf8')).toContain(
          "from '@sea-fr/kit/auth'"
        );
        expect(fs.readFileSync(path.join(projectDir, 'src/db/index.ts'), 'utf8')).not.toContain(
          '@sea-fr/env'
        );
      }

      if (tpl.id === 'fullstack-production') {
        expect(pkg.dependencies['@sea-fr/forms']).toBe(expectedRange);
        expect(pkg.dependencies['@sea-fr/i18n']).toBe(expectedRange);
        expect(pkg.dependencies['@sea-fr/kit']).toBe(expectedRange);
        expect(fs.readFileSync(path.join(projectDir, 'src/hooks.server.ts'), 'utf8')).toContain(
          "from '@sea-fr/kit/auth'"
        );
        expect(fs.readFileSync(path.join(projectDir, 'src/lib/server/db.ts'), 'utf8')).not.toContain(
          '@sea-fr/env'
        );
      }

      const lintCode = await runCli(['lint', projectDir], { log: () => {}, error: () => {} });
      expect(lintCode, `Scoped template ${tpl.id} failed sea lint`).toBe(0);
    }

    const prodFlagDir = path.join(dir, 'prod-shortcut');
    const prodLogs: string[] = [];
    const prodCode = await runCli(['create', prodFlagDir, '--production', '--scope', '@sea-fr', '-y'], {
      log: (m) => prodLogs.push(m),
      error: () => {},
    });
    expect(prodCode).toBe(0);
    expect(prodLogs.join('\n')).toContain('Created fullstack Sea project (fullstack-production)');
  });

  it('runs standalone `sea-check` CLI with generateTypecheckModule, --json, --no-tsc, --emit-typecheck, and binary routing', async () => {
    const { execFileSync } = await import('node:child_process');
    const { generateProjectTypecheckModules, parseSeaCheckArgs, runSeaCheckCli } = await import(
      '@sea/cli'
    );

    expect(parseSeaCheckArgs(['./src', '--strict', '--json', '--emit-typecheck'])).toEqual({
      target: './src',
      strict: true,
      tsc: true,
      emitTypecheck: true,
      json: true,
      quiet: false,
      help: false,
      version: false,
    });
    expect(parseSeaCheckArgs(['--no-tsc']).tsc).toBe(false);

    const dir = makeTempDir();
    const projectDir = path.join(dir, 'sea-check-proj');
    scaffoldProject(projectDir, 'sea-check-proj');

    const nm = path.join(projectDir, 'node_modules');
    const nmSea = path.join(nm, '@sea');
    const nmBabel = path.join(nm, '@babel');
    fs.mkdirSync(nmSea, { recursive: true });
    fs.mkdirSync(nmBabel, { recursive: true });
    for (const pkg of ['shared', 'reactivity', 'dom', 'runtime', 'compiler', 'types', 'cli']) {
      fs.symlinkSync(
        path.resolve(process.cwd(), 'packages', pkg),
        path.join(nmSea, pkg),
        'dir'
      );
    }
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/typescript'),
      path.join(nm, 'typescript'),
      'dir'
    );
    fs.symlinkSync(
      path.resolve(process.cwd(), 'node_modules/@babel/parser'),
      path.join(nmBabel, 'parser'),
      'dir'
    );

    // 1. generateProjectTypecheckModules emits .sea.ts + .d.sea.ts + tsconfig.json
    const genReport = generateProjectTypecheckModules(projectDir);
    expect(genReport.entries).toHaveLength(1);
    expect(fs.existsSync(genReport.entries[0]!.tsPath)).toBe(true);
    expect(fs.existsSync(genReport.entries[0]!.dtsPath)).toBe(true);
    expect(fs.existsSync(genReport.tsconfigPath)).toBe(true);
    fs.rmSync(genReport.outDir, { recursive: true, force: true });

    // 2. runSeaCheckCli clean pass + --json output
    const jsonLogs: string[] = [];
    const jsonCode = await runSeaCheckCli([projectDir, '--json', '--emit-typecheck'], {
      log: (m) => jsonLogs.push(m),
      error: () => {},
    });
    expect(jsonCode).toBe(0);
    const parsedJson = JSON.parse(jsonLogs.join('\n')) as {
      ok: boolean;
      filesChecked: number;
      tscOk: boolean;
      emittedDir: string | null;
      emittedFiles: string[];
    };
    expect(parsedJson.ok).toBe(true);
    expect(parsedJson.filesChecked).toBe(1);
    expect(parsedJson.tscOk).toBe(true);
    expect(parsedJson.emittedDir).toBeTruthy();
    expect(parsedJson.emittedFiles.length).toBeGreaterThanOrEqual(3);

    // 3. Passing --strict turns compiler warnings into failure
    fs.writeFileSync(
      path.join(projectDir, 'src/Warn.sea'),
      `<template><div foo:bar="x">warn</div></template>\n`,
      'utf8'
    );
    const nonStrictCode = await runSeaCheckCli([projectDir, '--no-tsc'], {
      log: () => {},
      error: () => {},
    });
    expect(nonStrictCode).toBe(0);

    const strictErrors: string[] = [];
    const strictCode = await runSeaCheckCli([projectDir, '--no-tsc', '--strict'], {
      log: () => {},
      error: (m) => strictErrors.push(m),
    });
    expect(strictCode).toBe(1);
    expect(strictErrors.join('\n')).toContain('SEA213');

    // Clean Warn.sea and add a real TS type error in App.sea for binary test
    fs.rmSync(path.join(projectDir, 'src/Warn.sea'));
    const cliDistBin = path.resolve(process.cwd(), 'packages/cli/dist/bin.mjs');
    if (fs.existsSync(cliDistBin)) {
      const binDir = path.join(dir, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      const seaCheckLink = path.join(binDir, 'sea-check');
      fs.symlinkSync(cliDistBin, seaCheckLink);
      const cleanOut = execFileSync(process.execPath, [seaCheckLink, projectDir, '--no-tsc'], {
        encoding: 'utf8',
      });
      expect(cleanOut).toContain('sea-check passed');
    }

    // Also supported via `sea sea-check`
    const subCmdLogs: string[] = [];
    const subCode = await runCli(['sea-check', projectDir, '--no-tsc'], {
      log: (m) => subCmdLogs.push(m),
      error: () => {},
    });
    expect(subCode).toBe(0);
    expect(subCmdLogs.join('\n')).toContain('sea-check passed');
  });
});


