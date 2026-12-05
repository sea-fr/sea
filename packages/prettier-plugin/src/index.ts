import { LineMap, parseSfc, parseTemplate, type AwaitBlockNode, type BoundaryCatchBranch, type ElementNode, type ElementPropNode, type ExpressionInfo, type IfBlockNode, type EachBlockNode, type TemplateChild, type TransitionDirection } from '@sea/compiler';
import { isVoidElement, type CompilerDiagnostic } from '@sea/shared';
import {
  format as prettierFormat,
  type AstPath,
  type Doc,
  type Options,
  type Parser,
  type ParserOptions,
  type Plugin,
  type Printer,
  type SupportLanguage,
  type SupportOptions,
} from 'prettier';
import { builders, utils } from 'prettier/doc';

const { group, hardline, indent, join, line, softline } = builders;
const { stripTrailingHardline } = utils;

const RAW_TEXT_ELEMENTS = new Set(['pre', 'textarea']);
const PHRASING_INLINE_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'cite',
  'code',
  'del',
  'dfn',
  'em',
  'i',
  'ins',
  'kbd',
  'label',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
]);
const INLINE_FLOW_CONTAINERS = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'button',
  'caption',
  'cite',
  'code',
  'dd',
  'del',
  'dfn',
  'dt',
  'em',
  'figcaption',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'i',
  'ins',
  'kbd',
  'label',
  'legend',
  'li',
  'mark',
  'option',
  'p',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'td',
  'th',
  'time',
  'title',
  'u',
  'var',
]);

export interface SeaExpressionNode {
  type: 'sea-expr';
  code: string;
  lang: 'ts' | 'js';
  start: number;
  end: number;
}

export interface SeaInterpolatedAttrPartText {
  type: 'sea-attr-text';
  value: string;
  start: number;
  end: number;
}

export interface SeaInterpolatedAttrPartExpr {
  type: 'sea-attr-expr';
  expr: SeaExpressionNode;
  start: number;
  end: number;
}

export interface SeaInterpolatedAttrValue {
  type: 'sea-interpolated-attr';
  quote: '"' | "'";
  parts: Array<SeaInterpolatedAttrPartText | SeaInterpolatedAttrPartExpr>;
  start: number;
  end: number;
}

export type SeaPropNode =
  | {
      type: 'attr-bool';
      name: string;
      start: number;
      end: number;
    }
  | {
      type: 'attr-shorthand';
      name: string;
      start: number;
      end: number;
    }
  | {
      type: 'attr-static';
      name: string;
      value: string;
      quote: '"' | "'";
      start: number;
      end: number;
    }
  | {
      type: 'attr-interp';
      name: string;
      interpolated: SeaInterpolatedAttrValue;
      start: number;
      end: number;
    }
  | {
      type: 'attr-expr';
      name: string;
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'spread';
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'event';
      prefix: 'on' | 'on:';
      event: string;
      modifiers: string[];
      handler: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'class';
      className: string;
      shorthand: boolean;
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'style';
      property: string;
      unit?: string;
      important?: boolean;
      shorthand: boolean;
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'prop';
      propName: string;
      shorthand: boolean;
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'bind';
      target: string;
      shorthand: boolean;
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'use';
      name: string;
      modifiers: string[];
      expr: SeaExpressionNode | null;
      start: number;
      end: number;
    }
  | {
      type: 'ref';
      expr: SeaExpressionNode;
      start: number;
      end: number;
    }
  | {
      type: 'slot-target';
      slotName: string;
      start: number;
      end: number;
    }
  | {
      type: 'transition';
      direction: TransitionDirection;
      name: string;
      modifiers: string[];
      expr: SeaExpressionNode | null;
      start: number;
      end: number;
    }
  | {
      type: 'animate';
      name: string;
      expr: SeaExpressionNode | null;
      start: number;
      end: number;
    };

export interface SeaBoundaryCatchNode {
  type: 'boundary-catch';
  errorVar: string | null;
  resetVar: string | null;
  children: SeaTemplateNodeChild[];
  start: number;
  end: number;
}

export interface SeaElementNode {
  type: 'element';
  tag: string;
  namespace: 'html' | 'svg';
  isComponent: boolean;
  isDynamicComponent: boolean;
  isSlot: boolean;
  isBoundary: boolean;
  isPortal: boolean;
  props: SeaPropNode[];
  children: SeaTemplateNodeChild[];
  catchBranch?: SeaBoundaryCatchNode | null;
  start: number;
  end: number;
}

export interface SeaTextNode {
  type: 'text';
  value: string;
  start: number;
  end: number;
}

export interface SeaInterpolationNode {
  type: 'interpolation';
  expr: SeaExpressionNode;
  start: number;
  end: number;
}

export interface SeaRawHtmlNode {
  type: 'raw-html';
  expr: SeaExpressionNode;
  start: number;
  end: number;
}

export interface SeaConstNode {
  type: 'const';
  name: string;
  expr: SeaExpressionNode;
  start: number;
  end: number;
}

export interface SeaCommentNode {
  type: 'comment';
  value: string;
  start: number;
  end: number;
}

export interface SeaIfBranchNode {
  type: 'if-branch';
  test: SeaExpressionNode | null;
  children: SeaTemplateNodeChild[];
  start: number;
  end: number;
}

export interface SeaIfNode {
  type: 'if';
  branches: SeaIfBranchNode[];
  start: number;
  end: number;
}

export interface SeaEachNode {
  type: 'each';
  source: SeaExpressionNode;
  item: string;
  index: string | null;
  key: SeaExpressionNode | null;
  children: SeaTemplateNodeChild[];
  elseChildren: SeaTemplateNodeChild[] | null;
  start: number;
  end: number;
}

export interface SeaAwaitNode {
  type: 'await';
  expr: SeaExpressionNode;
  pendingChildren: SeaTemplateNodeChild[] | null;
  thenVar: string | null;
  thenChildren: SeaTemplateNodeChild[] | null;
  catchVar: string | null;
  catchChildren: SeaTemplateNodeChild[] | null;
  shorthand: 'then' | 'catch' | null;
  start: number;
  end: number;
}

