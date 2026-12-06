import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildVscodeExtension,
  DEFAULT_OUT_DIR,
  DEFAULT_PUBLISHER,
} from './build-vscode-extension.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');

export function parseVscodePublishArgs(argv) {
  let marketplace = false;
  let ovsx = false;
  let skipBuild = false;
  let dryRun = false;
  let preRelease = false;
  let vsixPath = '';
  let outDir = DEFAULT_OUT_DIR;
  let publisher = DEFAULT_PUBLISHER;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--marketplace') marketplace = true;
    else if (arg === '--ovsx') ovsx = true;
    else if (arg === '--all') {
      marketplace = true;
      ovsx = true;
    } else if (arg === '--skip-build') skipBuild = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--pre-release') preRelease = true;
    else if (arg === '--vsix' && argv[i + 1]) vsixPath = argv[++i];
    else if (arg.startsWith('--vsix=')) vsixPath = arg.slice('--vsix='.length);
    else if (arg === '--out-dir' && argv[i + 1]) outDir = argv[++i];
    else if (arg.startsWith('--out-dir=')) outDir = arg.slice('--out-dir='.length);
    else if (arg === '--publisher' && argv[i + 1]) publisher = argv[++i];
    else if (arg.startsWith('--publisher=')) publisher = arg.slice('--publisher='.length);
  }

  // Default to both VS Code Marketplace & Open VSX when neither target flag is passed
  if (!marketplace && !ovsx) {
    marketplace = true;
    ovsx = true;
  }

  return {
    marketplace,
    ovsx,
    skipBuild,
    dryRun,
    preRelease,
    vsixPath,
    outDir,
    publisher,
  };
}

function resolveCliExecutable(localBinName, npxPkg) {
  const localBin = path.join(
    repoRoot,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? `${localBinName}.cmd` : localBinName
  );
  if (fs.existsSync(localBin)) {
    return { cmd: localBin, prefixArgs: [] };
  }
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return { cmd: npxCmd, prefixArgs: ['--yes', npxPkg] };
}

export async function publishVscodeExtension(rawOpts = {}) {
  const opts = {
    marketplace: true,
    ovsx: true,
    skipBuild: false,
    dryRun: false,
    preRelease: false,
    vsixPath: '',
    outDir: DEFAULT_OUT_DIR,
    publisher: DEFAULT_PUBLISHER,
    ...rawOpts,
  };

  let targetVsix = opts.vsixPath ? path.resolve(repoRoot, opts.vsixPath) : '';
  let extensionId = `${opts.publisher}.sea-vscode`;
  let version = '0.1.1';

  if (!opts.skipBuild || !targetVsix) {
    const built = await buildVscodeExtension({
      outDir: opts.outDir,
      outFile: targetVsix,
      publisher: opts.publisher,
      preRelease: opts.preRelease,
    });
    targetVsix = built.vsixPath;
    extensionId = built.extensionId;
    version = built.version;
  }

  if (!targetVsix || !fs.existsSync(targetVsix)) {
    throw new Error(`VSIX package not found at: ${targetVsix || '(unspecified)'}`);
  }

  const results = [];

  if (opts.marketplace) {
    const token = process.env.VSCE_PAT || '';
    const { cmd, prefixArgs } = resolveCliExecutable('vsce', '@vscode/vsce');
    const args = [...prefixArgs, 'publish', '--packagePath', targetVsix];
    if (opts.preRelease) args.push('--pre-release');

    if (opts.dryRun) {
      console.log(
        `[publish-vscode] [dry-run] Would publish ${extensionId}@${version} to VS Code Marketplace via: ${cmd} ${args.join(' ')}`
      );
      results.push({ registry: 'vscode-marketplace', status: 'dry-run', extensionId, vsixPath: targetVsix });
    } else {
      if (!token) {
        throw new Error(
          `Missing VSCE_PAT environment variable to publish ${extensionId} to Visual Studio Code Marketplace. Pass --dry-run to preview.`
        );
      }
      console.log(`[publish-vscode] Publishing ${extensionId}@${version} to Visual Studio Code Marketplace...`);
      execFileSync(cmd, args, {
        cwd: repoRoot,
        env: { ...process.env, VSCE_PAT: token },
        stdio: 'inherit',
      });
      results.push({ registry: 'vscode-marketplace', status: 'published', extensionId, vsixPath: targetVsix });
    }
  }

  if (opts.ovsx) {
    const token = process.env.OVSX_PAT || '';
    const { cmd, prefixArgs } = resolveCliExecutable('ovsx', 'ovsx');
    const args = [...prefixArgs, 'publish', targetVsix];
    if (opts.preRelease) args.push('--pre-release');

    if (opts.dryRun) {
      console.log(
        `[publish-vscode] [dry-run] Would publish ${extensionId}@${version} to Open VSX Registry via: ${cmd} ${args.join(' ')}`
      );
      results.push({ registry: 'open-vsx', status: 'dry-run', extensionId, vsixPath: targetVsix });
    } else {
      if (!token) {
        throw new Error(
          `Missing OVSX_PAT environment variable to publish ${extensionId} to Open VSX Registry. Pass --dry-run to preview.`
        );
      }
      console.log(`[publish-vscode] Publishing ${extensionId}@${version} to Open VSX Registry...`);
      execFileSync(cmd, args, {
        cwd: repoRoot,
        env: { ...process.env, OVSX_PAT: token },
        stdio: 'inherit',
      });
      results.push({ registry: 'open-vsx', status: 'published', extensionId, vsixPath: targetVsix });
    }
  }

  return {
    extensionId,
    version,
    vsixPath: targetVsix,
    results,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await publishVscodeExtension(parseVscodePublishArgs(process.argv.slice(2)));
}
