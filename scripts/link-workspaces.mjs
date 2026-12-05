import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packagesDir = path.join(rootDir, 'packages');
const scopeDir = path.join(rootDir, 'node_modules', '@sea');

fs.mkdirSync(scopeDir, { recursive: true });

for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const pkgPath = path.join(packagesDir, entry.name);
  const pkgJsonPath = path.join(pkgPath, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) continue;

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  if (typeof pkgJson.name !== 'string' || pkgJson.name.length === 0) continue;

  let linkPath;
  if (pkgJson.name.startsWith('@')) {
    const [scope, shortName] = pkgJson.name.split('/');
    if (!scope || !shortName) continue;
    const pkgScopeDir = path.join(rootDir, 'node_modules', scope);
    fs.mkdirSync(pkgScopeDir, { recursive: true });
    linkPath = path.join(pkgScopeDir, shortName);
  } else {
    linkPath = path.join(rootDir, 'node_modules', pkgJson.name);
  }

  try {
    const stat = fs.lstatSync(linkPath);
    if (stat.isSymbolicLink() || stat.isDirectory()) {
      fs.rmSync(linkPath, { recursive: true, force: true });
    }
  } catch {
    // link does not exist yet
  }

  fs.symlinkSync(pkgPath, linkPath, 'dir');
}
