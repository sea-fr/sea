import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import esbuild from 'esbuild';

const pkgDir = process.cwd();
const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
const distDir = path.join(pkgDir, 'dist');
const entryFile = path.join(pkgDir, 'src/index.ts');

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

const external = [
  ...Object.keys(pkgJson.dependencies ?? {}),
  ...Object.keys(pkgJson.peerDependencies ?? {}),
  ...Object.keys(pkgJson.optionalDependencies ?? {}),
  ...(Array.isArray(pkgJson.seaExternals) ? pkgJson.seaExternals : []),
];
const platform = pkgJson.seaPlatform === 'node' ? 'node' : 'neutral';

await esbuild.build({
  entryPoints: [entryFile],
  outfile: path.join(distDir, 'index.mjs'),
  bundle: true,
  format: 'esm',
  platform,
  target: 'es2022',
  sourcemap: true,
  treeShaking: true,
  external,
  mainFields: ['module', 'main'],
});

const subpaths = Array.isArray(pkgJson.seaSubpaths) ? pkgJson.seaSubpaths : [];
for (const sub of subpaths) {
  const subName = typeof sub === 'string' ? sub : sub.name;
  const subPlatform = typeof sub === 'object' && sub.platform ? sub.platform : platform;
  const subEntry = path.join(pkgDir, 'src', `${subName}.ts`);
  if (!fs.existsSync(subEntry)) continue;
  await esbuild.build({
    entryPoints: [subEntry],
    outfile: path.join(distDir, `${subName}.mjs`),
    bundle: true,
    format: 'esm',
    platform: subPlatform,
    target: 'es2022',
    sourcemap: true,
    treeShaking: true,
    external,
    mainFields: ['module', 'main'],
  });
}

const binEntry = path.join(pkgDir, 'src/bin.ts');
if (fs.existsSync(binEntry)) {
  const binOut = path.join(distDir, 'bin.mjs');
  await esbuild.build({
    entryPoints: [binEntry],
    outfile: binOut,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    sourcemap: true,
    treeShaking: true,
    external,
    banner: { js: '#!/usr/bin/env node' },
    mainFields: ['module', 'main'],
  });
  fs.chmodSync(binOut, 0o755);
}

// Emit minified bundle to measure real production footprint
const minResult = await esbuild.build({
  entryPoints: [entryFile],
  bundle: true,
  write: false,
  format: 'esm',
  platform,
  target: 'es2022',
  minify: true,
  treeShaking: true,
  external,
  mainFields: ['module', 'main'],
});

const minBytes = minResult.outputFiles[0].contents;
const gzipBytes = zlib.gzipSync(minBytes);

// Emit TypeScript declarations via tsc 7
const rootDir = path.resolve(pkgDir, '../..');
const tscBin = path.join(rootDir, 'node_modules/typescript/bin/tsc');
const tsconfigBuild = path.join(pkgDir, 'tsconfig.build.json');

execFileSync(process.execPath, [tscBin, '-p', tsconfigBuild], {
  cwd: pkgDir,
  stdio: 'inherit',
});

// Copy any hand-authored ambient .d.ts files from src/ to dist/
const srcDir = path.join(pkgDir, 'src');
for (const entry of fs.readdirSync(srcDir)) {
  if (entry.endsWith('.d.ts')) {
    fs.copyFileSync(path.join(srcDir, entry), path.join(distDir, entry));
  }
}

// Keep package-level LICENSE synchronized with root LICENSE for npm tarballs
const rootLicense = path.join(rootDir, 'LICENSE');
if (fs.existsSync(rootLicense)) {
  fs.copyFileSync(rootLicense, path.join(pkgDir, 'LICENSE'));
}

console.log(
  `Built ${pkgJson.name}@${pkgJson.version}: ${(minBytes.length / 1024).toFixed(2)} KB min (${(gzipBytes.length / 1024).toFixed(2)} KB gzip)`
);
