import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyChangesetVersion } from './changeset.mjs';
import { PACKAGE_ORDER, withTempNpmrc } from './prepare-publish.mjs';
import {
  GITHUB_OWNER,
  GITHUB_PACKAGES_REGISTRY,
  GITHUB_REPO,
  publishToGitHub,
} from './publish-github.mjs';
import { DEFAULT_NPM_SCOPE, formatUtcTimestamp, publishToNpm } from './publish-npm.mjs';
import { publishVscodeExtension } from './publish-vscode.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const PUBLIC_REPO_OWNER = GITHUB_OWNER;
export const PUBLIC_REPO_NAME = GITHUB_REPO;
export const PUBLIC_SCOPE = DEFAULT_NPM_SCOPE;

export function parsePublicPublishArgs(argv) {
  let mode = 'staging';
  let npmFlag = false;
  let githubFlag = false;
  let npmOff = false;
  let githubOff = false;
  let packages = true;
  let release = true;
  let push = true;
  let vscode = false;
  let dryRun = false;
  let skipBuild = false;
  let provenance = false;
  let provenanceOff = false;
  let fromChangeset = false;
  let stageFlag;
  let help = false;
  let tag = '';
  let gitTag = '';
  let registry = '';
  let scope = process.env.NPM_SCOPE || PUBLIC_SCOPE;
  let prerelease = '';
  let outDir = '.release-artifacts';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--staging') mode = 'staging';
    else if (arg === '--prod' || arg === '--production') mode = 'prod';
    else if (arg === '--npm') npmFlag = true;
    else if (arg === '--github') githubFlag = true;
    else if (arg === '--npm-only') {
      npmFlag = true;
      githubOff = true;
    } else if (arg === '--github-only') {
      githubFlag = true;
      npmOff = true;
    } else if (arg === '--no-npm') npmOff = true;
    else if (arg === '--no-github') githubOff = true;
    else if (arg === '--packages') packages = true;
    else if (arg === '--no-packages') packages = false;
    else if (arg === '--release') release = true;
    else if (arg === '--no-release') release = false;
    else if (arg === '--push') push = true;
    else if (arg === '--no-push') push = false;
    else if (arg === '--vscode') vscode = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--provenance') provenance = true;
    else if (arg === '--no-provenance') provenanceOff = true;
    else if (arg === '--from-changeset') fromChangeset = true;
    else if (arg === '--stage' || arg === '--staged') stageFlag = true;
    else if (arg === '--no-stage' || arg === '--no-staged') stageFlag = false;
    else if (arg === '--tag' && argv[i + 1]) tag = argv[++i];
    else if (arg.startsWith('--tag=')) tag = arg.slice('--tag='.length);
    else if (arg === '--git-tag' && argv[i + 1]) gitTag = argv[++i];
    else if (arg.startsWith('--git-tag=')) gitTag = arg.slice('--git-tag='.length);
    else if (arg === '--registry' && argv[i + 1]) registry = argv[++i];
    else if (arg.startsWith('--registry=')) registry = arg.slice('--registry='.length);
    else if (arg === '--scope' && argv[i + 1]) scope = argv[++i];
    else if (arg.startsWith('--scope=')) scope = arg.slice('--scope='.length);
    else if (arg === '--out-dir' && argv[i + 1]) outDir = argv[++i];
    else if (arg.startsWith('--out-dir=')) outDir = arg.slice('--out-dir='.length);
    else if (arg === '--prerelease') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        prerelease = argv[++i];
      } else {
        prerelease = `staging.${formatUtcTimestamp()}`;
      }
    } else if (arg.startsWith('--prerelease=')) {
      prerelease = arg.slice('--prerelease='.length) || `staging.${formatUtcTimestamp()}`;
    }
  }

  let npm = false;
  let github = false;
  if (npmFlag || githubFlag) {
    npm = npmFlag && !npmOff;
    github = githubFlag && !githubOff;
  } else {
    npm = !npmOff;
    github = !githubOff;
  }

  const isStaging = mode === 'staging';
  const resolvedRegistry =
    registry ||
    (isStaging
      ? process.env.NPM_STAGING_REGISTRY || process.env.NPM_REGISTRY || 'https://registry.npmjs.org'
      : 'https://registry.npmjs.org');
  const resolvedTag = tag || (isStaging ? process.env.NPM_STAGING_TAG || 'staging' : 'latest');

  if (mode === 'prod' && resolvedTag === 'staging') {
    throw new Error('Refusing --prod publish with dist-tag "staging". Specify --tag latest.');
  }

  const normalizedScope = scope === 'canonical' || scope === '@sea' ? '' : scope;
  const envStaged = process.env.NPM_STAGED_PUBLISH;
  const stage =
    stageFlag !== undefined
      ? stageFlag
      : envStaged !== undefined && envStaged !== ''
        ? envStaged !== 'false'
        : true;

  return {
    help,
    mode,
    isStaging,
    stage,
    npm,
    github,
    packages,
    release,
    push,
    vscode,
    dryRun,
    skipBuild,
    fromChangeset,
    tag: resolvedTag,
    gitTag,
    registry: resolvedRegistry,
    scope: normalizedScope,
    prerelease,
    outDir,
    provenance: provenanceOff
      ? false
      : provenance || (!isStaging && process.env.GITHUB_ACTIONS === 'true'),
  };
}

