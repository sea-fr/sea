import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const requiredOutputs = [
  path.join(rootDir, 'node_modules/@sea/shared/package.json'),
  path.join(rootDir, 'packages/shared/dist/index.mjs'),
  path.join(rootDir, 'packages/compiler/dist/index.mjs'),
  path.join(rootDir, 'packages/reactivity/dist/index.mjs'),
  path.join(rootDir, 'packages/dom/dist/index.mjs'),
  path.join(rootDir, 'packages/runtime/dist/index.mjs'),
  path.join(rootDir, 'packages/router/dist/index.mjs'),
  path.join(rootDir, 'packages/router/dist/discovery.mjs'),
  path.join(rootDir, 'packages/router/dist/server.mjs'),
  path.join(rootDir, 'packages/vite-plugin/dist/index.mjs'),
  path.join(rootDir, 'packages/motion/dist/index.mjs'),
  path.join(rootDir, 'packages/forms/dist/index.mjs'),
  path.join(rootDir, 'packages/i18n/dist/index.mjs'),
];

const missing = requiredOutputs.some((p) => !fs.existsSync(p));
const devtoolsLink = path.join(rootDir, 'node_modules/@sea-fr/devtools');
const motionLink = path.join(rootDir, 'node_modules/@sea-fr/motion');
let devtoolsLinked = false;
let motionLinked = false;
try {
  devtoolsLinked = fs.lstatSync(devtoolsLink).isSymbolicLink();
  motionLinked = fs.lstatSync(motionLink).isSymbolicLink();
} catch {
  devtoolsLinked = false;
  motionLinked = false;
}

if (missing || !devtoolsLinked || !motionLinked) {
  execFileSync(process.execPath, [path.join(rootDir, 'scripts/build-all.mjs')], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}
