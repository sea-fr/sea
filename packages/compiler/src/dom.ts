import { generateDomCode } from './codegen-dom';
import { compileWithGenerator } from './compile-core';
import type { CompileOptions, CompileResult } from './types';

export { parseSfc, LineMap } from './sfc';
export { parseTemplate } from './template-parser';
export { analyzeScript, rewriteTemplateExpression } from './script-analyzer';
export { scopeCss, minifyCss, computeScopeId, scopeAttributeName } from './css-scoper';
export { optimizeAndAnalyzeTemplate } from './optimizer';
export { generateDomCode } from './codegen-dom';
export { decodeVlq, encodeVlq, buildAccurateSourceMap, SourceMapBuilder } from './sourcemap';
export {
  SEA_COMPILER_VERSION,
  SEA_PLUGIN_API_VERSION,
  validateCompilerPlugins,
} from './plugins';

export type {
  CompileOptions,
  WhitespaceMode,
  CompileResult,
  RawSourceMap,
  ParsedSfc,
  SfcScriptBlock,
  SfcTemplateBlock,
  SfcStyleBlock,
  TemplateAst,
  TemplateChild,
  ElementNode,
  ElementPropNode,
  AttributeNode,
  EventDirectiveNode,
  ClassDirectiveNode,
  StyleDirectiveNode,
  PropDirectiveNode,
  BindDirectiveNode,
  UseDirectiveNode,
  RefDirectiveNode,
  SpreadAttributeNode,
  SlotTargetDirectiveNode,
  TransitionDirection,
  TransitionDirectiveNode,
  AnimateDirectiveNode,
  BoundaryCatchBranch,
  TextNode,
  InterpolationNode,
  RawHtmlNode,
  ConstTagNode,
  CommentNode,
  IfBlockNode,
  IfBranch,
  EachBlockNode,
  AwaitBlockNode,
  ExpressionInfo,
  EventModifier,
  SeaCompilerPlugin,
  SeaPluginContext,
  SeaPluginCompatibility,
} from './types';

/**
 * Lightweight browser & DOM-only SFC compiler entrypoint.
 * Excludes SSR codegen and TypeScript virtual typecheck generators for minimal client bundle footprint.
 */
export function compileDom(
  source: string,
  options: Omit<CompileOptions, 'target'> & { target?: 'dom' } = {}
): CompileResult {
  return compileWithGenerator(source, { ...options, target: 'dom' }, generateDomCode);
}

export { compileDom as compile };
