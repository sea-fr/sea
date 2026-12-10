import type { SourcePosition } from '@sea/shared';
import { LineMap, parseSfc } from './sfc';
import { parseTemplate } from './template-parser';
import type { ElementNode, ExpressionInfo, TemplateChild } from './types';

export type VirtualMappingKind =
  | 'script'
  | 'expr'
  | 'const-name'
  | 'const-expr'
  | 'if-test'
  | 'each-source'
  | 'each-item'
  | 'each-index'
  | 'each-key'
  | 'await-expr'
  | 'await-then'
  | 'await-catch'
  | 'component-tag'
  | 'component-props'
  | 'prop-name'
  | 'prop-value'
  | 'directive-expr'
  | 'directive-name';

export interface VirtualMappingSegment {
  genStart: number;
  genEnd: number;
  sourceStart: number;
  sourceEnd: number;
  kind: VirtualMappingKind;
}

export interface SourceSpanMapping {
  start: SourcePosition;
  end: SourcePosition;
  kind?: VirtualMappingKind;
}

export interface MappedPosition extends SourcePosition {
  kind?: VirtualMappingKind;
}

export interface ComponentPropSpan {
  name: string;
  start: number;
  end: number;
  genNameStart: number;
  genNameEnd: number;
  genValueStart?: number;
  genValueEnd?: number;
}

export interface ComponentPropSite {
  tagName: string;
  tagNameStart: number;
  tagNameEnd: number;
  openTagEnd: number;
  tagGenStart: number;
  tagGenEnd: number;
  propsInsertGenOffset: number;
  existingPropNames: string[];
  propSpans: ComponentPropSpan[];
}

export interface TemplateScopeMapping {
  sourceStart: number;
  sourceEnd: number;
  genInsertOffset: number;
}

export interface TypecheckModule {
  code: string;
  dtsCode: string;
  sourceFile: string;
  lineMap: Map<number, { line: number; column: number }>;
  mappings: VirtualMappingSegment[];
  dtsMappings: VirtualMappingSegment[];
  componentSites: ComponentPropSite[];
  templateScopes: TemplateScopeMapping[];
  remapPosition: (genLine: number, genCol: number) => { line: number; column: number };
  mapToSourceOffset: (genOffset: number) => MappedPosition | null;
  mapToSourceSpan: (genStart: number, genEnd: number) => SourceSpanMapping | null;
  mapToGeneratedOffset: (sourceOffset: number) => MappedPosition | null;
  mapDtsToSourceSpan: (dtsStart: number, dtsEnd: number) => SourceSpanMapping | null;
}

function scanQuoted(src: string, i: number, quote: string): number {
  i++;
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

interface ScriptSliceInfo {
  text: string;
  needsSemi?: boolean;
  startInScript: number;
  endInScript: number;
}

function extractPropsTypeInfo(scriptContent: string): ScriptSliceInfo | null {
  // 1. props<MyProps>() or props<{ ... }>() with balanced angle brackets
  const propsCallRe = /\bprops\s*</g;
  let m: RegExpExecArray | null;
  while ((m = propsCallRe.exec(scriptContent)) !== null) {
    let i = m.index + m[0].length;
    let angleDepth = 1;
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;

    while (i < scriptContent.length && angleDepth > 0) {
      const ch = scriptContent[i]!;
      if (ch === '"' || ch === "'" || ch === '`') {
        i = scanQuoted(scriptContent, i, ch);
        continue;
      }
      if (ch === '/' && scriptContent[i + 1] === '/') {
        const nl = scriptContent.indexOf('\n', i + 2);
        i = nl === -1 ? scriptContent.length : nl + 1;
        continue;
      }
      if (ch === '/' && scriptContent[i + 1] === '*') {
        const end = scriptContent.indexOf('*/', i + 2);
        i = end === -1 ? scriptContent.length : end + 2;
        continue;
      }
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;
      else if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
        if (ch === '<') {
          angleDepth++;
        } else if (ch === '>') {
          // Ignore arrow function `=>`
          if (i > 0 && scriptContent[i - 1] === '=') {
            i++;
            continue;
          }
          angleDepth--;
          if (angleDepth === 0) break;
        }
      }
      i++;
    }

    if (angleDepth === 0) {
      const afterAngle = scriptContent.slice(i + 1);
      if (/^\s*\(\s*\)/.test(afterAngle)) {
        const rawInner = scriptContent.slice(m.index + m[0].length, i);
        const leadingWs = rawInner.length - rawInner.trimStart().length;
        const trailingWs = rawInner.length - rawInner.trimEnd().length;
        const inner = rawInner.trim();
        if (inner) {
          return {
            text: inner,
            startInScript: m.index + m[0].length + leadingWs,
            endInScript: i - trailingWs,
          };
        }
      }
    }
  }

  // 2. let { ... }: PropsType = props()
  const patternMatch =
    /\b(?:let|const|var)\s*(?:\{[^}]*\}|[a-zA-Z_$][\w$]*)\s*:\s*([a-zA-Z_$][\w$<>,.[\]\s|&{}:;]*?)\s*=\s*props\s*\(\s*\)/.exec(
      scriptContent
    );
  if (patternMatch && patternMatch[1]?.trim()) {
    const rawGroup = patternMatch[1];
    const groupStart = patternMatch[0].indexOf(rawGroup);
    const trimmed = rawGroup.trim();
    const leadingWs = rawGroup.length - rawGroup.trimStart().length;
    const startInScript = patternMatch.index + groupStart + leadingWs;
    return {
      text: trimmed,
      startInScript,
      endInScript: startInScript + trimmed.length,
    };
  }

  return null;
}

