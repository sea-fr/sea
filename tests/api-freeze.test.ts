import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

interface SubpathFreezeSpec {
  readonly runtime: readonly string[];
  readonly dts: readonly string[];
  readonly tiers: {
    readonly public: readonly string[];
    readonly compilerAbi: readonly string[];
    readonly tooling: readonly string[];
  };
}

interface PackageFreezeSpec {
  readonly packageDir: string;
  readonly summary: string;
  readonly subpaths: Readonly<Record<string, SubpathFreezeSpec>>;
}

interface ApiFreezeManifest {
  readonly schemaVersion: number;
  readonly targetMajor: string;
  readonly preparedAtVersion: string;
  readonly policy: {
    readonly semver: string;
    readonly breakingChangesAllowedOnlyIn: string;
    readonly deprecationWindow: string;
  };
  readonly corePackages: Readonly<Record<string, PackageFreezeSpec>>;
}

const REPO_ROOT = process.cwd();
const FREEZE_MANIFEST_PATH = path.resolve(
  REPO_ROOT,
  'docs/architecture/api-freeze-1.0.json'
);

function readFreezeManifest(): ApiFreezeManifest {
  return JSON.parse(fs.readFileSync(FREEZE_MANIFEST_PATH, 'utf8')) as ApiFreezeManifest;
}

function extractDtsExportNames(dtsContent: string): string[] {
  const names = new Set<string>();
  for (const m of dtsContent.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const part of m[1]!.split(',')) {
      const clean = part.trim().replace(/^type\s+/, '');
      if (!clean) continue;
      const asMatch = /\bas\s+([A-Za-z0-9_$]+)/.exec(clean);
      names.add(asMatch ? asMatch[1]! : clean);
    }
  }
  for (const m of dtsContent.matchAll(
    /export\s+(?:declare\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/g
  )) {
    names.add(m[1]!);
  }
  if (/export\s+default\b/.test(dtsContent)) {
    names.add('default');
  }
  return Array.from(names).sort();
}

describe('Core Packages Public API Freeze (1.0.0 Contract)', () => {
  const manifest = readFreezeManifest();
  const expectedCorePackages = [
    '@sea/reactivity',
    '@sea/dom',
    '@sea/router',
    '@sea/kit',
    '@sea/forms',
    '@sea/i18n',
  ] as const;

  it('covers all 6 core packages with coherent versioning and module metadata', () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.targetMajor).toBe('1.0.0');
    expect(Object.keys(manifest.corePackages).sort()).toEqual(
      [...expectedCorePackages].sort()
    );

    const cliPkg = JSON.parse(
      fs.readFileSync(path.resolve(REPO_ROOT, 'packages/cli/package.json'), 'utf8')
    ) as { version: string };

    const versions = new Set<string>();
    for (const pkgName of expectedCorePackages) {
      const spec = manifest.corePackages[pkgName]!;
      const pkgJsonPath = path.resolve(REPO_ROOT, spec.packageDir, 'package.json');
      expect(fs.existsSync(pkgJsonPath)).toBe(true);

      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as {
        name: string;
        version: string;
        type: string;
        sideEffects: boolean;
        exports: Record<string, { types?: string; import?: string }>;
        dependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        engines?: { node?: string };
      };

      expect(pkgJson.name).toBe(pkgName);
      expect(pkgJson.type).toBe('module');
      expect(pkgJson.sideEffects).toBe(false);
      expect(pkgJson.engines?.node).toBe('>=20.0.0');
      versions.add(pkgJson.version);

      for (const depMap of [pkgJson.dependencies, pkgJson.peerDependencies]) {
        if (!depMap) continue;
        for (const [depName, depRange] of Object.entries(depMap)) {
          expect(depRange.startsWith('workspace:')).toBe(false);
          if (depName.startsWith('@sea/')) {
            expect(depRange).toBe(pkgJson.version);
          }
        }
      }

      expect(Object.keys(pkgJson.exports).sort()).toEqual(
        Object.keys(spec.subpaths).sort()
      );
    }

    expect(versions.size).toBe(1);
    expect(Array.from(versions)[0]).toBe(manifest.preparedAtVersion);
    expect(Array.from(versions)[0]).toBe(cliPkg.version);
  });

  for (const pkgName of expectedCorePackages) {
    describe(`${pkgName} frozen export surface`, () => {
      const spec = manifest.corePackages[pkgName]!;
      const pkgDir = path.resolve(REPO_ROOT, spec.packageDir);
      const pkgJson = JSON.parse(
        fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')
      ) as {
        exports: Record<string, { types: string; import: string }>;
      };

      for (const [subpath, subpathSpec] of Object.entries(spec.subpaths)) {
        it(`matches frozen runtime, .d.ts, and stability tiers for subpath "${subpath}"`, async () => {
          const targets = pkgJson.exports[subpath];
          expect(targets).toBeDefined();

          const mjsAbs = path.resolve(pkgDir, targets!.import);
          const dtsAbs = path.resolve(pkgDir, targets!.types);
          expect(fs.existsSync(mjsAbs)).toBe(true);
          expect(fs.existsSync(dtsAbs)).toBe(true);

          // 1. Runtime bundle exports must exactly match frozen manifest
          const mod = (await import(pathToFileURL(mjsAbs).href)) as Record<string, unknown>;
          const actualRuntime = Object.keys(mod).sort();
          const expectedRuntime = [...subpathSpec.runtime].sort();
          expect(actualRuntime).toEqual(expectedRuntime);

          // 2. TypeScript declaration exports must exactly match frozen manifest
          const dtsContent = fs.readFileSync(dtsAbs, 'utf8');
          const actualDts = extractDtsExportNames(dtsContent);
          const expectedDts = [...subpathSpec.dts].sort();
          expect(actualDts).toEqual(expectedDts);

          // Every runtime symbol must be typed in .d.ts
          for (const sym of actualRuntime) {
            expect(actualDts).toContain(sym);
          }

          // 3. Every runtime symbol must belong to exactly one stability tier
          const tierLists = [
            ...subpathSpec.tiers.public,
            ...subpathSpec.tiers.compilerAbi,
            ...subpathSpec.tiers.tooling,
          ];
          const tierSet = new Set(tierLists);
          expect(tierLists.length).toBe(tierSet.size);
          expect(Array.from(tierSet).sort()).toEqual(expectedRuntime);
        });
      }
    });
  }

  it('provides official 1.0.0 stability policy and migration documentation', () => {
    const stabilityPath = path.resolve(REPO_ROOT, 'docs/architecture/STABILITY.md');
    const migrationPath = path.resolve(REPO_ROOT, 'docs/guides/MIGRATION_1_0.md');
    expect(fs.existsSync(stabilityPath)).toBe(true);
    expect(fs.existsSync(migrationPath)).toBe(true);

    const stabilityDoc = fs.readFileSync(stabilityPath, 'utf8');
    const migrationDoc = fs.readFileSync(migrationPath, 'utf8');

    for (const pkgName of expectedCorePackages) {
      expect(stabilityDoc).toContain(pkgName);
      expect(migrationDoc).toContain(pkgName);
    }

    expect(migrationDoc).toContain('0.1.');
    expect(migrationDoc).toContain('1.0.0');
    expect(migrationDoc).toContain('@sea/kit/auth');
    expect(migrationDoc).toContain('@sea/kit/adapter-static');
    expect(migrationDoc).toContain('createForm');
    expect(migrationDoc).toContain('createI18n');
  });
});
