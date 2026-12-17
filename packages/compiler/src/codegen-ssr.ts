import { escapeAttr, escapeHtml, isVoidElement, normalizeHtmlEntities } from '@sea/shared';
import MagicString from 'magic-string';
import { rewriteEachSignalsInCode, type DomCodegenOptions, type DomCodegenOutput } from './codegen-dom';
import { scopeAttributeName } from './css-scoper';
import { buildAccurateSourceMap } from './sourcemap';
import { extractPatternIdentifiers } from './script-analyzer';
import type {
  AttributeNode,
  ClassDirectiveNode,
  ClientDirectiveNode,
  ElementNode,
  ExpressionInfo,
  RawSourceMap,
  StyleDirectiveNode,
  TemplateChild,
} from './types';

export function generateSsrCode(options: DomCodegenOptions): DomCodegenOutput {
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

  const serverHelpers = new Set<string>([
    ...script.usedRuntimeHelpers,
    ...script.usedReactivityHelpers,
  ]);
  let usesIslands = false;
  const scopeAttr = scopeId ? scopeAttributeName(scopeId) : null;
  let outVarCounter = 0;

  function buildIslandWrapper(
    islandNameExpr: string,
    innerRenderExpr: string,
    propsObj: string,
    clientDir: ClientDirectiveNode
  ): string {
    usesIslands = true;
    const optsParts: string[] = [`strategy: ${JSON.stringify(clientDir.strategy)}`];
    if (clientDir.strategy === 'only') {
      optsParts.push('only: true');
    }
    if (clientDir.strategy === 'media') {
      if (clientDir.media !== undefined) {
        optsParts.push(`media: ${JSON.stringify(clientDir.media)}`);
      } else if (clientDir.expr) {
        optsParts.push(`media: String(${exprCode(clientDir.expr)})`);
      }
    } else if (clientDir.expr) {
      optsParts.push(`...(${exprCode(clientDir.expr)})`);
    }
    return `$$ssrIsland(${islandNameExpr}, () => ${innerRenderExpr}, ${propsObj}, { ${optsParts.join(', ')} })`;
  }

  function exprCode(expr: ExpressionInfo): string {
    return rewriteEachSignalsInCode(expr.rewritten, eachLocals.get(expr));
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
          currentEntries.push(
            `get ${JSON.stringify(prop.name)}() { return ${exprCode(prop.value)}; }`
          );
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

    serverHelpers.add('mergeProps');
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
      entries.push(`${JSON.stringify(name)}: ${compileRenderFn(slotChildren)}`);
    }
    if (entries.length === 0) return '{}';
    return `{ ${entries.join(', ')} }`;
  }

  function compileRenderFn(
    children: TemplateChild[],
    fnArgs = '',
    preambleLines: string[] = []
  ): string {
    const outVar = `_out${outVarCounter++}`;
    const lines: string[] = [`let ${outVar} = "";`, ...preambleLines];
    let literalBuf = '';

    const flushLiteral = (): void => {
      if (literalBuf) {
        lines.push(`${outVar} += ${JSON.stringify(literalBuf)};`);
        literalBuf = '';
      }
    };

    const appendDynamic = (expr: string): void => {
      flushLiteral();
      lines.push(`${outVar} += ${expr};`);
    };

    function walkNodes(nodes: TemplateChild[]): void {
      for (const node of nodes) {
        if (node.kind === 'comment') {
          literalBuf += `<!--${node.value}-->`;
          continue;
        }

        if (node.kind === 'text') {
          literalBuf += escapeHtml(normalizeHtmlEntities(node.value));
          continue;
        }

        if (node.kind === 'const') {
          flushLiteral();
          const varName = node.runtimeName ?? node.name;
          if (node.isReactive) {
            serverHelpers.add('computed');
            lines.push(`const ${varName} = $$computed(() => ${exprCode(node.expr)});`);
          } else {
            lines.push(`const ${varName} = ${exprCode(node.expr)};`);
          }
          continue;
        }

        if (node.kind === 'interpolation') {
          serverHelpers.add('ssrText');
          appendDynamic(`$$ssrText(${exprCode(node.expr)})`);
          continue;
        }

        if (node.kind === 'raw-html') {
          serverHelpers.add('ssrRawHtml');
          appendDynamic(`$$ssrRawHtml(${exprCode(node.expr)})`);
          continue;
        }

        if (node.kind === 'if') {
          serverHelpers.add('ssrIf');
          const branchFns = node.branches.map((b) => compileRenderFn(b.children));
          const tests = node.branches.filter((b) => b.test !== null);
          let selectorExpr: string;
          if (tests.length === 0) {
            selectorExpr = '0';
          } else {
            const ternary = tests
              .map((b, idx) => `${exprCode(b.test!)} ? ${idx}`)
              .join(' : ');
            const fallbackIdx =
              node.branches.length > tests.length ? tests.length : -1;
            selectorExpr = `(${ternary} : ${fallbackIdx})`;
          }
          appendDynamic(`$$ssrIf(${selectorExpr}, [${branchFns.join(', ')}])`);
          continue;
        }

        if (node.kind === 'each') {
          serverHelpers.add('ssrEach');
          const sourceCode = exprCode(node.source);
          const isPattern = node.item.trim().startsWith('[') || node.item.trim().startsWith('{');
          let bodyArgs = node.index ? `${node.item}, ${node.index}` : node.item;
          const preambleLines: string[] = [];

          if (isPattern) {
            const rawItemVar = `_item${outVarCounter++}`;
            bodyArgs = node.index ? `${rawItemVar}, ${node.index}` : rawItemVar;
            const boundNames = extractPatternIdentifiers(node.item);
            const fallback = node.item.trim().startsWith('[') ? '[]' : '{}';
            serverHelpers.add('computed');
            for (const name of boundNames) {
              preambleLines.push(
                `const ${name} = $$computed(() => { try { const ${node.item} = (${rawItemVar}.get()) ?? ${fallback}; return ${name}; } catch { return undefined; } });`
              );
            }
          }

          const bodyFn = compileRenderFn(node.children, bodyArgs, preambleLines);
          const elseFn = node.elseChildren ? compileRenderFn(node.elseChildren) : 'null';
          appendDynamic(`$$ssrEach(${sourceCode}, ${bodyFn}, ${elseFn})`);
          continue;
        }

        if (node.kind === 'await') {
          serverHelpers.add('ssrAwait');
          const promiseCode = exprCode(node.expr);
          const parts: string[] = [];
          if (node.pendingChildren !== null) {
            parts.push(`pending: ${compileRenderFn(node.pendingChildren)}`);
          }
          if (node.thenChildren !== null) {
            parts.push(`then: ${compileRenderFn(node.thenChildren, node.thenVar ?? '')}`);
          }
          if (node.catchChildren !== null) {
            parts.push(`catch: ${compileRenderFn(node.catchChildren, node.catchVar ?? '')}`);
          }
          appendDynamic(`$$ssrAwait(${promiseCode}, { ${parts.join(', ')} })`);
          continue;
        }

        if (node.kind === 'element') {
          if (node.isSlot) {
            serverHelpers.add('ssrSlot');
            const nameAttr = node.props.find(
              (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'name'
            );
            const slotName =
              nameAttr && typeof nameAttr.value === 'string' ? nameAttr.value : 'default';
            const fallbackFn =
              node.children.length > 0 ? compileRenderFn(node.children) : 'null';
            appendDynamic(`$$ssrSlot($$slots, ${JSON.stringify(slotName)}, ${fallbackFn})`);
            continue;
          }

          if (node.isPortal) {
            serverHelpers.add('ssrPortal');
            const disabledAttr = node.props.find(
              (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'disabled'
            );
            let disabledCode = 'false';
            if (disabledAttr) {
              if (disabledAttr.value === true) {
                disabledCode = 'true';
              } else if (typeof disabledAttr.value === 'object') {
                disabledCode = `Boolean(${exprCode(disabledAttr.value)})`;
              } else if (typeof disabledAttr.value === 'string') {
                disabledCode = JSON.stringify(
                  disabledAttr.value === 'true' || disabledAttr.value === ''
                );
              }
            }
            const bodyFn = compileRenderFn(node.children);
            appendDynamic(`$$ssrPortal(${bodyFn}, ${disabledCode})`);
            continue;
          }

          if (node.isBoundary) {
            serverHelpers.add('ssrBoundary');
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
              const fnCode = compileRenderFn(node.catchBranch.children, catchArgs);
              fallbackCode = catchArgs
                ? `(${catchArgs}) => ({ __seaHtml: (${fnCode})(${catchArgs}) })`
                : `() => ({ __seaHtml: (${fnCode})() })`;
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

            const bodyFn = compileRenderFn(node.children);
            appendDynamic(
              `$$ssrBoundary(${bodyFn}, ${fallbackCode}${onErrorCode ? `, ${onErrorCode}` : ''})`
            );
            continue;
          }

          const slotsExpr = buildSlotsObject(node.children);
          const clientDir = node.props.find(
            (p): p is ClientDirectiveNode => p.kind === 'client'
          );

          if (node.isDynamicComponent) {
            serverHelpers.add('ssrDynamicComponent');
            const isAttr = node.props.find(
              (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'is'
            );
            const compGetter =
              isAttr && typeof isAttr.value === 'object'
                ? `() => ${exprCode(isAttr.value)}`
                : '() => null';
            const propsObj = buildComponentPropsExpr(node, ['is']);
            const innerExpr = `$$ssrDynamicComponent(${compGetter}, ${propsObj}, ${slotsExpr})`;
            if (clientDir) {
              const nameExpr =
                isAttr && typeof isAttr.value === 'object'
                  ? `((${exprCode(isAttr.value)})?.name || "DynamicComponent")`
                  : '"DynamicComponent"';
              appendDynamic(buildIslandWrapper(nameExpr, innerExpr, propsObj, clientDir));
            } else {
              appendDynamic(innerExpr);
            }
            continue;
          }

          if (node.isComponent) {
            serverHelpers.add('ssrComponent');
            const propsObj = buildComponentPropsExpr(node);
            const innerExpr = `$$ssrComponent(${node.tag}, ${propsObj}, ${slotsExpr})`;
            if (clientDir) {
              appendDynamic(
                buildIslandWrapper(JSON.stringify(node.tag), innerExpr, propsObj, clientDir)
              );
            } else {
              appendDynamic(innerExpr);
            }
            continue;
          }

          // Standard HTML/SVG element
          literalBuf += `<${node.tag}`;
          if (scopeAttr) {
            literalBuf += ` ${scopeAttr}`;
          }

          const classDirs = node.props.filter(
            (p): p is ClassDirectiveNode => p.kind === 'class'
          );
          const styleDirs = node.props.filter(
            (p): p is StyleDirectiveNode => p.kind === 'style'
          );
          const classAttr = node.props.find(
            (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'class'
          );
          const styleAttr = node.props.find(
            (p): p is AttributeNode => p.kind === 'attribute' && p.name === 'style'
          );

          // Static and dynamic attributes (defer class/style if directives exist)
          for (const prop of node.props) {
            if (prop.kind === 'attribute') {
              if (prop.name === 'class' && classDirs.length > 0) continue;
              if (prop.name === 'style' && styleDirs.length > 0) continue;

              if (prop.value === true) {
                literalBuf += prop.name.toLowerCase().startsWith('aria-')
                  ? ` ${prop.name}="true"`
                  : ` ${prop.name}`;
              } else if (typeof prop.value === 'string') {
                literalBuf += ` ${prop.name}="${escapeAttr(normalizeHtmlEntities(prop.value))}"`;
              } else {
                serverHelpers.add('ssrAttr');
                appendDynamic(`$$ssrAttr(${JSON.stringify(prop.name)}, ${exprCode(prop.value)})`);
              }
            } else if (prop.kind === 'slot-target') {
              literalBuf += ` slot="${escapeAttr(prop.slotName)}"`;
            } else if (prop.kind === 'bind') {
              const getVal = prop.isPair ? `(${exprCode(prop.expr)})()` : exprCode(prop.expr);
              if (prop.target === 'value' && node.tag === 'input') {
                serverHelpers.add('ssrAttr');
                appendDynamic(`$$ssrAttr("value", ${getVal})`);
              } else if (prop.target === 'checked' && node.tag === 'input') {
                serverHelpers.add('ssrAttr');
                appendDynamic(`$$ssrAttr("checked", Boolean(${getVal}))`);
              } else if (prop.target === 'open') {
                serverHelpers.add('ssrAttr');
                appendDynamic(`$$ssrAttr("open", Boolean(${getVal}))`);
              }
            } else if (prop.kind === 'spread') {
              serverHelpers.add('ssrSpread');
              appendDynamic(`$$ssrSpread(${exprCode(prop.expr)})`);
            }
          }

          if (classDirs.length > 0) {
            serverHelpers.add('ssrClassAttr');
            const baseClass =
              classAttr && typeof classAttr.value === 'string'
                ? JSON.stringify(classAttr.value)
                : classAttr && typeof classAttr.value === 'object'
                  ? exprCode(classAttr.value)
                  : 'null';
            const pairs = classDirs
              .map((c) => `[${JSON.stringify(c.className)}, ${exprCode(c.expr)}]`)
              .join(', ');
            appendDynamic(`$$ssrClassAttr(${baseClass}, [${pairs}])`);
          }

          if (styleDirs.length > 0) {
            serverHelpers.add('ssrStyleAttr');
            const baseStyle =
              styleAttr && typeof styleAttr.value === 'string'
                ? JSON.stringify(styleAttr.value)
                : styleAttr && typeof styleAttr.value === 'object'
                  ? exprCode(styleAttr.value)
                  : 'null';
            const pairs = styleDirs
              .map((st) => {
                const raw = exprCode(st.expr);
                const valExpr = st.unit
                  ? `((_sv) => _sv === null || _sv === undefined || _sv === false ? null : _sv + ${JSON.stringify(st.unit)})(${raw})`
                  : raw;
                return `[${JSON.stringify(st.property)}, ${valExpr}${st.important ? ', true' : ''}]`;
              })
              .join(', ');
            appendDynamic(`$$ssrStyleAttr(${baseStyle}, [${pairs}])`);
          }

          literalBuf += '>';

          if (!isVoidElement(node.tag)) {
            walkNodes(node.children);
            literalBuf += `</${node.tag}>`;
          }
        }
      }
    }

    walkNodes(children);
    flushLiteral();
    lines.push(`return ${outVar};`);
    const indented = lines.map((l) => `  ${l}`).join('\n');
    return `(${fnArgs}) => {\n${indented}\n}`;
  }

  const shouldInjectStyle = Boolean(css && css.trim() && cssMode === 'inject' && styleId);
  if (shouldInjectStyle) {
    serverHelpers.add('pushStyle');
  }

  const rootBody = template ? compileRenderFn(template.children) : '() => ""';

  const out = new MagicString('');

  const imports = Array.from(serverHelpers)
    .sort()
    .map((name) => `${name} as $$${name}`);
  if (imports.length > 0) {
    out.append(`import { ${imports.join(', ')} } from '@sea/server';\n`);
  }
  if (usesIslands) {
    out.append(`import { ssrIsland as $$ssrIsland } from '@sea/server/islands';\n`);
  }

  for (const imp of script.importsCode) {
    out.append(`${imp}\n`);
  }

  if (script.exportsCode && script.exportsCode.length > 0) {
    out.append('\n');
    for (const exp of script.exportsCode) {
      out.append(`${exp}\n`);
    }
  }

  out.append(`\nexport default function ${componentName}($$props = {}, $$slots = {}) {\n`);
  if (shouldInjectStyle) {
    out.append(`  $$pushStyle(${JSON.stringify(styleId)}, ${JSON.stringify(css)});\n`);
  }

  if (script.setupCode) {
    const indentedSetup = script.setupCode
      .split('\n')
      .map((line) => (line ? `  ${line}` : ''))
      .join('\n');
    out.append(`${indentedSetup}\n\n`);
  }

  if (rootBody.startsWith('() => {\n')) {
    out.append(rootBody.slice('() => {\n'.length, -2));
    out.append('\n}\n');
  } else {
    out.append(`  return (${rootBody})();\n}\n`);
  }

  if (dev && filename) {
    out.append(`${componentName}.__seaSource = ${JSON.stringify(filename)};\n`);
  }

  const code = out.toString();
  const map: RawSourceMap | null = sourceMaps
    ? buildAccurateSourceMap(filename, source, `${componentName}.ssr.mjs`, code)
    : null;

  return { code, map };
}