function extractDtsPreludeEntries(scriptContent: string): ScriptSliceInfo[] {
  const entries: ScriptSliceInfo[] = [];
  let i = 0;
  const len = scriptContent.length;

  while (i < len) {
    // Skip leading whitespace
    while (i < len && /\s/.test(scriptContent[i]!)) i++;
    if (i >= len) break;

    // Skip comments
    if (scriptContent.startsWith('//', i)) {
      const nl = scriptContent.indexOf('\n', i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }
    if (scriptContent.startsWith('/*', i)) {
      const end = scriptContent.indexOf('*/', i + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }

    const slice = scriptContent.slice(i);

    // import ...
    if (/^import(?:\s|\{)/.test(slice)) {
      let j = i;
      while (j < len) {
        const ch = scriptContent[j]!;
        if (ch === '"' || ch === "'") {
          j = scanQuoted(scriptContent, j, ch);
          continue;
        }
        if (ch === ';' || ch === '\n') {
          if (ch === ';') j++;
          break;
        }
        j++;
      }
      const rawStmt = scriptContent.slice(i, j);
      const stmt = rawStmt.trim();
      if (stmt) {
        const lead = rawStmt.length - rawStmt.trimStart().length;
        const startInScript = i + lead;
        entries.push({
          text: stmt,
          needsSemi: !stmt.endsWith(';'),
          startInScript,
          endInScript: startInScript + stmt.length,
        });
      }
      i = j;
      continue;
    }

    // [export] interface Foo { ... }
    const ifaceMatch = /^(?:export\s+)?interface\s+[a-zA-Z_$][\w$]*/.exec(slice);
    if (ifaceMatch) {
      let j = i + ifaceMatch[0].length;
      while (j < len && scriptContent[j] !== '{') j++;
      if (j < len && scriptContent[j] === '{') {
        let depth = 0;
        while (j < len) {
          const ch = scriptContent[j]!;
          if (ch === '"' || ch === "'" || ch === '`') {
            j = scanQuoted(scriptContent, j, ch);
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              j++;
              break;
            }
          }
          j++;
        }
        const rawStmt = scriptContent.slice(i, j);
        const stmt = rawStmt.trim();
        const lead = rawStmt.length - rawStmt.trimStart().length;
        const startInScript = i + lead;
        entries.push({
          text: stmt,
          startInScript,
          endInScript: startInScript + stmt.length,
        });
        i = j;
        continue;
      }
    }

    // [export] type Foo = ...;
    const typeMatch = /^(?:export\s+)?type\s+[a-zA-Z_$][\w$]*/.exec(slice);
    if (typeMatch) {
      let j = i + typeMatch[0].length;
      let braceDepth = 0;
      let parenDepth = 0;
      let bracketDepth = 0;
      while (j < len) {
        const ch = scriptContent[j]!;
        if (ch === '"' || ch === "'" || ch === '`') {
          j = scanQuoted(scriptContent, j, ch);
          continue;
        }
        if (ch === '{') braceDepth++;
        else if (ch === '}') braceDepth--;
        else if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth--;
        else if (ch === '[') bracketDepth++;
        else if (ch === ']') bracketDepth--;
        else if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0) {
          if (ch === ';') {
            j++;
            break;
          }
          if (ch === '\n') {
            // Check if next non-space line continues the type expression
            const rest = scriptContent.slice(j + 1).trimStart();
            if (!rest.startsWith('|') && !rest.startsWith('&') && !rest.startsWith('?')) {
              break;
            }
          }
        }
        j++;
      }
      const rawStmt = scriptContent.slice(i, j);
      const stmt = rawStmt.trim();
      if (stmt) {
        const lead = rawStmt.length - rawStmt.trimStart().length;
        const startInScript = i + lead;
        entries.push({
          text: stmt,
          needsSemi: !stmt.endsWith(';'),
          startInScript,
          endInScript: startInScript + stmt.length,
        });
      }
      i = j;
      continue;
    }

    // Advance to next newline
    const nl = scriptContent.indexOf('\n', i);
    i = nl === -1 ? len : nl + 1;
  }

  return entries;
}

class VirtualTsBuilder {
  private chunks: string[] = [];
  private length = 0;
  private currentLine = 1;
  readonly mappings: VirtualMappingSegment[] = [];
  readonly lineMap = new Map<number, { line: number; column: number }>();

  get offset(): number {
    return this.length;
  }

  append(text: string): void {
    if (!text) return;
    this.chunks.push(text);
    this.length += text.length;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) this.currentLine++;
    }
  }

  appendLine(text = ''): void {
    this.append(`${text}\n`);
  }

  appendMapped(
    text: string,
    sourceStart: number,
    sourceEnd: number,
    srcLineMap: LineMap,
    kind: VirtualMappingKind,
    recordLineMap = true
  ): { genStart: number; genEnd: number } {
    const startLine = this.currentLine;
    const genStart = this.length;
    this.append(text);
    const genEnd = this.length;

    if (sourceEnd >= sourceStart && genEnd >= genStart) {
      this.mappings.push({
        genStart,
        genEnd,
        sourceStart,
        sourceEnd,
        kind,
      });
    }

    if (recordLineMap && !this.lineMap.has(startLine)) {
      const pos = srcLineMap.positionAt(sourceStart);
      this.lineMap.set(startLine, { line: pos.line, column: pos.column });
    }

    return { genStart, genEnd };
  }

  addWrapperMapping(
    genStart: number,
    genEnd: number,
    sourceStart: number,
    sourceEnd: number,
    kind: VirtualMappingKind
  ): void {
    if (genEnd > genStart && sourceEnd >= sourceStart) {
      this.mappings.push({ genStart, genEnd, sourceStart, sourceEnd, kind });
    }
  }

  toString(): string {
    return this.chunks.join('');
  }
}

