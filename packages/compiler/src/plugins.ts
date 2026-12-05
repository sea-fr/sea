import type { CompilerDiagnostic } from '@sea/shared';
import type {
  CompileOptions,
  CompileResult,
  SeaCompilerPlugin,
  SeaPluginContext,
  SfcScriptBlock,
  SfcStyleBlock,
  SfcTemplateBlock,
  TemplateAst,
} from './types';

export const SEA_COMPILER_VERSION = '0.1.0';
export const SEA_PLUGIN_API_VERSION = 1;

class PluginAbortError extends Error {
  constructor(
    public readonly diagnosticCode: string,
    message: string
  ) {
    super(message);
    this.name = 'PluginAbortError';
  }
}

function satisfiesVersionRange(current: string, range: string): boolean {
  const cleanRange = range.trim();
  if (!cleanRange || cleanRange === '*') return true;

  const parseVer = (v: string): [number, number, number] | null => {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.replace(/^[\^~>=<v\s]+/, ''));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };

  const cur = parseVer(current);
  const req = parseVer(cleanRange);
  if (!cur || !req) return false;

  if (cleanRange.startsWith('^')) {
    if (req[0] === 0) {
      return cur[0] === 0 && cur[1] === req[1] && cur[2] >= req[2];
    }
    return (
      cur[0] === req[0] &&
      (cur[1] > req[1] || (cur[1] === req[1] && cur[2] >= req[2]))
    );
  }
  if (cleanRange.startsWith('~')) {
    return cur[0] === req[0] && cur[1] === req[1] && cur[2] >= req[2];
  }
  if (cleanRange.startsWith('>=')) {
    for (let i = 0; i < 3; i++) {
      if (cur[i]! > req[i]!) return true;
      if (cur[i]! < req[i]!) return false;
    }
    return true;
  }
  return cur[0] === req[0] && cur[1] === req[1] && cur[2] === req[2];
}

export function validateCompilerPlugins(
  plugins: SeaCompilerPlugin[],
  compilerVersion: string = SEA_COMPILER_VERSION
): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  const seenNames = new Set<string>();

  for (const plugin of plugins) {
    if (!plugin || typeof plugin !== 'object' || typeof plugin.name !== 'string' || !plugin.name.trim()) {
      diagnostics.push({
        code: 'SEA801',
        severity: 'error',
        message: 'Invalid Sea compiler plugin: plugin must expose a non-empty "name" string.',
      });
      continue;
    }

    if (seenNames.has(plugin.name)) {
      diagnostics.push({
        code: 'SEA801',
        severity: 'warning',
        message: `Duplicate Sea compiler plugin registered: "${plugin.name}".`,
      });
    }
    seenNames.add(plugin.name);

    if (plugin.apiVersion !== undefined && plugin.apiVersion !== SEA_PLUGIN_API_VERSION) {
      diagnostics.push({
        code: 'SEA802',
        severity: 'error',
        message: `Plugin "${plugin.name}" targets API version ${String(plugin.apiVersion)}, expected ${SEA_PLUGIN_API_VERSION}.`,
      });
    }

    const reqVer = plugin.compatibility?.seaCompilerVersion;
    if (reqVer && !satisfiesVersionRange(compilerVersion, reqVer)) {
      diagnostics.push({
        code: 'SEA802',
        severity: 'error',
        message: `Plugin "${plugin.name}" requires @sea/compiler ${reqVer}, found ${compilerVersion}.`,
      });
    }
  }

  return diagnostics;
}

export function createPluginContext(
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  pluginName: string,
  diagnostics: CompilerDiagnostic[]
): SeaPluginContext {
  return {
    filename,
    target,
    dev,
    warn(message: string, code = 'SEA800'): void {
      diagnostics.push({
        code,
        severity: 'warning',
        message: `[plugin:${pluginName}] ${message}`,
        file: filename,
      });
    },
    error(message: string, code = 'SEA800'): never {
      throw new PluginAbortError(code, message);
    },
  };
}

