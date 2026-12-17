import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_REMOTE_URL, FORBIDDEN_WEBSITE_PATHS, withGitAuthEnv } from './sync-public-repo.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const PROTECTED_PRIVATE_FILES = new Set([
  'package.json',
  'package-lock.json',
  'bun.lock',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  '.gitignore',
  'index.html',
  'vite.config.ts',
  'metadata.json',
  '.env',
  '.env.local',
  '.env.example',
]);

export const PROTECTED_PRIVATE_PREFIXES = [
  'src/',
  'public/',
  'playground/',
  'workspace/',
  '.aistudio/',
  'packages/e2e/',
  '.git/',
  'node_modules/',
  '.sea-public-repo/',
  '.release-artifacts/',
];

export const PROTECTED_TEST_FILES = new Set([
  'tests/website.test.ts',
  'tests/playground.test.ts',
  'tests/cloudflare-deploy.test.ts',
  'tests/llms-agent.test.ts',
  'tests/doc-content.test.ts',
]);

export const ALLOWED_PUBLIC_ROOT_CONFIG_FILES = new Set([
  'package.json',
  'package-lock.json',
  'bun.lock',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.base.json',
  'vitest.config.ts',
  '.gitignore',
  '.editorconfig',
  '.prettierrc',
]);

export const ALLOWED_PUBLIC_SYNC_ROOT_FILES = new Set([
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
]);

export const ALLOWED_PUBLIC_SYNC_PREFIXES = [
  'packages/',
  'docs/',
  'examples/',
  'templates/',
  'editors/',
  'benchmarks/',
  'scripts/',
  'tests/',
  '.github/',
  '.changeset/',
];

export function normalizeRelPath(relPath) {
  return String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
}

export function isProtectedPrivatePath(relPath) {
  const norm = normalizeRelPath(relPath);
  if (!norm || norm.startsWith('/') || norm.includes('\0') || norm.split('/').includes('..')) {
    return true;
  }
  if (PROTECTED_PRIVATE_FILES.has(norm) || PROTECTED_TEST_FILES.has(norm)) {
    return true;
  }
  for (const prefix of PROTECTED_PRIVATE_PREFIXES) {
    if (norm === prefix.slice(0, -1) || norm.startsWith(prefix)) {
      return true;
    }
  }
  for (const forbidden of FORBIDDEN_WEBSITE_PATHS) {
    if (norm === forbidden || norm.startsWith(`${forbidden}/`)) {
      return true;
    }
  }
  return false;
}

