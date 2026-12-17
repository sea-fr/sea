import { parse } from '@babel/parser';
import MagicString from 'magic-string';
import type { CompilerDiagnostic } from '@sea/shared';
import type * as bt from './babel-ast';
import type { LineMap } from './sfc';
import type { ExpressionInfo } from './types';

export type BindingKind =
  | 'state'
  | 'derive'
  | 'prop'
  | 'prop-rest'
  | 'props-object'
  | 'ref'
  | 'reactive-object'
  | 'local';

export interface ReactiveBinding {
  name: string;
  kind: BindingKind;
  propName?: string;
  defaultCode?: string;
  bindable?: boolean;
  excludedKeys?: string[];
}

export interface ScriptAnalysis {
  importsCode: string[];
  exportsCode: string[];
  setupCode: string;
  bindings: Map<string, ReactiveBinding>;
  importedNames: Set<string>;
  reactiveCallables: Set<string>;
  usedRuntimeHelpers: Set<string>;
  usedReactivityHelpers: Set<string>;
  hasScript: boolean;
}

export interface AnalyzeScriptOptions {
  dev?: boolean;
  target?: 'dom' | 'ssr';
}

const TS_STRIP_WRAPPER_TYPES = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSTypeAssertion',
]);

const TS_REMOVABLE_DECL_TYPES = new Set([
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSDeclareFunction',
  'TSModuleDeclaration',
]);

function isNode(val: unknown): val is bt.AstNode {
  return typeof val === 'object' && val !== null && 'type' in val;
}

function collectPatternNames(pattern: bt.AstNode, out: Set<string>): void {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      out.add((pattern as bt.AstIdentifier).name);
      break;
    case 'ObjectPattern':
      for (const prop of (pattern as bt.AstObjectPattern).properties) {
        if (prop.type === 'ObjectProperty') {
          collectPatternNames(prop.value, out);
        } else if (prop.type === 'RestElement') {
          collectPatternNames(prop.argument, out);
        }
      }
      break;
    case 'ArrayPattern':
      for (const elem of (pattern as bt.AstArrayPattern).elements) {
        if (elem) collectPatternNames(elem, out);
      }
      break;
    case 'AssignmentPattern':
      collectPatternNames((pattern as bt.AstAssignmentPattern).left, out);
      break;
    case 'RestElement':
      collectPatternNames((pattern as bt.AstRestElement).argument, out);
      break;
  }
}

export function extractPatternIdentifiers(patternStr: string): string[] {
  const trimmed = patternStr.trim();
  if (!trimmed) return [];
  if (/^[a-zA-Z_$][\w$]*$/.test(trimmed)) {
    return [trimmed];
  }
  try {
    const ast = parse(`let ${trimmed} = null;`, {
      sourceType: 'module',
      plugins: ['typescript'],
    }) as unknown as bt.AstFile;
    const decl = ast.program.body[0];
    if (decl && decl.type === 'VariableDeclaration') {
      const varDecl = decl as bt.AstVariableDeclaration;
      const id = varDecl.declarations[0]?.id;
      if (id) {
        const out = new Set<string>();
        collectPatternNames(id, out);
        return Array.from(out);
      }
    }
  } catch {
    return [];
  }
  return [];
}

function isSimpleLiteralNode(node: bt.AstNode): boolean {
  if (
    node.type === 'NumericLiteral' ||
    node.type === 'StringLiteral' ||
    node.type === 'BooleanLiteral' ||
    node.type === 'NullLiteral' ||
    node.type === 'BigIntLiteral'
  ) {
    return true;
  }
  if (node.type === 'Identifier' && (node as bt.AstIdentifier).name === 'undefined') {
    return true;
  }
  if (
    node.type === 'UnaryExpression' &&
    (node as bt.AstUnaryExpression).operator === '-' &&
    (node as bt.AstUnaryExpression).argument.type === 'NumericLiteral'
  ) {
    return true;
  }
  return false;
}

function stripTsFromCode(code: string): string {
  const ast = parse(`(${code})`, {
    sourceType: 'module',
    plugins: ['typescript'],
  }) as unknown as bt.AstFile;
  const stmt = ast.program.body[0];
  if (!stmt || stmt.type !== 'ExpressionStatement') return code;
  const s = new MagicString(`(${code})`);
  stripTsNode((stmt as bt.AstExpressionStatement).expression, s);
  s.remove(0, 1);
  s.remove(code.length + 1, code.length + 2);
  return s.toString().trim();
}

function stripTsFromExport(stmt: bt.AstNode, scriptContent: string): string {
  if (stmt.start == null || stmt.end == null) return '';
  const expMagic = new MagicString(scriptContent);
  stripTsNode(stmt, expMagic);
  return expMagic.slice(stmt.start, stmt.end).trim();
}

const TS_OPTIONAL_NODE_TYPES = new Set([
  'Identifier',
  'ObjectPattern',
  'ArrayPattern',
  'RestElement',
  'ClassProperty',
  'PropertyDefinition',
  'ClassAccessorProperty',
]);

function stripOptionalQuestion(node: bt.AstNode, s: MagicString): void {
  if (!TS_OPTIONAL_NODE_TYPES.has(node.type)) return;
  const anyNode = node;
  if (anyNode.optional !== true || node.start == null) return;
  const searchEnd =
    isNode(anyNode.typeAnnotation) && anyNode.typeAnnotation.start != null
      ? anyNode.typeAnnotation.start
      : node.end;
  if (searchEnd == null || searchEnd <= node.start) return;
  const qIdx = s.original.lastIndexOf('?', searchEnd - 1);
  if (qIdx >= node.start) {
    s.remove(qIdx, qIdx + 1);
  }
}

function stripTsWrapperRanges(node: bt.AstNode, expr: bt.AstNode, s: MagicString): void {
  if (node.type === 'TSTypeAssertion') {
    if (node.start != null && expr.start != null) {
      const parenStart = (expr as unknown as { extra?: { parenStart?: number } }).extra?.parenStart;
      const removeEnd =
        typeof parenStart === 'number' && parenStart >= node.start && parenStart <= expr.start
          ? parenStart
          : expr.start;
      if (node.start < removeEnd) {
        s.remove(node.start, removeEnd);
      }
    }
    return;
  }
  if (expr.end != null && node.end != null) {
    let removeStart = expr.end;
    for (let i = expr.end; i < node.end; i++) {
      const ch = s.original[i]!;
      if (ch === ')') {
        removeStart = i + 1;
      } else if (ch !== ' ' && ch !== '\t' && ch !== '\n' && ch !== '\r') {
        break;
      }
    }
    if (removeStart < node.end) {
      s.remove(removeStart, node.end);
    }
  }
}

