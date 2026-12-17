/**
 * Official Visual Studio Code Extension for Sea (.sea) Single File Components.
 *
 * Provides:
 * - Real-time syntax and semantic diagnostics via @sea/compiler
 * - Context-aware code completions (script primitives, directives, template blocks)
 * - Rich hover documentation with reactivity rules & examples
 * - Document outline & symbols
 * - Document formatting via prettier-plugin-sea
 * - Symbol definitions and go-to-definition
 */

import { createSeaLanguageService, type SeaLanguageService } from '@sea/language-server';
import type * as vscode from 'vscode';

let service: SeaLanguageService | null = null;
let diagnosticCollection: vscode.DiagnosticCollection | null = null;
let statusBarItem: vscode.StatusBarItem | null = null;

export function activate(context: vscode.ExtensionContext): void {
  // Try importing vscode dynamically to support standard VS Code extension runtime
  let vscodeApi: typeof vscode;
  try {
    vscodeApi = require('vscode');
  } catch {
    return;
  }

  const resolveWorkspaceRoot = (): string => {
    const firstFolder = vscodeApi.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (firstFolder) return firstFolder;
    const activeUri = vscodeApi.window.activeTextEditor?.document.uri;
    if (activeUri?.scheme === 'file') {
      const fsPath = activeUri.fsPath;
      const lastSlash = Math.max(fsPath.lastIndexOf('/'), fsPath.lastIndexOf('\\'));
      if (lastSlash > 0) return fsPath.slice(0, lastSlash);
    }
    return process.cwd();
  };

  const isLspEnabled = (): boolean =>
    vscodeApi.workspace.getConfiguration('sea').get<boolean>('languageServer.enable', true);

  const workspaceRoot = resolveWorkspaceRoot();
  if (isLspEnabled()) {
    service = createSeaLanguageService({ workspaceRoot });
  }
  diagnosticCollection = vscodeApi.languages.createDiagnosticCollection('sea');
  context.subscriptions.push(diagnosticCollection);

  // Status Bar Item with Sea Logo
  statusBarItem = vscodeApi.window.createStatusBarItem(vscodeApi.StatusBarAlignment.Right, 100);
  statusBarItem.text = '$(symbol-water) Sea';
  statusBarItem.tooltip = 'Sea Language Tools Active';
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);

  // Helper to sync document into SeaLanguageService
  function syncDocument(doc: vscode.TextDocument) {
    if (doc.languageId !== 'sea' || !service) return;
    service.updateDocument(doc.uri.toString(), doc.getText(), doc.version);
    refreshDiagnostics(doc);
  }

  function refreshDiagnostics(doc: vscode.TextDocument) {
    if (!service || !diagnosticCollection || doc.languageId !== 'sea') return;
    const lspDiags = service.getDiagnostics(doc.uri.toString());

    const vsDiags: vscode.Diagnostic[] = lspDiags.map((d) => {
      const range = new vscodeApi.Range(
        d.range.start.line,
        d.range.start.character,
        d.range.end.line,
        d.range.end.character
      );
      const severity =
        d.severity === 1
          ? vscodeApi.DiagnosticSeverity.Error
          : d.severity === 2
            ? vscodeApi.DiagnosticSeverity.Warning
            : vscodeApi.DiagnosticSeverity.Information;

      const diag = new vscodeApi.Diagnostic(range, d.message, severity);
      diag.source = d.source || 'sea';
      if (d.code) diag.code = d.code;
      return diag;
    });

    diagnosticCollection.set(doc.uri, vsDiags);
  }

  // Subscribe to document lifecycle & configuration toggles
  context.subscriptions.push(
    vscodeApi.workspace.onDidOpenTextDocument((doc) => {
      syncDocument(doc);
    }),
    vscodeApi.workspace.onDidChangeTextDocument((e) => {
      syncDocument(e.document);
    }),
    vscodeApi.workspace.onDidSaveTextDocument((doc) => {
      syncDocument(doc);
    }),
    vscodeApi.workspace.onDidCloseTextDocument((doc) => {
      if (doc.languageId === 'sea') {
        service?.closeDocument(doc.uri.toString());
        diagnosticCollection?.delete(doc.uri);
      }
    }),
    vscodeApi.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('sea.languageServer.enable')) return;
      if (isLspEnabled()) {
        if (!service) {
          service = createSeaLanguageService({ workspaceRoot: resolveWorkspaceRoot() });
          vscodeApi.workspace.textDocuments.forEach((doc) => {
            if (doc.languageId === 'sea') syncDocument(doc);
          });
        }
      } else {
        service?.dispose();
        service = null;
        diagnosticCollection?.clear();
      }
    })
  );

  // Initial sync for any already-open documents
  vscodeApi.workspace.textDocuments.forEach((doc) => {
    if (doc.languageId === 'sea') syncDocument(doc);
  });

  // 1. Completion Provider
  const completionProvider = vscodeApi.languages.registerCompletionItemProvider(
    'sea',
    {
      provideCompletionItems(doc, position) {
        if (!service || !isLspEnabled()) return [];
        syncDocument(doc);
        const res = service.getCompletions(doc.uri.toString(), {
          line: position.line,
          character: position.character,
        });

        return res.items.map((item) => {
          const vsItem = new vscodeApi.CompletionItem(item.label, (item.kind as any) ?? vscodeApi.CompletionItemKind.Text);
          vsItem.detail = item.detail;
          if (item.documentation) {
            const docValue = typeof item.documentation === 'string' ? item.documentation : item.documentation.value;
            vsItem.documentation = new vscodeApi.MarkdownString(docValue);
          }
          if (item.insertText) {
            vsItem.insertText =
              item.insertTextFormat === 2
                ? new vscodeApi.SnippetString(item.insertText)
                : item.insertText;
          }
          return vsItem;
        });
      },
    },
    '<',
    ':',
    '@',
    '#',
    '{',
    '.',
    ' ',
    '"',
    "'"
  );
  context.subscriptions.push(completionProvider);

  // 2. Hover Provider
  const hoverProvider = vscodeApi.languages.registerHoverProvider('sea', {
    provideHover(doc, position) {
      if (!service || !isLspEnabled()) return null;
      syncDocument(doc);
      const hover = service.getHover(doc.uri.toString(), {
        line: position.line,
        character: position.character,
      });
      if (!hover) return null;

      const val = typeof hover.contents === 'string' ? hover.contents : hover.contents.value;
      const md = new vscodeApi.MarkdownString(val);
      md.isTrusted = true;

      const range = hover.range
        ? new vscodeApi.Range(
            hover.range.start.line,
            hover.range.start.character,
            hover.range.end.line,
            hover.range.end.character
          )
        : undefined;

      return new vscodeApi.Hover(md, range);
    },
  });
  context.subscriptions.push(hoverProvider);

  // 3. Document Symbols Provider (Outline)
  const symbolProvider = vscodeApi.languages.registerDocumentSymbolProvider('sea', {
    provideDocumentSymbols(doc) {
      if (!service || !isLspEnabled()) return [];
      syncDocument(doc);
      const symbols = service.getDocumentSymbols(doc.uri.toString());

      function convertSymbol(s: any): vscode.DocumentSymbol {
        const fullRange = new vscodeApi.Range(
          s.range.start.line,
          s.range.start.character,
          s.range.end.line,
          s.range.end.character
        );
        const selRange = new vscodeApi.Range(
          s.selectionRange.start.line,
          s.selectionRange.start.character,
          s.selectionRange.end.line,
          s.selectionRange.end.character
        );
        const sym = new vscodeApi.DocumentSymbol(
          s.name,
          s.detail || '',
          (s.kind as any) ?? vscodeApi.SymbolKind.Variable,
          fullRange,
          selRange
        );

        if (s.children && s.children.length > 0) {
          sym.children = s.children.map(convertSymbol);
        }
        return sym;
      }

      return symbols.map(convertSymbol);
    },
  });
  context.subscriptions.push(symbolProvider);

  // 4. Document Formatting Provider
  const formattingProvider = vscodeApi.languages.registerDocumentFormattingEditProvider('sea', {
    async provideDocumentFormattingEdits(doc, options) {
      if (!service) return [];
      const config = vscodeApi.workspace.getConfiguration('sea');
      if (!config.get<boolean>('format.enable', true)) {
        return [];
      }
      syncDocument(doc);
      const edits = await service.formatDocument(doc.uri.toString(), {
        tabWidth: options.tabSize,
        singleQuote: config.get<boolean>('format.singleQuote', true),
        semi: config.get<boolean>('format.semi', true),
      });

      return edits.map((e) => {
        const range = new vscodeApi.Range(
          e.range.start.line,
          e.range.start.character,
          e.range.end.line,
          e.range.end.character
        );
        return new vscodeApi.TextEdit(range, e.newText);
      });
    },
  });
  context.subscriptions.push(formattingProvider);

  // 5. Definition Provider
  const definitionProvider = vscodeApi.languages.registerDefinitionProvider('sea', {
    provideDefinition(doc, position) {
      if (!service || !isLspEnabled()) return null;
      syncDocument(doc);
      const def = service.getDefinition(doc.uri.toString(), {
        line: position.line,
        character: position.character,
      });
      if (!def) return null;

      const targetRange = new vscodeApi.Range(
        def.range.start.line,
        def.range.start.character,
        def.range.end.line,
        def.range.end.character
      );
      return new vscodeApi.Location(vscodeApi.Uri.parse(def.uri), targetRange);
    },
  });
  context.subscriptions.push(definitionProvider);

  // 6. CodeAction Provider (Quick Fixes & Source Fix All)
  const codeActionProvider = vscodeApi.languages.registerCodeActionsProvider(
    'sea',
    {
      provideCodeActions(doc, range, context) {
        if (!service || !isLspEnabled()) return [];
        syncDocument(doc);
        const actions = service.getCodeActions(
          doc.uri.toString(),
          {
            start: { line: range.start.line, character: range.start.character },
            end: { line: range.end.line, character: range.end.character },
          },
          {
            diagnostics: context.diagnostics.map((d) => ({
              range: {
                start: { line: d.range.start.line, character: d.range.start.character },
                end: { line: d.range.end.line, character: d.range.end.character },
              },
              message: d.message,
              source: d.source,
              code: typeof d.code === 'object' && d.code !== null ? (d.code as any).value : d.code,
            })),
            only: context.only ? [context.only.value] : undefined,
          }
        );

        return actions.map((a) => {
          const kind =
            a.kind === 'source.fixAll'
              ? vscodeApi.CodeActionKind.SourceFixAll
              : vscodeApi.CodeActionKind.QuickFix;
          const vsAction = new vscodeApi.CodeAction(a.title, kind);
          vsAction.isPreferred = a.isPreferred;
          if (a.edit?.changes) {
            const wsEdit = new vscodeApi.WorkspaceEdit();
            for (const [editUri, edits] of Object.entries(a.edit.changes)) {
              const targetUri = vscodeApi.Uri.parse(editUri);
              for (const e of edits) {
                wsEdit.replace(
                  targetUri,
                  new vscodeApi.Range(
                    e.range.start.line,
                    e.range.start.character,
                    e.range.end.line,
                    e.range.end.character
                  ),
                  e.newText
                );
              }
            }
            vsAction.edit = wsEdit;
          }
          return vsAction;
        });
      },
    },
    {
      providedCodeActionKinds: [
        vscodeApi.CodeActionKind.QuickFix,
        vscodeApi.CodeActionKind.SourceFixAll,
      ],
    }
  );
  context.subscriptions.push(codeActionProvider);

  // Commands
  context.subscriptions.push(
    vscodeApi.commands.registerCommand('sea.restartServer', () => {
      service?.dispose();
      service = isLspEnabled()
        ? createSeaLanguageService({ workspaceRoot: resolveWorkspaceRoot() })
        : null;
      vscodeApi.workspace.textDocuments.forEach((doc) => {
        if (doc.languageId === 'sea') syncDocument(doc);
      });
      vscodeApi.window.showInformationMessage('Sea Language Server restarted successfully.');
    }),
    vscodeApi.commands.registerCommand('sea.formatDocument', async () => {
      const activeEditor = vscodeApi.window.activeTextEditor;
      if (activeEditor && activeEditor.document.languageId === 'sea') {
        await vscodeApi.commands.executeCommand('editor.action.formatDocument');
      }
    })
  );
}

export function deactivate(): void {
  if (diagnosticCollection) {
    diagnosticCollection.clear();
    diagnosticCollection.dispose();
    diagnosticCollection = null;
  }
  if (statusBarItem) {
    statusBarItem.dispose();
    statusBarItem = null;
  }
  service?.dispose();
  service = null;
}