export function isAllowedPublicToPrivatePath(relPath) {
  const norm = normalizeRelPath(relPath);
  if (isProtectedPrivatePath(norm)) return false;
  if (ALLOWED_PUBLIC_SYNC_ROOT_FILES.has(norm)) return true;
  return ALLOWED_PUBLIC_SYNC_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

export function parseReverseSyncArgs(argv) {
  let publicDir = '';
  let publicUrl = DEFAULT_REMOTE_URL;
  let targetDir = repoRoot;
  let prNumber = '';
  let baseRef = 'main';
  let headRef = 'HEAD';
  let outBranch = '';
  let privateUrl = process.env.PRIVATE_REPO_URL || '';
  let privateRepo = process.env.PRIVATE_REPO || '';
  let privateBaseBranch = process.env.PRIVATE_BASE_BRANCH || 'main';
  let dryRun = false;
  let strict = false;
  let commit = false;
  let push = false;
  let openPr = false;
  let allowDeletes = true;
  let authorName = '';
  let authorEmail = '';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--public-dir' && argv[i + 1]) publicDir = argv[++i];
    else if (arg.startsWith('--public-dir=')) publicDir = arg.slice('--public-dir='.length);
    else if (arg === '--public-url' && argv[i + 1]) publicUrl = argv[++i];
    else if (arg.startsWith('--public-url=')) publicUrl = arg.slice('--public-url='.length);
    else if (arg === '--target-dir' && argv[i + 1]) targetDir = argv[++i];
    else if (arg.startsWith('--target-dir=')) targetDir = arg.slice('--target-dir='.length);
    else if (arg === '--pr' && argv[i + 1]) prNumber = argv[++i];
    else if (arg.startsWith('--pr=')) prNumber = arg.slice('--pr='.length);
    else if (arg === '--base' && argv[i + 1]) baseRef = argv[++i];
    else if (arg.startsWith('--base=')) baseRef = arg.slice('--base='.length);
    else if (arg === '--head' && argv[i + 1]) headRef = argv[++i];
    else if (arg.startsWith('--head=')) headRef = arg.slice('--head='.length);
    else if (arg === '--out-branch' && argv[i + 1]) outBranch = argv[++i];
    else if (arg.startsWith('--out-branch=')) outBranch = arg.slice('--out-branch='.length);
    else if (arg === '--private-url' && argv[i + 1]) privateUrl = argv[++i];
    else if (arg.startsWith('--private-url=')) privateUrl = arg.slice('--private-url='.length);
    else if (arg === '--private-repo' && argv[i + 1]) privateRepo = argv[++i];
    else if (arg.startsWith('--private-repo=')) privateRepo = arg.slice('--private-repo='.length);
    else if (arg === '--private-base' && argv[i + 1]) privateBaseBranch = argv[++i];
    else if (arg.startsWith('--private-base=')) privateBaseBranch = arg.slice('--private-base='.length);
    else if (arg === '--author-name' && argv[i + 1]) authorName = argv[++i];
    else if (arg.startsWith('--author-name=')) authorName = arg.slice('--author-name='.length);
    else if (arg === '--author-email' && argv[i + 1]) authorEmail = argv[++i];
    else if (arg.startsWith('--author-email=')) authorEmail = arg.slice('--author-email='.length);
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--commit') commit = true;
    else if (arg === '--push') {
      commit = true;
      push = true;
    } else if (arg === '--open-pr') {
      commit = true;
      push = true;
      openPr = true;
    } else if (arg === '--no-delete') allowDeletes = false;
  }

  return {
    publicDir,
    publicUrl,
    targetDir,
    prNumber,
    baseRef,
    headRef,
    outBranch: outBranch || (prNumber ? `sync/public-pr-${prNumber}` : 'sync/public-upstream'),
    privateUrl,
    privateRepo,
    privateBaseBranch,
    dryRun,
    strict,
    commit,
    push,
    openPr,
    allowDeletes,
    authorName,
    authorEmail,
  };
}

function runGit(cwd, args, options = {}) {
  const { env = process.env, allowFailure = false } = options;
  try {
    return execFileSync('git', args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    if (allowFailure) return null;
    throw err;
  }
}

function listFilesRecursive(rootDir, currentDir = rootDir, acc = []) {
  if (!fs.existsSync(currentDir)) return acc;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(currentDir, entry.name);
    const rel = normalizeRelPath(path.relative(rootDir, full));
    if (rel === '.git' || rel.startsWith('.git/') || rel === 'node_modules' || rel.startsWith('node_modules/')) {
      continue;
    }
    if (entry.isDirectory()) {
      listFilesRecursive(rootDir, full, acc);
    } else if (entry.isFile()) {
      acc.push(rel);
    }
  }
  return acc;
}

