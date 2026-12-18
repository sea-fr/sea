import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildVscodeExtension,
  DEFAULT_PUBLISHER,
  generateSeaIconPng,
  parseVscodeBuildArgs,
  readZipEntries,
} from '../scripts/build-vscode-extension.mjs';
import {
  bumpPackageVersions,
  parseBumpVersionArgs,
  resolveNextSemver,
} from '../scripts/bump-version.mjs';
import {
  addChangeset,
  applyChangesetVersion,
  bumpSemver,
  computeReleasePlan,
  parseChangesetArgs,
  parseChangesetMarkdown,
} from '../scripts/changeset.mjs';
import {
  buildNpmPublishArgs,
  collectWorkspacePackages,
  formatPrereleaseVersion,
  isPackageVersionPublished,
  PACKAGE_ORDER,
  parseArgs as parsePrepareArgs,
  sanitizeNpmToken,
  stagePackages,
  supportsNpmStagedPublish,
  transformPackageName,
  verifyNpmAuth,
  withTempNpmrc,
} from '../scripts/prepare-publish.mjs';
import {
  extractChangelogNotes,
  formatGitHubReleaseBody,
  parseGitHubArgs,
  publishToGitHub,
  readWorkspaceVersion,
} from '../scripts/publish-github.mjs';
import { DEFAULT_NPM_SCOPE, parseNpmArgs } from '../scripts/publish-npm.mjs';
import {
  parsePublicPublishArgs,
  publishFromPublicRepo,
} from '../scripts/publish-public.mjs';
import {
  parseVscodePublishArgs,
  publishVscodeExtension,
} from '../scripts/publish-vscode.mjs';
import {
  analyzePrChanges,
  formatReviewMarkdown,
  reviewPublicPr,
  scanFileSecurityAndQuality,
} from '../scripts/review-public-pr.mjs';
import {
  ALLOWED_PUBLIC_ROOT_CONFIG_FILES,
  isAllowedPublicToPrivatePath,
  isProtectedPrivatePath,
  syncFromPublicPr,
} from '../scripts/sync-from-public-pr.mjs';
import {
  DEFAULT_REMOTE_URL,
  FORBIDDEN_WEBSITE_PATHS,
  parseArgs,
  syncPublicRepo,
  withGitAuthEnv,
} from '../scripts/sync-public-repo.mjs';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Public Repository Sync & Release Publishing', () => {
  it('syncs only library packages, documentation, and OSS compliance files to public mirror', () => {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-sync-test-'));
    tempDirs.push(tmpOut);

    const result = syncPublicRepo({ outDir: tmpOut, initGit: false });

    expect(result.remoteUrl).toBe(DEFAULT_REMOTE_URL);
    expect(DEFAULT_REMOTE_URL).toBe('https://github.com/sea-fr/sea.git');
    expect(result.packageCount).toBe(PACKAGE_ORDER.length);
    expect(PACKAGE_ORDER.length).toBe(21);
    expect(PACKAGE_ORDER).toContain('icons');
    expect(PACKAGE_ORDER).toContain('create');
    expect(PACKAGE_ORDER).toContain('forms');
    expect(PACKAGE_ORDER).toContain('i18n');

    // Open-source, docs, and VS Code extension source assets present
    for (const file of [
      'README.md',
      'LICENSE',
      'NOTICE',
      'GOVERNANCE.md',
      'MAINTAINERS.md',
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'SUPPORT.md',
      'CHANGELOG.md',
      '.editorconfig',
      '.changeset/config.json',
      '.changeset/README.md',
      'docs/guides/PUBLISHING.md',
      'examples/README.md',
      'examples/counter/package.json',
      'examples/counter/src/App.sea',
      'examples/fullstack-todos/package.json',
      'examples/fullstack-todos/src/pages/index.server.ts',
      'examples/fullstack-todos/src/pages/index.sea',
      'examples/fullstack-saas-workspace/package.json',
      'examples/fullstack-saas-workspace/src/pages/index.sea',
      'examples/ssg-docs-portal/package.json',
      'examples/ssg-docs-portal/src/pages/index.sea',
      'templates/README.md',
      'templates/fullstack-production/package.json',
      'templates/fullstack-production/src/pages/index.sea',
      '.github/CODEOWNERS',
      '.github/FUNDING.yml',
      '.github/dependabot.yml',
      '.github/workflows/ci.yml',
      '.github/workflows/publish.yml',
      '.github/workflows/pr-security-review.yml',
      '.github/workflows/two-way-sync.yml',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/PULL_REQUEST_TEMPLATE.md',
      'scripts/publish-npm.mjs',
      'scripts/publish-github.mjs',
      'scripts/publish-public.mjs',
      'scripts/sync-from-public-pr.mjs',
      'scripts/review-public-pr.mjs',
      'scripts/bump-version.mjs',
      'scripts/changeset.mjs',
      'scripts/build-vscode-extension.mjs',
      'scripts/publish-vscode.mjs',
      'editors/vscode/package.json',
      'editors/vscode/.vscodeignore',
      'editors/vscode/CHANGELOG.md',
      'editors/vscode/LICENSE',
      'editors/vscode/images/sea-icon.png',
      'editors/vscode/syntaxes/sea.tmLanguage.json',
    ]) {
      expect(fs.existsSync(path.join(tmpOut, file))).toBe(true);
    }

    // Build output inside editors/vscode/dist must not pollute git mirror
    expect(fs.existsSync(path.join(tmpOut, 'editors', 'vscode', 'dist'))).toBe(false);

    // Private-only sync workflow must NOT be synced to public repo (avoids self-sync loops)
    expect(fs.existsSync(path.join(tmpOut, '.github', 'workflows', 'sync-public.yml'))).toBe(false);

    // Sanitized package-lock.json preserves CI lockfile while stripping website & e2e workspace entries
    const syncedLock = JSON.parse(fs.readFileSync(path.join(tmpOut, 'package-lock.json'), 'utf8'));
    expect(syncedLock.name).toBe('sea-framework');
    expect(syncedLock.packages[''].name).toBe('sea-framework');
    expect(syncedLock.packages[''].dependencies).toBeUndefined();
    expect(syncedLock.packages['packages/e2e']).toBeUndefined();
    expect(syncedLock.packages['node_modules/@sea/e2e']).toBeUndefined();

    // Website & private E2E paths excluded
    for (const forbidden of FORBIDDEN_WEBSITE_PATHS) {
      expect(fs.existsSync(path.join(tmpOut, forbidden))).toBe(false);
    }
    expect(fs.existsSync(path.join(tmpOut, 'tests', 'cloudflare-deploy.test.ts'))).toBe(false);
    expect(fs.existsSync(path.join(tmpOut, 'tests', 'llms-agent.test.ts'))).toBe(false);
    expect(fs.existsSync(path.join(tmpOut, 'tests', 'doc-content.test.ts'))).toBe(false);

    // Root sanitized package.json keeps release & vscode scripts while dropping website deps
    const syncedPkg = JSON.parse(fs.readFileSync(path.join(tmpOut, 'package.json'), 'utf8'));
    expect(syncedPkg.name).toBe('sea-framework');
    expect(syncedPkg.scripts['publish:npm:staging']).toBeDefined();
    expect(syncedPkg.scripts['check']).toBe('node packages/cli/dist/bin.mjs check examples/');
    expect(syncedPkg.scripts['build']).toBe('node scripts/build-all.mjs');
    expect(syncedPkg.scripts['test:e2e']).toBeDefined();
    expect(syncedPkg.scripts['publish:github']).toBeDefined();
    expect(syncedPkg.scripts['publish:public']).toBeDefined();
    expect(syncedPkg.scripts['publish:public:dry-run']).toBeDefined();
    expect(syncedPkg.scripts['publish:public:staging']).toBeDefined();
    expect(syncedPkg.scripts['publish:public:prod']).toBeDefined();
    expect(syncedPkg.scripts['sync:reverse']).toBeDefined();
    expect(syncedPkg.scripts['pr:review']).toBeDefined();
    expect(syncedPkg.scripts['version:bump']).toBeDefined();
    expect(syncedPkg.scripts['version:bump:patch']).toBeDefined();
    expect(syncedPkg.scripts['changeset:version']).toBeDefined();
    expect(syncedPkg.scripts['changeset:bump']).toBeDefined();
    expect(syncedPkg.scripts['changeset:publish']).toBeDefined();
    expect(syncedPkg.scripts['vscode:package']).toBeDefined();
    expect(syncedPkg.scripts['publish:vscode:marketplace']).toBeDefined();
    expect(syncedPkg.scripts['publish:vscode:ovsx']).toBeDefined();
    expect(syncedPkg.scripts['publish:vscode']).toBeDefined();
    expect(syncedPkg.scripts['dev']).toBeUndefined();
    expect(syncedPkg.dependencies).toBeUndefined();

    // Synced VS Code manifest carries publisher sea-fr
    const syncedVsixPkg = JSON.parse(
      fs.readFileSync(path.join(tmpOut, 'editors', 'vscode', 'package.json'), 'utf8')
    );
    expect(syncedVsixPkg.publisher).toBe('sea-fr');

    // Every synced package carries LICENSE
    for (const pkgDirName of PACKAGE_ORDER) {
      expect(fs.existsSync(path.join(tmpOut, 'packages', pkgDirName, 'LICENSE'))).toBe(true);
    }
  });

  it('parses npm staging, @sea-fr scope default, and GitHub publish options safely', () => {
    expect(DEFAULT_NPM_SCOPE).toBe('@sea-fr');

    const npmDefault = parseNpmArgs([]);
    expect(npmDefault.mode).toBe('staging');
    expect(npmDefault.isStaging).toBe(true);
    expect(npmDefault.tag).toBe('staging');
    expect(npmDefault.scope).toBe('@sea-fr');
    expect(npmDefault.prerelease).toBe('');

    const npmBarePrerelease = parseNpmArgs(['--staging', '--prerelease', '--dry-run']);
    expect(npmBarePrerelease.isStaging).toBe(true);
    expect(npmBarePrerelease.tag).toBe('staging');
    expect(npmBarePrerelease.prerelease).toBe('');

    const npmCanonicalOverride = parseNpmArgs(['--prod', '--scope', '@sea']);
    expect(npmCanonicalOverride.mode).toBe('prod');
    expect(npmCanonicalOverride.scope).toBe('');

    const npmStagingPrerelease = parseNpmArgs([
      '--staging',
      '--prerelease',
      'rc.42',
      '--registry',
      'http://localhost:4873',
      '--dry-run',
    ]);
    expect(npmStagingPrerelease.prerelease).toBe('rc.42');
    expect(npmStagingPrerelease.registry).toBe('http://localhost:4873');
    expect(npmStagingPrerelease.dryRun).toBe(true);
    expect(npmStagingPrerelease.scope).toBe('@sea-fr');

    const npmProd = parseNpmArgs(['--prod']);
    expect(npmProd.mode).toBe('prod');
    expect(npmProd.tag).toBe('latest');
    expect(npmProd.scope).toBe('@sea-fr');

    const ghDefault = parseGitHubArgs([]);
    expect(ghDefault.packages).toBe(true);
    expect(ghDefault.release).toBe(true);
    expect(ghDefault.scope).toBe('@sea-fr');
  });

  it('stages @sea-fr manifests and rewrites compiled dist/ specifiers without mutating source packages', () => {
    const workspaceVer = readWorkspaceVersion();
    const expectedStagedVer = formatPrereleaseVersion(workspaceVer, 'staging.1');
    expect(workspaceVer).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    expect(transformPackageName('@sea/compiler', '@sea-fr')).toBe('@sea-fr/compiler');
    expect(transformPackageName('prettier-plugin-sea', '@sea-fr')).toBe('@sea-fr/prettier-plugin-sea');
    expect(formatPrereleaseVersion('0.1.3', 'staging.1')).toBe('0.1.3-staging.1');
    expect(formatPrereleaseVersion('1.0.0-rc.1', 'staging.1')).toBe('1.0.0-staging.1');

    const basePackages = collectWorkspacePackages();
    const { stagedMap, cleanup } = stagePackages(basePackages, {
      scope: '@sea-fr',
      prerelease: 'staging.1',
      registry: 'https://npm.pkg.github.com',
      includeCreateSeaAlias: true,
    });

    try {
      expect(stagedMap.size).toBe(22);
      const cli = stagedMap.get('@sea-fr/cli');
      const createScoped = stagedMap.get('@sea-fr/create');
      const createAlias = stagedMap.get('create-sea');
      expect(cli).toBeDefined();
      expect(createScoped).toBeDefined();
      expect(createScoped!.pkgJson.dependencies['@sea-fr/cli']).toBe(expectedStagedVer);
      expect(createAlias).toBeDefined();
      expect(createAlias!.pkgJson.dependencies['@sea-fr/cli']).toBe(expectedStagedVer);
      expect(createAlias!.pkgJson.bin['create-sea']).toBe('./dist/bin.mjs');
      expect(cli!.pkgJson.version).toBe(expectedStagedVer);
      expect(cli!.pkgJson.publishConfig.registry).toBe('https://npm.pkg.github.com');
      expect(cli!.pkgJson.dependencies['@sea-fr/compiler']).toBe(expectedStagedVer);
      expect(cli!.pkgJson.dependencies['@sea-fr/prettier-plugin-sea']).toBe(expectedStagedVer);

      // Compiled runtime dist files inside @sea-fr/* staging directories must rewrite @sea/* specifiers
      const stagedCliDist = path.join(cli!.pkgDir, 'dist', 'index.js');
      if (fs.existsSync(stagedCliDist)) {
        const distContent = fs.readFileSync(stagedCliDist, 'utf8');
        expect(distContent).toContain('@sea-fr/');
        expect(distContent).not.toMatch(/['"]@sea\/(?:compiler|shared|vite-plugin)['"]/);
      }

      const stagedCreateDist = path.join(createAlias!.pkgDir, 'dist', 'index.mjs');
      if (fs.existsSync(stagedCreateDist)) {
        const createDistContent = fs.readFileSync(stagedCreateDist, 'utf8');
        expect(createDistContent).toContain('@sea-fr/cli');
        expect(createDistContent).not.toContain("'@sea/cli'");
      }

      // Source workspace package.json & dist untouched
      const sourceCli = basePackages.get('@sea/cli')!;
      expect(sourceCli.pkgJson.name).toBe('@sea/cli');
      expect(sourceCli.pkgJson.version).toBe(workspaceVer);
    } finally {
      cleanup();
    }
  });

  it('parses VS Code build & publish CLI flags and enforces PAT secrets in live mode', async () => {
    expect(DEFAULT_PUBLISHER).toBe('sea-fr');

    const buildOpts = parseVscodeBuildArgs(['--publisher', 'sea-fr', '--pre-release', '--out-dir', 'custom-out']);
    expect(buildOpts.publisher).toBe('sea-fr');
    expect(buildOpts.preRelease).toBe(true);
    expect(buildOpts.outDir).toBe('custom-out');

    const defaultPub = parseVscodePublishArgs([]);
    expect(defaultPub.marketplace).toBe(true);
    expect(defaultPub.ovsx).toBe(true);
    expect(defaultPub.publisher).toBe('sea-fr');

    const onlyOvsx = parseVscodePublishArgs(['--ovsx', '--pre-release', '--dry-run']);
    expect(onlyOvsx.marketplace).toBe(false);
    expect(onlyOvsx.ovsx).toBe(true);
    expect(onlyOvsx.preRelease).toBe(true);
    expect(onlyOvsx.dryRun).toBe(true);

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-vsix-pub-'));
    tempDirs.push(tmpOut);

    const dryRunResult = await publishVscodeExtension({
      outDir: tmpOut,
      dryRun: true,
      marketplace: true,
      ovsx: true,
    });
    expect(dryRunResult.extensionId).toBe('sea-fr.sea-vscode');
    expect(fs.existsSync(dryRunResult.vsixPath)).toBe(true);
    expect(dryRunResult.results).toEqual([
      expect.objectContaining({ registry: 'vscode-marketplace', status: 'dry-run' }),
      expect.objectContaining({ registry: 'open-vsx', status: 'dry-run' }),
    ]);

    const prevVscePat = process.env.VSCE_PAT;
    delete process.env.VSCE_PAT;
    try {
      await expect(
        publishVscodeExtension({
          skipBuild: true,
          vsixPath: dryRunResult.vsixPath,
          marketplace: true,
          ovsx: false,
          dryRun: false,
        })
      ).rejects.toThrow(/VSCE_PAT/);
    } finally {
      if (prevVscePat !== undefined) process.env.VSCE_PAT = prevVscePat;
    }

    const prevOvsxPat = process.env.OVSX_PAT;
    delete process.env.OVSX_PAT;
    try {
      await expect(
        publishVscodeExtension({
          skipBuild: true,
          vsixPath: dryRunResult.vsixPath,
          marketplace: false,
          ovsx: true,
          dryRun: false,
        })
      ).rejects.toThrow(/OVSX_PAT/);
    } finally {
      if (prevOvsxPat !== undefined) process.env.OVSX_PAT = prevOvsxPat;
    }
  });

  it('generates a vector-accurate VS Code brand logo matching SeaLogo in the navbar', () => {
    const png = generateSeaIconPng(128, 128);
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(128);
    expect(png.readUInt32BE(20)).toBe(128);

    // Extract all IDAT chunks and decompress pixel payload
    let offset = 8;
    const idatChunks: Buffer[] = [];
    while (offset < png.length) {
      const len = png.readUInt32BE(offset);
      const type = png.subarray(offset + 4, offset + 8).toString('ascii');
      if (type === 'IDAT') {
        idatChunks.push(png.subarray(offset + 8, offset + 8 + len));
      }
      offset += 12 + len;
    }
    const zlib = createRequire(import.meta.url)('node:zlib');
    const decompressed: Buffer = zlib.inflateSync(Buffer.concat(idatChunks));
    expect(decompressed.length).toBe(128 * (1 + 128 * 4));

    // Verify key brand colors from SeaLogo.sea are present
    let hasNavyBadge = false; // #071426 (7, 20, 38)
    let hasSkyWave = false;   // #38BDF8 (56, 189, 248)
    let hasCyanWave = false;  // #06B6D4 (6, 182, 212)
    let hasAccentDot = false; // #A5F3FC (165, 243, 252)

    for (let y = 0; y < 128; y++) {
      const rowStart = y * (1 + 128 * 4);
      for (let x = 0; x < 128; x++) {
        const idx = rowStart + 1 + x * 4;
        const r = decompressed[idx];
        const g = decompressed[idx + 1];
        const b = decompressed[idx + 2];
        const a = decompressed[idx + 3];
        if (a === 255) {
          if (r === 7 && g === 20 && b === 38) hasNavyBadge = true;
          if (r === 56 && g === 189 && b === 248) hasSkyWave = true;
          if (r === 6 && g === 182 && b === 212) hasCyanWave = true;
          if (r === 165 && g === 243 && b === 252) hasAccentDot = true;
        }
      }
    }

    expect(hasNavyBadge).toBe(true);
    expect(hasSkyWave).toBe(true);
    expect(hasCyanWave).toBe(true);
    expect(hasAccentDot).toBe(true);

    // Verify editors/vscode/images/sea-icon.png exists on disk and is identical
    const onDiskPng = fs.readFileSync(path.resolve(process.cwd(), 'editors/vscode/images/sea-icon.png'));
    expect(Array.from(onDiskPng.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(fs.existsSync(path.resolve(process.cwd(), 'editors/vscode/images/sea-icon.svg'))).toBe(true);
  });

  it('builds a valid standalone .vsix archive that runs syntax, LSP & formatting outside monorepo', async () => {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-vsix-build-'));
    const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-vsix-isolated-'));
    tempDirs.push(tmpOut, isolatedDir);

    const buildRes = await buildVscodeExtension({
      outDir: tmpOut,
      quiet: true,
    });

    expect(buildRes.publisher).toBe('sea-fr');
    expect(buildRes.extensionId).toBe('sea-fr.sea-vscode');
    expect(buildRes.vsixPath).toBeTruthy();
    expect(fs.existsSync(buildRes.vsixPath!)).toBe(true);
    expect(fs.existsSync(`${buildRes.vsixPath}.sha256`)).toBe(true);

    // Validate standard ZIP CRC integrity via python3 zipfile module if available
    try {
      execFileSync('python3', ['-m', 'zipfile', '-t', buildRes.vsixPath!], { stdio: 'pipe' });
    } catch {
      // Optional binary guard
    }

    const entries = readZipEntries(fs.readFileSync(buildRes.vsixPath!));
    for (const expectedEntry of [
      '[Content_Types].xml',
      'extension.vsixmanifest',
      'extension/package.json',
      'extension/README.md',
      'extension/CHANGELOG.md',
      'extension/LICENSE',
      'extension/images/sea-icon.png',
      'extension/language-configuration.json',
      'extension/syntaxes/sea.tmLanguage.json',
      'extension/snippets/sea.code-snippets',
      'extension/dist/extension.js',
      'extension/dist/server.js',
    ]) {
      expect(entries.has(expectedEntry)).toBe(true);
    }

    // Verify manifest & packaged package.json contain zero workspace:* links
    const vsixManifest = entries.get('extension.vsixmanifest')!.toString('utf8');
    expect(vsixManifest).toContain('Publisher="sea-fr"');
    expect(vsixManifest).toContain('Id="sea-vscode"');

    const packagedJson = JSON.parse(entries.get('extension/package.json')!.toString('utf8'));
    expect(packagedJson.publisher).toBe('sea-fr');
    expect(packagedJson.main).toBe('./dist/extension.js');
    expect(packagedJson.dependencies).toBeUndefined();

    // Verify PNG icon magic bytes & valid TextMate grammar
    const iconBytes = entries.get('extension/images/sea-icon.png')!;
    expect(Array.from(iconBytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const tmGrammar = JSON.parse(entries.get('extension/syntaxes/sea.tmLanguage.json')!.toString('utf8'));
    expect(tmGrammar.scopeName).toBe('source.sea');

    // Unpack .vsix into a sterile non-monorepo directory with zero node_modules
    for (const [entryName, data] of entries.entries()) {
      const target = path.join(isolatedDir, entryName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }

    // 1. Verify bundled extension.js activates and executes completions, hover, diagnostics, definition & Prettier formatting
    const sampleSeaPath = path.join(isolatedDir, 'Sample.sea');
    const sampleSource = [
      '<script lang="ts">',
      '  let count=state(0)',
      '  function increment() { count++ }',
      '</script>',
      '',
      '<template>',
      '  <button   on:click={increment}>{count}</button>',
      '  < {unclosed',
      '</template>',
      '',
      '<style>button{color:cyan}</style>',
    ].join('\n');
    fs.writeFileSync(sampleSeaPath, sampleSource, 'utf8');

    const req = createRequire(import.meta.url);
    const NodeModule = req('node:module');
    const originalLoad = NodeModule._load;

    const registeredProviders: Record<string, any> = {};
    const recordedDiags: any[] = [];
    const doc = {
      uri: {
        fsPath: sampleSeaPath,
        toString: () => `file://${sampleSeaPath}`,
      },
      languageId: 'sea',
      version: 1,
      getText: () => sampleSource,
    };

    const mockVscode = {
      DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },
      CompletionItemKind: { Text: 0, Snippet: 14 },
      StatusBarAlignment: { Right: 2 },
      SymbolKind: { Variable: 12 },
      Range: class {
        constructor(public startLine: number, public startChar: number, public endLine: number, public endChar: number) {}
      },
      Diagnostic: class {
        source = '';
        code: any;
        constructor(public range: any, public message: string, public severity: number) {}
      },
      CompletionItem: class {
        detail?: string;
        documentation?: any;
        insertText?: any;
        constructor(public label: string, public kind: number) {}
      },
      MarkdownString: class {
        isTrusted = false;
        constructor(public value: string) {}
      },
      SnippetString: class {
        constructor(public value: string) {}
      },
      Hover: class {
        constructor(public contents: any, public range?: any) {}
      },
      DocumentSymbol: class {
        children: any[] = [];
        constructor(public name: string, public detail: string, public kind: number, public range: any, public selectionRange: any) {}
      },
      TextEdit: class {
        constructor(public range: any, public newText: string) {}
      },
      Location: class {
        constructor(public uri: any, public range: any) {}
      },
      CodeActionKind: {
        QuickFix: { value: 'quickfix' },
        SourceFixAll: { value: 'source.fixAll' },
      },
      CodeAction: class {
        isPreferred = false;
        edit?: any;
        constructor(public title: string, public kind?: any) {}
      },
      WorkspaceEdit: class {
        changes: Record<string, any[]> = {};
        replace(uri: any, range: any, newText: string) {
          const key = uri.toString();
          this.changes[key] = this.changes[key] || [];
          this.changes[key].push({ range, newText });
        }
      },
      Uri: {
        parse: (s: string) => ({ toString: () => s }),
      },
      workspace: {
        workspaceFolders: [{ uri: { fsPath: isolatedDir } }],
        textDocuments: [doc],
        getConfiguration: () => ({
          get: (_key: string, defaultVal: any) => defaultVal,
        }),
        onDidOpenTextDocument: () => ({ dispose: () => {} }),
        onDidChangeTextDocument: () => ({ dispose: () => {} }),
        onDidSaveTextDocument: () => ({ dispose: () => {} }),
        onDidCloseTextDocument: () => ({ dispose: () => {} }),
        onDidChangeConfiguration: () => ({ dispose: () => {} }),
      },
      window: {
        activeTextEditor: { document: doc },
        createStatusBarItem: () => ({ text: '', tooltip: '', show: () => {}, dispose: () => {} }),
        showInformationMessage: () => {},
      },
      languages: {
        createDiagnosticCollection: () => ({
          set: (_uri: any, diags: any[]) => recordedDiags.push(...diags),
          delete: () => {},
          clear: () => {},
          dispose: () => {},
        }),
        registerCompletionItemProvider: (_lang: string, provider: any) => {
          registeredProviders.completion = provider;
          return { dispose: () => {} };
        },
        registerHoverProvider: (_lang: string, provider: any) => {
          registeredProviders.hover = provider;
          return { dispose: () => {} };
        },
        registerDocumentSymbolProvider: (_lang: string, provider: any) => {
          registeredProviders.symbol = provider;
          return { dispose: () => {} };
        },
        registerDocumentFormattingEditProvider: (_lang: string, provider: any) => {
          registeredProviders.format = provider;
          return { dispose: () => {} };
        },
        registerDefinitionProvider: (_lang: string, provider: any) => {
          registeredProviders.definition = provider;
          return { dispose: () => {} };
        },
        registerCodeActionsProvider: (_lang: string, provider: any) => {
          registeredProviders.codeAction = provider;
          return { dispose: () => {} };
        },
      },
      commands: {
        registerCommand: () => ({ dispose: () => {} }),
        executeCommand: async () => {},
      },
    };

    const extBundlePath = path.join(isolatedDir, 'extension', 'dist', 'extension.js');
    NodeModule._load = function (request: string, parent: any, isMain: boolean) {
      if (request === 'vscode') return mockVscode;
      return originalLoad.call(this, request, parent, isMain);
    };

    let extModule: any;
    try {
      extModule = req(extBundlePath);
      extModule.activate({ subscriptions: [] });
    } finally {
      NodeModule._load = originalLoad;
    }

    expect(registeredProviders.completion).toBeDefined();
    expect(registeredProviders.hover).toBeDefined();
    expect(registeredProviders.symbol).toBeDefined();
    expect(registeredProviders.format).toBeDefined();
    expect(registeredProviders.definition).toBeDefined();

    // Unclosed `<` on line 7 emits a Sea compiler diagnostic
    expect(recordedDiags.length).toBeGreaterThan(0);

    // Completions inside template mustache trigger & element attribute slot
    const blockCompletions = registeredProviders.completion.provideCompletionItems(doc, { line: 7, character: 5 });
    expect(blockCompletions.some((c: any) => c.label === '{#if condition}')).toBe(true);
    const attrCompletions = registeredProviders.completion.provideCompletionItems(doc, { line: 6, character: 10 });
    expect(attrCompletions.some((c: any) => c.label === 'bind:value')).toBe(true);

    // Hover docs on `state` primitive
    const hover = registeredProviders.hover.provideHover(doc, { line: 1, character: 14 });
    expect(hover?.contents?.value).toContain('state');

    // Go-to-definition from template `increment` to script `function increment()`
    const def = registeredProviders.definition.provideDefinition(doc, { line: 6, character: 23 });
    expect(def?.range?.startLine).toBe(2);

    // Document symbols
    const symbols = registeredProviders.symbol.provideDocumentSymbols(doc);
    expect(symbols.length).toBeGreaterThanOrEqual(2);

    // Formatting via standalone extension bundle without unclosed `<` syntax error
    const validDoc = {
      ...doc,
      uri: {
        fsPath: path.join(isolatedDir, 'Valid.sea'),
        toString: () => `file://${path.join(isolatedDir, 'Valid.sea')}`,
      },
      getText: () =>
        '<script lang="ts">\nlet count=state(0)\n</script>\n<template><button   on:click={() => count++}>{count}</button></template>\n<style>button{color:cyan}</style>',
    };
    const edits = await registeredProviders.format.provideDocumentFormattingEdits(validDoc, { tabSize: 2 });
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toContain('let count = state(0);');
    expect(edits[0].newText).toContain('color: cyan;');

    extModule.deactivate();

    // 2. Verify standalone server.js stdio JSON-RPC LSP works directly from isolated folder
    const serverBundlePath = path.join(isolatedDir, 'extension', 'dist', 'server.js');
    const rpcInput = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { rootUri: `file://${isolatedDir}`, capabilities: {} } },
      {
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri: validDoc.uri.toString(),
            languageId: 'sea',
            version: 1,
            text: validDoc.getText(),
          },
        },
      },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/hover',
        params: { textDocument: { uri: validDoc.uri.toString() }, position: { line: 1, character: 12 } },
      },
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'textDocument/formatting',
        params: { textDocument: { uri: validDoc.uri.toString() }, options: { tabSize: 2, insertSpaces: true } },
      },
      { jsonrpc: '2.0', id: 4, method: 'shutdown' },
      { jsonrpc: '2.0', method: 'exit' },
    ]
      .map((msg) => {
        const body = JSON.stringify(msg);
        return `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
      })
      .join('');

    const rpcProc = spawnSync(process.execPath, [serverBundlePath], {
      input: rpcInput,
      encoding: 'utf8',
      cwd: isolatedDir,
    });
    expect(rpcProc.status).toBe(0);
    expect(rpcProc.stdout).toContain('let count = state(0);');
    expect(rpcProc.stdout).toContain('"id":2');
    expect(rpcProc.stdout).toContain('"id":3');
  });

  it('manages Changeset release plans, dependent bumps, changelogs & @sea-fr normalization in isolation', async () => {
    const cliOpts = parseChangesetArgs([
      'add',
      '--pkg',
      '@sea-fr/shared',
      '--bump',
      'minor',
      '--summary',
      'Expose new invariant helper',
    ]);
    expect(cliOpts.command).toBe('add');
    expect(cliOpts.packages).toEqual(['@sea-fr/shared']);
    expect(cliOpts.bump).toBe('minor');
    expect(cliOpts.scope).toBe('@sea-fr');

    expect(bumpSemver('0.1.0', 'patch')).toBe('0.1.1');
    expect(bumpSemver('0.1.0', 'minor')).toBe('0.2.0');
    expect(bumpSemver('0.1.0', 'major')).toBe('1.0.0');
    expect(bumpSemver('0.1.0', 'patch', 'staging', '20261204000000')).toBe('0.1.1-staging.20261204000000');

    const parsed = parseChangesetMarkdown(
      '---\n"@sea-fr/shared": minor\n"@sea/prettier-plugin": patch\n---\n\nAdd shared helper & formatter tweak.\n'
    );
    expect(parsed.releases.map((r) => `${r.name}:${r.type}`)).toEqual([
      '@sea/shared:minor',
      'prettier-plugin-sea:patch',
    ]);

    // Isolated workspace sandbox for full add -> plan -> version lifecycle
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-changeset-sandbox-'));
    tempDirs.push(sandbox);

    fs.copyFileSync(path.resolve('CHANGELOG.md'), path.join(sandbox, 'CHANGELOG.md'));
    fs.mkdirSync(path.join(sandbox, '.changeset'), { recursive: true });
    fs.copyFileSync(
      path.resolve('.changeset/config.json'),
      path.join(sandbox, '.changeset/config.json')
    );

    for (const dirName of PACKAGE_ORDER) {
      const destPkgDir = path.join(sandbox, 'packages', dirName);
      fs.mkdirSync(destPkgDir, { recursive: true });
      fs.copyFileSync(
        path.resolve('packages', dirName, 'package.json'),
        path.join(destPkgDir, 'package.json')
      );
    }

    const created = await addChangeset({
      rootDir: sandbox,
      packages: ['@sea-fr/shared'],
      bump: 'minor',
      summary: 'Add invariant utility',
    });
    expect(fs.existsSync(created.filePath)).toBe(true);

    const baseVer = readWorkspaceVersion();
    const expectedPatch = resolveNextSemver(baseVer, 'patch');
    const expectedMinor = resolveNextSemver(baseVer, 'minor');

    const plan = computeReleasePlan({ rootDir: sandbox });
    const sharedPlan = plan.releases.find((r) => r.canonicalName === '@sea/shared');
    const compilerPlan = plan.releases.find((r) => r.canonicalName === '@sea/compiler');
    expect(sharedPlan?.newVersion).toBe(expectedMinor);
    expect(sharedPlan?.scopedName).toBe('@sea-fr/shared');
    // Internal dependency propagation bumps @sea/compiler by patch cleanly
    expect(compilerPlan?.bump).toBe('patch');
    expect(compilerPlan?.newVersion).toBe(expectedPatch);

    const applied = applyChangesetVersion({ rootDir: sandbox });
    expect(applied.releases.length).toBeGreaterThan(2);

    const updatedShared = JSON.parse(
      fs.readFileSync(path.join(sandbox, 'packages/shared/package.json'), 'utf8')
    );
    const updatedCompiler = JSON.parse(
      fs.readFileSync(path.join(sandbox, 'packages/compiler/package.json'), 'utf8')
    );
    expect(updatedShared.version).toBe(expectedMinor);
    expect(updatedCompiler.version).toBe(expectedPatch);
    expect(updatedCompiler.dependencies['@sea/shared']).toBe(expectedMinor);

    // Consumed changeset markdown removed and changelogs updated
    expect(fs.existsSync(created.filePath)).toBe(false);
    expect(fs.readFileSync(path.join(sandbox, 'packages/shared/CHANGELOG.md'), 'utf8')).toContain(
      expectedMinor
    );
    expect(fs.readFileSync(path.join(sandbox, 'CHANGELOG.md'), 'utf8')).toContain(
      `@sea-fr/shared@${expectedMinor}`
    );
  });

  it('bumps workspace, VS Code, internal dependency & lockfile versions cleanly via bump-version & changeset bump', () => {
    expect(resolveNextSemver('0.1.2', 'patch')).toBe('0.1.3');
    expect(resolveNextSemver('0.1.2', 'minor')).toBe('0.2.0');
    expect(resolveNextSemver('0.1.2', 'major')).toBe('1.0.0');
    expect(resolveNextSemver('0.1.2', '0.5.0')).toBe('0.5.0');
    expect(resolveNextSemver('0.1.2-staging.20261210151529', 'patch')).toBe('0.1.3');

    const bumpCli = parseBumpVersionArgs(['minor', '--changelog', 'Release 0.2.0']);
    expect(bumpCli.bump).toBe('minor');
    expect(bumpCli.changelogSummary).toBe('Release 0.2.0');

    const csBumpCli = parseChangesetArgs(['bump', '0.1.3', '--no-changelog']);
    expect(csBumpCli.command).toBe('bump');
    expect(csBumpCli.bump).toBe('0.1.3');
    expect(csBumpCli.syncChangelogs).toBe(false);

    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-bump-sandbox-'));
    tempDirs.push(sandbox);

    fs.copyFileSync(path.resolve('CHANGELOG.md'), path.join(sandbox, 'CHANGELOG.md'));
    fs.mkdirSync(path.join(sandbox, 'editors', 'vscode'), { recursive: true });
    fs.copyFileSync(
      path.resolve('editors', 'vscode', 'package.json'),
      path.join(sandbox, 'editors', 'vscode', 'package.json')
    );
    if (fs.existsSync(path.resolve('packages', 'e2e', 'package.json'))) {
      fs.mkdirSync(path.join(sandbox, 'packages', 'e2e'), { recursive: true });
      fs.copyFileSync(
        path.resolve('packages', 'e2e', 'package.json'),
        path.join(sandbox, 'packages', 'e2e', 'package.json')
      );
    }

    const baseVer = readWorkspaceVersion();
    const expectedPatch = resolveNextSemver(baseVer, 'patch');

    const lockStub: { name: string; version: string; packages: Record<string, any> } = {
      name: 'sea-framework',
      version: baseVer,
      packages: { '': { name: 'sea-framework', version: baseVer } },
    };
    for (const dirName of PACKAGE_ORDER) {
      const destPkgDir = path.join(sandbox, 'packages', dirName);
      fs.mkdirSync(destPkgDir, { recursive: true });
      const pkgJson = JSON.parse(
        fs.readFileSync(path.resolve('packages', dirName, 'package.json'), 'utf8')
      );
      fs.writeFileSync(path.join(destPkgDir, 'package.json'), `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');
      lockStub.packages[`packages/${dirName}`] = {
        name: pkgJson.name,
        version: pkgJson.version,
        dependencies: pkgJson.dependencies ? { ...pkgJson.dependencies } : undefined,
      };
    }
    fs.writeFileSync(path.join(sandbox, 'package-lock.json'), `${JSON.stringify(lockStub, null, 2)}\n`, 'utf8');

    const res = bumpPackageVersions({
      rootDir: sandbox,
      bump: 'patch',
      changelogSummary: 'Fix router & forms exports',
    });

    expect(res.releaseVersion).toBe(expectedPatch);
    expect(res.updates).toHaveLength(PACKAGE_ORDER.length);
    const cliPkg = JSON.parse(fs.readFileSync(path.join(sandbox, 'packages/cli/package.json'), 'utf8'));
    expect(cliPkg.version).toBe(expectedPatch);
    expect(cliPkg.dependencies['@sea/compiler']).toBe(expectedPatch);
    expect(cliPkg.dependencies['prettier-plugin-sea']).toBe(expectedPatch);

    const vscodePkg = JSON.parse(
      fs.readFileSync(path.join(sandbox, 'editors/vscode/package.json'), 'utf8')
    );
    expect(vscodePkg.version).toBe(expectedPatch);

    if (fs.existsSync(path.join(sandbox, 'packages/e2e/package.json'))) {
      const e2ePkg = JSON.parse(fs.readFileSync(path.join(sandbox, 'packages/e2e/package.json'), 'utf8'));
      expect(e2ePkg.version).toBe(expectedPatch);
    }

    const nextLock = JSON.parse(fs.readFileSync(path.join(sandbox, 'package-lock.json'), 'utf8'));
    expect(nextLock.packages['packages/cli'].version).toBe(expectedPatch);
    expect(nextLock.packages['packages/cli'].dependencies['@sea/compiler']).toBe(expectedPatch);
    expect(fs.readFileSync(path.join(sandbox, 'CHANGELOG.md'), 'utf8')).toContain(`## [${expectedPatch}]`);
  });

  it('enforces strict allowlist & private-path shielding during 2-way public-to-private sync', async () => {
    expect(isProtectedPrivatePath('src/App.tsx')).toBe(true);
    expect(isProtectedPrivatePath('public/favicon.ico')).toBe(true);
    expect(isProtectedPrivatePath('playground/src/sandbox.ts')).toBe(true);
    expect(isProtectedPrivatePath('packages/e2e/tests/app.spec.ts')).toBe(true);
    expect(isProtectedPrivatePath('../escape.txt')).toBe(true);
    expect(isProtectedPrivatePath('vite.config.ts')).toBe(true);

    expect(isAllowedPublicToPrivatePath('packages/compiler/src/index.ts')).toBe(true);
    expect(isAllowedPublicToPrivatePath('examples/counter/src/App.sea')).toBe(true);
    expect(isAllowedPublicToPrivatePath('docs/guides/PUBLISHING.md')).toBe(true);
    expect(isAllowedPublicToPrivatePath('src/App.tsx')).toBe(false);

    const publicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-rev-pub-'));
    const privateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-rev-priv-'));
    tempDirs.push(publicDir, privateDir);

    // Seed private repo with protected files and an existing package file
    fs.mkdirSync(path.join(privateDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(privateDir, 'packages/shared/src'), { recursive: true });
    fs.mkdirSync(path.join(privateDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(privateDir, 'src/App.tsx'), 'PRIVATE_WEBSITE_APP', 'utf8');
    fs.writeFileSync(path.join(privateDir, 'vite.config.ts'), 'PRIVATE_VITE', 'utf8');
    fs.writeFileSync(path.join(privateDir, 'packages/shared/src/stale.ts'), 'old', 'utf8');
    fs.writeFileSync(path.join(privateDir, 'packages/shared/src/index.ts'), 'v1', 'utf8');

    // Public PR adds docs + updates shared + tries sneaking into src/App.tsx & vite.config.ts
    fs.mkdirSync(path.join(publicDir, 'packages/shared/src'), { recursive: true });
    fs.mkdirSync(path.join(publicDir, 'examples/counter/src'), { recursive: true });
    fs.mkdirSync(path.join(publicDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(publicDir, 'packages/shared/src/index.ts'), 'v2-from-pr', 'utf8');
    fs.writeFileSync(path.join(publicDir, 'examples/counter/src/App.sea'), '<template>hi</template>', 'utf8');
    fs.writeFileSync(path.join(publicDir, 'src/App.tsx'), 'HIJACKED_WEBSITE', 'utf8');
    fs.writeFileSync(path.join(publicDir, 'vite.config.ts'), 'HIJACKED_VITE', 'utf8');

    // Non-strict mode copies safe paths, deletes stale public-scoped files, and skips protected files
    const nonStrict = await syncFromPublicPr({
      publicDir,
      targetDir: privateDir,
      strict: false,
    });
    expect(nonStrict.updates).toEqual([
      'examples/counter/src/App.sea',
      'packages/shared/src/index.ts',
    ]);
    expect(nonStrict.deletes).toContain('packages/shared/src/stale.ts');
    expect(nonStrict.violations.map((v) => v.path)).toEqual(['src/App.tsx', 'vite.config.ts']);
    expect(fs.readFileSync(path.join(privateDir, 'src/App.tsx'), 'utf8')).toBe('PRIVATE_WEBSITE_APP');
    expect(fs.readFileSync(path.join(privateDir, 'vite.config.ts'), 'utf8')).toBe('PRIVATE_VITE');
    expect(fs.readFileSync(path.join(privateDir, 'packages/shared/src/index.ts'), 'utf8')).toBe('v2-from-pr');

    // Strict mode throws loudly when a public PR touches protected paths
    await expect(
      syncFromPublicPr({
        publicDir,
        targetDir: privateDir,
        strict: true,
      })
    ).rejects.toThrow(/protected private\/website path/);
  });

  it('audits PR diffs for security vulnerabilities & quality rules and passes cleanly on repo', async () => {
    const tmpPr = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-pr-review-'));
    tempDirs.push(tmpPr);

    fs.mkdirSync(path.join(tmpPr, 'packages/bad/src'), { recursive: true });
    fs.mkdirSync(path.join(tmpPr, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpPr, 'packages/bad/src/leak.ts'),
      [
        `import { x } from '../../other/src/secret';`,
        `const tok = '${'ghp_'}1234567890abcdefghij1234567890';`,
        `eval('1 + 1');`,
        `debugger;`,
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpPr, 'packages/bad/src/Page.sea'),
      `<script>\n  import { SECRET } from '@sea/env/static/private';\n</script>\n<template>{SECRET}</template>`,
      'utf8'
    );
    fs.writeFileSync(path.join(tmpPr, 'src/hack.ts'), 'export const bad = true;\n', 'utf8');

    const badReport = analyzePrChanges({
      targetDir: tmpPr,
      files: ['packages/bad/src/leak.ts', 'packages/bad/src/Page.sea', 'src/hack.ts'],
      checkPublicBoundary: true,
      checkPrPolicy: true,
    });

    expect(badReport.status).toBe('FAIL');
    const ruleIds = new Set(badReport.findings.map((f) => f.ruleId));
    expect(ruleIds.has('SEC001')).toBe(true);
    expect(ruleIds.has('SEC002')).toBe(true);
    expect(ruleIds.has('SEC005')).toBe(true);
    expect(ruleIds.has('SEC007')).toBe(true);
    expect(ruleIds.has('QUAL001')).toBe(true);
    expect(ruleIds.has('QUAL002')).toBe(true);
    expect(ruleIds.has('QUAL003')).toBe(true);
    expect(ruleIds.has('QUAL004')).toBe(true);

    const md = formatReviewMarkdown(badReport);
    expect(md).toContain('<!-- sea-pr-review-bot -->');
    expect(md).toContain('FAILED');
    expect(md).toContain('SEC001');

    // Inline ignore comment suppresses rule intentionally
    const cleanFindings = scanFileSecurityAndQuality(
      'packages/safe/src/ok.ts',
      '// sea-review-ignore SEC002\nconst fn = new Function("return 1");'
    );
    expect(cleanFindings).toEqual([]);

    // Public PR modifying package.json, package-lock.json, pnpm-lock.yaml, bun.lock, or tsconfig.json does not trigger SEC005
    expect(ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has('package-lock.json')).toBe(true);
    expect(ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has('pnpm-lock.yaml')).toBe(true);
    expect(ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has('bun.lock')).toBe(true);
    expect(ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has('pnpm-workspace.yaml')).toBe(true);
    expect(ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has('.gitignore')).toBe(true);

    fs.writeFileSync(
      path.join(tmpPr, 'package-lock.json'),
      JSON.stringify(
        {
          name: '@sea-fr/monorepo',
          version: '1.0.0-rc.1',
          lockfileVersion: 3,
          packages: {},
        },
        null,
        2
      )
    );
    fs.writeFileSync(
      path.join(tmpPr, 'package.json'),
      JSON.stringify(
        {
          name: '@sea-fr/monorepo',
          version: '1.0.0-rc.1',
          scripts: { test: 'vitest run' },
        },
        null,
        2
      )
    );
    const lockfileReport = analyzePrChanges({
      targetDir: tmpPr,
      files: ['package-lock.json', 'package.json'],
      checkPublicBoundary: true,
      checkPrPolicy: false,
    });
    expect(lockfileReport.findings.some((f) => f.ruleId === 'SEC005')).toBe(false);
    expect(lockfileReport.status).toBe('PASS');

    // Current repository public codebase passes cleanly with zero findings
    const repoAudit = await reviewPublicPr({ all: true, failOn: 'warn' });
    expect(repoAudit.report.status).toBe('PASS');
    expect(repoAudit.report.highCount).toBe(0);
    expect(repoAudit.report.warnCount).toBe(0);
  });

  it('fast-forwards onto an existing non-empty remote without --force and configures isolated git auth env', () => {
    const bareRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-bare-remote-'));
    const seedClone = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-seed-clone-'));
    const mirrorDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-mirror-ff-'));
    tempDirs.push(bareRemote, seedClone, mirrorDir);

    execFileSync('git', ['init', '--bare', '-b', 'main'], { cwd: bareRemote, stdio: 'pipe' });
    execFileSync('git', ['clone', bareRemote, seedClone], { stdio: 'pipe' });
    execFileSync('git', ['checkout', '-B', 'main'], { cwd: seedClone, stdio: 'pipe' });
    execFileSync('git', ['config', 'user.name', 'Seed Bot'], { cwd: seedClone, stdio: 'pipe' });
    execFileSync('git', ['config', 'user.email', 'seed@sea-fr.dev'], { cwd: seedClone, stdio: 'pipe' });
    fs.writeFileSync(path.join(seedClone, 'README.md'), 'initial public readme\n', 'utf8');
    fs.writeFileSync(path.join(seedClone, 'stale-public-only.txt'), 'remove on sync\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: seedClone, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'chore: initial public commit'], {
      cwd: seedClone,
      stdio: 'pipe',
    });
    execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: seedClone, stdio: 'pipe' });
    const initialSha = execFileSync('git', ['rev-parse', 'main'], {
      cwd: bareRemote,
      encoding: 'utf8',
    }).trim();

    // Fresh mirror dir (no pre-existing .git) must adopt remote tip and fast-forward push cleanly
    syncPublicRepo({
      outDir: mirrorDir,
      remoteUrl: bareRemote,
      branch: 'main',
      initGit: true,
      commit: true,
      push: true,
      force: false,
    });

    const commitCountAfterSync = Number(
      execFileSync('git', ['rev-list', '--count', 'main'], {
        cwd: bareRemote,
        encoding: 'utf8',
      }).trim()
    );
    expect(commitCountAfterSync).toBe(2);

    const parentSha = execFileSync('git', ['rev-parse', 'main^'], {
      cwd: bareRemote,
      encoding: 'utf8',
    }).trim();
    expect(parentSha).toBe(initialSha);

    const pushedFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', 'main'], {
      cwd: bareRemote,
      encoding: 'utf8',
    })
      .trim()
      .split('\n');
    expect(pushedFiles).toContain('packages/compiler/package.json');
    expect(pushedFiles).toContain('package-lock.json');
    expect(pushedFiles).not.toContain('stale-public-only.txt');
    expect(pushedFiles).not.toContain('.github/workflows/sync-public.yml');
    expect(pushedFiles.some((f) => f.startsWith('src/') || f.startsWith('public/'))).toBe(false);

    // Re-running sync with identical state should be an idempotent no-op
    syncPublicRepo({
      outDir: mirrorDir,
      remoteUrl: bareRemote,
      branch: 'main',
      initGit: true,
      commit: true,
      push: true,
      force: false,
    });
    const commitCountAfterNoop = Number(
      execFileSync('git', ['rev-list', '--count', 'main'], {
        cwd: bareRemote,
        encoding: 'utf8',
      }).trim()
    );
    expect(commitCountAfterNoop).toBe(2);

    // Auth helper injects scoped HTTP extraheader + empty credential.helper and keeps 2-arg support
    const capturedEnv = withGitAuthEnv(
      'ghp_test_token_123456',
      (env: NodeJS.ProcessEnv) => ({ ...env }),
      'https://github.com/sea-fr/sea.git'
    );
    expect(capturedEnv.GIT_TERMINAL_PROMPT).toBe('0');
    expect(capturedEnv.GIT_CONFIG_COUNT).toBe('3');
    expect(capturedEnv.GIT_CONFIG_KEY_0).toBe('credential.helper');
    expect(capturedEnv.GIT_CONFIG_VALUE_0).toBe('');
    expect(capturedEnv.GIT_CONFIG_KEY_1).toBe('http.https://github.com/.extraheader');
    expect(capturedEnv.GIT_CONFIG_VALUE_1).toBe('');
    expect(capturedEnv.GIT_CONFIG_KEY_2).toBe('http.https://github.com/.extraheader');
    expect(capturedEnv.GIT_CONFIG_VALUE_2).toMatch(/^AUTHORIZATION: basic /);

    const compatEnv = withGitAuthEnv('ghp_compat_123', (env: NodeJS.ProcessEnv) => ({ ...env }));
    expect(compatEnv.GIT_CONFIG_KEY_2).toBe('http.https://github.com/.extraheader');

    const parsed = parseArgs(['--remote', bareRemote, '--branch', 'main', '--push', '--force']);
    expect(parsed.force).toBe(true);
    expect(parsed.push).toBe(true);
    expect(parsed.branchExplicit).toBe(true);

    // Auto-detects remote default branch (e.g. master) when branchExplicit is false
    const masterBare = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-master-bare-'));
    const masterSeed = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-master-seed-'));
    const masterMirror = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-master-mirror-'));
    tempDirs.push(masterBare, masterSeed, masterMirror);

    execFileSync('git', ['init', '--bare', '-b', 'master'], { cwd: masterBare, stdio: 'pipe' });
    execFileSync('git', ['clone', masterBare, masterSeed], { stdio: 'pipe' });
    execFileSync('git', ['checkout', '-B', 'master'], { cwd: masterSeed, stdio: 'pipe' });
    execFileSync('git', ['config', 'user.name', 'Seed'], { cwd: masterSeed, stdio: 'pipe' });
    execFileSync('git', ['config', 'user.email', 'seed@sea-fr.dev'], { cwd: masterSeed, stdio: 'pipe' });
    fs.writeFileSync(path.join(masterSeed, 'README.md'), 'master seed\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: masterSeed, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'init master'], { cwd: masterSeed, stdio: 'pipe' });
    execFileSync('git', ['push', '-u', 'origin', 'master'], { cwd: masterSeed, stdio: 'pipe' });

    const masterRes = syncPublicRepo({
      outDir: masterMirror,
      remoteUrl: masterBare,
      branchExplicit: false,
      initGit: true,
      commit: true,
      push: true,
    });
    expect(masterRes.branch).toBe('master');
    expect(
      Number(
        execFileSync('git', ['rev-list', '--count', 'master'], {
          cwd: masterBare,
          encoding: 'utf8',
        }).trim()
      )
    ).toBe(2);
  });

  it('orchestrates dual npm (@sea-fr) and GitHub Packages/Release publishing from public repo', async () => {
    const defOpts = parsePublicPublishArgs([]);
    expect(defOpts.mode).toBe('staging');
    expect(defOpts.npm).toBe(true);
    expect(defOpts.github).toBe(true);
    expect(defOpts.packages).toBe(true);
    expect(defOpts.release).toBe(true);
    expect(defOpts.scope).toBe('@sea-fr');
    expect(defOpts.tag).toBe('staging');
    expect(defOpts.prerelease).toBe('');
    expect(parsePublicPublishArgs(['--staging', '--prerelease']).prerelease).toBe('');

    const prodOpts = parsePublicPublishArgs(['--prod', '--no-release']);
    expect(prodOpts.mode).toBe('prod');
    expect(prodOpts.isStaging).toBe(false);
    expect(prodOpts.tag).toBe('latest');
    expect(prodOpts.npm).toBe(true);
    expect(prodOpts.github).toBe(true);
    expect(prodOpts.release).toBe(false);

    const npmOnly = parsePublicPublishArgs(['--prod', '--npm-only', '--provenance']);
    expect(npmOnly.npm).toBe(true);
    expect(npmOnly.github).toBe(false);
    expect(npmOnly.provenance).toBe(true);

    const ghOnly = parsePublicPublishArgs(['--github-only', '--git-tag', 'v0.1.0-rc.1']);
    expect(ghOnly.npm).toBe(false);
    expect(ghOnly.github).toBe(true);
    expect(ghOnly.gitTag).toBe('v0.1.0-rc.1');

    expect(() => parsePublicPublishArgs(['--prod', '--tag', 'staging'])).toThrow(/Refusing --prod/);

    // Dry-run dual publish across all 18 @sea-fr/* packages (plus create-sea on npm) without touching workspace files
    const artifactsOut = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-pub-public-'));
    tempDirs.push(artifactsOut);

    const dryResult = await publishFromPublicRepo({
      mode: 'prod',
      isStaging: false,
      npm: true,
      github: true,
      packages: true,
      release: true,
      dryRun: true,
      skipBuild: true,
      tag: 'latest',
      scope: '@sea-fr',
      outDir: artifactsOut,
    });

    expect(dryResult.repo).toBe('sea-fr/sea');
    expect(dryResult.scope).toBe('@sea-fr');
    expect(dryResult.npmResults).toHaveLength(22);
    expect(dryResult.npmResults![0].name).toMatch(/^@sea-fr\//);
    expect(dryResult.npmResults!.some((r: { name: string }) => r.name === '@sea-fr/create')).toBe(true);
    expect(dryResult.npmResults!.some((r: { name: string }) => r.name === 'create-sea')).toBe(true);
    expect(dryResult.githubResult?.syncResult).toBeNull();
    expect(dryResult.githubResult?.publishedPackages).toHaveLength(21);
    expect(dryResult.githubResult?.publishedPackages![0].name).toMatch(/^@sea-fr\//);
    expect(
      dryResult.githubResult?.publishedPackages!.some((r: { name: string }) => r.name === 'create-sea')
    ).toBe(false);
    expect(dryResult.githubResult?.releaseInfo?.assets).toContain('SHA256SUMS.txt');
    expect(dryResult.githubResult?.releaseInfo?.assets).toContain('release-manifest.json');
    expect(
      dryResult.githubResult?.releaseInfo?.assets.some(
        (name: string) => name.startsWith('sea-fr-') && name.endsWith('.tgz')
      )
    ).toBe(true);

    // Live mode fails fast when required credentials are absent
    const prevNpm = process.env.NPM_TOKEN;
    const prevNodeAuth = process.env.NODE_AUTH_TOKEN;
    const prevGh = process.env.GITHUB_TOKEN;
    const prevGhPat = process.env.GH_PAT;
    const prevGhToken = process.env.GH_TOKEN;
    const prevOidcReqUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
    delete process.env.NPM_TOKEN;
    delete process.env.NODE_AUTH_TOKEN;
    delete process.env.GITHUB_TOKEN;
    delete process.env.GH_PAT;
    delete process.env.GH_TOKEN;
    delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;

    try {
      await expect(
        publishFromPublicRepo({
          mode: 'prod',
          isStaging: false,
          npm: true,
          github: false,
          dryRun: false,
          skipBuild: true,
          tag: 'latest',
        })
      ).rejects.toThrow(/NPM_TOKEN/);

      await expect(
        publishFromPublicRepo({
          mode: 'prod',
          isStaging: false,
          npm: false,
          github: true,
          packages: true,
          release: true,
          dryRun: false,
          skipBuild: true,
          tag: 'latest',
        })
      ).rejects.toThrow(/GITHUB_TOKEN/);
    } finally {
      if (prevNpm !== undefined) process.env.NPM_TOKEN = prevNpm;
      if (prevNodeAuth !== undefined) process.env.NODE_AUTH_TOKEN = prevNodeAuth;
      if (prevGh !== undefined) process.env.GITHUB_TOKEN = prevGh;
      if (prevGhPat !== undefined) process.env.GH_PAT = prevGhPat;
      if (prevGhToken !== undefined) process.env.GH_TOKEN = prevGhToken;
      if (prevOidcReqUrl !== undefined) process.env.ACTIONS_ID_TOKEN_REQUEST_URL = prevOidcReqUrl;
    }
  }, 120_000);

  it('extracts matching CHANGELOG sections and formats GitHub Release notes across stable & prerelease tags', async () => {
    const v200 = extractChangelogNotes('v2.0.0');
    expect(v200.found).toBe(true);
    expect(v200.matchedVersion).toBe('2.0.0');
    expect(v200.heading).toContain('2.0.0');
    expect(v200.body).toContain('@sea-fr/runtime@2.0.0');

    const v100Rc1 = extractChangelogNotes('v1.0.0-rc.1');
    expect(v100Rc1.found).toBe(true);
    expect(v100Rc1.matchedVersion).toBe('1.0.0-rc.1');
    expect(v100Rc1.heading).toContain('1.0.0-rc.1');
    expect(v100Rc1.body).toContain('api-freeze-1.0.json');

    const v012 = extractChangelogNotes('v0.1.2');
    expect(v012.found).toBe(true);
    expect(v012.matchedVersion).toBe('0.1.2');
    expect(v012.heading).toContain('0.1.2');
    expect(v012.body).toContain('await parent()');
    expect(v012.body).toContain('use:enhance');
    expect(v012.body).toContain('@sea/icons');
    expect(v012.body).toContain('sea-check');

    const v012Staging = extractChangelogNotes('v0.1.2-staging.1');
    expect(v012Staging.found).toBe(true);
    expect(v012Staging.matchedVersion).toBe('0.1.2');

    const v011 = extractChangelogNotes('v0.1.1');
    expect(v011.found).toBe(true);
    expect(v011.matchedVersion).toBe('0.1.1');
    expect(v011.heading).toContain('0.1.1');
    expect(v011.body).toContain('create-sea');
    expect(v011.body).toContain('Vite 8 Native Config Loader');

    const stagingMatch = extractChangelogNotes('v0.1.1-staging.1');
    expect(stagingMatch.found).toBe(true);
    expect(stagingMatch.matchedVersion).toBe('0.1.1');

    const v010 = extractChangelogNotes('0.1.0');
    expect(v010.found).toBe(true);
    expect(v010.matchedVersion).toBe('0.1.0');
    expect(v010.body).toContain('Standard Schema Server Action Validation');

    const missing = extractChangelogNotes('9.9.9');
    expect(missing.found).toBe(false);

    const stableBody = formatGitHubReleaseBody({ tagName: 'v0.1.2', prerelease: false });
    expect(stableBody).toContain('## Changelog (');
    expect(stableBody).toContain('npm create sea@latest my-app');
    expect(stableBody).toContain('npm install @sea-fr/runtime@0.1.2');

    const preBody = formatGitHubReleaseBody({ tagName: 'v0.1.2-staging', prerelease: true });
    expect(preBody).toContain('Pre-release:');
    expect(preBody).toContain('@sea-fr/runtime@staging');

    const parsedExtract = parseGitHubArgs([
      '--extract-notes',
      '--tag',
      'v0.1.2',
      '--notes-out',
      '.release-artifacts/RELEASE_NOTES.md',
    ]);
    expect(parsedExtract.extractNotes).toBe(true);
    expect(parsedExtract.tag).toBe('v0.1.2');
    expect(parsedExtract.notesOut).toBe('.release-artifacts/RELEASE_NOTES.md');

    const notesTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-gh-notes-'));
    tempDirs.push(notesTmp);
    const outFile = path.join(notesTmp, 'RELEASE_NOTES.md');
    const extractResult = await publishToGitHub({
      extractNotes: true,
      tag: 'v0.1.2',
      notesOut: outFile,
    });
    expect(extractResult.tag).toBe('v0.1.2');
    expect(fs.readFileSync(outFile, 'utf8')).toContain('## Changelog (');

    const workflowYaml = fs.readFileSync(path.resolve('.github/workflows/publish.yml'), 'utf8');
    expect(workflowYaml).toContain('github-release');
    expect(workflowYaml).toContain('release_tag');
    expect(workflowYaml).toContain('version_bump');
    expect(workflowYaml).toContain('scripts/bump-version.mjs');
    expect(workflowYaml).toContain('staged_publish');
    expect(workflowYaml).toContain('npm_otp');
    expect(workflowYaml).toContain('npm@^11.15.0');
    expect(workflowYaml).toContain('body_path: .release-artifacts/RELEASE_NOTES.md');
    expect(workflowYaml).toContain('RESOLVED_STAGING_REG');
    const stagingNpmStep = workflowYaml.split('Publish @sea-fr/* to Staging npm')[1]?.split('Publish @sea-fr/* to GitHub Packages')[0] ?? '';
    expect(stagingNpmStep).toContain('publish-npm.mjs');
    expect(stagingNpmStep).not.toContain('--prerelease');

    const npmDefaultStage = parseNpmArgs(['--prod']);
    expect(npmDefaultStage.stage).toBe(true);
    expect(npmDefaultStage.allowExisting).toBe(false);
    const npmAllowExisting = parseNpmArgs(['--prod', '--allow-existing']);
    expect(npmAllowExisting.allowExisting).toBe(true);
    const npmDirectNoStage = parseNpmArgs(['--prod', '--no-stage']);
    expect(npmDirectNoStage.stage).toBe(false);
    const npmWithOtp = parseNpmArgs(['--prod', '--otp', '123456']);
    expect(npmWithOtp.otp).toBe('123456');
    expect(npmWithOtp.stage).toBe(false);

    const prepDefaultStage = parsePrepareArgs(['--publish']);
    expect(prepDefaultStage.stage).toBe(true);
    expect(prepDefaultStage.allowExisting).toBe(false);
    expect(parsePrepareArgs(['--publish', '--allow-existing']).allowExisting).toBe(true);
    expect(parsePrepareArgs(['--publish', '--skip-published']).allowExisting).toBe(true);
    const prepNoStage = parsePrepareArgs(['--publish', '--no-stage']);
    expect(prepNoStage.stage).toBe(false);
    const prepWithOtp = parsePrepareArgs(['--publish', '--otp=654321']);
    expect(prepWithOtp.otp).toBe('654321');
    expect(prepWithOtp.stage).toBe(false);

    expect(
      isPackageVersionPublished(
        '@sea-fr/types',
        '0.1.2',
        'https://registry.npmjs.org/',
        process.env,
        () => '0.1.2\n'
      )
    ).toBe(true);
    expect(
      isPackageVersionPublished(
        '@sea-fr/types',
        '0.1.2',
        'https://registry.npmjs.org',
        process.env,
        () => {
          throw new Error('404 Not Found');
        }
      )
    ).toBe(false);

    const publicProdStage = parsePublicPublishArgs(['--prod']);
    expect(publicProdStage.stage).toBe(true);
    const publicProdNoStage = parsePublicPublishArgs(['--prod', '--no-stage']);
    expect(publicProdNoStage.stage).toBe(false);

    expect(supportsNpmStagedPublish('10.9.9')).toBe(false);
    expect(supportsNpmStagedPublish('11.14.9')).toBe(false);
    expect(supportsNpmStagedPublish('11.15.0')).toBe(true);
    expect(supportsNpmStagedPublish('12.0.0')).toBe(true);

    expect(
      buildNpmPublishArgs({
        tag: 'latest',
        provenance: true,
        stage: true,
        otp: '123456',
        isOfficialNpmRegistry: true,
      })
    ).toEqual(['stage', 'publish', '--access', 'public', '--tag', 'latest', '--provenance']);

    expect(
      buildNpmPublishArgs({
        tag: 'latest',
        registry: 'https://npm.pkg.github.com',
        provenance: true,
        stage: true,
        isOfficialNpmRegistry: false,
      })
    ).toEqual(['publish', '--access', 'public', '--tag', 'latest', '--registry', 'https://npm.pkg.github.com']);

    expect(workflowYaml).not.toContain("registry-url: 'https://registry.npmjs.org'");
    expect(workflowYaml).toContain('EXPECTED_PUBLIC_REPO');
    expect(workflowYaml).toContain("vars.PUBLIC_REPO_SLUG || 'sea-fr/sea'");

    expect(sanitizeNpmToken('  "npm_abc123" \n')).toBe('npm_abc123');
    expect(sanitizeNpmToken(" 'npm_xyz' ")).toBe('npm_xyz');

    const prevOidcUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
    const prevNodeAuth = process.env.NODE_AUTH_TOKEN;
    const prevUserCfg = process.env.NPM_CONFIG_USERCONFIG;
    const prevGhActions = process.env.GITHUB_ACTIONS;
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL = 'https://token.actions.githubusercontent.com/test';
    process.env.NODE_AUTH_TOKEN = '';
    try {
      const oidcNpmrc = withTempNpmrc(
        { registry: 'https://registry.npmjs.org', token: '' },
        (env: NodeJS.ProcessEnv) => ({
          content: fs.readFileSync(env.NPM_CONFIG_USERCONFIG!, 'utf8'),
          nodeAuthToken: env.NODE_AUTH_TOKEN,
        })
      );
      expect(oidcNpmrc.content).toContain('registry=https://registry.npmjs.org');
      expect(oidcNpmrc.content).not.toContain('_authToken=');
      expect(oidcNpmrc.nodeAuthToken).toBeUndefined();

      const brokenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-broken-npmrc-'));
      tempDirs.push(brokenDir);
      const brokenNpmrc = path.join(brokenDir, '.npmrc');
      fs.writeFileSync(brokenNpmrc, '//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}\n', 'utf8');
      delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
      process.env.NPM_CONFIG_USERCONFIG = brokenNpmrc;
      const isolated = withTempNpmrc(
        { registry: 'https://registry.npmjs.org', token: '' },
        (env: NodeJS.ProcessEnv) => ({
          userConfig: env.NPM_CONFIG_USERCONFIG,
          content: fs.readFileSync(env.NPM_CONFIG_USERCONFIG!, 'utf8'),
        })
      );
      expect(isolated.userConfig).not.toBe(brokenNpmrc);
      expect(isolated.content).not.toContain('${NODE_AUTH_TOKEN}');

      const validAuth = verifyNpmAuth(
        { registry: 'https://registry.npmjs.org', token: '"npm_valid_token"' },
        ((_cmd: string, args: string[], opts?: Record<string, any>) => {
          expect(args).toContain('whoami');
          const rc = fs.readFileSync(opts!.env.NPM_CONFIG_USERCONFIG, 'utf8');
          expect(rc).toContain('_authToken=npm_valid_token');
          return 'sea-publisher\n';
        }) as unknown as typeof execFileSync
      );
      expect(validAuth).toEqual({ ok: true, mode: 'token', username: 'sea-publisher' });

      expect(() =>
        verifyNpmAuth(
          { registry: 'https://registry.npmjs.org', token: 'npm_expired' },
          (() => {
            const err = new Error('Command failed') as Error & { stderr?: string };
            err.stderr = 'npm error code E401\nUnable to authenticate';
            throw err;
          }) as unknown as typeof execFileSync
        )
      ).toThrow(/NPM_TOKEN authentication failed.*E401/);

      process.env.GITHUB_ACTIONS = 'true';
      process.env.ACTIONS_ID_TOKEN_REQUEST_URL = 'https://token.actions.githubusercontent.com/test';
      expect(
        verifyNpmAuth({ registry: 'https://registry.npmjs.org', token: '' }, (() => {
          throw new Error('whoami should not run under OIDC');
        }) as unknown as typeof execFileSync)
      ).toEqual({ ok: true, mode: 'oidc-trusted-publisher', username: '' });
    } finally {
      if (prevOidcUrl === undefined) delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
      else process.env.ACTIONS_ID_TOKEN_REQUEST_URL = prevOidcUrl;
      if (prevNodeAuth === undefined) delete process.env.NODE_AUTH_TOKEN;
      else process.env.NODE_AUTH_TOKEN = prevNodeAuth;
      if (prevUserCfg === undefined) delete process.env.NPM_CONFIG_USERCONFIG;
      else process.env.NPM_CONFIG_USERCONFIG = prevUserCfg;
      if (prevGhActions === undefined) delete process.env.GITHUB_ACTIONS;
      else process.env.GITHUB_ACTIONS = prevGhActions;
    }
  });
});
