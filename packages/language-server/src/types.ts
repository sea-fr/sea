export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  uri: string;
  range: Range;
}

export enum DiagnosticSeverity {
  Error = 1,
  Warning = 2,
  Information = 3,
  Hint = 4,
}

export interface Diagnostic {
  range: Range;
  severity?: DiagnosticSeverity;
  code?: string | number;
  source?: string;
  message: string;
}

export enum CompletionItemKind {
  Text = 1,
  Method = 2,
  Function = 3,
  Constructor = 4,
  Field = 5,
  Variable = 6,
  Class = 7,
  Interface = 8,
  Module = 9,
  Property = 10,
  Unit = 11,
  Value = 12,
  Enum = 13,
  Keyword = 14,
  Snippet = 15,
  Color = 16,
  File = 17,
  Reference = 18,
  Folder = 19,
  EnumMember = 20,
  Constant = 21,
  Struct = 22,
  Event = 23,
  Operator = 24,
  TypeParameter = 25,
}

export enum InsertTextFormat {
  PlainText = 1,
  Snippet = 2,
}

export interface CompletionItem {
  label: string;
  kind?: CompletionItemKind;
  detail?: string;
  documentation?: string | { kind: 'markdown' | 'plaintext'; value: string };
  insertText?: string;
  insertTextFormat?: InsertTextFormat;
  sortText?: string;
}

export interface CompletionList {
  isIncomplete: boolean;
  items: CompletionItem[];
}

export interface Hover {
  contents: string | { kind: 'markdown' | 'plaintext'; value: string };
  range?: Range;
}

export enum SymbolKind {
  File = 1,
  Module = 2,
  Namespace = 3,
  Package = 4,
  Class = 5,
  Method = 6,
  Property = 7,
  Field = 8,
  Constructor = 9,
  Enum = 10,
  Interface = 11,
  Function = 12,
  Variable = 13,
  Constant = 14,
  String = 15,
  Number = 16,
  Boolean = 17,
  Array = 18,
  Object = 19,
  Key = 20,
  Null = 21,
  EnumMember = 22,
  Struct = 23,
  Event = 24,
  Operator = 25,
  TypeParameter = 26,
}

export interface DocumentSymbol {
  name: string;
  detail?: string;
  kind: SymbolKind;
  range: Range;
  selectionRange: Range;
  children?: DocumentSymbol[];
}

export interface TextEdit {
  range: Range;
  newText: string;
}

export interface FormattingOptions {
  tabSize?: number;
  insertSpaces?: boolean;
  [key: string]: boolean | number | string | undefined;
}

export interface WorkspaceEdit {
  changes?: Record<string, TextEdit[]>;
}

export enum CodeActionKind {
  QuickFix = 'quickfix',
  Refactor = 'refactor',
  RefactorRewrite = 'refactor.rewrite',
  Source = 'source',
  SourceFixAll = 'source.fixAll',
}

export interface CodeActionContext {
  diagnostics: Diagnostic[];
  only?: string[];
  triggerKind?: number;
}

export interface CodeActionParams {
  textDocument: { uri: string };
  range: Range;
  context: CodeActionContext;
}

export interface CodeAction {
  title: string;
  kind?: string;
  diagnostics?: Diagnostic[];
  isPreferred?: boolean;
  edit?: WorkspaceEdit;
}

export interface SemanticTokensLegend {
  tokenTypes: string[];
  tokenModifiers: string[];
}

export interface SemanticTokens {
  resultId?: string;
  data: number[];
}

export interface ServerCapabilities {
  textDocumentSync?: {
    openClose?: boolean;
    change?: number; // 1 = Full, 2 = Incremental
  };
  completionProvider?: {
    resolveProvider?: boolean;
    triggerCharacters?: string[];
  };
  hoverProvider?: boolean;
  definitionProvider?: boolean;
  documentSymbolProvider?: boolean;
  documentFormattingProvider?: boolean;
  codeActionProvider?:
    | boolean
    | {
        codeActionKinds?: string[];
        resolveProvider?: boolean;
      };
  semanticTokensProvider?: {
    legend: SemanticTokensLegend;
    full: boolean;
  };
}

export interface InitializeResult {
  capabilities: ServerCapabilities;
  serverInfo?: {
    name: string;
    version?: string;
  };
}

export interface TextDocumentItem {
  uri: string;
  languageId: string;
  version: number;
  text: string;
}

export interface VersionedTextDocumentIdentifier {
  uri: string;
  version: number;
}

export interface TextDocumentContentChangeEvent {
  range?: Range;
  rangeLength?: number;
  text: string;
}
