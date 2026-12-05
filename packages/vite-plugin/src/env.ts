import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from 'vite';

export const VIRTUAL_ENV_STATIC_PRIVATE = '@sea/env/static/private';
export const RESOLVED_ENV_STATIC_PRIVATE = '\0@sea/env/static/private';
export const VIRTUAL_ENV_STATIC_PUBLIC = '@sea/env/static/public';
export const RESOLVED_ENV_STATIC_PUBLIC = '\0@sea/env/static/public';
export const VIRTUAL_ENV_DYNAMIC_PRIVATE = '@sea/env/dynamic/private';
export const RESOLVED_ENV_DYNAMIC_PRIVATE = '\0@sea/env/dynamic/private';
export const VIRTUAL_ENV_DYNAMIC_PUBLIC = '@sea/env/dynamic/public';
export const RESOLVED_ENV_DYNAMIC_PUBLIC = '\0@sea/env/dynamic/public';

export const SCOPED_VIRTUAL_ENV_IDS: Readonly<Record<string, string>> = {
  [VIRTUAL_ENV_STATIC_PRIVATE]: RESOLVED_ENV_STATIC_PRIVATE,
  '@sea-fr/env/static/private': RESOLVED_ENV_STATIC_PRIVATE,
  [VIRTUAL_ENV_STATIC_PUBLIC]: RESOLVED_ENV_STATIC_PUBLIC,
  '@sea-fr/env/static/public': RESOLVED_ENV_STATIC_PUBLIC,
  [VIRTUAL_ENV_DYNAMIC_PRIVATE]: RESOLVED_ENV_DYNAMIC_PRIVATE,
  '@sea-fr/env/dynamic/private': RESOLVED_ENV_DYNAMIC_PRIVATE,
  [VIRTUAL_ENV_DYNAMIC_PUBLIC]: RESOLVED_ENV_DYNAMIC_PUBLIC,
  '@sea-fr/env/dynamic/public': RESOLVED_ENV_DYNAMIC_PUBLIC,
};

export function resolveVirtualEnvId(id: string): string | null {
  return SCOPED_VIRTUAL_ENV_IDS[id] ?? null;
}

export interface EnvModuleOptions {
  readonly publicPrefix?: string;
  readonly privatePrefix?: string;
  readonly envDir?: string;
}

const VALID_IDENT_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

export function collectClassifiedEnv(
  root: string,
  mode: string,
  opts: EnvModuleOptions = {}
): {
  publicEnv: Record<string, string>;
  privateEnv: Record<string, string>;
} {
  const envDir = opts.envDir ? path.resolve(root, opts.envDir) : root;
  const publicPrefix = opts.publicPrefix ?? 'PUBLIC_';
  const privatePrefix = opts.privatePrefix ?? '';

  const loaded = {
    ...process.env,
    ...loadEnv(mode, envDir, ''),
  };

  const publicEnv: Record<string, string> = {};
  const privateEnv: Record<string, string> = {};

  for (const [key, val] of Object.entries(loaded)) {
    if (typeof val !== 'string') continue;
    if (!VALID_IDENT_RE.test(key)) continue;

    if (
      key.startsWith(publicPrefix) ||
      (publicPrefix !== 'VITE_' && key.startsWith('SEA_PUBLIC_'))
    ) {
      publicEnv[key] = val;
    } else if (!privatePrefix || key.startsWith(privatePrefix)) {
      // Exclude explicit Vite internal public vars from static private unless requested
      if (!key.startsWith('VITE_PUBLIC_')) {
        privateEnv[key] = val;
      }
    }
  }

  return { publicEnv, privateEnv };
}

export function generateStaticEnvModule(vars: Record<string, string>): string {
  const entries = Object.entries(vars).sort(([a], [b]) => a.localeCompare(b));
  const lines = ['// Auto-generated static env module by @sea/vite-plugin'];
  for (const [key, val] of entries) {
    lines.push(`export const ${key} = ${JSON.stringify(val)};`);
  }
  return lines.join('\n') + '\n';
}