function stripTsNode(node: bt.AstNode, s: MagicString): void {
  if (TS_REMOVABLE_DECL_TYPES.has(node.type)) {
    if (node.start != null && node.end != null) {
      s.remove(node.start, node.end);
    }
    return;
  }
  const anyNode = node;
  stripOptionalQuestion(node, s);
  if (isNode(anyNode.typeAnnotation)) {
    const ta = anyNode.typeAnnotation;
    if (ta.start != null && ta.end != null) s.remove(ta.start, ta.end);
  }
  if (isNode(anyNode.returnType)) {
    const rt = anyNode.returnType;
    if (rt.start != null && rt.end != null) s.remove(rt.start, rt.end);
  }
  if (isNode(anyNode.typeParameters)) {
    const tp = anyNode.typeParameters;
    if (tp.start != null && tp.end != null) s.remove(tp.start, tp.end);
  }
  if (isNode(anyNode.typeArguments)) {
    const ta = anyNode.typeArguments;
    if (ta.start != null && ta.end != null) s.remove(ta.start, ta.end);
  }

  if (TS_STRIP_WRAPPER_TYPES.has(node.type)) {
    stripTsWrapperRanges(node, (node as bt.AstTsWrapper).expression, s);
  }

  for (const key of Object.keys(anyNode)) {
    if (
      key === 'typeAnnotation' ||
      key === 'returnType' ||
      key === 'typeParameters' ||
      key === 'typeArguments'
    ) {
      continue;
    }
    const val = anyNode[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (isNode(item)) stripTsNode(item, s);
      }
    } else if (isNode(val)) {
      stripTsNode(val, s);
    }
  }
}