export type SeaTemplateNodeChild =
  | SeaElementNode
  | SeaTextNode
  | SeaInterpolationNode
  | SeaRawHtmlNode
  | SeaConstNode
  | SeaCommentNode
  | SeaIfNode
  | SeaEachNode
  | SeaAwaitNode;

export interface SeaScriptBlockNode {
  type: 'script-block';
  lang: 'ts' | 'js';
  attrs: Record<string, string | true>;
  content: string;
  leadingComments: SeaCommentNode[];
  start: number;
  end: number;
}

export interface SeaTemplateBlockNode {
  type: 'template-block';
  attrs: Record<string, string | true>;
  children: SeaTemplateNodeChild[];
  leadingComments: SeaCommentNode[];
  start: number;
  end: number;
}

export interface SeaStyleBlockNode {
  type: 'style-block';
  lang?: string;
  attrs: Record<string, string | true>;
  content: string;
  leadingComments: SeaCommentNode[];
  start: number;
  end: number;
}

export interface SeaDocumentAst {
  type: 'sea-document';
  blocks: Array<SeaScriptBlockNode | SeaTemplateBlockNode | SeaStyleBlockNode>;
  trailingComments: SeaCommentNode[];
  start: number;
  end: number;
}

export type SeaAstNode =
  | SeaDocumentAst
  | SeaScriptBlockNode
  | SeaTemplateBlockNode
  | SeaStyleBlockNode
  | SeaTemplateNodeChild
  | SeaIfBranchNode
  | SeaBoundaryCatchNode
  | SeaPropNode
  | SeaExpressionNode
  | SeaInterpolatedAttrValue
  | SeaInterpolatedAttrPartText
  | SeaInterpolatedAttrPartExpr;

function makeExprNode(expr: ExpressionInfo, lang: 'ts' | 'js'): SeaExpressionNode {
  return {
    type: 'sea-expr',
    code: expr.raw,
    lang,
    start: expr.start,
    end: expr.end,
  };
}

function scanInterpolatedAttrSegments(
  rawInner: string,
  valStartOffset: number,
  quote: '"' | "'",
  lang: 'ts' | 'js'
): SeaInterpolatedAttrValue {
  const parts: Array<SeaInterpolatedAttrPartText | SeaInterpolatedAttrPartExpr> = [];
  let idx = 0;

  while (idx < rawInner.length) {
    const open = rawInner.indexOf('{', idx);
    if (open === -1) {
      parts.push({
        type: 'sea-attr-text',
        value: rawInner.slice(idx),
        start: valStartOffset + idx,
        end: valStartOffset + rawInner.length,
      });
      break;
    }
    if (open > idx) {
      parts.push({
        type: 'sea-attr-text',
        value: rawInner.slice(idx, open),
        start: valStartOffset + idx,
        end: valStartOffset + open,
      });
    }
    const close = findMatchingBrace(rawInner, open);
    if (close === -1) {
      parts.push({
        type: 'sea-attr-text',
        value: rawInner.slice(open),
        start: valStartOffset + open,
        end: valStartOffset + rawInner.length,
      });
      break;
    }
    const innerExpr = rawInner.slice(open + 1, close).trim();
    parts.push({
      type: 'sea-attr-expr',
      expr: {
        type: 'sea-expr',
        code: innerExpr,
        lang,
        start: valStartOffset + open + 1,
        end: valStartOffset + close,
      },
      start: valStartOffset + open,
      end: valStartOffset + close + 1,
    });
    idx = close + 1;
  }

  return {
    type: 'sea-interpolated-attr',
    quote,
    parts,
    start: valStartOffset,
    end: valStartOffset + rawInner.length,
  };
}

function findMatchingBrace(src: string, openPos: number): number {
  let depth = 0;
  let i = openPos;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'") {
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === ch) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '`') {
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          const close = findMatchingBrace(src, i + 1);
          i = close === -1 ? src.length : close + 1;
          continue;
        }
        if (src[i] === '`') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function convertProp(
  prop: ElementPropNode,
  source: string,
  lang: 'ts' | 'js'
): SeaPropNode {
  const start = prop.span.start.offset;
  const end = prop.span.end.offset;

  switch (prop.kind) {
    case 'attribute': {
      if (prop.shorthand) {
        return { type: 'attr-shorthand', name: prop.name, start, end };
      }
      if (prop.value === true) {
        return { type: 'attr-bool', name: prop.name, start, end };
      }
      if (typeof prop.value === 'string') {
        const quote: '"' | "'" = prop.value.includes('"') && !prop.value.includes("'") ? "'" : '"';
        return {
          type: 'attr-static',
          name: prop.name,
          value: prop.value,
          quote,
          start,
          end,
        };
      }
      // ExpressionInfo: detect whether original attribute used quoted interpolation attr="...{x}..."
      const exprStart = prop.value.start;
      const precedingChar = source[exprStart - 1];
      if (precedingChar === '"' || precedingChar === "'") {
        const rawInner = source.slice(prop.value.start, prop.value.end);
        return {
          type: 'attr-interp',
          name: prop.name,
          interpolated: scanInterpolatedAttrSegments(rawInner, prop.value.start, precedingChar, lang),
          start,
          end,
        };
      }
      return {
        type: 'attr-expr',
        name: prop.name,
        expr: makeExprNode(prop.value, lang),
        start,
        end,
      };
    }
    case 'spread':
      return { type: 'spread', expr: makeExprNode(prop.expr, lang), start, end };
    case 'event': {
      const rawSlice = source.slice(start, end);
      const prefix: 'on' | 'on:' = rawSlice.startsWith('on:') ? 'on:' : 'on';
      return {
        type: 'event',
        prefix,
        event: prop.event,
        modifiers: [...prop.modifiers],
        handler: makeExprNode(prop.handler, lang),
        start,
        end,
      };
    }
    case 'class':
      return {
        type: 'class',
        className: prop.className,
        shorthand: Boolean(prop.shorthand),
        expr: makeExprNode(prop.expr, lang),
        start,
        end,
      };
    case 'style':
      return {
        type: 'style',
        property: prop.property,
        ...(prop.unit ? { unit: prop.unit } : {}),
        ...(prop.important ? { important: true } : {}),
        shorthand: Boolean(prop.shorthand),
        expr: makeExprNode(prop.expr, lang),
        start,
        end,
      };
    case 'prop':
      return {
        type: 'prop',
        propName: prop.propName,
        shorthand: Boolean(prop.shorthand),
        expr: makeExprNode(prop.expr, lang),
        start,
        end,
      };
    case 'bind':
      return {
        type: 'bind',
        target: prop.target,
        shorthand: prop.shorthand,
        expr: makeExprNode(prop.expr, lang),
        start,
        end,
      };
    case 'use':
      return {
        type: 'use',
        name: prop.name,
        modifiers: [...prop.modifiers],
        expr: prop.expr ? makeExprNode(prop.expr, lang) : null,
        start,
        end,
      };
    case 'ref':
      return { type: 'ref', expr: makeExprNode(prop.expr, lang), start, end };
    case 'slot-target':
      return { type: 'slot-target', slotName: prop.slotName, start, end };
    case 'transition':
      return {
        type: 'transition',
        direction: prop.direction,
        name: prop.name,
        modifiers: [...prop.modifiers],
        expr: prop.expr ? makeExprNode(prop.expr, lang) : null,
        start,
        end,
      };
    case 'animate':
      return {
        type: 'animate',
        name: prop.name,
        expr: prop.expr ? makeExprNode(prop.expr, lang) : null,
        start,
        end,
      };
    case 'client': {
      const name = `client:${prop.strategy}`;
      if (prop.expr) {
        return {
          type: 'attr-expr',
          name,
          expr: makeExprNode(prop.expr, lang),
          start,
          end,
        };
      }
      if (prop.media !== undefined) {
        const quote: '"' | "'" =
          prop.media.includes('"') && !prop.media.includes("'") ? "'" : '"';
        return {
          type: 'attr-static',
          name,
          value: prop.media,
          quote,
          start,
          end,
        };
      }
      return { type: 'attr-bool', name, start, end };
    }
  }
}

