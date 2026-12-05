import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVscodeExtension } from './build-vscode-extension.mjs';
import { applyChangesetVersion } from './changeset.mjs';
import { PACKAGE_ORDER, runPreparePublish } from './prepare-publish.mjs';
import { DEFAULT_BRANCH, DEFAULT_OUT_DIR, DEFAULT_REMOTE_URL, syncPublicRepo, withGitAuthEnv } from './sync-public-repo.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const GITHUB_OWNER = 'sea-fr';
export const GITHUB_REPO = 'sea';
export const GITHUB_PACKAGES_REGISTRY = 'https://npm.pkg.github.com';
export const GITHUB_PACKAGES_SCOPE = '@sea-fr';

export function parseGitHubArgs(argv) {
  let packages = false;
  let release = false;
  let explicitNoPackages = false;
  let explicitNoRelease = false;
  let sync = true;
  let push = true;
  let dryRun = false;
  let skipBuild = false;
  let prerelease = false;
  let fromChangeset = false;
  let tag = '';
  let branch = DEFAULT_BRANCH;
  let outDir = DEFAULT_OUT_DIR;
  let artifactsDir = '.release-artifacts';
  let npmTag = 'latest';
  let scope = GITHUB_PACKAGES_SCOPE;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--packages') packages = true;
    else if (arg === '--no-packages') {
      packages = false;
      explicitNoPackages = true;
    } else if (arg === '--release') release = true;
    else if (arg === '--no-release') {
      release = false;
      explicitNoRelease = true;
    } else if (arg === '--no-sync') sync = false;
    else if (arg === '--no-push') push = false;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--prerelease') prerelease = true;
    else if (arg === '--from-changeset') fromChangeset = true;
    else if (arg === '--tag' && argv[i + 1]) tag = argv[++i];
    else if (arg.startsWith('--tag=')) tag = arg.slice('--tag='.length);
    else if (arg === '--npm-tag' && argv[i + 1]) npmTag = argv[++i];
    else if (arg.startsWith('--npm-tag=')) npmTag = arg.slice('--npm-tag='.length);
    else if (arg === '--branch' && argv[i + 1]) branch = argv[++i];
    else if (arg.startsWith('--branch=')) branch = arg.slice('--branch='.length);
    else if (arg === '--out' && argv[i + 1]) outDir = argv[++i];
    else if (arg.startsWith('--out=')) outDir = arg.slice('--out='.length);
    else if (arg === '--artifacts-dir' && argv[i + 1]) artifactsDir = argv[++i];
    else if (arg.startsWith('--artifacts-dir=')) artifactsDir = arg.slice('--artifacts-dir='.length);
    else if (arg === '--scope' && argv[i + 1]) scope = argv[++i];
    else if (arg.startsWith('--scope=')) scope = arg.slice('--scope='.length);
  }

  // Default to running both release & packages when neither flag is specified
  if (!packages && !release && !explicitNoPackages && !explicitNoRelease) {
    packages = true;
    release = true;
  }

  return {
    packages,
    release,
    sync,
    push,
    dryRun,
    skipBuild,
    prerelease,
    fromChangeset,
    tag,
    branch,
    outDir,
    artifactsDir,
    npmTag,
    scope,
  };
}

function readWorkspaceVersion() {
  let best = '0.1.0';
  const compareSemver = (a, b) => {
    const pa = a.split('-')[0].split('.').map(Number);
    const pb = b.split('-')[0].split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  };
  for (const dirName of PACKAGE_ORDER) {
    const pkgPath = path.join(repoRoot, 'packages', dirName, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.version && compareSemver(pkg.version, best) > 0) {
      best = pkg.version;
    }
  }
  return best;
}