export function collectReverseSyncOperations(sourceDir, destDir, options = {}) {
  const { allowDeletes = true, changedFilesOnly = null } = options;

  const updates = [];
  const deletes = [];
  const blocked = [];

  if (Array.isArray(changedFilesOnly) && changedFilesOnly.length > 0) {
    for (const item of changedFilesOnly) {
      const rel = normalizeRelPath(item.path);
      if (!isAllowedPublicToPrivatePath(rel)) {
        blocked.push({ path: rel, status: item.status, reason: isProtectedPrivatePath(rel) ? 'protected-private-path' : 'outside-allowlist' });
        continue;
      }

      const srcFile = path.join(sourceDir, rel);
      const destFile = path.join(destDir, rel);

      if (item.status === 'D' || !fs.existsSync(srcFile)) {
        if (allowDeletes && fs.existsSync(destFile)) {
          deletes.push(rel);
        }
        continue;
      }

      const stat = fs.lstatSync(srcFile);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        blocked.push({ path: rel, status: item.status, reason: 'unsafe-file-type' });
        continue;
      }

      const srcBuf = fs.readFileSync(srcFile);
      const destBuf = fs.existsSync(destFile) ? fs.readFileSync(destFile) : null;
      if (!destBuf || !srcBuf.equals(destBuf)) {
        updates.push(rel);
      }
    }

    return { updates: updates.sort(), deletes: deletes.sort(), blocked };
  }

  // Full tree comparison within allowed public->private scope
  const sourceFiles = listFilesRecursive(sourceDir);
  const sourceSet = new Set(sourceFiles);

  for (const rel of sourceFiles) {
    if (!isAllowedPublicToPrivatePath(rel)) {
      blocked.push({ path: rel, status: 'M', reason: isProtectedPrivatePath(rel) ? 'protected-private-path' : 'outside-allowlist' });
      continue;
    }
    const srcFile = path.join(sourceDir, rel);
    const destFile = path.join(destDir, rel);
    const srcBuf = fs.readFileSync(srcFile);
    const destBuf = fs.existsSync(destFile) ? fs.readFileSync(destFile) : null;
    if (!destBuf || !srcBuf.equals(destBuf)) {
      updates.push(rel);
    }
  }

  if (allowDeletes) {
    const destFiles = listFilesRecursive(destDir);
    for (const rel of destFiles) {
      if (!isAllowedPublicToPrivatePath(rel)) continue;
      // Ignore generated dist artifacts and local package LICENSE copies that aren't in source if absent
      if (rel.includes('/dist/') || rel.startsWith('dist/')) continue;
      if (!sourceSet.has(rel)) {
        deletes.push(rel);
      }
    }
  }

  return { updates: updates.sort(), deletes: deletes.sort(), blocked };
}

function getGitChangedEntries(gitDir, baseRef, headRef) {
  const diffOut = runGit(gitDir, ['diff', '--name-status', `${baseRef}...${headRef}`], {
    allowFailure: true,
  });
  if (diffOut === null) {
    const fallbackOut = runGit(gitDir, ['diff', '--name-status', baseRef, headRef], {
      allowFailure: true,
    });
    if (fallbackOut === null) return null;
    return parseNameStatus(fallbackOut);
  }
  return parseNameStatus(diffOut);
}

function parseNameStatus(raw) {
  const items = [];
  for (const line of String(raw).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('\t');
    const code = parts[0]?.[0] || 'M';
    if (code === 'R' && parts.length >= 3) {
      items.push({ status: 'D', path: parts[1] });
      items.push({ status: 'A', path: parts[2] });
    } else if (parts[1]) {
      items.push({ status: code, path: parts[1] });
    }
  }
  return items;
}