function convertChildren(
  children: TemplateChild[],
  source: string,
  lang: 'ts' | 'js'
): SeaTemplateNodeChild[] {
  return children.map((child) => convertChild(child, source, lang));
}

function convertChild(
  child: TemplateChild,
  source: string,
  lang: 'ts' | 'js'
): SeaTemplateNodeChild {
  const start = child.span.start.offset;
  const end = child.span.end.offset;

  switch (child.kind) {
    case 'element':
      return convertElement(child, source, lang);
    case 'text':
      return { type: 'text', value: child.value, start, end };
    case 'interpolation':
      return { type: 'interpolation', expr: makeExprNode(child.expr, lang), start, end };
    case 'raw-html':
      return { type: 'raw-html', expr: makeExprNode(child.expr, lang), start, end };
    case 'const':
      return { type: 'const', name: child.name, expr: makeExprNode(child.expr, lang), start, end };
    case 'comment':
      return { type: 'comment', value: child.value, start, end };
    case 'if':
      return convertIfBlock(child, source, lang);
    case 'each':
      return convertEachBlock(child, source, lang);
    case 'await':
      return convertAwaitBlock(child, source, lang);
  }
}

function convertCatchBranch(
  branch: BoundaryCatchBranch,
  source: string,
  lang: 'ts' | 'js'
): SeaBoundaryCatchNode {
  return {
    type: 'boundary-catch',
    errorVar: branch.errorVar,
    resetVar: branch.resetVar,
    children: convertChildren(branch.children, source, lang),
    start: branch.span.start.offset,
    end: branch.span.end.offset,
  };
}

function convertElement(
  el: ElementNode,
  source: string,
  lang: 'ts' | 'js'
): SeaElementNode {
  return {
    type: 'element',
    tag: el.tag,
    namespace: el.namespace,
    isComponent: el.isComponent,
    isDynamicComponent: el.isDynamicComponent,
    isSlot: el.isSlot,
    isBoundary: el.isBoundary,
    isPortal: el.isPortal,
    props: el.props.map((p) => convertProp(p, source, lang)),
    children: convertChildren(el.children, source, lang),
    ...(el.catchBranch ? { catchBranch: convertCatchBranch(el.catchBranch, source, lang) } : {}),
    start: el.span.start.offset,
    end: el.span.end.offset,
  };
}

function convertIfBlock(
  node: IfBlockNode,
  source: string,
  lang: 'ts' | 'js'
): SeaIfNode {
  return {
    type: 'if',
    branches: node.branches.map((branch) => ({
      type: 'if-branch' as const,
      test: branch.test ? makeExprNode(branch.test, lang) : null,
      children: convertChildren(branch.children, source, lang),
      start: branch.span.start.offset,
      end: branch.span.end.offset,
    })),
    start: node.span.start.offset,
    end: node.span.end.offset,
  };
}

function convertEachBlock(
  node: EachBlockNode,
  source: string,
  lang: 'ts' | 'js'
): SeaEachNode {
  return {
    type: 'each',
    source: makeExprNode(node.source, lang),
    item: node.item,
    index: node.index,
    key: node.key ? makeExprNode(node.key, lang) : null,
    children: convertChildren(node.children, source, lang),
    elseChildren: node.elseChildren ? convertChildren(node.elseChildren, source, lang) : null,
    start: node.span.start.offset,
    end: node.span.end.offset,
  };
}

function convertAwaitBlock(
  node: AwaitBlockNode,
  source: string,
  lang: 'ts' | 'js'
): SeaAwaitNode {
  return {
    type: 'await',
    expr: makeExprNode(node.expr, lang),
    pendingChildren: node.pendingChildren ? convertChildren(node.pendingChildren, source, lang) : null,
    thenVar: node.thenVar,
    thenChildren: node.thenChildren ? convertChildren(node.thenChildren, source, lang) : null,
    catchVar: node.catchVar,
    catchChildren: node.catchChildren ? convertChildren(node.catchChildren, source, lang) : null,
    shorthand: node.shorthand,
    start: node.span.start.offset,
    end: node.span.end.offset,
  };
}

