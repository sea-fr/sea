import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  isExactSemver,
  runBumpVersionCli,
} from './bump-version.mjs';
import {
  collectWorkspacePackages,
  formatPrereleaseVersion,
  PACKAGE_ORDER,
  transformPackageName,
} from './prepare-publish.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const DEFAULT_CHANGESET_DIR = '.changeset';
export const VALID_BUMPS = ['patch', 'minor', 'major'];

const BUMP_WEIGHT = {
  none: 0,
  patch: 1,
  minor: 2,
  major: 3,
};

const ADJECTIVES = ['calm', 'bright', 'deep', 'brisk', 'clear', 'tidal', 'swift', 'crisp'];
const NOUNS = ['wave', 'reef', 'harbor', 'crest', 'drift', 'kelp', 'current', 'tide'];

export function parseChangesetArgs(argv) {
  const [first, ...rest] = argv;
  const knownCmds = new Set(['add', 'status', 'version', 'bump', 'publish']);
  const command = first && !first.startsWith('-') && knownCmds.has(first) ? first : 'status';
  const args = command === first ? rest : argv;

  let packages = [];
  let bump = '';
  let to = '';
  let summary = '';
  let snapshot = '';
  let dir = DEFAULT_CHANGESET_DIR;
  let dryRun = false;
  let skipBuild = false;
  let syncChangelogs = true;
  let target = 'all';
  let scope = '@sea-fr';
  let tag = '';
  let json = false;
  let includeVscode = true;
  let includeE2e = true;
  let includeLock = true;
  let includeExamples = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if ((arg === '--pkg' || arg === '--package' || arg === '-p') && args[i + 1]) {
      packages.push(
        ...args[++i]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if (arg.startsWith('--pkg=')) {
      packages.push(
        ...arg
          .slice('--pkg='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if ((arg === '--bump' || arg === '-b') && args[i + 1]) {
      bump = args[++i].trim();
    } else if (arg.startsWith('--bump=')) {
      bump = arg.slice('--bump='.length).trim();
    } else if ((arg === '--to' || arg === '--version' || arg === '-v') && args[i + 1]) {
      to = args[++i].trim();
    } else if (arg.startsWith('--to=')) {
      to = arg.slice('--to='.length).trim();
    } else if (arg.startsWith('--version=')) {
      to = arg.slice('--version='.length).trim();
    } else if ((arg === '--summary' || arg === '-m') && args[i + 1]) {
      summary = args[++i];
    } else if (arg.startsWith('--summary=')) {
      summary = arg.slice('--summary='.length);
    } else if (arg === '--snapshot') {
      const next = args[i + 1];
      if (next && !next.startsWith('-')) {
        snapshot = args[++i];
      } else {
        snapshot = 'staging';
      }
    } else if (arg.startsWith('--snapshot=')) {
      snapshot = arg.slice('--snapshot='.length) || 'staging';
    } else if (arg === '--dir' && args[i + 1]) {
      dir = args[++i];
    } else if (arg.startsWith('--dir=')) {
      dir = arg.slice('--dir='.length);
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-build') {
      skipBuild = true;
    } else if (arg === '--no-changelog') {
      syncChangelogs = false;
    } else if (arg === '--no-vscode') {
      includeVscode = false;
    } else if (arg === '--no-e2e') {
      includeE2e = false;
    } else if (arg === '--no-lock') {
      includeLock = false;
    } else if (arg === '--with-examples') {
      includeExamples = true;
    } else if (arg === '--target' && args[i + 1]) {
      target = args[++i];
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length);
    } else if (arg === '--scope' && args[i + 1]) {
      scope = args[++i];
    } else if (arg.startsWith('--scope=')) {
      scope = arg.slice('--scope='.length);
    } else if (arg === '--tag' && args[i + 1]) {
      tag = args[++i];
    } else if (arg.startsWith('--tag=')) {
      tag = arg.slice('--tag='.length);
    } else if (arg === '--json') {
      json = true;
    } else if (
      !arg.startsWith('-') &&
      (command === 'bump' || command === 'version') &&
      !bump &&
      !to
    ) {
      if (VALID_BUMPS.includes(arg)) bump = arg;
      else if (isExactSemver(arg)) to = arg;
      else bump = arg;
    }
  }

  return {
    command,
    packages,
    bump: to || bump,
    summary,
    snapshot,
    dir,
    dryRun,
    skipBuild,
    syncChangelogs,
    target,
    scope,
    tag,
    json,
    includeVscode,
    includeE2e,
    includeLock,
    includeExamples,
  };
}

export function loadChangesetConfig(changesetDir = DEFAULT_CHANGESET_DIR, rootDir = repoRoot) {
  const absDir = path.resolve(rootDir, changesetDir);
  const cfgPath = path.join(absDir, 'config.json');
  if (!fs.existsSync(cfgPath)) {
    return {
      updateInternalDependencies: 'patch',
      fixed: [],
      linked: [],
      ignore: [],
      access: 'public',
      baseBranch: 'main',
    };
  }
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

export function normalizeChangesetPkgName(rawName, basePackages = collectWorkspacePackages()) {
  const clean = String(rawName).trim().replace(/^['"]|['"]$/g, '');
  if (basePackages.has(clean)) return clean;

  const bareName = clean.startsWith('@sea-fr/')
    ? clean.slice('@sea-fr/'.length)
    : clean.startsWith('@sea/')
      ? clean.slice('@sea/'.length)
      : clean;

  if (basePackages.has(bareName)) return bareName;
  if (basePackages.has(`@sea/${bareName}`)) return `@sea/${bareName}`;

  for (const entry of basePackages.values()) {
    if (entry.dirName === bareName) return entry.pkgJson.name;
  }

  return null;
}

export function bumpSemver(currentVersion, bumpType, snapshotTag = '', utcSuffix = '') {
  const cleanCore = String(currentVersion).split('-')[0].split('+')[0];
  const parts = cleanCore.split('.').map((n) => parseInt(n, 10));
  const major = Number.isFinite(parts[0]) ? parts[0] : 0;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 1;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;

  let nextCore = cleanCore;
  if (bumpType === 'major') nextCore = `${major + 1}.0.0`;
  else if (bumpType === 'minor') nextCore = `${major}.${minor + 1}.0`;
  else if (bumpType === 'patch') nextCore = `${major}.${minor}.${patch + 1}`;

  if (snapshotTag) {
    const stamp =
      utcSuffix ||
      new Date()
        .toISOString()
        .replace(/[-:T]/g, '')
        .slice(0, 14);
    return formatPrereleaseVersion(nextCore, `${snapshotTag}.${stamp}`);
  }
  return nextCore;
}

export function parseChangesetMarkdown(rawContent, filePath = 'changeset.md', basePackages = collectWorkspacePackages()) {
  const normalized = String(rawContent).replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n*([\s\S]*)$/.exec(normalized);
  if (!match) {
    throw new Error(`Invalid changeset format in ${filePath}: missing YAML "---" frontmatter.`);
  }

  const frontmatter = match[1];
  const summary = match[2].trim();
  const releases = [];

  for (const rawLine of frontmatter.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const lineMatch = /^(['"]?[^'":\s]+['"]?)\s*:\s*(patch|minor|major)\s*$/.exec(line);
    if (!lineMatch) {
      throw new Error(`Invalid changeset frontmatter entry in ${filePath}: "${rawLine}"`);
    }
    const rawPkg = lineMatch[1];
    const bumpType = lineMatch[2];
    const canonicalName = normalizeChangesetPkgName(rawPkg, basePackages);
    if (!canonicalName) {
      throw new Error(`Unknown package "${rawPkg}" referenced in ${filePath}.`);
    }
    releases.push({ name: canonicalName, rawName: rawPkg.replace(/^['"]|['"]$/g, ''), type: bumpType });
  }

  if (releases.length === 0) {
    throw new Error(`Changeset ${filePath} does not target any workspace packages.`);
  }

  return {
    id: path.basename(filePath, '.md'),
    filePath,
    releases,
    summary: summary || 'Maintenance release',
  };
}

export function readPendingChangesets(
  changesetDir = DEFAULT_CHANGESET_DIR,
  basePackages = collectWorkspacePackages(),
  rootDir = repoRoot
) {
  const absDir = path.resolve(rootDir, changesetDir);
  if (!fs.existsSync(absDir)) return [];

  const files = fs
    .readdirSync(absDir)
    .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .sort();

  return files.map((file) => {
    const absFile = path.join(absDir, file);
    return parseChangesetMarkdown(fs.readFileSync(absFile, 'utf8'), absFile, basePackages);
  });
}

export function computeReleasePlan({
  rootDir = repoRoot,
  changesetDir = DEFAULT_CHANGESET_DIR,
  basePackages = collectWorkspacePackages(rootDir),
  config = loadChangesetConfig(changesetDir, rootDir),
  snapshot = '',
} = {}) {
  const changesets = readPendingChangesets(changesetDir, basePackages, rootDir);
  const bumps = new Map();
  const summariesByPkg = new Map();

  for (const cs of changesets) {
    for (const rel of cs.releases) {
      const prev = bumps.get(rel.name) ?? 'none';
      if (BUMP_WEIGHT[rel.type] > BUMP_WEIGHT[prev]) {
        bumps.set(rel.name, rel.type);
      }
      if (!summariesByPkg.has(rel.name)) summariesByPkg.set(rel.name, []);
      summariesByPkg.get(rel.name).push({ id: cs.id, type: rel.type, summary: cs.summary });
    }
  }

  // Propagate internal dependency updates strictly in topological PACKAGE_ORDER order
  const depBumpPolicy = config.updateInternalDependencies || 'patch';
  if (BUMP_WEIGHT[depBumpPolicy] > 0) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const dirName of PACKAGE_ORDER) {
        const entry = Array.from(basePackages.values()).find((e) => e.dirName === dirName);
        if (!entry) continue;
        const pkgName = entry.pkgJson.name;
        const allDeps = {
          ...(entry.pkgJson.dependencies ?? {}),
          ...(entry.pkgJson.peerDependencies ?? {}),
        };
        for (const depName of Object.keys(allDeps)) {
          if (!basePackages.has(depName)) continue;
          const depBump = bumps.get(depName) ?? 'none';
          if (depBump !== 'none') {
            const currentBump = bumps.get(pkgName) ?? 'none';
            if (currentBump === 'none') {
              bumps.set(pkgName, depBumpPolicy);
              if (!summariesByPkg.has(pkgName)) summariesByPkg.set(pkgName, []);
              summariesByPkg.get(pkgName).push({
                id: 'updated-dependencies',
                type: depBumpPolicy,
                summary: `Updated dependency ${transformPackageName(depName, '@sea-fr')}`,
              });
              changed = true;
            }
          }
        }
      }
    }
  }

  const utcStamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const releases = [];

  for (const dirName of PACKAGE_ORDER) {
    const entry = Array.from(basePackages.values()).find((e) => e.dirName === dirName);
    if (!entry) continue;
    const pkgName = entry.pkgJson.name;
    const bump = bumps.get(pkgName) ?? 'none';
    if (bump === 'none') continue;

    const oldVersion = entry.pkgJson.version;
    const newVersion = bumpSemver(oldVersion, bump, snapshot, utcStamp);
    releases.push({
      canonicalName: pkgName,
      scopedName: transformPackageName(pkgName, '@sea-fr'),
      dirName: entry.dirName,
      pkgDir: entry.pkgDir,
      bump,
      oldVersion,
      newVersion,
      summaries: summariesByPkg.get(pkgName) ?? [],
    });
  }

  return {
    changesets,
    releases,
  };
}

function generateChangesetFilename(absDir) {
  const adj = ADJECTIVES[crypto.randomInt(0, ADJECTIVES.length)];
  const noun = NOUNS[crypto.randomInt(0, NOUNS.length)];
  const suffix = crypto.randomBytes(2).toString('hex');
  return path.join(absDir, `${adj}-${noun}-${suffix}.md`);
}

export async function addChangeset({
  packages = /** @type {string[]} */ ([]),
  bump = '',
  summary = '',
  dir = DEFAULT_CHANGESET_DIR,
  rootDir = repoRoot,
} = {}) {
  const basePackages = collectWorkspacePackages(rootDir);
  const absDir = path.resolve(rootDir, dir);
  fs.mkdirSync(absDir, { recursive: true });

  let chosenPackages = packages.map((p) => {
    const norm = normalizeChangesetPkgName(p, basePackages);
    if (!norm) throw new Error(`Unknown package in --pkg: "${p}"`);
    return norm;
  });

  let chosenBump = bump;
  let chosenSummary = summary;

  if (chosenPackages.length === 0 || !chosenBump || !chosenSummary) {
    if (!process.stdin.isTTY) {
      throw new Error(
        'Non-interactive mode requires --pkg <names> --bump <patch|minor|major> --summary "<text>".'
      );
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (chosenPackages.length === 0) {
        console.log('Available Sea packages:');
        for (const dirName of PACKAGE_ORDER) {
          const e = Array.from(basePackages.values()).find((x) => x.dirName === dirName);
          if (e) console.log(`  - ${e.pkgJson.name} (${transformPackageName(e.pkgJson.name, '@sea-fr')})`);
        }
        const answer = await rl.question('Packages to bump (comma-separated): ');
        chosenPackages = answer
          .split(',')
          .map((s) => normalizeChangesetPkgName(s, basePackages))
          .filter(Boolean);
      }
      if (!chosenBump) {
        chosenBump = (await rl.question('Bump type (patch | minor | major) [patch]: ')).trim() || 'patch';
      }
      if (!chosenSummary) {
        chosenSummary = (await rl.question('Summary of change: ')).trim();
      }
    } finally {
      rl.close();
    }
  }

  if (!VALID_BUMPS.includes(chosenBump)) {
    throw new Error(`Invalid bump type "${chosenBump}". Expected one of: ${VALID_BUMPS.join(', ')}.`);
  }
  if (chosenPackages.length === 0) {
    throw new Error('At least one valid package must be selected for the changeset.');
  }
  if (!chosenSummary || !chosenSummary.trim()) {
    throw new Error('Changeset summary cannot be empty.');
  }

  const lines = ['---'];
  for (const pkg of Array.from(new Set(chosenPackages))) {
    lines.push(`"${pkg}": ${chosenBump}`);
  }
  lines.push('---', '', chosenSummary.trim(), '');

  const outFile = generateChangesetFilename(absDir);
  fs.writeFileSync(outFile, lines.join('\n'), 'utf8');
  console.log(`[changeset] Created ${path.relative(repoRoot, outFile)}`);
  return { filePath: outFile, packages: chosenPackages, bump: chosenBump, summary: chosenSummary.trim() };
}

function appendChangelogSection(changelogPath, headerLine, bulletLines) {
  const section = `${headerLine}\n\n${bulletLines.join('\n')}\n`;
  if (!fs.existsSync(changelogPath)) {
    fs.writeFileSync(changelogPath, `# Changelog\n\n${section}`, 'utf8');
    return;
  }
  const prev = fs.readFileSync(changelogPath, 'utf8');
  const h1Match = /^# .*\n+/.exec(prev);
  if (h1Match) {
    const rest = prev.slice(h1Match[0].length).replace(/^\n+/, '');
    fs.writeFileSync(changelogPath, `${h1Match[0]}${section}\n${rest}`, 'utf8');
  } else {
    fs.writeFileSync(changelogPath, `${section}\n${prev}`, 'utf8');
  }
}

export function applyChangesetVersion({
  rootDir = repoRoot,
  changesetDir = DEFAULT_CHANGESET_DIR,
  snapshot = '',
  syncChangelogs = true,
  dryRun = false,
} = {}) {
  const basePackages = collectWorkspacePackages(rootDir);
  const plan = computeReleasePlan({ rootDir, changesetDir, basePackages, snapshot });

  if (plan.releases.length === 0) {
    console.log('[changeset] No pending changesets found.');
    return plan;
  }

  const nextVersionMap = new Map(
    plan.releases.map((rel) => [rel.canonicalName, rel.newVersion])
  );

  if (dryRun) {
    console.log(`[changeset] [dry-run] Planned version updates (${plan.releases.length} packages):`);
    for (const rel of plan.releases) {
      console.log(`  - ${rel.canonicalName} (${rel.scopedName}): ${rel.oldVersion} -> ${rel.newVersion} [${rel.bump}]`);
    }
    return plan;
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const rootChangelogBullets = [];

  for (const rel of plan.releases) {
    const pkgJsonPath = path.join(rel.pkgDir, 'package.json');
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    pkgJson.version = rel.newVersion;

    for (const depGroup of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = pkgJson[depGroup];
      if (!deps || typeof deps !== 'object') continue;
      for (const depName of Object.keys(deps)) {
        if (nextVersionMap.has(depName)) {
          deps[depName] = nextVersionMap.get(depName);
        }
      }
    }

    fs.writeFileSync(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');

    const pkgBullets = rel.summaries.map((s) => `- (${s.type}) ${s.summary} [${s.id}]`);
    rootChangelogBullets.push(
      `- **${rel.scopedName}@${rel.newVersion}** (\`${rel.canonicalName}\`, ${rel.bump}): ${rel.summaries.map((s) => s.summary).join('; ')}`
    );

    if (syncChangelogs && !snapshot) {
      appendChangelogSection(
        path.join(rel.pkgDir, 'CHANGELOG.md'),
        `## ${rel.newVersion} (${dateStr})`,
        pkgBullets
      );
    }
  }

  if (syncChangelogs && !snapshot && rootChangelogBullets.length > 0) {
    appendChangelogSection(
      path.join(rootDir, 'CHANGELOG.md'),
      `## [Changeset Release — ${dateStr}]`,
      rootChangelogBullets
    );
  }

  // Also remove consumed changeset markdown files (except README.md) on non-snapshot version bumps
  if (!snapshot) {
    for (const cs of plan.changesets) {
      if (fs.existsSync(cs.filePath)) {
        fs.unlinkSync(cs.filePath);
      }
    }
  }

  console.log(`[changeset] Bumped ${plan.releases.length} package(s)${snapshot ? ` (snapshot=${snapshot})` : ''}.`);
  return plan;
}

export function runChangesetCli(opts) {
  if (opts.command === 'add') {
    return addChangeset({
      packages: opts.packages,
      bump: opts.bump,
      summary: opts.summary,
      dir: opts.dir,
    });
  }

  if (opts.command === 'status') {
    const plan = computeReleasePlan({ changesetDir: opts.dir, snapshot: opts.snapshot });
    if (opts.json) {
      console.log(JSON.stringify(plan, null, 2));
      return plan;
    }
    if (plan.releases.length === 0) {
      console.log('[changeset] No pending changesets.');
      return plan;
    }
    console.log(`[changeset] Pending changesets (${plan.changesets.length}) affecting ${plan.releases.length} package(s):`);
    for (const rel of plan.releases) {
      console.log(`  - ${rel.canonicalName} (${rel.scopedName}): ${rel.oldVersion} -> ${rel.newVersion} (${rel.bump})`);
    }
    return plan;
  }

  if (opts.command === 'bump') {
    return runBumpVersionCli({
      bump: opts.bump || 'patch',
      packages: opts.packages,
      prerelease: '',
      changelogSummary: opts.syncChangelogs ? opts.summary : '',
      dryRun: opts.dryRun,
      skipBuild: opts.skipBuild,
      includeVscode: opts.includeVscode,
      includeE2e: opts.includeE2e,
      includeLock: opts.includeLock,
      includeExamples: opts.includeExamples,
      json: opts.json,
      help: false,
    });
  }

  if (opts.command === 'version') {
    if (opts.bump) {
      return runBumpVersionCli({
        bump: opts.bump,
        packages: opts.packages,
        prerelease: '',
        changelogSummary: opts.syncChangelogs ? opts.summary : '',
        dryRun: opts.dryRun,
        skipBuild: opts.skipBuild,
        includeVscode: opts.includeVscode,
        includeE2e: opts.includeE2e,
        includeLock: opts.includeLock,
        includeExamples: opts.includeExamples,
        json: opts.json,
        help: false,
      });
    }
    const plan = applyChangesetVersion({
      changesetDir: opts.dir,
      snapshot: opts.snapshot,
      syncChangelogs: opts.syncChangelogs,
      dryRun: opts.dryRun,
    });
    if (!opts.dryRun && !opts.skipBuild && plan.releases.length > 0) {
      execFileSync(process.execPath, [path.join(scriptsDir, 'build-all.mjs')], {
        cwd: repoRoot,
        stdio: 'inherit',
      });
    }
    return plan;
  }

  if (opts.command === 'publish') {
    const plan = computeReleasePlan({ changesetDir: opts.dir });
    if (plan.changesets.length > 0) {
      applyChangesetVersion({
        changesetDir: opts.dir,
        snapshot: opts.snapshot,
        syncChangelogs: opts.syncChangelogs,
        dryRun: opts.dryRun,
      });
    }

    if (!opts.skipBuild) {
      execFileSync(process.execPath, [path.join(scriptsDir, 'build-all.mjs')], {
        cwd: repoRoot,
        stdio: 'inherit',
      });
    }

    const dryFlag = opts.dryRun ? ['--dry-run'] : [];
    const tagFlag = opts.tag ? ['--tag', opts.tag] : [];
    const scopeFlag = opts.scope ? ['--scope', opts.scope] : [];

    if (opts.target === 'npm' || opts.target === 'all') {
      execFileSync(
        process.execPath,
        [path.join(scriptsDir, 'publish-npm.mjs'), '--skip-build', ...scopeFlag, ...tagFlag, ...dryFlag],
        { cwd: repoRoot, stdio: 'inherit' }
      );
    }
    if (opts.target === 'github' || opts.target === 'all') {
      execFileSync(
        process.execPath,
        [path.join(scriptsDir, 'publish-github.mjs'), '--release', '--packages', '--skip-build', ...dryFlag],
        { cwd: repoRoot, stdio: 'inherit' }
      );
    }
    return plan;
  }

  throw new Error(`Unknown changeset subcommand: ${opts.command}`);
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await runChangesetCli(parseChangesetArgs(process.argv.slice(2)));
}
