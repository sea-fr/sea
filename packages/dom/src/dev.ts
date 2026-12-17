import { SeaError } from '@sea/shared';
import {
  getInheritedDevContext,
  isDevMode,
  recordDevTemplate,
  withDevComponent,
  type SeaDevMeta,
} from './dev-context';

export { isDevMode, recordDevTemplate, withDevComponent, type SeaDevMeta };

function truncateText(text: string, maxLen: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 3)}...`;
}

function describeNonElementNode(node: unknown): string {
  if (node === null) return 'null';
  if (node === undefined) return 'undefined';
  if (typeof node !== 'object') return `${typeof node} (${truncateText(String(node), 40)})`;

  const n = node as { nodeType?: unknown; nodeValue?: unknown; nodeName?: unknown };
  if (n.nodeType === 3) {
    const raw = typeof n.nodeValue === 'string' ? n.nodeValue : '';
    const preview = raw.trim().length === 0 && raw.length > 0 ? '<whitespace>' : truncateText(raw, 40);
    return `Text (${JSON.stringify(preview)})`;
  }
  if (n.nodeType === 8) {
    const raw = typeof n.nodeValue === 'string' ? n.nodeValue : '';
    return `Comment (<!--${truncateText(raw, 40)}-->)`;
  }
  if (n.nodeType === 11) return 'DocumentFragment';
  if (n.nodeType === 9) return 'Document';
  if (typeof n.nodeType === 'number') {
    return `Node(nodeType=${n.nodeType}, ${String(n.nodeName ?? 'unknown')})`;
  }
  const ctorName = (node as { constructor?: { name?: string } }).constructor?.name;
  return ctorName ? `object (${ctorName})` : 'object';
}

function inferTemplateFromNode(node: unknown): string | undefined {
  if (typeof node === 'object' && node !== null && 'parentNode' in node) {
    const parent = (node as { parentNode?: unknown }).parentNode;
    if (
      parent &&
      typeof parent === 'object' &&
      'outerHTML' in parent &&
      typeof (parent as { outerHTML?: unknown }).outerHTML === 'string'
    ) {
      return truncateText((parent as { outerHTML: string }).outerHTML, 140);
    }
  }
  return undefined;
}

export function isElementNode(node: unknown): node is Element {
  return (
    typeof node === 'object' &&
    node !== null &&
    (node as { nodeType?: unknown }).nodeType === 1 &&
    typeof (node as { getAttribute?: unknown }).getAttribute === 'function'
  );
}

export function assertElementTarget(
  node: unknown,
  helperName: 'setAttr' | 'listen' | 'bindValue' | 'setSpread',
  attrName: string,
  devMeta?: SeaDevMeta
): asserts node is Element {
  if (!isDevMode(devMeta)) return;
  if (isElementNode(node)) return;

  const inherited = getInheritedDevContext();
  const component = devMeta?.component || inherited.component || '<unknown component>';
  const rawTemplate =
    devMeta?.template ||
    inherited.template ||
    inferTemplateFromNode(node) ||
    '<unknown template>';
  const template = truncateText(rawTemplate, 140);
  const attribute = devMeta?.attribute || attrName;
  const received = describeNonElementNode(node);

  throw new SeaError(
    'DOM_TARGET',
    `${helperName}() expected an Element node for attribute "${attribute}" in component "${component}" (template: ${JSON.stringify(template)}), but received ${received}. Check for template/DOM node offset mismatches (e.g., directives or whitespace nodes).`
  );
}