export function generateDynamicEnvModule(
  isPublic: boolean,
  publicPrefix = 'PUBLIC_'
): string {
  if (isPublic) {
    return [
      `// Auto-generated dynamic public env module by @sea/vite-plugin`,
      `const getRuntimeEnv = () => {`,
      `  const base = (typeof globalThis !== 'undefined' && globalThis.__SEA_DYNAMIC_ENV__) || {};`,
      `  const proc = (typeof process !== 'undefined' && process.env) || {};`,
      `  const merged = { ...proc, ...base };`,
      `  const out = {};`,
      `  for (const [k, v] of Object.entries(merged)) {`,
      `    if ((k.startsWith(${JSON.stringify(publicPrefix)}) || k.startsWith('SEA_PUBLIC_')) && typeof v === 'string') {`,
      `      out[k] = v;`,
      `    }`,
      `  }`,
      `  return out;`,
      `};`,
      `export const env = new Proxy({}, {`,
      `  get(_t, prop) { return typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined; },`,
      `  has(_t, prop) { return typeof prop === 'string' && prop in getRuntimeEnv(); },`,
      `  ownKeys() { return Reflect.ownKeys(getRuntimeEnv()); },`,
      `  getOwnPropertyDescriptor(_t, prop) {`,
      `    const val = typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined;`,
      `    return val !== undefined ? { enumerable: true, configurable: true, value: val } : undefined;`,
      `  }`,
      `});`,
    ].join('\n') + '\n';
  }

  return [
    `// Auto-generated dynamic private env module by @sea/vite-plugin`,
    `const getRuntimeEnv = () => {`,
    `  const base = (typeof globalThis !== 'undefined' && globalThis.__SEA_DYNAMIC_ENV__) || {};`,
    `  const proc = (typeof process !== 'undefined' && process.env) || {};`,
    `  return { ...proc, ...base };`,
    `};`,
    `export const env = new Proxy({}, {`,
    `  get(_t, prop) { return typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined; },`,
    `  has(_t, prop) { return typeof prop === 'string' && prop in getRuntimeEnv(); },`,
    `  ownKeys() { return Reflect.ownKeys(getRuntimeEnv()); },`,
    `  getOwnPropertyDescriptor(_t, prop) {`,
    `    const val = typeof prop === 'string' ? getRuntimeEnv()[prop] : undefined;`,
    `    return val !== undefined ? { enumerable: true, configurable: true, value: val } : undefined;`,
    `  }`,
    `});`,
  ].join('\n') + '\n';
}

export function generateEnvDts(
  publicEnv: Record<string, string>,
  privateEnv: Record<string, string>
): string {
  const pubKeys = Object.keys(publicEnv).sort();
  const privKeys = Object.keys(privateEnv).sort();

  const lines: string[] = [`// Auto-generated environment declarations by @sea/vite-plugin`];

  for (const envScope of ['@sea', '@sea-fr'] as const) {
    lines.push(
      `declare module '${envScope}/env/static/public' {`,
      ...pubKeys.map((k) => `  export const ${k}: string;`),
      `}`,
      ``,
      `declare module '${envScope}/env/static/private' {`,
      ...privKeys.map((k) => `  export const ${k}: string;`),
      `}`,
      ``,
      `declare module '${envScope}/env/dynamic/public' {`,
      `  export const env: {`,
      ...pubKeys.map((k) => `    readonly ${k}?: string;`),
      `    readonly [key: \`PUBLIC_\${string}\`]: string | undefined;`,
      `    readonly [key: \`SEA_PUBLIC_\${string}\`]: string | undefined;`,
      `  };`,
      `}`,
      ``,
      `declare module '${envScope}/env/dynamic/private' {`,
      `  export const env: {`,
      ...privKeys.map((k) => `    readonly ${k}?: string;`),
      `    readonly [key: string]: string | undefined;`,
      `  };`,
      `}`,
      ``
    );
  }

  return lines.join('\n');
}

export function writeEnvTypesIfChanged(projectRoot: string, dtsContent: string): void {
  const targetPath = path.resolve(projectRoot, '.sea', 'env.d.ts');
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (fs.existsSync(targetPath) && fs.readFileSync(targetPath, 'utf8') === dtsContent) {
    return;
  }
  fs.writeFileSync(targetPath, dtsContent, 'utf8');
}
