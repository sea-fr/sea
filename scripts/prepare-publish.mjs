import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export const PACKAGE_ORDER = [
  'types',
  'shared',
  'server',
  'reactivity',
  'compiler',
  'prettier-plugin',
  'dom',
  'icons',
  'runtime',
  'router',
  'kit',
  'interop',
  'vite-plugin',
  'cli',
  'create',
  'language-server',
  'testing',
  'devtools',
  'motion',
  'forms',
  'i18n',
];

export function parseArgs(argv) {
  let pack = false;
  let publish = false;
  let dryRun = false;
  let skipBuild = false;
  let provenance = false;
  let allowExisting = false;
  let tag = 'latest';
  let registry = '';
  let scope = '';
  let prerelease = '';
  let outDir = '.release-artifacts';
  let createSeaAlias;
  let otp = process.env.NPM_OTP || process.env.npm_config_otp || '';
  let otpFromCli = false;
  let stageFlag;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--pack') pack = true;
    else if (arg === '--publish') publish = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--provenance') provenance = true;
    else if (arg === '--allow-existing' || arg === '--skip-published') allowExisting = true;
    else if (arg === '--stage' || arg === '--staged') stageFlag = true;
    else if (arg === '--no-stage' || arg === '--no-staged') stageFlag = false;
    else if (arg === '--with-create-sea') createSeaAlias = true;
    else if (arg === '--no-create-sea') createSeaAlias = false;
    else if (arg === '--tag' && argv[i + 1]) tag = argv[++i];
    else if (arg.startsWith('--tag=')) tag = arg.slice('--tag='.length);
    else if (arg === '--registry' && argv[i + 1]) registry = argv[++i];
    else if (arg.startsWith('--registry=')) registry = arg.slice('--registry='.length);
    else if (arg === '--scope' && argv[i + 1]) scope = argv[++i];
    else if (arg.startsWith('--scope=')) scope = arg.slice('--scope='.length);
    else if (arg === '--prerelease' && argv[i + 1] && !argv[i + 1].startsWith('-')) {
      prerelease = argv[++i];
    } else if (arg.startsWith('--prerelease=')) {
      prerelease = arg.slice('--prerelease='.length);
    } else if (arg === '--out-dir' && argv[i + 1]) outDir = argv[++i];
    else if (arg.startsWith('--out-dir=')) outDir = arg.slice('--out-dir='.length);
    else if (arg === '--otp' && argv[i + 1]) {
      otp = argv[++i];
      otpFromCli = true;
    } else if (arg.startsWith('--otp=')) {
      otp = arg.slice('--otp='.length);
      otpFromCli = true;
    }
  }

  const trimmedOtp = otp.trim();
  const envStaged = process.env.NPM_STAGED_PUBLISH;
  const stage =
    stageFlag !== undefined
      ? stageFlag
      : envStaged !== undefined && envStaged !== ''
        ? envStaged !== 'false'
        : !otpFromCli;

  return {
    pack,
    publish,
    dryRun,
    skipBuild,
    provenance,
    allowExisting,
    stage,
    tag,
    registry,
    scope,
    prerelease,
    outDir,
    createSeaAlias,
    otp: trimmedOtp,
  };
}

function resolveExportTargets(exportsField) {
  const targets = [];
  if (typeof exportsField === 'string') {
    targets.push(exportsField);
    return targets;
  }
  if (!exportsField || typeof exportsField !== 'object') return targets;
  for (const val of Object.values(exportsField)) {
    if (typeof val === 'string') {
      targets.push(val);
    } else if (val && typeof val === 'object') {
      for (const nested of Object.values(val)) {
        if (typeof nested === 'string') targets.push(nested);
      }
    }
  }
  return targets;
}

export function collectWorkspacePackages(rootDir = repoRoot) {
  const map = new Map();
  for (const dirName of PACKAGE_ORDER) {
    const pkgDir = path.join(rootDir, 'packages', dirName);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      throw new Error(`Missing package.json for packages/${dirName}`);
    }
    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    map.set(pkgJson.name, { dirName, pkgDir, pkgJson });
  }
  return map;
}

