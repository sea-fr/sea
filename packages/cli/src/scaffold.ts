import fs from 'node:fs';
import path from 'node:path';
import {
  buildTemplateAssets,
  buildTemplateFiles,
  detectCliPackageScope,
  normalizeDeployPreset,
  normalizePackageScope,
  resolveTemplateId,
  STARTER_TEMPLATES,
  type DeployPreset,
  type SeaArchitectureMode,
  type StarterTemplateId,
} from './templates';

export interface ScaffoldOptions {
  projectName?: string;
  mode?: SeaArchitectureMode;
  template?: string;
  deploy?: string | DeployPreset;
  scope?: string;
}

export interface ScaffoldResult {
  templateId: StarterTemplateId;
  mode: SeaArchitectureMode;
  deploy?: DeployPreset;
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
  const explicitDeploy = options.deploy ? normalizeDeployPreset(options.deploy) : undefined;
  const templateId = resolveTemplateId(options.template, options.mode);
  const meta = STARTER_TEMPLATES.find((item) => item.id === templateId)!;
  const effectiveDeploy = explicitDeploy ?? meta.defaultDeploy;
  const files = buildTemplateFiles(templateId, name, {
    scope: resolvedScope,
    deploy: explicitDeploy,
  });
  const binaryAssets = buildTemplateAssets(templateId);

  fs.mkdirSync(absDir, { recursive: true });

  const written: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(absDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
    written.push(rel);
  }
  for (const [rel, bytes] of Object.entries(binaryAssets)) {
    const dest = path.join(absDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    written.push(rel);
  }

  return {
    templateId,
    mode: meta.mode,
    deploy: effectiveDeploy,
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

