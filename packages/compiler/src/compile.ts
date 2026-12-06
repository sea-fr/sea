import { generateDomCode } from './codegen-dom';
import { generateSsrCode } from './codegen-ssr';
import { compileWithGenerator } from './compile-core';
import type { CompileOptions, CompileResult } from './types';

export function compile(source: string, options: CompileOptions = {}): CompileResult {
  const target = options.target ?? 'dom';
  return compileWithGenerator(source, options, (codegenOptions) =>
    target === 'ssr' ? generateSsrCode(codegenOptions) : generateDomCode(codegenOptions)
  );
}
