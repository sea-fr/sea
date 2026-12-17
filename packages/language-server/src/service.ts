import { compile, parseSfc, type ParsedSfc } from '@sea/compiler';
import { formatSea } from 'prettier-plugin-sea';
import { getCodeActionsForRange, getQuickFixDiagnostics } from './code-actions';
import { detectTemplateCursorContext, getCompletionsForPosition } from './completions';
import { getHoverForPosition } from './hover';
import { SeaTypeScriptBridge } from './ts-bridge';
import {
  type CodeAction,
  type CodeActionContext,
  type CompletionList,
  type Diagnostic,
  DiagnosticSeverity,
  type DocumentSymbol,
  type Hover,
  type Location,
  type Position,
  type Range,
  type SemanticTokens,
  type SemanticTokensLegend,
  SymbolKind,
  type TextEdit,
} from './types';

export const SEMANTIC_LEGEND: SemanticTokensLegend = {
  tokenTypes: ['keyword', 'type', 'function', 'variable', 'property', 'class', 'operator'],
  tokenModifiers: ['declaration', 'definition', 'readonly', 'defaultLibrary'],
};

export interface SeaLanguageServiceOptions {
  workspaceRoot?: string;
  enableTypeChecking?: boolean;
}

export class SeaLanguageService {
  private documents = new Map<string, { text: string; version: number }>();
  private tsBridge: SeaTypeScriptBridge | null;

  constructor(options: SeaLanguageServiceOptions = {}) {
    this.tsBridge =
      options.enableTypeChecking === false
        ? null
        : new SeaTypeScriptBridge(options.workspaceRoot ?? process.cwd());
  }

  public openDocument(uri: string, text: string, version: number): void {
    this.documents.set(uri, { text, version });
    this.tsBridge?.syncDocument(uri, text, version);
  }

  public updateDocument(uri: string, text: string, version: number): void {
    this.documents.set(uri, { text, version });
    this.tsBridge?.syncDocument(uri, text, version);
  }

  public closeDocument(uri: string): void {
    this.documents.delete(uri);
    this.tsBridge?.removeDocument(uri);
  }

  public dispose(): void {
    this.tsBridge?.dispose();
  }

  public getDocument(uri: string): { text: string; version: number } | undefined {
    return this.documents.get(uri);
  }

  public getDiagnostics(uri: string): Diagnostic[] {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    const filename = uri.replace(/^file:\/\//, '');
    const diagnostics: Diagnostic[] = [];

    try {
      const result = compile(doc.text, { filename, sourceMaps: false });
      for (const diag of result.diagnostics) {
        const startLine = Math.max(0, (diag.span?.start.line ?? 1) - 1);
        const startCol = Math.max(0, (diag.span?.start.column ?? 1) - 1);
        const endLine = Math.max(0, (diag.span?.end.line ?? startLine + 1) - 1);
        const endCol = Math.max(0, (diag.span?.end.column ?? startCol + 1) - 1);

        diagnostics.push({
          range: {
            start: { line: startLine, character: startCol },
            end: { line: endLine, character: endCol },
          },
          severity:
            diag.severity === 'error'
              ? DiagnosticSeverity.Error
              : diag.severity === 'warning'
                ? DiagnosticSeverity.Warning
                : DiagnosticSeverity.Information,
          code: diag.code,
          source: 'sea',
          message: diag.message,
        });
      }
    } catch (err: any) {
      diagnostics.push({
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 1 },
        },
        severity: DiagnosticSeverity.Error,
        source: 'sea',
        message: err?.message || String(err),
      });
    }

    try {
      for (const qfDiag of getQuickFixDiagnostics(doc.text)) {
        diagnostics.push(qfDiag);
      }
    } catch {
      // Ignore resilient quick-fix scan failures
    }

    if (this.tsBridge) {
      const tsDiags = this.tsBridge.getDiagnostics(uri);
      for (const td of tsDiags) {
        diagnostics.push(td);
      }
    }

