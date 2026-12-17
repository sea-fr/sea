import type { CompilerDiagnostic, SourcePosition, SourceSpan } from '@sea/shared';

export interface SeaPluginCompatibility {
  seaCompilerVersion?: string;
}

export interface SeaPluginContext {
  filename: string;
  target: 'dom' | 'ssr';
  dev: boolean;
  warn(message: string, code?: string): void;
  error(message: string, code?: string): never;
}

export interface SeaCompilerPlugin {
  readonly name: string;
  readonly apiVersion?: 1;
  readonly compatibility?: SeaPluginCompatibility;
  setup?(options: CompileOptions): void;
  preprocessSource?(source: string, ctx: SeaPluginContext): string | { code: string } | void;
  preprocessScript?(
    script: { content: string; lang: 'ts' | 'js'; attrs: Record<string, string | true> },
    ctx: SeaPluginContext
  ): string | { code: string } | void;
  preprocessTemplate?(
    template: { content: string; attrs: Record<string, string | true> },
    ctx: SeaPluginContext
  ): string | { code: string } | void;
  preprocessStyle?(
    style: { content: string; lang?: string; global: boolean; attrs: Record<string, string | true> },
    ctx: SeaPluginContext
  ): string | { code: string } | void;
  inspectAst?(ast: Readonly<TemplateAst>, ctx: SeaPluginContext): CompilerDiagnostic[] | void;
  postprocessResult?(
    result: Readonly<CompileResult>,
    ctx: SeaPluginContext
  ): { code?: string; css?: string | null } | void;
}

export type WhitespaceMode = 'preserve' | 'collapse';

export interface CompileOptions {
  filename?: string;
  target?: 'dom' | 'ssr';
  dev?: boolean;
  minifyCss?: boolean;
  sourceMaps?: boolean;
  cssMode?: 'inject' | 'external';
  whitespace?: WhitespaceMode;
  plugins?: SeaCompilerPlugin[];
}

export interface RawSourceMap {
  version: 3;
  file?: string;
  sourceRoot?: string;
  sources: string[];
  sourcesContent?: (string | null)[];
  names: string[];
  mappings: string;
}

export interface CompileResult {
  code: string;
  css: string | null;
  scopeId: string | null;
  map: RawSourceMap | null;
  diagnostics: CompilerDiagnostic[];
  meta: {
    componentName: string;
    hasScript: boolean;
    hasTemplate: boolean;
    hasStyle: boolean;
    reactiveBindings: string[];
    staticNodesHoisted: number;
  };
}

export interface SfcScriptBlock {
  content: string;
  lang: 'ts' | 'js';
  attrs: Record<string, string | true>;
  contentStart: number;
  contentEnd: number;
  span: SourceSpan;
}

export interface SfcTemplateBlock {
  content: string;
  attrs: Record<string, string | true>;
  contentStart: number;
  contentEnd: number;
  span: SourceSpan;
}

export interface SfcStyleBlock {
  content: string;
  lang?: string;
  global: boolean;
  attrs: Record<string, string | true>;
  contentStart: number;
  contentEnd: number;
  span: SourceSpan;
}

export interface ParsedSfc {
  filename: string;
  source: string;
  script: SfcScriptBlock | null;
  template: SfcTemplateBlock | null;
  styles: SfcStyleBlock[];
  diagnostics: CompilerDiagnostic[];
}

export interface ExpressionInfo {
  raw: string;
  rewritten: string;
  start: number;
  end: number;
  span: SourceSpan;
  dependencies: Set<string>;
  isReactive: boolean;
  isConstant: boolean;
  constantValue?: string | number | boolean | null;
}

export type EventModifier =
  | 'preventDefault'
  | 'prevent'
  | 'stopPropagation'
  | 'stop'
  | 'stopImmediate'
  | 'stopImmediatePropagation'
  | 'once'
  | 'capture'
  | 'passive'
  | 'self'
  | 'enter'
  | 'escape'
  | 'esc'
  | 'space'
  | 'tab'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'backspace'
  | 'delete'
  | 'ctrl'
  | 'shift'
  | 'alt'
  | 'meta'
  | 'cmd';

export interface AttributeNode {
  kind: 'attribute';
  name: string;
  /** Static string, true (boolean shorthand), or expression(s) */
  value: string | true | ExpressionInfo;
  shorthand: boolean;
  span: SourceSpan;
}

export interface EventDirectiveNode {
  kind: 'event';
  event: string;
  modifiers: EventModifier[];
  handler: ExpressionInfo;
  span: SourceSpan;
}

export interface ClassDirectiveNode {
  kind: 'class';
  className: string;
  expr: ExpressionInfo;
  shorthand?: boolean;
  span: SourceSpan;
}

export interface StyleDirectiveNode {
  kind: 'style';
  property: string;
  unit?: string;
  important?: boolean;
  expr: ExpressionInfo;
  shorthand?: boolean;
  span: SourceSpan;
}