function extractTopLevelComments(
  source: string,
  blockRanges: Array<{ start: number; end: number }>
): SeaCommentNode[] {
  const sorted = [...blockRanges].sort((a, b) => a.start - b.start);
  const comments: SeaCommentNode[] = [];
  let cursor = 0;

  const scanGap = (gapStart: number, gapEnd: number) => {
    let i = gapStart;
    while (i < gapEnd) {
      if (source.startsWith('<!--', i)) {
        const close = source.indexOf('-->', i + 4);
        const end = close === -1 || close + 3 > gapEnd ? gapEnd : close + 3;
        const inner = source.slice(i + 4, close === -1 ? end : Math.min(close, gapEnd));
        comments.push({
          type: 'comment',
          value: inner,
          start: i,
          end,
        });
        i = end;
        continue;
      }
      i++;
    }
  };

  for (const range of sorted) {
    if (cursor < range.start) {
      scanGap(cursor, range.start);
    }
    cursor = Math.max(cursor, range.end);
  }
  if (cursor < source.length) {
    scanGap(cursor, source.length);
  }

  return comments;
}

function throwIfErrors(diagnostics: CompilerDiagnostic[], label: string): void {
  const firstError = diagnostics.find((d) => d.severity === 'error');
  if (!firstError) return;

  const loc = firstError.span?.start;
  const locSuffix = loc ? ` (${loc.line}:${loc.column})` : '';
  const err = new SyntaxError(
    `[${firstError.code}] ${label}: ${firstError.message}${locSuffix}`
  ) as SyntaxError & {
    loc?: { start: { line: number; column: number } };
  };
  if (loc) {
    err.loc = {
      start: { line: loc.line, column: loc.column },
    };
  }
  throw err;
}

function parseSeaDocument(
  text: string,
  options: ParserOptions<SeaAstNode>
): SeaDocumentAst {
  const filename = options.filepath || 'Component.sea';
  const sfc = parseSfc(text, filename);
  throwIfErrors(sfc.diagnostics, filename);

  const scriptLang: 'ts' | 'js' = sfc.script?.lang ?? 'js';
  const templateDiagnostics: CompilerDiagnostic[] = [];
  const lineMap = new LineMap(text);

  const rawBlocks: Array<{
    order: number;
    start: number;
    end: number;
    node: SeaScriptBlockNode | SeaTemplateBlockNode | SeaStyleBlockNode;
  }> = [];

  if (sfc.script) {
    rawBlocks.push({
      order: 0,
      start: sfc.script.span.start.offset,
      end: sfc.script.span.end.offset,
      node: {
        type: 'script-block',
        lang: sfc.script.lang,
        attrs: { ...sfc.script.attrs },
        content: sfc.script.content,
        leadingComments: [],
        start: sfc.script.span.start.offset,
        end: sfc.script.span.end.offset,
      },
    });
  }

  if (sfc.template) {
    const templateAst = parseTemplate(
      sfc.template.content,
      sfc.template.contentStart,
      lineMap,
      filename,
      templateDiagnostics
    );
    throwIfErrors(templateDiagnostics, filename);

    rawBlocks.push({
      order: 1,
      start: sfc.template.span.start.offset,
      end: sfc.template.span.end.offset,
      node: {
        type: 'template-block',
        attrs: { ...sfc.template.attrs },
        children: convertChildren(templateAst.children, text, scriptLang),
        leadingComments: [],
        start: sfc.template.span.start.offset,
        end: sfc.template.span.end.offset,
      },
    });
  }

  for (let i = 0; i < sfc.styles.length; i++) {
    const style = sfc.styles[i]!;
    rawBlocks.push({
      order: 2 + i * 0.001,
      start: style.span.start.offset,
      end: style.span.end.offset,
      node: {
        type: 'style-block',
        lang: style.lang,
        attrs: { ...style.attrs },
        content: style.content,
        leadingComments: [],
        start: style.span.start.offset,
        end: style.span.end.offset,
      },
    });
  }

  const topComments = extractTopLevelComments(
    text,
    rawBlocks.map((b) => ({ start: b.start, end: b.end }))
  );

  // Attach comments immediately preceding a source block to that block; trailing comments stay at EOF.
  const sortedBySource = [...rawBlocks].sort((a, b) => a.start - b.start);
  const trailingComments: SeaCommentNode[] = [];
  for (const comment of topComments) {
    const targetBlock = sortedBySource.find((b) => b.start > comment.start);
    if (targetBlock) {
      targetBlock.node.leadingComments.push(comment);
    } else {
      trailingComments.push(comment);
    }
  }

  // Uniform SFC section order across team codebases: <script>, <template>, <style>
  const canonicalBlocks = [...rawBlocks]
    .sort((a, b) => a.order - b.order)
    .map((b) => b.node);

  return {
    type: 'sea-document',
    blocks: canonicalBlocks,
    trailingComments,
    start: 0,
    end: text.length,
  };
}

