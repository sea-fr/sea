import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyChangesetVersion } from './changeset.mjs';
import { runPreparePublish, withTempNpmrc } from './prepare-publish.mjs';

export const DEFAULT_NPM_SCOPE = '@sea-fr';

export function formatUtcTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}`
  );
}

export function parseNpmArgs(argv) {
  let mode = 'staging';
  let tag = '';
  let registry = '';
  let scope = process.env.NPM_SCOPE || DEFAULT_NPM_SCOPE;
  let prerelease = '';
  let dryRun = false;
  let skipBuild = false;
  let provenance = false;
  let fromChangeset = false;
  let allowExisting = false;
  let otp = process.env.NPM_OTP || process.env.npm_config_otp || '';
  let otpFromCli = false;
  let stageFlag;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--staging') mode = 'staging';
    else if (arg === '--prod' || arg === '--production') mode = 'prod';
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--provenance') provenance = true;
    else if (arg === '--from-changeset') fromChangeset = true;
    else if (arg === '--allow-existing' || arg === '--skip-published') allowExisting = true;
    else if (arg === '--stage' || arg === '--staged') stageFlag = true;
    else if (arg === '--no-stage' || arg === '--no-staged') stageFlag = false;
    else if (arg === '--tag' && argv[i + 1]) tag = argv[++i];
    else if (arg.startsWith('--tag=')) tag = arg.slice('--tag='.length);
    else if (arg === '--registry' && argv[i + 1]) registry = argv[++i];
    else if (arg.startsWith('--registry=')) registry = arg.slice('--registry='.length);
    else if (arg === '--scope' && argv[i + 1]) scope = argv[++i];
    else if (arg.startsWith('--scope=')) scope = arg.slice('--scope='.length);
    else if (arg === '--otp' && argv[i + 1]) {
      otp = argv[++i];
      otpFromCli = true;
    } else if (arg.startsWith('--otp=')) {
      otp = arg.slice('--otp='.length);
      otpFromCli = true;
    } else if (arg === '--prerelease') {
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

  const isStaging = mode === 'staging';
  const resolvedRegistry =
    registry ||
    (isStaging
      ? process.env.NPM_STAGING_REGISTRY || process.env.NPM_REGISTRY || 'https://registry.npmjs.org'
      : 'https://registry.npmjs.org');
  const resolvedTag = tag || (isStaging ? process.env.NPM_STAGING_TAG || 'staging' : 'latest');

  if (mode === 'prod' && resolvedTag === 'staging') {
    throw new Error('Refusing --prod publish with tag "staging". Specify --tag latest.');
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
    mode,
    isStaging,
    stage,
    tag: resolvedTag,
    registry: resolvedRegistry,
    scope: scope === 'canonical' || scope === '@sea' ? '' : scope,
    prerelease,
    dryRun,
    skipBuild,
    fromChangeset,
    allowExisting,
    provenance: provenance || (!isStaging && process.env.GITHUB_ACTIONS === 'true'),
    otp: trimmedOtp,
  };
}

function hasNpmSession(registry, token) {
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

export function publishToNpm(rawOpts = {}) {
  const envStaged = process.env.NPM_STAGED_PUBLISH;
  const opts = {
    mode: 'staging',
    isStaging: true,
    stage: envStaged !== undefined && envStaged !== '' ? envStaged !== 'false' : true,
    tag: process.env.NPM_STAGING_TAG || 'staging',
    registry: process.env.NPM_STAGING_REGISTRY || process.env.NPM_REGISTRY || 'https://registry.npmjs.org',
    scope: process.env.NPM_SCOPE || DEFAULT_NPM_SCOPE,
    prerelease: '',
    dryRun: false,
    skipBuild: false,
    fromChangeset: false,
    allowExisting: false,
    provenance: false,
    otp: process.env.NPM_OTP || process.env.npm_config_otp || '',
    ...rawOpts,
  };

  if (opts.fromChangeset) {
    applyChangesetVersion({
      snapshot: opts.isStaging && opts.prerelease ? opts.prerelease : '',
      dryRun: opts.dryRun,
    });
  }

  const token = String(process.env.NPM_TOKEN || process.env.NODE_AUTH_TOKEN || '').trim();

  console.log(
    `[publish-npm] Target mode=${opts.mode} | scope=${opts.scope || '@sea'} | registry=${opts.registry} | tag=${opts.tag}` +
      ` | publish=${opts.stage ? 'staged (no 2FA)' : 'direct'}` +
      `${opts.prerelease ? ` | prerelease=${opts.prerelease}` : ''}${opts.dryRun ? ' | dry-run' : ''}`
  );

  if (!opts.dryRun && !hasNpmSession(opts.registry, token)) {
    throw new Error(
      `Missing npm credentials for ${opts.registry}. Configure npm Trusted Publishing (OIDC) or set NPM_TOKEN (staged publish works without Bypass 2FA), or pass --dry-run.`
    );
  }

  return runPreparePublish({
    pack: false,
    publish: true,
    dryRun: opts.dryRun,
    skipBuild: opts.skipBuild,
    provenance: opts.provenance,
    allowExisting: opts.allowExisting,
    stage: opts.stage,
    tag: opts.tag,
    registry: opts.registry,
    scope: opts.scope,
    prerelease: opts.prerelease,
    outDir: '.release-artifacts',
    token,
    otp: opts.otp,
  });
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  publishToNpm(parseNpmArgs(process.argv.slice(2)));
}
