import { parse } from '@babel/parser';
import { escapeAttr, escapeHtml, isVoidElement, normalizeHtmlEntities } from '@sea/shared';
import MagicString from 'magic-string';
import type * as bt from './babel-ast';
import { scopeAttributeName } from './css-scoper';
import { buildAccurateSourceMap } from './sourcemap';
import { extractPatternIdentifiers, type ScriptAnalysis } from './script-analyzer';
import type {
  AttributeNode,
  ElementNode,
  ExpressionInfo,
  RawSourceMap,
  TemplateAst,
  TemplateChild,
} from './types';

const BUILTIN_TRANSITIONS = new Set(['fade', 'fly', 'scale', 'slide', 'flip']);

export interface DomCodegenOptions {
  componentName: string;
  filename: string;
  source: string;
  scopeId: string | null;
  css?: string | null;
  styleId?: string | null;
  cssMode?: 'inject' | 'external';
  script: ScriptAnalysis;
  template: TemplateAst | null;
  eachLocals: WeakMap<ExpressionInfo, Set<string>>;
  sourceMaps?: boolean;
  dev?: boolean;
}

export interface DomCodegenOutput {
  code: string;
  map: RawSourceMap | null;
}

const DOM_PROPERTY_ATTRS = new Set(['value', 'checked', 'selected', 'muted', 'indeterminate']);

export function rewriteEachSignalsInCode(
  code: string,
  eachSignals: Set<string> | undefined
): string {
  if (!eachSignals || eachSignals.size === 0) return code;
  const signals = eachSignals;
  const wrapped = `(${code})`;
  let ast: bt.AstFile;
  try {
    ast = parse(wrapped, { sourceType: 'module', plugins: ['typescript'] }) as unknown as bt.AstFile;
  } catch {
    return code;
  }
  const s = new MagicString(wrapped);

  function visit(node: bt.AstNode, parent: bt.AstNode | null, parentKey: string | null): void {
    if (node.type === 'Identifier' && signals.has((node as bt.AstIdentifier).name)) {
      const id = node as bt.AstIdentifier;
      const skip =
        ((parent?.type === 'MemberExpression' || parent?.type === 'OptionalMemberExpression') &&
          !(parent as bt.AstMemberExpression).computed &&
          parentKey === 'property') ||
        (parent?.type === 'ObjectProperty' && !(parent as bt.AstObjectProperty).computed && parentKey === 'key');
      if (!skip && id.start != null && id.end != null) {
        if (parent?.type === 'ObjectProperty' && (parent as bt.AstObjectProperty).shorthand && parentKey === 'value') {
          s.overwrite(id.start, id.end, `${id.name}: ${id.name}.get()`);
        } else {
          s.overwrite(id.start, id.end, `${id.name}.get()`);
        }
        return;
      }
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue;
      const val = node[k];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === 'object' && 'type' in item) {
            visit(item as bt.AstNode, node, k);
          }
        }
      } else if (val && typeof val === 'object' && 'type' in val) {
        visit(val as bt.AstNode, node, k);
      }
    }
  }

  visit(ast.program, null, null);
  s.remove(0, 1);
  s.remove(wrapped.length - 1, wrapped.length);
  return s.toString().trim();
}

