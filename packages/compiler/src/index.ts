export { compile } from './compile';
export { parseSfc, LineMap } from './sfc';
export { parseTemplate } from './template-parser';
export { detectHtml5ParserInvariants } from './html-invariants';
export { analyzeScript, rewriteTemplateExpression } from './script-analyzer';
export { scopeCss, minifyCss, computeScopeId, scopeAttributeName } from './css-scoper';
export { optimizeAndAnalyzeTemplate } from './optimizer';
export { generateDomCode } from './codegen-dom';
export { generateSsrCode } from './codegen-ssr';
export {
  generateTypecheckModule,
  type TypecheckModule,
  type VirtualMappingSegment,
  type VirtualMappingKind,
  type SourceSpanMapping,
  type MappedPosition,
  type ComponentPropSite,
  type ComponentPropSpan,
  type TemplateScopeMapping,
} from './typecheck';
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
