import { compile, type CompileOptions } from '@sea/compiler';
import * as seaDom from '@sea/dom';
import * as seaReactivity from '@sea/reactivity';
import * as seaRouter from '@sea/router';
import * as seaRouterServer from '@sea/router/server';
import * as seaRuntime from '@sea/runtime';
import * as seaServer from '@sea/server';
import * as seaServerIslands from '@sea/server/islands';
import type { ComponentFn } from '@sea/dom';
import type { SsrComponent } from '@sea/server';

export interface CompileSeaRuntimeOptions extends CompileOptions {
  /** Optional custom module specifiers available to `<script>` imports inside the test snippet. */
  readonly imports?: Record<string, Record<string, unknown>>;
}

const BUILTIN_MODULES: Record<string, Record<string, unknown>> = {
  '@sea/dom': seaDom as unknown as Record<string, unknown>,
  '@sea/reactivity': seaReactivity as unknown as Record<string, unknown>,
  '@sea/runtime': seaRuntime as unknown as Record<string, unknown>,
  '@sea/server': seaServer as unknown as Record<string, unknown>,
  '@sea/server/islands': seaServerIslands as unknown as Record<string, unknown>,
  '@sea/router': seaRouter as unknown as Record<string, unknown>,
  '@sea/router/server': seaRouterServer as unknown as Record<string, unknown>,
};

function evaluateCompiledEsm(
  esmCode: string,
  extraModules: Record<string, Record<string, unknown>> = {}
): { default: unknown; [key: string]: unknown } {
  const modules: Record<string, Record<string, unknown>> = {
    ...BUILTIN_MODULES,
    ...extraModules,
  };

  let transformed = esmCode
    // Named/default ESM imports -> __require("specifier")
    .replace(
      /^\s*import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]\s*;?/gm,
      (_m, specifiers: string, source: string) => {
        const mapped = specifiers
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((part) => {
            const asMatch = /^([^\s]+)\s+as\s+([^\s]+)$/.exec(part);
            return asMatch ? `${asMatch[1]}: ${asMatch[2]}` : part;
          })
          .join(', ');
        return `const { ${mapped} } = __require(${JSON.stringify(source)});`;
      }
    )
    .replace(
      /^\s*import\s+([a-zA-Z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]\s*;?/gm,
      (_m, ident: string, source: string) =>
        `const ${ident} = (__require(${JSON.stringify(source)}).default ?? __require(${JSON.stringify(source)}));`
    )
    .replace(
      /^\s*import\s+\*\s+as\s+([a-zA-Z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]\s*;?/gm,
      (_m, ident: string, source: string) =>
        `const ${ident} = __require(${JSON.stringify(source)});`
    );

  // Rewrite `export default function Name(` or `export default`
  transformed = transformed.replace(
    /export\s+default\s+function\s+([a-zA-Z_$][\w$]*)?/g,
    (_m, fnName?: string) => {
      if (fnName) return `function ${fnName}`;
      return 'const __default_export = function';
    }
  );

  // Track exported default function name if named
  const defaultFnMatch = /export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/.exec(esmCode);
  const exportLine = defaultFnMatch
    ? `return { default: ${defaultFnMatch[1]} };`
    : 'return { default: typeof __default_export !== "undefined" ? __default_export : undefined };';

  transformed = transformed.replace(/export\s+default\s+/g, 'const __default_export = ');
  transformed = transformed.replace(/\bexport\s+(const|let|var|function)\b/g, '$1');

  const req = (spec: string): Record<string, unknown> => {
    const mod = modules[spec];
    if (!mod) {
      throw new Error(
        `[@sea/testing] Unresolved import "${spec}" in compileSea(). Pass it via options.imports.`
      );
    }
    return mod;
  };

  const fn = new Function('__require', `${transformed}\n${exportLine}`) as (
    req: (spec: string) => Record<string, unknown>
  ) => { default: unknown };

  return fn(req);
}

/**
 * Compiles an in-memory `.sea` SFC string for DOM tests and returns the executable component function.
 */
export function compileSeaComponent<P extends object = Record<string, unknown>>(
  source: string,
  options: CompileSeaRuntimeOptions = {}
): ComponentFn<P> {
  const compiled = compile(source, {
    filename: options.filename ?? 'TestComponent.sea',
    target: 'dom',
    sourceMaps: false,
    cssMode: options.cssMode ?? 'inject',
    ...options,
  });

  const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw new Error(
      `[@sea/testing] Failed to compile .sea component:\n${errors
        .map((e) => `${e.code}: ${e.message}`)
        .join('\n')}`
    );
  }

  const mod = evaluateCompiledEsm(compiled.code, options.imports);
  if (typeof mod.default !== 'function') {
    throw new Error('[@sea/testing] Compiled .sea module did not export a default component function.');
  }
  return mod.default as ComponentFn<P>;
}

/**
 * Compiles an in-memory `.sea` SFC string for SSR tests (`target: 'ssr'`).
 */
export function compileSeaSsrComponent<P extends object = Record<string, unknown>>(
  source: string,
  options: CompileSeaRuntimeOptions = {}
): SsrComponent<P> {
  const compiled = compile(source, {
    filename: options.filename ?? 'TestComponent.sea',
    target: 'ssr',
    sourceMaps: false,
    cssMode: options.cssMode ?? 'inject',
    ...options,
  });

  const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw new Error(
      `[@sea/testing] Failed to compile SSR .sea component:\n${errors
        .map((e) => `${e.code}: ${e.message}`)
        .join('\n')}`
    );
  }

  const mod = evaluateCompiledEsm(compiled.code, options.imports);
  if (typeof mod.default !== 'function') {
    throw new Error('[@sea/testing] Compiled SSR .sea module did not export a default component function.');
  }
  return mod.default as SsrComponent<P>;
}
