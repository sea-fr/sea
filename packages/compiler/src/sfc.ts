import type { CompilerDiagnostic, SourcePosition, SourceSpan } from '@sea/shared';
import type { ParsedSfc, SfcScriptBlock, SfcStyleBlock, SfcTemplateBlock } from './types';

export class LineMap {
  private readonly lineStarts: number[];

  constructor(private readonly source: string) {
    const starts = [0];
    for (let i = 0; i < source.length; i++) {
      if (source.charCodeAt(i) === 10 /* \n */) {
        starts.push(i + 1);
      }
    }
    this.lineStarts = starts;
  }

  positionAt(offset: number): SourcePosition {
    const clamped = Math.max(0, Math.min(offset, this.source.length));
    const starts = this.lineStarts;
    let lo = 0;
    let hi = starts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid]! <= clamped) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const lineIdx = Math.max(0, hi);
    return {
      line: lineIdx + 1,
      column: clamped - starts[lineIdx]! + 1,
      offset: clamped,
    };
  }

  spanAt(startOffset: number, endOffset: number): SourceSpan {
    return {
      start: this.positionAt(startOffset),
      end: this.positionAt(endOffset),
    };
  }
}

function parseOpenTagAttrs(rawAttrs: string): Record<string, string | true> {
  const attrs: Record<string, string | true> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(rawAttrs)) !== null) {
    const name = match[1];
    if (!name) continue;
    const val = match[2] ?? match[3] ?? match[4];
    attrs[name] = val !== undefined ? val : true;
  }
  return attrs;
}

const REGEX_PREV_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'default',
  'delete',
  'void',
  'typeof',
  'in',
  'instanceof',
  'new',
  'await',
  'yield',
  'else',
  'do',
  'of',
  'export',
  'extends',
]);

