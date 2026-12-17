import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const DEFAULT_OUT_DIR = '.sea-public-repo';
export const DEFAULT_REMOTE_URL = 'https://github.com/sea-fr/sea.git';
export const DEFAULT_BRANCH = 'main';

export const FORBIDDEN_WEBSITE_PATHS = [
  'src',
  'public',
  'index.html',
  'vite.config.ts',
  'metadata.json',
  '.env.example',
  'playground',
  'workspace',
  '.aistudio',
  'packages/e2e',
  'tests/website.test.ts',
  'tests/playground.test.ts',
  'tests/cloudflare-deploy.test.ts',
  'tests/llms-agent.test.ts',
  'tests/doc-content.test.ts',
  'dev-dist',
];

export const EXCLUDED_PACKAGES = new Set(['e2e']);
export const PUBLIC_EXCLUDED_WORKFLOWS = new Set(['sync-public.yml']);

export function parseArgs(argv) {
  let outDir = DEFAULT_OUT_DIR;
  let remoteUrl = process.env.PUBLIC_REPO_URL || DEFAULT_REMOTE_URL;
  let branch = process.env.PUBLIC_REPO_BRANCH || DEFAULT_BRANCH;
  let branchExplicit = Boolean(process.env.PUBLIC_REPO_BRANCH);
  let initGit = false;
  let commit = false;
  let push = false;
  let force = false;
  let dryRun = false;
  let preserveGit = true;
  let commitMessage = 'chore: sync library packages, docs, and open-source files';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--out' || arg === '-o') && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
    } else if (arg === '--remote' && argv[i + 1]) {
      remoteUrl = argv[++i];
    } else if (arg.startsWith('--remote=')) {
      remoteUrl = arg.slice('--remote='.length);
    } else if (arg === '--branch' && argv[i + 1]) {
      branch = argv[++i];
      branchExplicit = true;
    } else if (arg.startsWith('--branch=')) {
      branch = arg.slice('--branch='.length);
      branchExplicit = true;
    } else if (arg === '--git') {
      initGit = true;
    } else if (arg === '--commit') {
      initGit = true;
      commit = true;
    } else if ((arg === '-m' || arg === '--message') && argv[i + 1]) {
      initGit = true;
      commit = true;
      commitMessage = argv[++i];
    } else if (arg === '--push') {
      initGit = true;
      commit = true;
      push = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--no-preserve-git') {
      preserveGit = false;
    }
  }

  return {
    outDir,
    remoteUrl,
    branch,
    branchExplicit,
    initGit,
    commit,
    push,
    force,
    dryRun,
    preserveGit,
    commitMessage,
  };
}

function cleanTargetDir(targetRoot, preserveGit) {
  if (!fs.existsSync(targetRoot)) {
    fs.mkdirSync(targetRoot, { recursive: true });
    return;
  }
  for (const entry of fs.readdirSync(targetRoot)) {
    if (preserveGit && entry === '.git') continue;
    fs.rmSync(path.join(targetRoot, entry), { recursive: true, force: true });
  }
}