    return diagnostics;
  }

  public getCodeActions(
    uri: string,
    range: Range,
    context?: CodeActionContext
  ): CodeAction[] {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    // Ensure compiler & quick-fix diagnostics are available even if client sends context.diagnostics = []
    const serviceDiags = this.getDiagnostics(uri);
    const contextDiags = context?.diagnostics ?? [];
    const seen = new Set<string>();
    const combined: Diagnostic[] = [];

    for (const d of [...contextDiags, ...serviceDiags]) {
      const key = `${d.code ?? ''}:${d.range.start.line}:${d.range.start.character}:${d.range.end.line}:${d.range.end.character}:${d.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(d);
      }
    }

    return getCodeActionsForRange(uri, doc.text, range, context, combined);
  }

  public getCompletions(uri: string, position: Position): CompletionList {
    const doc = this.documents.get(uri);
    if (!doc) return { isIncomplete: false, items: [] };

    const ctx = detectTemplateCursorContext(doc.text, position.line, position.character);
    const staticCompletions = getCompletionsForPosition(doc.text, position.line, position.character);
    const tsCompletions = this.tsBridge ? this.tsBridge.getCompletions(uri, position) : [];
    const importedTagCompletions =
      ctx.block === 'template-tag-name' && this.tsBridge
        ? this.tsBridge.getImportedComponentTags(uri)
        : [];

    const seen = new Set<string>();
    const merged: CompletionList['items'] = [];
    const pushUnique = (list: CompletionList['items']) => {
      for (const item of list) {
        if (!seen.has(item.label)) {
          seen.add(item.label);
          merged.push(item);
        }
      }
    };

    if (ctx.block === 'template-tag-name') {
      pushUnique(importedTagCompletions);
      pushUnique(staticCompletions.items);
      return { isIncomplete: false, items: merged };
    }

    if (
      (ctx.block === 'template-attr' && ctx.isComponent) ||
      ctx.block === 'template-expr' ||
      (ctx.block === 'script' && ctx.isDotAccess)
    ) {
      pushUnique(tsCompletions);
      pushUnique(staticCompletions.items);
      return { isIncomplete: false, items: merged };
    }

    if (ctx.block === 'template-block-trigger') {
      pushUnique(staticCompletions.items);
      pushUnique(tsCompletions);
      return { isIncomplete: false, items: merged };
    }

    pushUnique(staticCompletions.items);
    pushUnique(tsCompletions);
    return { isIncomplete: false, items: merged };
  }

  public getHover(uri: string, position: Position): Hover | null {
    const doc = this.documents.get(uri);
    if (!doc) return null;

    if (this.tsBridge?.isOnComponentProp(uri, position)) {
      const propHover = this.tsBridge.getHover(uri, position);
      if (propHover) return propHover;
    }

    const seaHover = getHoverForPosition(doc.text, position.line, position.character);
    if (seaHover) return seaHover;
    return this.tsBridge ? this.tsBridge.getHover(uri, position) : null;
  }

  public getDocumentSymbols(uri: string): DocumentSymbol[] {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    const filename = uri.replace(/^file:\/\//, '');
    const sfc: ParsedSfc = parseSfc(doc.text, filename);
    const symbols: DocumentSymbol[] = [];

    if (sfc.script) {
      const startLine = sfc.script.span.start.line - 1;
      const endLine = sfc.script.span.end.line - 1;
      const range: Range = {
        start: { line: startLine, character: 0 },
        end: { line: endLine, character: sfc.script.span.end.column },
      };

      const childSymbols: DocumentSymbol[] = [];
      const lines = sfc.script.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!;
        const fnMatch = /\bfunction\s+([a-zA-Z_$][\w$]*)/.exec(l);
        if (fnMatch) {
          const fnName = fnMatch[1]!;
          const currentLine = startLine + i + 1;
          childSymbols.push({
            name: fnName,
            kind: SymbolKind.Function,
            range: {
              start: { line: currentLine, character: 0 },
              end: { line: currentLine, character: l.length },
            },
            selectionRange: {
              start: { line: currentLine, character: l.indexOf(fnName) },
              end: { line: currentLine, character: l.indexOf(fnName) + fnName.length },
            },
          });
        }

        const stateMatch = /\b(?:let|const)\s+([a-zA-Z_$][\w$]*)\s*=\s*(?:state|derive)\(/.exec(l);
        if (stateMatch) {
          const varName = stateMatch[1]!;
          const currentLine = startLine + i + 1;
          childSymbols.push({
            name: varName,
            detail: l.includes('derive(') ? 'derive()' : 'state()',
            kind: SymbolKind.Variable,
            range: {
              start: { line: currentLine, character: 0 },
              end: { line: currentLine, character: l.length },
            },
            selectionRange: {
              start: { line: currentLine, character: l.indexOf(varName) },
              end: { line: currentLine, character: l.indexOf(varName) + varName.length },
            },
          });
        }
      }

      symbols.push({
        name: `<script lang="${sfc.script.lang}">`,
        kind: SymbolKind.Module,
        range,
        selectionRange: range,
        children: childSymbols,
      });
    }

    if (sfc.template) {
      const startLine = sfc.template.span.start.line - 1;
      const endLine = sfc.template.span.end.line - 1;
      const range: Range = {
        start: { line: startLine, character: 0 },
        end: { line: endLine, character: sfc.template.span.end.column },
      };

      const childSymbols: DocumentSymbol[] = [];
      const lines = sfc.template.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!;
        const compMatch = /<([A-Z][a-zA-Z0-9_.-]*)/.exec(l);
        if (compMatch) {
          const compName = compMatch[1]!;
          const currentLine = startLine + i + 1;
          childSymbols.push({
            name: `<${compName}>`,
            kind: SymbolKind.Class,
            range: {
              start: { line: currentLine, character: 0 },
              end: { line: currentLine, character: l.length },
            },
            selectionRange: {
              start: { line: currentLine, character: l.indexOf(compName) },
              end: { line: currentLine, character: l.indexOf(compName) + compName.length },
            },
          });
        }
      }

      symbols.push({
        name: '<template>',
        kind: SymbolKind.Namespace,
        range,
        selectionRange: range,
        children: childSymbols,
      });
    }

    for (const style of sfc.styles) {
      const startLine = style.span.start.line - 1;
      const endLine = style.span.end.line - 1;
      const range: Range = {
        start: { line: startLine, character: 0 },
        end: { line: endLine, character: style.span.end.column },
      };
      symbols.push({
        name: `<style${style.lang ? ` lang="${style.lang}"` : ''}>`,
        kind: SymbolKind.Property,
        range,
        selectionRange: range,
      });
    }

    return symbols;
  }

  public async formatDocument(
    uri: string,
    options?: { singleQuote?: boolean; tabWidth?: number; semi?: boolean }
  ): Promise<TextEdit[]> {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    const formatted = await formatSea(doc.text, {
      singleQuote: options?.singleQuote ?? true,
      tabWidth: options?.tabWidth ?? 2,
      semi: options?.semi ?? true,
    });

    if (formatted === doc.text) {
      return [];
    }

    const lines = doc.text.split('\n');
    const lastLine = lines.length - 1;
    const lastChar = lines[lastLine] ? lines[lastLine]!.length : 0;

    return [
      {
        range: {
          start: { line: 0, character: 0 },
          end: { line: lastLine, character: lastChar },
        },
        newText: formatted,
      },
    ];
  }

  public getDefinition(uri: string, position: Position): Location | null {
    const doc = this.documents.get(uri);
    if (!doc) return null;

    if (this.tsBridge) {
      const tsDef = this.tsBridge.getDefinition(uri, position);
      if (tsDef) return tsDef;
    }

    const lines = doc.text.split('\n');
    const currentLine = lines[position.line];
    if (!currentLine) return null;

    // Detect word at position
    let start = position.character;
    while (start > 0 && /[\w$]/.test(currentLine[start - 1] ?? '')) start--;
    let end = position.character;
    while (end < currentLine.length && /[\w$]/.test(currentLine[end] ?? '')) end++;
    const word = currentLine.slice(start, end);
    if (!word) return null;

    // Fallback: regex scan for import or same-file declaration
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      const importRegex = new RegExp(`\\bimport\\s+.*\\b${word}\\b.*['"](.+?)['"]`);
      const match = importRegex.exec(l);
      if (match) {
        return {
          uri,
          range: {
            start: { line: i, character: l.indexOf(word) },
            end: { line: i, character: l.indexOf(word) + word.length },
          },
        };
      }

      const declRegex = new RegExp(`\\b(?:function|let|const|var)\\s+(${word})\\b`);
      const declMatch = declRegex.exec(l);
      if (declMatch && i !== position.line) {
        return {
          uri,
          range: {
            start: { line: i, character: l.indexOf(word) },
            end: { line: i, character: l.indexOf(word) + word.length },
          },
        };
      }
    }

    return null;
  }

  public getSemanticTokens(uri: string): SemanticTokens {
    const doc = this.documents.get(uri);
    if (!doc) return { data: [] };

    // Simple semantic tokens encoding delta line/char
    const lines = doc.text.split('\n');
    const data: number[] = [];
    let prevLine = 0;
    let prevChar = 0;

    const keywords = new Set(['state', 'derive', 'effect', 'props', 'bindable', 'context', 'createResource', 'optimistic']);

    for (let l = 0; l < lines.length; l++) {
      const lineText = lines[l]!;
      for (const kw of keywords) {
        let idx = lineText.indexOf(kw);
        while (idx !== -1) {
          const deltaLine = l - prevLine;
          const deltaChar = deltaLine === 0 ? idx - prevChar : idx;

          // tokenType: 2 (function), tokenModifiers: 1 (declaration)
          data.push(deltaLine, deltaChar, kw.length, 2, 1);

          prevLine = l;
          prevChar = idx;
          idx = lineText.indexOf(kw, idx + kw.length);
        }
      }
    }

    return { data };
  }
}

export function createSeaLanguageService(options?: SeaLanguageServiceOptions): SeaLanguageService {
  return new SeaLanguageService(options);
}
