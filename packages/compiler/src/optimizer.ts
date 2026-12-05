import type { CompilerDiagnostic } from '@sea/shared';
import type { LineMap } from './sfc';
import {
  analyzeBindTarget,
  rewriteTemplateExpression,
  type ReactiveBinding,
  type TemplateLocalBinding,
} from './script-analyzer';
import type {
  BoundaryCatchBranch,
  ElementNode,
  ExpressionInfo,
  IfBranch,
  TemplateAst,
  TemplateChild,
} from './types';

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
  importedNames?: Set<string>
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
      reactiveCallables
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
      reactiveCallables
    );
    recordEachLocals(res.expr, locals);
    if (res.setterExpr) {
      recordEachLocals(res.setterExpr, locals);
    }
    return res;
  }

  function processChildren(
    children: TemplateChild[],
    locals: Map<string, TemplateLocalInfo>
  ): TemplateChild[] {
    const nextLocals = new Map(locals);
    const out: TemplateChild[] = [];

    for (const child of children) {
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
          const processedEl = processElement(child, nextLocals);
          out.push(processedEl);
          break;
        }

        case 'if': {
          const processedBranches: IfBranch[] = [];
          let pruned = false;

          for (const branch of child.branches) {
            const test = branch.test ? rewriteExpr(branch.test, nextLocals) : null;
            const branchChildren = processChildren(branch.children, nextLocals);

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
          const keyLocals = new Map(nextLocals);
          keyLocals.set(child.item, { kind: 'const', runtimeName: child.item });
          if (child.index) keyLocals.set(child.index, { kind: 'const', runtimeName: child.index });
          const key = child.key ? rewriteExpr(child.key, keyLocals) : null;

          const bodyLocals = new Map(nextLocals);
          bodyLocals.set(child.item, { kind: 'each-signal', runtimeName: child.item });
          if (child.index) bodyLocals.set(child.index, { kind: 'each-signal', runtimeName: child.index });

          const bodyChildren = processChildren(child.children, bodyLocals);
          const elseChildren = child.elseChildren
            ? processChildren(child.elseChildren, nextLocals)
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
            ? processChildren(child.pendingChildren, nextLocals)
            : null;

          let thenChildren: TemplateChild[] | null = null;
          if (child.thenChildren) {
            const thenLocals = new Map(nextLocals);
            if (child.thenVar) {
              thenLocals.set(child.thenVar, { kind: 'const', runtimeName: child.thenVar });
            }
            thenChildren = processChildren(child.thenChildren, thenLocals);
          }

          let catchChildren: TemplateChild[] | null = null;
          if (child.catchChildren) {
            const catchLocals = new Map(nextLocals);
            if (child.catchVar) {
              catchLocals.set(child.catchVar, { kind: 'const', runtimeName: child.catchVar });
            }
            catchChildren = processChildren(child.catchChildren, catchLocals);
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

    return mergeAdjacentText(out);
  }

  function processElement(
    el: ElementNode,
    locals: Map<string, TemplateLocalInfo>
  ): ElementNode {
    const isShadowedBuiltIn = bindings.has(el.tag) || Boolean(importedNames?.has(el.tag));
    const isBoundary = el.isBoundary || (el.tag === 'Boundary' && !isShadowedBuiltIn);
    const isPortal = el.isPortal || (el.tag === 'Portal' && !isShadowedBuiltIn);
    const isComponent = el.isComponent && !isBoundary && !isPortal;

    const newProps = el.props.map((prop) => {
      switch (prop.kind) {
        case 'attribute':
          if (typeof prop.value === 'object') {
            return { ...prop, value: rewriteExpr(prop.value, locals) };
          }
          return prop;
        case 'event':
          return { ...prop, handler: rewriteExpr(prop.handler, locals) };
        case 'class':
        case 'style':
        case 'prop':
        case 'ref':
        case 'spread':
          return { ...prop, expr: rewriteExpr(prop.expr, locals) };
        case 'bind': {
          if (prop.target === 'this' && bindings.get(prop.expr.raw.trim())?.kind === 'ref') {
            return { ...prop, expr: rewriteExpr(prop.expr, locals) };
          }
          const res = rewriteBindExpr(prop.expr, locals);
          return {
            ...prop,
            expr: res.expr,
            setterExpr: res.setterExpr,
            isPair: res.isPair,
          };
        }
        case 'use':
          return prop.expr ? { ...prop, expr: rewriteExpr(prop.expr, locals) } : prop;
        case 'transition':
        case 'animate':
          return prop.expr ? { ...prop, expr: rewriteExpr(prop.expr, locals) } : prop;
        case 'client':
          return prop.expr ? { ...prop, expr: rewriteExpr(prop.expr, locals) } : prop;
        case 'slot-target':
          return prop;
      }
    });

    const newChildren = processChildren(el.children, locals);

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
        children: processChildren(el.catchBranch.children, catchLocals),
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

function mergeAdjacentText(nodes: TemplateChild[]): TemplateChild[] {
  const merged: TemplateChild[] = [];
  for (const node of nodes) {
    const prev = merged[merged.length - 1];
    if (node.kind === 'text' && prev && prev.kind === 'text') {
      merged[merged.length - 1] = {
        kind: 'text',
        value: prev.value + node.value,
        span: { start: prev.span.start, end: node.span.end },
      };
    } else {
      merged.push(node);
    }
  }
  return merged;
}