export function analyzeScript(
  scriptContent: string,
  baseOffset: number,
  lineMap: LineMap,
  filename: string,
  diagnostics: CompilerDiagnostic[],
  options: AnalyzeScriptOptions = {}
): ScriptAnalysis {
  const bindings = new Map<string, ReactiveBinding>();
  const importedNames = new Set<string>();
  const reactiveCallables = new Set<string>();
  const importsCode: string[] = [];
  const exportsCode: string[] = [];
  const usedRuntimeHelpers = new Set<string>();
  const usedReactivityHelpers = new Set<string>();

  if (!scriptContent.trim()) {
    return {
      importsCode,
      exportsCode,
      setupCode: '',
      bindings,
      importedNames,
      reactiveCallables,
      usedRuntimeHelpers,
      usedReactivityHelpers,
      hasScript: false,
    };
  }

  let ast: bt.AstFile;
  try {
    ast = parse(scriptContent, {
      sourceType: 'module',
      plugins: ['typescript'],
    }) as unknown as bt.AstFile;
  } catch (err) {
    const parseErr = err as { message?: string; pos?: number };
    const errOffset = baseOffset + (parseErr.pos ?? 0);
    diagnostics.push({
      code: 'SEA300',
      severity: 'error',
      message: parseErr.message ?? 'Syntax error in <script> block.',
      file: filename,
      span: lineMap.spanAt(errOffset, Math.min(errOffset + 1, baseOffset + scriptContent.length)),
    });
    return {
      importsCode,
      exportsCode,
      setupCode: '',
      bindings,
      importedNames,
      reactiveCallables,
      usedRuntimeHelpers,
      usedReactivityHelpers,
      hasScript: true,
    };
  }

  const s = new MagicString(scriptContent);
  const removedStmtRanges: Array<[number, number]> = [];
  const handledCallTypeArgs = new Set<bt.AstNode>();
  const handledMacroCalls = new Set<bt.AstNode>();
  const propsRestNames = new Set<string>();

  // Pass 1: Collect top-level imports, strip type declarations, and register reactive bindings
  for (const stmt of ast.program.body) {
    if (stmt.type === 'ImportDeclaration') {
      const imp = stmt as bt.AstImportDeclaration;
      if (imp.importKind === 'type') {
        if (imp.start != null && imp.end != null) s.remove(imp.start, imp.end);
        continue;
      }

      const runtimeSpecs = imp.specifiers.filter((spec) => {
        if (spec.type === 'ImportSpecifier' && spec.importKind === 'type') return false;
        return true;
      });

      if (runtimeSpecs.length === 0 && imp.specifiers.length > 0) {
        if (imp.start != null && imp.end != null) s.remove(imp.start, imp.end);
        continue;
      }

      for (const spec of runtimeSpecs) {
        importedNames.add(spec.local.name);
      }

      if (runtimeSpecs.length !== imp.specifiers.length) {
        let defaultSpec: string | null = null;
        let namespaceSpec: string | null = null;
        const namedSpecs: string[] = [];
        for (const spec of runtimeSpecs) {
          if (spec.type === 'ImportDefaultSpecifier') {
            defaultSpec = spec.local.name;
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            namespaceSpec = `* as ${spec.local.name}`;
          } else {
            const importedName =
              spec.imported.type === 'Identifier' ? spec.imported.name : spec.imported.value;
            namedSpecs.push(
              importedName === spec.local.name ? importedName : `${importedName} as ${spec.local.name}`
            );
          }
        }
        const clauses: string[] = [];
        if (defaultSpec) clauses.push(defaultSpec);
        if (namespaceSpec) clauses.push(namespaceSpec);
        if (namedSpecs.length > 0) clauses.push(`{ ${namedSpecs.join(', ')} }`);
        if (clauses.length > 0) {
          importsCode.push(`import ${clauses.join(', ')} from ${JSON.stringify(imp.source.value)};`);
        }
      } else if (imp.start != null && imp.end != null) {
        importsCode.push(scriptContent.slice(imp.start, imp.end));
      }

      if (imp.start != null && imp.end != null) s.remove(imp.start, imp.end);
      continue;
    }

    if (TS_REMOVABLE_DECL_TYPES.has(stmt.type)) {
      if (stmt.start != null && stmt.end != null) {
        removedStmtRanges.push([stmt.start, stmt.end]);
        s.remove(stmt.start, stmt.end);
      }
      continue;
    }

    if (stmt.type === 'ExportNamedDeclaration') {
      const exp = stmt as bt.AstExportNamedDeclaration;
      const decl = exp.declaration;
      if (
        exp.exportKind === 'type' ||
        (isNode(decl) && TS_REMOVABLE_DECL_TYPES.has(decl.type))
      ) {
        if (stmt.start != null && stmt.end != null) {
          removedStmtRanges.push([stmt.start, stmt.end]);
          s.remove(stmt.start, stmt.end);
        }
        continue;
      }

      if (stmt.start != null && stmt.end != null) {
        const exportedChunk = stripTsFromExport(stmt, scriptContent);
        if (exportedChunk.trim()) {
          exportsCode.push(exportedChunk);
        }
        removedStmtRanges.push([stmt.start, stmt.end]);
        s.remove(stmt.start, stmt.end);

        if (decl && isNode(decl)) {
          if (decl.type === 'VariableDeclaration') {
            const varDecl = decl as bt.AstVariableDeclaration;
            for (const d of varDecl.declarations) {
              if (d.id && d.id.type === 'Identifier') {
                const name = (d.id as bt.AstIdentifier).name;
                bindings.set(name, { name, kind: 'local' });
              }
            }
          } else if (decl.type === 'FunctionDeclaration') {
            const fn = decl as bt.AstFunctionLike;
            if (fn.id && fn.id.type === 'Identifier') {
              bindings.set(fn.id.name, { name: fn.id.name, kind: 'local' });
            }
          }
        }
        if (Array.isArray(exp.specifiers)) {
          for (const spec of exp.specifiers as bt.AstNode[]) {
            if (spec.type === 'ExportSpecifier' && spec.local && (spec.local as bt.AstNode).type === 'Identifier') {
              const name = (spec.local as bt.AstIdentifier).name;
              bindings.set(name, { name, kind: 'local' });
            }
          }
        }
        continue;
      }
    }

    if (stmt.type === 'VariableDeclaration') {
      const varDecl = stmt as bt.AstVariableDeclaration;
      for (const decl of varDecl.declarations) {
        const init = decl.init;
        if (init && init.type === 'Identifier' && decl.id.type === 'Identifier') {
          const id = decl.id as bt.AstIdentifier;
          const targetBinding = bindings.get((init as bt.AstIdentifier).name);
          bindings.set(id.name, {
            name: id.name,
            kind: targetBinding?.kind === 'reactive-object' ? 'reactive-object' : 'local',
          });
          continue;
        }
        if (
          !init ||
          init.type !== 'CallExpression' ||
          (init as bt.AstCallExpression).callee.type !== 'Identifier'
        ) {
          if (
            init &&
            init.type === 'CallExpression' &&
            decl.id.type === 'Identifier' &&
            ((init as bt.AstCallExpression).callee.type === 'MemberExpression' ||
              (init as bt.AstCallExpression).callee.type === 'OptionalMemberExpression')
          ) {
            const member = (init as bt.AstCallExpression).callee as bt.AstMemberExpression;
            const propName =
              !member.computed && member.property.type === 'Identifier'
                ? (member.property as bt.AstIdentifier).name
                : null;
            if (
              propName === 'reactive' ||
              propName === 'spring' ||
              propName === 'tweened' ||
              propName === 'signal' ||
              propName === 'computed' ||
              propName === 'createResource'
            ) {
              const id = decl.id as bt.AstIdentifier;
              bindings.set(id.name, { name: id.name, kind: 'reactive-object' });
              continue;
            }
          }
          if (decl.id.type === 'Identifier') {
            const id = decl.id as bt.AstIdentifier;
            bindings.set(id.name, { name: id.name, kind: 'local' });
          }
          continue;
        }

        const call = init as bt.AstCallExpression;
        const calleeName = (call.callee as bt.AstIdentifier).name;

        if ((calleeName === 'state' || calleeName === 'derive') && decl.id.type !== 'Identifier') {
          handledMacroCalls.add(call);
          if (!importedNames.has(calleeName)) {
            const startOff = baseOffset + (decl.start ?? 0);
            const endOff = baseOffset + (decl.end ?? (decl.start ?? 0) + 1);
            diagnostics.push({
              code: 'SEA302',
              severity: 'error',
              message: `Cannot destructure ${calleeName}() declaration; bind it to a single identifier (e.g. \`let value = ${calleeName}(...)\`).`,
              file: filename,
              span: lineMap.spanAt(startOff, endOff),
            });
          }
          continue;
        }

        if (calleeName === 'state' && decl.id.type === 'Identifier') {
          handledMacroCalls.add(call);
          const name = (decl.id as bt.AstIdentifier).name;
          bindings.set(name, { name, kind: 'state' });
          usedReactivityHelpers.add('signal');

          if (varDecl.kind !== 'const' && varDecl.start != null) {
            s.overwrite(varDecl.start, varDecl.start + varDecl.kind.length, 'const');
          }

          const isHmr = Boolean(options.dev && options.target === 'dom');
          if (isHmr) {
            usedRuntimeHelpers.add('hmrSignal');
          }

          const arg = call.arguments[0];
          handledCallTypeArgs.add(call);
          if (call.start != null && call.end != null) {
            if (!arg || arg.type === 'SpreadElement') {
              if (isHmr) {
                s.overwrite(call.start, call.end, `$$hmrSignal(${JSON.stringify(name)}, () => $$signal(undefined))`);
              } else {
                s.overwrite(call.start, call.end, '$$signal(undefined)');
              }
            } else if (arg.start != null && arg.end != null) {
              if (isSimpleLiteralNode(arg)) {
                if (isHmr) {
                  s.overwrite(call.start, arg.start, `$$hmrSignal(${JSON.stringify(name)}, () => $$signal(`);
                  s.overwrite(arg.end, call.end, '))');
                } else {
                  s.overwrite(call.start, arg.start, '$$signal(');
                  s.overwrite(arg.end, call.end, ')');
                }
              } else {
                usedReactivityHelpers.add('reactive');
                if (isHmr) {
                  s.overwrite(call.start, arg.start, `$$hmrSignal(${JSON.stringify(name)}, () => $$signal($$reactive(`);
                  s.overwrite(arg.end, call.end, ')))');
                } else {
                  s.overwrite(call.start, arg.start, '$$signal($$reactive(');
                  s.overwrite(arg.end, call.end, '))');
                }
              }
            }
          }
          continue;
        }

        if (calleeName === 'derive' && decl.id.type === 'Identifier') {
          handledMacroCalls.add(call);
          const name = (decl.id as bt.AstIdentifier).name;
          bindings.set(name, { name, kind: 'derive' });
          usedReactivityHelpers.add('computed');

          if (call.callee.start != null && call.callee.end != null) {
            s.overwrite(call.callee.start, call.callee.end, '$$computed');
          }
          continue;
        }

        if (calleeName === 'props') {
          handledMacroCalls.add(call);
          const bindableInits: string[] = [];
          if (decl.id.type === 'ObjectPattern') {
            const objPat = decl.id as bt.AstObjectPattern;
            const explicitKeys: string[] = [];
            for (const prop of objPat.properties) {
              if (prop.type === 'ObjectProperty') {
                const keyName =
                  prop.key.type === 'Identifier'
                    ? (prop.key as bt.AstIdentifier).name
                    : prop.key.type === 'StringLiteral'
                      ? (prop.key as bt.AstStringLiteral).value
                      : null;
                if (!keyName) continue;
                explicitKeys.push(keyName);

                let localName = keyName;
                let defaultCode: string | undefined;
                let isBindable = false;
                if (prop.value.type === 'Identifier') {
                  localName = (prop.value as bt.AstIdentifier).name;
                } else if (prop.value.type === 'AssignmentPattern') {
                  const assignPat = prop.value as bt.AstAssignmentPattern;
                  if (assignPat.left.type === 'Identifier') {
                    localName = (assignPat.left as bt.AstIdentifier).name;
                    if (
                      assignPat.right.type === 'CallExpression' &&
                      (assignPat.right as bt.AstCallExpression).callee.type === 'Identifier' &&
                      ((assignPat.right as bt.AstCallExpression).callee as bt.AstIdentifier).name === 'bindable'
                    ) {
                      isBindable = true;
                      const bindCall = assignPat.right as bt.AstCallExpression;
                      handledCallTypeArgs.add(bindCall);
                      const firstArg = bindCall.arguments[0];
                      if (
                        firstArg &&
                        firstArg.type !== 'SpreadElement' &&
                        firstArg.start != null &&
                        firstArg.end != null
                      ) {
                        defaultCode = stripTsFromCode(
                          scriptContent.slice(firstArg.start, firstArg.end)
                        );
                      }
                    } else if (assignPat.right.start != null && assignPat.right.end != null) {
                      defaultCode = stripTsFromCode(
                        scriptContent.slice(assignPat.right.start, assignPat.right.end)
                      );
                    }
                  }
                }
                bindings.set(localName, {
                  name: localName,
                  kind: 'prop',
                  propName: keyName,
                  defaultCode,
                  ...(isBindable ? { bindable: true } : {}),
                });
                if (isBindable) {
                  usedRuntimeHelpers.add('bindableProp');
                  bindableInits.push(
                    `const ${localName} = $$bindableProp($$props, ${JSON.stringify(keyName)}${
                      defaultCode !== undefined ? `, () => ${defaultCode}` : ''
                    });`
                  );
                }
              } else if (prop.type === 'RestElement' && prop.argument.type === 'Identifier') {
                const restName = (prop.argument as bt.AstIdentifier).name;
                propsRestNames.add(restName);
                bindings.set(restName, {
                  name: restName,
                  kind: 'prop-rest',
                  excludedKeys: explicitKeys,
                });
              }
            }
            if (varDecl.declarations.length === 1 && varDecl.start != null && varDecl.end != null) {
              removedStmtRanges.push([varDecl.start, varDecl.end]);
              if (bindableInits.length > 0) {
                s.overwrite(varDecl.start, varDecl.end, bindableInits.join('\n'));
              } else {
                s.remove(varDecl.start, varDecl.end);
              }
            }
          } else if (decl.id.type === 'Identifier') {
            const id = decl.id as bt.AstIdentifier;
            bindings.set(id.name, { name: id.name, kind: 'props-object' });
            if (varDecl.declarations.length === 1 && varDecl.start != null && varDecl.end != null) {
              removedStmtRanges.push([varDecl.start, varDecl.end]);
              s.remove(varDecl.start, varDecl.end);
            }
          }
          continue;
        }

        if (calleeName === 'ref' && decl.id.type === 'Identifier') {
          const id = decl.id as bt.AstIdentifier;
          bindings.set(id.name, { name: id.name, kind: 'ref' });
          handledCallTypeArgs.add(call);
          if (call.start != null && call.end != null) {
            const arg = call.arguments[0];
            if (arg && arg.start != null && arg.end != null) {
              s.overwrite(call.start, arg.start, '{ current: ');
              s.overwrite(arg.end, call.end, ' }');
            } else {
              s.overwrite(call.start, call.end, '{ current: null }');
            }
          }
          continue;
        }

        if (calleeName === 'reactive' && decl.id.type !== 'Identifier') {
          if (!importedNames.has('reactive')) {
            const startOff = baseOffset + (decl.start ?? 0);
            const endOff = baseOffset + (decl.end ?? (decl.start ?? 0) + 1);
            diagnostics.push({
              code: 'SEA303',
              severity: 'warning',
              message:
                'Destructuring a reactive() store breaks fine-grained tracking; read properties on the store object inside expressions instead.',
              file: filename,
              span: lineMap.spanAt(startOff, endOff),
            });
          }
          continue;
        }

        if (
          (calleeName === 'reactive' ||
            calleeName === 'spring' ||
            calleeName === 'tweened' ||
            calleeName === 'signal' ||
            calleeName === 'computed' ||
            calleeName === 'createResource') &&
          decl.id.type === 'Identifier'
        ) {
          const id = decl.id as bt.AstIdentifier;
          bindings.set(id.name, { name: id.name, kind: 'reactive-object' });
          continue;
        }
      }
    }
  }

  // Pass 2: Strip TS syntax and rewrite reactive reads/writes across non-removed statements
  const isInsideRemoved = (start: number | null | undefined): boolean => {
    if (start == null) return false;
    return removedStmtRanges.some(([a, b]) => start >= a && start < b);
  };

  function rewriteNode(
    node: bt.AstNode,
    parent: bt.AstNode | null,
    parentKey: string | null,
    shadowed: Set<string>
  ): void {
    if (isInsideRemoved(node.start)) return;

    if (TS_REMOVABLE_DECL_TYPES.has(node.type)) {
      if (node.start != null && node.end != null) {
        s.remove(node.start, node.end);
      }
      return;
    }

    const anyNode = node;
    stripOptionalQuestion(node, s);
    if (isNode(anyNode.typeAnnotation) && anyNode.typeAnnotation.start != null && anyNode.typeAnnotation.end != null) {
      s.remove(anyNode.typeAnnotation.start, anyNode.typeAnnotation.end);
    }
    if (isNode(anyNode.returnType) && anyNode.returnType.start != null && anyNode.returnType.end != null) {
      s.remove(anyNode.returnType.start, anyNode.returnType.end);
    }
    if (isNode(anyNode.typeParameters) && anyNode.typeParameters.start != null && anyNode.typeParameters.end != null) {
      s.remove(anyNode.typeParameters.start, anyNode.typeParameters.end);
    }
    if (
      !handledCallTypeArgs.has(node) &&
      isNode(anyNode.typeArguments) &&
      anyNode.typeArguments.start != null &&
      anyNode.typeArguments.end != null
    ) {
      s.remove(anyNode.typeArguments.start, anyNode.typeArguments.end);
    }

    if (TS_STRIP_WRAPPER_TYPES.has(node.type)) {
      const expr = (node as bt.AstTsWrapper).expression;
      stripTsWrapperRanges(node, expr, s);
      rewriteNode(expr, parent, parentKey, shadowed);
      return;
    }

    if (node.type === 'CallExpression' && (node as bt.AstCallExpression).callee.type === 'Identifier') {
      const callee = (node as bt.AstCallExpression).callee as bt.AstIdentifier;
      const name = callee.name;
      if (!shadowed.has(name) && !bindings.has(name)) {
        if (name === 'effect' && callee.start != null && callee.end != null) {
          usedReactivityHelpers.add('effect');
          s.overwrite(callee.start, callee.end, '$$effect');
        } else if (name === 'context' && callee.start != null && callee.end != null) {
          usedRuntimeHelpers.add('context');
          s.overwrite(callee.start, callee.end, '$$context');
        } else if (
          !handledMacroCalls.has(node) &&
          !importedNames.has(name) &&
          (name === 'state' || name === 'derive' || name === 'props')
        ) {
          const offset = baseOffset + (node.start ?? 0);
          diagnostics.push({
            code: 'SEA304',
            severity: 'error',
            message: `Sea macro "${name}()" must be declared at the top level of <script> as a variable declaration.`,
            file: filename,
            span: lineMap.spanAt(offset, offset + name.length),
          });
        }
      }
    }

    if (node.type === 'AssignmentExpression' && (node as bt.AstAssignmentExpression).left.type === 'Identifier') {
      const assign = node as bt.AstAssignmentExpression;
      const targetName = (assign.left as bt.AstIdentifier).name;
      const binding = !shadowed.has(targetName) ? bindings.get(targetName) : undefined;
      if (binding) {
        if (
          binding.kind === 'derive' ||
          (binding.kind === 'prop' && !binding.bindable) ||
          binding.kind === 'props-object'
        ) {
          const offset = baseOffset + (assign.start ?? 0);
          diagnostics.push({
            code: 'SEA301',
            severity: 'error',
            message: `Cannot reassign ${binding.kind} binding "${targetName}".`,
            file: filename,
            span: lineMap.spanAt(offset, offset + targetName.length),
          });
          return;
        }
        if (
          (binding.kind === 'state' || (binding.kind === 'prop' && binding.bindable)) &&
          assign.start != null &&
          assign.end != null &&
          assign.right.start != null &&
          assign.right.end != null
        ) {
          rewriteNode(assign.right, assign, 'right', shadowed);
          if (assign.operator === '=') {
            if (isSimpleLiteralNode(assign.right)) {
              s.overwrite(assign.start, assign.right.start, `${targetName}.set(`);
              s.appendRight(assign.right.end, ')');
            } else {
              usedReactivityHelpers.add('reactive');
              s.overwrite(assign.start, assign.right.start, `${targetName}.set($$reactive(`);
              s.appendRight(assign.right.end, '))');
            }
          } else {
            const binOp = assign.operator.slice(0, -1);
            s.overwrite(assign.start, assign.right.start, `${targetName}.update(($v) => $v ${binOp} (`);
            s.appendRight(assign.right.end, '))');
          }
          return;
        }
      }
    }

    if (node.type === 'UpdateExpression' && (node as bt.AstUpdateExpression).argument.type === 'Identifier') {
      const upd = node as bt.AstUpdateExpression;
      const targetName = (upd.argument as bt.AstIdentifier).name;
      const binding = !shadowed.has(targetName) ? bindings.get(targetName) : undefined;
      if (binding) {
        if (binding.kind === 'derive' || (binding.kind === 'prop' && !binding.bindable)) {
          const offset = baseOffset + (upd.start ?? 0);
          diagnostics.push({
            code: 'SEA301',
            severity: 'error',
            message: `Cannot mutate ${binding.kind} binding "${targetName}".`,
            file: filename,
            span: lineMap.spanAt(offset, offset + targetName.length),
          });
          return;
        }
        if ((binding.kind === 'state' || (binding.kind === 'prop' && binding.bindable)) && upd.start != null && upd.end != null) {
          const delta = upd.operator === '++' ? '+ 1' : '- 1';
          if (parent?.type === 'ExpressionStatement') {
            s.overwrite(upd.start, upd.end, `${targetName}.update(($v) => $v ${delta})`);
          } else if (upd.prefix) {
            s.overwrite(
              upd.start,
              upd.end,
              `(${targetName}.set(${targetName}.peek() ${delta}), ${targetName}.peek())`
            );
          } else {
            s.overwrite(
              upd.start,
              upd.end,
              `((($v) => (${targetName}.set($v ${delta}), $v))(${targetName}.peek()))`
            );
          }
          return;
        }
      }
    }

    if (node.type === 'Identifier') {
      const id = node as bt.AstIdentifier;
      if (isDeclarationOrNonValueIdentifier(id, parent, parentKey)) return;
      if (shadowed.has(id.name)) return;
      const binding = bindings.get(id.name);
      if (!binding || id.start == null || id.end == null) return;
      if (parent?.type === 'VariableDeclarator' && parentKey === 'id') return;

      const isShorthandProp =
        parent?.type === 'ObjectProperty' &&
        (parent as bt.AstObjectProperty).shorthand &&
        parentKey === 'value';

      if (binding.kind === 'state' || binding.kind === 'derive' || (binding.kind === 'prop' && binding.bindable)) {
        s.overwrite(id.start, id.end, isShorthandProp ? `${id.name}: ${id.name}.get()` : `${id.name}.get()`);
      } else if (binding.kind === 'prop') {
        const readExpr =
          binding.defaultCode !== undefined
            ? `($$props.${binding.propName} !== undefined ? $$props.${binding.propName} : ${binding.defaultCode})`
            : `$$props.${binding.propName}`;
        s.overwrite(id.start, id.end, isShorthandProp ? `${id.name}: ${readExpr}` : readExpr);
      } else if (binding.kind === 'props-object') {
        s.overwrite(id.start, id.end, isShorthandProp ? `${id.name}: $$props` : '$$props');
      } else if (binding.kind === 'prop-rest') {
        usedRuntimeHelpers.add('restProps');
        const omit = JSON.stringify(binding.excludedKeys ?? []);
        s.overwrite(id.start, id.end, `$$restProps($$props, ${omit})`);
      }
      return;
    }

    let childShadowed = shadowed;
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      const fn = node as bt.AstFunctionLike;
      childShadowed = new Set(shadowed);
      for (const param of fn.params) collectPatternNames(param, childShadowed);
      if (fn.type === 'FunctionExpression' && fn.id) childShadowed.add(fn.id.name);
    } else if (node.type === 'BlockStatement' && parent?.type !== 'Program') {
      const block = node as bt.AstBlockStatement;
      childShadowed = new Set(shadowed);
      for (const st of block.body) {
        if (st.type === 'VariableDeclaration') {
          for (const d of (st as bt.AstVariableDeclaration).declarations) {
            collectPatternNames(d.id, childShadowed);
          }
        } else if (st.type === 'FunctionDeclaration' && (st as bt.AstFunctionLike).id) {
          childShadowed.add((st as bt.AstFunctionLike).id!.name);
        }
      }
    } else if (node.type === 'CatchClause') {
      const cc = node as bt.AstCatchClause;
      if (cc.param) {
        childShadowed = new Set(shadowed);
        collectPatternNames(cc.param, childShadowed);
      }
    }

    for (const key of Object.keys(anyNode)) {
      if (
        key === 'typeAnnotation' ||
        key === 'returnType' ||
        key === 'typeParameters' ||
        key === 'typeArguments' ||
        key === 'loc' ||
        key === 'start' ||
        key === 'end'
      ) {
        continue;
      }
      const val = anyNode[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (isNode(item)) rewriteNode(item, node, key, childShadowed);
        }
      } else if (isNode(val)) {
        rewriteNode(val, node, key, childShadowed);
      }
    }
  }

  for (const stmt of ast.program.body) {
    if (stmt.type === 'ImportDeclaration' || TS_REMOVABLE_DECL_TYPES.has(stmt.type)) {
      continue;
    }
    if (stmt.type === 'ExportNamedDeclaration') {
      continue;
    }
    rewriteNode(stmt, ast.program, 'body', new Set());
  }

  // Pass 3: Transitive reactive callable analysis
  const topLevelFunctions = new Map<string, bt.AstNode>();
  for (const stmt of ast.program.body) {
    if (stmt.type === 'FunctionDeclaration') {
      const fn = stmt as bt.AstFunctionLike;
      if (fn.id && fn.id.type === 'Identifier') {
        topLevelFunctions.set(fn.id.name, fn);
      }
    } else if (stmt.type === 'VariableDeclaration') {
      const varDecl = stmt as bt.AstVariableDeclaration;
      for (const d of varDecl.declarations) {
        if (
          d.id.type === 'Identifier' &&
          d.init &&
          (d.init.type === 'ArrowFunctionExpression' || d.init.type === 'FunctionExpression')
        ) {
          topLevelFunctions.set((d.id as bt.AstIdentifier).name, d.init);
        }
      }
    } else if (stmt.type === 'ExportNamedDeclaration') {
      const exp = stmt as bt.AstExportNamedDeclaration;
      if (exp.declaration && isNode(exp.declaration) && exp.declaration.type === 'FunctionDeclaration') {
        const fn = exp.declaration as bt.AstFunctionLike;
        if (fn.id && fn.id.type === 'Identifier') {
          topLevelFunctions.set(fn.id.name, fn);
        }
      }
    }
  }

  const fnDeps = new Map<string, { reactiveBindings: Set<string>; calledFns: Set<string> }>();

  for (const [fnName, fnNode] of topLevelFunctions) {
    const fnReactiveBindings = new Set<string>();
    const calledFns = new Set<string>();

    function scanFn(
      node: bt.AstNode,
      parent: bt.AstNode | null,
      parentKey: string | null,
      shadowed: Set<string>
    ): void {
      if (isInsideRemoved(node.start)) return;
      if (node.type === 'Identifier') {
        const id = node as bt.AstIdentifier;
        if (isDeclarationOrNonValueIdentifier(id, parent, parentKey)) return;
        if (shadowed.has(id.name)) return;
        if (id.name === fnName) return;
        const b = bindings.get(id.name);
        if (
          b &&
          (b.kind === 'state' ||
            b.kind === 'derive' ||
            b.kind === 'prop' ||
            b.kind === 'props-object' ||
            b.kind === 'prop-rest' ||
            b.kind === 'reactive-object')
        ) {
          fnReactiveBindings.add(id.name);
        } else if (
          !b &&
          importedNames.has(id.name) &&
          isReactiveObjectAccess(parent, parentKey)
        ) {
          fnReactiveBindings.add(id.name);
        }
        return;
      }
      if (node.type === 'CallExpression') {
        const call = node as bt.AstCallExpression;
        if (call.callee.type === 'Identifier') {
          const callee = call.callee as bt.AstIdentifier;
          if (!shadowed.has(callee.name) && topLevelFunctions.has(callee.name)) {
            calledFns.add(callee.name);
          }
        } else if (isZeroArgStoreGetCall(call)) {
          fnReactiveBindings.add('__store_get__');
        }
      }
      let childShadowed = shadowed;
      if (
        node.type === 'FunctionDeclaration' ||
        node.type === 'FunctionExpression' ||
        node.type === 'ArrowFunctionExpression'
      ) {
        const fn = node as bt.AstFunctionLike;
        childShadowed = new Set(shadowed);
        for (const param of fn.params) collectPatternNames(param, childShadowed);
        if (fn.type === 'FunctionExpression' && fn.id) childShadowed.add(fn.id.name);
      } else if (node.type === 'BlockStatement' && parent?.type !== 'Program') {
        const block = node as bt.AstBlockStatement;
        childShadowed = new Set(shadowed);
        for (const st of block.body) {
          if (st.type === 'VariableDeclaration') {
            for (const d of (st as bt.AstVariableDeclaration).declarations) {
              collectPatternNames(d.id, childShadowed);
            }
          } else if (st.type === 'FunctionDeclaration' && (st as bt.AstFunctionLike).id) {
            childShadowed.add((st as bt.AstFunctionLike).id!.name);
          }
        }
      }
      const anyN = node as Record<string, unknown>;
      for (const key of Object.keys(anyN)) {
        if (key === 'loc' || key === 'start' || key === 'end') continue;
        const val = anyN[key];
        if (Array.isArray(val)) {
          for (const item of val) {
            if (isNode(item)) scanFn(item, node, key, childShadowed);
          }
        } else if (isNode(val)) {
          scanFn(val, node, key, childShadowed);
        }
      }
    }

    scanFn(fnNode, null, null, new Set());
    fnDeps.set(fnName, { reactiveBindings: fnReactiveBindings, calledFns });
  }

  for (const [fnName, dep] of fnDeps) {
    if (dep.reactiveBindings.size > 0) {
      reactiveCallables.add(fnName);
    }
  }

  let callableChanged = true;
  while (callableChanged) {
    callableChanged = false;
    for (const [fnName, dep] of fnDeps) {
      if (!reactiveCallables.has(fnName)) {
        for (const called of dep.calledFns) {
          if (reactiveCallables.has(called)) {
            reactiveCallables.add(fnName);
            callableChanged = true;
            break;
          }
        }
      }
    }
  }

  return {
    importsCode,
    exportsCode,
    setupCode: s.toString().trim(),
    bindings,
    importedNames,
    reactiveCallables,
    usedRuntimeHelpers,
    usedReactivityHelpers,
    hasScript: true,
  };
}

