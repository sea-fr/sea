import {
  isSvgElement,
  isVoidElement,
  type CompilerDiagnostic,
} from '@sea/shared';
import { detectHtml5ParserInvariants } from './html-invariants';
import { LineMap } from './sfc';
import { extractPatternIdentifiers } from './script-analyzer';
import type {
  AnimateDirectiveNode,
  AttributeNode,
  AwaitBlockNode,
  BindDirectiveNode,
  BoundaryCatchBranch,
  ClientDirectiveNode,
  ClientHydrationStrategy,
  ElementNode,
  ElementPropNode,
  EventModifier,
  ExpressionInfo,
  IfBranch,
  TemplateAst,
  TemplateChild,
  TransitionDirectiveNode,
  UseDirectiveNode,
} from './types';

const VALID_CLIENT_STRATEGIES = new Set<ClientHydrationStrategy>([
  'load',
  'idle',
  'visible',
  'media',
  'interaction',
  'only',
]);

const VALID_EVENT_MODIFIERS = new Set<EventModifier>([
  'preventDefault',
  'prevent',
  'stopPropagation',
  'stop',
  'stopImmediate',
  'stopImmediatePropagation',
  'once',
  'capture',
  'passive',
  'self',
  'enter',
  'escape',
  'esc',
  'space',
  'tab',
  'up',
  'down',
  'left',
  'right',
  'backspace',
  'delete',
  'ctrl',
  'shift',
  'alt',
  'meta',
  'cmd',
]);

const RESERVED_BIND_SHORTHANDS = new Set([
  'this',
  'true',
  'false',
  'null',
  'undefined',
  'class',
  'for',
  'in',
  'return',
  'if',
  'else',
]);

function isValidJsIdentifier(name: string): boolean {
  return !RESERVED_BIND_SHORTHANDS.has(name) && /^[a-zA-Z_$][\w$]*$/.test(name);
}

function parseStyleSpec(raw: string): { property: string; unit?: string; important?: boolean } {
  const parts = raw.split('|').filter(Boolean);
  const important = parts.includes('important');
  const base = parts[0] ?? '';
  if (!base.startsWith('--')) {
    const dotIdx = base.lastIndexOf('.');
    if (dotIdx > 0) {
      const unit = base.slice(dotIdx + 1);
      if (unit) {
        return {
          property: base.slice(0, dotIdx),
          unit,
          ...(important ? { important: true } : {}),
        };
      }
    }
  }
  return {
    property: base,
    ...(important ? { important: true } : {}),
  };
}

function makeExpr(
  raw: string,
  absStart: number,
  absEnd: number,
  lineMap: LineMap
): ExpressionInfo {
  const trimmed = raw.trim();
  const leadingWs = raw.length - raw.trimStart().length;
  const trailingWs = raw.length - raw.trimEnd().length;
  const start = absStart + leadingWs;
  const end = Math.max(start, absEnd - trailingWs);
  return {
    raw: trimmed,
    rewritten: trimmed,
    start,
    end,
    span: lineMap.spanAt(start, end),
    dependencies: new Set(),
    isReactive: false,
    isConstant: false,
  };
}

/**
 * Scans from `openBracePos` (which must be `{`) to its matching `}`.
 * Returns the index of the closing `}` or -1 if unbalanced.
 */
const TMPL_REGEX_PREV_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'delete',
  'void',
  'typeof',
  'in',
  'instanceof',
  'new',
  'await',
  'yield',
  'else',
]);

function scanBalancedBraces(src: string, openBracePos: number): number {
  const closeBlockMatch = /^\{\s*\/(?:if|each|await)\s*\}/.exec(src.slice(openBracePos));
  if (closeBlockMatch) {
    return openBracePos + closeBlockMatch[0].length - 1;
  }

  let depth = 0;
  let i = openBracePos;
  let canStartRegex = true;
  let prevWasDot = false;

  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = scanQuote(src, i, ch);
      canStartRegex = false;
      prevWasDot = false;
      continue;
    }
    if (ch === '`') {
      i = scanTemplateLiteral(src, i);
      canStartRegex = false;
      prevWasDot = false;
      continue;
    }
    if (ch === '/') {
      const next = src[i + 1];
      if (next === '/') {
        const nl = src.indexOf('\n', i + 2);
        i = nl === -1 ? src.length : nl + 1;
        continue;
      }
      if (next === '*') {
        const end = src.indexOf('*/', i + 2);
        i = end === -1 ? src.length : end + 2;
        continue;
      }
      if (next !== '=' && canStartRegex) {
        let j = i + 1;
        let inCharClass = false;
        let closed = false;
        while (j < src.length) {
          const rc = src[j]!;
          if (rc === '\\') {
            if (src[j + 1] === '\n' || src[j + 1] === '\r') break;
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
            while (j < src.length && /[a-zA-Z0-9_$]/.test(src[j]!)) j++;
            closed = true;
            break;
          }
          j++;
        }
        if (closed) {
          i = j;
          canStartRegex = false;
          prevWasDot = false;
          continue;
        }
      }
      i += next === '=' ? 2 : 1;
      canStartRegex = true;
      prevWasDot = false;
      continue;
    }
    if (ch === '{') {
      depth++;
      canStartRegex = true;
      prevWasDot = false;
      i++;
      continue;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) return i;
      canStartRegex = true;
      prevWasDot = false;
      i++;
      continue;
    }
    if (ch === '(' || ch === '[') {
      canStartRegex = true;
      prevWasDot = false;
      i++;
      continue;
    }
    if (ch === ')' || ch === ']') {
      canStartRegex = false;
      prevWasDot = false;
      i++;
      continue;
    }
    if (ch === '.' && !src.startsWith('...', i) && !/[0-9]/.test(src[i + 1] ?? '')) {
      canStartRegex = false;
      prevWasDot = true;
      i++;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      if (ch === '.') i++;
      while (i < src.length && /[0-9a-zA-Z_.]/.test(src[i]!)) i++;
      canStartRegex = false;
      prevWasDot = false;
      continue;
    }
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < src.length && /[a-zA-Z0-9_$]/.test(src[i]!)) i++;
      const word = src.slice(start, i);
      canStartRegex = !prevWasDot && TMPL_REGEX_PREV_KEYWORDS.has(word);
      prevWasDot = false;
      continue;
    }
    if (ch === '!' && src[i + 1] !== '=') {
      prevWasDot = false;
      i++;
      continue;
    }
    canStartRegex = true;
    prevWasDot = false;
    i++;
  }
  return -1;
}

function scanQuote(src: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    i++;
  }
  return src.length;
}

function scanTemplateLiteral(src: string, start: number): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '$' && src[i + 1] === '{') {
      const close = scanBalancedBraces(src, i + 1);
      if (close === -1) return src.length;
      i = close + 1;
      continue;
    }
    if (ch === '`') return i + 1;
    i++;
  }
  return src.length;
}

interface ParsedEachHeader {
  sourceRaw: string;
  sourceStartRel: number;
  sourceEndRel: number;
  item: string;
  index: string | null;
  keyRaw: string | null;
  keyStartRel: number;
  keyEndRel: number;
}

