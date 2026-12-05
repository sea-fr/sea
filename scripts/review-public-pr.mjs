import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProtectedPrivatePath, normalizeRelPath } from './sync-from-public-pr.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

const STICKY_MARKER = '<!-- sea-pr-review-bot -->';
const SCAN_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.sea',
  '.json',
  '.yml',
  '.yaml',
  '.sh',
]);

export function parseReviewArgs(argv) {
  let targetDir = repoRoot;
  let baseRef = '';
  let headRef = 'HEAD';
  let files = [];
  let all = false;
  let failOn = 'high'; // 'high' | 'warn' | 'none'
  let requireChangeset = false;
  let postComment = false;
  let prNumber = process.env.PR_NUMBER || '';
  let repoSlug = process.env.GITHUB_REPOSITORY || 'sea-fr/sea';
  let outMd = '';
  let outJson = '';
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) targetDir = argv[++i];
    else if (arg.startsWith('--dir=')) targetDir = arg.slice('--dir='.length);
    else if (arg === '--base' && argv[i + 1]) baseRef = argv[++i];
    else if (arg.startsWith('--base=')) baseRef = arg.slice('--base='.length);
    else if (arg === '--head' && argv[i + 1]) headRef = argv[++i];
    else if (arg.startsWith('--head=')) headRef = arg.slice('--head='.length);
    else if (arg === '--files' && argv[i + 1]) {
      files.push(...argv[++i].split(',').map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith('--files=')) {
      files.push(...arg.slice('--files='.length).split(',').map((s) => s.trim()).filter(Boolean));
    } else if (arg === '--all') all = true;
    else if (arg === '--fail-on' && argv[i + 1]) failOn = argv[++i];
    else if (arg.startsWith('--fail-on=')) failOn = arg.slice('--fail-on='.length);
    else if (arg === '--require-changeset') requireChangeset = true;
    else if (arg === '--post-comment') postComment = true;
    else if (arg === '--pr' && argv[i + 1]) prNumber = argv[++i];
    else if (arg.startsWith('--pr=')) prNumber = arg.slice('--pr='.length);
    else if (arg === '--repo' && argv[i + 1]) repoSlug = argv[++i];
    else if (arg.startsWith('--repo=')) repoSlug = arg.slice('--repo='.length);
    else if (arg === '--out-md' && argv[i + 1]) outMd = argv[++i];
    else if (arg.startsWith('--out-md=')) outMd = arg.slice('--out-md='.length);
    else if (arg === '--out-json' && argv[i + 1]) outJson = argv[++i];
    else if (arg.startsWith('--out-json=')) outJson = arg.slice('--out-json='.length);
    else if (arg === '--json') json = true;
  }

  return {
    targetDir,
    baseRef,
    headRef,
    files,
    all,
    failOn,
    requireChangeset,
    postComment,
    prNumber,
    repoSlug,
    outMd,
    outJson,
    json,
  };
}

function isTestOrFixtureFile(relPath) {
  const norm = normalizeRelPath(relPath);
  return (
    norm.includes('/tests/') ||
    norm.startsWith('tests/') ||
    norm.endsWith('.test.ts') ||
    norm.endsWith('.spec.ts') ||
    norm === 'scripts/review-public-pr.mjs' ||
    norm === 'docs/guides/PUBLISHING.md' ||
    norm === 'SECURITY.md'
  );
}

function collectAllScannableFiles(rootDir) {
  const ignoreDirs = new Set([
    'node_modules',
    'dist',
    '.git',
    '.sea-public-repo',
    '.release-artifacts',
    'coverage',
    'playwright-report',
    'test-results',
    'playground',
    'src',
    'public',
  ]);
  const out = [];

  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const nextPath = path.join(dir, entry.name);
        const relDir = normalizeRelPath(path.relative(rootDir, nextPath));
        if (!ignoreDirs.has(entry.name) && relDir !== 'packages/e2e') {
          visit(nextPath);
        }
      } else if (entry.isFile()) {
        const full = path.join(dir, entry.name);
        const rel = normalizeRelPath(path.relative(rootDir, full));
        if (SCAN_EXTENSIONS.has(path.extname(entry.name))) {
          out.push(rel);
        }
      }
    }
  };

  visit(rootDir);
  return out.sort();
}