function gitTagAndPush(targetRoot, tagName, remoteUrl, token, dryRun) {
  if (dryRun) {
    console.log(`[publish-github] [dry-run] Would create tag "${tagName}" and push to ${remoteUrl}`);
    return;
  }
  if (!fs.existsSync(path.join(targetRoot, '.git'))) {
    console.log(
      `[publish-github] Skipping local git tag push in ${targetRoot} (no .git directory); GitHub Release API will tag default branch.`
    );
    return;
  }
  withGitAuthEnv(
    token,
    (env) => {
      const tagEnv = {
        ...env,
        GIT_AUTHOR_NAME: env.GIT_AUTHOR_NAME || 'Sea Maintainer',
        GIT_AUTHOR_EMAIL: env.GIT_AUTHOR_EMAIL || 'maintainers@sea-fr.dev',
        GIT_COMMITTER_NAME: env.GIT_COMMITTER_NAME || 'Sea Maintainer',
        GIT_COMMITTER_EMAIL: env.GIT_COMMITTER_EMAIL || 'maintainers@sea-fr.dev',
      };
      execFileSync('git', ['tag', '-f', '-a', tagName, '-m', `Release ${tagName}`], {
        cwd: targetRoot,
        env: tagEnv,
        stdio: 'inherit',
      });
      execFileSync('git', ['push', '-f', 'origin', tagName], {
        cwd: targetRoot,
        env: tagEnv,
        stdio: 'inherit',
      });
    },
    remoteUrl
  );
}