export function validatePackage(entry, allPackages) {
  const { dirName, pkgDir, pkgJson } = entry;
  const errors = [];

  if (!pkgJson.name || !pkgJson.version) {
    errors.push('Missing name or version');
  }
  if (pkgJson.private) {
    errors.push('Publishable package must not set "private": true');
  }
  if (pkgJson.license !== 'MIT') {
    errors.push(`Expected license "MIT", found "${pkgJson.license ?? ''}"`);
  }
  if (!pkgJson.repository?.url || !String(pkgJson.repository.url).includes('sea-fr/sea')) {
    errors.push('repository.url must point to sea-fr/sea');
  }
  if (pkgJson.publishConfig?.access !== 'public') {
    errors.push('publishConfig.access must be "public"');
  }

  const files = Array.isArray(pkgJson.files) ? pkgJson.files : [];
  for (const requiredFile of ['dist', 'README.md', 'LICENSE']) {
    if (!files.includes(requiredFile)) {
      errors.push(`"files" array is missing "${requiredFile}"`);
    }
  }

  const readmePath = path.join(pkgDir, 'README.md');
  if (!fs.existsSync(readmePath) || fs.readFileSync(readmePath, 'utf8').trim().length === 0) {
    errors.push('Missing or empty README.md');
  }

  const rootLicense = path.join(repoRoot, 'LICENSE');
  const pkgLicense = path.join(pkgDir, 'LICENSE');
  if (!fs.existsSync(pkgLicense) && fs.existsSync(rootLicense)) {
    fs.copyFileSync(rootLicense, pkgLicense);
  }
  if (!fs.existsSync(pkgLicense)) {
    errors.push('Missing LICENSE file');
  }

  const entryTargets = new Set();
  if (pkgJson.main) entryTargets.add(pkgJson.main);
  if (pkgJson.module) entryTargets.add(pkgJson.module);
  if (pkgJson.types) entryTargets.add(pkgJson.types);
  if (pkgJson.bin && typeof pkgJson.bin === 'object') {
    for (const binPath of Object.values(pkgJson.bin)) {
      if (typeof binPath === 'string') entryTargets.add(binPath);
    }
  }
  for (const expTarget of resolveExportTargets(pkgJson.exports)) {
    entryTargets.add(expTarget);
  }

  for (const rel of entryTargets) {
    const abs = path.resolve(pkgDir, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`Declared entrypoint does not exist on disk: ${rel}`);
    }
  }

  for (const depGroup of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = pkgJson[depGroup] ?? {};
    for (const [depName, depVersion] of Object.entries(deps)) {
      if (String(depVersion).startsWith('workspace:')) {
        errors.push(`Unsubstituted workspace protocol in ${depGroup}.${depName}: "${depVersion}"`);
      }
      const targetPkg = allPackages.get(depName);
      if (targetPkg && targetPkg.pkgJson.version !== depVersion) {
        errors.push(
          `Version mismatch in ${depGroup}.${depName}: expected "${targetPkg.pkgJson.version}", found "${depVersion}"`
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Validation failed for ${pkgJson.name} (packages/${dirName}):\n  - ${errors.join('\n  - ')}`);
  }
}

export function normalizeScope(scope) {
  if (!scope) return '';
  const trimmed = scope.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function transformPackageName(name, targetScope) {
  const normalized = normalizeScope(targetScope);
  if (!normalized) return name;
  if (name.startsWith('@sea/')) {
    return `${normalized}/${name.slice('@sea/'.length)}`;
  }
  if (name.startsWith('@')) {
    const slashIdx = name.indexOf('/');
    const shortName = slashIdx >= 0 ? name.slice(slashIdx + 1) : name.slice(1);
    return `${normalized}/${shortName}`;
  }
  return `${normalized}/${name}`;
}

export function formatPrereleaseVersion(baseVersion, suffix) {
  if (!suffix) return baseVersion;
  const cleanSuffix = suffix.trim().replace(/^-+/, '');
  if (!cleanSuffix) return baseVersion;
  const core = baseVersion.split('-')[0];
  return `${core}-${cleanSuffix}`;
}

function copyDirRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.endsWith('.tgz')) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function rewriteCompiledSpecifiers(targetDir, renameMap) {
  if (!fs.existsSync(targetDir)) return;
  const exts = new Set(['.js', '.mjs', '.cjs', '.ts']);
  // Sort longest specifier first so subpath imports like @sea/server/islands stay accurate
  const sortedEntries = Array.from(renameMap.entries()).sort(
    (a, b) => b[0].length - a[0].length
  );

  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!exts.has(path.extname(entry.name))) continue;

      let content = fs.readFileSync(fullPath, 'utf8');
      let updated = content;
      for (const [oldName, nextName] of sortedEntries) {
        const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Replace quoted module specifiers exact or subpath (e.g. '@sea/router/server' -> '@sea-fr/router/server')
        const regex = new RegExp(`(['"\`])${escaped}(?=/|\\1)`, 'g');
        updated = updated.replace(regex, `$1${nextName}`);
      }
      if (updated !== content) {
        fs.writeFileSync(fullPath, updated, 'utf8');
      }
    }
  };

  visit(targetDir);
}

export function stagePackages(packages, options = {}) {
  const { scope = '', prerelease = '', registry = '', includeCreateSeaAlias = false } = options;
  const normalizedScope = normalizeScope(scope);
  const needsTransform = Boolean(normalizedScope || prerelease || registry);
  if (!needsTransform) {
    return {
      stagedMap: packages,
      cleanup() {},
    };
  }

  const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-publish-stage-'));
  const stagedMap = new Map();
  const originalNames = new Set(packages.keys());
  const renameMap = new Map();
  if (normalizedScope) {
    for (const origName of originalNames) {
      const nextName = transformPackageName(origName, normalizedScope);
      if (nextName !== origName) {
        renameMap.set(origName, nextName);
      }
    }
  }

  for (const entry of packages.values()) {
    const stagedDir = path.join(stageRoot, entry.dirName);
    copyDirRecursive(entry.pkgDir, stagedDir);

    const nextPkg = JSON.parse(JSON.stringify(entry.pkgJson));
    nextPkg.name = transformPackageName(entry.pkgJson.name, normalizedScope);
    if (prerelease) {
      nextPkg.version = formatPrereleaseVersion(entry.pkgJson.version, prerelease);
    }
    if (registry) {
      nextPkg.publishConfig = {
        ...(nextPkg.publishConfig ?? {}),
        access: 'public',
        registry,
      };
    }

    for (const depGroup of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = nextPkg[depGroup];
      if (!deps || typeof deps !== 'object') continue;
      const rewritten = {};
      for (const [depName, depVer] of Object.entries(deps)) {
        if (originalNames.has(depName)) {
          const nextDepName = transformPackageName(depName, normalizedScope);
          rewritten[nextDepName] = prerelease ? formatPrereleaseVersion(depVer, prerelease) : depVer;
        } else {
          rewritten[depName] = depVer;
        }
      }
      nextPkg[depGroup] = rewritten;
    }

    if (renameMap.size > 0) {
      rewriteCompiledSpecifiers(path.join(stagedDir, 'dist'), renameMap);
    }

    fs.writeFileSync(path.join(stagedDir, 'package.json'), `${JSON.stringify(nextPkg, null, 2)}\n`, 'utf8');
    stagedMap.set(nextPkg.name, {
      dirName: entry.dirName,
      pkgDir: stagedDir,
      pkgJson: nextPkg,
    });
  }

  if (includeCreateSeaAlias && normalizedScope) {
    const scopedCreateName = transformPackageName('@sea/create', normalizedScope);
    const scopedCreateEntry = stagedMap.get(scopedCreateName);
    if (scopedCreateEntry && scopedCreateName !== 'create-sea') {
      const aliasDir = path.join(stageRoot, 'create-sea');
      copyDirRecursive(scopedCreateEntry.pkgDir, aliasDir);
      const aliasPkg = JSON.parse(JSON.stringify(scopedCreateEntry.pkgJson));
      aliasPkg.name = 'create-sea';
      aliasPkg.description =
        'Project initializer for Sea Framework (`npm create sea@latest`) configured for @sea-fr/* packages.';
      aliasPkg.bin = {
        'create-sea': './dist/bin.mjs',
      };
      fs.writeFileSync(
        path.join(aliasDir, 'package.json'),
        `${JSON.stringify(aliasPkg, null, 2)}\n`,
        'utf8'
      );
      stagedMap.set('create-sea', {
        dirName: 'create-sea',
        pkgDir: aliasDir,
        pkgJson: aliasPkg,
        isAliasPackage: true,
      });
    }
  }

  return {
    stagedMap,
    cleanup() {
      fs.rmSync(stageRoot, { recursive: true, force: true });
    },
  };
}

export function sanitizeNpmToken(rawToken) {
  let token = String(rawToken || '').trim();
  if (!token) return '';
  if (
    (token.startsWith('"') && token.endsWith('"')) ||
    (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1).trim();
  }
  return token;
}

function hasBrokenSetupNodeNpmrc(env = process.env) {
  const userConfig = env.NPM_CONFIG_USERCONFIG || env.npm_config_userconfig || '';
  if (!userConfig || !fs.existsSync(userConfig)) return false;
  try {
    const content = fs.readFileSync(userConfig, 'utf8');
    return content.includes('${NODE_AUTH_TOKEN}') && !env.NODE_AUTH_TOKEN;
  } catch {
    return false;
  }
}

export function withTempNpmrc({ registry, token }, fn) {
  const resolvedRegistry = (registry || 'https://registry.npmjs.org').replace(/\/+$/, '');
  const cleanToken = sanitizeNpmToken(token);
  const useOidcSession =
    !cleanToken &&
    Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL) &&
    resolvedRegistry === 'https://registry.npmjs.org';
  const brokenSetupNodeConfig = !cleanToken && hasBrokenSetupNodeNpmrc(process.env);

  if (!cleanToken && !useOidcSession && !brokenSetupNodeConfig) {
    return fn(process.env);
  }

  const parsed = new URL(resolvedRegistry);
  const hostAndPath = `${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
  const npmrcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-npmrc-'));
  const npmrcPath = path.join(npmrcDir, '.npmrc');
  const lines = [`registry=${resolvedRegistry}`];
  if (cleanToken) {
    lines.push(`//${hostAndPath}/:_authToken=${cleanToken}`);
  }
  lines.push('');
  fs.writeFileSync(npmrcPath, lines.join('\n'), { mode: 0o600 });

  const env = {
    ...process.env,
    NPM_CONFIG_USERCONFIG: npmrcPath,
    npm_config_userconfig: npmrcPath,
  };
  delete env.NODE_AUTH_TOKEN;
  delete env.NPM_TOKEN;
  delete env.npm_config__authtoken;
  delete env.NPM_CONFIG__AUTHTOKEN;
  delete env.npm_config_token;
  delete env.NPM_CONFIG_TOKEN;

  try {
    return fn(env);
  } finally {
    fs.rmSync(npmrcDir, { recursive: true, force: true });
  }
}

