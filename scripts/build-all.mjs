import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './link-workspaces.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(rootDir, '..');

const packageOrder = ['types', 'shared', 'server', 'reactivity', 'compiler', 'prettier-plugin', 'dom', 'icons', 'runtime', 'router', 'kit', 'interop', 'vite-plugin', 'cli', 'create', 'language-server', 'testing', 'devtools', 'motion', 'forms', 'i18n'];

for (const name of packageOrder) {
  const pkgDir = path.join(repoRoot, 'packages', name);
  if (!fs.existsSync(path.join(pkgDir, 'package.json'))) continue;
  execFileSync(process.execPath, [path.join(rootDir, 'build-package.mjs')], {
    cwd: pkgDir,
    stdio: 'inherit',
  });
}
