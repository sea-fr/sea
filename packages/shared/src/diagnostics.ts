export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface SourcePosition {
  /** 1-based line number */
  line: number;
  /** 1-based column number */
  column: number;
  /** 0-based UTF-16 code unit offset */
  offset: number;
}

export interface SourceSpan {
  start: SourcePosition;
  end: SourcePosition;
}

export interface CompilerDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  file?: string;
  span?: SourceSpan;
  hint?: string;
}

export function formatDiagnostic(diag: CompilerDiagnostic, source?: string): string {
  const loc = diag.span
    ? `${diag.file ?? '<anonymous>'}:${diag.span.start.line}:${diag.span.start.column}`
    : (diag.file ?? '<anonymous>');

  let out = `${diag.severity.toUpperCase()} [${diag.code}] ${loc}: ${diag.message}`;

  if (source && diag.span) {
    const lines = source.split(/\r?\n/);
    const lineIdx = diag.span.start.line - 1;
    const lineText = lines[lineIdx];
    if (lineText !== undefined) {
      const lineNum = String(diag.span.start.line);
      const pad = ' '.repeat(lineNum.length);
      const col = Math.max(1, diag.span.start.column);
      const len =
        diag.span.end.line === diag.span.start.line
          ? Math.max(1, diag.span.end.column - diag.span.start.column)
          : 1;
      out += `\n  ${lineNum} | ${lineText}\n  ${pad} | ${' '.repeat(col - 1)}${'^'.repeat(len)}`;
    }
  }

  if (diag.hint) {
    out += `\n  hint: ${diag.hint}`;
  }

  return out;
}