const STMT_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function findScriptClosingTag(
  source: string,
  searchFrom: number
): { closeStart: number; closeEnd: number } | null {
  let i = searchFrom;
  let canStartRegex = true;
  let prevWasDot = false;
  let pendingStmtParenKeyword = false;
  const parenStack: boolean[] = [];
  const templateBraceDepths: number[] = [];

  const scanTemplateBody = (start: number): number => {
    let j = start;
    while (j < source.length) {
      const c = source[j]!;
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '$' && source[j + 1] === '{') {
        templateBraceDepths.push(1);
        canStartRegex = true;
        prevWasDot = false;
        pendingStmtParenKeyword = false;
        return j + 2;
      }
      if (c === '`') {
        canStartRegex = false;
        prevWasDot = false;
        pendingStmtParenKeyword = false;
        return j + 1;
      }
      j++;
    }
    return source.length;
  };

  while (i < source.length) {
    const ch = source[i]!;

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      canStartRegex = false;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (ch === '`') {
      i = scanTemplateBody(i + 1);
      continue;
    }

    if (ch === '/') {
      const next = source[i + 1];
      if (next === '/') {
        const nl = source.indexOf('\n', i + 2);
        i = nl === -1 ? source.length : nl + 1;
        continue;
      }
      if (next === '*') {
        const end = source.indexOf('*/', i + 2);
        i = end === -1 ? source.length : end + 2;
        continue;
      }
      if (next === '=') {
        i += 2;
        canStartRegex = true;
        prevWasDot = false;
        pendingStmtParenKeyword = false;
        continue;
      }
      if (canStartRegex) {
        let j = i + 1;
        let inCharClass = false;
        let closed = false;
        while (j < source.length) {
          const rc = source[j]!;
          if (rc === '\\') {
            const escaped = source[j + 1];
            if (escaped === '\n' || escaped === '\r') break;
            j += 2;
            continue;
          }
          if (rc === '\n' || rc === '\r') break;
          if (rc === '[') {
            inCharClass = true;
            j++;
            continue;
          }
          if (rc === ']') {
            inCharClass = false;
            j++;
            continue;
          }
          if (rc === '/' && !inCharClass) {
            j++;
            while (j < source.length && /[a-zA-Z0-9_$]/.test(source[j]!)) {
              j++;
            }
            closed = true;
            break;
          }
          j++;
        }
        if (closed) {
          i = j;
          canStartRegex = false;
          prevWasDot = false;
          pendingStmtParenKeyword = false;
          continue;
        }
      }
      i++;
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (
      ch === '<' &&
      templateBraceDepths.length === 0 &&
      source.slice(i, i + 8).toLowerCase() === '</script'
    ) {
      const gt = source.indexOf('>', i + 8);
      if (gt !== -1 && /^\s*$/.test(source.slice(i + 8, gt))) {
        return { closeStart: i, closeEnd: gt + 1 };
      }
    }

    if (ch === '{') {
      if (templateBraceDepths.length > 0) {
        templateBraceDepths[templateBraceDepths.length - 1]!++;
      }
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === '}') {
      if (templateBraceDepths.length > 0) {
        const nextDepth = templateBraceDepths[templateBraceDepths.length - 1]! - 1;
        if (nextDepth === 0) {
          templateBraceDepths.pop();
          i = scanTemplateBody(i + 1);
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1] = nextDepth;
      }
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === '(') {
      parenStack.push(pendingStmtParenKeyword);
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === ')') {
      canStartRegex = parenStack.pop() ?? false;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === '[') {
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === ']') {
      canStartRegex = false;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      i++;
      continue;
    }

    if (ch === '?' && source[i + 1] === '.' && !/[0-9]/.test(source[i + 2] ?? '')) {
      i += 2;
      canStartRegex = false;
      prevWasDot = true;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (ch === '.' && source.startsWith('...', i)) {
      i += 3;
      canStartRegex = true;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      if (ch === '.') i++;
      while (i < source.length) {
        const nc = source[i]!;
        if ((nc === 'e' || nc === 'E') && (source[i + 1] === '+' || source[i + 1] === '-')) {
          i += 2;
          continue;
        }
        if (/[0-9a-zA-Z_.]/.test(nc)) {
          i++;
          continue;
        }
        break;
      }
      canStartRegex = false;
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (ch === '.') {
      i++;
      canStartRegex = false;
      prevWasDot = true;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (ch === '+' || ch === '-') {
      if (source[i + 1] === ch) {
        i += 2;
        canStartRegex = false;
      } else {
        i += source[i + 1] === '=' ? 2 : 1;
        canStartRegex = true;
      }
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < source.length && /[a-zA-Z0-9_$]/.test(source[i]!)) {
        i++;
      }
      const word = source.slice(start, i);
      if (!prevWasDot && REGEX_PREV_KEYWORDS.has(word)) {
        canStartRegex = true;
        pendingStmtParenKeyword = false;
      } else if (!prevWasDot && STMT_PAREN_KEYWORDS.has(word)) {
        canStartRegex = false;
        pendingStmtParenKeyword = true;
      } else {
        canStartRegex = false;
        pendingStmtParenKeyword = false;
      }
      prevWasDot = false;
      continue;
    }

    if (ch === '!') {
      if (source[i + 1] === '=') {
        i += source[i + 2] === '=' ? 3 : 2;
        canStartRegex = true;
      } else {
        i++;
      }
      prevWasDot = false;
      pendingStmtParenKeyword = false;
      continue;
    }

    canStartRegex = true;
    prevWasDot = false;
    pendingStmtParenKeyword = false;
    i++;
  }

  return null;
}

/**
 * Finds the matching closing tag offset (`</tag>`) starting from `searchFrom`.
 * For `<template>`, tracks nested `<template>` open/close tags.
 * For `<script>`, runs a context-aware JS/TS scanner handling regex literals, template literals, strings, and comments.
 * For `<style>`, skips string literals & comments so `</style>` inside strings/comments doesn't break parsing.
 */
function findClosingTag(
  source: string,
  tagName: 'script' | 'template' | 'style',
  searchFrom: number
): { closeStart: number; closeEnd: number } | null {
  if (tagName === 'template') {
    let depth = 1;
    let i = searchFrom;
    while (i < source.length) {
      if (source.startsWith('<!--', i)) {
        const endComment = source.indexOf('-->', i + 4);
        i = endComment === -1 ? source.length : endComment + 3;
        continue;
      }
      if (source.startsWith('<template', i)) {
        const nextCh = source[i + 9];
        if (nextCh === '>' || (nextCh !== undefined && /\s/.test(nextCh))) {
          const gt = source.indexOf('>', i + 9);
          if (gt !== -1) {
            if (source[gt - 1] !== '/') depth++;
            i = gt + 1;
            continue;
          }
        }
      }
      if (source.startsWith('</template', i)) {
        const gt = source.indexOf('>', i + 10);
        if (gt !== -1 && /^\s*$/.test(source.slice(i + 10, gt))) {
          depth--;
          if (depth === 0) {
            return { closeStart: i, closeEnd: gt + 1 };
          }
          i = gt + 1;
          continue;
        }
      }
      i++;
    }
    return null;
  }

  if (tagName === 'script') {
    return findScriptClosingTag(source, searchFrom);
  }

  // <style>: scan past quotes/comments for closing tag
  const closeToken = '</style';
  let i = searchFrom;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '/' && source[i + 1] === '/' && (i === searchFrom || /[\s;{}]/.test(source[i - 1]!))) {
      const nl = source.indexOf('\n', i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (source.slice(i, i + closeToken.length).toLowerCase() === closeToken) {
      const gt = source.indexOf('>', i + closeToken.length);
      if (gt !== -1 && /^\s*$/.test(source.slice(i + closeToken.length, gt))) {
        return { closeStart: i, closeEnd: gt + 1 };
      }
    }
    i++;
  }
  return null;
}

export function parseSfc(source: string, filename = 'Component.sea'): ParsedSfc {
  const lineMap = new LineMap(source);
  const diagnostics: CompilerDiagnostic[] = [];

  let script: SfcScriptBlock | null = null;
  let template: SfcTemplateBlock | null = null;
  const styles: SfcStyleBlock[] = [];

  let i = 0;
  while (i < source.length) {
    // Skip whitespace
    if (/\s/.test(source[i]!)) {
      i++;
      continue;
    }

    // Skip HTML comments at top level
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      i = end === -1 ? source.length : end + 3;
      continue;
    }

    if (source[i] === '<') {
      const openMatch = /^<(script|template|style)(\s[^>]*)?>/i.exec(source.slice(i));
      if (openMatch) {
        const tag = openMatch[1]!.toLowerCase() as 'script' | 'template' | 'style';
        const rawAttrs = openMatch[2] ?? '';
        const contentStart = i + openMatch[0].length;
        const closing = findClosingTag(source, tag, contentStart);

        if (!closing) {
          diagnostics.push({
            code: 'SEA103',
            severity: 'error',
            message: `Unclosed <${tag}> block`,
            file: filename,
            span: lineMap.spanAt(i, contentStart),
            hint: `Add </${tag}> to close the block.`,
          });
          break;
        }

        const attrs = parseOpenTagAttrs(rawAttrs);
        const content = source.slice(contentStart, closing.closeStart);
        const span = lineMap.spanAt(i, closing.closeEnd);

        if (tag === 'script') {
          if (script) {
            diagnostics.push({
              code: 'SEA101',
              severity: 'error',
              message: 'A .sea component may contain only one <script> block.',
              file: filename,
              span,
            });
          } else {
            const langAttr = attrs.lang;
            const lang = langAttr === 'ts' || langAttr === 'typescript' ? 'ts' : 'js';
            script = {
              content,
              lang,
              attrs,
              contentStart,
              contentEnd: closing.closeStart,
              span,
            };
          }
        } else if (tag === 'template') {
          if (template) {
            diagnostics.push({
              code: 'SEA102',
              severity: 'error',
              message: 'A .sea component may contain only one <template> block.',
              file: filename,
              span,
            });
          } else {
            template = {
              content,
              attrs,
              contentStart,
              contentEnd: closing.closeStart,
              span,
            };
          }
        } else {
          const styleLang = typeof attrs.lang === 'string' ? attrs.lang.toLowerCase() : undefined;
          styles.push({
            content,
            lang: styleLang,
            global: attrs.global === true || attrs.global === 'true',
            attrs,
            contentStart,
            contentEnd: closing.closeStart,
            span,
          });
        }

        i = closing.closeEnd;
        continue;
      }
    }

    // Unexpected top-level non-whitespace token: advance until next '<'
    const nextLt = source.indexOf('<', i + 1);
    const endPos = nextLt === -1 ? source.length : nextLt;
    const text = source.slice(i, endPos).trim();
    if (text.length > 0) {
      diagnostics.push({
        code: 'SEA104',
        severity: 'warning',
        message: 'Unexpected content outside <script>, <template>, or <style> blocks.',
        file: filename,
        span: lineMap.spanAt(i, endPos),
      });
    }
    i = endPos;
  }

  return {
    filename,
    source,
    script,
    template,
    styles,
    diagnostics,
  };
}
