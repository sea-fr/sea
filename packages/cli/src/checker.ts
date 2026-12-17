import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { compile, generateTypecheckModule, type TypecheckModule } from '@sea/compiler';
import {
  discoverRoutes,
  generatePerRouteTypes,
  generateRouteTypes,
} from '@sea/router/discovery';
import { formatDiagnostic, type CompilerDiagnostic } from '@sea/shared';

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.git', '.sea']);

export interface CheckReport {
  filesChecked: number;
  errors: number;
  warnings: number;
  diagnostics: CompilerDiagnostic[];
  formatted: string[];
  tscOk: boolean;
  tscOutput?: string;
  emittedDir?: string;
  emittedFiles?: string[];
}

export interface GeneratedTypecheckEntry {
  readonly file: string;
  readonly tsPath: string;
  readonly dtsPath: string;
  readonly module: TypecheckModule;
}

export interface GenerateTypecheckReport {
  readonly rootDir: string;
  readonly outDir: string;
  readonly tsconfigPath: string;
  readonly entries: GeneratedTypecheckEntry[];
  readonly emittedFiles: string[];
}

export function findSeaFiles(rootDir: string): string[] {
  const results: string[] = [];

  function walk(dir: string): void {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) {
          walk(path.join(dir, entry.name));
        }
      } else if (entry.isFile() && entry.name.endsWith('.sea')) {
        results.push(path.join(dir, entry.name));
      }
    }
  }

  walk(path.resolve(rootDir));
  return results.sort();
}

function buildTypecheckTsconfig(absRoot: string, outDir: string): Record<string, unknown> {
  const hasRootTsconfig = fs.existsSync(path.join(absRoot, 'tsconfig.json'));
  const relToRoot = path.relative(outDir, absRoot).replace(/\\/g, '/') || '.';
  const relRootTsconfig = `${relToRoot}/tsconfig.json`;
  const relSeaTypesDir = `${relToRoot}/.sea/types`;

  return hasRootTsconfig
    ? {
        extends: relRootTsconfig,
        compilerOptions: {
          allowArbitraryExtensions: true,
          rootDirs: [relToRoot, relSeaTypesDir, '.'],
          noEmit: true,
        },
        include: [
          `${relToRoot}/src/**/*.ts`,
          `${relToRoot}/src/**/*.d.ts`,
          `${relToRoot}/.sea/*.d.ts`,
          `${relSeaTypesDir}/**/*.d.ts`,
          './**/*.sea.ts',
          './**/*.d.sea.ts',
        ],
      }
    : {
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          allowArbitraryExtensions: true,
          noEmit: true,
          rootDirs: [relToRoot, relSeaTypesDir, '.'],
        },
        include: [
          `${relToRoot}/.sea/*.d.ts`,
          `${relSeaTypesDir}/**/*.d.ts`,
          './**/*.sea.ts',
          './**/*.d.sea.ts',
        ],
      };
}

function syncRouteTypesForCheck(absRoot: string): void {
  const pagesDir = path.join(absRoot, 'src', 'pages');
  if (!fs.existsSync(pagesDir)) return;
  const paramsDir = path.join(absRoot, 'src', 'params');
  const discovered = discoverRoutes({
    root: absRoot,
    pagesDir: 'src/pages',
    paramsDir: fs.existsSync(paramsDir) ? 'src/params' : undefined,
  });
  const writeIfChanged = (targetPath: string, content: string): void => {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    if (fs.existsSync(targetPath) && fs.readFileSync(targetPath, 'utf8') === content) return;
    fs.writeFileSync(targetPath, content, 'utf8');
  };
  writeIfChanged(path.join(absRoot, '.sea', 'routes.d.ts'), generateRouteTypes(discovered));
  const perRoute = generatePerRouteTypes(discovered, { projectRoot: absRoot });
  for (const [relOut, code] of Object.entries(perRoute)) {
    writeIfChanged(path.join(absRoot, relOut), code);
  }
}

export function generateProjectTypecheckModules(
  rootDir: string,
  options: { outDir?: string; emitFiles?: boolean } = {}
): GenerateTypecheckReport {
  const absRoot = path.resolve(rootDir);
  const outDir = path.resolve(options.outDir ?? path.join(absRoot, '.sea', 'typecheck'));
  const emitFiles = options.emitFiles !== false;
  const files = findSeaFiles(absRoot);
  const entries: GeneratedTypecheckEntry[] = [];
  const emittedFiles: string[] = [];

  if (emitFiles) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  for (const filePath of files) {
    const source = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(absRoot, filePath);
    const mod = generateTypecheckModule(source, relPath);

    const outTsPath = path.join(outDir, `${relPath}.ts`);
    const outDtsPath = path.join(outDir, `${relPath.replace(/\.sea$/, '')}.d.sea.ts`);

    if (emitFiles) {
      fs.mkdirSync(path.dirname(outTsPath), { recursive: true });
      fs.writeFileSync(outTsPath, mod.code, 'utf8');
      fs.writeFileSync(outDtsPath, mod.dtsCode, 'utf8');
      emittedFiles.push(outTsPath, outDtsPath);
    }

    entries.push({
      file: relPath,
      tsPath: outTsPath,
      dtsPath: outDtsPath,
      module: mod,
    });
  }

  const tsconfigPath = path.join(outDir, 'tsconfig.json');
  if (emitFiles) {
    const tsconfigData = buildTypecheckTsconfig(absRoot, outDir);
    fs.writeFileSync(tsconfigPath, JSON.stringify(tsconfigData, null, 2), 'utf8');
    emittedFiles.push(tsconfigPath);
  }

  return {
    rootDir: absRoot,
    outDir,
    tsconfigPath,
    entries,
    emittedFiles,
  };
}