export function verifyNpmAuth(
  { registry = 'https://registry.npmjs.org', token = '' } = {},
  execFn = execFileSync
) {
  const resolvedRegistry = (registry || 'https://registry.npmjs.org').replace(/\/+$/, '');
  const cleanToken = sanitizeNpmToken(token);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  if (cleanToken) {
    try {
      const out = withTempNpmrc({ registry: resolvedRegistry, token: cleanToken }, (env) =>
        execFn(npmCmd, ['whoami', '--registry', resolvedRegistry], {
          env,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      );
      return {
        ok: true,
        mode: 'token',
        username: String(out || '').trim(),
      };
    } catch (err) {
      const detail =
        err && typeof err === 'object' && 'stderr' in err && err.stderr
          ? String(err.stderr).trim()
          : err instanceof Error
            ? err.message
            : String(err);
      throw new Error(
        `[prepare-publish] NPM_TOKEN authentication failed for ${resolvedRegistry} (\`npm whoami\` failed / E401).\n` +
          `  Details: ${detail}\n` +
          '  How to fix:\n' +
          '    1. Classic npm automation tokens are retired — generate a fresh Granular Access Token on https://www.npmjs.com -> Access Tokens with "Read and write" permission on the @sea-fr scope/organization.\n' +
          '    2. Confirm the token has not expired/been revoked, has no blocking IP restrictions, and was copied without quotes or whitespace into the GitHub Actions secret `NPM_TOKEN`.\n' +
          '    3. Or remove `NPM_TOKEN` to use npm Trusted Publishing (OIDC) *after* all @sea-fr/* packages have been published at least once (OIDC cannot bootstrap brand-new packages).'
      );
    }
  }

  if (
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.ACTIONS_ID_TOKEN_REQUEST_URL &&
    resolvedRegistry === 'https://registry.npmjs.org'
  ) {
    return {
      ok: true,
      mode: 'oidc-trusted-publisher',
      username: '',
    };
  }

  try {
    const out = withTempNpmrc({ registry: resolvedRegistry, token: '' }, (env) =>
      execFn(npmCmd, ['whoami', '--registry', resolvedRegistry], {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    );
    return {
      ok: true,
      mode: 'npmrc-session',
      username: String(out || '').trim(),
    };
  } catch {
    return {
      ok: false,
      mode: 'none',
      username: '',
    };
  }
}

export function supportsNpmStagedPublish(versionString) {
  const match = String(versionString || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 11 || (major === 11 && minor >= 15);
}

export function buildNpmPublishArgs({
  tag = 'latest',
  registry = '',
  provenance = false,
  stage = false,
  dryRun = false,
  otp = '',
  isOfficialNpmRegistry = true,
} = {}) {
  const useStagedPublish = Boolean(stage && isOfficialNpmRegistry);
  const args = useStagedPublish
    ? ['stage', 'publish', '--access', 'public', '--tag', tag]
    : ['publish', '--access', 'public', '--tag', tag];

  if (provenance && isOfficialNpmRegistry) args.push('--provenance');
  if (registry) args.push('--registry', registry);
  if (!useStagedPublish && otp && isOfficialNpmRegistry) args.push('--otp', otp);
  if (dryRun) args.push('--dry-run');
  return args;
}

function readNpmVersion(npmCmd) {
  try {
    return execFileSync(npmCmd, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/**
 * @param {string} pkgName
 * @param {string} version
 * @param {string} [registry]
 * @param {NodeJS.ProcessEnv} [env]
 * @param {(cmd: string, args: string[], opts?: Record<string, any>) => any} [execFn]
 * @returns {boolean}
 */
export function isPackageVersionPublished(
  pkgName,
  version,
  registry = 'https://registry.npmjs.org',
  env = process.env,
  execFn = execFileSync
) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const resolvedRegistry = (registry || 'https://registry.npmjs.org').replace(/\/+$/, '');
  try {
    const out = execFn(
      npmCmd,
      ['view', `${pkgName}@${version}`, 'version', '--registry', resolvedRegistry],
      {
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    return String(out || '').trim() === String(version);
  } catch {
    return false;
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function runPreparePublish(opts) {
  if (!opts.skipBuild) {
    console.log(`[prepare-publish] Building all ${PACKAGE_ORDER.length} workspace packages...`);
    execFileSync(process.execPath, [path.join(scriptsDir, 'build-all.mjs')], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
  }

  const basePackages = collectWorkspacePackages();
  console.log(`[prepare-publish] Validating ${basePackages.size} package(s)...`);
  for (const entry of basePackages.values()) {
    validatePackage(entry, basePackages);
  }

  const normalizedScope = normalizeScope(opts.scope);
  const isOfficialNpmRegistry =
    !opts.registry || opts.registry.replace(/\/+$/, '') === 'https://registry.npmjs.org';
  const includeCreateSeaAlias =
    opts.createSeaAlias !== undefined
      ? Boolean(opts.createSeaAlias)
      : Boolean(normalizedScope === '@sea-fr' && isOfficialNpmRegistry);

  // Never emit unscoped `create-sea` when targeting GitHub Packages (GitHub Packages requires @owner/name)
  const effectiveCreateSeaAlias =
    opts.registry && opts.registry.includes('npm.pkg.github.com') ? false : includeCreateSeaAlias;

  const { stagedMap: packages, cleanup } = stagePackages(basePackages, {
    scope: opts.scope,
    prerelease: opts.prerelease,
    registry: opts.registry,
    includeCreateSeaAlias: effectiveCreateSeaAlias,
  });

  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const summaryRows = [];

  try {
    if (opts.pack) {
      const absOut = path.resolve(repoRoot, opts.outDir);
      fs.rmSync(absOut, { recursive: true, force: true });
      fs.mkdirSync(absOut, { recursive: true });

      const checksumLines = [];
      for (const entry of packages.values()) {
        const rawJson = execFileSync(
          npmCmd,
          ['pack', '--json', '--pack-destination', absOut, '--ignore-scripts'],
          {
            cwd: entry.pkgDir,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          }
        );
        const parsed = JSON.parse(rawJson);
        const info = Array.isArray(parsed) ? parsed[0] : parsed;
        const tarballPath = path.join(absOut, info.filename);
        const sha256 = sha256File(tarballPath);
        checksumLines.push(`${sha256}  ${info.filename}`);
        summaryRows.push({
          name: info.name,
          version: info.version,
          tarball: info.filename,
          size: info.size,
          unpackedSize: info.unpackedSize,
          fileCount: info.entryCount,
          sha256,
        });
      }

      fs.writeFileSync(path.join(absOut, 'SHA256SUMS.txt'), `${checksumLines.join('\n')}\n`, 'utf8');
      fs.writeFileSync(
        path.join(absOut, 'release-manifest.json'),
        `${JSON.stringify({ repository: 'https://github.com/sea-fr/sea', packages: summaryRows }, null, 2)}\n`,
        'utf8'
      );

      console.log(`[prepare-publish] Packed ${summaryRows.length} tarball(s) -> ${opts.outDir}/`);
    } else {
      for (const entry of packages.values()) {
        const rawJson = execFileSync(npmCmd, ['pack', '--dry-run', '--json', '--ignore-scripts'], {
          cwd: entry.pkgDir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        const parsed = JSON.parse(rawJson);
        const info = Array.isArray(parsed) ? parsed[0] : parsed;
        summaryRows.push({
          name: info.name,
          version: info.version,
          tarball: info.filename,
          size: info.size,
          unpackedSize: info.unpackedSize,
          fileCount: info.entryCount,
        });
      }
      console.log(`[prepare-publish] Verified npm pack --dry-run across ${summaryRows.length} package(s):`);
    }

    for (const row of summaryRows) {
      console.log(
        `  - ${row.name}@${row.version}: ${(row.size / 1024).toFixed(2)} KB packed / ${(row.unpackedSize / 1024).toFixed(2)} KB unpacked (${row.fileCount} files)`
      );
    }

    if (opts.publish) {
      const targetRegistry = opts.registry || 'https://registry.npmjs.org';
      const token = sanitizeNpmToken(
        opts.token ??
          (targetRegistry.includes('npm.pkg.github.com')
            ? process.env.GITHUB_TOKEN || process.env.GH_PAT || process.env.NODE_AUTH_TOKEN || process.env.NPM_TOKEN || ''
            : process.env.NPM_TOKEN || process.env.NODE_AUTH_TOKEN || '')
      );

      const otpCode = String(opts.otp || process.env.NPM_OTP || '').trim();
      const useStagedPublish = opts.stage !== false && isOfficialNpmRegistry;
      const npmVersion = readNpmVersion(npmCmd);
      const cliSupportsStage = supportsNpmStagedPublish(npmVersion);

      if (useStagedPublish && !opts.dryRun && !cliSupportsStage) {
        throw new Error(
          `[prepare-publish] Staged publishing (\`npm stage publish\`) requires npm >= 11.15.0 (found npm ${npmVersion || 'unknown'}). ` +
            'Upgrade npm (`npm install -g "npm@^11.15.0"`) or pass --no-stage for direct `npm publish`.'
        );
      }

      const authMode = token
        ? 'token'
        : process.env.ACTIONS_ID_TOKEN_REQUEST_URL && isOfficialNpmRegistry
          ? 'oidc-trusted-publisher'
          : 'npmrc-session';

      console.log(
        `[prepare-publish] ${useStagedPublish ? 'Staging' : 'Publishing'} ${packages.size} package(s) -> ${targetRegistry} ` +
          `(mode=${useStagedPublish ? 'npm stage publish (no 2FA)' : 'direct npm publish'}, tag="${opts.tag}", auth=${authMode}` +
          `${!useStagedPublish && otpCode ? ', otp=provided' : ''}${opts.dryRun ? ', dry-run' : ''})...`
      );

      if (useStagedPublish && opts.dryRun && !cliSupportsStage) {
        const previewArgs = buildNpmPublishArgs({
          tag: opts.tag,
          registry: opts.registry,
          provenance: opts.provenance,
          stage: true,
          dryRun: true,
          otp: otpCode,
          isOfficialNpmRegistry,
        });
        console.log(
          `  [dry-run] Local npm ${npmVersion || 'unknown'} < 11.15.0; previewing tarball check via \`npm publish --dry-run\` (CI runs \`npm ${previewArgs.join(' ')}\`).`
        );
      }

      let stagedCount = 0;
      let skippedCount = 0;
      withTempNpmrc({ registry: targetRegistry, token }, (env) => {
        for (const entry of packages.values()) {
          if (
            !opts.dryRun &&
            isPackageVersionPublished(entry.pkgJson.name, entry.pkgJson.version, targetRegistry, env)
          ) {
            console.log(
              `  [prepare-publish] Skipping ${entry.pkgJson.name}@${entry.pkgJson.version} (already published on ${targetRegistry}).`
            );
            skippedCount += 1;
            continue;
          }

          const runStageCmd = useStagedPublish && (!opts.dryRun || cliSupportsStage);
          const args = buildNpmPublishArgs({
            tag: opts.tag,
            registry: opts.registry,
            provenance: opts.provenance,
            stage: runStageCmd,
            dryRun: opts.dryRun,
            otp: otpCode,
            isOfficialNpmRegistry,
          });

          console.log(
            `  ${opts.dryRun ? '[dry-run] ' : ''}${useStagedPublish ? 'Staging' : 'Publishing'} ${entry.pkgJson.name}@${entry.pkgJson.version}...`
          );
          try {
            execFileSync(npmCmd, args, {
              cwd: entry.pkgDir,
              env,
              stdio: 'inherit',
            });
            stagedCount += 1;
          } catch (err) {
            if (entry.isAliasPackage && !opts.dryRun) {
              console.warn(
                `[prepare-publish] Warning: optional unscoped alias "${entry.pkgJson.name}" could not be published on ${targetRegistry} (${err instanceof Error ? err.message : String(err)}). ` +
                  `Scoped "${transformPackageName('@sea/create', normalizedScope || '@sea-fr')}" remains available via \`npm create ${normalizedScope || '@sea-fr'}@latest\`.`
              );
              continue;
            }
            if (isOfficialNpmRegistry) {
              console.error(
                '\n[prepare-publish] Troubleshooting hints for npm publish failure:\n' +
                  (authMode === 'oidc-trusted-publisher'
                    ? '  - If npm returned E401 (Unable to authenticate with OIDC):\n' +
                      '      1. Brand-new packages CANNOT be published for the first time via OIDC Trusted Publishing — set a valid Granular Access Token in `NPM_TOKEN` for the initial publish.\n' +
                      '      2. Once packages exist on npmjs.org, configure Trusted Publishers for repository `sea-fr/sea` and workflow `publish.yml` on each package.\n'
                    : '  - If npm returned E401 (Unable to authenticate / invalid token):\n' +
                      '      1. Ensure `NPM_TOKEN` is a valid, non-expired Granular Access Token (classic tokens are retired) with "Read and write" access to the `@sea-fr` org/packages.\n' +
                      '      2. Confirm the `@sea-fr` npm organization exists and your npm account is a member with publish rights.\n') +
                  (!useStagedPublish && !otpCode && token
                    ? '  - If npm returned EOTP (2FA required):\n' +
                      '      1. Use Staged Publishing (`--stage` with npm >= 11.15.0) so CI uploads without 2FA and you approve on npmjs.com, OR\n' +
                      '      2. Enable "Bypass two-factor authentication (2FA)" on your Granular Access Token.\n'
                    : '')
              );
            }
            throw err;
          }
        }
      });

      if (!opts.dryRun && stagedCount === 0 && skippedCount > 0 && !opts.allowExisting) {
        throw new Error(
          `[prepare-publish] All ${skippedCount} package(s) are already published at their current version(s) on ${targetRegistry}. ` +
            'Bump package versions before publishing (or pass --allow-existing to skip without failing).'
        );
      }

      if (useStagedPublish && !opts.dryRun) {
        const skipNote = skippedCount > 0 ? ` (${skippedCount} already-published skipped)` : '';
        console.log(
          `\n[prepare-publish] Staged ${stagedCount} package(s) in npm's staging queue${skipNote} (no 2FA needed during upload).\n` +
            '  Next step — review & approve with 2FA to publish live:\n' +
            '    - Web UI (recommended for monorepos): https://www.npmjs.com -> Profile -> Staged Packages (approve all as a batch with 1x 2FA)\n' +
            '    - CLI: `npm stage list` then `npm stage approve <stage-id>`\n'
        );
      } else {
        const skipNote = skippedCount > 0 ? ` (${stagedCount} published, ${skippedCount} already-published skipped)` : '';
        console.log(`[prepare-publish] Publish complete${skipNote}.`);
      }
    }

    return summaryRows;
  } finally {
    cleanup();
  }
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runPreparePublish(parseArgs(process.argv.slice(2)));
}
