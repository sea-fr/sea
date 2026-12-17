import { isVoidElement, type CompilerDiagnostic } from '@sea/shared';
import type { TemplateAst, TemplateChild } from './types';

type TableContainerKind = 'table' | 'thead' | 'tbody' | 'tfoot' | 'colgroup' | 'tr';

interface WalkContext {
  tableContainer: TableContainerKind | null;
  insideP: boolean;
  insideA: boolean;
  insideButton: boolean;
  insideForm: boolean;
}

const ROOT_CONTEXT: WalkContext = {
  tableContainer: null,
  insideP: false,
  insideA: false,
  insideButton: false,
  insideForm: false,
};

/**
 * HTML5 Tree Construction (§13.2.6.4.7 "in body"):
 * Start tags that implicitly close an open `<p>` element in button scope.
 */
const P_CLOSING_ELEMENTS: ReadonlySet<string> = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'center',
  'dd',
  'details',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'li',
  'listing',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'search',
  'section',
  'table',
  'ul',
]);

/**
 * HTML5 button scope boundary elements (§13.2.4.2).
 * Entering one of these shields outer `<p>` from being closed by descendants.
 */
const P_SCOPE_BOUNDARIES: ReadonlySet<string> = new Set([
  'applet',
  'button',
  'caption',
  'marquee',
  'object',
  'table',
  'td',
  'template',
  'th',
]);

const TABLE_ALLOWED_CHILDREN: ReadonlySet<string> = new Set([
  'caption',
  'colgroup',
  'thead',
  'tbody',
  'tfoot',
  'script',
  'style',
  'template',
]);

const TABLE_SECTION_ALLOWED_CHILDREN: ReadonlySet<string> = new Set([
  'tr',
  'script',
  'style',
  'template',
]);

const TABLE_ROW_ALLOWED_CHILDREN: ReadonlySet<string> = new Set([
  'td',
  'th',
  'script',
  'style',
  'template',
]);

const COLGROUP_ALLOWED_CHILDREN: ReadonlySet<string> = new Set(['col', 'template']);

const TABLE_CONTENT_RESET_ELEMENTS: ReadonlySet<string> = new Set([
  'caption',
  'td',
  'th',
  'script',
  'style',
  'template',
]);