function copyFiltered(srcPath, destPath, shouldInclude) {
  if (!fs.existsSync(srcPath)) return;
  const stat = fs.lstatSync(srcPath);
  if (stat.isSymbolicLink()) return;
  if (!shouldInclude(srcPath, stat.isDirectory())) return;

  if (stat.isDirectory()) {
    fs.mkdirSync(destPath, { recursive: true });
    for (const entry of fs.readdirSync(srcPath)) {
      copyFiltered(path.join(srcPath, entry), path.join(destPath, entry), shouldInclude);
    }
    return;
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(srcPath, destPath);
}

export function buildPublicPackageJson(sourceRootPkg) {
  const deps = sourceRootPkg.dependencies ?? {};
  const devDeps = sourceRootPkg.devDependencies ?? {};

  const pickVersion = (name, fallback) => deps[name] ?? devDeps[name] ?? fallback;

  let workspaceVersion = '0.1.2';
  const runtimePkgPath = path.join(repoRoot, 'packages', 'runtime', 'package.json');
  if (fs.existsSync(runtimePkgPath)) {
    try {
      const runtimePkg = JSON.parse(fs.readFileSync(runtimePkgPath, 'utf8'));
      if (runtimePkg.version) workspaceVersion = runtimePkg.version;
    } catch {
      // Fallback to default version
    }
  }

  return {
    name: 'sea-framework',
    private: true,
    version: workspaceVersion,
    description:
      'Compiler-first, fine-grained reactive TypeScript UI & fullstack framework without a Virtual DOM.',
    license: 'MIT',
    author: 'Sea Framework Authors',
    homepage: 'https://github.com/sea-fr/sea#readme',
    repository: {
      type: 'git',
      url: 'git+https://github.com/sea-fr/sea.git',
    },
    bugs: {
      url: 'https://github.com/sea-fr/sea/issues',
    },
    type: 'module',
    workspaces: ['packages/*'],
    scripts: {
      prepare: 'node scripts/link-workspaces.mjs',
      build: 'node scripts/build-all.mjs',
      'build:packages': 'node scripts/build-all.mjs',
      clean: 'rm -rf dist packages/*/dist .release-artifacts',
      lint: 'tsc --noEmit',
      check: 'node packages/cli/dist/bin.mjs check examples/',
      format: 'prettier --write "**/*.sea"',
      'format:check': 'prettier --check "**/*.sea"',
      test: 'vitest run',
      'test:watch': 'vitest',
      'test:e2e': 'node -e "if (require(\'fs\').existsSync(\'packages/e2e/playwright.config.ts\')) { require(\'child_process\').execSync(\'npx playwright test --config=packages/e2e/playwright.config.ts\', { stdio: \'inherit\' }); } else { console.log(\'Playwright E2E suite skipped: packages/e2e not present in public repo.\'); }"',
      bench: 'node --import tsx/esm benchmarks/runner.ts',
      'publish:check': 'node scripts/prepare-publish.mjs --check',
      'publish:pack': 'node scripts/prepare-publish.mjs --pack --out-dir .release-artifacts',
      'publish:npm:staging': 'node scripts/publish-npm.mjs --staging',
      'publish:npm:staging:dry-run': 'node scripts/publish-npm.mjs --staging --dry-run',
      'publish:npm': 'node scripts/publish-npm.mjs --prod',
      'publish:npm:direct': 'node scripts/publish-npm.mjs --prod --no-stage',
      'publish:npm:canonical': 'node scripts/publish-npm.mjs --prod --scope @sea',
      'publish:github': 'node scripts/publish-github.mjs --release --packages',
      'publish:github:dry-run': 'node scripts/publish-github.mjs --release --packages --dry-run',
      'publish:github:packages': 'node scripts/publish-github.mjs --packages',
      'publish:github:release': 'node scripts/publish-github.mjs --release',
      'publish:public': 'node scripts/publish-public.mjs --staging',
      'publish:public:dry-run': 'node scripts/publish-public.mjs --prod --dry-run',
      'publish:public:staging': 'node scripts/publish-public.mjs --staging',
      'publish:public:prod': 'node scripts/publish-public.mjs --prod',
      'sync:public': 'node scripts/sync-public-repo.mjs --out .sea-public-repo',
      'sync:public:push': 'node scripts/sync-public-repo.mjs --out .sea-public-repo --push',
      'sync:reverse': 'node scripts/sync-from-public-pr.mjs',
      'pr:review': 'node scripts/review-public-pr.mjs',
      'version:bump': 'node scripts/bump-version.mjs',
      'version:bump:patch': 'node scripts/bump-version.mjs patch',
      'version:bump:minor': 'node scripts/bump-version.mjs minor',
      'version:bump:major': 'node scripts/bump-version.mjs major',
      changeset: 'node scripts/changeset.mjs status',
      'changeset:add': 'node scripts/changeset.mjs add',
      'changeset:status': 'node scripts/changeset.mjs status',
      'changeset:version': 'node scripts/changeset.mjs version',
      'changeset:bump': 'node scripts/changeset.mjs bump',
      'changeset:publish': 'node scripts/changeset.mjs publish',
      'vscode:build': 'node scripts/build-vscode-extension.mjs --skip-vsix',
      'vscode:package': 'node scripts/build-vscode-extension.mjs --out-dir .release-artifacts',
      'publish:vscode:dry-run': 'node scripts/publish-vscode.mjs --dry-run',
      'publish:vscode:marketplace': 'node scripts/publish-vscode.mjs --marketplace',
      'publish:vscode:ovsx': 'node scripts/publish-vscode.mjs --ovsx',
      'publish:vscode': 'node scripts/publish-vscode.mjs --all',
    },
    devDependencies: {
      '@babel/parser': pickVersion('@babel/parser', '^8.1.3'),
      '@types/node': pickVersion('@types/node', '^22.14.0'),
      dotenv: pickVersion('dotenv', '^17.2.3'),
      esbuild: pickVersion('esbuild', '^0.27.0'),
      'happy-dom': pickVersion('happy-dom', '^21.0.4'),
      'lucide-react': pickVersion('lucide-react', '^1.84.0'),
      'magic-string': pickVersion('magic-string', '^1.4.5'),
      prettier: pickVersion('prettier', '^3.10.1'),
      tsx: pickVersion('tsx', '^4.21.0'),
      typescript: pickVersion('typescript', '^7.0.2'),
      vite: pickVersion('vite', '^8.3.0'),
      vitest: pickVersion('vitest', '^5.1.2'),
    },
    engines: {
      node: '>=20.0.0',
    },
  };
}

export function buildPublicPackageLock(sourceLock, publicPkg) {
  const nextPackages = {};
  for (const [key, value] of Object.entries(sourceLock.packages ?? {})) {
    if (key === 'packages/e2e' || key === 'node_modules/@sea/e2e' || key.startsWith('node_modules/@sea-fr/')) continue;
    if (key === '') {
      nextPackages[''] = {
        name: publicPkg.name,
        version: publicPkg.version,
        license: publicPkg.license,
        workspaces: publicPkg.workspaces,
        devDependencies: publicPkg.devDependencies,
      };
      continue;
    }
    nextPackages[key] = value;
  }

  return {
    ...sourceLock,
    name: publicPkg.name,
    version: publicPkg.version,
    workspaces: publicPkg.workspaces,
    packages: nextPackages,
  };
}

export function buildPublicTsconfig(sourceTsconfig) {
  const nextPaths = {};
  for (const [key, val] of Object.entries(sourceTsconfig.compilerOptions?.paths ?? {})) {
    if (key === '@/*') continue;
    nextPaths[key] = val;
  }

  return {
    compilerOptions: {
      target: 'ES2022',
      useDefineForClassFields: false,
      module: 'ESNext',
      types: ['node', 'vite/client'],
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      skipLibCheck: true,
      moduleResolution: 'bundler',
      isolatedModules: true,
      moduleDetection: 'force',
      allowJs: true,
      paths: nextPaths,
      allowImportingTsExtensions: true,
      noEmit: true,
    },
    exclude: ['dist', 'packages/*/dist', 'editors', 'templates', 'examples', '.release-artifacts'],
  };
}

function runGit(cwd, args, options = {}) {
  const { allowFailure = false, env = process.env } = options;
  try {
    return execFileSync('git', args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: allowFailure ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
  } catch (err) {
    if (allowFailure) return null;
    throw err;
  }
}

function runGitResult(cwd, args, options = {}) {
  const { env = process.env } = options;
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, stdout, stderr: '', status: 0 };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err.stdout || ''),
      stderr: String(err.stderr || err.message || ''),
      status: err.status ?? 1,
    };
  }
}

