import { Readable, Writable } from 'node:stream';
import { createSeaLanguageService, SEMANTIC_LEGEND, SeaLanguageService } from './service';
import {
  CodeActionKind,
  type Diagnostic,
  type InitializeResult,
  type ServerCapabilities,
} from './types';

export interface JsonRpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method?: string;
  params?: any;
  result?: any;
  error?: {
    code: number;
    message: string;
    data?: any;
  };
}

export class SeaLanguageServer {
  private service: SeaLanguageService;
  private isShutdown = false;
  private writer: Writable | null = null;
  private buffer = Buffer.alloc(0);

  constructor(service?: SeaLanguageService) {
    this.service = service ?? createSeaLanguageService();
  }

  public getService(): SeaLanguageService {
    return this.service;
  }

  public listen(reader: Readable, writer: Writable): void {
    this.writer = writer;

    reader.on('data', (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.processBuffer();
    });

    reader.on('end', () => {
      // Stream ended
    });
  }

  private processBuffer(): void {
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        break;
      }

      const headerText = this.buffer.slice(0, headerEnd).toString('utf-8');
      const contentLengthMatch = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (!contentLengthMatch) {
        // Corrupted header, skip past header
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }

      const contentLength = parseInt(contentLengthMatch[1]!, 10);
      const totalMessageLength = headerEnd + 4 + contentLength;

      if (this.buffer.length < totalMessageLength) {
        // Wait for more data
        break;
      }

      const bodyBuffer = this.buffer.slice(headerEnd + 4, totalMessageLength);
      this.buffer = this.buffer.slice(totalMessageLength);