function resolveGitPrChangedFiles(targetRoot, baseRef, headRef) {
  if (!fs.existsSync(path.join(targetRoot, '.git'))) return null;
  try {
    const raw = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=ACMR', `${baseRef}...${headRef}`],
      { cwd: targetRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return raw
      .split('\n')
      .map((s) => normalizeRelPath(s.trim()))
      .filter(Boolean);
  } catch {
    return null;
  }
}

export function scanFileSecurityAndQuality(relPath, content, options = {}) {
  const { checkPublicBoundary = false } = options;
  const norm = normalizeRelPath(relPath);
  const findings = [];
  const lines = String(content).split('\n');
  const isTest = isTestOrFixtureFile(norm);
  const isWorkflow = norm.startsWith('.github/workflows/') && (norm.endsWith('.yml') || norm.endsWith('.yaml'));
  const isPkgJson = path.basename(norm) === 'package.json';
  const ext = path.extname(norm);

  const pushFinding = (ruleId, severity, line, message, remediation) => {
    findings.push({
      ruleId,
      severity,
      file: norm,
      line,
      message,
      remediation,
    });
  };

  // SEC005: Forbidden private/website file modification inside a public PR
  if (checkPublicBoundary && isProtectedPrivatePath(norm)) {
    const allowedPrivateSyncRoot = new Set(['package.json', 'tsconfig.json', 'vitest.config.ts']);
    if (!allowedPrivateSyncRoot.has(norm)) {
      pushFinding(
        'SEC005',
        'high',
        1,
        `Public PR modifies protected private/website path "${norm}".`,
        'Restrict public PR changes to packages/, docs/, examples/, templates/, editors/, and open-source metadata.'
      );
    }
  }

  // SEC006: Package.json lifecycle hooks / workspace leaks outside repo
  if (isPkgJson) {
    try {
      const pkg = JSON.parse(content);
      const dangerousHooks = ['preinstall', 'install', 'postinstall'].filter(
        (h) => typeof pkg.scripts?.[h] === 'string' && !pkg.scripts[h].includes('link-workspaces')
      );
      if (dangerousHooks.length > 0) {
        pushFinding(
          'SEC006',
          'high',
          1,
          `Unexpected package install lifecycle hook(s) (${dangerousHooks.join(', ')}) in package.json.`,
          'Remove custom preinstall/postinstall lifecycle hooks to prevent supply-chain code execution.'
        );
      }
      if (norm.startsWith('packages/')) {
        for (const depGroup of ['dependencies', 'peerDependencies']) {
          for (const [dep, ver] of Object.entries(pkg[depGroup] ?? {})) {
            if (String(ver).startsWith('workspace:')) {
              pushFinding(
                'QUAL005',
                'high',
                1,
                `Publishable package declares unpinned "workspace:" protocol for ${dep}.`,
                'Pin explicit semver version matching workspace package version.'
              );
            }
          }
        }
      }
    } catch {
      pushFinding('QUAL006', 'high', 1, 'Invalid JSON in package.json.', 'Fix JSON syntax error.');
    }
  }

  // Line-by-line security & code quality inspection
  const secretRegexes = [
    { re: /\bgh[puosr]_[A-Za-z0-9_]{20,}\b/, label: 'GitHub token' },
    { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, label: 'GitHub fine-grained PAT' },
    { re: /\bnpm_[A-Za-z0-9]{20,}\b/, label: 'npm access token' },
    { re: /\bAKIA[0-9A-Z]{16}\b/, label: 'AWS Access Key ID' },
    { re: /\bAIza[0-9A-Za-z_-]{35}\b/, label: 'Google API Key' },
    { re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, label: 'Private key block' },
  ];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const lineText = lines[i];

    const prevLine = i > 0 ? lines[i - 1] : '';
    const hasIgnoreComment = (rule) =>
      lineText.includes(`sea-review-ignore`) &&
      (lineText.includes(rule) || !/SEC\d+|QUAL\d+/.test(lineText.split('sea-review-ignore')[1] ?? '')) ||
      (prevLine.includes('sea-review-ignore') &&
        (prevLine.includes(rule) || !/SEC\d+|QUAL\d+/.test(prevLine.split('sea-review-ignore')[1] ?? '')));

    // SEC001: Hardcoded secrets
    if (!isTest && !hasIgnoreComment('SEC001')) {
      for (const { re, label } of secretRegexes) {
        if (re.test(lineText)) {
          pushFinding(
            'SEC001',
            'high',
            lineNum,
            `Potential hardcoded ${label} detected.`,
            'Remove hardcoded credentials and inject tokens via environment variables or GitHub Secrets.'
          );
        }
      }
    }

    // SEC002: eval() / new Function() (exempt test-only in-memory compiler runner)
    if (
      !isTest &&
      norm !== 'packages/testing/src/compile.ts' &&
      !hasIgnoreComment('SEC002') &&
      (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.mjs' || ext === '.sea') &&
      (/(?:^|[^.\w$])eval\s*\(/.test(lineText) || /\bnew\s+Function\s*\(/.test(lineText))
    ) {
      pushFinding(
        'SEC002',
        'high',
        lineNum,
        'Dynamic code evaluation (`eval` or `new Function`) introduces code-injection risk.',
        'Replace dynamic evaluation with structured parsing or static dispatch.'
      );
    }

    // SEC003: Shell injection via exec/execSync or shell:true with template interpolation
    if (
      !isTest &&
      !hasIgnoreComment('SEC003') &&
      (ext === '.ts' || ext === '.js' || ext === '.mjs') &&
      (/\bexec(?:Sync)?\s*\(\s*`[^`]*\$\{/.test(lineText) ||
        /\bspawn(?:Sync)?\s*\([^)]*shell\s*:\s*true/.test(lineText))
    ) {
      pushFinding(
        'SEC003',
        'high',
        lineNum,
        'Shell execution with interpolated arguments or `shell: true` risks command injection.',
        'Use `execFileSync(cmd, argsArray)` / `spawnSync(cmd, argsArray)` without a shell.'
      );
    }

    // SEC004: DOM XSS sinks (allow empty clearing like `.innerHTML = ''` and escaped internal UI modules)
    if (
      !isTest &&
      !hasIgnoreComment('SEC004') &&
      (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.mjs' || ext === '.sea') &&
      ((/\.\s*(?:innerHTML|outerHTML)\s*=\s*(?!['"`]\s*['"`]\s*;?)/.test(lineText)) ||
        /\bdocument\.write\s*\(/.test(lineText))
    ) {
      const trustedFrameworkPaths = ['packages/dom/', 'packages/runtime/', 'packages/testing/'];
      const isEscapedDevtoolsUi =
        norm === 'packages/devtools/src/ui.ts' && content.includes('escapeHtml(');
      if (!trustedFrameworkPaths.some((p) => norm.startsWith(p)) && !isEscapedDevtoolsUi) {
        pushFinding(
          'SEC004',
          'warn',
          lineNum,
          'Direct DOM HTML sink (`.innerHTML` / `.outerHTML` / `document.write`) detected.',
          'Prefer Sea template text interpolation (`{expr}`) or `textContent` / `escapeHtml()`.'
        );
      }
    }

    // SEC006 (workflows): curl/wget pipe-to-shell or pull_request_target unsafe checkout
    if (isWorkflow) {
      if (/\b(?:curl|wget)\b[^\n]*\|\s*(?:sh|bash)\b/.test(lineText)) {
        pushFinding(
          'SEC006',
          'high',
          lineNum,
          'Unverified pipe-to-shell (`curl|sh` / `wget|sh`) inside GitHub Actions workflow.',
          'Use pinned official GitHub Actions or checksum-verified packages.'
        );
      }
      if (/github\.event\.pull_request\.head\.(?:sha|ref)/.test(lineText) && /ref:\s*\$\{\{/.test(lineText)) {
        pushFinding(
          'SEC006',
          'high',
          lineNum,
          'Untrusted PR head checkout expression inside workflow.',
          'Avoid executing untrusted fork code under elevated workflow tokens.'
        );
      }
    }

    // SEC007: Private server env imported inside .sea component
    if (
      !isTest &&
      ext === '.sea' &&
      /@(?:sea|sea-fr)\/env\/(?:static|dynamic)\/private/.test(lineText)
    ) {
      pushFinding(
        'SEC007',
        'high',
        lineNum,
        'Client `.sea` component imports `@sea/env/*/private` server-only secret module.',
        'Move private environment access to `*.server.ts` loaders, endpoints, or `hooks.server.ts`.'
      );
    }

    // QUAL001: Cross-package deep relative source import inside packages/*
    if (
      norm.startsWith('packages/') &&
      !isTest &&
      (ext === '.ts' || ext === '.js' || ext === '.mjs') &&
      /from\s+['"]\.\.\/\.\.\/[^/]+\/src\//.test(lineText)
    ) {
      pushFinding(
        'QUAL001',
        'high',
        lineNum,
        'Cross-package deep import into sibling `src/` breaks acyclic package boundaries.',
        'Import from public `@sea/<package>` package entrypoint instead.'
      );
    }

    // QUAL004: Stray debugger statements
    if (!isTest && (ext === '.ts' || ext === '.js' || ext === '.mjs' || ext === '.sea') && /^\s*debugger\s*;?\s*$/.test(lineText)) {
      pushFinding(
        'QUAL004',
        'warn',
        lineNum,
        'Leftover `debugger;` statement in source file.',
        'Remove `debugger;` before merging.'
      );
    }
  }

  return findings;
}

export function analyzePrChanges({
  targetDir = repoRoot,
  files = /** @type {string[]} */ ([]),
  checkPublicBoundary = false,
  requireChangeset = false,
  checkPrPolicy = checkPublicBoundary,
} = {}) {
  const targetRoot = path.resolve(repoRoot, targetDir);
  const findings = [];

  for (const rel of files) {
    const abs = path.join(targetRoot, rel);
    if (!fs.existsSync(abs)) continue;
    const stat = fs.lstatSync(abs);
    if (!stat.isFile()) continue;
    const content = fs.readFileSync(abs, 'utf8');
    findings.push(...scanFileSecurityAndQuality(rel, content, { checkPublicBoundary }));
  }

  // PR-level checks when inspecting explicit changed file list in a PR diff
  if (checkPrPolicy && files.length > 0) {
    const changedPkgSrc = files.filter(
      (f) => /^packages\/[^/]+\/src\//.test(f) && !f.startsWith('packages/e2e/')
    );
    const changedTests = files.filter(
      (f) => /^packages\/[^/]+\/tests\//.test(f) || f.startsWith('tests/')
    );
    const changedChangesets = files.filter(
      (f) => /^\.changeset\/[^/]+\.md$/.test(f) && path.basename(f).toLowerCase() !== 'readme.md'
    );

    if (changedPkgSrc.length > 0 && changedTests.length === 0) {
      findings.push({
        ruleId: 'QUAL002',
        severity: 'warn',
        file: changedPkgSrc[0],
        line: 1,
        message: `Package source modified (${changedPkgSrc.length} file(s)) without accompanying test changes.`,
        remediation: 'Add or update unit/integration tests under `packages/*/tests/` or `tests/`.',
      });
    }

    if (changedPkgSrc.length > 0 && changedChangesets.length === 0) {
      findings.push({
        ruleId: 'QUAL003',
        severity: requireChangeset ? 'high' : 'warn',
        file: '.changeset/',
        line: 1,
        message: 'Publishable package source changed without a `.changeset/*.md` version note.',
        remediation: 'Run `npm run changeset:add` to document version bump and changelog note.',
      });
    }
  }

  const highCount = findings.filter((f) => f.severity === 'high').length;
  const warnCount = findings.filter((f) => f.severity === 'warn').length;
  const status = highCount > 0 ? 'FAIL' : warnCount > 0 ? 'WARN' : 'PASS';

  return {
    status,
    scannedFiles: files.length,
    highCount,
    warnCount,
    findings,
  };
}

export function formatReviewMarkdown(report) {
  const badge =
    report.status === 'PASS'
      ? 'PASSED'
      : report.status === 'WARN'
        ? 'PASSED WITH WARNINGS'
        : 'FAILED';

  const lines = [
    STICKY_MARKER,
    `## Sea PR Code & Security Review: **${badge}**`,
    '',
    `- **Files scanned:** ${report.scannedFiles}`,
    `- **High severity issues:** ${report.highCount}`,
    `- **Warnings:** ${report.warnCount}`,
    '',
  ];

  if (report.findings.length === 0) {
    lines.push('No security vulnerabilities, boundary violations, or policy issues detected.');
  } else {
    lines.push('| Severity | Rule | Location | Finding | Remediation |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const f of report.findings) {
      const loc = `\`${f.file}:${f.line}\``;
      const msg = f.message.replace(/\|/g, '\\|');
      const rem = f.remediation.replace(/\|/g, '\\|');
      lines.push(`| **${f.severity.toUpperCase()}** | \`${f.ruleId}\` | ${loc} | ${msg} | ${rem} |`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

async function upsertPrComment({ repoSlug, prNumber, body, token }) {
  const [owner, repo] = repoSlug.split('/');
  if (!owner || !repo || !prNumber) {
    throw new Error('Missing repoSlug or PR number for posting PR review comment.');
  }
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'sea-pr-security-review',
  };

  const listRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/issues/${prNumber}/comments?per_page=100`,
    { headers }
  );
  if (listRes.ok) {
    const comments = await listRes.json();
    const existing = Array.isArray(comments)
      ? comments.find((c) => typeof c.body === 'string' && c.body.includes(STICKY_MARKER))
      : null;
    if (existing) {
      const patchRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/issues/comments/${existing.id}`,
        { method: 'PATCH', headers, body: JSON.stringify({ body }) }
      );
      if (patchRes.ok) return { updated: true, id: existing.id };
    }
  }

  const createRes = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/issues/${prNumber}/comments`,
    { method: 'POST', headers, body: JSON.stringify({ body }) }
  );
  if (!createRes.ok) {
    throw new Error(`Failed to post PR comment (${createRes.status}): ${await createRes.text()}`);
  }
  const created = await createRes.json();
  return { updated: false, id: created.id };
}

export async function reviewPublicPr(rawOpts = {}) {
  const opts = {
    targetDir: repoRoot,
    baseRef: '',
    headRef: 'HEAD',
    files: [],
    all: false,
    failOn: 'high',
    requireChangeset: false,
    postComment: false,
    prNumber: '',
    repoSlug: 'sea-fr/sea',
    outMd: '',
    outJson: '',
    json: false,
    ...rawOpts,
  };

  const targetRoot = path.resolve(repoRoot, opts.targetDir);
  let targetFiles = opts.files.map(normalizeRelPath);
  let isDiffMode = false;

  if (targetFiles.length === 0 && opts.baseRef && !opts.all) {
    const gitDiffFiles = resolveGitPrChangedFiles(targetRoot, opts.baseRef, opts.headRef);
    if (gitDiffFiles) {
      targetFiles = gitDiffFiles;
      isDiffMode = true;
    }
  }

  if (targetFiles.length === 0 && (opts.all || !opts.baseRef)) {
    targetFiles = collectAllScannableFiles(targetRoot);
  }

  const report = analyzePrChanges({
    targetDir: targetRoot,
    files: targetFiles,
    checkPublicBoundary: isDiffMode || opts.files.length > 0,
    checkPrPolicy: isDiffMode || opts.files.length > 0,
    requireChangeset: opts.requireChangeset,
  });

  const markdown = formatReviewMarkdown(report);
  if (opts.outMd) {
    const mdPath = path.resolve(repoRoot, opts.outMd);
    fs.mkdirSync(path.dirname(mdPath), { recursive: true });
    fs.writeFileSync(mdPath, markdown, 'utf8');
  }
  if (opts.outJson) {
    const jsonPath = path.resolve(repoRoot, opts.outJson);
    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[pr-review] Status=${report.status} | scanned=${report.scannedFiles} | high=${report.highCount} | warn=${report.warnCount}`
    );
    for (const f of report.findings) {
      console.log(`  [${f.severity.toUpperCase()}] ${f.ruleId} ${f.file}:${f.line} — ${f.message}`);
    }
  }

  if (opts.postComment && opts.prNumber) {
    const token = process.env.GITHUB_TOKEN || '';
    if (!token) {
      throw new Error('Missing GITHUB_TOKEN for posting PR review comment.');
    }
    await upsertPrComment({
      repoSlug: opts.repoSlug,
      prNumber: opts.prNumber,
      body: markdown,
      token,
    });
  }

  const shouldFail =
    (opts.failOn === 'high' && report.highCount > 0) ||
    (opts.failOn === 'warn' && (report.highCount > 0 || report.warnCount > 0));

  if (shouldFail) {
    throw new Error(
      `[pr-review] Review failed (${report.highCount} high, ${report.warnCount} warn). See findings above.`
    );
  }

  return { report, markdown };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await reviewPublicPr(parseReviewArgs(process.argv.slice(2)));
}