function hasNpmAuth(registry, token) {
  if (token) return true;
  if (
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL &&
    registry.replace(/\/+$/, '') === 'https://registry.npmjs.org'
  ) {
    return true;
  }
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  try {
    withTempNpmrc({ registry, token: '' }, (env) => {
      execFileSync(npmCmd, ['whoami', '--registry', registry], {
        env,
        stdio: ['ignore', 'ignore', 'ignore'],
      });
    });
    return true;
  } catch {
    return false;
  }
}

export async function publishFromPublicRepo(rawOpts = {}) {
  const envStaged = process.env.NPM_STAGED_PUBLISH;
  const opts = {
    mode: 'staging',
    isStaging: true,
    stage: envStaged !== undefined && envStaged !== '' ? envStaged !== 'false' : true,
    npm: true,
    github: true,
    packages: true,
    release: true,
    push: true,
    vscode: false,
    dryRun: false,
    skipBuild: false,
    fromChangeset: false,
    tag: 'staging',
    gitTag: '',
    registry: 'https://registry.npmjs.org',
    scope: PUBLIC_SCOPE,
    prerelease: '',
    outDir: '.release-artifacts',
    provenance: false,
    ...rawOpts,
  };

  if (opts.mode === 'prod' && opts.tag === 'staging') {
    throw new Error('Refusing --prod publish with dist-tag "staging". Specify --tag latest.');
  }
  if (!opts.npm && !opts.github && !opts.vscode) {
    throw new Error('Nothing to publish: enable at least one target (--npm, --github, or --vscode).');
  }

  const npmToken = String(process.env.NPM_TOKEN || process.env.NODE_AUTH_TOKEN || '').trim();
  const githubToken = String(
    process.env.GITHUB_TOKEN || process.env.GH_PAT || process.env.GH_TOKEN || ''
  ).trim();
  const githubPackagesToken = String(githubToken || process.env.NODE_AUTH_TOKEN || '').trim();

  // Fail fast before partial publishing if live credentials are missing
  if (!opts.dryRun) {
    if (opts.npm && !hasNpmAuth(opts.registry, npmToken)) {
      throw new Error(
        `[publish-public] Missing npm credentials for ${opts.registry}. Configure npm Trusted Publishing (OIDC), set NPM_TOKEN (staged publish works without Bypass 2FA), run \`npm login\`, or pass --dry-run.`
      );
    }
    if (opts.github && opts.release && !githubToken) {
      throw new Error(
        `[publish-public] Missing GITHUB_TOKEN / GH_PAT for creating GitHub Release on ${PUBLIC_REPO_OWNER}/${PUBLIC_REPO_NAME}. Export GITHUB_TOKEN (contents:write + packages:write) or pass --no-release / --dry-run.`
      );
    }
    if (opts.github && opts.packages && !githubPackagesToken) {
      throw new Error(
        `[publish-public] Missing GITHUB_TOKEN (write:packages) for publishing ${opts.scope || PUBLIC_SCOPE}/* to ${GITHUB_PACKAGES_REGISTRY}. Export GITHUB_TOKEN or pass --dry-run.`
      );
    }
  }

  console.log(
    `[publish-public] Public repo=${PUBLIC_REPO_OWNER}/${PUBLIC_REPO_NAME} | mode=${opts.mode} | scope=${opts.scope || '@sea'} | dist-tag=${opts.tag}` +
      ` | targets=[${[opts.npm ? 'npm' : '', opts.github ? 'github' : '', opts.vscode ? 'vscode' : ''].filter(Boolean).join(', ')}]` +
      `${opts.prerelease ? ` | prerelease=${opts.prerelease}` : ''}${opts.dryRun ? ' | dry-run' : ''}`
  );

  if (opts.fromChangeset) {
    applyChangesetVersion({
      snapshot: opts.isStaging && opts.prerelease ? opts.prerelease : '',
      dryRun: opts.dryRun,
    });
  }

  if (!opts.skipBuild) {
    console.log(`[publish-public] Building all ${PACKAGE_ORDER.length} workspace packages once...`);
    execFileSync(process.execPath, [path.join(scriptsDir, 'build-all.mjs')], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
  }

  let npmResults = null;
  if (opts.npm) {
    npmResults = publishToNpm({
      mode: opts.mode,
      isStaging: opts.isStaging,
      stage: opts.stage,
      tag: opts.tag,
      registry: opts.registry,
      scope: opts.scope,
      prerelease: opts.prerelease,
      dryRun: opts.dryRun,
      skipBuild: true,
      fromChangeset: false,
      provenance: opts.provenance,
    });
  }

  let githubResult = null;
  if (opts.github) {
    githubResult = await publishToGitHub({
      packages: opts.packages,
      release: opts.release,
      sync: false, // Running directly inside sea-fr/sea: never invoke private-to-public mirror
      push: opts.push,
      dryRun: opts.dryRun,
      skipBuild: true,
      prerelease: opts.isStaging,
      versionPrerelease: opts.prerelease,
      fromChangeset: false,
      tag: opts.gitTag,
      artifactsDir: opts.outDir,
      npmTag: opts.tag,
      scope: opts.scope || PUBLIC_SCOPE,
      token: githubPackagesToken,
    });
  }

  let vscodeResult = null;
  if (opts.vscode) {
    vscodeResult = await publishVscodeExtension({
      skipBuild: true,
      outDir: opts.outDir,
      preRelease: opts.isStaging,
      dryRun: opts.dryRun,
    });
  }

  console.log(
    `[publish-public] Done (${opts.dryRun ? 'dry-run' : 'live'}). ` +
      `npm=${npmResults ? `${npmResults.length} pkgs -> ${opts.registry}` : 'skipped'} | ` +
      `github=${
        githubResult
          ? `${githubResult.publishedPackages?.length ?? 0} pkgs -> ${GITHUB_PACKAGES_REGISTRY}, release=${githubResult.tag}`
          : 'skipped'
      }`
  );

  return {
    repo: `${PUBLIC_REPO_OWNER}/${PUBLIC_REPO_NAME}`,
    scope: opts.scope || '@sea',
    mode: opts.mode,
    tag: opts.tag,
    dryRun: opts.dryRun,
    npmResults,
    githubResult,
    vscodeResult,
  };
}

function printUsage() {
  console.log(`Usage: node scripts/publish-public.mjs [options]

Publish all 17 @sea-fr/* packages (plus create-sea on npm) directly from https://github.com/sea-fr/sea.

Options:
  --staging               Publish with dist-tag "staging" & prerelease flag (default)
  --prod                  Publish production release with dist-tag "latest"
  --npm-only              Publish only to npm (https://registry.npmjs.org)
  --github-only           Publish only to GitHub Packages & GitHub Release
  --no-release            Skip GitHub Release & tarball/.vsix upload (GitHub Packages only)
  --no-packages           Skip GitHub Packages registry upload
  --no-push               Skip local git tag creation/push
  --vscode                Also publish VS Code extension (sea-fr.sea-vscode)
  --scope <scope>         Override npm scope (default: @sea-fr)
  --tag <dist-tag>        Override npm & GitHub Packages dist-tag
  --git-tag <vX.Y.Z>      Explicit GitHub Release tag name
  --prerelease [suffix]   Append prerelease version suffix (e.g. staging.<utc>)
  --from-changeset        Apply pending .changeset/*.md bumps before build/publish
  --skip-build            Reuse existing packages/*/dist outputs
  --provenance            Attach npm SLSA provenance (when running on GitHub Actions)
  --dry-run               Validate, stage @sea-fr/*, and preview publish without uploading
  -h, --help              Show this help message
`);
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const cliOpts = parsePublicPublishArgs(process.argv.slice(2));
  if (cliOpts.help) {
    printUsage();
  } else {
    await publishFromPublicRepo(cliOpts);
  }
}