function formatOpenBlockAttrs(attrs: Record<string, string | true>): string {
  const entries = Object.entries(attrs);
  if (entries.length === 0) return '';
  return entries
    .map(([key, value]) => {
      if (value === true) return ` ${key}`;
      const escaped = value.replace(/"/g, '&quot;');
      return ` ${key}="${escaped}"`;
    })
    .join('');
}

function printCommentDoc(comment: SeaCommentNode): Doc {
  const trimmed = comment.value.trim();
  if (!trimmed) return '<!-- -->';
  if (!trimmed.includes('\n')) {
    return `<!-- ${trimmed} -->`;
  }
  const lines = comment.value.replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  return ['<!--', hardline, join(hardline, lines.map((l) => l.trimEnd())), hardline, '-->'];
}

function printIndentedLinesRaw(raw: string, indentCode: boolean): Doc {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  if (lines.length === 0) return '';

  // Dedent minimum common indentation
  let minIndent = Infinity;
  for (const l of lines) {
    if (l.trim() === '') continue;
    const match = /^[ \t]*/.exec(l);
    if (match) minIndent = Math.min(minIndent, match[0].length);
  }
  const dedented =
    Number.isFinite(minIndent) && minIndent > 0
      ? lines.map((l) => (l.trim() === '' ? '' : l.slice(minIndent).trimEnd()))
      : lines.map((l) => l.trimEnd());

  const body = join(hardline, dedented);
  return indentCode ? [indent([hardline, body]), hardline] : [hardline, body, hardline];
}

function isPureWhitespace(text: string): boolean {
  return !/[^\s]/.test(text);
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

function normalizeTextContent(raw: string): {
  text: string;
  hasLeadingSpace: boolean;
  hasTrailingSpace: boolean;
  containsNewline: boolean;
} {
  const normalized = raw.replace(/\r\n/g, '\n');
  const leadingMatch = /^([ \t\n]*)/.exec(normalized)?.[1] ?? '';
  const trailingMatch = /([ \t\n]*)$/.exec(normalized)?.[1] ?? '';

  const hasLeadingSpace = leadingMatch.length > 0 && !leadingMatch.includes('\n');
  const hasTrailingSpace = trailingMatch.length > 0 && !trailingMatch.includes('\n');
  const core = normalized.trim().replace(/\s+/g, ' ');

  return {
    text: core,
    hasLeadingSpace,
    hasTrailingSpace,
    containsNewline: normalized.includes('\n'),
  };
}

function shouldForceBlockChildren(node: SeaElementNode): boolean {
  if (node.catchBranch) return true;
  if (node.children.length === 0) return false;

  let blockishCount = 0;
  for (const child of node.children) {
    if (
      child.type === 'if' ||
      child.type === 'each' ||
      child.type === 'await' ||
      child.type === 'const' ||
      child.type === 'comment'
    ) {
      return true;
    }
    if (child.type === 'text' && child.value.includes('\n')) {
      return true;
    }
    if (child.type === 'element' || child.type === 'raw-html') {
      blockishCount++;
    }
  }

  if (blockishCount >= 2 && !INLINE_FLOW_CONTAINERS.has(node.tag.toLowerCase())) {
    return true;
  }

  return false;
}

function buildInlineChildrenDoc(
  children: SeaTemplateNodeChild[],
  printChild: (idx: number) => Doc,
  preserveEdgeSpace = false
): { parts: Doc[]; hasTextOrInline: boolean } {
  const parts: Doc[] = [];
  let hasTextOrInline = false;

  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (child.type === 'text') {
      if (isPureWhitespace(child.value)) {
        const isEdge = i === 0 || i === children.length - 1;
        if (!isEdge || preserveEdgeSpace) {
          parts.push(' ');
          hasTextOrInline = true;
        }
        continue;
      }
      const info = normalizeTextContent(child.value);
      const isFirst = i === 0;
      const isLast = i === children.length - 1;
      const lead = (!isFirst || preserveEdgeSpace) && info.hasLeadingSpace ? ' ' : '';
      const trail = (!isLast || preserveEdgeSpace) && info.hasTrailingSpace ? ' ' : '';
      parts.push(`${lead}${info.text}${trail}`);
      hasTextOrInline = true;
      continue;
    }
    parts.push(printChild(i));
    if (child.type === 'interpolation' || child.type === 'raw-html') {
      hasTextOrInline = true;
    }
  }

  return { parts, hasTextOrInline };
}

interface BlockSegment {
  doc: Doc;
  blankLineBefore: boolean;
}

function buildBlockChildrenDoc(
  children: SeaTemplateNodeChild[],
  printChild: (idx: number) => Doc
): Doc | null {
  // Collapse whitespace-only text nodes into structural breaks (preserving at most 1 blank line),
  // while keeping inline text runs (`<span>A</span> {b}` or `Label:\n <input />`) joined cleanly on lines.
  const segments: BlockSegment[] = [];
  let pendingBlankLine = false;
  let inlineBuffer: Doc[] = [];
  let inlineLineHasStartText = false;

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const combined: Doc = inlineBuffer.length === 1 ? inlineBuffer[0]! : inlineBuffer;
    segments.push({
      doc: combined,
      blankLineBefore: pendingBlankLine,
    });
    inlineBuffer = [];
    inlineLineHasStartText = false;
    pendingBlankLine = false;
  };

  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;

    if (child.type === 'text') {
      if (isPureWhitespace(child.value)) {
        const nlCount = countNewlines(child.value);
        if (nlCount >= 1) {
          const hadBuffer = inlineBuffer.length > 0;
          flushInline();
          if (nlCount >= 2 && (segments.length > 0 || hadBuffer)) {
            pendingBlankLine = true;
          }
        } else if (inlineBuffer.length > 0 && i < children.length - 1) {
          inlineBuffer.push(' ');
        }
        continue;
      }

      const raw = child.value.replace(/\r\n/g, '\n');
      const leadingNl = raw.startsWith('\n') || /^\s*\n/.test(raw);
      const trailingNl = raw.endsWith('\n') || /\n\s*$/.test(raw);
      const leadingNlCount = countNewlines(/^\s*/.exec(raw)?.[0] ?? '');

      if (leadingNl && inlineBuffer.length > 0) {
        flushInline();
      }
      if (leadingNlCount >= 2 && segments.length > 0) {
        pendingBlankLine = true;
      }

      const info = normalizeTextContent(raw);
      if (info.text.length > 0) {
        const lead =
          !leadingNl && inlineBuffer.length > 0 && info.hasLeadingSpace ? ' ' : '';
        const trail = !trailingNl && info.hasTrailingSpace ? ' ' : '';
        inlineBuffer.push(`${lead}${info.text}${trail}`);
        inlineLineHasStartText = true;
      }

      if (trailingNl) {
        const trailingNlCount = countNewlines(/\s*$/.exec(raw)?.[0] ?? '');
        flushInline();
        if (trailingNlCount >= 2 && segments.length > 0) {
          pendingBlankLine = true;
        }
      }
      continue;
    }

    const isInlineChild =
      child.type === 'interpolation' ||
      child.type === 'raw-html' ||
      (child.type === 'element' &&
        inlineLineHasStartText &&
        INLINE_FLOW_CONTAINERS.has(child.tag.toLowerCase()));

    if (isInlineChild) {
      inlineBuffer.push(printChild(i));
      continue;
    }

    if (inlineBuffer.length > 0) {
      // e.g. `Accent color:` followed inline by `<input />` or newline
      flushInline();
    }

    segments.push({
      doc: printChild(i),
      blankLineBefore: pendingBlankLine,
    });
    pendingBlankLine = false;
  }

  flushInline();

  if (segments.length === 0) return null;

  const docs: Doc[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (i > 0) {
      docs.push(seg.blankLineBefore ? [hardline, hardline] : hardline);
    }
    docs.push(seg.doc);
  }
  return docs;
}

