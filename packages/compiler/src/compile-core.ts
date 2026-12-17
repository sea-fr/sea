import type { CompilerDiagnostic } from '@sea/shared';
import { computeScopeId, minifyCss, scopeCss } from './css-scoper';
import { optimizeAndAnalyzeTemplate } from './optimizer';
import {
  runAstInspectors,
  runPluginSetup,
  runPostprocessResult,
  runScriptPreprocessors,
  runSourcePreprocessors,
  runStylePreprocessors,
  runTemplatePreprocessors,
  validateCompilerPlugins,
} from './plugins';
import { analyzeScript, type ScriptAnalysis } from './script-analyzer';
import { LineMap, parseSfc } from './sfc';
import { parseTemplate } from './template-parser';
import type { CompileOptions, CompileResult, ExpressionInfo, RawSourceMap, TemplateAst } from './types';

export interface CodegenInput {
  componentName: string;
  filename: string;
  source: string;
  scopeId: string | null;
  css: string | null;
  styleId: string | null;
  cssMode: 'inject' | 'external';
  script: ScriptAnalysis;
  template: TemplateAst | null;
  eachLocals: WeakMap<ExpressionInfo, Set<string>>;
  sourceMaps: boolean;
  dev?: boolean;
}

export type CodegenFn = (input: CodegenInput) => { code: string; map: RawSourceMap | null };

function deriveComponentName(filename: string): string {
  const slashIdx = Math.max(filename.lastIndexOf('/'), filename.lastIndexOf('\\'));
  const baseWithExt = slashIdx >= 0 ? filename.slice(slashIdx + 1) : filename;
  const dotIdx = baseWithExt.lastIndexOf('.');
  const base = dotIdx > 0 ? baseWithExt.slice(0, dotIdx) : baseWithExt;
  const cleaned = base.replace(/[^a-zA-Z0-9_$]/g, '');
  if (!cleaned) return 'SeaComponent';
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned[0]!.toUpperCase() + cleaned.slice(1);
}

export function compileWithGenerator(
  source: string,
  options: CompileOptions,
  generateCode: CodegenFn
): CompileResult {
  const filename = options.filename ?? 'Component.sea';
  const target = options.target ?? 'dom';
  const dev = options.dev ?? false;
  const componentName = deriveComponentName(filename);
  const plugins = options.plugins;
  const hasPlugins = Array.isArray(plugins) && plugins.length > 0;
  const diagnostics: CompilerDiagnostic[] = [];

  let effectiveSource = source;
  if (hasPlugins) {
    diagnostics.push(...validateCompilerPlugins(plugins));
    runPluginSetup(plugins, options, filename, diagnostics);
    effectiveSource = runSourcePreprocessors(
      plugins,
      effectiveSource,
      filename,
      target,
      dev,
      diagnostics
    );
  }

  const lineMap = new LineMap(effectiveSource);

  // Stage 1: SFC Block Extraction
  const sfc = parseSfc(effectiveSource, filename);
  diagnostics.push(...sfc.diagnostics);

  const preprocessedScript =
    sfc.script && hasPlugins
      ? runScriptPreprocessors(plugins, sfc.script, filename, target, dev, diagnostics)
      : sfc.script;

  const preprocessedTemplate =
    sfc.template && hasPlugins
      ? runTemplatePreprocessors(plugins, sfc.template, filename, target, dev, diagnostics)
      : sfc.template;

  const preprocessedStyles =
    sfc.styles.length > 0 && hasPlugins
      ? sfc.styles.map((st) =>
          runStylePreprocessors(plugins, st, filename, target, dev, diagnostics)
        )
      : sfc.styles;

  // Stage 2: Script Analysis (TS parsing + reactive binding extraction)
  const script = preprocessedScript
    ? analyzeScript(
        preprocessedScript.content,
        preprocessedScript.contentStart,
        lineMap,
        filename,
        diagnostics,
        { dev, target }
      )
    : {
        importsCode: [],
        exportsCode: [],
        setupCode: '',
        bindings: new Map(),
        importedNames: new Set<string>(),
        reactiveCallables: new Set<string>(),
        usedRuntimeHelpers: new Set<string>(),
        usedReactivityHelpers: new Set<string>(),
        hasScript: false,
      };

  // Stage 3: Template Parsing
  const rawTemplate = preprocessedTemplate
    ? parseTemplate(
        preprocessedTemplate.content,
        preprocessedTemplate.contentStart,
        lineMap,
        filename,
        diagnostics
      )
    : null;

  if (rawTemplate && hasPlugins) {
    runAstInspectors(plugins, rawTemplate, filename, target, dev, diagnostics);
  }

  // Stage 4: CSS Scoping & Optimization
  let css: string | null = null;
  let scopeId: string | null = null;
  if (preprocessedStyles.length > 0) {
    const hasScoped = preprocessedStyles.some((st) => !st.global);
    const combinedCssRaw = preprocessedStyles.map((st) => st.content).join('\n');
    scopeId = hasScoped ? computeScopeId(filename, combinedCssRaw) : null;

    const compiledParts = preprocessedStyles.map((st) =>
      scopeCss(st.content, scopeId ?? '', {
        global: st.global,
        minify: options.minifyCss ?? false,
      })
    );
    const joined = compiledParts.filter(Boolean).join('\n');
    css = options.minifyCss ? minifyCss(joined) : joined;
  }

  // Stage 5 & 6: Semantic Expression Rewriting & Optimization
  const tplWhitespaceAttr = preprocessedTemplate?.attrs.whitespace;
  const templateWhitespace =
    tplWhitespaceAttr === 'collapse' || tplWhitespaceAttr === 'preserve'
      ? tplWhitespaceAttr
      : undefined;
  const effectiveWhitespace = templateWhitespace ?? options.whitespace;

  const optimized = rawTemplate
    ? optimizeAndAnalyzeTemplate(
        rawTemplate,
        script.bindings,
        script.usedRuntimeHelpers,
        lineMap,
        filename,
        diagnostics,
        script.reactiveCallables,
        script.importedNames,
        effectiveWhitespace
      )
    : null;

  // Stage 7: Code Generation
  const styleId = css ? (scopeId ?? computeScopeId(filename, css)) : null;
  const { code, map } = generateCode({
    componentName,
    filename,
    source: effectiveSource,
    scopeId,
    css,
    styleId,
    cssMode: options.cssMode ?? 'inject',
    script,
    template: optimized?.ast ?? null,
    eachLocals: optimized?.eachLocals ?? new WeakMap(),
    sourceMaps: options.sourceMaps ?? true,
    dev,
  });

  let result: CompileResult = {
    code,
    css,
    scopeId,
    map,
    diagnostics,
    meta: {
      componentName,
      hasScript: sfc.script !== null,
      hasTemplate: sfc.template !== null,
      hasStyle: sfc.styles.length > 0,
      reactiveBindings: Array.from(script.bindings.keys()),
      staticNodesHoisted: optimized?.stats.staticNodesHoisted ?? 0,
    },
  };

  if (hasPlugins) {
    result = runPostprocessResult(plugins, result, filename, target, dev, diagnostics);
  }

  return result;
}
