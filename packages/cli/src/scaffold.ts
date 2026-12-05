import fs from 'node:fs';
import path from 'node:path';
import {
  buildTemplateFiles,
  detectCliPackageScope,
  normalizePackageScope,
  resolveTemplateId,
  STARTER_TEMPLATES,
  type SeaArchitectureMode,
  type StarterTemplateId,
} from './templates';

export interface ScaffoldOptions {
  projectName?: string;
  mode?: SeaArchitectureMode;
  template?: string;
  scope?: string;
}

export interface ScaffoldResult {
  templateId: StarterTemplateId;
  mode: SeaArchitectureMode;
  scope: string;
  targetDir: string;
  files: string[];
}

export function scaffoldProjectDetailed(
  targetDir: string,
  projectNameOrOptions?: string | ScaffoldOptions
): ScaffoldResult {
  const absDir = path.resolve(targetDir);
  const options: ScaffoldOptions =
    typeof projectNameOrOptions === 'string'
      ? { projectName: projectNameOrOptions }
      : (projectNameOrOptions ?? {});

  const name =
    (options.projectName ?? path.basename(absDir))
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '-') || 'sea-app';

  const resolvedScope = normalizePackageScope(options.scope) ?? detectCliPackageScope();
  const templateId = resolveTemplateId(options.template, options.mode);
  const meta = STARTER_TEMPLATES.find((item) => item.id === templateId)!;
  const files = buildTemplateFiles(templateId, name, { scope: resolvedScope });

  fs.mkdirSync(absDir, { recursive: true });

  const written: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(absDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
    written.push(rel);
  }

  return {
    templateId,
    mode: meta.mode,
    scope: resolvedScope,
    targetDir: absDir,
    files: written,
  };
}

export function scaffoldProject(
  targetDir: string,
  projectNameOrOptions?: string | ScaffoldOptions
): string[] {
  return scaffoldProjectDetailed(targetDir, projectNameOrOptions).files;
}