function isDeclarationOrNonValueIdentifier(
  _node: bt.AstIdentifier,
  parent: bt.AstNode | null,
  parentKey: string | null
): boolean {
  if (!parent) return false;
  if (
    (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') &&
    !(parent as bt.AstMemberExpression).computed &&
    parentKey === 'property'
  ) {
    return true;
  }
  if (
    (parent.type === 'ObjectProperty' || parent.type === 'ObjectMethod' || parent.type === 'ClassMethod') &&
    !parent.computed &&
    parentKey === 'key'
  ) {
    return true;
  }
  if (parent.type === 'FunctionDeclaration' && parentKey === 'id') {
    return true;
  }
  if (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') {
    return true;
  }
  return false;
}

function isReactiveObjectAccess(
  parent: bt.AstNode | null,
  parentKey: string | null
): boolean {
  if (!parent) return false;
  if (
    (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') &&
    parentKey === 'object'
  ) {
    return true;
  }
  if (parent.type === 'SpreadElement' && parentKey === 'argument') {
    return true;
  }
  return false;
}

function isZeroArgStoreGetCall(call: bt.AstCallExpression): boolean {
  if (call.arguments.length !== 0) return false;
  if (call.callee.type !== 'MemberExpression' && call.callee.type !== 'OptionalMemberExpression') {
    return false;
  }
  const member = call.callee as bt.AstMemberExpression;
  return (
    !member.computed &&
    member.property.type === 'Identifier' &&
    (member.property as bt.AstIdentifier).name === 'get'
  );
}

export interface TemplateLocalBinding {
  runtimeName: string;
  isReactive: boolean;
}

export function rewriteTemplateExpression(
  expr: ExpressionInfo,
  bindings: Map<string, ReactiveBinding>,
  templateLocals: Set<string> | Map<string, TemplateLocalBinding>,
  usedRuntimeHelpers: Set<string>,
  lineMap: LineMap,
  filename: string,
  diagnostics: CompilerDiagnostic[],
  reactiveCallables?: Set<string>,
  importedNames?: Set<string>
): ExpressionInfo {
  let parsed: bt.AstNode;
  try {
    const file = parse(`(${expr.raw})`, {
      sourceType: 'module',
      plugins: ['typescript'],
    }) as unknown as bt.AstFile;
    const first = file.program.body[0];
    parsed =
      first?.type === 'ExpressionStatement'
        ? (first as bt.AstExpressionStatement).expression
        : (first as bt.AstNode);
  } catch (err) {
    const parseErr = err as { message?: string };
    diagnostics.push({
      code: 'SEA209',
      severity: 'error',
      message: `Invalid template expression "${expr.raw}": ${parseErr.message ?? 'Syntax error'}`,
      file: filename,
      span: expr.span,
    });
    return {
      ...expr,
      rewritten: 'undefined',
    };
  }

  const wrapped = `(${expr.raw})`;
  const s = new MagicString(wrapped);
  const deps = new Set<string>();
  let hasReactiveRead = false;

  const isTemplateLocal = (name: string): boolean => {
    return templateLocals instanceof Map ? templateLocals.has(name) : templateLocals.has(name);
  };

  function visit(
    node: bt.AstNode,
    parent: bt.AstNode | null,
    parentKey: string | null,
    shadowed: Set<string>
  ): void {
    if (isNode(node.typeAnnotation) && node.typeAnnotation.start != null && node.typeAnnotation.end != null) {
      s.remove(node.typeAnnotation.start, node.typeAnnotation.end);
    }
    if (isNode(node.typeArguments) && node.typeArguments.start != null && node.typeArguments.end != null) {
      s.remove(node.typeArguments.start, node.typeArguments.end);
    }
    if (TS_STRIP_WRAPPER_TYPES.has(node.type)) {
      const inner = (node as bt.AstTsWrapper).expression;
      stripTsWrapperRanges(node, inner, s);
      visit(inner, parent, parentKey, shadowed);
      return;
    }

    if (node.type === 'CallExpression') {
      const call = node as bt.AstCallExpression;
      if (call.callee.type === 'Identifier') {
        const callee = call.callee as bt.AstIdentifier;
        if (!shadowed.has(callee.name) && reactiveCallables?.has(callee.name)) {
          hasReactiveRead = true;
          deps.add(callee.name);
        }
      } else if (isZeroArgStoreGetCall(call)) {
        hasReactiveRead = true;
        const obj = (call.callee as bt.AstMemberExpression).object;
        if (obj.type === 'Identifier') {
          deps.add((obj as bt.AstIdentifier).name);
        }
      }
    }

    if (node.type === 'AssignmentExpression' && (node as bt.AstAssignmentExpression).left.type === 'Identifier') {
      const assign = node as bt.AstAssignmentExpression;
      const name = (assign.left as bt.AstIdentifier).name;
      const binding = !shadowed.has(name) && !isTemplateLocal(name) ? bindings.get(name) : undefined;
      if (
        (binding?.kind === 'state' || (binding?.kind === 'prop' && binding.bindable)) &&
        assign.start != null &&
        assign.right.start != null &&
        assign.right.end != null
      ) {
        visit(assign.right, assign, 'right', shadowed);
        if (assign.operator === '=') {
          s.overwrite(assign.start, assign.right.start, `${name}.set(`);
          s.appendRight(assign.right.end, ')');
        } else {
          const binOp = assign.operator.slice(0, -1);
          s.overwrite(assign.start, assign.right.start, `${name}.update(($v) => $v ${binOp} (`);
          s.appendRight(assign.right.end, '))');
        }
        return;
      }
    }

    if (node.type === 'UpdateExpression' && (node as bt.AstUpdateExpression).argument.type === 'Identifier') {
      const upd = node as bt.AstUpdateExpression;
      const name = (upd.argument as bt.AstIdentifier).name;
      const binding = !shadowed.has(name) && !isTemplateLocal(name) ? bindings.get(name) : undefined;
      if (
        (binding?.kind === 'state' || (binding?.kind === 'prop' && binding.bindable)) &&
        upd.start != null &&
        upd.end != null
      ) {
        const delta = upd.operator === '++' ? '+ 1' : '- 1';
        if (upd.prefix) {
          s.overwrite(upd.start, upd.end, `(${name}.set(${name}.peek() ${delta}), ${name}.peek())`);
        } else {
          s.overwrite(
            upd.start,
            upd.end,
            `((($v) => (${name}.set($v ${delta}), $v))(${name}.peek()))`
          );
        }
        return;
      }
    }

    if (node.type === 'Identifier') {
      const id = node as bt.AstIdentifier;
      if (isDeclarationOrNonValueIdentifier(id, parent, parentKey)) return;
      if (shadowed.has(id.name)) return;

      if (templateLocals instanceof Map) {
        const localBinding = templateLocals.get(id.name);
        if (localBinding && id.start != null && id.end != null) {
          deps.add(id.name);
          if (localBinding.isReactive) {
            hasReactiveRead = true;
            const isShorthandProp =
              parent?.type === 'ObjectProperty' &&
              (parent as bt.AstObjectProperty).shorthand &&
              parentKey === 'value';
            s.overwrite(
              id.start,
              id.end,
              isShorthandProp ? `${id.name}: ${localBinding.runtimeName}.get()` : `${localBinding.runtimeName}.get()`
            );
          } else if (localBinding.runtimeName !== id.name) {
            const isShorthandProp =
              parent?.type === 'ObjectProperty' &&
              (parent as bt.AstObjectProperty).shorthand &&
              parentKey === 'value';
            s.overwrite(
              id.start,
              id.end,
              isShorthandProp ? `${id.name}: ${localBinding.runtimeName}` : localBinding.runtimeName
            );
          } else {
            hasReactiveRead = true;
          }
          return;
        }
      } else if (templateLocals.has(id.name)) {
        hasReactiveRead = true;
        deps.add(id.name);
        return;
      }

      const binding = bindings.get(id.name);
      if (!binding || id.start == null || id.end == null) {
        if (!binding && importedNames?.has(id.name) && isReactiveObjectAccess(parent, parentKey)) {
          hasReactiveRead = true;
          deps.add(id.name);
        }
        return;
      }

      const isShorthandProp =
        parent?.type === 'ObjectProperty' &&
        (parent as bt.AstObjectProperty).shorthand &&
        parentKey === 'value';

      if (binding.kind === 'state' || binding.kind === 'derive' || (binding.kind === 'prop' && binding.bindable)) {
        hasReactiveRead = true;
        deps.add(id.name);
        s.overwrite(id.start, id.end, isShorthandProp ? `${id.name}: ${id.name}.get()` : `${id.name}.get()`);
      } else if (binding.kind === 'prop') {
        hasReactiveRead = true;
        deps.add(id.name);
        const readExpr =
          binding.defaultCode !== undefined
            ? `($$props.${binding.propName} !== undefined ? $$props.${binding.propName} : ${binding.defaultCode})`
            : `$$props.${binding.propName}`;
        s.overwrite(id.start, id.end, isShorthandProp ? `${id.name}: ${readExpr}` : readExpr);
      } else if (binding.kind === 'props-object') {
        hasReactiveRead = true;
        deps.add(id.name);
        s.overwrite(id.start, id.end, '$$props');
      } else if (binding.kind === 'prop-rest') {
        hasReactiveRead = true;
        deps.add(id.name);
        usedRuntimeHelpers.add('restProps');
        s.overwrite(id.start, id.end, `$$restProps($$props, ${JSON.stringify(binding.excludedKeys ?? [])})`);
      } else if (binding.kind === 'reactive-object') {
        hasReactiveRead = true;
        deps.add(id.name);
      }
      return;
    }

    let childShadowed = shadowed;
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') {
      const fn = node as bt.AstFunctionLike;
      childShadowed = new Set(shadowed);
      for (const param of fn.params) collectPatternNames(param, childShadowed);
    }

    for (const key of Object.keys(node)) {
      if (key === 'typeAnnotation' || key === 'typeArguments' || key === 'loc' || key === 'start' || key === 'end') {
        continue;
      }
      const val = node[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (isNode(item)) visit(item, node, key, childShadowed);
        }
      } else if (isNode(val)) {
        visit(val, node, key, childShadowed);
      }
    }
  }

  visit(parsed, null, null, new Set());
  s.remove(0, 1);
  s.remove(wrapped.length - 1, wrapped.length);

  const constCheck = tryEvalConstant(parsed);
  const rewritten = s.toString().trim();

  void lineMap;

  return {
    ...expr,
    rewritten,
    dependencies: deps,
    isReactive: hasReactiveRead,
    isConstant: constCheck.isConstant,
    constantValue: constCheck.value,
  };
}

