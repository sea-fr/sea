import { effect } from '@sea/reactivity';
import { recordDevTemplate } from './dev-context';
import {
  claimHydratedText,
  createHydrateHandle,
  findMatchingOpenMarker,
  getHydrationScope,
  isHydrating,
} from './hydration';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LEADING_TAG_RE = /^<([a-zA-Z0-9:-]+)/;

export function template(
  html: string,
  isSvg = false,
  devComponent?: string
): () => DocumentFragment {
  let tmpl: HTMLTemplateElement | null = null;
  let svgTemplate: SVGSVGElement | null = null;

  return () => {
    recordDevTemplate(html, devComponent);
    const hydrateScope = getHydrationScope();
    if (hydrateScope) {
      const first = hydrateScope.start.nextSibling;
      if (first && first !== hydrateScope.end) {
        const tagMatch = LEADING_TAG_RE.exec(html);
        if (
          !tagMatch ||
          (first.nodeType === 1 &&
            (first as Element).tagName.toLowerCase() === tagMatch[1]!.toLowerCase())
        ) {
          return createHydrateHandle(
            hydrateScope.start,
            hydrateScope.end
          ) as unknown as DocumentFragment;
        }
      }
      // Hydration mismatch fallback: clear mismatched nodes and clone fresh DOM
      removeRange(hydrateScope.start, hydrateScope.end);
    }

    if (isSvg) {
      if (!svgTemplate) {
        svgTemplate = document.createElementNS(SVG_NS, 'svg');
        svgTemplate.innerHTML = html;
      }
      const frag = document.createDocumentFragment();
      const children = svgTemplate.childNodes;
      for (let i = 0; i < children.length; i++) {
        frag.appendChild(children[i]!.cloneNode(true));
      }
      return frag;
    }

    if (!tmpl) {
      tmpl = document.createElement('template');
      tmpl.innerHTML = html;
    }
    return document.importNode(tmpl.content, true);
  };
}

export function insertText(anchor: Node): Text {
  if (isHydrating()) {
    return claimHydratedText(anchor);
  }
  const textNode = document.createTextNode('');
  anchor.parentNode?.insertBefore(textNode, anchor);
  return textNode;
}

export function setText(node: Text, value: unknown): void {
  const next = value === null || value === undefined ? '' : String(value);
  if (node.nodeValue !== next) {
    node.nodeValue = next;
  }
}

export function removeRange(start: Node, end: Node): void {
  const parent = end.parentNode;
  if (!parent) return;
  let curr = start.nextSibling;
  while (curr && curr !== end) {
    const next = curr.nextSibling;
    parent.removeChild(curr);
    curr = next;
  }
}

export function moveRangeBefore(start: Node, end: Node, refNode: Node | null, parent: Node): void {
  let curr: Node | null = start;
  while (curr) {
    const next: Node | null = curr.nextSibling;
    parent.insertBefore(curr, refNode);
    if (curr === end) break;
    curr = next;
  }
}

export function removeInclusiveRange(start: Node, end: Node): void {
  const parent = start.parentNode;
  if (!parent) return;
  let curr: Node | null = start;
  while (curr) {
    const next: Node | null = curr.nextSibling;
    parent.removeChild(curr);
    if (curr === end) break;
    curr = next;
  }
}

export function rawHtml(anchor: Node, getHtml: () => unknown): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }
  let skipFirst = matchedStart !== null && matchedStart.nextSibling !== anchor;

  effect(() => {
    const rawVal = getHtml();
    if (skipFirst) {
      skipFirst = false;
      return;
    }
    const html = rawVal === null || rawVal === undefined ? '' : String(rawVal);
    removeRange(start, anchor);
    if (html) {
      const tmpl = document.createElement('template');
      tmpl.innerHTML = html;
      anchor.parentNode?.insertBefore(document.importNode(tmpl.content, true), anchor);
    }
  });
}
