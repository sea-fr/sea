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

const emitSourcemaps = process.env.SEA_PACKAGE_SOURCEMAPS === '1';

const external = [
  ...Object.keys(pkgJson.dependencies ?? {}),
  ...Object.keys(pkgJson.peerDependencies ?? {}),
  ...Object.keys(pkgJson.optionalDependencies ?? {}),
  ...(Array.isArray(pkgJson.seaExternals) ? pkgJson.seaExternals : []),
];
const defaultPlatform = pkgJson.seaPlatform === 'node' ? 'node' : 'neutral';

const entriesByPlatform = new Map([
  ['neutral', {}],
  ['node', {}],
]);

entriesByPlatform.get(defaultPlatform)[`index`] = entryFile;

const subpaths = Array.isArray(pkgJson.seaSubpaths) ? pkgJson.seaSubpaths : [];
for (const sub of subpaths) {
  const subName = typeof sub === 'string' ? sub : sub.name;
  const subPlatform =
    typeof sub === 'object' && sub.platform === 'node'
      ? 'node'
      : typeof sub === 'object' && sub.platform === 'neutral'
        ? 'neutral'
        : defaultPlatform;
  const subEntry = path.join(pkgDir, 'src', `${subName}.ts`);
  if (!fs.existsSync(subEntry)) continue;
  entriesByPlatform.get(subPlatform)[subName] = subEntry;
}

for (const [groupPlatform, entryPoints] of entriesByPlatform.entries()) {
  const names = Object.keys(entryPoints);
  if (names.length === 0) continue;

  if (names.length === 1) {
    const singleName = names[0];
    await esbuild.build({
      entryPoints: [entryPoints[singleName]],
      outfile: path.join(distDir, `${singleName}.mjs`),
      bundle: true,
      format: 'esm',
      platform: groupPlatform,
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      sourcemap: emitSourcemaps,
      treeShaking: true,
      external,
      mainFields: ['module', 'main'],
    });
  } else {
    await esbuild.build({
      entryPoints,
      outdir: distDir,
      bundle: true,
      splitting: true,
      format: 'esm',
      platform: groupPlatform,
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      sourcemap: emitSourcemaps,
      treeShaking: true,
      entryNames: '[name]',
      chunkNames: 'chunks/[name]-[hash]',
      outExtension: { '.js': '.mjs' },
      external,
      mainFields: ['module', 'main'],
    });
  }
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
    minify: true,
    legalComments: 'none',
    sourcemap: emitSourcemaps,
    treeShaking: true,
    external,
    banner: { js: '#!/usr/bin/env node' },
    mainFields: ['module', 'main'],
  });
  fs.chmodSync(binOut, 0o755);
}

const indexOutBytes = fs.readFileSync(path.join(distDir, 'index.mjs'));
const gzipBytes = zlib.gzipSync(indexOutBytes);

// Emit TypeScript declarations via tsc 7 (omit declarationMap & sourceMap for lean npm tarballs unless opted in)
const rootDir = path.resolve(pkgDir, '../..');
const tscBin = path.join(rootDir, 'node_modules/typescript/bin/tsc');
const tsconfigBuild = path.join(pkgDir, 'tsconfig.build.json');
const tscArgs = [tscBin, '-p', tsconfigBuild];
if (!emitSourcemaps) {
  tscArgs.push('--declarationMap', 'false', '--sourceMap', 'false');
}

execFileSync(process.execPath, tscArgs, {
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
  `Built ${pkgJson.name}@${pkgJson.version}: ${(indexOutBytes.length / 1024).toFixed(2)} KB min (${(gzipBytes.length / 1024).toFixed(2)} KB gzip)`
);
