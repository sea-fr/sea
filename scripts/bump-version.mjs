import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectWorkspacePackages,
  formatPrereleaseVersion,
  PACKAGE_ORDER,
  transformPackageName,
} from './prepare-publish.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const VALID_BUMPS = ['patch', 'minor', 'major'];
const SEMVER_CORE_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

export function isExactSemver(value) {
  return SEMVER_CORE_RE.test(String(value || '').trim());
}

export function normalizeTargetPkgName(rawName, basePackages = collectWorkspacePackages()) {
  const clean = String(rawName || '').trim().replace(/^['"]|['"]$/g, '');
  if (!clean) return null;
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

export function resolveNextSemver(currentVersion, bumpOrVersion, prerelease = '') {
  const target = String(bumpOrVersion || '').trim();
  if (!target) {
    throw new Error('Missing bump type (patch | minor | major) or explicit semver version (e.g. 0.1.3).');
  }

  let nextVersion = '';
  if (VALID_BUMPS.includes(target)) {
    const cleanCore = String(currentVersion || '0.1.0').split('-')[0].split('+')[0];
    const parts = cleanCore.split('.').map((n) => parseInt(n, 10));
    const major = Number.isFinite(parts[0]) ? parts[0] : 0;
    const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
    const patch = Number.isFinite(parts[2]) ? parts[2] : 0;

    if (target === 'major') nextVersion = `${major + 1}.0.0`;
    else if (target === 'minor') nextVersion = `${major}.${minor + 1}.0`;
    else nextVersion = `${major}.${minor}.${patch + 1}`;
  } else if (isExactSemver(target)) {
    nextVersion = target.replace(/^v/i, '');
  } else {
    throw new Error(
      `Invalid version bump "${target}". Expected patch, minor, major, or semver (e.g. 0.1.3).`
    );
  }

  if (prerelease) {
    return formatPrereleaseVersion(nextVersion, prerelease);
  }
  return nextVersion;
}

export function parseBumpVersionArgs(argv) {
  let bump = '';
  let to = '';
  let packages = [];
  let prerelease = '';
  let changelogSummary = '';
  let dryRun = false;
  let skipBuild = false;
  let includeVscode = true;
  let includeE2e = true;
  let includeLock = true;
  let includeExamples = true;
  let includeTemplates = true;
  let json = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--no-vscode') includeVscode = false;
    else if (arg === '--no-e2e') includeE2e = false;
    else if (arg === '--no-lock') includeLock = false;
    else if (arg === '--with-examples') includeExamples = true;
    else if (arg === '--no-examples') includeExamples = false;
    else if (arg === '--no-templates') includeTemplates = false;
    else if (arg === '--json') json = true;
    else if ((arg === '--bump' || arg === '-b') && argv[i + 1]) bump = argv[++i].trim();
    else if (arg.startsWith('--bump=')) bump = arg.slice('--bump='.length).trim();
    else if ((arg === '--to' || arg === '--version' || arg === '-v') && argv[i + 1]) to = argv[++i].trim();
    else if (arg.startsWith('--to=')) to = arg.slice('--to='.length).trim();
    else if (arg.startsWith('--version=')) to = arg.slice('--version='.length).trim();
    else if ((arg === '--pkg' || arg === '--package' || arg === '-p') && argv[i + 1]) {
      packages.push(
        ...argv[++i]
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
    } else if (arg === '--prerelease' && argv[i + 1] && !argv[i + 1].startsWith('-')) {
      prerelease = argv[++i].trim();
    } else if (arg.startsWith('--prerelease=')) {
      prerelease = arg.slice('--prerelease='.length).trim();
    } else if ((arg === '--changelog' || arg === '-m' || arg === '--summary') && argv[i + 1]) {
      changelogSummary = argv[++i];
    } else if (arg.startsWith('--changelog=')) {
      changelogSummary = arg.slice('--changelog='.length);
    } else if (arg.startsWith('--summary=')) {
      changelogSummary = arg.slice('--summary='.length);
    } else if (!arg.startsWith('-') && !bump && !to) {
      if (VALID_BUMPS.includes(arg)) bump = arg;
      else if (isExactSemver(arg)) to = arg;
      else bump = arg;
    }
  }

  return {
    bump: to || bump || 'patch',
    packages,
    prerelease,
    changelogSummary,
    dryRun,
    skipBuild,
    includeVscode,
    includeE2e,
    includeLock,
    includeExamples,
    includeTemplates,
    json,
    help,
  };
}

function appendChangelogEntry(changelogPath, headerLine, bulletLines) {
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

export function bumpPackageVersions({
  rootDir = repoRoot,
  bump = 'patch',
  packages = /** @type {string[]} */ ([]),
  prerelease = '',
  changelogSummary = '',
  includeVscode = true,
  includeE2e = true,
  includeLock = true,
  includeExamples = true,
  includeTemplates = true,
  dryRun = false,
} = {}) {
  const basePackages = collectWorkspacePackages(rootDir);
  const bumpAll = packages.length === 0;

  let targetCanonicalNames;
  if (bumpAll) {
    targetCanonicalNames = Array.from(basePackages.keys());
  } else {
    const resolved = [];
    for (const rawPkg of packages) {
      const canonical = normalizeTargetPkgName(rawPkg, basePackages);
      if (!canonical) {
        throw new Error(`Unknown package in --pkg: "${rawPkg}"`);
      }
      resolved.push(canonical);
    }
    targetCanonicalNames = Array.from(new Set(resolved));
  }

  const targetSet = new Set(targetCanonicalNames);
  const updates = [];
  const nextVersionByPkg = new Map();

  for (const dirName of PACKAGE_ORDER) {
    const entry = Array.from(basePackages.values()).find((e) => e.dirName === dirName);
    if (!entry) continue;
    const pkgName = entry.pkgJson.name;
    const oldVersion = entry.pkgJson.version;
    if (!targetSet.has(pkgName)) {
      nextVersionByPkg.set(pkgName, oldVersion);
      continue;
    }

    const newVersion = resolveNextSemver(oldVersion, bump, prerelease);
    nextVersionByPkg.set(pkgName, newVersion);
    updates.push({
      canonicalName: pkgName,
      scopedName: transformPackageName(pkgName, '@sea-fr'),
      dirName: entry.dirName,
      pkgDir: entry.pkgDir,
      oldVersion,
      newVersion,
    });
  }

  // Determine uniform release version (used for VS Code extension, e2e, and examples when bumping all)
  const releaseVersion =
    updates.find((u) => u.canonicalName === '@sea/runtime')?.newVersion ||
    updates[0]?.newVersion ||
    resolveNextSemver('0.1.2', bump, prerelease);

  const extraUpdates = [];
  if (bumpAll && includeVscode) {
    const vscodePkgPath = path.join(rootDir, 'editors', 'vscode', 'package.json');
    if (fs.existsSync(vscodePkgPath)) {
      const vscodePkg = JSON.parse(fs.readFileSync(vscodePkgPath, 'utf8'));
      const newVersion = isExactSemver(bump)
        ? releaseVersion
        : resolveNextSemver(vscodePkg.version || releaseVersion, bump, prerelease);
      extraUpdates.push({
        label: 'editors/vscode',
        filePath: vscodePkgPath,
        oldVersion: vscodePkg.version,
        newVersion,
      });
    }
  }

  if (bumpAll && includeE2e) {
    const e2ePkgPath = path.join(rootDir, 'packages', 'e2e', 'package.json');
    if (fs.existsSync(e2ePkgPath)) {
      const e2ePkg = JSON.parse(fs.readFileSync(e2ePkgPath, 'utf8'));
      const newVersion = isExactSemver(bump)
        ? releaseVersion
        : resolveNextSemver(e2ePkg.version || releaseVersion, bump, prerelease);
      extraUpdates.push({
        label: 'packages/e2e',
        filePath: e2ePkgPath,
        oldVersion: e2ePkg.version,
        newVersion,
      });
    }
  }

  if (bumpAll && includeExamples) {
    const examplesDir = path.join(rootDir, 'examples');
    if (fs.existsSync(examplesDir)) {
      for (const entry of fs.readdirSync(examplesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const exPkgPath = path.join(examplesDir, entry.name, 'package.json');
        if (!fs.existsSync(exPkgPath)) continue;
        const exPkg = JSON.parse(fs.readFileSync(exPkgPath, 'utf8'));
        extraUpdates.push({
          label: `examples/${entry.name}`,
          filePath: exPkgPath,
          oldVersion: exPkg.version,
          newVersion: releaseVersion,
          updateSeaFrDeps: true,
        });
      }
    }
  }

  if (bumpAll && includeTemplates) {
    const templatesDir = path.join(rootDir, 'templates');
    if (fs.existsSync(templatesDir)) {
      for (const entry of fs.readdirSync(templatesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const tplPkgPath = path.join(templatesDir, entry.name, 'package.json');
        if (!fs.existsSync(tplPkgPath)) continue;
        const tplPkg = JSON.parse(fs.readFileSync(tplPkgPath, 'utf8'));
        extraUpdates.push({
          label: `templates/${entry.name}`,
          filePath: tplPkgPath,
          oldVersion: tplPkg.version,
          newVersion: releaseVersion,
          updateSeaFrDeps: true,
        });
      }
    }
  }

  if (dryRun) {
    return {
      dryRun: true,
      bump,
      releaseVersion,
      updates,
      extraUpdates,
    };
  }

  // Write updated package.json across ALL workspace packages so internal deps match bumped targets
  for (const dirName of PACKAGE_ORDER) {
    const entry = Array.from(basePackages.values()).find((e) => e.dirName === dirName);
    if (!entry) continue;
    const pkgJsonPath = path.join(entry.pkgDir, 'package.json');
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    let changed = false;

    const targetVer = nextVersionByPkg.get(pkgJson.name);
    if (targetVer && pkgJson.version !== targetVer) {
      pkgJson.version = targetVer;
      changed = true;
    }

    for (const depGroup of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = pkgJson[depGroup];
      if (!deps || typeof deps !== 'object') continue;
      for (const depName of Object.keys(deps)) {
        if (nextVersionByPkg.has(depName)) {
          const nextDepVer = nextVersionByPkg.get(depName);
          if (deps[depName] !== nextDepVer) {
            deps[depName] = nextDepVer;
            changed = true;
          }
        }
      }
    }

    if (changed) {
      fs.writeFileSync(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf8');
    }
  }

  for (const extra of extraUpdates) {
    const jsonData = JSON.parse(fs.readFileSync(extra.filePath, 'utf8'));
    jsonData.version = extra.newVersion;
    if (extra.updateSeaFrDeps) {
      for (const depGroup of ['dependencies', 'devDependencies', 'peerDependencies']) {
        const deps = jsonData[depGroup];
        if (!deps || typeof deps !== 'object') continue;
        for (const depName of Object.keys(deps)) {
          if (depName.startsWith('@sea-fr/')) {
            const bare = depName.slice('@sea-fr/'.length);
            const canonical = bare === 'prettier-plugin-sea' ? 'prettier-plugin-sea' : `@sea/${bare}`;
            const mappedVer = nextVersionByPkg.get(canonical);
            if (mappedVer) deps[depName] = `^${mappedVer}`;
          }
        }
      }
    }
    fs.writeFileSync(extra.filePath, `${JSON.stringify(jsonData, null, 2)}\n`, 'utf8');
  }

  if (bumpAll && includeTemplates) {
    const cliTemplatesPath = path.join(rootDir, 'packages', 'cli', 'src', 'templates.ts');
    if (fs.existsSync(cliTemplatesPath)) {
      const prevTpl = fs.readFileSync(cliTemplatesPath, 'utf8');
      const nextTpl = prevTpl.replace(
        /(export const SEA_TEMPLATE_VERSION = ')[^']+(')/,
        `$1${releaseVersion}$2`
      );
      if (nextTpl !== prevTpl) {
        fs.writeFileSync(cliTemplatesPath, nextTpl, 'utf8');
      }
    }
  }

  if (bumpAll) {
    const apiFreezePath = path.join(rootDir, 'docs', 'architecture', 'api-freeze-1.0.json');
    if (fs.existsSync(apiFreezePath)) {
      const apiFreezeJson = JSON.parse(fs.readFileSync(apiFreezePath, 'utf8'));
      if (apiFreezeJson.preparedAtVersion !== releaseVersion) {
        apiFreezeJson.preparedAtVersion = releaseVersion;
        fs.writeFileSync(apiFreezePath, `${JSON.stringify(apiFreezeJson, null, 2)}\n`, 'utf8');
      }
    }
  }

  // Keep package-lock.json workspace entries synced when present
  const lockPath = path.join(rootDir, 'package-lock.json');
  if (includeLock && fs.existsSync(lockPath)) {
    const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    let lockChanged = false;
    if (lockJson.packages && typeof lockJson.packages === 'object') {
      for (const update of updates) {
        const lockKey = `packages/${update.dirName}`;
        const lockEntry = lockJson.packages[lockKey];
        if (lockEntry && typeof lockEntry === 'object') {
          if (lockEntry.version !== update.newVersion) {
            lockEntry.version = update.newVersion;
            lockChanged = true;
          }
          for (const depGroup of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
            const deps = lockEntry[depGroup];
            if (!deps || typeof deps !== 'object') continue;
            for (const depName of Object.keys(deps)) {
              if (nextVersionByPkg.has(depName)) {
                const nextDepVer = nextVersionByPkg.get(depName);
                if (deps[depName] !== nextDepVer) {
                  deps[depName] = nextDepVer;
                  lockChanged = true;
                }
              }
            }
          }
        }
      }
    }
    if (lockChanged) {
      fs.writeFileSync(lockPath, `${JSON.stringify(lockJson, null, 2)}\n`, 'utf8');
    }
  }

  if (changelogSummary && changelogSummary.trim()) {
    const dateStr = new Date().toISOString().slice(0, 10);
    const note = changelogSummary.trim();
    const rootBullets = updates.map(
      (u) => `- **${u.scopedName}@${u.newVersion}** (\`${u.canonicalName}\`): ${note}`
    );
    appendChangelogEntry(
      path.join(rootDir, 'CHANGELOG.md'),
      `## [${releaseVersion}] — ${dateStr}`,
      rootBullets
    );
    for (const u of updates) {
      appendChangelogEntry(
        path.join(u.pkgDir, 'CHANGELOG.md'),
        `## ${u.newVersion} (${dateStr})`,
        [`- ${note}`]
      );
    }
  }

  return {
    dryRun: false,
    bump,
    releaseVersion,
    updates,
    extraUpdates,
  };
}

function printUsage() {
  console.log(`Usage: node scripts/bump-version.mjs [patch|minor|major|<x.y.z>] [options]

Bump workspace package versions (all 21 packages + internal @sea/* dependencies + editors/vscode) cleanly.

Options:
  --bump, -b <type>       Bump type: patch | minor | major (default: patch)
  --to, --version <ver>   Set an explicit semver version (e.g. 0.1.3 or 0.2.0)
  --pkg, -p <names>       Bump only specific packages (comma-separated, e.g. compiler,cli)
  --prerelease <suffix>   Optional explicit prerelease suffix (e.g. rc.1); omitted by default
  --changelog, -m <text>  Prepend a release note entry to root & package CHANGELOG.md files
  --no-vscode             Skip updating editors/vscode/package.json
  --no-e2e                Skip updating packages/e2e/package.json
  --no-lock               Skip updating package-lock.json workspace entries
  --no-examples           Skip updating examples/*/package.json
  --no-templates          Skip updating templates/*/package.json and CLI template version
  --skip-build            Do not rebuild workspace packages after bumping versions
  --dry-run               Preview version changes without writing files
  --json                  Output result summary as JSON
  -h, --help              Show this help message
`);
}

export function runBumpVersionCli(opts) {
  if (opts.help) {
    printUsage();
    return null;
  }

  const res = bumpPackageVersions({
    bump: opts.bump,
    packages: opts.packages,
    prerelease: opts.prerelease,
    changelogSummary: opts.changelogSummary,
    includeVscode: opts.includeVscode,
    includeE2e: opts.includeE2e,
    includeLock: opts.includeLock,
    includeExamples: opts.includeExamples,
    includeTemplates: opts.includeTemplates,
    dryRun: opts.dryRun,
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return res;
  }

  const prefix = opts.dryRun ? '[bump-version] [dry-run]' : '[bump-version]';
  console.log(`${prefix} Updated ${res.updates.length} workspace package(s) (release=${res.releaseVersion}):`);
  for (const u of res.updates) {
    console.log(`  - ${u.canonicalName} (${u.scopedName}): ${u.oldVersion} -> ${u.newVersion}`);
  }
  for (const ex of res.extraUpdates) {
    console.log(`  - ${ex.label}: ${ex.oldVersion} -> ${ex.newVersion}`);
  }

  if (!opts.dryRun && !opts.skipBuild && res.updates.length > 0) {
    execFileSync(process.execPath, [path.join(scriptsDir, 'build-all.mjs')], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
  }

  return res;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await runBumpVersionCli(parseBumpVersionArgs(process.argv.slice(2)));
}