function recordPluginError(
  pluginName: string,
  filename: string,
  err: unknown,
  diagnostics: CompilerDiagnostic[]
): void {
  if (err instanceof PluginAbortError) {
    diagnostics.push({
      code: err.diagnosticCode,
      severity: 'error',
      message: `[plugin:${pluginName}] ${err.message}`,
      file: filename,
    });
    return;
  }
  diagnostics.push({
    code: 'SEA800',
    severity: 'error',
    message: `[plugin:${pluginName}] ${err instanceof Error ? err.message : String(err)}`,
    file: filename,
  });
}

export function runPluginSetup(
  plugins: SeaCompilerPlugin[],
  options: CompileOptions,
  filename: string,
  diagnostics: CompilerDiagnostic[]
): void {
  for (const plugin of plugins) {
    if (!plugin.setup) continue;
    try {
      plugin.setup({ ...options });
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
}

export function runSourcePreprocessors(
  plugins: SeaCompilerPlugin[],
  source: string,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): string {
  let current = source;
  for (const plugin of plugins) {
    if (!plugin.preprocessSource) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const out = plugin.preprocessSource(current, ctx);
      if (typeof out === 'string') current = out;
      else if (out && typeof out.code === 'string') current = out.code;
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
  return current;
}

export function runScriptPreprocessors(
  plugins: SeaCompilerPlugin[],
  script: SfcScriptBlock,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): SfcScriptBlock {
  let content = script.content;
  for (const plugin of plugins) {
    if (!plugin.preprocessScript) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const out = plugin.preprocessScript(
        { content, lang: script.lang, attrs: { ...script.attrs } },
        ctx
      );
      if (typeof out === 'string') content = out;
      else if (out && typeof out.code === 'string') content = out.code;
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
  return content === script.content ? script : { ...script, content };
}

export function runTemplatePreprocessors(
  plugins: SeaCompilerPlugin[],
  template: SfcTemplateBlock,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): SfcTemplateBlock {
  let content = template.content;
  for (const plugin of plugins) {
    if (!plugin.preprocessTemplate) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const out = plugin.preprocessTemplate(
        { content, attrs: { ...template.attrs } },
        ctx
      );
      if (typeof out === 'string') content = out;
      else if (out && typeof out.code === 'string') content = out.code;
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
  return content === template.content ? template : { ...template, content };
}

export function runStylePreprocessors(
  plugins: SeaCompilerPlugin[],
  style: SfcStyleBlock,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): SfcStyleBlock {
  let content = style.content;
  for (const plugin of plugins) {
    if (!plugin.preprocessStyle) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const out = plugin.preprocessStyle(
        {
          content,
          lang: style.lang,
          global: style.global,
          attrs: { ...style.attrs },
        },
        ctx
      );
      if (typeof out === 'string') content = out;
      else if (out && typeof out.code === 'string') content = out.code;
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
  return content === style.content ? style : { ...style, content };
}

export function runAstInspectors(
  plugins: SeaCompilerPlugin[],
  ast: TemplateAst,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): void {
  const frozenAst = Object.freeze(ast);
  for (const plugin of plugins) {
    if (!plugin.inspectAst) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const extra = plugin.inspectAst(frozenAst, ctx);
      if (Array.isArray(extra)) {
        for (const d of extra) {
          diagnostics.push({ ...d, file: d.file ?? filename });
        }
      }
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
}

export function runPostprocessResult(
  plugins: SeaCompilerPlugin[],
  result: CompileResult,
  filename: string,
  target: 'dom' | 'ssr',
  dev: boolean,
  diagnostics: CompilerDiagnostic[]
): CompileResult {
  let code = result.code;
  let css = result.css;
  for (const plugin of plugins) {
    if (!plugin.postprocessResult) continue;
    const ctx = createPluginContext(filename, target, dev, plugin.name, diagnostics);
    try {
      const snapshot: CompileResult = Object.freeze({ ...result, code, css });
      const out = plugin.postprocessResult(snapshot, ctx);
      if (out) {
        if (typeof out.code === 'string') code = out.code;
        if (out.css !== undefined) css = out.css;
      }
    } catch (err) {
      recordPluginError(plugin.name, filename, err, diagnostics);
    }
  }
  return code === result.code && css === result.css ? result : { ...result, code, css };
}