async function createOrUpdateGitHubRelease({
  owner,
  repo,
  tagName,
  prerelease,
  artifactsDir,
  token,
  dryRun,
}) {
  const absArtifacts = path.resolve(repoRoot, artifactsDir);
  const filesToUpload = fs
    .readdirSync(absArtifacts)
    .filter(
      (f) =>
        f.endsWith('.tgz') ||
        f.endsWith('.vsix') ||
        f.endsWith('.vsix.sha256') ||
        f === 'SHA256SUMS.txt' ||
        f === 'release-manifest.json'
    )
    .sort();

  if (dryRun) {
    console.log(
      `[publish-github] [dry-run] Would publish GitHub Release "${tagName}" (prerelease=${prerelease}) ` +
        `on https://github.com/${owner}/${repo} with ${filesToUpload.length} release asset(s).`
    );
    return { tagName, assets: filesToUpload };
  }

  if (!token) {
    throw new Error(
      'Missing GITHUB_TOKEN for creating GitHub Release. Export GITHUB_TOKEN with repo write permission or pass --dry-run.'
    );
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'sea-framework-release-script',
  };

  let releaseObj = null;
  const existingRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(tagName)}`,
    { headers }
  );

  if (existingRes.ok) {
    releaseObj = await existingRes.json();
  } else {
    const createRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tag_name: tagName,
        name: `Sea Framework ${tagName}`,
        prerelease,
        generate_release_notes: true,
      }),
    });
    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(`Failed to create GitHub Release (${createRes.status}): ${errText}`);
    }
    releaseObj = await createRes.json();
  }

  const uploadBase = String(releaseObj.upload_url).replace(/\{.*$/, '');
  const existingAssets = new Map(
    (releaseObj.assets ?? []).map((asset) => [asset.name, asset.id])
  );

  for (const filename of filesToUpload) {
    const existingId = existingAssets.get(filename);
    if (existingId) {
      await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${existingId}`, {
        method: 'DELETE',
        headers,
      });
    }

    const fileBytes = fs.readFileSync(path.join(absArtifacts, filename));
    const contentType = filename.endsWith('.json')
      ? 'application/json'
      : filename.endsWith('.txt') || filename.endsWith('.sha256')
        ? 'text/plain; charset=utf-8'
        : filename.endsWith('.vsix')
          ? 'application/vsix'
          : 'application/gzip';

    const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(filename)}`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': contentType,
      },
      body: fileBytes,
    });
    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      throw new Error(`Failed to upload asset ${filename} (${uploadRes.status}): ${errText}`);
    }
  }

  console.log(
    `[publish-github] Published GitHub Release ${tagName} (${filesToUpload.length} assets) -> ${releaseObj.html_url}`
  );
  return { tagName, assets: filesToUpload, url: releaseObj.html_url };
}

export async function publishToGitHub(rawOpts = {}) {
  const opts = {
    packages: true,
    release: true,
    sync: true,
    push: true,
    dryRun: false,
    skipBuild: false,
    prerelease: false,
    versionPrerelease: undefined,
    fromChangeset: false,
    tag: '',
    branch: DEFAULT_BRANCH,
    outDir: DEFAULT_OUT_DIR,
    artifactsDir: '.release-artifacts',
    npmTag: 'latest',
    scope: GITHUB_PACKAGES_SCOPE,
    ...rawOpts,
  };

  if (opts.fromChangeset) {
    applyChangesetVersion({
      snapshot: opts.prerelease ? 'staging' : '',
      dryRun: opts.dryRun,
    });
  }

  const prereleaseSuffix =
    typeof opts.versionPrerelease === 'string'
      ? opts.versionPrerelease.trim()
      : typeof opts.prerelease === 'string'
        ? opts.prerelease.trim()
        : opts.prerelease
          ? 'staging'
          : '';
  const isPrerelease = Boolean(opts.prerelease || prereleaseSuffix);

  const version = readWorkspaceVersion();
  const resolvedTag =
    opts.tag || `v${version}${prereleaseSuffix ? `-${prereleaseSuffix}` : isPrerelease ? '-staging' : ''}`;
  const token = String(
    opts.token ||
      process.env.GITHUB_TOKEN ||
      process.env.GH_PAT ||
      process.env.GH_TOKEN ||
      ''
  ).trim();
  const packagesToken = String(token || process.env.NODE_AUTH_TOKEN || '').trim();

  console.log(
    `[publish-github] Repo=${GITHUB_OWNER}/${GITHUB_REPO} | tag=${resolvedTag}` +
      ` | sync=${opts.sync} | release=${opts.release} | githubPackages=${opts.packages}` +
      `${opts.dryRun ? ' | dry-run' : ''}`
  );

  let syncResult = null;
  if (opts.sync) {
    syncResult = syncPublicRepo({
      outDir: opts.outDir,
      remoteUrl: DEFAULT_REMOTE_URL,
      branch: opts.branch,
      initGit: opts.release,
      commit: opts.release,
      push: opts.release && opts.push,
      dryRun: opts.dryRun,
      commitMessage: `chore(release): sync ${resolvedTag}`,
    });
  }

  let releaseInfo = null;
  if (opts.release) {
    runPreparePublish({
      pack: true,
      publish: false,
      dryRun: opts.dryRun,
      skipBuild: opts.skipBuild,
      provenance: false,
      tag: opts.npmTag,
      registry: '',
      scope: opts.scope,
      prerelease: prereleaseSuffix,
      outDir: opts.artifactsDir,
    });

    await buildVscodeExtension({
      outDir: opts.artifactsDir,
      preRelease: isPrerelease,
      quiet: opts.dryRun,
    });

    if (opts.push) {
      const gitTagRoot = syncResult ? syncResult.targetRoot : repoRoot;
      gitTagAndPush(gitTagRoot, resolvedTag, DEFAULT_REMOTE_URL, token, opts.dryRun);
    }

    releaseInfo = await createOrUpdateGitHubRelease({
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      tagName: resolvedTag,
      prerelease: isPrerelease,
      artifactsDir: opts.artifactsDir,
      token,
      dryRun: opts.dryRun,
    });
  }

  let publishedPackages = null;
  if (opts.packages) {
    if (!opts.dryRun && !packagesToken) {
      throw new Error(
        `Missing GITHUB_TOKEN (with write:packages) to publish ${opts.scope}/* to ${GITHUB_PACKAGES_REGISTRY}. Pass --dry-run to preview.`
      );
    }

    publishedPackages = runPreparePublish({
      pack: false,
      publish: true,
      dryRun: opts.dryRun,
      skipBuild: opts.release ? true : opts.skipBuild,
      provenance: false,
      tag: opts.npmTag,
      registry: GITHUB_PACKAGES_REGISTRY,
      scope: opts.scope,
      prerelease: prereleaseSuffix,
      outDir: opts.artifactsDir,
      token: packagesToken,
    });
  }

  return {
    tag: resolvedTag,
    syncResult,
    releaseInfo,
    publishedPackages,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await publishToGitHub(parseGitHubArgs(process.argv.slice(2)));
}