function tryEvalConstant(node: bt.AstNode): {
  isConstant: boolean;
  value?: string | number | boolean | null;
} {
  switch (node.type) {
    case 'StringLiteral':
      return { isConstant: true, value: (node as bt.AstStringLiteral).value };
    case 'NumericLiteral':
      return { isConstant: true, value: (node as bt.AstNumericLiteral).value };
    case 'BooleanLiteral':
      return { isConstant: true, value: (node as bt.AstBooleanLiteral).value };
    case 'NullLiteral':
      return { isConstant: true, value: null };
    case 'UnaryExpression': {
      const u = node as bt.AstUnaryExpression;
      const inner = tryEvalConstant(u.argument);
      if (!inner.isConstant) return { isConstant: false };
      if (u.operator === '!') return { isConstant: true, value: !inner.value };
      if (u.operator === '-' && typeof inner.value === 'number') {
        return { isConstant: true, value: -inner.value };
      }
      if (u.operator === '+' && typeof inner.value === 'number') {
        return { isConstant: true, value: +inner.value };
      }
      return { isConstant: false };
    }
    case 'BinaryExpression': {
      const b = node as bt.AstBinaryExpression;
      if (b.left.type === 'PrivateName') return { isConstant: false };
      const left = tryEvalConstant(b.left);
      const right = tryEvalConstant(b.right);
      if (!left.isConstant || !right.isConstant) return { isConstant: false };
      switch (b.operator) {
        case '+':
          if (typeof left.value === 'string' || typeof right.value === 'string') {
            return { isConstant: true, value: String(left.value) + String(right.value) };
          }
          if (typeof left.value === 'number' && typeof right.value === 'number') {
            return { isConstant: true, value: left.value + right.value };
          }
          return { isConstant: false };
        case '-':
          if (typeof left.value === 'number' && typeof right.value === 'number') {
            return { isConstant: true, value: left.value - right.value };
          }
          return { isConstant: false };
        case '*':
          if (typeof left.value === 'number' && typeof right.value === 'number') {
            return { isConstant: true, value: left.value * right.value };
          }
          return { isConstant: false };
        case '===':
          return { isConstant: true, value: left.value === right.value };
        case '!==':
          return { isConstant: true, value: left.value !== right.value };
        default:
          return { isConstant: false };
      }
    }
    default:
      return { isConstant: false };
  }
}

