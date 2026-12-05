import fs from 'node:fs';
import path from 'node:path';
import { findSeaFiles } from './checker';

export interface FormatError {
  file: string;
  message: string;
}

export interface FormatReport {
  filesChecked: number;
  changedFiles: string[];
  formattedFiles: string[];
  errors: FormatError[];
}

export async function formatProject(
  rootDir: string,
  options: { check?: boolean } = {}
): Promise<FormatReport> {
  const absRoot = path.resolve(rootDir);
  const files = findSeaFiles(absRoot);

  const prettierMod = await import('prettier');
  const prettier = prettierMod.default ?? prettierMod;
  const seaPluginMod = await import('prettier-plugin-sea');
  const seaPlugin = seaPluginMod.default ?? seaPluginMod.seaPlugin;

  const changedFiles: string[] = [];
  const formattedFiles: string[] = [];
  const errors: FormatError[] = [];

  for (const filePath of files) {
    const source = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(absRoot, filePath);

    try {
      const resolved = await prettier.resolveConfig(filePath, {
        editorconfig: true,
      });
      const basePlugins = Array.isArray(resolved?.plugins)
        ? resolved.plugins.filter(
            (p) => p !== 'prettier-plugin-sea' && !String(p).endsWith('/prettier-plugin-sea')
          )
        : [];

      const formatted = await prettier.format(source, {
        ...resolved,
        filepath: filePath,
        parser: 'sea',
        plugins: [...basePlugins, seaPlugin],
      });

      if (formatted !== source) {
        changedFiles.push(relPath);
        if (!options.check) {
          fs.writeFileSync(filePath, formatted, 'utf8');
          formattedFiles.push(relPath);
        }
      }
    } catch (err) {
      errors.push({
        file: relPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    filesChecked: files.length,
    changedFiles,
    formattedFiles,
    errors,
  };
}