export function generateDomCode(options: DomCodegenOptions): DomCodegenOutput {
  const {
    componentName,
    filename,
    source,
    scopeId,
    css = null,
    styleId = null,
    cssMode = 'inject',
    script,
    template,
    eachLocals,
    sourceMaps = true,
    dev = false,
  } = options;

  const domHelpers = new Set<string>(script.usedRuntimeHelpers);
  const reactivityHelpers = new Set<string>(script.usedReactivityHelpers);
  const hoistedTemplates: string[] = [];
  const templateCache = new Map<string, string>();
  let templateCounter = 0;
  let varCounter = 0;

  const getOrCreateTemplate = (html: string, isSvgFragment: boolean): string => {
    const key = `${isSvgFragment ? '1' : '0'}:${html}`;
    let id = templateCache.get(key);
    if (!id) {
      id = `_tmpl_${templateCounter++}`;
      templateCache.set(key, id);
      domHelpers.add('template');
      const extraArgs = dev
        ? `, ${isSvgFragment ? 'true' : 'false'}, ${JSON.stringify(componentName)}`
        : isSvgFragment
          ? ', true'
          : '';
      hoistedTemplates.push(
        `const ${id} = $$template(${JSON.stringify(html)}${extraArgs});`
      );
    }
    return id;
  };

  const buildElementTemplatePreview = (node: ElementNode): string => {
    const startOff = node.span?.start?.offset;
    const endOff = node.span?.end?.offset;
    if (typeof startOff === 'number' && typeof endOff === 'number' && endOff > startOff) {
      const slice = source.slice(startOff, endOff);
      // Extract the opening tag cleanly (respecting quotes and template expression braces)
      let quote: string | null = null;
      let braceDepth = 0;
      let openTagEnd = -1;
      for (let i = 0; i < slice.length; i++) {
        const ch = slice[i]!;
        if (quote) {
          if (ch === '\\') {
            i++;
            continue;
          }
          if (ch === quote) quote = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
          quote = ch;
          continue;
        }
        if (ch === '{') {
          braceDepth++;
          continue;
        }
        if (ch === '}') {
          if (braceDepth > 0) braceDepth--;
          continue;
        }
        if (ch === '>' && braceDepth === 0) {
          openTagEnd = i + 1;
          break;
        }
      }
      const rawTag = (openTagEnd > 0 ? slice.slice(0, openTagEnd) : slice)
        .replace(/\s+/g, ' ')
        .trim();
      if (rawTag) {
        return rawTag.length > 100 ? `${rawTag.slice(0, 97)}...` : rawTag;
      }
    }
    return `<${node.tag}>`;
  };

  const formatDevMetaArg = (node: ElementNode, attrLabel?: string): string => {
    const meta: { component: string; template: string; attribute?: string } = {
      component: componentName,
      template: buildElementTemplatePreview(node),
    };
    if (attrLabel) {
      meta.attribute = attrLabel;
    }
    return JSON.stringify(meta);
  };

  const nextVar = (prefix: string): string => `_${prefix}${varCounter++}`;
  const scopeAttr = scopeId ? scopeAttributeName(scopeId) : null;

  function exprCode(expr: ExpressionInfo): string {
    return rewriteEachSignalsInCode(expr.rewritten, eachLocals.get(expr));
  }

  interface PendingBinding {
    nodeVar: string;
    emit: (lines: string[]) => void;
  }

  function compileFragment(
    children: TemplateChild[],
    fnArgs = '',
    parentNamespace: 'html' | 'svg' = 'html',
    preambleLines: string[] = []
  ): {
    fnCode: string;
  } {
    // Drop pure whitespace-only text nodes between blocks/root edges? Preserve significant text!
    const htmlParts: string[] = [];
    const bindings: Array<{ path: string[]; emit: (nodeVar: string, lines: string[]) => void }> = [];

    function walkNodes(
      rawNodes: TemplateChild[],
      pathPrefix: string[],
      currentNamespace: 'html' | 'svg'
    ): void {
      let currentPath = [...pathPrefix];
      let firstInParent = true;

      const advanceStep = (): void => {
        if (firstInParent) {
          currentPath = [...pathPrefix, 'firstChild'];
          firstInParent = false;
        } else {
          currentPath = [...currentPath, 'nextSibling'];
        }
      };

      // Process and register all const declarations at this block scope first
      for (const node of rawNodes) {
        if (node.kind === 'const') {
          const code = exprCode(node.expr);
          const varName = node.runtimeName ?? node.name;
          if (node.isReactive) {
            reactivityHelpers.add('computed');
            bindings.push({
              path: [],
              emit: (_nodeVar, lines) => {
                lines.push(`const ${varName} = $$computed(() => ${code});`);
              },
            });
          } else {
            bindings.push({
              path: [],
              emit: (_nodeVar, lines) => {
                lines.push(`const ${varName} = ${code};`);
              },
            });
          }
        }
      }

      // Filter out non-DOM directives and merge adjacent text nodes so DOM step offsets match the browser 1:1
      const nodes: TemplateChild[] = [];
      for (const node of rawNodes) {
        if (node.kind === 'const') continue;
        const prev = nodes[nodes.length - 1];
        if (node.kind === 'text') {
          if (node.value.length === 0) continue;
          if (prev && prev.kind === 'text') {
            nodes[nodes.length - 1] = {
              kind: 'text',
              value: prev.value + node.value,
              span: { start: prev.span.start, end: node.span.end },
            };
            continue;
          }
        }
        nodes.push(node);
      }

      for (const node of nodes) {
        if (node.kind === 'comment') {
          htmlParts.push(`<!--${node.value}-->`);
          advanceStep();
          continue;
        }

        if (node.kind === 'text') {
          htmlParts.push(escapeHtml(normalizeHtmlEntities(node.value)));
          advanceStep();
          continue;
        }

        if (node.kind === 'const') {
          continue;
        }

        if (
          node.kind === 'interpolation' ||
          node.kind === 'raw-html' ||
          node.kind === 'if' ||
          node.kind === 'each' ||
          node.kind === 'await'
        ) {
          htmlParts.push('<!>');
          advanceStep();
          const anchorPath = [...currentPath];

          if (node.kind === 'interpolation') {
            const code = exprCode(node.expr);
            if (node.expr.isReactive) {
              domHelpers.add('insertText');
              reactivityHelpers.add('effect');
              domHelpers.add('setText');
              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  const textVar = nextVar('t');
                  lines.push(`const ${textVar} = $$insertText(${anchorVar});`);
                  lines.push(`$$effect(() => $$setText(${textVar}, ${code}));`);
                },
              });
            } else {
              domHelpers.add('insertText');
              domHelpers.add('setText');
              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  const textVar = nextVar('t');
                  lines.push(`const ${textVar} = $$insertText(${anchorVar});`);
                  lines.push(`$$setText(${textVar}, ${code});`);
                },
              });
            }
          } else if (node.kind === 'raw-html') {
            const code = exprCode(node.expr);
            domHelpers.add('rawHtml');
            if (node.expr.isReactive) {
              reactivityHelpers.add('effect');
              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  lines.push(`$$rawHtml(${anchorVar}, () => ${code});`);
                },
              });
            } else {
              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  lines.push(`$$rawHtml(${anchorVar}, () => ${code});`);
                },
              });
            }
          } else if (node.kind === 'if') {
            domHelpers.add('ifBlock');
            const blockNs = node.namespace ?? currentNamespace;
            const branchFns = node.branches.map(
              (b) => compileFragment(b.children, '', blockNs).fnCode
            );
            const tests = node.branches.filter((b) => b.test !== null);
            let selectorExpr: string;
            if (tests.length === 0) {
              selectorExpr = '() => 0';
            } else {
              const ternary = tests
                .map((b, idx) => `${exprCode(b.test!)} ? ${idx}`)
                .join(' : ');
              const fallbackIdx =
                node.branches.length > tests.length ? tests.length : -1;
              selectorExpr = `() => (${ternary} : ${fallbackIdx})`;
            }
            bindings.push({
              path: anchorPath,
              emit: (anchorVar, lines) => {
                lines.push(
                  `$$ifBlock(${anchorVar}, ${selectorExpr}, [${branchFns.join(', ')}]);`
                );
              },
            });
          } else if (node.kind === 'each') {
            // EachBlock
            domHelpers.add('eachBlock');
            const blockNs = node.namespace ?? currentNamespace;
            const sourceCode = exprCode(node.source);
            const keyFn = node.key
              ? `(${node.item}${node.index ? `, ${node.index}` : ''}) => ${node.key.rewritten}`
              : 'null';
            const isPattern = node.item.trim().startsWith('[') || node.item.trim().startsWith('{');
            let bodyArgs = node.index ? `${node.item}, ${node.index}` : node.item;
            const preambleLines: string[] = [];

            if (isPattern) {
              const rawItemVar = nextVar('item');
              bodyArgs = node.index ? `${rawItemVar}, ${node.index}` : rawItemVar;
              const boundNames = extractPatternIdentifiers(node.item);
              const fallback = node.item.trim().startsWith('[') ? '[]' : '{}';
              reactivityHelpers.add('computed');
              for (const name of boundNames) {
                preambleLines.push(
                  `const ${name} = $$computed(() => { try { const ${node.item} = (${rawItemVar}.get()) ?? ${fallback}; return ${name}; } catch { return undefined; } });`
                );
              }
            }

            const bodyFn = compileFragment(node.children, bodyArgs, blockNs, preambleLines).fnCode;
            const elseFn = node.elseChildren
              ? compileFragment(node.elseChildren, '', blockNs).fnCode
              : 'null';

            bindings.push({
              path: anchorPath,
              emit: (anchorVar, lines) => {
                lines.push(
                  `$$eachBlock(${anchorVar}, () => ${sourceCode}, ${keyFn}, ${bodyFn}, ${elseFn});`
                );
              },
            });
          } else if (node.kind === 'await') {
            domHelpers.add('awaitBlock');
            const blockNs = node.namespace ?? currentNamespace;
            const promiseCode = exprCode(node.expr);
            const parts: string[] = [];
            if (node.pendingChildren !== null) {
              parts.push(`pending: ${compileFragment(node.pendingChildren, '', blockNs).fnCode}`);
            }
            if (node.thenChildren !== null) {
              const thenArgs = node.thenVar ?? '';
              parts.push(`then: ${compileFragment(node.thenChildren, thenArgs, blockNs).fnCode}`);
            }
            if (node.catchChildren !== null) {
              const catchArgs = node.catchVar ?? '';
              parts.push(`catch: ${compileFragment(node.catchChildren, catchArgs, blockNs).fnCode}`);
            }
            const optsLiteral = `{ ${parts.join(', ')} }`;
            bindings.push({
              path: anchorPath,
              emit: (anchorVar, lines) => {
                lines.push(`$$awaitBlock(${anchorVar}, () => ${promiseCode}, ${optsLiteral});`);
              },
            });
          }
          continue;
        }

        if (node.kind === 'element') {
          if (
            node.isComponent ||
            node.isDynamicComponent ||
            node.isSlot ||
            node.isBoundary ||
            node.isPortal
          ) {
            htmlParts.push('<!>');
            advanceStep();
            const anchorPath = [...currentPath];

            if (node.isSlot) {
              domHelpers.add('renderSlot');
              const nameAttr = node.props.find(
                (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'name'
              );
              const slotName =
                nameAttr && typeof nameAttr.value === 'string' ? nameAttr.value : 'default';
              const fallbackFn =
                node.children.length > 0
                  ? compileFragment(node.children, '', currentNamespace).fnCode
                  : 'null';

              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  lines.push(
                    `$$renderSlot(${anchorVar}, $$slots, ${JSON.stringify(slotName)}, ${fallbackFn});`
                  );
                },
              });
              continue;
            }

            if (node.isPortal) {
              domHelpers.add('portal');
              const targetAttr = node.props.find(
                (p): p is AttributeNode =>
                  p.kind === 'attribute' && (p.name === 'target' || p.name === 'to')
              );
              let targetGetter = '() => null';
              if (targetAttr) {
                if (typeof targetAttr.value === 'string') {
                  targetGetter = `() => ${JSON.stringify(targetAttr.value)}`;
                } else if (typeof targetAttr.value === 'object') {
                  targetGetter = `() => ${exprCode(targetAttr.value)}`;
                }
              }
              const disabledAttr = node.props.find(
                (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'disabled'
              );
              let disabledGetter: string | null = null;
              if (disabledAttr) {
                if (disabledAttr.value === true) {
                  disabledGetter = '() => true';
                } else if (typeof disabledAttr.value === 'object') {
                  disabledGetter = `() => ${exprCode(disabledAttr.value)}`;
                } else if (typeof disabledAttr.value === 'string') {
                  disabledGetter = `() => ${JSON.stringify(
                    disabledAttr.value === 'true' || disabledAttr.value === ''
                  )}`;
                }
              }
              const bodyFn = compileFragment(node.children).fnCode;
              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  lines.push(
                    `$$portal(${anchorVar}, ${targetGetter}, ${bodyFn}${disabledGetter ? `, ${disabledGetter}` : ''});`
                  );
                },
              });
              continue;
            }

            if (node.isBoundary) {
              domHelpers.add('errorBoundary');
              let fallbackCode = 'null';
              if (node.catchBranch) {
                const errArg = node.catchBranch.errorVar;
                const resetArg = node.catchBranch.resetVar;
                const catchArgs =
                  errArg && resetArg
                    ? `${errArg}, ${resetArg}`
                    : resetArg
                      ? `_, ${resetArg}`
                      : errArg ?? '';
                fallbackCode = compileFragment(
                  node.catchBranch.children,
                  catchArgs,
                  currentNamespace
                ).fnCode;
              } else {
                const fallbackAttr = node.props.find(
                  (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'fallback'
                );
                if (fallbackAttr) {
                  if (typeof fallbackAttr.value === 'object') {
                    fallbackCode = exprCode(fallbackAttr.value);
                  } else if (typeof fallbackAttr.value === 'string') {
                    fallbackCode = JSON.stringify(fallbackAttr.value);
                  }
                }
              }

              const onErrorAttr = node.props.find(
                (p): p is AttributeNode =>
                  p.kind === 'attribute' && (p.name === 'onerror' || p.name === 'onError')
              );
              const onErrorEv = node.props.find(
                (p) => p.kind === 'event' && p.event === 'error'
              );
              const onErrorCode =
                onErrorAttr && typeof onErrorAttr.value === 'object'
                  ? exprCode(onErrorAttr.value)
                  : onErrorEv && onErrorEv.kind === 'event'
                    ? exprCode(onErrorEv.handler)
                    : null;

              const bodyFn = compileFragment(node.children, '', currentNamespace).fnCode;

              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  lines.push(
                    `$$errorBoundary(${anchorVar}, ${bodyFn}, ${fallbackCode}${onErrorCode ? `, ${onErrorCode}` : ''});`
                  );
                },
              });
              continue;
            }

            const slotsExpr = buildSlotsObject(node.children);
            if (node.isDynamicComponent) {
              domHelpers.add('dynamicComponent');
              const isAttr = node.props.find(
                (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'is'
              );
              const compGetter =
                isAttr && typeof isAttr.value === 'object'
                  ? `() => ${exprCode(isAttr.value)}`
                  : '() => null';
              const propsObj = buildComponentPropsExpr(node, ['is']);
              const refProp = node.props.find(
                (p) => p.kind === 'ref' || (p.kind === 'bind' && p.target === 'this')
              );

              bindings.push({
                path: anchorPath,
                emit: (anchorVar, lines) => {
                  if (refProp && (refProp.kind === 'ref' || refProp.kind === 'bind')) {
                    const refArg =
                      refProp.kind === 'bind' && refProp.setterExpr
                        ? exprCode(refProp.setterExpr)
                        : exprCode(refProp.expr);
                    lines.push(
                      `$$dynamicComponent(${anchorVar}, ${compGetter}, ${propsObj}, ${slotsExpr}, ${refArg});`
                    );
                  } else {
                    lines.push(
                      `$$dynamicComponent(${anchorVar}, ${compGetter}, ${propsObj}, ${slotsExpr});`
                    );
                  }
                },
              });
              continue;
            }

            // Standard Component
            domHelpers.add('mountComponent');
            const propsObj = buildComponentPropsExpr(node);
            const refProp = node.props.find(
              (p) => p.kind === 'ref' || (p.kind === 'bind' && p.target === 'this')
            );
            bindings.push({
              path: anchorPath,
              emit: (anchorVar, lines) => {
                if (refProp && (refProp.kind === 'ref' || refProp.kind === 'bind')) {
                  const refArg =
                    refProp.kind === 'bind' && refProp.setterExpr
                      ? exprCode(refProp.setterExpr)
                      : exprCode(refProp.expr);
                  lines.push(
                    `$$mountComponent(${anchorVar}, ${node.tag}, ${propsObj}, ${slotsExpr}, ${refArg});`
                  );
                } else {
                  lines.push(
                    `$$mountComponent(${anchorVar}, ${node.tag}, ${propsObj}, ${slotsExpr});`
                  );
                }
              },
            });
            continue;
          }

          // Standard HTML/SVG element
          const staticAttrs: string[] = [];
          if (scopeAttr) {
            staticAttrs.push(scopeAttr);
          }

          const dynamicProps: Array<() => void> = [];
          for (const prop of node.props) {
            if (prop.kind === 'attribute') {
              if (prop.value === true) {
                staticAttrs.push(
                  prop.name.toLowerCase().startsWith('aria-') ? `${prop.name}="true"` : prop.name
                );
              } else if (typeof prop.value === 'string') {
                staticAttrs.push(`${prop.name}="${escapeAttr(normalizeHtmlEntities(prop.value))}"`);
              }
            } else if (prop.kind === 'slot-target') {
              staticAttrs.push(`slot="${escapeAttr(prop.slotName)}"`);
            }
          }

          const attrStr = staticAttrs.length > 0 ? ` ${staticAttrs.join(' ')}` : '';
          htmlParts.push(`<${node.tag}${attrStr}>`);
          advanceStep();
          const elPath = [...currentPath];

          for (const prop of node.props) {
            if (prop.kind === 'attribute' && typeof prop.value === 'object') {
              const expr = prop.value;
              const code = exprCode(expr);
              const useProp = DOM_PROPERTY_ATTRS.has(prop.name);
              const helper = useProp ? 'setProp' : 'setAttr';
              domHelpers.add(helper);
              const devArg = dev && !useProp ? `, ${formatDevMetaArg(node, prop.name)}` : '';
              if (expr.isReactive) {
                reactivityHelpers.add('effect');
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$effect(() => $$${helper}(${elVar}, ${JSON.stringify(prop.name)}, ${code}${devArg}));`);
                  },
                });
              } else {
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$${helper}(${elVar}, ${JSON.stringify(prop.name)}, ${code}${devArg});`);
                  },
                });
              }
            } else if (prop.kind === 'class') {
              domHelpers.add('toggleClass');
              const code = exprCode(prop.expr);
              if (prop.expr.isReactive) {
                reactivityHelpers.add('effect');
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(
                      `$$effect(() => $$toggleClass(${elVar}, ${JSON.stringify(prop.className)}, ${code}));`
                    );
                  },
                });
              } else {
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$toggleClass(${elVar}, ${JSON.stringify(prop.className)}, ${code});`);
                  },
                });
              }
            } else if (prop.kind === 'style') {
              domHelpers.add('setStyle');
              const code = exprCode(prop.expr);
              const valCode = prop.unit
                ? `((_sv) => _sv === null || _sv === undefined || _sv === false ? null : _sv + ${JSON.stringify(prop.unit)})(${code})`
                : code;
              const impArg = prop.important ? ', true' : '';
              if (prop.expr.isReactive) {
                reactivityHelpers.add('effect');
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(
                      `$$effect(() => $$setStyle(${elVar}, ${JSON.stringify(prop.property)}, ${valCode}${impArg}));`
                    );
                  },
                });
              } else {
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(
                      `$$setStyle(${elVar}, ${JSON.stringify(prop.property)}, ${valCode}${impArg});`
                    );
                  },
                });
              }
            } else if (prop.kind === 'prop') {
              domHelpers.add('setProp');
              const code = exprCode(prop.expr);
              if (prop.expr.isReactive) {
                reactivityHelpers.add('effect');
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(
                      `$$effect(() => $$setProp(${elVar}, ${JSON.stringify(prop.propName)}, ${code}));`
                    );
                  },
                });
              } else {
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$setProp(${elVar}, ${JSON.stringify(prop.propName)}, ${code});`);
                  },
                });
              }
            } else if (prop.kind === 'bind') {
              if (prop.target === 'this') {
                domHelpers.add('attachRef');
                const refArg = prop.setterExpr ? exprCode(prop.setterExpr) : exprCode(prop.expr);
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$attachRef(${elVar}, ${refArg});`);
                  },
                });
              } else if (
                prop.target === 'clientWidth' ||
                prop.target === 'clientHeight' ||
                prop.target === 'offsetWidth' ||
                prop.target === 'offsetHeight'
              ) {
                domHelpers.add('bindSize');
                const setterCode = prop.setterExpr ? exprCode(prop.setterExpr) : '() => {}';
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$bindSize(${elVar}, ${JSON.stringify(prop.target)}, ${setterCode});`);
                  },
                });
              } else {
                const helper =
                  prop.target === 'value'
                    ? 'bindValue'
                    : prop.target === 'checked'
                      ? 'bindChecked'
                      : prop.target === 'group'
                        ? 'bindGroup'
                        : 'bindProp';
                domHelpers.add(helper);
                const getterCode = prop.isPair
                  ? exprCode(prop.expr)
                  : `() => ${exprCode(prop.expr)}`;
                const setterCode = prop.setterExpr ? exprCode(prop.setterExpr) : '() => {}';
                const devBindArg =
                  dev && helper === 'bindValue' ? `, ${formatDevMetaArg(node, 'bind:value')}` : '';
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    if (helper === 'bindProp') {
                      lines.push(
                        `$$bindProp(${elVar}, ${JSON.stringify(prop.target)}, ${getterCode}, ${setterCode});`
                      );
                    } else {
                      lines.push(`$$${helper}(${elVar}, ${getterCode}, ${setterCode}${devBindArg});`);
                    }
                  },
                });
              }
            } else if (prop.kind === 'use') {
              domHelpers.add('useAction');
              const paramsCode = prop.expr ? `() => (${exprCode(prop.expr)})` : 'undefined';
              bindings.push({
                path: elPath,
                emit: (elVar, lines) => {
                  lines.push(`$$useAction(${elVar}, ${prop.name}, ${paramsCode});`);
                },
              });
            } else if (prop.kind === 'event') {
              domHelpers.add('listen');
              const handlerCode = exprCode(prop.handler);
              const modsObj =
                prop.modifiers.length > 0
                  ? JSON.stringify(Object.fromEntries(prop.modifiers.map((m) => [m, true])))
                  : '';
              const optsLiteral = modsObj
                ? `, ${modsObj}`
                : dev
                  ? ', undefined'
                  : '';
              const devEventArg = dev ? `, ${formatDevMetaArg(node, `on:${prop.event}`)}` : '';
              bindings.push({
                path: elPath,
                emit: (elVar, lines) => {
                  lines.push(
                    `$$listen(${elVar}, ${JSON.stringify(prop.event)}, ${handlerCode}${optsLiteral}${devEventArg});`
                  );
                },
              });
            } else if (prop.kind === 'ref') {
              domHelpers.add('attachRef');
              const refCode = exprCode(prop.expr);
              bindings.push({
                path: elPath,
                emit: (elVar, lines) => {
                  lines.push(`$$attachRef(${elVar}, ${refCode});`);
                },
              });
            } else if (prop.kind === 'spread') {
              domHelpers.add('setSpread');
              const spreadCode = exprCode(prop.expr);
              const devSpreadArg = dev ? `, ${formatDevMetaArg(node, '...spread')}` : '';
              if (prop.expr.isReactive) {
                reactivityHelpers.add('effect');
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$effect(() => $$setSpread(${elVar}, ${spreadCode}${devSpreadArg}));`);
                  },
                });
              } else {
                bindings.push({
                  path: elPath,
                  emit: (elVar, lines) => {
                    lines.push(`$$setSpread(${elVar}, ${spreadCode}${devSpreadArg});`);
                  },
                });
              }
            } else if (prop.kind === 'transition') {
              domHelpers.add('registerTransition');
              const isUserDefined =
                script.bindings.has(prop.name) || script.importedNames.has(prop.name);
              let fnRef = prop.name;
              if (!isUserDefined && BUILTIN_TRANSITIONS.has(prop.name)) {
                domHelpers.add(prop.name);
                fnRef = `$$${prop.name}`;
              }
              const paramsCode = prop.expr ? `() => (${exprCode(prop.expr)})` : 'undefined';
              const localOpt = prop.modifiers.includes('local') ? ', { local: true }' : '';
              bindings.push({
                path: elPath,
                emit: (elVar, lines) => {
                  lines.push(
                    `$$registerTransition(${elVar}, ${JSON.stringify(prop.direction)}, ${fnRef}, ${paramsCode}${localOpt});`
                  );
                },
              });
            } else if (prop.kind === 'animate') {
              domHelpers.add('registerAnimate');
              const isUserDefined =
                script.bindings.has(prop.name) || script.importedNames.has(prop.name);
              let fnRef = prop.name;
              if (!isUserDefined && BUILTIN_TRANSITIONS.has(prop.name)) {
                domHelpers.add(prop.name);
                fnRef = `$$${prop.name}`;
              }
              const paramsCode = prop.expr ? `() => (${exprCode(prop.expr)})` : 'undefined';
              bindings.push({
                path: elPath,
                emit: (elVar, lines) => {
                  lines.push(`$$registerAnimate(${elVar}, ${fnRef}, ${paramsCode});`);
                },
              });
            }
          }
          void dynamicProps;

          if (!isVoidElement(node.tag)) {
            if (!node.isStaticSubtree) {
              const childNs = node.tag === 'foreignObject' ? 'html' : node.namespace;
              walkNodes(node.children, elPath, childNs);
            } else {
              // Emit pure static children HTML directly without emitting traversal bindings
              emitStaticHtml(node.children, htmlParts, scopeAttr);
            }
            htmlParts.push(`</${node.tag}>`);
          }
        }
      }
    }

    function buildComponentPropsExpr(el: ElementNode, skipNames: string[] = []): string {
      const skip = new Set(skipNames);
      const segments: string[] = [];
      let currentEntries: string[] = [];
      let hasSpread = false;

      const flushEntries = (): void => {
        if (currentEntries.length > 0) {
          segments.push(`{ ${currentEntries.join(', ')} }`);
          currentEntries = [];
        }
      };

      for (const prop of el.props) {
        if (prop.kind === 'attribute' && !skip.has(prop.name)) {
          if (prop.value === true) {
            currentEntries.push(`${JSON.stringify(prop.name)}: true`);
          } else if (typeof prop.value === 'string') {
            currentEntries.push(`${JSON.stringify(prop.name)}: ${JSON.stringify(prop.value)}`);
          } else if (prop.value.isReactive) {
            currentEntries.push(`get ${JSON.stringify(prop.name)}() { return ${exprCode(prop.value)}; }`);
          } else {
            currentEntries.push(`${JSON.stringify(prop.name)}: ${exprCode(prop.value)}`);
          }
        } else if (prop.kind === 'bind' && prop.target !== 'this' && !skip.has(prop.target)) {
          const propKey = JSON.stringify(prop.target);
          const getBody = prop.isPair ? `(${exprCode(prop.expr)})()` : exprCode(prop.expr);
          const setBody = prop.setterExpr ? `(${exprCode(prop.setterExpr)})($v)` : '';
          currentEntries.push(
            `get ${propKey}() { return ${getBody}; }, set ${propKey}($v) { ${setBody}; }`
          );
        } else if (prop.kind === 'event') {
          const propName = `on${prop.event}`;
          currentEntries.push(`${JSON.stringify(propName)}: ${exprCode(prop.handler)}`);
        } else if (prop.kind === 'spread') {
          hasSpread = true;
          flushEntries();
          segments.push(`() => ${exprCode(prop.expr)}`);
        }
      }

      flushEntries();
      if (segments.length === 0) return '{}';
      if (!hasSpread && segments.length === 1) return segments[0]!;

      domHelpers.add('mergeProps');
      return `$$mergeProps(${segments.join(', ')})`;
    }

    function buildSlotsObject(children: TemplateChild[]): string {
      if (children.length === 0) return '{}';
      const buckets = new Map<string, TemplateChild[]>();
      for (const child of children) {
        let slotName = 'default';
        if (child.kind === 'element') {
          const target = child.props.find((p) => p.kind === 'slot-target');
          if (target && target.kind === 'slot-target') {
            slotName = target.slotName;
          }
        }
        let arr = buckets.get(slotName);
        if (!arr) {
          arr = [];
          buckets.set(slotName, arr);
        }
        arr.push(child);
      }
      const isWhitespaceText = (child: TemplateChild | undefined): boolean =>
        child?.kind === 'text' && !/\S/.test(child.value);

      const entries: string[] = [];
      for (const [name, rawSlotChildren] of buckets) {
        const slotChildren = [...rawSlotChildren];
        while (isWhitespaceText(slotChildren[0])) {
          slotChildren.shift();
        }
        while (isWhitespaceText(slotChildren[slotChildren.length - 1])) {
          slotChildren.pop();
        }
        if (slotChildren.length === 0) continue;
        entries.push(`${JSON.stringify(name)}: ${compileFragment(slotChildren).fnCode}`);
      }
      if (entries.length === 0) return '{}';
      return `{ ${entries.join(', ')} }`;
    }

    walkNodes(children, ['_root'], parentNamespace);

    const html = htmlParts.join('');
    if (!html) {
      return {
        fnCode: `(${fnArgs}) => {\n  return document.createDocumentFragment();\n}`,
      };
    }

    const significantChildren = children.filter(
      (c) =>
        !(c.kind === 'text' && !/\S/.test(c.value)) &&
        c.kind !== 'comment' &&
        c.kind !== 'const'
    );
    const hasRootSvgElement = significantChildren.some(
      (c) => c.kind === 'element' && c.tag === 'svg'
    );
    const hasSvgElement = significantChildren.some(
      (c) => c.kind === 'element' && c.namespace === 'svg' && c.tag !== 'svg'
    );
    const isSvgFragment = !hasRootSvgElement && (parentNamespace === 'svg' || hasSvgElement);
    const tmplId = getOrCreateTemplate(html, isSvgFragment);

    if (bindings.length === 0 && preambleLines.length === 0) {
      return {
        fnCode: `(${fnArgs}) => ${tmplId}()`,
      };
    }

    const bodyLines: string[] = [...preambleLines];
    bodyLines.push(`const _root = ${tmplId}();`);

    // Deduplicate DOM traversal path variables using hydration-safe child/sibling helpers
    const pathVars = new Map<string, string>();
    const ensurePathVar = (path: string[]): string => {
      if (path.length === 1 && path[0] === '_root') return '_root';
      const key = path.join('.');
      const existing = pathVars.get(key);
      if (existing) return existing;

      const parentPath = path.slice(0, -1);
      const step = path[path.length - 1]!;
      const parentVar = ensurePathVar(parentPath);
      const varName = nextVar('el');
      pathVars.set(key, varName);
      if (step === 'firstChild') {
        domHelpers.add('child');
        bodyLines.push(`const ${varName} = $$child(${parentVar});`);
      } else if (step === 'nextSibling') {
        domHelpers.add('sibling');
        bodyLines.push(`const ${varName} = $$sibling(${parentVar});`);
      } else {
        bodyLines.push(`const ${varName} = ${parentVar}.${step};`);
      }
      return varName;
    };

    const pending: PendingBinding[] = [];
    for (const b of bindings) {
      const nodeVar = b.path.length > 0 ? ensurePathVar(b.path) : '';
      pending.push({
        nodeVar,
        emit: (lines) => b.emit(nodeVar, lines),
      });
    }

    for (const item of pending) {
      item.emit(bodyLines);
    }

    bodyLines.push('return _root;');
    const indented = bodyLines.map((l) => `  ${l}`).join('\n');
    return {
      fnCode: `(${fnArgs}) => {\n${indented}\n}`,
    };
  }

  // Generate fragment body first so `domHelpers`, `reactivityHelpers`, and `hoistedTemplates` are populated
  const rootBody = template
    ? compileFragment(template.children).fnCode
    : '() => document.createDocumentFragment()';

  const shouldInjectStyle = Boolean(css && css.trim() && cssMode === 'inject' && styleId);
  if (shouldInjectStyle) {
    domHelpers.add('injectStyle');
  }

  // Assemble ESM output with MagicString for clean v3 SourceMap
  const out = new MagicString('');

  const reactivityImports = Array.from(reactivityHelpers)
    .sort()
    .map((name) => `${name} as $$${name}`);
  if (reactivityImports.length > 0) {
    out.append(`import { ${reactivityImports.join(', ')} } from '@sea/reactivity';\n`);
  }

  const domImports = Array.from(domHelpers)
    .sort()
    .map((name) => `${name} as $$${name}`);
  if (domImports.length > 0) {
    out.append(`import { ${domImports.join(', ')} } from '@sea/dom';\n`);
  }

  for (const imp of script.importsCode) {
    out.append(`${imp}\n`);
  }

  if (shouldInjectStyle) {
    out.append(`\n$$injectStyle(${JSON.stringify(styleId)}, ${JSON.stringify(css)});\n`);
  }

  if (hoistedTemplates.length > 0) {
    out.append('\n');
    for (const tmpl of hoistedTemplates) {
      out.append(`${tmpl}\n`);
    }
  }

  if (script.exportsCode && script.exportsCode.length > 0) {
    out.append('\n');
    for (const exp of script.exportsCode) {
      out.append(`${exp}\n`);
    }
  }

  out.append(`\nexport default function ${componentName}($$props = {}, $$slots = {}) {\n`);
  if (script.setupCode) {
    const indentedSetup = script.setupCode
      .split('\n')
      .map((line) => (line ? `  ${line}` : ''))
      .join('\n');
    out.append(`${indentedSetup}\n\n`);
  }

  // Extract body of rootBody arrow function cleanly into component function
  if (rootBody.startsWith('() => {\n')) {
    out.append(rootBody.slice('() => {\n'.length, -2));
    out.append('\n}\n');
  } else if (rootBody.startsWith('() => ')) {
    out.append(`  return ${rootBody.slice('() => '.length)};\n}\n`);
  } else {
    out.append(`  return (${rootBody})();\n}\n`);
  }

  if (dev && filename) {
    out.append(`${componentName}.__seaSource = ${JSON.stringify(filename)};\n`);
  }

  const code = out.toString();
  const map: RawSourceMap | null = sourceMaps
    ? buildAccurateSourceMap(filename, source, `${componentName}.mjs`, code)
    : null;

  return { code, map };
}

function emitStaticHtml(
  nodes: TemplateChild[],
  parts: string[],
  scopeAttr: string | null
): void {
  for (const node of nodes) {
    if (node.kind === 'text') {
      parts.push(escapeHtml(normalizeHtmlEntities(node.value)));
    } else if (node.kind === 'comment') {
      parts.push(`<!--${node.value}-->`);
    } else if (node.kind === 'element') {
      const attrs: string[] = [];
      if (scopeAttr) attrs.push(scopeAttr);
      for (const prop of node.props) {
        if (prop.kind === 'attribute') {
          if (prop.value === true) {
            attrs.push(
              prop.name.toLowerCase().startsWith('aria-') ? `${prop.name}="true"` : prop.name
            );
          } else if (typeof prop.value === 'string') {
            attrs.push(`${prop.name}="${escapeAttr(normalizeHtmlEntities(prop.value))}"`);
          }
        } else if (prop.kind === 'slot-target') {
          attrs.push(`slot="${escapeAttr(prop.slotName)}"`);
        }
      }
      const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
      parts.push(`<${node.tag}${attrStr}>`);
      if (!isVoidElement(node.tag)) {
        emitStaticHtml(node.children, parts, scopeAttr);
        parts.push(`</${node.tag}>`);
      }
    }
  }
}