function shouldSelfCloseElement(node: SeaElementNode): boolean {
  if (
    !node.isComponent &&
    !node.isDynamicComponent &&
    !node.isSlot &&
    !node.isPortal &&
    isVoidElement(node.tag)
  ) {
    return true;
  }
  if (node.children.length > 0 || node.catchBranch) return false;
  if (node.isComponent || node.isSlot || node.isDynamicComponent || node.isPortal) return true;
  if (node.namespace === 'svg' && node.tag.toLowerCase() !== 'svg') return true;
  return false;
}

function printRawChildren(
  children: SeaTemplateNodeChild[],
  printChild: (idx: number) => Doc
): Doc {
  const parts: Doc[] = [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    if (child.type === 'text') {
      parts.push(child.value);
    } else {
      parts.push(printChild(i));
    }
  }
  return parts;
}

function printPropNode(
  path: AstPath<any>,
  print: (selector?: string | number | Array<string | number> | AstPath<any>) => Doc
): Doc {
  const prop = path.node as SeaPropNode;
  switch (prop.type) {
    case 'attr-bool':
      return prop.name;
    case 'attr-shorthand':
      return `{${prop.name}}`;
    case 'attr-static':
      return `${prop.name}=${prop.quote}${prop.value}${prop.quote}`;
    case 'attr-interp':
      return [`${prop.name}=`, path.call(print, 'interpolated')];
    case 'attr-expr':
      return [`${prop.name}={`, path.call(print, 'expr'), '}'];
    case 'spread':
      return ['{...', path.call(print, 'expr'), '}'];
    case 'event': {
      const mods = prop.modifiers.length > 0 ? `|${prop.modifiers.join('|')}` : '';
      return [`${prop.prefix}${prop.event}${mods}={`, path.call(print, 'handler'), '}'];
    }
    case 'class':
      return prop.shorthand
        ? `class:${prop.className}`
        : [`class:${prop.className}={`, path.call(print, 'expr'), '}'];
    case 'style': {
      const unitSuffix = prop.unit ? `.${prop.unit}` : '';
      const impSuffix = prop.important ? '|important' : '';
      const name = `style:${prop.property}${unitSuffix}${impSuffix}`;
      return prop.shorthand ? name : [`${name}={`, path.call(print, 'expr'), '}'];
    }
    case 'prop':
      return prop.shorthand
        ? `prop:${prop.propName}`
        : [`prop:${prop.propName}={`, path.call(print, 'expr'), '}'];
    case 'bind':
      return prop.shorthand
        ? `bind:${prop.target}`
        : [`bind:${prop.target}={`, path.call(print, 'expr'), '}'];
    case 'use': {
      const mods = prop.modifiers.length > 0 ? `|${prop.modifiers.join('|')}` : '';
      return prop.expr
        ? [`use:${prop.name}${mods}={`, path.call(print, 'expr'), '}']
        : `use:${prop.name}${mods}`;
    }
    case 'ref':
      return ['ref={', path.call(print, 'expr'), '}'];
    case 'slot-target':
      return `slot="${prop.slotName.replace(/"/g, '&quot;')}"`;
    case 'transition': {
      const prefix = prop.direction === 'both' ? 'transition' : prop.direction;
      const mods = prop.modifiers.length > 0 ? `|${prop.modifiers.join('|')}` : '';
      return prop.expr
        ? [`${prefix}:${prop.name}${mods}={`, path.call(print, 'expr'), '}']
        : `${prefix}:${prop.name}${mods}`;
    }
    case 'animate':
      return prop.expr
        ? [`animate:${prop.name}={`, path.call(print, 'expr'), '}']
        : `animate:${prop.name}`;
  }
}

export const languages: SupportLanguage[] = [
  {
    name: 'Sea',
    parsers: ['sea'],
    extensions: ['.sea'],
    vscodeLanguageIds: ['sea', 'html'],
  },
];

export const options: SupportOptions = {
  seaIndentScriptAndStyle: {
    type: 'boolean',
    category: 'Sea',
    default: true,
    description: 'Indent code inside <script> and <style> blocks in .sea files.',
  },
};

export const defaultOptions: Partial<Options> = {
  seaIndentScriptAndStyle: true,
};

export const parsers: Record<string, Parser<any>> = {
  sea: {
    parse: parseSeaDocument as Parser<any>['parse'],
    astFormat: 'sea-ast',
    locStart: (node: SeaAstNode) => node.start,
    locEnd: (node: SeaAstNode) => node.end,
  },
};