function findTopLevelAs(str: string): number {
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      i = (ch === '`' ? scanTemplateLiteral(str, i) : scanQuote(str, i, ch)) - 1;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth--;

    if (
      parenDepth === 0 &&
      bracketDepth === 0 &&
      braceDepth === 0 &&
      /\s/.test(ch) &&
      str.startsWith('as', i + 1) &&
      str[i + 3] !== undefined &&
      /\s/.test(str[i + 3]!)
    ) {
      return i;
    }
  }
  return -1;
}

function parseEachHeader(body: string): ParsedEachHeader | null {
  // Expected: <source> as <item>[, <index>] [(<key>)]
  let keyRaw: string | null = null;
  let keyStartRel = 0;
  let keyEndRel = 0;
  let head = body.trimEnd();

  if (head.endsWith(')')) {
    let depth = 0;
    let openIdx = -1;
    for (let i = head.length - 1; i >= 0; i--) {
      const ch = head[i]!;
      if (ch === ')') depth++;
      else if (ch === '(') {
        depth--;
        if (depth === 0) {
          openIdx = i;
          break;
        }
      }
    }
    if (openIdx > 0) {
      const candidateKey = head.slice(openIdx + 1, -1).trim();
      const beforeParen = head.slice(0, openIdx).trimEnd();
      // Ensure the trailing `(key)` follows `as <item>` rather than being part of `items()`!
      if (findTopLevelAs(beforeParen) !== -1) {
        keyRaw = candidateKey;
        keyStartRel = openIdx + 1;
        keyEndRel = head.length - 1;
        head = beforeParen;
      }
    }
  }

  // Find ` as ` outside brackets/quotes from left to right
  const asIdx = findTopLevelAs(head);
  if (asIdx === -1) return null;

  const sourceRaw = head.slice(0, asIdx).trim();
  if (!sourceRaw) return null;

  const bindingPart = head.slice(asIdx + 3).trim();
  if (!bindingPart) return null;

  // Find top-level comma separating item pattern and index
  let commaIdx = -1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < bindingPart.length; i++) {
    const ch = bindingPart[i]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      i = (ch === '`' ? scanTemplateLiteral(bindingPart, i) : scanQuote(bindingPart, i, ch)) - 1;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth--;

    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0 && ch === ',') {
      commaIdx = i;
      break;
    }
  }

  let item = bindingPart;
  let index: string | null = null;

  if (commaIdx !== -1) {
    item = bindingPart.slice(0, commaIdx).trim();
    index = bindingPart.slice(commaIdx + 1).trim();
    if (!item || !index || !isValidJsIdentifier(index)) {
      return null;
    }
  }

  const boundVars = extractPatternIdentifiers(item);
  if (boundVars.length === 0) {
    return null;
  }

  const leadingWs = head.length - head.trimStart().length;
  return {
    sourceRaw,
    sourceStartRel: leadingWs,
    sourceEndRel: asIdx,
    item,
    index,
    keyRaw,
    keyStartRel,
    keyEndRel,
  };
}

interface ParsedAwaitHeader {
  exprRaw: string;
  exprStartRel: number;
  exprEndRel: number;
  shorthand: 'then' | 'catch' | null;
  varName: string | null;
}

function parseAwaitHeader(body: string): ParsedAwaitHeader | null {
  const trimmedEnd = body.trimEnd();
  if (!trimmedEnd.trim()) return null;

  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let keywordIdx = -1;
  let shorthand: 'then' | 'catch' | null = null;

  for (let i = 0; i < trimmedEnd.length; i++) {
    const ch = trimmedEnd[i]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      i = (ch === '`' ? scanTemplateLiteral(trimmedEnd, i) : scanQuote(trimmedEnd, i, ch)) - 1;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth--;
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth--;

    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0 && /\s/.test(ch)) {
      if (
        trimmedEnd.startsWith('then', i + 1) &&
        (trimmedEnd[i + 5] === undefined || /\s/.test(trimmedEnd[i + 5]!))
      ) {
        keywordIdx = i;
        shorthand = 'then';
        break;
      }
      if (
        trimmedEnd.startsWith('catch', i + 1) &&
        (trimmedEnd[i + 6] === undefined || /\s/.test(trimmedEnd[i + 6]!))
      ) {
        keywordIdx = i;
        shorthand = 'catch';
        break;
      }
    }
  }

  const leadingWs = body.length - body.trimStart().length;

  if (keywordIdx === -1) {
    const exprRaw = trimmedEnd.trim();
    if (!exprRaw) return null;
    return {
      exprRaw,
      exprStartRel: leadingWs,
      exprEndRel: trimmedEnd.length,
      shorthand: null,
      varName: null,
    };
  }

  const exprRaw = trimmedEnd.slice(0, keywordIdx).trim();
  if (!exprRaw) return null;

  const kwLen = shorthand === 'then' ? 4 : 5;
  const varRaw = trimmedEnd.slice(keywordIdx + 1 + kwLen).trim();
  if (varRaw && !/^[a-zA-Z_$][\w$]*$/.test(varRaw)) {
    return null;
  }

  return {
    exprRaw,
    exprStartRel: leadingWs,
    exprEndRel: keywordIdx,
    shorthand,
    varName: varRaw || null,
  };
}

