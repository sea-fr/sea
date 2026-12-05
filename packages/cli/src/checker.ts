import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { compile, generateTypecheckModule } from '@sea/compiler';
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

export function checkProject(
  rootDir: string,
  options: { strict?: boolean; tsc?: boolean } = {}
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

  if (options.tsc) {
    const typecheckDir = path.join(absRoot, '.sea', 'typecheck');
    const remappers = new Map<string, (l: number, c: number) => { line: number; column: number }>();

    try {
      fs.mkdirSync(typecheckDir, { recursive: true });

      for (const filePath of files) {
        const source = fs.readFileSync(filePath, 'utf8');
        const relPath = path.relative(absRoot, filePath);
        const mod = generateTypecheckModule(source, relPath);

        const outTsPath = path.join(typecheckDir, `${relPath}.ts`);
        const outDtsPath = path.join(typecheckDir, `${relPath.replace(/\.sea$/, '')}.d.sea.ts`);

        fs.mkdirSync(path.dirname(outTsPath), { recursive: true });
        fs.writeFileSync(outTsPath, mod.code, 'utf8');
        fs.writeFileSync(outDtsPath, mod.dtsCode, 'utf8');

        const key = path.normalize(relPath);
        remappers.set(`${key}.ts`, mod.remapPosition);
        remappers.set(path.normalize(outTsPath), mod.remapPosition);
      }

      const hasRootTsconfig = fs.existsSync(path.join(absRoot, 'tsconfig.json'));
      const tsconfigData = hasRootTsconfig
        ? {
            extends: '../../tsconfig.json',
            compilerOptions: {
              allowArbitraryExtensions: true,
              rootDirs: ['../..', '.'],
              noEmit: true,
            },
            include: [
              '../../src/**/*.ts',
              '../../src/**/*.d.ts',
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
              rootDirs: ['../..', '.'],
            },
            include: ['./**/*.sea.ts', './**/*.d.sea.ts'],
          };

      fs.writeFileSync(
        path.join(typecheckDir, 'tsconfig.json'),
        JSON.stringify(tsconfigData, null, 2),
        'utf8'
      );

      const localTsc = path.join(absRoot, 'node_modules/typescript/bin/tsc');
      const rootTsc = path.resolve('node_modules/typescript/bin/tsc');
      const tscBin = fs.existsSync(localTsc) ? localTsc : fs.existsSync(rootTsc) ? rootTsc : 'tsc';

      try {
        execFileSync(
          tscBin === 'tsc' ? 'tsc' : process.execPath,
          tscBin === 'tsc'
            ? ['-p', path.join(typecheckDir, 'tsconfig.json'), '--noEmit']
            : [tscBin, '-p', path.join(typecheckDir, 'tsconfig.json'), '--noEmit'],
          { cwd: absRoot, encoding: 'utf8', stdio: 'pipe' }
        );
      } catch (err) {
        tscOk = false;
        const e = err as { stdout?: string; stderr?: string; message?: string };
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
              }
              continue;
            }
          }
          remappedLines.push(rawLine);
        }

        tscOutput = remappedLines.join('\n');
      }
    } finally {
      try {
        fs.rmSync(typecheckDir, { recursive: true, force: true });
      } catch {}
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
  };
}