export interface PropDirectiveNode {
  kind: 'prop';
  propName: string;
  expr: ExpressionInfo;
  shorthand?: boolean;
  span: SourceSpan;
}

export interface BindDirectiveNode {
  kind: 'bind';
  target: string;
  expr: ExpressionInfo;
  setterExpr?: ExpressionInfo;
  isPair?: boolean;
  shorthand: boolean;
  span: SourceSpan;
}

export interface UseDirectiveNode {
  kind: 'use';
  name: string;
  expr: ExpressionInfo | null;
  modifiers: string[];
  span: SourceSpan;
}

export interface RefDirectiveNode {
  kind: 'ref';
  expr: ExpressionInfo;
  span: SourceSpan;
}

export interface SpreadAttributeNode {
  kind: 'spread';
  expr: ExpressionInfo;
  span: SourceSpan;
}

export interface SlotTargetDirectiveNode {
  kind: 'slot-target';
  slotName: string;
  span: SourceSpan;
}

export type TransitionDirection = 'both' | 'in' | 'out';

export interface TransitionDirectiveNode {
  kind: 'transition';
  direction: TransitionDirection;
  name: string;
  expr: ExpressionInfo | null;
  modifiers: string[];
  span: SourceSpan;
}

export interface AnimateDirectiveNode {
  kind: 'animate';
  name: string;
  expr: ExpressionInfo | null;
  span: SourceSpan;
}

export type ClientHydrationStrategy =
  | 'load'
  | 'idle'
  | 'visible'
  | 'media'
  | 'interaction'
  | 'only';

export interface ClientDirectiveNode {
  kind: 'client';
  strategy: ClientHydrationStrategy;
  media?: string;
  expr?: ExpressionInfo | null;
  span: SourceSpan;
}

export type ElementPropNode =
  | AttributeNode
  | EventDirectiveNode
  | ClassDirectiveNode
  | StyleDirectiveNode
  | PropDirectiveNode
  | BindDirectiveNode
  | UseDirectiveNode
  | RefDirectiveNode
  | SpreadAttributeNode
  | SlotTargetDirectiveNode
  | TransitionDirectiveNode
  | AnimateDirectiveNode
  | ClientDirectiveNode;

export interface TextNode {
  kind: 'text';
  value: string;
  span: SourceSpan;
}

export interface InterpolationNode {
  kind: 'interpolation';
  expr: ExpressionInfo;
  span: SourceSpan;
}

export interface RawHtmlNode {
  kind: 'raw-html';
  expr: ExpressionInfo;
  span: SourceSpan;
}

export interface ConstTagNode {
  kind: 'const';
  name: string;
  runtimeName?: string;
  isReactive?: boolean;
  expr: ExpressionInfo;
  span: SourceSpan;
}

export interface CommentNode {
  kind: 'comment';
  value: string;
  span: SourceSpan;
}

export interface BoundaryCatchBranch {
  errorVar: string | null;
  resetVar: string | null;
  children: TemplateChild[];
  span: SourceSpan;
}

export interface ElementNode {
  kind: 'element';
  tag: string;
  namespace: 'html' | 'svg';
  isComponent: boolean;
  isDynamicComponent: boolean;
  isSlot: boolean;
  isBoundary: boolean;
  isPortal: boolean;
  props: ElementPropNode[];
  children: TemplateChild[];
  catchBranch?: BoundaryCatchBranch | null;
  selfClosing?: boolean;
  isStaticSubtree: boolean;
  span: SourceSpan;
}

export interface IfBranch {
  test: ExpressionInfo | null;
  children: TemplateChild[];
  span: SourceSpan;
}

export interface IfBlockNode {
  kind: 'if';
  namespace?: 'html' | 'svg';
  branches: IfBranch[];
  span: SourceSpan;
}

export interface EachBlockNode {
  kind: 'each';
  namespace?: 'html' | 'svg';
  source: ExpressionInfo;
  item: string;
  index: string | null;
  key: ExpressionInfo | null;
  children: TemplateChild[];
  elseChildren: TemplateChild[] | null;
  span: SourceSpan;
}

export interface AwaitBlockNode {
  kind: 'await';
  namespace?: 'html' | 'svg';
  expr: ExpressionInfo;
  pendingChildren: TemplateChild[] | null;
  thenVar: string | null;
  thenChildren: TemplateChild[] | null;
  catchVar: string | null;
  catchChildren: TemplateChild[] | null;
  shorthand: 'then' | 'catch' | null;
  span: SourceSpan;
}

export type TemplateChild =
  | ElementNode
  | TextNode
  | InterpolationNode
  | RawHtmlNode
  | ConstTagNode
  | CommentNode
  | IfBlockNode
  | EachBlockNode
  | AwaitBlockNode;

export interface TemplateAst {
  children: TemplateChild[];
  span: SourceSpan;
}

export type { SourcePosition, SourceSpan };