function isValidPropertyIdentifier(name: string): boolean {
  return /^[a-zA-Z_$][\w$]*$/.test(name);
}

function isIdentifierDeclaredInScript(scriptSrc: string, name: string): boolean {
  if (!scriptSrc) return false;
  const re = new RegExp(
    `(?:\\bimport\\b[^;\\n]*\\b${name}\\b|\\b(?:function|const|let|var)\\s+${name}\\b)`
  );
  return re.test(scriptSrc);
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function generateTypecheckModule(source: string, filename: string): TypecheckModule {
  const sfc = parseSfc(source, filename);
  const srcLineMap = new LineMap(source);
  const builder = new VirtualTsBuilder();
  const scriptSrc = sfc.script?.content ?? '';

  // Ambient reactive & template helpers
  builder.appendLine('// @ts-nocheck-primitives-start');
  const ambientDecls: Array<[string, string]> = [
    ['state', 'declare function state<T>(initialValue: T): T;'],
    ['derive', 'declare function derive<T>(computation: () => T): T;'],
    ['effect', 'declare function effect(fn: () => void | (() => void)): () => void;'],
    ['reactive', 'declare function reactive<T extends object>(initial: T): T;'],
    ['raw', 'declare function raw<T>(proxy: T): T;'],
    ['isReactive', 'declare function isReactive(val: unknown): boolean;'],
    ['batch', 'declare function batch<T>(fn: () => T): T;'],
    ['flushSync', 'declare function flushSync(fn?: () => void): void;'],
    ['untrack', 'declare function untrack<T>(fn: () => T): T;'],
    ['props', 'declare function props<T extends object = Record<string, any>>(): T;'],
    ['bindable', 'declare function bindable<T = undefined>(defaultValue?: T): T;'],
    ['ref', 'declare function ref<T = any>(initial?: T | null): { current: T | null };'],
    [
      'context',
      'declare function context<T>(key: symbol | string, defaultValue?: T): { provide(value: T): void; inject(): T };',
    ],
    [
      'createResource',
      'declare function createResource<T, S = undefined>(source: () => S, fetcher: (source: S) => Promise<T>): (() => T | undefined) & { loading: () => boolean; error: () => unknown; refetch: () => void };',
    ],
    [
      'optimistic',
      'declare function optimistic<T, A = unknown>(source: () => T, updateFn: (current: T, action: A) => T): [() => T, (action: A) => () => void];',
    ],
    [
      'createOptimistic',
      'declare function createOptimistic<T, A = unknown>(source: () => T, updateFn: (current: T, action: A) => T): [() => T, (action: A) => () => void, () => number];',
    ],
    ['onMount', 'declare function onMount(fn: () => void | (() => void)): void;'],
    ['onDestroy', 'declare function onDestroy(fn: () => void): void;'],
    ['onCleanup', 'declare function onCleanup(fn: () => void): void;'],
    ['onError', 'declare function onError(fn: (err: unknown) => void): void;'],
    ['tick', 'declare function tick(): Promise<void>;'],
    [
      'crossfade',
      'declare function crossfade(defaults?: Record<string, any>): [any, any];',
    ],
    [
      'stagger',
      'declare function stagger(index: number, options?: { step?: number; base?: number; max?: number }): number;',
    ],
  ];

  for (const [name, decl] of ambientDecls) {
    if (!isIdentifierDeclaredInScript(scriptSrc, name)) {
      builder.appendLine(decl);
    }
  }

  for (const preset of ['fade', 'fly', 'scale', 'slide', 'flip', 'blur', 'draw']) {
    if (!new RegExp(`\\b${preset}\\b`).test(scriptSrc)) {
      builder.appendLine(
        `declare function ${preset}(node: any, params?: Record<string, any>): { delay?: number; duration?: number; easing?: (t: number) => number; css?: (t: number, u: number) => string; tick?: (t: number, u: number) => void };`
      );
    }
  }

  // Template typechecking runtime helpers
  builder.appendLine('interface HTMLElementEventMap {}');
  builder.appendLine(
    'declare function __sea_each<T>(source: Iterable<T> | ArrayLike<T>): [T, number][];'
  );
  builder.appendLine('declare function __sea_await<T>(value: T): Awaited<T>;');
  builder.appendLine(
    'declare function __sea_event<K extends keyof HTMLElementEventMap>(event: K, handler: ((e: HTMLElementEventMap[K]) => any) | undefined): void;'
  );
  builder.appendLine(
    'declare function __sea_event(event: string, handler: ((e: any) => any) | undefined): void;'
  );
  builder.appendLine('// @ts-nocheck-primitives-end');
  builder.appendLine('');

  let propsInfo: ScriptSliceInfo | null = null;
  let propsType = 'Record<string, any>';
  let dtsPreludeEntries: ScriptSliceInfo[] = [];
  const componentSites: ComponentPropSite[] = [];
  const templateScopes: TemplateScopeMapping[] = [];

  if (sfc.script) {
    propsInfo = extractPropsTypeInfo(sfc.script.content);
    propsType = propsInfo?.text ?? 'Record<string, any>';
    dtsPreludeEntries = extractDtsPreludeEntries(sfc.script.content);

    const scriptLines = sfc.script.content.split('\n');
    let cursor = sfc.script.contentStart;

    for (let i = 0; i < scriptLines.length; i++) {
      const lineText = scriptLines[i]!;
      const lineStartOffset = cursor;
      const lineEndOffset = cursor + lineText.length;
      builder.appendMapped(lineText, lineStartOffset, lineEndOffset, srcLineMap, 'script');
      if (i < scriptLines.length - 1) {
        builder.append('\n');
        cursor = lineEndOffset + 1;
      }
    }
    builder.appendLine('');
  }

  builder.appendLine('');
  builder.appendLine('// --- Sea Inferred Props ---');
  builder.appendLine(`type __SeaProps = ${propsType};`);

  if (sfc.template) {
    const templateDiagnostics: any[] = [];
    const templateAst = parseTemplate(
      sfc.template.content,
      sfc.template.contentStart,
      srcLineMap,
      filename,
      templateDiagnostics
    );

    builder.appendLine('');
    builder.appendLine('// --- Sea Template Typecheck ---');
    builder.appendLine('function __sea_typecheck_template__(_props: __SeaProps) {');

    const emitMappedExpr = (
      indent: string,
      expr: ExpressionInfo,
      kind: VirtualMappingKind = 'expr'
    ): void => {
      if (!expr.raw) {
        builder.append(indent);
        builder.appendMapped(';', expr.start, expr.end, srcLineMap, kind, false);
        builder.appendLine('');
        return;
      }
      builder.append(`${indent}void (`);
      builder.appendMapped(expr.raw, expr.start, expr.end, srcLineMap, kind);
      builder.appendLine(');');
    };

    const emitChild = (child: TemplateChild, indent = '  '): void => {
      switch (child.kind) {
        case 'interpolation':
        case 'raw-html': {
          emitMappedExpr(indent, child.expr, 'expr');
          break;
        }

        case 'const': {
          builder.append(`${indent}const `);
          const nameOffset = source.indexOf(child.name, child.span.start.offset);
          if (nameOffset !== -1 && nameOffset < child.expr.start) {
            builder.appendMapped(
              child.name,
              nameOffset,
              nameOffset + child.name.length,
              srcLineMap,
              'const-name',
              false
            );
          } else {
            builder.append(child.name);
          }
          builder.append(' = (');
          builder.appendMapped(child.expr.raw, child.expr.start, child.expr.end, srcLineMap, 'const-expr');
          builder.appendLine(');');
          break;
        }

        case 'if': {
          for (const branch of child.branches) {
            if (branch.test) {
              builder.append(`${indent}if (`);
              builder.appendMapped(
                branch.test.raw,
                branch.test.start,
                branch.test.end,
                srcLineMap,
                'if-test'
              );
              builder.appendLine(') {');
            } else {
              builder.appendLine(`${indent}{`);
            }
            for (const c of branch.children) emitChild(c, `${indent}  `);
            templateScopes.push({
              sourceStart: branch.span.start.offset,
              sourceEnd: branch.span.end.offset,
              genInsertOffset: builder.offset,
            });
            builder.appendLine(`${indent}}`);
          }
          break;
        }

        case 'each': {
          // Locate exact offsets of item and index bindings inside `{#each source as item, idx (key)}`
          const afterSourceSlice = source.slice(child.source.end, child.span.end.offset);
          const asMatch = /\bas\s+([a-zA-Z_$][\w$]*)(?:\s*,\s*([a-zA-Z_$][\w$]*))?/.exec(
            afterSourceSlice
          );
          let itemStart = child.source.end;
          let itemEnd = child.source.end;
          let indexStart = child.source.end;
          let indexEnd = child.source.end;

          if (asMatch) {
            const fullIdx = afterSourceSlice.indexOf(asMatch[1]!, asMatch.index);
            if (fullIdx !== -1) {
              itemStart = child.source.end + fullIdx;
              itemEnd = itemStart + asMatch[1]!.length;
            }
            if (child.index && asMatch[2]) {
              const idxRel = afterSourceSlice.indexOf(
                asMatch[2],
                fullIdx !== -1 ? fullIdx + asMatch[1]!.length : asMatch.index
              );
              if (idxRel !== -1) {
                indexStart = child.source.end + idxRel;
                indexEnd = indexStart + asMatch[2].length;
              }
            }
          }

          builder.append(`${indent}for (const [`);
          builder.appendMapped(child.item, itemStart, itemEnd, srcLineMap, 'each-item', false);
          if (child.index) {
            builder.append(', ');
            builder.appendMapped(child.index, indexStart, indexEnd, srcLineMap, 'each-index', false);
          }
          builder.append('] of __sea_each((');
          builder.appendMapped(
            child.source.raw,
            child.source.start,
            child.source.end,
            srcLineMap,
            'each-source'
          );
          builder.appendLine('))) {');

          if (child.key) {
            emitMappedExpr(`${indent}  `, child.key, 'each-key');
          }
          for (const c of child.children) emitChild(c, `${indent}  `);
          templateScopes.push({
            sourceStart: child.span.start.offset,
            sourceEnd: child.span.end.offset,
            genInsertOffset: builder.offset,
          });
          builder.appendLine(`${indent}}`);

          if (child.elseChildren) {
            builder.appendLine(`${indent}{`);
            for (const c of child.elseChildren) emitChild(c, `${indent}  `);
            builder.appendLine(`${indent}}`);
          }
          break;
        }

        case 'await': {
          emitMappedExpr(indent, child.expr, 'await-expr');
          if (child.pendingChildren) {
            builder.appendLine(`${indent}{`);
            for (const c of child.pendingChildren) emitChild(c, `${indent}  `);
            builder.appendLine(`${indent}}`);
          }
          if (child.thenChildren) {
            builder.appendLine(`${indent}{`);
            if (child.thenVar) {
              const thenIdx = source.indexOf(child.thenVar, child.expr.end);
              builder.append(`${indent}  const `);
              if (thenIdx !== -1 && thenIdx < child.span.end.offset) {
                builder.appendMapped(
                  child.thenVar,
                  thenIdx,
                  thenIdx + child.thenVar.length,
                  srcLineMap,
                  'await-then',
                  false
                );
              } else {
                builder.append(child.thenVar);
              }
              builder.append(' = __sea_await((');
              builder.appendMapped(
                child.expr.raw,
                child.expr.start,
                child.expr.end,
                srcLineMap,
                'await-expr',
                false
              );
              builder.appendLine('));');
            }
            for (const c of child.thenChildren) emitChild(c, `${indent}  `);
            templateScopes.push({
              sourceStart: child.span.start.offset,
              sourceEnd: child.span.end.offset,
              genInsertOffset: builder.offset,
            });
            builder.appendLine(`${indent}}`);
          }
          if (child.catchChildren) {
            builder.appendLine(`${indent}{`);
            if (child.catchVar) {
              const catchMarker = source.indexOf(':catch', child.expr.end);
              const searchFrom = catchMarker !== -1 ? catchMarker : child.expr.end;
              const catchIdx = source.indexOf(child.catchVar, searchFrom);
              builder.append(`${indent}  const `);
              if (catchIdx !== -1 && catchIdx < child.span.end.offset) {
                builder.appendMapped(
                  child.catchVar,
                  catchIdx,
                  catchIdx + child.catchVar.length,
                  srcLineMap,
                  'await-catch',
                  false
                );
              } else {
                builder.append(child.catchVar);
              }
              builder.appendLine(': unknown = undefined;');
            }
            for (const c of child.catchChildren) emitChild(c, `${indent}  `);
            builder.appendLine(`${indent}}`);
          }
          break;
        }

        case 'element': {
          emitElement(child, indent);
          break;
        }
      }
    };

    const emitElement = (el: ElementNode, indent: string): void => {
      const isBuiltInElement =
        el.isBoundary ||
        el.isPortal ||
        el.isSlot ||
        el.isDynamicComponent ||
        ((el.tag === 'Boundary' || el.tag === 'Portal') &&
          !new RegExp(`\\b${el.tag}\\b`).test(scriptSrc));

      const tagNameStart = el.span.start.offset + 1;
      const tagNameEnd = tagNameStart + el.tag.length;

      if (!isBuiltInElement && (el.isComponent || /^[A-Z]/.test(el.tag) || el.tag.includes('.'))) {
        // Component invocation type check with multiline props & exact prop-name / prop-value mappings
        builder.append(indent);
        const tagGenSpan = builder.appendMapped(
          el.tag,
          tagNameStart,
          tagNameEnd,
          srcLineMap,
          'component-tag'
        );
        builder.append('(');

        const propsObjStart = builder.offset;
        builder.appendLine('{');

        const propSpans: ComponentPropSpan[] = [];
        const existingPropNames: string[] = [];

        for (const prop of el.props) {
          if (prop.kind === 'attribute') {
            builder.append(`${indent}  `);
            const keyText = isValidPropertyIdentifier(prop.name)
              ? prop.name
              : JSON.stringify(prop.name);
            const nameStart =
              prop.shorthand && typeof prop.value === 'object'
                ? prop.value.start
                : prop.span.start.offset;
            const nameEnd =
              prop.shorthand && typeof prop.value === 'object'
                ? prop.value.end
                : prop.span.start.offset + prop.name.length;

            const genNameSpan = builder.appendMapped(
              keyText,
              nameStart,
              nameEnd,
              srcLineMap,
              'prop-name'
            );
            builder.append(': ');
            let genValSpan: { genStart: number; genEnd: number };
            if (prop.value === true) {
              genValSpan = builder.appendMapped(
                'true',
                prop.span.start.offset,
                prop.span.end.offset,
                srcLineMap,
                'prop-value',
                false
              );
            } else if (typeof prop.value === 'string') {
              const eqIdx = source.indexOf('=', nameEnd);
              const valStart = eqIdx !== -1 ? eqIdx + 1 : prop.span.start.offset;
              genValSpan = builder.appendMapped(
                JSON.stringify(prop.value),
                valStart,
                prop.span.end.offset,
                srcLineMap,
                'prop-value',
                false
              );
            } else {
              builder.append('(');
              genValSpan = builder.appendMapped(
                prop.value.raw,
                prop.value.start,
                prop.value.end,
                srcLineMap,
                'prop-value'
              );
              builder.append(')');
            }
            builder.appendLine(',');
            existingPropNames.push(prop.name);
            propSpans.push({
              name: prop.name,
              start: nameStart,
              end: nameEnd,
              genNameStart: genNameSpan.genStart,
              genNameEnd: genNameSpan.genEnd,
              genValueStart: genValSpan.genStart,
              genValueEnd: genValSpan.genEnd,
            });
          } else if (prop.kind === 'event') {
            builder.append(`${indent}  `);
            const evtPropName = `on${prop.event}`;
            const genNameSpan = builder.appendMapped(
              evtPropName,
              prop.span.start.offset,
              prop.span.start.offset +
                Math.min(prop.span.end.offset - prop.span.start.offset, evtPropName.length),
              srcLineMap,
              'prop-name'
            );
            builder.append(': (');
            const genValSpan = builder.appendMapped(
              prop.handler.raw,
              prop.handler.start,
              prop.handler.end,
              srcLineMap,
              'prop-value'
            );
            builder.appendLine('),');
            existingPropNames.push(evtPropName);
            propSpans.push({
              name: evtPropName,
              start: prop.span.start.offset,
              end:
                prop.span.start.offset +
                Math.min(prop.span.end.offset - prop.span.start.offset, evtPropName.length),
              genNameStart: genNameSpan.genStart,
              genNameEnd: genNameSpan.genEnd,
              genValueStart: genValSpan.genStart,
              genValueEnd: genValSpan.genEnd,
            });
          } else if (prop.kind === 'bind' && prop.target !== 'this') {
            builder.append(`${indent}  `);
            const keyText = isValidPropertyIdentifier(prop.target)
              ? prop.target
              : JSON.stringify(prop.target);
            const targetStart = source.indexOf(prop.target, prop.span.start.offset);
            const tStart = targetStart !== -1 ? targetStart : prop.span.start.offset;
            const tEnd = targetStart !== -1 ? targetStart + prop.target.length : prop.span.end.offset;
            const genNameSpan = builder.appendMapped(keyText, tStart, tEnd, srcLineMap, 'prop-name');
            builder.append(': (');
            const genValSpan = builder.appendMapped(
              prop.expr.raw,
              prop.expr.start,
              prop.expr.end,
              srcLineMap,
              'prop-value'
            );
            builder.appendLine('),');
            existingPropNames.push(prop.target);
            propSpans.push({
              name: prop.target,
              start: tStart,
              end: tEnd,
              genNameStart: genNameSpan.genStart,
              genNameEnd: genNameSpan.genEnd,
              genValueStart: genValSpan.genStart,
              genValueEnd: genValSpan.genEnd,
            });
          } else if (prop.kind === 'spread') {
            builder.append(`${indent}  ...(`);
            builder.appendMapped(
              prop.expr.raw,
              prop.expr.start,
              prop.expr.end,
              srcLineMap,
              'prop-value'
            );
            builder.appendLine('),');
          }
        }

        builder.append(`${indent}  `);
        const propsInsertGenOffset = builder.offset;
        builder.appendLine('');
        builder.append(`${indent}}`);
        const propsObjEnd = builder.offset;
        builder.appendLine(');');

        // Wrapper mapping so object-level errors (e.g., TS2741 missing required prop) highlight <ComponentName
        builder.addWrapperMapping(
          propsObjStart,
          propsObjEnd,
          tagNameStart,
          tagNameEnd,
          'component-props'
        );

        let openTagCursor = tagNameEnd;
        for (const prop of el.props) {
          if (prop.span.end.offset > openTagCursor) {
            openTagCursor = prop.span.end.offset;
          }
        }
        while (openTagCursor < el.span.end.offset && /\s/.test(source[openTagCursor] ?? '')) {
          openTagCursor++;
        }
        if (source.startsWith('/>', openTagCursor)) openTagCursor += 2;
        else if (source[openTagCursor] === '>') openTagCursor += 1;

        componentSites.push({
          tagName: el.tag,
          tagNameStart,
          tagNameEnd,
          openTagEnd: Math.min(el.span.end.offset, openTagCursor),
          tagGenStart: tagGenSpan.genStart,
          tagGenEnd: tagGenSpan.genEnd,
          propsInsertGenOffset,
          existingPropNames,
          propSpans,
        });
      } else {
        // Standard HTML or built-in Sea element
        for (const prop of el.props) {
          if (prop.kind === 'attribute' && typeof prop.value === 'object') {
            emitMappedExpr(indent, prop.value, 'directive-expr');
          } else if (prop.kind === 'event') {
            builder.append(`${indent}__sea_event(${JSON.stringify(prop.event)}, (`);
            builder.appendMapped(
              prop.handler.raw,
              prop.handler.start,
              prop.handler.end,
              srcLineMap,
              'directive-expr'
            );
            builder.appendLine('));');
          } else if (
            prop.kind === 'class' ||
            prop.kind === 'style' ||
            prop.kind === 'prop' ||
            prop.kind === 'bind' ||
            prop.kind === 'ref' ||
            prop.kind === 'spread'
          ) {
            emitMappedExpr(indent, prop.expr, 'directive-expr');
          } else if (prop.kind === 'use') {
            builder.append(`${indent}(() => `);
            const nameStart = source.indexOf(prop.name, prop.span.start.offset);
            if (nameStart !== -1) {
              builder.appendMapped(
                prop.name,
                nameStart,
                nameStart + prop.name.length,
                srcLineMap,
                'directive-name'
              );
            } else {
              builder.append(prop.name);
            }
            builder.append('(null as any');
            if (prop.expr) {
              builder.append(', (');
              builder.appendMapped(
                prop.expr.raw,
                prop.expr.start,
                prop.expr.end,
                srcLineMap,
                'directive-expr'
              );
              builder.append(')');
            }
            builder.appendLine('))();');
          } else if (prop.kind === 'transition' || prop.kind === 'animate') {
            builder.append(`${indent}(() => `);
            const nameStart = source.indexOf(prop.name, prop.span.start.offset);
            if (nameStart !== -1) {
              builder.appendMapped(
                prop.name,
                nameStart,
                nameStart + prop.name.length,
                srcLineMap,
                'directive-name'
              );
            } else {
              builder.append(prop.name);
            }
            builder.append('(null as any');
            if (prop.expr) {
              builder.append(', (');
              builder.appendMapped(
                prop.expr.raw,
                prop.expr.start,
                prop.expr.end,
                srcLineMap,
                'directive-expr'
              );
              builder.append(')');
            } else {
              builder.append(', undefined');
            }
            builder.appendLine('))();');
          } else if (prop.kind === 'client' && prop.expr) {
            emitMappedExpr(indent, prop.expr, 'directive-expr');
          }
        }
      }

      for (const c of el.children) {
        emitChild(c, indent);
      }

      if (el.catchBranch) {
        builder.appendLine(`${indent}{`);
        if (el.catchBranch.errorVar) {
          const errIdx = source.indexOf(el.catchBranch.errorVar, el.catchBranch.span.start.offset);
          builder.append(`${indent}  const `);
          if (errIdx !== -1 && errIdx < el.catchBranch.span.end.offset) {
            builder.appendMapped(
              el.catchBranch.errorVar,
              errIdx,
              errIdx + el.catchBranch.errorVar.length,
              srcLineMap,
              'await-catch',
              false
            );
          } else {
            builder.append(el.catchBranch.errorVar);
          }
          builder.appendLine(': unknown = undefined;');
        }
        if (el.catchBranch.resetVar) {
          const resetSearchFrom = el.catchBranch.errorVar
            ? Math.max(
                el.catchBranch.span.start.offset,
                source.indexOf(el.catchBranch.errorVar, el.catchBranch.span.start.offset) +
                  el.catchBranch.errorVar.length
              )
            : el.catchBranch.span.start.offset;
          const resetIdx = source.indexOf(el.catchBranch.resetVar, resetSearchFrom);
          builder.append(`${indent}  const `);
          if (resetIdx !== -1 && resetIdx < el.catchBranch.span.end.offset) {
            builder.appendMapped(
              el.catchBranch.resetVar,
              resetIdx,
              resetIdx + el.catchBranch.resetVar.length,
              srcLineMap,
              'await-catch',
              false
            );
          } else {
            builder.append(el.catchBranch.resetVar);
          }
          builder.appendLine(' = (): void => {};');
        }
        for (const c of el.catchBranch.children) {
          emitChild(c, `${indent}  `);
        }
        templateScopes.push({
          sourceStart: el.catchBranch.span.start.offset,
          sourceEnd: el.catchBranch.span.end.offset,
          genInsertOffset: builder.offset,
        });
        builder.appendLine(`${indent}}`);
      }
    };

    if (templateAst) {
      for (const child of templateAst.children) {
        emitChild(child, '  ');
      }
      templateScopes.push({
        sourceStart: sfc.template.contentStart,
        sourceEnd: sfc.template.contentEnd,
        genInsertOffset: builder.offset,
      });
    }

    builder.appendLine('}');
  }

  builder.appendLine('');
  builder.appendLine(
    'export default function __SeaComponent(__props: __SeaProps, _slots?: Record<string, () => any>): any {'
  );
  if (sfc.template) {
    builder.appendLine('  void __sea_typecheck_template__(__props);');
  }
  builder.appendLine('  return null;');
  builder.appendLine('}');

  const dtsBuilder = new VirtualTsBuilder();
  dtsBuilder.appendLine('// Auto-generated Sea Component Type Definition');
  const scriptBase = sfc.script?.contentStart ?? 0;

  for (const entry of dtsPreludeEntries) {
    dtsBuilder.appendMapped(
      entry.text,
      scriptBase + entry.startInScript,
      scriptBase + entry.endInScript,
      srcLineMap,
      'script'
    );
    dtsBuilder.appendLine(entry.needsSemi ? ';' : '');
  }

  dtsBuilder.append('type __SeaProps = ');
  if (propsInfo) {
    dtsBuilder.appendMapped(
      propsInfo.text,
      scriptBase + propsInfo.startInScript,
      scriptBase + propsInfo.endInScript,
      srcLineMap,
      'script'
    );
  } else {
    dtsBuilder.append(propsType);
  }
  dtsBuilder.appendLine(';');

  const componentAnchorStart = propsInfo
    ? scriptBase + propsInfo.startInScript
    : sfc.script
      ? sfc.script.contentStart
      : 0;
  const componentAnchorEnd = propsInfo
    ? scriptBase + propsInfo.endInScript
    : Math.min(source.length, componentAnchorStart + 1);

  dtsBuilder.appendMapped(
    'declare const _default: (props: __SeaProps, slots?: Record<string, () => any>) => any;',
    componentAnchorStart,
    componentAnchorEnd,
    srcLineMap,
    'script'
  );
  dtsBuilder.appendLine('');
  dtsBuilder.appendMapped(
    'export default _default;',
    componentAnchorStart,
    componentAnchorEnd,
    srcLineMap,
    'script'
  );
  dtsBuilder.appendLine('');

  const code = builder.toString();
  const dtsCode = dtsBuilder.toString();
  const genLineMap = new LineMap(code);
  const mappings = builder.mappings;
  const dtsMappings = dtsBuilder.mappings;

  const findBestSegmentForGenOffset = (
    segList: VirtualMappingSegment[],
    genOffset: number
  ): VirtualMappingSegment | null => {
    let best: VirtualMappingSegment | null = null;
    let bestLen = Infinity;
    for (const seg of segList) {
      if (genOffset >= seg.genStart && genOffset <= seg.genEnd) {
        const len = seg.genEnd - seg.genStart;
        if (len < bestLen) {
          best = seg;
          bestLen = len;
        }
      }
    }
    return best;
  };

  const mapOffsetInsideSegment = (genOffset: number, seg: VirtualMappingSegment): number => {
    const genLen = seg.genEnd - seg.genStart;
    const srcLen = seg.sourceEnd - seg.sourceStart;
    const delta = clamp(genOffset - seg.genStart, 0, genLen);
    if (genLen === srcLen) {
      return seg.sourceStart + delta;
    }
    return seg.sourceStart + clamp(delta, 0, srcLen);
  };

  const mapToSourceOffset = (genOffset: number): MappedPosition | null => {
    const seg = findBestSegmentForGenOffset(mappings, genOffset);
    if (!seg) return null;
    const srcOffset = mapOffsetInsideSegment(genOffset, seg);
    const pos = srcLineMap.positionAt(srcOffset);
    return {
      ...pos,
      kind: seg.kind,
    };
  };

  const mapSpanAgainstSegments = (
    segList: VirtualMappingSegment[],
    normStart: number,
    normEnd: number
  ): SourceSpanMapping | null => {
    let containingSeg: VirtualMappingSegment | null = null;
    let containingLen = Infinity;
    for (const seg of segList) {
      if (normStart >= seg.genStart && normEnd <= seg.genEnd) {
        const len = seg.genEnd - seg.genStart;
        if (len < containingLen) {
          containingSeg = seg;
          containingLen = len;
        }
      }
    }

    if (containingSeg) {
      if (containingSeg.kind === 'component-props') {
        return {
          start: srcLineMap.positionAt(containingSeg.sourceStart),
          end: srcLineMap.positionAt(containingSeg.sourceEnd),
          kind: containingSeg.kind,
        };
      }
      const sOff = mapOffsetInsideSegment(normStart, containingSeg);
      const eOff =
        normEnd === normStart
          ? Math.min(containingSeg.sourceEnd, sOff + 1)
          : mapOffsetInsideSegment(normEnd, containingSeg);
      return {
        start: srcLineMap.positionAt(sOff),
        end: srcLineMap.positionAt(Math.max(sOff, eOff)),
        kind: containingSeg.kind,
      };
    }

    const overlapping = segList.filter(
      (seg) =>
        seg.kind !== 'component-props' &&
        seg.genEnd > normStart &&
        seg.genStart < normEnd
    );

    if (overlapping.length > 0) {
      overlapping.sort((a, b) => a.genStart - b.genStart);
      const first = overlapping[0]!;
      const last = overlapping[overlapping.length - 1]!;
      const sOff =
        normStart >= first.genStart
          ? mapOffsetInsideSegment(normStart, first)
          : first.sourceStart;
      const eOff =
        normEnd <= last.genEnd ? mapOffsetInsideSegment(normEnd, last) : last.sourceEnd;
      const finalStart = Math.min(sOff, eOff);
      const finalEnd = Math.max(sOff, eOff);
      return {
        start: srcLineMap.positionAt(finalStart),
        end: srcLineMap.positionAt(finalEnd),
        kind: first.kind,
      };
    }

    return null;
  };

  const mapToSourceSpan = (genStart: number, genEnd: number): SourceSpanMapping | null => {
    const normStart = Math.min(genStart, genEnd);
    const normEnd = Math.max(genStart, genEnd);

    const exact = mapSpanAgainstSegments(mappings, normStart, normEnd);
    if (exact) return exact;

    // Fallback: line-level mapping
    const genPos = genLineMap.positionAt(normStart);
    const remapped = remapPosition(genPos.line, genPos.column);
    const lines = source.split('\n');
    const lineIdx = clamp(remapped.line - 1, 0, Math.max(0, lines.length - 1));
    let offset = 0;
    for (let i = 0; i < lineIdx; i++) {
      offset += (lines[i]?.length ?? 0) + 1;
    }
    const colOffset = Math.max(0, remapped.column - 1);
    const finalStart = clamp(offset + colOffset, 0, source.length);
    const finalEnd = clamp(finalStart + Math.max(1, normEnd - normStart), finalStart, source.length);
    return {
      start: srcLineMap.positionAt(finalStart),
      end: srcLineMap.positionAt(finalEnd),
    };
  };

  const mapDtsToSourceSpan = (dtsStart: number, dtsEnd: number): SourceSpanMapping | null => {
    const normStart = Math.min(dtsStart, dtsEnd);
    const normEnd = Math.max(dtsStart, dtsEnd);
    return mapSpanAgainstSegments(dtsMappings, normStart, normEnd);
  };

  const mapToGeneratedOffset = (sourceOffset: number): MappedPosition | null => {
    let best: VirtualMappingSegment | null = null;
    let bestLen = Infinity;
    for (const seg of mappings) {
      if (seg.kind === 'component-props') continue;
      if (sourceOffset >= seg.sourceStart && sourceOffset <= seg.sourceEnd) {
        const len = seg.sourceEnd - seg.sourceStart;
        if (len < bestLen) {
          best = seg;
          bestLen = len;
        }
      }
    }
    if (!best) return null;

    const srcLen = best.sourceEnd - best.sourceStart;
    const genLen = best.genEnd - best.genStart;
    const delta = clamp(sourceOffset - best.sourceStart, 0, srcLen);
    const genOffset =
      genLen === srcLen ? best.genStart + delta : best.genStart + clamp(delta, 0, genLen);
    const pos = genLineMap.positionAt(genOffset);
    return {
      ...pos,
      kind: best.kind,
    };
  };

  const genLineStarts: number[] = [0];
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) genLineStarts.push(i + 1);
  }

  const remapPosition = (genLine: number, genCol: number): { line: number; column: number } => {
    if (genLine >= 1 && genLine <= genLineStarts.length) {
      const lineStart = genLineStarts[genLine - 1]!;
      const genOffset = lineStart + Math.max(0, genCol - 1);
      const exactMapped = mapToSourceOffset(genOffset);
      if (exactMapped) {
        return { line: exactMapped.line, column: exactMapped.column };
      }
    }

    const exact = builder.lineMap.get(genLine);
    if (exact) {
      return { line: exact.line, column: genCol || exact.column };
    }
    for (let l = genLine; l >= 1; l--) {
      const hit = builder.lineMap.get(l);
      if (hit) return { line: hit.line, column: genCol || hit.column };
    }
    return { line: 1, column: genCol || 1 };
  };

  return {
    code,
    dtsCode,
    sourceFile: filename,
    lineMap: builder.lineMap,
    mappings,
    dtsMappings,
    componentSites,
    templateScopes,
    remapPosition,
    mapToSourceOffset,
    mapToSourceSpan,
    mapToGeneratedOffset,
    mapDtsToSourceSpan,
  };
}