export function withGitAuthEnv(token, fn, remoteUrl = DEFAULT_REMOTE_URL) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return fn(process.env);
  }
  const askPassDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-git-auth-'));
  const askPassScript = path.join(askPassDir, 'askpass.sh');
  fs.writeFileSync(
    askPassScript,
    '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "x-access-token" ;;\n  *) printf "%s\\n" "$SEA_GIT_TOKEN" ;;\nesac\n',
    { mode: 0o700 }
  );

  const authEnv = {
    ...process.env,
    GIT_ASKPASS: askPassScript,
    GIT_TERMINAL_PROMPT: '0',
    SEA_GIT_TOKEN: cleanToken,
  };

  try {
    const parsed = new URL(remoteUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const basicAuth = Buffer.from(`x-access-token:${cleanToken}`, 'utf8').toString('base64');
      authEnv.GIT_CONFIG_COUNT = '3';
      authEnv.GIT_CONFIG_KEY_0 = 'credential.helper';
      authEnv.GIT_CONFIG_VALUE_0 = '';
      authEnv.GIT_CONFIG_KEY_1 = `http.${parsed.origin}/.extraheader`;
      authEnv.GIT_CONFIG_VALUE_1 = '';
      authEnv.GIT_CONFIG_KEY_2 = `http.${parsed.origin}/.extraheader`;
      authEnv.GIT_CONFIG_VALUE_2 = `AUTHORIZATION: basic ${basicAuth}`;
    }
  } catch {
    // Local file path or non-URL remote falls back to default git transport
  }

  try {
    return fn(authEnv);
  } finally {
    fs.rmSync(askPassDir, { recursive: true, force: true });
  }
}