export function analyzeBindTarget(
  expr: ExpressionInfo,
  bindings: Map<string, ReactiveBinding>,
  templateLocals: Map<string, TemplateLocalBinding>,
  usedRuntimeHelpers: Set<string>,
  lineMap: LineMap,
  filename: string,
  diagnostics: CompilerDiagnostic[],
  reactiveCallables?: Set<string>,
  importedNames?: Set<string>
): { expr: ExpressionInfo; setterExpr?: ExpressionInfo; isPair: boolean } {
  const rewrite = (targetExpr: ExpressionInfo) =>
    rewriteTemplateExpression(
      targetExpr,
      bindings,
      templateLocals,
      usedRuntimeHelpers,
      lineMap,
      filename,
      diagnostics,
      reactiveCallables,
      importedNames
    );

  let parsed: bt.AstNode;
  try {
    const file = parse(`(${expr.raw})`, {
      sourceType: 'module',
      plugins: ['typescript'],
    }) as unknown as bt.AstFile;
    const first = file.program.body[0];
    parsed =
      first?.type === 'ExpressionStatement'
        ? (first as bt.AstExpressionStatement).expression
        : (first as bt.AstNode);
  } catch {
    return { expr: rewrite(expr), isPair: false };
  }

  // Function binding pair: `{() => val, (v) => (val = v)}`
  if (parsed.type === 'SequenceExpression') {
    const seq = parsed as bt.AstNode & { expressions?: bt.AstNode[] };
    const exprs = seq.expressions ?? [];
    if (exprs.length === 2 && exprs[0]?.start != null && exprs[0]?.end != null && exprs[1]?.start != null && exprs[1]?.end != null) {
      const wrapped = `(${expr.raw})`;
      const getRaw = wrapped.slice(exprs[0].start, exprs[0].end).trim();
      const setRaw = wrapped.slice(exprs[1].start, exprs[1].end).trim();
      return {
        expr: rewrite({ ...expr, raw: getRaw, rewritten: getRaw }),
        setterExpr: rewrite({ ...expr, raw: setRaw, rewritten: setRaw }),
        isPair: true,
      };
    }
  }

  let lval = parsed;
  while (TS_STRIP_WRAPPER_TYPES.has(lval.type)) {
    lval = (lval as bt.AstTsWrapper).expression;
  }

  if (lval.type !== 'Identifier' && lval.type !== 'MemberExpression') {
    diagnostics.push({
      code: 'SEA207',
      severity: 'error',
      message: `Invalid bind target "${expr.raw}". Expected a writable state variable, member expression, or (get, set) pair.`,
      file: filename,
      span: expr.span,
    });
    return { expr: rewrite(expr), isPair: false };
  }

  if (lval.type === 'Identifier') {
    const name = (lval as bt.AstIdentifier).name;
    const binding = bindings.get(name);
    if (
      binding &&
      (binding.kind === 'derive' ||
        (binding.kind === 'prop' && !binding.bindable) ||
        binding.kind === 'props-object' ||
        binding.kind === 'prop-rest')
    ) {
      diagnostics.push({
        code: 'SEA301',
        severity: 'error',
        message: `Cannot use two-way \`bind:\` on read-only ${binding.kind} binding "${name}".`,
        file: filename,
        span: expr.span,
      });
    }
  }

  const getterExpr = rewrite(expr);
  const setterRaw = `($v) => (${expr.raw} = $v)`;
  const setterExpr = rewrite({ ...expr, raw: setterRaw, rewritten: setterRaw });
  return { expr: getterExpr, setterExpr, isPair: false };
}
