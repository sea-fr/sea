import { isSafeUrl, type CompilerDiagnostic } from '@sea/shared';
import type { LineMap } from './sfc';
import {
  analyzeBindTarget,
  extractPatternIdentifiers,
  rewriteTemplateExpression,
  type ReactiveBinding,
  type TemplateLocalBinding,
} from './script-analyzer';
import type {
  BoundaryCatchBranch,
  ElementNode,
  ElementPropNode,
  ExpressionInfo,
  IfBranch,
  TemplateAst,
  TemplateChild,
  WhitespaceMode,
} from './types';

const FOLD_SKIP_ATTRS = new Set(['value', 'checked', 'selected', 'muted', 'indeterminate']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href']);

export interface OptimizationStats {
  staticNodesHoisted: number;
}

export type TemplateLocalKind = 'each-signal' | 'const' | 'reactive-const';

export interface TemplateLocalInfo {
  kind: TemplateLocalKind;
  runtimeName: string;
}

export function optimizeAndAnalyzeTemplate(
  ast: TemplateAst,
  bindings: Map<string, ReactiveBinding>,
  usedRuntimeHelpers: Set<string>,
  lineMap: LineMap,
  filename: string,
  diagnostics: CompilerDiagnostic[],
  reactiveCallables?: Set<string>,
  importedNames?: Set<string>,
  whitespaceMode?: WhitespaceMode
): { ast: TemplateAst; stats: OptimizationStats; eachLocals: WeakMap<ExpressionInfo, Set<string>> } {
  const stats: OptimizationStats = { staticNodesHoisted: 0 };
  const eachLocals = new WeakMap<ExpressionInfo, Set<string>>();
  let constCounter = 0;
  const globalConstNames = new Set<string>();

  function toTemplateLocalBindings(
    locals: Map<string, TemplateLocalInfo>
  ): Map<string, TemplateLocalBinding> {
    const localBindings = new Map<string, TemplateLocalBinding>();
    for (const [name, info] of locals) {
      if (info.kind === 'each-signal') {
        localBindings.set(name, { runtimeName: info.runtimeName, isReactive: false });
      } else if (info.kind === 'reactive-const') {
        localBindings.set(name, { runtimeName: info.runtimeName, isReactive: true });
      } else {
        localBindings.set(name, { runtimeName: info.runtimeName, isReactive: false });
      }
    }
    return localBindings;
  }

  function recordEachLocals(
    expr: ExpressionInfo,
    locals: Map<string, TemplateLocalInfo>
  ): void {
    const eachSet = new Set<string>();
    for (const [name, info] of locals) {
      if (info.kind === 'each-signal' && expr.dependencies.has(name)) {
        eachSet.add(name);
      }
    }
    eachLocals.set(expr, eachSet);
  }

  function rewriteExpr(
    expr: ExpressionInfo,
    locals: Map<string, TemplateLocalInfo>
  ): ExpressionInfo {
    const rewritten = rewriteTemplateExpression(
      expr,
      bindings,
      toTemplateLocalBindings(locals),
      usedRuntimeHelpers,
      lineMap,
      filename,
      diagnostics,
      reactiveCallables,
      importedNames
    );
    recordEachLocals(rewritten, locals);
    return rewritten;
  }

  function rewriteBindExpr(
    expr: ExpressionInfo,
    locals: Map<string, TemplateLocalInfo>
  ): { expr: ExpressionInfo; setterExpr?: ExpressionInfo; isPair: boolean } {
    const res = analyzeBindTarget(
      expr,
      bindings,
      toTemplateLocalBindings(locals),
      usedRuntimeHelpers,
      lineMap,
      filename,
      diagnostics,
      reactiveCallables,
      importedNames
    );
    recordEachLocals(res.expr, locals);
    if (res.setterExpr) {
      recordEachLocals(res.setterExpr, locals);
    }
    return res;
  }

  function processChildren(
    children: TemplateChild[],
    locals: Map<string, TemplateLocalInfo>,
    inPre = false,
    inTextarea = false
  ): TemplateChild[] {
    const nextLocals = new Map(locals);
    const out: TemplateChild[] = [];
    const normalizedInput = normalizeWhitespaceInChildren(
      children,
      inPre,
      inTextarea,
      whitespaceMode
    );

    for (const child of normalizedInput) {
      switch (child.kind) {
        case 'text':
        case 'comment':
          out.push(child);
          break;

        case 'const': {
          let runtimeName = child.name;
          if (globalConstNames.has(child.name)) {
            runtimeName = `_${child.name}_${++constCounter}`;
          }
          globalConstNames.add(child.name);
          globalConstNames.add(runtimeName);

          const expr = rewriteExpr(child.expr, nextLocals);
          const isReactive = expr.isReactive;
          nextLocals.set(child.name, {
            kind: isReactive ? 'reactive-const' : 'const',
            runtimeName,
          });

          out.push({
            ...child,
            runtimeName,
            isReactive,
            expr,
          });
          break;
        }

        case 'interpolation': {
          const expr = rewriteExpr(child.expr, nextLocals);
          // Constant folding: pure literal interpolation -> static text node!
          if (expr.isConstant && !expr.isReactive) {
            const val =
              expr.constantValue === null || expr.constantValue === undefined
                ? ''
                : String(expr.constantValue);
            out.push({
              kind: 'text',
              value: val,
              span: child.span,
            });
          } else {
            out.push({ ...child, expr });
          }
          break;
        }

        case 'raw-html': {
          const expr = rewriteExpr(child.expr, nextLocals);
          out.push({ ...child, expr });
          break;
        }

        case 'element': {
          const processedEl = processElement(child, nextLocals, inPre, inTextarea);
          out.push(processedEl);
          break;
        }

        case 'if': {
          const processedBranches: IfBranch[] = [];
          let pruned = false;

          for (const branch of child.branches) {
            const test = branch.test ? rewriteExpr(branch.test, nextLocals) : null;
            const branchChildren = processChildren(branch.children, nextLocals, inPre, inTextarea);

            if (test && test.isConstant && !test.isReactive) {
              if (test.constantValue) {
                // Constant truthy branch: inline its children and drop remaining branches
                out.push(...branchChildren);
                pruned = true;
                break;
              }
              // Constant falsy branch: skip this dead branch
              continue;
            }

            if (test === null && processedBranches.length === 0) {
              // All previous branches were constant false, only `:else` remains
              out.push(...branchChildren);
              pruned = true;
              break;
            }

            processedBranches.push({
              ...branch,
              test,
              children: branchChildren,
            });
          }

          if (!pruned && processedBranches.length > 0) {
            out.push({
              ...child,
              branches: processedBranches,
            });
          }
          break;
        }

        case 'each': {
          const source = rewriteExpr(child.source, nextLocals);
          const boundNames = extractPatternIdentifiers(child.item);
          const keyLocals = new Map(nextLocals);
          for (const name of boundNames) {
            keyLocals.set(name, { kind: 'const', runtimeName: name });
          }
          if (child.index) keyLocals.set(child.index, { kind: 'const', runtimeName: child.index });
          const key = child.key ? rewriteExpr(child.key, keyLocals) : null;

          const bodyLocals = new Map(nextLocals);
          for (const name of boundNames) {
            bodyLocals.set(name, { kind: 'each-signal', runtimeName: name });
          }
          if (child.index) bodyLocals.set(child.index, { kind: 'each-signal', runtimeName: child.index });

          const bodyChildren = processChildren(child.children, bodyLocals, inPre, inTextarea);
          const elseChildren = child.elseChildren
            ? processChildren(child.elseChildren, nextLocals, inPre, inTextarea)
            : null;

          out.push({
            ...child,
            source,
            key,
            children: bodyChildren,
            elseChildren,
          });
          break;
        }

        case 'await': {
          const expr = rewriteExpr(child.expr, nextLocals);
          const pendingChildren = child.pendingChildren
            ? processChildren(child.pendingChildren, nextLocals, inPre, inTextarea)
            : null;

          let thenChildren: TemplateChild[] | null = null;
          if (child.thenChildren) {
            const thenLocals = new Map(nextLocals);
            if (child.thenVar) {
              thenLocals.set(child.thenVar, { kind: 'const', runtimeName: child.thenVar });
            }
            thenChildren = processChildren(child.thenChildren, thenLocals, inPre, inTextarea);
          }

          let catchChildren: TemplateChild[] | null = null;
          if (child.catchChildren) {
            const catchLocals = new Map(nextLocals);
            if (child.catchVar) {
              catchLocals.set(child.catchVar, { kind: 'const', runtimeName: child.catchVar });
            }
            catchChildren = processChildren(child.catchChildren, catchLocals, inPre, inTextarea);
          }

          out.push({
            ...child,
            expr,
            pendingChildren,
            thenChildren,
            catchChildren,
          });
          break;
        }
      }
    }

    return normalizeChildren(out);
  }

  function processElement(
    el: ElementNode,
    locals: Map<string, TemplateLocalInfo>,
    inPre = false,
    inTextarea = false
  ): ElementNode {
    const isShadowedBuiltIn = bindings.has(el.tag) || Boolean(importedNames?.has(el.tag));
    const isBoundary = el.isBoundary || (el.tag === 'Boundary' && !isShadowedBuiltIn);
    const isPortal = el.isPortal || (el.tag === 'Portal' && !isShadowedBuiltIn);
    const isComponent = el.isComponent && !isBoundary && !isPortal;

    const isNativeStandardEl =
      !isComponent &&
      !el.isDynamicComponent &&
      !el.isSlot &&
      !isBoundary &&
      !isPortal &&
      !el.tag.includes('-');

    const newProps: ElementPropNode[] = [];
    for (const prop of el.props) {
      switch (prop.kind) {
        case 'attribute':
          if (typeof prop.value === 'object') {
            const rewrittenAttrExpr = rewriteExpr(prop.value, locals);
            if (
              isNativeStandardEl &&
              rewrittenAttrExpr.isConstant &&
              !rewrittenAttrExpr.isReactive &&
              !FOLD_SKIP_ATTRS.has(prop.name)
            ) {
              const cv = rewrittenAttrExpr.constantValue;
              const lowerName = prop.name.toLowerCase();
              if (URL_ATTRS.has(lowerName)) {
                if (typeof cv === 'string' && isSafeUrl(cv)) {
                  newProps.push({ ...prop, value: cv });
                }
                break;
              }
              if (lowerName.startsWith('aria-')) {
                if (cv === null || cv === undefined) break;
                if (typeof cv === 'boolean') {
                  newProps.push({ ...prop, value: cv ? 'true' : 'false' });
                  break;
                }
                if (typeof cv === 'string' || typeof cv === 'number') {
                  newProps.push({ ...prop, value: String(cv) });
                  break;
                }
              } else if (prop.name === 'class' || prop.name === 'style') {
                if (cv === null || cv === undefined || cv === false) break;
                if (typeof cv === 'string') {
                  newProps.push({ ...prop, value: cv });
                  break;
                }
              } else {
                if (cv === null || cv === undefined || cv === false) break;
                if (cv === true) {
                  newProps.push({ ...prop, value: true });
                  break;
                }
                if (typeof cv === 'string' || typeof cv === 'number') {
                  newProps.push({ ...prop, value: String(cv) });
                  break;
                }
              }
            }
            newProps.push({ ...prop, value: rewrittenAttrExpr });
          } else {
            newProps.push(prop);
          }
          break;
        case 'event':
          newProps.push({ ...prop, handler: rewriteExpr(prop.handler, locals) });
          break;
        case 'class':
        case 'style':
        case 'prop':
        case 'ref':
        case 'spread':
          newProps.push({ ...prop, expr: rewriteExpr(prop.expr, locals) });
          break;
        case 'bind': {
          if (prop.target === 'this' && bindings.get(prop.expr.raw.trim())?.kind === 'ref') {
            newProps.push({ ...prop, expr: rewriteExpr(prop.expr, locals) });
            break;
          }
          const res = rewriteBindExpr(prop.expr, locals);
          newProps.push({
            ...prop,
            expr: res.expr,
            setterExpr: res.setterExpr,
            isPair: res.isPair,
          });
          break;
        }
        case 'use':
        case 'transition':
        case 'animate':
        case 'client':
          newProps.push(prop.expr ? { ...prop, expr: rewriteExpr(prop.expr, locals) } : prop);
          break;
        case 'slot-target':
          newProps.push(prop);
          break;
      }
    }

    const lowerTag = el.tag.toLowerCase();
    const childInPre = inPre || (isNativeStandardEl && lowerTag === 'pre');
    const childInTextarea = inTextarea || (isNativeStandardEl && lowerTag === 'textarea');
    const newChildren = processChildren(el.children, locals, childInPre, childInTextarea);

    let newCatchBranch: BoundaryCatchBranch | null | undefined = el.catchBranch;
    if (el.catchBranch) {
      const catchLocals = new Map(locals);
      if (el.catchBranch.errorVar) {
        catchLocals.set(el.catchBranch.errorVar, {
          kind: 'const',
          runtimeName: el.catchBranch.errorVar,
        });
      }
      if (el.catchBranch.resetVar) {
        catchLocals.set(el.catchBranch.resetVar, {
          kind: 'const',
          runtimeName: el.catchBranch.resetVar,
        });
      }
      newCatchBranch = {
        ...el.catchBranch,
        children: processChildren(el.catchBranch.children, catchLocals, inPre, inTextarea),
      };
    }

    const hasDynamicProp = newProps.some((p) => {
      if (p.kind === 'attribute') return typeof p.value === 'object';
      if (p.kind === 'slot-target') return false;
      return true;
    });

    const allChildrenStatic = newChildren.every(
      (c) =>
        c.kind === 'text' ||
        c.kind === 'comment' ||
        (c.kind === 'element' && c.isStaticSubtree)
    );

    const isStaticSubtree =
      !isComponent &&
      !el.isDynamicComponent &&
      !el.isSlot &&
      !isBoundary &&
      !isPortal &&
      !newCatchBranch &&
      !hasDynamicProp &&
      allChildrenStatic;

    if (isStaticSubtree) {
      stats.staticNodesHoisted++;
    }

    return {
      ...el,
      isComponent,
      isBoundary,
      isPortal,
      props: newProps,
      children: newChildren,
      ...(newCatchBranch !== undefined ? { catchBranch: newCatchBranch } : {}),
      isStaticSubtree,
    };
  }

  const rootChildren = processChildren(ast.children, new Map());
  return {
    ast: { ...ast, children: rootChildren },
    stats,
    eachLocals,
  };
}

function isBlockDirectiveKind(kind: TemplateChild['kind']): boolean {
  return kind === 'if' || kind === 'each' || kind === 'await' || kind === 'const';
}

function normalizeWhitespaceInChildren(
  children: TemplateChild[],
  inPre: boolean,
  inTextarea: boolean,
  whitespaceMode?: WhitespaceMode
): TemplateChild[] {
  if (!inPre && !inTextarea && whitespaceMode !== 'collapse') {
    return children;
  }
  if ((inPre || inTextarea) && whitespaceMode === 'preserve') {
    return children;
  }

  const result: TemplateChild[] = [];
  for (let i = 0; i < children.length; i++) {
    const node = children[i]!;
    if (node.kind !== 'text') {
      result.push(node);
      continue;
    }

    const raw = node.value;
    if (raw.length === 0) continue;

    let prevVisible: TemplateChild | null = null;
    for (let p = i - 1; p >= 0; p--) {
      if (children[p]!.kind !== 'const') {
        prevVisible = children[p]!;
        break;
      }
    }
    let nextVisible: TemplateChild | null = null;
    for (let n = i + 1; n < children.length; n++) {
      if (children[n]!.kind !== 'const') {
        nextVisible = children[n]!;
        break;
      }
    }

    const prevImmediate = i > 0 ? children[i - 1]! : null;
    const nextImmediate = i + 1 < children.length ? children[i + 1]! : null;
    const isWhitespaceOnly = !/\S/.test(raw);
    const hasNewline = /[\r\n]/.test(raw);

    if (inPre || inTextarea) {
      if (isWhitespaceOnly && hasNewline) {
        const atEdge = !prevVisible || !nextVisible;
        const nearDirective =
          (prevImmediate !== null && isBlockDirectiveKind(prevImmediate.kind)) ||
          (nextImmediate !== null && isBlockDirectiveKind(nextImmediate.kind)) ||
          (prevVisible !== null && (isBlockDirectiveKind(prevVisible.kind) || prevVisible.kind === 'comment')) ||
          (nextVisible !== null && (isBlockDirectiveKind(nextVisible.kind) || nextVisible.kind === 'comment'));
        const hasTemplateIndent = /\r?\n[ \t]+/.test(raw);
        if (atEdge || nearDirective || hasTemplateIndent) {
          continue;
        }
      }
      result.push(node);
      continue;
    }

    // Standard HTML/SVG with whitespace: 'collapse'
    if (isWhitespaceOnly) {
      if (hasNewline) {
        continue;
      }
      result.push(raw === ' ' ? node : { ...node, value: ' ' });
      continue;
    }

    let collapsed = raw;
    if (!prevVisible && /^[ \t]*[\r\n]/.test(collapsed)) {
      collapsed = collapsed.replace(/^[ \t]*[\r\n][ \t]*/, '');
    }
    if (!nextVisible && /[\r\n][ \t]*$/.test(collapsed)) {
      collapsed = collapsed.replace(/[ \t]*[\r\n][ \t]*$/, '');
    }
    collapsed = collapsed.replace(/[ \t\r\n]+/g, ' ');
    if (collapsed.length === 0) continue;
    result.push(collapsed === raw ? node : { ...node, value: collapsed });
  }

  return result;
}

function normalizeChildren(nodes: TemplateChild[]): TemplateChild[] {
  const constNodes: TemplateChild[] = [];
  const otherNodes: TemplateChild[] = [];

  for (const node of nodes) {
    if (node.kind === 'const') {
      constNodes.push(node);
    } else {
      otherNodes.push(node);
    }
  }

  const merged = mergeAdjacentText(otherNodes);
  return [...constNodes, ...merged];
}

function mergeAdjacentText(nodes: TemplateChild[]): TemplateChild[] {
  const merged: TemplateChild[] = [];
  for (const node of nodes) {
    if (node.kind === 'text') {
      if (node.value.length === 0) continue;
      const prev = merged[merged.length - 1];
      if (prev && prev.kind === 'text') {
        merged[merged.length - 1] = {
          kind: 'text',
          value: prev.value + node.value,
          span: { start: prev.span.start, end: node.span.end },
        };
        continue;
      }
    }
    merged.push(node);
  }
  return merged;
}