function resolveTscBinary(absRoot: string): string {
  const localTsc = path.join(absRoot, 'node_modules/typescript/bin/tsc');
  if (fs.existsSync(localTsc)) return localTsc;

  const rootTsc = path.resolve('node_modules/typescript/bin/tsc');
  if (fs.existsSync(rootTsc)) return rootTsc;

  try {
    const req = createRequire(path.join(absRoot, 'package.json'));
    const resolved = req.resolve('typescript/bin/tsc');
    if (fs.existsSync(resolved)) return resolved;
  } catch {
    // fallback to PATH
  }

  return 'tsc';
}

export function checkProject(
  rootDir: string,
  options: { strict?: boolean; tsc?: boolean; emitTypecheck?: boolean } = {}
): CheckReport {
  const absRoot = path.resolve(rootDir);
  const files = findSeaFiles(absRoot);
  const diagnostics: CompilerDiagnostic[] = [];
  const formatted: string[] = [];
  let errors = 0;
  let warnings = 0;

  for (const filePath of files) {
    const source = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(absRoot, filePath);
    const result = compile(source, { filename: relPath, sourceMaps: false });

    for (const diag of result.diagnostics) {
      diagnostics.push(diag);
      formatted.push(formatDiagnostic(diag, source));
      if (diag.severity === 'error') {
        errors++;
      } else {
        warnings++;
        if (options.strict) errors++;
      }
    }
  }

  let tscOk = true;
  let tscOutput: string | undefined;
  let emittedDir: string | undefined;
  let emittedFiles: string[] | undefined;

  if (options.tsc || options.emitTypecheck) {
    syncRouteTypesForCheck(absRoot);
    const typecheckDir = path.join(absRoot, '.sea', 'typecheck');
    const generated = generateProjectTypecheckModules(absRoot, {
      outDir: typecheckDir,
      emitFiles: true,
    });
    if (options.emitTypecheck) {
      emittedDir = generated.outDir;
      emittedFiles = generated.emittedFiles;
    }

    if (options.tsc) {
      const remappers = new Map<string, (l: number, c: number) => { line: number; column: number }>();
      for (const entry of generated.entries) {
        const key = path.normalize(entry.file);
        remappers.set(`${key}.ts`, entry.module.remapPosition);
        remappers.set(path.normalize(entry.tsPath), entry.module.remapPosition);
      }

      const tscBin = resolveTscBinary(absRoot);

      try {
        execFileSync(
          tscBin === 'tsc' ? 'tsc' : process.execPath,
          tscBin === 'tsc'
            ? ['-p', generated.tsconfigPath, '--noEmit']
            : [tscBin, '-p', generated.tsconfigPath, '--noEmit'],
          { cwd: absRoot, encoding: 'utf8', stdio: 'pipe' }
        );
      } catch (err) {
        tscOk = false;
        const e = err as { code?: string; stdout?: string; stderr?: string; message?: string };
        if (e.code === 'ENOENT') {
          const msg =
            'TypeScript compiler (tsc) was not found. Install `typescript` or pass --no-tsc.';
          tscOutput = msg;
          formatted.push(msg);
          errors++;
        } else {
          const rawOutput = (e.stdout || e.stderr || e.message || '').trim();
          const remappedLines: string[] = [];
          const tscErrorRe = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s*(TS\d+):\s*(.+)$/;

          for (const rawLine of rawOutput.split('\n')) {
            const match = tscErrorRe.exec(rawLine);
            if (match) {
              const [, rawFile, lineStr, colStr, severity, code, message] = match;
              const genLine = Number(lineStr);
              const genCol = Number(colStr);
              const normPath = path.normalize(rawFile!);

              let matchedRemapper:
                | ((l: number, c: number) => { line: number; column: number })
                | undefined;
              let matchedSeaFile: string | undefined;

              for (const [key, remap] of remappers) {
                if (normPath.endsWith(key) || normPath.includes(key)) {
                  matchedRemapper = remap;
                  matchedSeaFile = key
                    .replace(/\.sea\.ts$/, '.sea')
                    .replace(/^.*\.sea\/typecheck\//, '');
                  break;
                }
              }

              if (matchedRemapper && matchedSeaFile) {
                const pos = matchedRemapper(genLine, genCol);
                const remappedMsg = `${matchedSeaFile}:${pos.line}:${pos.column} - ${severity} ${code}: ${message}`;
                remappedLines.push(remappedMsg);
                formatted.push(remappedMsg);
                if (severity === 'error') {
                  errors++;
                } else {
                  warnings++;
                  if (options.strict) errors++;
                }
                continue;
              }
            }
            remappedLines.push(rawLine);
          }

          tscOutput = remappedLines.join('\n');
          if (errors === 0 && !tscOk) {
            errors++;
          }
        }
      } finally {
        if (!options.emitTypecheck) {
          try {
            fs.rmSync(typecheckDir, { recursive: true, force: true });
          } catch {}
        }
      }
    }
  }

  return {
    filesChecked: files.length,
    errors,
    warnings,
    diagnostics,
    formatted,
    tscOk,
    tscOutput,
    emittedDir,
    emittedFiles,
  };
}