      try {
        const bodyText = bodyBuffer.toString('utf-8');
        const message: JsonRpcMessage = JSON.parse(bodyText);
        this.handleMessage(message);
      } catch (err) {
        // Failed to parse JSON-RPC message
      }
    }
  }

  public sendMessage(msg: JsonRpcMessage): void {
    if (!this.writer) return;
    const body = JSON.stringify(msg);
    const header = `Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n`;
    this.writer.write(header + body);
  }

  public sendNotification(method: string, params: any): void {
    this.sendMessage({
      jsonrpc: '2.0',
      method,
      params,
    });
  }

  public sendResponse(id: number | string | undefined, result: any): void {
    if (id === undefined) return;
    this.sendMessage({
      jsonrpc: '2.0',
      id,
      result,
    });
  }

  public sendError(id: number | string | undefined, code: number, message: string, data?: any): void {
    if (id === undefined) return;
    this.sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code, message, data },
    });
  }

  public async handleMessage(message: JsonRpcMessage): Promise<void> {
    const { id, method, params } = message;

    // Requests & Notifications
    if (method) {
      switch (method) {
        case 'initialize': {
          const capabilities: ServerCapabilities = {
            textDocumentSync: {
              openClose: true,
              change: 1, // Full document sync
            },
            completionProvider: {
              resolveProvider: false,
              triggerCharacters: ['<', ':', '@', '#', '{', '.', ' ', '"', "'", '/'],
            },
            hoverProvider: true,
            definitionProvider: true,
            documentSymbolProvider: true,
            documentFormattingProvider: true,
            codeActionProvider: {
              codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.SourceFixAll],
              resolveProvider: false,
            },
            semanticTokensProvider: {
              legend: SEMANTIC_LEGEND,
              full: true,
            },
          };

          const result: InitializeResult = {
            capabilities,
            serverInfo: {
              name: 'Sea Language Server',
              version: '0.1.1',
            },
          };

          this.sendResponse(id, result);
          break;
        }

        case 'initialized': {
          // Client confirmed initialization
          break;
        }

        case 'shutdown': {
          this.isShutdown = true;
          this.service.dispose();
          this.sendResponse(id, null);
          break;
        }

        case 'exit': {
          this.service.dispose();
          break;
        }

        case 'textDocument/didOpen': {
          const { textDocument } = params;
          if (textDocument && textDocument.uri) {
            this.service.openDocument(textDocument.uri, textDocument.text, textDocument.version ?? 1);
            this.publishDiagnostics(textDocument.uri);
          }
          break;
        }

        case 'textDocument/didChange': {
          const { textDocument, contentChanges } = params;
          if (textDocument && textDocument.uri && contentChanges && contentChanges.length > 0) {
            // Full sync uses the last change's text
            const lastChange = contentChanges[contentChanges.length - 1]!;
            this.service.updateDocument(textDocument.uri, lastChange.text, textDocument.version ?? 1);
            this.publishDiagnostics(textDocument.uri);
          }
          break;
        }

        case 'textDocument/didClose': {
          const { textDocument } = params;
          if (textDocument && textDocument.uri) {
            this.service.closeDocument(textDocument.uri);
            // Clear diagnostics
            this.sendNotification('textDocument/publishDiagnostics', {
              uri: textDocument.uri,
              diagnostics: [],
            });
          }
          break;
        }

        case 'textDocument/didSave': {
          const { textDocument } = params;
          if (textDocument && textDocument.uri) {
            this.publishDiagnostics(textDocument.uri);
          }
          break;
        }

        case 'textDocument/completion': {
          const { textDocument, position } = params;
          if (!textDocument || !position) {
            this.sendResponse(id, { isIncomplete: false, items: [] });
            return;
          }
          const completions = this.service.getCompletions(textDocument.uri, position);
          this.sendResponse(id, completions);
          break;
        }

        case 'textDocument/hover': {
          const { textDocument, position } = params;
          if (!textDocument || !position) {
            this.sendResponse(id, null);
            return;
          }
          const hover = this.service.getHover(textDocument.uri, position);
          this.sendResponse(id, hover);
          break;
        }

        case 'textDocument/documentSymbol': {
          const { textDocument } = params;
          if (!textDocument) {
            this.sendResponse(id, []);
            return;
          }
          const symbols = this.service.getDocumentSymbols(textDocument.uri);
          this.sendResponse(id, symbols);
          break;
        }

        case 'textDocument/formatting': {
          const { textDocument, options } = params;
          if (!textDocument) {
            this.sendResponse(id, []);
            return;
          }
          try {
            const edits = await this.service.formatDocument(textDocument.uri, {
              tabWidth: options?.tabSize ?? 2,
              singleQuote: true,
              semi: true,
            });
            this.sendResponse(id, edits);
          } catch (err: any) {
            this.sendResponse(id, []);
          }
          break;
        }

        case 'textDocument/definition': {
          const { textDocument, position } = params;
          if (!textDocument || !position) {
            this.sendResponse(id, null);
            return;
          }
          const location = this.service.getDefinition(textDocument.uri, position);
          this.sendResponse(id, location);
          break;
        }

        case 'textDocument/codeAction': {
          const { textDocument, range, context } = params;
          if (!textDocument || !range) {
            this.sendResponse(id, []);
            return;
          }
          const actions = this.service.getCodeActions(textDocument.uri, range, context);
          this.sendResponse(id, actions);
          break;
        }

        case 'textDocument/semanticTokens/full': {
          const { textDocument } = params;
          if (!textDocument) {
            this.sendResponse(id, { data: [] });
            return;
          }
          const tokens = this.service.getSemanticTokens(textDocument.uri);
          this.sendResponse(id, tokens);
          break;
        }

        default: {
          if (id !== undefined) {
            this.sendError(id, -32601, `Method '${method}' not found`);
          }
          break;
        }
      }
    }
  }

  private publishDiagnostics(uri: string): void {
    const diagnostics: Diagnostic[] = this.service.getDiagnostics(uri);
    this.sendNotification('textDocument/publishDiagnostics', {
      uri,
      diagnostics,
    });
  }
}

export function createSeaLanguageServer(service?: SeaLanguageService): SeaLanguageServer {
  return new SeaLanguageServer(service);
}