const seaPrinter: Printer<any> = {
  getVisitorKeys(node: SeaAstNode) {
    switch (node.type) {
      case 'sea-document':
        return ['blocks', 'trailingComments'];
      case 'script-block':
        return ['leadingComments'];
      case 'template-block':
        return ['leadingComments', 'children'];
      case 'style-block':
        return ['leadingComments'];
      case 'element':
        return ['props', 'children', 'catchBranch'];
      case 'boundary-catch':
        return ['children'];
      case 'if':
        return ['branches'];
      case 'if-branch':
        return ['test', 'children'];
      case 'each':
        return ['source', 'key', 'children', 'elseChildren'];
      case 'await':
        return ['expr', 'pendingChildren', 'thenChildren', 'catchChildren'];
      case 'attr-interp':
        return ['interpolated'];
      case 'sea-interpolated-attr':
        return ['parts'];
      case 'attr-expr':
      case 'spread':
      case 'class':
      case 'style':
      case 'prop':
      case 'bind':
      case 'use':
      case 'ref':
      case 'transition':
      case 'animate':
      case 'interpolation':
      case 'raw-html':
      case 'const':
      case 'sea-attr-expr':
        return ['expr'];
      case 'event':
        return ['handler'];
      default:
        return [];
    }
  },

  embed(path: AstPath<any>) {
    const node = path.node as SeaAstNode;
    if (!node || typeof node !== 'object') return null;

    if (node.type === 'script-block') {
      if (node.content.trim() === '') return null;
      return async (textToDoc, _print, _path, options) => {
        const parser = node.lang === 'ts' ? 'typescript' : 'babel';
        try {
          const embedded = stripTrailingHardline(
            await textToDoc(node.content, { parser })
          );
          const indentBlocks = options.seaIndentScriptAndStyle !== false;
          const attrStr = formatOpenBlockAttrs(node.attrs);
          const lead =
            node.leadingComments.length > 0
              ? [join(hardline, node.leadingComments.map(printCommentDoc)), hardline]
              : [];
          return [
            ...lead,
            `<script${attrStr}>`,
            indentBlocks ? [indent([hardline, embedded]), hardline] : [hardline, embedded, hardline],
            '</script>',
          ];
        } catch {
          return undefined;
        }
      };
    }

    if (node.type === 'style-block') {
      if (node.content.trim() === '') return null;
      const styleLang = node.lang?.toLowerCase();
      if (styleLang && styleLang !== 'css' && styleLang !== 'scss' && styleLang !== 'less') {
        return null;
      }
      const parser = styleLang === 'scss' ? 'scss' : styleLang === 'less' ? 'less' : 'css';
      return async (textToDoc, _print, _path, options) => {
        try {
          const embedded = stripTrailingHardline(
            await textToDoc(node.content, { parser })
          );
          const indentBlocks = options.seaIndentScriptAndStyle !== false;
          const attrStr = formatOpenBlockAttrs(node.attrs);
          const lead =
            node.leadingComments.length > 0
              ? [join(hardline, node.leadingComments.map(printCommentDoc)), hardline]
              : [];
          return [
            ...lead,
            `<style${attrStr}>`,
            indentBlocks ? [indent([hardline, embedded]), hardline] : [hardline, embedded, hardline],
            '</style>',
          ];
        } catch {
          return undefined;
        }
      };
    }

    if (node.type === 'sea-expr') {
      return async (textToDoc) => {
        const exprText = node.code.trim();
        if (!exprText) return '';
        const parser = node.lang === 'js' ? '__js_expression' : '__ts_expression';
        try {
          return stripTrailingHardline(await textToDoc(exprText, { parser }));
        } catch {
          return exprText;
        }
      };
    }

    return null;
  },

  print(path: AstPath<any>, options: ParserOptions<any>, print) {
    const node = path.node as SeaAstNode;

    switch (node.type) {
      case 'sea-document': {
        const blockDocs = path.map(print, 'blocks');
        const parts: Doc[] = [];
        if (blockDocs.length > 0) {
          parts.push(join([hardline, hardline], blockDocs));
        }
        if (node.trailingComments.length > 0) {
          const trailingDocs = path.map(print, 'trailingComments');
          if (parts.length > 0) parts.push(hardline, hardline);
          parts.push(join(hardline, trailingDocs));
        }
        if (parts.length > 0) parts.push(hardline);
        return parts;
      }

      case 'script-block': {
        // Fallback when empty or script parser failed
        const indentBlocks = options.seaIndentScriptAndStyle !== false;
        const attrStr = formatOpenBlockAttrs(node.attrs);
        const lead =
          node.leadingComments.length > 0
            ? [join(hardline, path.map(print, 'leadingComments')), hardline]
            : [];
        return [
          ...lead,
          `<script${attrStr}>`,
          printIndentedLinesRaw(node.content, indentBlocks),
          '</script>',
        ];
      }

      case 'style-block': {
        // Fallback when empty or custom style preprocessor lang
        const indentBlocks = options.seaIndentScriptAndStyle !== false;
        const attrStr = formatOpenBlockAttrs(node.attrs);
        const lead =
          node.leadingComments.length > 0
            ? [join(hardline, path.map(print, 'leadingComments')), hardline]
            : [];
        return [
          ...lead,
          `<style${attrStr}>`,
          printIndentedLinesRaw(node.content, indentBlocks),
          '</style>',
        ];
      }

      case 'template-block': {
        const attrStr = formatOpenBlockAttrs(node.attrs);
        const lead =
          node.leadingComments.length > 0
            ? [join(hardline, path.map(print, 'leadingComments')), hardline]
            : [];
        const body = buildBlockChildrenDoc(node.children, (idx) =>
          path.call(print, 'children', idx)
        );
        if (!body) {
          return [...lead, `<template${attrStr}></template>`];
        }
        return [
          ...lead,
          `<template${attrStr}>`,
          indent([hardline, body]),
          hardline,
          '</template>',
        ];
      }

      case 'element': {
        const selfClose = shouldSelfCloseElement(node);
        const propDocs = path.map(print, 'props');
        const singleAttrBreak = Boolean(options.singleAttributePerLine) && propDocs.length > 1;

        const openTag: Doc =
          propDocs.length === 0
            ? `<${node.tag}${selfClose ? ' />' : '>'}`
            : group(
                [
                  `<${node.tag}`,
                  indent([
                    singleAttrBreak ? hardline : line,
                    join(singleAttrBreak ? hardline : line, propDocs),
                  ]),
                  selfClose
                    ? [line, '/>']
                    : options.bracketSameLine
                      ? '>'
                      : [softline, '>'],
                ],
                { shouldBreak: singleAttrBreak }
              );

        if (selfClose) {
          return openTag;
        }

        if (node.children.length === 0 && !node.catchBranch) {
          return [openTag, `</${node.tag}>`];
        }

        if (RAW_TEXT_ELEMENTS.has(node.tag.toLowerCase())) {
          return [
            openTag,
            printRawChildren(node.children, (idx) => path.call(print, 'children', idx)),
            `</${node.tag}>`,
          ];
        }

        const forceBlock = shouldForceBlockChildren(node);
        if (forceBlock) {
          const body = buildBlockChildrenDoc(node.children, (idx) =>
            path.call(print, 'children', idx)
          );
          const catchDoc = node.catchBranch ? path.call(print, 'catchBranch') : null;
          if (!body && !catchDoc) {
            return [openTag, `</${node.tag}>`];
          }
          return [
            openTag,
            body ? indent([hardline, body]) : '',
            catchDoc ? [hardline, catchDoc] : '',
            hardline,
            `</${node.tag}>`,
          ];
        }

        const preserveEdge = PHRASING_INLINE_TAGS.has(node.tag.toLowerCase());
        const inline = buildInlineChildrenDoc(
          node.children,
          (idx) => path.call(print, 'children', idx),
          preserveEdge
        );
        if (inline.parts.length === 0) {
          return [openTag, `</${node.tag}>`];
        }

        return group([
          openTag,
          indent([softline, ...inline.parts]),
          softline,
          `</${node.tag}>`,
        ]);
      }

      case 'text':
        return node.value;

      case 'interpolation':
        return ['{', path.call(print, 'expr'), '}'];

      case 'raw-html':
        return ['{@html ', path.call(print, 'expr'), '}'];

      case 'const':
        return [`{@const ${node.name} = `, path.call(print, 'expr'), '}'];

      case 'comment':
        return printCommentDoc(node);

      case 'if': {
        const parts: Doc[] = [];
        for (let i = 0; i < node.branches.length; i++) {
          const branch = node.branches[i]!;
          if (i === 0) {
            parts.push('{#if ', path.call(print, 'branches', i, 'test'), '}');
          } else if (branch.test !== null) {
            parts.push(hardline, '{:else if ', path.call(print, 'branches', i, 'test'), '}');
          } else {
            parts.push(hardline, '{:else}');
          }

          const body = buildBlockChildrenDoc(branch.children, (childIdx) =>
            path.call(print, 'branches', i, 'children', childIdx)
          );
          if (body) {
            parts.push(indent([hardline, body]));
          }
        }
        parts.push(hardline, '{/if}');
        return parts;
      }

      case 'each': {
        const parts: Doc[] = [
          '{#each ',
          path.call(print, 'source'),
          ' as ',
          node.item,
          node.index ? `, ${node.index}` : '',
        ];
        if (node.key) {
          parts.push(' (', path.call(print, 'key'), ')');
        }
        parts.push('}');

        const body = buildBlockChildrenDoc(node.children, (childIdx) =>
          path.call(print, 'children', childIdx)
        );
        if (body) {
          parts.push(indent([hardline, body]));
        }

        if (node.elseChildren !== null) {
          parts.push(hardline, '{:else}');
          const elseBody = buildBlockChildrenDoc(node.elseChildren, (childIdx) =>
            path.call(print, 'elseChildren', childIdx)
          );
          if (elseBody) {
            parts.push(indent([hardline, elseBody]));
          }
        }

        parts.push(hardline, '{/each}');
        return parts;
      }

      case 'boundary-catch': {
        const catchParams = [node.errorVar, node.resetVar].filter(Boolean).join(', ');
        const header = catchParams ? `{:catch ${catchParams}}` : '{:catch}';
        const catchBody = buildBlockChildrenDoc(node.children, (childIdx) =>
          path.call(print, 'children', childIdx)
        );
        return catchBody ? [header, indent([hardline, catchBody])] : header;
      }

      case 'await': {
        const parts: Doc[] = ['{#await ', path.call(print, 'expr')];
        if (node.shorthand === 'then') {
          parts.push(node.thenVar ? ` then ${node.thenVar}` : ' then', '}');
          if (node.thenChildren) {
            const body = buildBlockChildrenDoc(node.thenChildren, (idx) =>
              path.call(print, 'thenChildren', idx)
            );
            if (body) parts.push(indent([hardline, body]));
          }
          if (node.catchChildren !== null) {
            parts.push(hardline, node.catchVar ? `{:catch ${node.catchVar}}` : '{:catch}');
            const catchBody = buildBlockChildrenDoc(node.catchChildren, (idx) =>
              path.call(print, 'catchChildren', idx)
            );
            if (catchBody) parts.push(indent([hardline, catchBody]));
          }
        } else if (node.shorthand === 'catch') {
          parts.push(node.catchVar ? ` catch ${node.catchVar}` : ' catch', '}');
          if (node.catchChildren) {
            const catchBody = buildBlockChildrenDoc(node.catchChildren, (idx) =>
              path.call(print, 'catchChildren', idx)
            );
            if (catchBody) parts.push(indent([hardline, catchBody]));
          }
        } else {
          parts.push('}');
          if (node.pendingChildren !== null) {
            const pendingBody = buildBlockChildrenDoc(node.pendingChildren, (idx) =>
              path.call(print, 'pendingChildren', idx)
            );
            if (pendingBody) parts.push(indent([hardline, pendingBody]));
          }
          if (node.thenChildren !== null) {
            parts.push(hardline, node.thenVar ? `{:then ${node.thenVar}}` : '{:then}');
            const thenBody = buildBlockChildrenDoc(node.thenChildren, (idx) =>
              path.call(print, 'thenChildren', idx)
            );
            if (thenBody) parts.push(indent([hardline, thenBody]));
          }
          if (node.catchChildren !== null) {
            parts.push(hardline, node.catchVar ? `{:catch ${node.catchVar}}` : '{:catch}');
            const catchBody = buildBlockChildrenDoc(node.catchChildren, (idx) =>
              path.call(print, 'catchChildren', idx)
            );
            if (catchBody) parts.push(indent([hardline, catchBody]));
          }
        }
        parts.push(hardline, '{/await}');
        return parts;
      }

      case 'sea-interpolated-attr': {
        const resolvedParts = node.parts.map((part, idx) => {
          if (part.type === 'sea-attr-text') return part.value;
          return ['{', path.call(print, 'parts', idx, 'expr'), '}'];
        });
        return [node.quote, ...resolvedParts, node.quote];
      }

      case 'sea-expr':
        return node.code.trim();

      default: {
        // SeaPropNode
        return printPropNode(path, print);
      }
    }
  },
};

export const printers: Record<string, Printer<any>> = {
  'sea-ast': seaPrinter,
};

export const seaPlugin: Plugin<any> = {
  languages,
  parsers,
  printers,
  options,
  defaultOptions,
};

export async function formatSea(
  code: string,
  userOptions: Options = {}
): Promise<string> {
  const existingPlugins = Array.isArray(userOptions.plugins) ? userOptions.plugins : [];
  return prettierFormat(code, {
    ...userOptions,
    parser: 'sea',
    plugins: [...existingPlugins, seaPlugin],
  });
}

export default seaPlugin;