export function parseTemplate(
  content: string,
  baseOffset: number,
  lineMap: LineMap,
  filename: string,
  diagnostics: CompilerDiagnostic[]
): TemplateAst {
  let pos = 0;
  const len = content.length;

  function abs(rel: number): number {
    return baseOffset + rel;
  }

  function skipWs(): void {
    while (pos < len && /\s/.test(content[pos]!)) {
      pos++;
    }
  }

  function readIdentifier(): string {
    const start = pos;
    while (pos < len && /[a-zA-Z0-9_:.-]/.test(content[pos]!)) {
      pos++;
    }
    return content.slice(start, pos);
  }

  function readAttrName(): string {
    const start = pos;
    while (pos < len && /[a-zA-Z0-9_:.\-|@]/.test(content[pos]!)) {
      pos++;
    }
    return content.slice(start, pos);
  }

  const XML_NAMESPACE_PREFIXES = new Set(['xmlns', 'xlink', 'xml']);

  function checkInvalidDirectivePrefix(rawName: string, span: ReturnType<LineMap['spanAt']>): boolean {
    if (rawName.startsWith(':')) {
      const bare = rawName.slice(1);
      const onMatch = /^on:?([a-zA-Z][\w|-]*)?$/.exec(bare);
      let hint: string;
      if (onMatch) {
        const ev = onMatch[1] || 'click';
        hint = `Use on${ev}={handler} or on:${ev}={handler} instead.`;
      } else if (bare === 'bind') {
        hint = 'Use bind:value={stateVar} (or bind:checked={flag}) instead.';
      } else if (bare.startsWith('bind:')) {
        hint = `Use "${bare}={stateVar}" without the leading ":".`;
      } else if (bare === 'class') {
        hint = 'Use class={expr} for dynamic classes or class:name={cond} for conditional class toggling.';
      } else if (bare === 'style') {
        hint = 'Use style={expr} or style:property={value} instead.';
      } else if (bare === 'ref') {
        hint = 'Use ref={elRef} or bind:this={elRef} instead.';
      } else if (bare === 'key') {
        hint = 'Key list items inside the {#each} header instead: {#each items as item (item.id)}.';
      } else {
        hint = `Use ${bare || 'attr'}={expr} for dynamic attributes (Sea does not use Vue-style ":" bindings).`;
      }
      diagnostics.push({
        code: 'SEA212',
        severity: 'error',
        message: `Invalid leading ":" directive "${rawName}". Sea does not support ":"-prefixed directives.`,
        file: filename,
        span,
        hint,
      });
      return true;
    }

    if (rawName.startsWith('@')) {
      const ev = rawName.slice(1).split(/[.|]/)[0] || 'click';
      diagnostics.push({
        code: 'SEA212',
        severity: 'error',
        message: `Invalid "@" event directive "${rawName}". Sea does not use "@event" syntax.`,
        file: filename,
        span,
        hint: `Use on:${ev}={handler} or on${ev}={handler} instead.`,
      });
      return true;
    }

    return false;
  }

  function parseInterpolatedAttrValue(
    rawAttrVal: string,
    valStartAbs: number,
    valEndAbs: number
  ): string | ExpressionInfo {
    const firstBrace = rawAttrVal.indexOf('{');
    if (firstBrace === -1) {
      return rawAttrVal;
    }

    // Build template literal expression combining static chunks and `{expr}` segments
    const parts: string[] = [];
    const mergedDeps = new Set<string>();
    let idx = 0;
    while (idx < rawAttrVal.length) {
      const open = rawAttrVal.indexOf('{', idx);
      if (open === -1) {
        parts.push(escapeTemplateText(rawAttrVal.slice(idx)));
        break;
      }
      if (open > idx) {
        parts.push(escapeTemplateText(rawAttrVal.slice(idx, open)));
      }
      const close = scanBalancedBraces(rawAttrVal, open);
      if (close === -1) {
        diagnostics.push({
          code: 'SEA205',
          severity: 'error',
          message: 'Unclosed interpolation inside attribute value.',
          file: filename,
          span: lineMap.spanAt(valStartAbs + open, valEndAbs),
        });
        break;
      }
      const exprText = rawAttrVal.slice(open + 1, close).trim();
      parts.push(`\${${exprText}}`);
      idx = close + 1;
    }

    const templateCode = `\`${parts.join('')}\``;
    return {
      raw: templateCode,
      rewritten: templateCode,
      start: valStartAbs,
      end: valEndAbs,
      span: lineMap.spanAt(valStartAbs, valEndAbs),
      dependencies: mergedDeps,
      isReactive: false,
      isConstant: false,
    };
  }

  function parseElementProps(): ElementPropNode[] {
    const props: ElementPropNode[] = [];

    while (pos < len) {
      skipWs();
      if (pos >= len) break;
      const ch = content[pos]!;
      if (ch === '>' || (ch === '/' && content[pos + 1] === '>')) {
        break;
      }

      // Shorthand attribute `{disabled}` or spread `{...rest}`
      if (ch === '{') {
        const startRel = pos;
        const close = scanBalancedBraces(content, pos);
        if (close === -1) {
          diagnostics.push({
            code: 'SEA205',
            severity: 'error',
            message: 'Unclosed attribute expression `{`.',
            file: filename,
            span: lineMap.spanAt(abs(pos), abs(pos + 1)),
          });
          pos++;
          continue;
        }
        const inner = content.slice(pos + 1, close).trim();
        const span = lineMap.spanAt(abs(startRel), abs(close + 1));

        if (inner.startsWith('...')) {
          const exprCode = inner.slice(3);
          const expr = makeExpr(exprCode, abs(pos + 1 + inner.indexOf('...') + 3), abs(close), lineMap);
          props.push({ kind: 'spread', expr, span });
        } else if (/^[a-zA-Z_$][\w$]*$/.test(inner)) {
          const expr = makeExpr(inner, abs(pos + 1), abs(close), lineMap);
          props.push({
            kind: 'attribute',
            name: inner,
            value: expr,
            shorthand: true,
            span,
          });
        } else {
          diagnostics.push({
            code: 'SEA207',
            severity: 'error',
            message: `Invalid shorthand attribute "{${inner}}". Expected an identifier or "{...spread}".`,
            file: filename,
            span,
          });
        }
        pos = close + 1;
        continue;
      }

      const propStart = pos;
      const rawName = readAttrName();
      if (!rawName) {
        pos++;
        continue;
      }

      skipWs();
      let hasValue = false;
      if (content[pos] === '=') {
        hasValue = true;
        pos++;
        skipWs();
      }

      if (!hasValue) {
        const span = lineMap.spanAt(abs(propStart), abs(pos));
        if (checkInvalidDirectivePrefix(rawName, span)) {
          continue;
        }
        if (rawName.startsWith('bind:')) {
          const target = rawName.slice('bind:'.length);
          if (!target) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "bind:" directive "${rawName}" is missing a property target.`,
              file: filename,
              span,
              hint: 'Specify a target property, e.g. bind:value={text} or bind:this={elRef}.',
            });
            continue;
          }
          if (!isValidJsIdentifier(target)) {
            diagnostics.push({
              code: 'SEA207',
              severity: 'error',
              message: `Bind directive "bind:${target}" requires an explicit expression \`bind:${target}={...}\`.`,
              file: filename,
              span,
            });
            continue;
          }
          props.push({
            kind: 'bind',
            target,
            expr: makeExpr(target, abs(propStart + 'bind:'.length), abs(pos), lineMap),
            shorthand: true,
            span,
          } satisfies BindDirectiveNode);
          continue;
        }
        if (rawName.startsWith('use:')) {
          const rest = rawName.slice('use:'.length);
          const [name = '', ...modifiers] = rest.split('|').filter(Boolean);
          if (!name) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete action directive "${rawName}" is missing an action name.`,
              file: filename,
              span,
              hint: 'Specify an action function, e.g. use:tooltip={text}.',
            });
            continue;
          }
          props.push({
            kind: 'use',
            name,
            expr: null,
            modifiers,
            span,
          } satisfies UseDirectiveNode);
          continue;
        }
        if (rawName.startsWith('class:')) {
          const className = rawName.slice('class:'.length);
          if (!className) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "class:" directive "${rawName}" is missing a class name.`,
              file: filename,
              span,
              hint: 'Specify a class name, e.g. class:active={isActive}.',
            });
            continue;
          }
          if (!isValidJsIdentifier(className)) {
            diagnostics.push({
              code: 'SEA207',
              severity: 'error',
              message: `Class shorthand "class:${className}" is not a valid JS identifier; write \`class:${className}={...}\`.`,
              file: filename,
              span,
            });
            continue;
          }
          props.push({
            kind: 'class',
            className,
            expr: makeExpr(className, abs(propStart + 'class:'.length), abs(pos), lineMap),
            shorthand: true,
            span,
          });
          continue;
        }
        if (rawName.startsWith('style:')) {
          const spec = parseStyleSpec(rawName.slice('style:'.length));
          if (!spec.property) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "style:" directive "${rawName}" is missing a CSS property name.`,
              file: filename,
              span,
              hint: 'Specify a CSS property, e.g. style:color={fg} or style:width.px={w}.',
            });
            continue;
          }
          if (!isValidJsIdentifier(spec.property)) {
            diagnostics.push({
              code: 'SEA207',
              severity: 'error',
              message: `Style shorthand "style:${spec.property}" is not a valid JS identifier; write \`style:${rawName.slice('style:'.length)}={...}\`.`,
              file: filename,
              span,
            });
            continue;
          }
          props.push({
            kind: 'style',
            ...spec,
            expr: makeExpr(spec.property, abs(propStart + 'style:'.length), abs(pos), lineMap),
            shorthand: true,
            span,
          });
          continue;
        }
        if (rawName.startsWith('prop:')) {
          const propName = rawName.slice('prop:'.length);
          if (!propName) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "prop:" directive "${rawName}" is missing a DOM property name.`,
              file: filename,
              span,
              hint: 'Specify a DOM property, e.g. prop:disabled={isDisabled}.',
            });
            continue;
          }
          if (!isValidJsIdentifier(propName)) {
            diagnostics.push({
              code: 'SEA207',
              severity: 'error',
              message: `Prop shorthand "prop:${propName}" is not a valid JS identifier; write \`prop:${propName}={...}\`.`,
              file: filename,
              span,
            });
            continue;
          }
          props.push({
            kind: 'prop',
            propName,
            expr: makeExpr(propName, abs(propStart + 'prop:'.length), abs(pos), lineMap),
            shorthand: true,
            span,
          });
          continue;
        }
        if (
          rawName.startsWith('transition:') ||
          rawName.startsWith('in:') ||
          rawName.startsWith('out:')
        ) {
          const colonIdx = rawName.indexOf(':');
          const prefix = rawName.slice(0, colonIdx);
          const rest = rawName.slice(colonIdx + 1);
          const [name = '', ...modifiers] = rest.split('|').filter(Boolean);
          if (!name) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "${prefix}:" directive "${rawName}" is missing a transition name.`,
              file: filename,
              span,
              hint: `Specify a transition function, e.g. ${prefix}:fade={{ duration: 200 }}.`,
            });
            continue;
          }
          props.push({
            kind: 'transition',
            direction: prefix === 'in' ? 'in' : prefix === 'out' ? 'out' : 'both',
            name,
            expr: null,
            modifiers,
            span,
          } satisfies TransitionDirectiveNode);
          continue;
        }
        if (rawName.startsWith('animate:')) {
          const name = rawName.slice('animate:'.length);
          if (!name) {
            diagnostics.push({
              code: 'SEA212',
              severity: 'error',
              message: `Incomplete "animate:" directive "${rawName}" is missing an animation name.`,
              file: filename,
              span,
              hint: 'Specify an animation function, e.g. animate:flip={{ duration: 200 }}.',
            });
            continue;
          }
          props.push({
            kind: 'animate',
            name,
            expr: null,
            span,
          } satisfies AnimateDirectiveNode);
          continue;
        }
        if (rawName.startsWith('client:')) {
          const strategy = rawName.slice('client:'.length) as ClientHydrationStrategy;
          if (!VALID_CLIENT_STRATEGIES.has(strategy)) {
            diagnostics.push({
              code: 'SEA211',
              severity: 'error',
              message: `Unknown client hydration strategy "${rawName}".`,
              file: filename,
              span,
              hint: 'Supported strategies: client:load, client:idle, client:visible, client:media, client:interaction, client:only.',
            });
            continue;
          }
          if (strategy === 'media') {
            diagnostics.push({
              code: 'SEA211',
              severity: 'error',
              message: '"client:media" requires a media query value, e.g. client:media="(max-width: 768px)".',
              file: filename,
              span,
            });
            continue;
          }
          props.push({
            kind: 'client',
            strategy,
            expr: null,
            span,
          } satisfies ClientDirectiveNode);
          continue;
        }
        if (rawName.startsWith('on:')) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Event directive "${rawName}" is missing an event handler.`,
            file: filename,
            span,
            hint: `Provide a handler expression in braces, e.g. ${rawName === 'on:' ? 'on:click' : rawName}={handler}.`,
          });
          continue;
        }
        if (rawName === 'ref') {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: 'Ref directive "ref" requires an expression in braces.',
            file: filename,
            span,
            hint: 'Write ref={elRef} or bind:this={elRef}.',
          });
          continue;
        }
        if (rawName.includes(':')) {
          const colonIdx = rawName.indexOf(':');
          const prefix = rawName.slice(0, colonIdx);
          if (!XML_NAMESPACE_PREFIXES.has(prefix)) {
            diagnostics.push({
              code: 'SEA213',
              severity: 'warning',
              message: `Unrecognized directive prefix "${prefix}:" on attribute "${rawName}".`,
              file: filename,
              span,
              hint: 'Supported Sea directive prefixes: bind:, class:, style:, prop:, use:, on:, transition:, in:, out:, animate:, client:.',
            });
          }
        }
        props.push({
          kind: 'attribute',
          name: rawName,
          value: true,
          shorthand: false,
          span,
        } satisfies AttributeNode);
        continue;
      }

      let exprVal: ExpressionInfo | null = null;
      let staticOrInterpVal: string | ExpressionInfo = '';

      if (content[pos] === '{') {
        const close = scanBalancedBraces(content, pos);
        if (close === -1) {
          diagnostics.push({
            code: 'SEA205',
            severity: 'error',
            message: `Unclosed expression for attribute "${rawName}".`,
            file: filename,
            span: lineMap.spanAt(abs(pos), abs(pos + 1)),
          });
          pos++;
          continue;
        }
        exprVal = makeExpr(content.slice(pos + 1, close), abs(pos + 1), abs(close), lineMap);
        staticOrInterpVal = exprVal;
        pos = close + 1;
      } else if (content[pos] === '"' || content[pos] === "'") {
        const quote = content[pos]!;
        const valStart = pos + 1;
        pos++;
        while (pos < len && content[pos] !== quote) {
          if (content[pos] === '\\') pos += 2;
          else pos++;
        }
        const valEnd = pos;
        if (content[pos] === quote) pos++;
        const rawStr = content.slice(valStart, valEnd);
        staticOrInterpVal = parseInterpolatedAttrValue(rawStr, abs(valStart), abs(valEnd));
      } else {
        const valStart = pos;
        while (pos < len && !/[\s/>]/.test(content[pos]!)) {
          pos++;
        }
        staticOrInterpVal = content.slice(valStart, pos);
      }

      const propSpan = lineMap.spanAt(abs(propStart), abs(pos));

      if (checkInvalidDirectivePrefix(rawName, propSpan)) {
        continue;
      }

      // Directives:
      if (rawName === 'ref') {
        if (!exprVal) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: 'Ref directive "ref" expects an expression in braces.',
            file: filename,
            span: propSpan,
            hint: 'Write ref={elRef} or bind:this={elRef}.',
          });
          continue;
        }
        props.push({ kind: 'ref', expr: exprVal, span: propSpan });
        continue;
      }

      if (rawName === 'slot' && typeof staticOrInterpVal === 'string') {
        props.push({ kind: 'slot-target', slotName: staticOrInterpVal, span: propSpan });
        continue;
      }

      if (rawName.startsWith('bind:')) {
        const target = rawName.slice('bind:'.length);
        if (!target) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "bind:" directive "${rawName}" is missing a property target.`,
            file: filename,
            span: propSpan,
            hint: 'Specify a target property, e.g. bind:value={text} or bind:this={elRef}.',
          });
          continue;
        }
        if (!exprVal) {
          diagnostics.push({
            code: 'SEA207',
            severity: 'error',
            message: `Bind directive "${rawName}" expects a reactive expression \`${rawName}={...}\`.`,
            file: filename,
            span: propSpan,
          });
          continue;
        }
        props.push({
          kind: 'bind',
          target,
          expr: exprVal,
          shorthand: false,
          span: propSpan,
        });
        continue;
      }

      if (rawName.startsWith('use:')) {
        const rest = rawName.slice('use:'.length);
        const [name = '', ...modifiers] = rest.split('|').filter(Boolean);
        if (!name) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete action directive "${rawName}" is missing an action name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify an action function, e.g. use:tooltip={text}.',
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({
          kind: 'use',
          name,
          expr,
          modifiers,
          span: propSpan,
        });
        continue;
      }

      if (rawName.startsWith('class:')) {
        const className = rawName.slice('class:'.length);
        if (!className) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "class:" directive "${rawName}" is missing a class name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify a class name, e.g. class:active={isActive}.',
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({ kind: 'class', className, expr, span: propSpan });
        continue;
      }

      if (rawName.startsWith('style:')) {
        const spec = parseStyleSpec(rawName.slice('style:'.length));
        if (!spec.property) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "style:" directive "${rawName}" is missing a CSS property name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify a CSS property, e.g. style:color={fg} or style:width.px={w}.',
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({ kind: 'style', ...spec, expr, span: propSpan });
        continue;
      }

      if (rawName.startsWith('prop:')) {
        const propName = rawName.slice('prop:'.length);
        if (!propName) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "prop:" directive "${rawName}" is missing a DOM property name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify a DOM property, e.g. prop:disabled={isDisabled}.',
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({ kind: 'prop', propName, expr, span: propSpan });
        continue;
      }

      if (
        rawName.startsWith('transition:') ||
        rawName.startsWith('in:') ||
        rawName.startsWith('out:')
      ) {
        const colonIdx = rawName.indexOf(':');
        const prefix = rawName.slice(0, colonIdx);
        const rest = rawName.slice(colonIdx + 1);
        const [name = '', ...modifiers] = rest.split('|').filter(Boolean);
        if (!name) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "${prefix}:" directive "${rawName}" is missing a transition name.`,
            file: filename,
            span: propSpan,
            hint: `Specify a transition function, e.g. ${prefix}:fade={{ duration: 200 }}.`,
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({
          kind: 'transition',
          direction: prefix === 'in' ? 'in' : prefix === 'out' ? 'out' : 'both',
          name,
          expr,
          modifiers,
          span: propSpan,
        });
        continue;
      }

      if (rawName.startsWith('animate:')) {
        const name = rawName.slice('animate:'.length);
        if (!name) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Incomplete "animate:" directive "${rawName}" is missing an animation name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify an animation function, e.g. animate:flip={{ duration: 200 }}.',
          });
          continue;
        }
        const expr =
          exprVal ??
          makeExpr(
            JSON.stringify(staticOrInterpVal),
            abs(propStart),
            abs(pos),
            lineMap
          );
        props.push({
          kind: 'animate',
          name,
          expr,
          span: propSpan,
        });
        continue;
      }

      if (rawName.startsWith('client:')) {
        const strategy = rawName.slice('client:'.length) as ClientHydrationStrategy;
        if (!VALID_CLIENT_STRATEGIES.has(strategy)) {
          diagnostics.push({
            code: 'SEA211',
            severity: 'error',
            message: `Unknown client hydration strategy "${rawName}".`,
            file: filename,
            span: propSpan,
            hint: 'Supported strategies: client:load, client:idle, client:visible, client:media, client:interaction, client:only.',
          });
          continue;
        }
        const media =
          strategy === 'media' && typeof staticOrInterpVal === 'string'
            ? staticOrInterpVal
            : undefined;
        props.push({
          kind: 'client',
          strategy,
          media,
          expr: exprVal,
          span: propSpan,
        } satisfies ClientDirectiveNode);
        continue;
      }

      if (rawName.startsWith('on:')) {
        const eventMatch = /^on:([a-zA-Z][\w:-]*)(\|.+)?$/.exec(rawName);
        if (!eventMatch) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Invalid event directive "${rawName}" is missing an event name.`,
            file: filename,
            span: propSpan,
            hint: 'Specify an event name, e.g. on:click={handler}.',
          });
          continue;
        }
        if (!exprVal) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Event directive "${rawName}" requires a handler expression in braces, not a string attribute.`,
            file: filename,
            span: propSpan,
            hint: `Use ${rawName}={handler} instead.`,
          });
          continue;
        }
      }

      // Events: `onclick={fn}`, `onclick|preventDefault={fn}`, or `on:click|preventDefault={fn}`
      const eventPrefixMatch = /^(?:on:|on)([a-zA-Z][\w:-]*)(\|.+)?$/.exec(rawName);
      if (eventPrefixMatch && exprVal) {
        const event = eventPrefixMatch[1]!;
        const modStr = eventPrefixMatch[2];
        const modifiers: EventModifier[] = [];
        if (modStr) {
          for (const part of modStr.slice(1).split('|')) {
            if (VALID_EVENT_MODIFIERS.has(part as EventModifier)) {
              modifiers.push(part as EventModifier);
            } else if (part.length > 0) {
              diagnostics.push({
                code: 'SEA206',
                severity: 'error',
                message: `Unknown event modifier "|${part}" on "${rawName}".`,
                file: filename,
                span: propSpan,
                hint: `Supported modifiers: ${Array.from(VALID_EVENT_MODIFIERS).join(', ')}.`,
              });
            }
          }
        }
        props.push({
          kind: 'event',
          event,
          modifiers,
          handler: exprVal,
          span: propSpan,
        });
        continue;
      }

      if (eventPrefixMatch && !exprVal) {
        if (eventPrefixMatch[2]) {
          diagnostics.push({
            code: 'SEA212',
            severity: 'error',
            message: `Event directive "${rawName}" with modifiers requires a handler expression in braces.`,
            file: filename,
            span: propSpan,
            hint: `Use ${rawName}={handler} instead.`,
          });
          continue;
        }
        diagnostics.push({
          code: 'SEA213',
          severity: 'warning',
          message: `Event attribute "${rawName}" uses a string literal instead of a Sea handler expression.`,
          file: filename,
          span: propSpan,
          hint: `Use ${rawName}={handler} or on:${eventPrefixMatch[1]}={handler} so Sea attaches the function listener.`,
        });
      }

      if (rawName.includes(':')) {
        const colonIdx = rawName.indexOf(':');
        const prefix = rawName.slice(0, colonIdx);
        if (!XML_NAMESPACE_PREFIXES.has(prefix)) {
          diagnostics.push({
            code: 'SEA213',
            severity: 'warning',
            message: `Unrecognized directive prefix "${prefix}:" on attribute "${rawName}".`,
            file: filename,
            span: propSpan,
            hint: 'Supported Sea directive prefixes: bind:, class:, style:, prop:, use:, on:, transition:, in:, out:, animate:, client:.',
          });
        }
      }

      props.push({
        kind: 'attribute',
        name: rawName,
        value: staticOrInterpVal,
        shorthand: false,
        span: propSpan,
      });
    }

    return props;
  }

  function parseChildren(stopCondition?: () => boolean, inSvg = false): TemplateChild[] {
    const nodes: TemplateChild[] = [];

    while (pos < len) {
      if (stopCondition && stopCondition()) {
        break;
      }

      // Closing tag -> hand back to parent element
      if (content.startsWith('</', pos)) {
        break;
      }

      // HTML Comment
      if (content.startsWith('<!--', pos)) {
        const startRel = pos;
        const end = content.indexOf('-->', pos + 4);
        const closePos = end === -1 ? len : end + 3;
        const value = content.slice(pos + 4, end === -1 ? len : end);
        pos = closePos;
        nodes.push({
          kind: 'comment',
          value,
          span: lineMap.spanAt(abs(startRel), abs(pos)),
        });
        continue;
      }

      // Element start
      if (content[pos] === '<') {
        const tagMatch = /^<([a-zA-Z][\w.:-]*)/.exec(content.slice(pos));
        if (tagMatch) {
          nodes.push(parseElement(inSvg));
          continue;
        }
      }

      // Mustache block / interpolation
      if (content[pos] === '{') {
        const startRel = pos;
        const close = scanBalancedBraces(content, pos);
        if (close === -1) {
          diagnostics.push({
            code: 'SEA205',
            severity: 'error',
            message: 'Unclosed `{` expression in template.',
            file: filename,
            span: lineMap.spanAt(abs(pos), abs(pos + 1)),
          });
          pos++;
          continue;
        }

        const inner = content.slice(pos + 1, close);
        const trimmed = inner.trim();

        if (trimmed.startsWith('#if')) {
          nodes.push(parseIfBlock(inSvg));
          continue;
        }
        if (trimmed.startsWith('#each')) {
          nodes.push(parseEachBlock(inSvg));
          continue;
        }
        if (/^#await(?:\s|$)/.test(trimmed)) {
          nodes.push(parseAwaitBlock(inSvg));
          continue;
        }
        if (
          trimmed.startsWith(':else') ||
          trimmed === ':then' ||
          /^:then\s/.test(trimmed) ||
          trimmed === ':catch' ||
          /^:catch\s/.test(trimmed) ||
          trimmed === '/if' ||
          trimmed === '/each' ||
          trimmed === '/await'
        ) {
          // Hand back to enclosing block parser
          break;
        }
        if (trimmed.startsWith('@html')) {
          const exprOffset = inner.indexOf('@html') + 5;
          const expr = makeExpr(
            inner.slice(exprOffset),
            abs(pos + 1 + exprOffset),
            abs(close),
            lineMap
          );
          pos = close + 1;
          nodes.push({
            kind: 'raw-html',
            expr,
            span: lineMap.spanAt(abs(startRel), abs(pos)),
          });
          continue;
        }
        if (trimmed.startsWith('@const')) {
          const constMatch = /^@const\s+([a-zA-Z_$][\w$]*)\s*=\s*([\s\S]+)$/.exec(trimmed);
          const constStart = pos + 1;
          pos = close + 1;
          const span = lineMap.spanAt(abs(startRel), abs(pos));
          if (!constMatch) {
            diagnostics.push({
              code: 'SEA208',
              severity: 'error',
              message: 'Invalid {@const} declaration. Expected `{@const name = expr}`.',
              file: filename,
              span,
            });
            continue;
          }
          const eqIdx = inner.indexOf('=');
          const expr = makeExpr(
            inner.slice(eqIdx + 1),
            abs(constStart + eqIdx + 1),
            abs(close),
            lineMap
          );
          nodes.push({
            kind: 'const',
            name: constMatch[1]!,
            expr,
            span,
          });
          continue;
        }

        // Standard expression interpolation `{expr}`
        const expr = makeExpr(inner, abs(pos + 1), abs(close), lineMap);
        pos = close + 1;
        nodes.push({
          kind: 'interpolation',
          expr,
          span: lineMap.spanAt(abs(startRel), abs(pos)),
        });
        continue;
      }

      // Plain text run until next `<` or `{` (consume stray `<` that didn't open a tag/comment/closing tag)
      const textStart = pos;
      if (content[pos] === '<') {
        pos++;
      }
      while (pos < len && content[pos] !== '<' && content[pos] !== '{') {
        pos++;
      }
      const value = content.slice(textStart, pos);
      if (value.length > 0) {
        const prev = nodes[nodes.length - 1];
        if (prev && prev.kind === 'text') {
          prev.value += value;
          prev.span = lineMap.spanAt(prev.span.start.offset, abs(pos));
        } else {
          nodes.push({
            kind: 'text',
            value,
            span: lineMap.spanAt(abs(textStart), abs(pos)),
          });
        }
      }
    }

    return nodes;
  }

  function parseElement(parentInSvg: boolean): ElementNode {
    const startRel = pos;
    pos++; // skip '<'
    const tag = readIdentifier();
    const props = parseElementProps();

    skipWs();
    let selfClosing = false;
    if (content[pos] === '/' && content[pos + 1] === '>') {
      selfClosing = true;
      pos += 2;
    } else if (content[pos] === '>') {
      pos++;
    } else {
      diagnostics.push({
        code: 'SEA202',
        severity: 'error',
        message: `Malformed opening tag <${tag}>.`,
        file: filename,
        span: lineMap.spanAt(abs(startRel), abs(pos)),
      });
    }

    const isComponent = /^[A-Z]/.test(tag) || tag.includes('.');
    const isDynamicComponent = tag === 'component';
    const isSlot = tag === 'slot';
    const isBoundary = tag === 'boundary';
    const isPortal = tag === 'portal';
    const isBoundaryLike = isBoundary || tag === 'Boundary';
    const isSvg = parentInSvg || (!isComponent && !isPortal && isSvgElement(tag));
    const namespace: 'html' | 'svg' = isSvg ? 'svg' : 'html';
    const childrenInSvg =
      tag === 'foreignObject' || isPortal || isComponent ? false : isSvg;

    let children: TemplateChild[] = [];
    let catchBranch: BoundaryCatchBranch | null = null;
    if (!selfClosing && (isComponent || isBoundaryLike || !isVoidElement(tag))) {
      children = parseChildren(
        isBoundaryLike
          ? () => {
              const t = peekMustacheTag();
              return t !== null && (t === ':catch' || /^:catch\s/.test(t));
            }
          : undefined,
        childrenInSvg
      );

      if (isBoundaryLike) {
        const nextTag = peekMustacheTag();
        if (nextTag !== null && (nextTag === ':catch' || /^:catch\s/.test(nextTag))) {
          const catchStart = pos;
          const catchClose = scanBalancedBraces(content, pos);
          const catchBody = nextTag.slice(':catch'.length).trim();
          let errorVar: string | null = null;
          let resetVar: string | null = null;
          if (catchBody) {
            const parts = catchBody.split(',').map((p) => p.trim());
            if (parts[0] && /^[a-zA-Z_$][\w$]*$/.test(parts[0])) {
              errorVar = parts[0];
            } else if (parts[0]) {
              diagnostics.push({
                code: 'SEA210',
                severity: 'error',
                message: `Invalid {:catch} binding "${parts[0]}" inside <${tag}>.`,
                file: filename,
                span: lineMap.spanAt(abs(catchStart), abs(catchClose + 1)),
              });
            }
            if (parts[1]) {
              if (/^[a-zA-Z_$][\w$]*$/.test(parts[1])) {
                resetVar = parts[1];
              } else {
                diagnostics.push({
                  code: 'SEA210',
                  severity: 'error',
                  message: `Invalid {:catch} reset binding "${parts[1]}" inside <${tag}>.`,
                  file: filename,
                  span: lineMap.spanAt(abs(catchStart), abs(catchClose + 1)),
                });
              }
            }
          }
          pos = catchClose + 1;
          const catchChildren = parseChildren(undefined, childrenInSvg);
          catchBranch = {
            errorVar,
            resetVar,
            children: catchChildren,
            span: lineMap.spanAt(abs(catchStart), abs(pos)),
          };
        }
      }

      if (content.startsWith('</', pos)) {
        const closeStart = pos;
        pos += 2;
        const closeTag = readIdentifier();
        skipWs();
        if (content[pos] === '>') pos++;
        if (closeTag !== tag) {
          diagnostics.push({
            code: 'SEA201',
            severity: 'error',
            message: `Mismatched closing tag </${closeTag}>; expected </${tag}>.`,
            file: filename,
            span: lineMap.spanAt(abs(closeStart), abs(pos)),
          });
        }
      } else {
        diagnostics.push({
          code: 'SEA202',
          severity: 'error',
          message: `Unclosed <${tag}> element.`,
          file: filename,
          span: lineMap.spanAt(abs(startRel), abs(pos)),
          hint: `Add </${tag}> or make it self-closing.`,
        });
      }
    }

    return {
      kind: 'element',
      tag,
      namespace,
      isComponent,
      isDynamicComponent,
      isSlot,
      isBoundary,
      isPortal,
      props,
      children,
      ...(catchBranch ? { catchBranch } : {}),
      ...(selfClosing ? { selfClosing: true } : {}),
      isStaticSubtree: false,
      span: lineMap.spanAt(abs(startRel), abs(pos)),
    };
  }

  function peekMustacheTag(): string | null {
    if (content[pos] !== '{') return null;
    const close = scanBalancedBraces(content, pos);
    if (close === -1) return null;
    return content.slice(pos + 1, close).trim();
  }

  function parseIfBlock(inSvg: boolean): TemplateChild {
    const startRel = pos;
    const branches: IfBranch[] = [];

    const firstClose = scanBalancedBraces(content, pos);
    const firstInner = content.slice(pos + 1, firstClose);
    const condOffset = firstInner.indexOf('#if') + 3;
    const firstTest = makeExpr(
      firstInner.slice(condOffset),
      abs(pos + 1 + condOffset),
      abs(firstClose),
      lineMap
    );
    pos = firstClose + 1;

    let currentTest: ExpressionInfo | null = firstTest;
    let branchStart = startRel;

    while (true) {
      const children = parseChildren(() => {
        const tag = peekMustacheTag();
        return (
          tag !== null &&
          (tag.startsWith(':else') || tag === '/if')
        );
      }, inSvg);

      branches.push({
        test: currentTest,
        children,
        span: lineMap.spanAt(abs(branchStart), abs(pos)),
      });

      const nextTag = peekMustacheTag();
      if (nextTag === null) {
        diagnostics.push({
          code: 'SEA203',
          severity: 'error',
          message: 'Unclosed {#if} block.',
          file: filename,
          span: lineMap.spanAt(abs(startRel), abs(pos)),
          hint: 'Add {/if} to close the conditional block.',
        });
        break;
      }

      const tagClose = scanBalancedBraces(content, pos);
      const rawTag = content.slice(pos + 1, tagClose);

      if (nextTag === '/if') {
        pos = tagClose + 1;
        break;
      }

      if (nextTag.startsWith(':else if')) {
        const elseIfOffset = rawTag.indexOf('if') + 2;
        currentTest = makeExpr(
          rawTag.slice(elseIfOffset),
          abs(pos + 1 + elseIfOffset),
          abs(tagClose),
          lineMap
        );
        branchStart = pos;
        pos = tagClose + 1;
        continue;
      }

      if (nextTag === ':else') {
        currentTest = null;
        branchStart = pos;
        pos = tagClose + 1;
        continue;
      }

      diagnostics.push({
        code: 'SEA203',
        severity: 'error',
        message: `Unexpected block tag "{${nextTag}}" inside {#if}.`,
        file: filename,
        span: lineMap.spanAt(abs(pos), abs(tagClose + 1)),
      });
      pos = tagClose + 1;
      break;
    }

    return {
      kind: 'if',
      namespace: inSvg ? 'svg' : 'html',
      branches,
      span: lineMap.spanAt(abs(startRel), abs(pos)),
    };
  }

  function parseEachBlock(inSvg: boolean): TemplateChild {
    const startRel = pos;
    const openClose = scanBalancedBraces(content, pos);
    const inner = content.slice(pos + 1, openClose);
    const headerOffset = inner.indexOf('#each') + 5;
    const headerBody = inner.slice(headerOffset);
    const headerAbsStart = abs(pos + 1 + headerOffset);
    pos = openClose + 1;

    const parsed = parseEachHeader(headerBody);
    const headerSpan = lineMap.spanAt(abs(startRel), abs(pos));
    if (!parsed) {
      diagnostics.push({
        code: 'SEA204',
        severity: 'error',
        message: 'Invalid {#each} syntax. Expected `{#each items as item, index (key)}`.',
        file: filename,
        span: headerSpan,
      });
    }

    const source = parsed
      ? makeExpr(
          parsed.sourceRaw,
          headerAbsStart + parsed.sourceStartRel,
          headerAbsStart + parsed.sourceEndRel,
          lineMap
        )
      : makeExpr('[]', headerAbsStart, headerAbsStart, lineMap);

    const key =
      parsed && parsed.keyRaw !== null
        ? makeExpr(
            parsed.keyRaw,
            headerAbsStart + parsed.keyStartRel,
            headerAbsStart + parsed.keyEndRel,
            lineMap
          )
        : null;

    const children = parseChildren(() => {
      const tag = peekMustacheTag();
      return tag !== null && (tag === ':else' || tag === '/each');
    }, inSvg);

    let elseChildren: TemplateChild[] | null = null;
    const nextTag = peekMustacheTag();
    if (nextTag === ':else') {
      const elseClose = scanBalancedBraces(content, pos);
      pos = elseClose + 1;
      elseChildren = parseChildren(() => {
        const tag = peekMustacheTag();
        return tag === '/each';
      }, inSvg);
    }

    const endTag = peekMustacheTag();
    if (endTag === '/each') {
      const endClose = scanBalancedBraces(content, pos);
      pos = endClose + 1;
    } else {
      diagnostics.push({
        code: 'SEA203',
        severity: 'error',
        message: 'Unclosed {#each} block.',
        file: filename,
        span: lineMap.spanAt(abs(startRel), abs(pos)),
        hint: 'Add {/each} to close the list block.',
      });
    }

    return {
      kind: 'each',
      namespace: inSvg ? 'svg' : 'html',
      source,
      item: parsed?.item ?? '$item',
      index: parsed?.index ?? null,
      key,
      children,
      elseChildren,
      span: lineMap.spanAt(abs(startRel), abs(pos)),
    };
  }

  function parseAwaitBlock(inSvg: boolean): AwaitBlockNode {
    const startRel = pos;
    const openClose = scanBalancedBraces(content, pos);
    const inner = content.slice(pos + 1, openClose);
    const headerOffset = inner.indexOf('#await') + 6;
    const headerBody = inner.slice(headerOffset);
    const headerAbsStart = abs(pos + 1 + headerOffset);
    pos = openClose + 1;

    const parsed = parseAwaitHeader(headerBody);
    const headerSpan = lineMap.spanAt(abs(startRel), abs(pos));
    if (!parsed) {
      diagnostics.push({
        code: 'SEA210',
        severity: 'error',
        message: 'Invalid {#await} syntax. Expected `{#await promise}` or `{#await promise then value}`.',
        file: filename,
        span: headerSpan,
      });
    }

    const expr = parsed
      ? makeExpr(
          parsed.exprRaw,
          headerAbsStart + parsed.exprStartRel,
          headerAbsStart + parsed.exprEndRel,
          lineMap
        )
      : makeExpr('undefined', headerAbsStart, headerAbsStart, lineMap);

    let pendingChildren: TemplateChild[] | null = null;
    let thenVar: string | null = null;
    let thenChildren: TemplateChild[] | null = null;
    let catchVar: string | null = null;
    let catchChildren: TemplateChild[] | null = null;
    const shorthand = parsed?.shorthand ?? null;

    if (shorthand === 'then') {
      thenVar = parsed?.varName ?? null;
      thenChildren = parseChildren(() => {
        const tag = peekMustacheTag();
        return (
          tag !== null &&
          (tag === ':catch' || /^:catch\s/.test(tag) || tag === '/await')
        );
      }, inSvg);
    } else if (shorthand === 'catch') {
      catchVar = parsed?.varName ?? null;
      catchChildren = parseChildren(() => {
        const tag = peekMustacheTag();
        return tag === '/await';
      }, inSvg);
    } else {
      pendingChildren = parseChildren(() => {
        const tag = peekMustacheTag();
        return (
          tag !== null &&
          (tag === ':then' ||
            /^:then\s/.test(tag) ||
            tag === ':catch' ||
            /^:catch\s/.test(tag) ||
            tag === '/await')
        );
      }, inSvg);

      const maybeThen = peekMustacheTag();
      if (maybeThen !== null && (maybeThen === ':then' || /^:then\s/.test(maybeThen))) {
        const thenClose = scanBalancedBraces(content, pos);
        const varPart = maybeThen.slice(':then'.length).trim();
        if (varPart && !/^[a-zA-Z_$][\w$]*$/.test(varPart)) {
          diagnostics.push({
            code: 'SEA210',
            severity: 'error',
            message: `Invalid {:then} binding "${varPart}". Expected an identifier.`,
            file: filename,
            span: lineMap.spanAt(abs(pos), abs(thenClose + 1)),
          });
        } else {
          thenVar = varPart || null;
        }
        pos = thenClose + 1;
        thenChildren = parseChildren(() => {
          const tag = peekMustacheTag();
          return (
            tag !== null &&
            (tag === ':catch' || /^:catch\s/.test(tag) || tag === '/await')
          );
        }, inSvg);
      }
    }

    const maybeCatch = peekMustacheTag();
    if (maybeCatch !== null && (maybeCatch === ':catch' || /^:catch\s/.test(maybeCatch))) {
      const catchClose = scanBalancedBraces(content, pos);
      if (shorthand === 'catch') {
        diagnostics.push({
          code: 'SEA210',
          severity: 'error',
          message: 'Unexpected {:catch} block inside shorthand {#await ... catch ...}.',
          file: filename,
          span: lineMap.spanAt(abs(pos), abs(catchClose + 1)),
        });
      }
      const varPart = maybeCatch.slice(':catch'.length).trim();
      if (varPart && !/^[a-zA-Z_$][\w$]*$/.test(varPart)) {
        diagnostics.push({
          code: 'SEA210',
          severity: 'error',
          message: `Invalid {:catch} binding "${varPart}". Expected an identifier.`,
          file: filename,
          span: lineMap.spanAt(abs(pos), abs(catchClose + 1)),
        });
      } else {
        catchVar = varPart || null;
      }
      pos = catchClose + 1;
      catchChildren = parseChildren(() => {
        const tag = peekMustacheTag();
        return tag === '/await';
      }, inSvg);
    }

    const endTag = peekMustacheTag();
    if (endTag === '/await') {
      const endClose = scanBalancedBraces(content, pos);
      pos = endClose + 1;
    } else {
      diagnostics.push({
        code: 'SEA203',
        severity: 'error',
        message: 'Unclosed {#await} block.',
        file: filename,
        span: lineMap.spanAt(abs(startRel), abs(pos)),
        hint: 'Add {/await} to close the async block.',
      });
    }

    return {
      kind: 'await',
      namespace: inSvg ? 'svg' : 'html',
      expr,
      pendingChildren,
      thenVar,
      thenChildren,
      catchVar,
      catchChildren,
      shorthand,
      span: lineMap.spanAt(abs(startRel), abs(pos)),
    };
  }

  const children = parseChildren(undefined, false);
  const ast: TemplateAst = {
    children,
    span: lineMap.spanAt(baseOffset, baseOffset + content.length),
  };
  detectHtml5ParserInvariants(ast, filename, diagnostics);
  return ast;
}

function escapeTemplateText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}