export function resolveSyncToken(env = process.env) {
  return String(
    env.GH_PAT ||
      env.PUBLIC_REPO_TOKEN ||
      env.GITHUB_TOKEN ||
      env.GH_TOKEN ||
      env.SYNC_TOKEN ||
      env.PUBLIC_TOKEN ||
      ''
  ).trim();
}

export function parseGitHubRepoSlug(remoteUrl) {
  try {
    const parsed = new URL(remoteUrl);
    if (parsed.hostname !== 'github.com') return null;
    const match = parsed.pathname.replace(/\.git$/i, '').match(/^\/([^/]+)\/([^/]+)\/?$/);
    if (!match) return null;
    return `${match[1]}/${match[2]}`;
  } catch {
    return null;
  }
}

export async function preflightGitHubPushAccess(remoteUrl, token) {
  const slug = parseGitHubRepoSlug(remoteUrl);
  if (!slug) return { ok: true, skipped: true };
  if (!token) {
    throw new Error(
      `[sync-public-repo] Missing GitHub token to push to https://github.com/${slug}. ` +
        `Configure secret GH_PAT or PUBLIC_REPO_TOKEN with "Contents: Read and write" access to ${slug}.`
    );
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${slug}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'sea-public-repo-sync',
      },
    });
    if (res.status === 401) {
      throw new Error(
        `[sync-public-repo] Token rejected by GitHub API (401 Unauthorized) for ${slug}. ` +
          `Regenerate GH_PAT / PUBLIC_REPO_TOKEN and verify there are no extra spaces.`
      );
    }
    if (res.status === 404) {
      throw new Error(
        `[sync-public-repo] GitHub repository "${slug}" returned 404 Not Found for the provided token. ` +
          `Confirm that https://github.com/${slug} exists and that your Fine-grained PAT explicitly grants access to "${slug}".`
      );
    }
    if (res.status === 403) {
      throw new Error(
        `[sync-public-repo] GitHub API denied access (403 Forbidden) to ${slug}. ` +
          `Verify token permissions and organization SSO/PAT policies.`
      );
    }
    if (res.ok) {
      const repoData = await res.json();
      if (repoData.permissions && repoData.permissions.push === false) {
        throw new Error(
          `[sync-public-repo] Token has read-only access to ${slug} (permissions.push=false). ` +
            `Update GH_PAT to include "Contents: Read and write" on ${slug}.`
        );
      }
      return { ok: true, defaultBranch: repoData.default_branch || DEFAULT_BRANCH };
    }
  } catch (err) {
    if (err.message?.startsWith('[sync-public-repo]')) {
      throw err;
    }
    // Network/API hiccup should not block actual git push attempt
  }
  return { ok: true };
}