export function detectHtml5ParserInvariants(
  ast: TemplateAst,
  filename: string,
  diagnostics: CompilerDiagnostic[]
): void {
  function walkChildren(nodes: TemplateChild[], ctx: WalkContext): void {
    for (const node of nodes) {
      if (node.kind === 'text') {
        if (ctx.tableContainer !== null && /\S/.test(node.value)) {
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `Text inside <${ctx.tableContainer}> is foster-parented outside <table> by the browser HTML5 parser, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: 'Move text content inside a <td>, <th>, or <caption> element.',
          });
        }
        continue;
      }

      if (node.kind === 'if') {
        for (const branch of node.branches) {
          walkChildren(branch.children, ctx);
        }
        continue;
      }

      if (node.kind === 'each') {
        walkChildren(node.children, ctx);
        if (node.elseChildren) {
          walkChildren(node.elseChildren, ctx);
        }
        continue;
      }

      if (node.kind === 'await') {
        if (node.pendingChildren) walkChildren(node.pendingChildren, ctx);
        if (node.thenChildren) walkChildren(node.thenChildren, ctx);
        if (node.catchChildren) walkChildren(node.catchChildren, ctx);
        continue;
      }

      if (node.kind !== 'element') {
        continue;
      }

      // Components, dynamic components, slots, portals, and boundaries mount into separate fragments
      if (
        node.isComponent ||
        node.isDynamicComponent ||
        node.isSlot ||
        node.isBoundary ||
        node.isPortal
      ) {
        walkChildren(node.children, ROOT_CONTEXT);
        if (node.catchBranch) {
          walkChildren(node.catchBranch.children, ROOT_CONTEXT);
        }
        continue;
      }

      const tagLower = node.tag.toLowerCase();

      // SVG / foreign-content elements allow XML-style self-closing tags in HTML5
      if (node.namespace === 'svg') {
        if (ctx.tableContainer !== null) {
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `<${node.tag}> is not allowed directly inside <${ctx.tableContainer}>; the browser HTML5 parser foster-parents it outside <table>, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: 'Place <svg> inside a <td>, <th>, <caption>, or outside <table>.',
          });
        }
        walkChildren(node.children, ROOT_CONTEXT);
        continue;
      }

      // 1. Non-void HTML element written as self-closing (<div />, <span />, etc.)
      if (node.selfClosing && !isVoidElement(tagLower)) {
        diagnostics.push({
          code: 'SEA214',
          severity: 'warning',
          message: `Self-closing non-void HTML element <${node.tag} /> is ignored by the browser HTML5 parser, which can alter DOM nesting and shift $$child/$$sibling traversal indices.`,
          file: filename,
          span: node.span,
          hint: `Use an explicit closing tag: <${node.tag}></${node.tag}>.`,
        });
      }

      // 2. Table structural invariants (implicit <tbody>/<colgroup>/<tr> & foster parenting)
      let warnedTableViolation = false;
      if (ctx.tableContainer === 'table') {
        if (tagLower === 'tr') {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA215',
            severity: 'warning',
            message: `<tr> directly inside <table> without <tbody>, <thead>, or <tfoot> causes the browser HTML5 parser to auto-insert a <tbody> wrapper, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: 'Wrap <tr> rows explicitly inside <tbody>, <thead>, or <tfoot>.',
          });
        } else if (tagLower === 'td' || tagLower === 'th') {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA215',
            severity: 'warning',
            message: `<${node.tag}> directly inside <table> causes the browser HTML5 parser to auto-insert implicit <tbody> and <tr> wrappers, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: `Wrap <${node.tag}> inside <tbody><tr>...</tr></tbody>.`,
          });
        } else if (tagLower === 'col') {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA215',
            severity: 'warning',
            message: `<col> directly inside <table> without <colgroup> causes the browser HTML5 parser to auto-insert a <colgroup> wrapper, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: 'Wrap <col> elements inside <colgroup>.',
          });
        } else if (!TABLE_ALLOWED_CHILDREN.has(tagLower)) {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `<${node.tag}> is not valid directly inside <table>; the browser HTML5 parser foster-parents it outside <table>, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: `Place <${node.tag}> inside <td>, <th>, <caption>, or outside <table>.`,
          });
        }
      } else if (
        ctx.tableContainer === 'thead' ||
        ctx.tableContainer === 'tbody' ||
        ctx.tableContainer === 'tfoot'
      ) {
        if (tagLower === 'td' || tagLower === 'th') {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA215',
            severity: 'warning',
            message: `<${node.tag}> directly inside <${ctx.tableContainer}> without <tr> causes the browser HTML5 parser to auto-insert a <tr> wrapper, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: `Wrap <${node.tag}> inside <tr>.`,
          });
        } else if (!TABLE_SECTION_ALLOWED_CHILDREN.has(tagLower)) {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `<${node.tag}> is not valid directly inside <${ctx.tableContainer}>; the browser HTML5 parser foster-parents it outside <table>, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: `Place <${node.tag}> inside <td> or <th> within a <tr>.`,
          });
        }
      } else if (ctx.tableContainer === 'tr') {
        if (!TABLE_ROW_ALLOWED_CHILDREN.has(tagLower)) {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `<${node.tag}> is not valid directly inside <tr>; the browser HTML5 parser foster-parents it outside <table>, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: `Place <${node.tag}> inside <td> or <th>.`,
          });
        }
      } else if (ctx.tableContainer === 'colgroup') {
        if (!COLGROUP_ALLOWED_CHILDREN.has(tagLower)) {
          warnedTableViolation = true;
          diagnostics.push({
            code: 'SEA217',
            severity: 'warning',
            message: `<${node.tag}> is not valid inside <colgroup>; the browser HTML5 parser implicitly closes <colgroup> or foster-parents it outside <table>, shifting $$child/$$sibling DOM traversal indices.`,
            file: filename,
            span: node.span,
            hint: 'Only <col> or <template> elements are allowed inside <colgroup>.',
          });
        }
      }

      // 3. Block / <p>-closing elements inside <p>
      let nextInsideP = ctx.insideP;
      if (ctx.insideP && P_CLOSING_ELEMENTS.has(tagLower)) {
        diagnostics.push({
          code: 'SEA216',
          severity: 'warning',
          message: `Element <${node.tag}> inside <p> causes the browser HTML5 parser to implicitly close <p> prematurely, splitting the DOM and shifting $$child/$$sibling traversal indices.`,
          file: filename,
          span: node.span,
          hint: `Move <${node.tag}> outside <p> or replace the outer <p> with a container element such as <div>.`,
        });
        nextInsideP = false;
      } else if (P_SCOPE_BOUNDARIES.has(tagLower)) {
        nextInsideP = false;
      }
      if (tagLower === 'p') {
        nextInsideP = true;
      }

      // 4. Adoption-agency / invalid interactive nesting that mutates DOM structure
      if (ctx.insideA && tagLower === 'a') {
        diagnostics.push({
          code: 'SEA218',
          severity: 'warning',
          message: `Nested <a> inside <a> triggers the browser HTML5 parser adoption agency algorithm, closing/splitting anchors and shifting $$child/$$sibling DOM traversal indices.`,
          file: filename,
          span: node.span,
          hint: 'Avoid nesting <a> elements inside each other.',
        });
      }
      if (ctx.insideButton && tagLower === 'button') {
        diagnostics.push({
          code: 'SEA218',
          severity: 'warning',
          message: `Nested <button> inside <button> causes the browser HTML5 parser to implicitly close the outer <button>, shifting $$child/$$sibling DOM traversal indices.`,
          file: filename,
          span: node.span,
          hint: 'Avoid nesting <button> elements inside each other.',
        });
      }
      if (ctx.insideForm && tagLower === 'form') {
        diagnostics.push({
          code: 'SEA218',
          severity: 'warning',
          message: `Nested <form> inside <form> is ignored by the browser HTML5 parser and merges children into the outer <form>, shifting $$child/$$sibling DOM traversal indices.`,
          file: filename,
          span: node.span,
          hint: 'Use a single <form> or separate non-nested <form> elements.',
        });
      }

      // Determine table context for children
      let nextTableContainer: TableContainerKind | null = null;
      if (
        tagLower === 'table' ||
        tagLower === 'thead' ||
        tagLower === 'tbody' ||
        tagLower === 'tfoot' ||
        tagLower === 'colgroup' ||
        tagLower === 'tr'
      ) {
        // If `<tr>` was placed directly inside `<table>` (warned above), still validate its children as `tr`
        nextTableContainer = tagLower;
      } else if (TABLE_CONTENT_RESET_ELEMENTS.has(tagLower) || warnedTableViolation) {
        nextTableContainer = null;
      }

      const nextCtx: WalkContext = {
        tableContainer: nextTableContainer,
        insideP: nextInsideP,
        insideA: tagLower === 'a' ? true : tagLower === 'template' ? false : ctx.insideA,
        insideButton: tagLower === 'button' ? true : tagLower === 'template' ? false : ctx.insideButton,
        insideForm: tagLower === 'form' ? true : tagLower === 'template' ? false : ctx.insideForm,
      };

      walkChildren(node.children, nextCtx);
    }
  }

  walkChildren(ast.children, ROOT_CONTEXT);
}