async function openOrUpdatePrivatePr({ privateRepo, branch, baseBranch, prNumber, summaryLines, token }) {
  const [owner, repo] = privateRepo.split('/');
  if (!owner || !repo) {
    throw new Error(`Invalid --private-repo "${privateRepo}". Expected "owner/repo".`);
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'sea-two-way-sync',
  };

  const listRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`,
    { headers }
  );
  if (listRes.ok) {
    const existing = await listRes.json();
    if (Array.isArray(existing) && existing.length > 0) {
      return { url: existing[0].html_url, number: existing[0].number, created: false };
    }
  }

  const title = prNumber
    ? `chore(sync): mirror public PR #${prNumber} from sea-fr/sea`
    : `chore(sync): mirror changes from sea-fr/sea (${branch})`;
  const body = [
    'Automated 2-way sync from public repository (`https://github.com/sea-fr/sea`).',
    '',
    prNumber ? `- Source PR: https://github.com/sea-fr/sea/pull/${prNumber}` : '',
    '- Protected private/website files were strictly shielded from overwrite.',
    '',
    '### Synced Summary',
    ...summaryLines,
  ]
    .filter(Boolean)
    .join('\n');

  const createRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title,
      head: branch,
      base: baseBranch,
      body,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed to open private sync PR (${createRes.status}): ${await createRes.text()}`);
  }
  const prObj = await createRes.json();
  return { url: prObj.html_url, number: prObj.number, created: true };
}

export async function syncFromPublicPr(rawOpts = {}) {
  const opts = {
    publicDir: '',
    publicUrl: DEFAULT_REMOTE_URL,
    targetDir: repoRoot,
    prNumber: '',
    baseRef: 'main',
    headRef: 'HEAD',
    outBranch: 'sync/public-upstream',
    privateUrl: process.env.PRIVATE_REPO_URL || '',
    privateRepo: process.env.PRIVATE_REPO || '',
    privateBaseBranch: process.env.PRIVATE_BASE_BRANCH || 'main',
    dryRun: false,
    strict: false,
    commit: false,
    push: false,
    openPr: false,
    allowDeletes: true,
    authorName: '',
    authorEmail: '',
    ...rawOpts,
  };

  const targetRoot = path.resolve(repoRoot, opts.targetDir);
  let sourceDir = opts.publicDir ? path.resolve(repoRoot, opts.publicDir) : '';
  let tempCloneDir = '';
  let changedFilesOnly = null;

  try {
    if (!sourceDir) {
      tempCloneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-public-pr-'));
      const publicToken = process.env.PUBLIC_REPO_TOKEN || process.env.GITHUB_TOKEN || '';
      withGitAuthEnv(publicToken, (env) => {
        runGit(path.dirname(tempCloneDir), ['clone', '--depth=20', opts.publicUrl, tempCloneDir], { env });
        if (opts.prNumber) {
          const refName = `refs/pull/${opts.prNumber}/head`;
          runGit(tempCloneDir, ['fetch', 'origin', `${refName}:pr-${opts.prNumber}`], { env });
          changedFilesOnly = getGitChangedEntries(tempCloneDir, `origin/${opts.baseRef}`, `pr-${opts.prNumber}`);
          runGit(tempCloneDir, ['checkout', `pr-${opts.prNumber}`], { env });
        } else if (opts.headRef && opts.headRef !== 'HEAD') {
          runGit(tempCloneDir, ['fetch', 'origin', opts.headRef], { env });
          changedFilesOnly = getGitChangedEntries(tempCloneDir, `origin/${opts.baseRef}`, 'FETCH_HEAD');
          runGit(tempCloneDir, ['checkout', 'FETCH_HEAD'], { env });
        }
      });
      sourceDir = tempCloneDir;
    } else if (fs.existsSync(path.join(sourceDir, '.git')) && opts.baseRef && opts.headRef) {
      changedFilesOnly = getGitChangedEntries(sourceDir, opts.baseRef, opts.headRef);
    }

    if (!fs.existsSync(sourceDir)) {
      throw new Error(`Public source directory does not exist: ${sourceDir}`);
    }

    const plan = collectReverseSyncOperations(sourceDir, targetRoot, {
      allowDeletes: opts.allowDeletes,
      changedFilesOnly,
    });

    // Root manifests (package.json, package-lock.json, etc.) are legitimately modified in public PRs; ignore them unless non-root protected violation
    const violations = plan.blocked.filter(
      (b) =>
        b.reason === 'protected-private-path' &&
        !ALLOWED_PUBLIC_ROOT_CONFIG_FILES.has(b.path)
    );

    if (opts.strict && violations.length > 0) {
      throw new Error(
        `Public PR touches protected private/website path(s):\n${violations
          .map((v) => `  - ${v.path} (${v.status})`)
          .join('\n')}`
      );
    }

    console.log(
      `[sync-from-public] Source=${sourceDir} | updates=${plan.updates.length} | deletes=${plan.deletes.length} | skipped/blocked=${plan.blocked.length}` +
        `${opts.dryRun ? ' | dry-run' : ''}`
    );

    if (!opts.dryRun) {
      for (const rel of plan.updates) {
        const src = path.join(sourceDir, rel);
        const dest = path.join(targetRoot, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }
      for (const rel of plan.deletes) {
        const dest = path.join(targetRoot, rel);
        if (fs.existsSync(dest)) {
          fs.rmSync(dest, { force: true });
        }
      }

      if (opts.commit && fs.existsSync(path.join(targetRoot, '.git'))) {
        if (opts.outBranch) {
          runGit(targetRoot, ['checkout', '-B', opts.outBranch]);
        }
        runGit(targetRoot, ['add', '-A']);
        const status = runGit(targetRoot, ['status', '--porcelain'], { allowFailure: true })?.trim() ?? '';
        if (status.length > 0) {
          const name = runGit(targetRoot, ['config', 'user.name'], { allowFailure: true })?.trim();
          const email = runGit(targetRoot, ['config', 'user.email'], { allowFailure: true })?.trim();
          if (!name) runGit(targetRoot, ['config', 'user.name', 'Sea Sync Bot']);
          if (!email) runGit(targetRoot, ['config', 'user.email', 'maintainers@sea-fr.dev']);

          const coAuthor =
            opts.authorName && opts.authorEmail
              ? `\n\nCo-authored-by: ${opts.authorName} <${opts.authorEmail}>`
              : '';
          const msg = opts.prNumber
            ? `chore(sync): mirror public PR #${opts.prNumber}${coAuthor}`
            : `chore(sync): 2-way sync from public repo${coAuthor}`;
          runGit(targetRoot, ['commit', '-m', msg]);
        }

        if (opts.push) {
          const privToken = process.env.PRIVATE_REPO_TOKEN || process.env.GITHUB_TOKEN || '';
          const remoteTarget = opts.privateUrl || 'origin';
          withGitAuthEnv(privToken, (env) => {
            runGit(targetRoot, ['push', '-f', remoteTarget, opts.outBranch], { env });
          });
        }
      }
    }

    let prResult = null;
    if (!opts.dryRun && opts.openPr && opts.privateRepo && (plan.updates.length > 0 || plan.deletes.length > 0)) {
      const privToken = process.env.PRIVATE_REPO_TOKEN || process.env.GITHUB_TOKEN || '';
      if (!privToken) {
        throw new Error('Missing PRIVATE_REPO_TOKEN or GITHUB_TOKEN to open PR on private repo.');
      }
      const summaryLines = [
        `- Updated files: ${plan.updates.length}`,
        `- Deleted files: ${plan.deletes.length}`,
        ...plan.updates.slice(0, 15).map((u) => `  - \`M\` ${u}`),
        ...plan.deletes.slice(0, 10).map((d) => `  - \`D\` ${d}`),
      ];
      prResult = await openOrUpdatePrivatePr({
        privateRepo: opts.privateRepo,
        branch: opts.outBranch,
        baseBranch: opts.privateBaseBranch,
        prNumber: opts.prNumber,
        summaryLines,
        token: privToken,
      });
      console.log(`[sync-from-public] Private mirror PR ready -> ${prResult.url}`);
    }

    return {
      sourceDir,
      targetRoot,
      outBranch: opts.outBranch,
      updates: plan.updates,
      deletes: plan.deletes,
      blocked: plan.blocked,
      violations,
      prResult,
    };
  } finally {
    if (tempCloneDir && fs.existsSync(tempCloneDir)) {
      fs.rmSync(tempCloneDir, { recursive: true, force: true });
    }
  }
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await syncFromPublicPr(parseReverseSyncArgs(process.argv.slice(2)));
}