export function syncPublicRepo(rawOpts = {}) {
  const opts = {
    outDir: DEFAULT_OUT_DIR,
    remoteUrl: process.env.PUBLIC_REPO_URL || DEFAULT_REMOTE_URL,
    branch: process.env.PUBLIC_REPO_BRANCH || DEFAULT_BRANCH,
    branchExplicit: Boolean(rawOpts.branch || process.env.PUBLIC_REPO_BRANCH),
    initGit: false,
    commit: false,
    push: false,
    force: false,
    dryRun: false,
    preserveGit: true,
    commitMessage: 'chore: sync library packages, docs, and open-source files',
    ...rawOpts,
  };

  const targetRoot = path.resolve(repoRoot, opts.outDir);

  if (targetRoot === repoRoot) {
    throw new Error('Refusing to sync into workspace root directory.');
  }

  cleanTargetDir(targetRoot, opts.preserveGit);

  // 1. Copy root open-source compliance & repository config files
  const rootFiles = [
    'README.md',
    'LICENSE',
    'NOTICE',
    'CONTRIBUTING.md',
    'CODE_OF_CONDUCT.md',
    'GOVERNANCE.md',
    'MAINTAINERS.md',
    'SECURITY.md',
    'SUPPORT.md',
    'CHANGELOG.md',
    '.editorconfig',
    '.prettierrc',
    'tsconfig.base.json',
    'vitest.config.ts',
  ];
  for (const file of rootFiles) {
    const src = path.join(repoRoot, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetRoot, file));
    }
  }

  // 2. Write sanitized website-free root config files
  const sourceRootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const publicPkg = buildPublicPackageJson(sourceRootPkg);
  fs.writeFileSync(
    path.join(targetRoot, 'package.json'),
    `${JSON.stringify(publicPkg, null, 2)}\n`,
    'utf8'
  );

  const lockSrc = path.join(repoRoot, 'package-lock.json');
  if (fs.existsSync(lockSrc)) {
    const sourceLock = JSON.parse(fs.readFileSync(lockSrc, 'utf8'));
    fs.writeFileSync(
      path.join(targetRoot, 'package-lock.json'),
      `${JSON.stringify(buildPublicPackageLock(sourceLock, publicPkg), null, 2)}\n`,
      'utf8'
    );
  }

  const sourceTsconfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'tsconfig.json'), 'utf8'));
  fs.writeFileSync(
    path.join(targetRoot, 'tsconfig.json'),
    `${JSON.stringify(buildPublicTsconfig(sourceTsconfig), null, 2)}\n`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(targetRoot, 'pnpm-workspace.yaml'),
    "packages:\n  - 'packages/*'\n",
    'utf8'
  );

  fs.writeFileSync(
    path.join(targetRoot, '.gitignore'),
    [
      'node_modules/',
      'dist/',
      'packages/*/dist/',
      'coverage/',
      '.sea/',
      '.release-artifacts/',
      '*.tgz',
      '.DS_Store',
      '*.log',
      '.env*',
      '!.env.example',
      '',
    ].join('\n'),
    'utf8'
  );

  // 3. Copy ONLY library packages, docs, templates, editors, benchmarks, scripts, and .github OSS/CI files
  const ignoreDirs = new Set([
    'node_modules',
    'dist',
    '.git',
    '.sea',
    '.release-artifacts',
    'playwright-report',
    'test-results',
  ]);

  const packagesRoot = path.join(repoRoot, 'packages');
  copyFiltered(packagesRoot, path.join(targetRoot, 'packages'), (srcPath, isDir) => {
    const base = path.basename(srcPath);
    if (isDir && path.dirname(srcPath) === packagesRoot && EXCLUDED_PACKAGES.has(base)) {
      return false;
    }
    if (isDir && ignoreDirs.has(base)) return false;
    if (!isDir && (base.endsWith('.tgz') || base === '.DS_Store')) return false;
    return true;
  });

  for (const dir of ['.github', '.changeset', 'docs', 'examples', 'templates', 'editors', 'benchmarks', 'scripts']) {
    copyFiltered(path.join(repoRoot, dir), path.join(targetRoot, dir), (srcPath, isDir) => {
      const base = path.basename(srcPath);
      if (isDir && ignoreDirs.has(base)) return false;
      if (!isDir && (base.endsWith('.tgz') || base === '.DS_Store')) return false;
      if (!isDir && dir === '.github') {
        const rel = path.relative(repoRoot, srcPath).replace(/\\/g, '/');
        if (rel.startsWith('.github/workflows/') && PUBLIC_EXCLUDED_WORKFLOWS.has(base)) {
          return false;
        }
      }
      return true;
    });
  }

  // Ensure every package inside exported packages/* has root LICENSE
  const rootLicense = path.join(targetRoot, 'LICENSE');
  const exportedPackagesDir = path.join(targetRoot, 'packages');
  for (const entry of fs.readdirSync(exportedPackagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    fs.copyFileSync(rootLicense, path.join(exportedPackagesDir, entry.name, 'LICENSE'));
  }

  // 4. Copy ONLY library tests (strictly omit website, playground, cloudflare, and llms website tests)
  const excludedTests = new Set([
    'website.test.ts',
    'playground.test.ts',
    'cloudflare-deploy.test.ts',
    'llms-agent.test.ts',
    'doc-content.test.ts',
  ]);
  copyFiltered(path.join(repoRoot, 'tests'), path.join(targetRoot, 'tests'), (srcPath) => {
    return !excludedTests.has(path.basename(srcPath));
  });

  // 5. Verify zero website artifacts leaked into synced repo
  for (const forbidden of FORBIDDEN_WEBSITE_PATHS) {
    if (fs.existsSync(path.join(targetRoot, forbidden))) {
      throw new Error(`Forbidden website artifact found in public sync output: ${forbidden}`);
    }
  }

  const pkgDirs = fs
    .readdirSync(exportedPackagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory());

  console.log(
    `[sync-public-repo] Synced ${pkgDirs.length} library packages, docs, templates, editors, scripts, and OSS/CI files -> ${targetRoot}`
  );
  console.log(
    '[sync-public-repo] Website sources (src/, public/, index.html, playground/, packages/e2e/, website tests) excluded.'
  );

  // 6. Optional git initialization / commit / push for https://github.com/sea-fr/sea
  let activeBranch = opts.branch;
  if (opts.initGit) {
    const token = resolveSyncToken();

    const gitDir = path.join(targetRoot, '.git');
    if (!fs.existsSync(gitDir)) {
      runGit(targetRoot, ['init', '-b', activeBranch]);
    } else {
      runGit(targetRoot, ['checkout', '-B', activeBranch], { allowFailure: true });
    }

    const existingRemote = runGit(targetRoot, ['remote', 'get-url', 'origin'], {
      allowFailure: true,
    })?.trim();
    if (!existingRemote) {
      runGit(targetRoot, ['remote', 'add', 'origin', opts.remoteUrl]);
    } else if (existingRemote !== opts.remoteUrl) {
      runGit(targetRoot, ['remote', 'set-url', 'origin', opts.remoteUrl]);
    }

    // Auto-detect remote default branch (e.g. main vs master) when caller did not override branch
    if (!opts.dryRun && (opts.commit || opts.push) && !opts.branchExplicit) {
      const symrefRes = withGitAuthEnv(
        token,
        (authEnv) => runGitResult(targetRoot, ['ls-remote', '--symref', 'origin', 'HEAD'], { env: authEnv }),
        opts.remoteUrl
      );
      if (symrefRes.ok) {
        const match = symrefRes.stdout.match(/^ref:\s+refs\/heads\/([^\s]+)\s+HEAD/m);
        if (match?.[1] && match[1] !== activeBranch) {
          console.log(
            `[sync-public-repo] Detected remote default branch "${match[1]}" on ${opts.remoteUrl}; using "${match[1]}".`
          );
          activeBranch = match[1];
          runGit(targetRoot, ['checkout', '-B', activeBranch], { allowFailure: true });
        }
      }
    }

    // Fetch remote branch tip so commits stay clean fast-forwards without forcing history rewrites
    let remoteTip = null;
    if (!opts.dryRun && (opts.commit || opts.push)) {
      const fetchRes = withGitAuthEnv(
        token,
        (authEnv) =>
          runGitResult(
            targetRoot,
            ['fetch', 'origin', `${activeBranch}:refs/remotes/origin/${activeBranch}`, '--depth=1'],
            { env: authEnv }
          ),
        opts.remoteUrl
      );

      if (fetchRes.ok) {
        remoteTip =
          runGit(targetRoot, ['rev-parse', '--verify', `refs/remotes/origin/${activeBranch}`], {
            allowFailure: true,
          })?.trim() || null;
      } else {
        const stderrLower = fetchRes.stderr.toLowerCase();
        const isMissingRef =
          stderrLower.includes("couldn't find remote ref") ||
          stderrLower.includes('no matching refs') ||
          stderrLower.includes('does not exist');
        if (!isMissingRef && (stderrLower.includes('authentication') || stderrLower.includes('403') || stderrLower.includes('401') || stderrLower.includes('could not read') || stderrLower.includes('not found'))) {
          throw new Error(
            `[sync-public-repo] Failed to access ${opts.remoteUrl} before push: ${fetchRes.stderr.trim()}`
          );
        }
      }

      if (remoteTip) {
        runGit(targetRoot, ['reset', '--mixed', remoteTip]);
      }
    }

    runGit(targetRoot, ['add', '-A']);

    if (opts.commit) {
      const status = runGit(targetRoot, ['status', '--porcelain'], { allowFailure: true })?.trim() ?? '';
      if (status.length > 0) {
        const hasName = runGit(targetRoot, ['config', 'user.name'], { allowFailure: true })?.trim();
        const hasEmail = runGit(targetRoot, ['config', 'user.email'], { allowFailure: true })?.trim();
        if (!hasName) runGit(targetRoot, ['config', 'user.name', 'Sea Maintainer']);
        if (!hasEmail) runGit(targetRoot, ['config', 'user.email', 'maintainers@sea-fr.dev']);
        runGit(targetRoot, ['commit', '-m', opts.commitMessage]);
      } else {
        console.log('[sync-public-repo] Working tree clean; nothing new to commit.');
      }
    }

    if (opts.push) {
      if (opts.dryRun) {
        console.log(`[sync-public-repo] [dry-run] Would push branch "${activeBranch}" to ${opts.remoteUrl}`);
      } else {
        const localHead = runGit(targetRoot, ['rev-parse', '--verify', 'HEAD'], {
          allowFailure: true,
        })?.trim();
        const trackedCount = (
          runGit(targetRoot, ['ls-files'], { allowFailure: true })?.trim().split('\n').filter(Boolean) ?? []
        ).length;

        if (remoteTip && localHead === remoteTip && !opts.force) {
          console.log(
            `[sync-public-repo] Remote ${opts.remoteUrl} (${activeBranch}) is already up-to-date (${trackedCount} files, commit ${localHead.slice(0, 7)}).`
          );
        } else {
          withGitAuthEnv(
            token,
            (authEnv) => {
              try {
                runGit(targetRoot, ['push', '-u', 'origin', activeBranch], { env: authEnv });
              } catch (err) {
                if (opts.force) {
                  console.log('[sync-public-repo] Standard push failed; retrying with --force...');
                  runGit(targetRoot, ['push', '-u', 'origin', activeBranch, '--force'], { env: authEnv });
                } else {
                  throw new Error(
                    `[sync-public-repo] Failed to push branch "${activeBranch}" to ${opts.remoteUrl}. ` +
                      `Verify GH_PAT / PUBLIC_REPO_TOKEN has "Contents: Read and write" access on the target repository, ` +
                      `or re-run with --force if histories diverged. Original error: ${err.message}`
                  );
                }
              }

              const verifyRes = runGitResult(
                targetRoot,
                ['ls-remote', 'origin', `refs/heads/${activeBranch}`],
                { env: authEnv }
              );
              const remoteSha = verifyRes.ok ? verifyRes.stdout.trim().split(/\s+/)[0] : '';
              if (!remoteSha || (localHead && remoteSha !== localHead)) {
                throw new Error(
                  `[sync-public-repo] Push verification failed: remote refs/heads/${activeBranch} (${remoteSha || 'missing'}) does not match local commit (${localHead}).`
                );
              }
              console.log(
                `[sync-public-repo] Confirmed ${trackedCount} files live on ${opts.remoteUrl} (branch "${activeBranch}", commit ${remoteSha.slice(0, 7)}).`
              );
            },
            opts.remoteUrl
          );
        }
      }
    }
  }

  return {
    targetRoot,
    packageCount: pkgDirs.length,
    remoteUrl: opts.remoteUrl,
    branch: activeBranch,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const cliOpts = parseArgs(process.argv.slice(2));
  if (cliOpts.push && !cliOpts.dryRun) {
    const check = await preflightGitHubPushAccess(cliOpts.remoteUrl, resolveSyncToken());
    if (check.defaultBranch && !cliOpts.branchExplicit) {
      cliOpts.branch = check.defaultBranch;
    }
  }
  syncPublicRepo(cliOpts);
}
