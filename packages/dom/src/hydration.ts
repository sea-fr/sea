export const HYDRATE_NODE = Symbol('sea.hydrate');

export interface HydrationHandle {
  readonly [HYDRATE_NODE]: true;
  readonly start: Node;
  readonly end: Node;
  readonly firstChild: Node | null;
}

export interface HydrationScope {
  start: Node;
  end: Node;
}

const hydrationStack: HydrationScope[] = [];

export function getHydrationScope(): HydrationScope | null {
  return hydrationStack.length > 0 ? hydrationStack[hydrationStack.length - 1]! : null;
}

export function isHydrating(): boolean {
  return hydrationStack.length > 0;
}

export function withHydrationScope<T>(start: Node, end: Node, fn: () => T): T {
  hydrationStack.push({ start, end });
  try {
    return fn();
  } finally {
    hydrationStack.pop();
  }
}

export function isHydrateHandle(node: unknown): node is HydrationHandle {
  return typeof node === 'object' && node !== null && HYDRATE_NODE in node;
}

export function createHydrateHandle(start: Node, end: Node): HydrationHandle {
  return {
    [HYDRATE_NODE]: true,
    start,
    end,
    get firstChild(): Node | null {
      return start.nextSibling === end ? null : start.nextSibling;
    },
  };
}

export function isOpenMarker(node: Node | null): boolean {
  if (!node || node.nodeType !== 8) return false;
  const data = (node as Comment).data;
  return (
    data === '[' ||
    data === '[!b' ||
    data.startsWith('sea-defer:') ||
    data.startsWith('sea-defer-done:') ||
    data.startsWith('sea-boundary:')
  );
}

export function isCloseMarker(node: Node | null): boolean {
  if (!node || node.nodeType !== 8) return false;
  const data = (node as Comment).data;
  return (
    data === ']' ||
    data.startsWith('/sea-defer:') ||
    data.startsWith('/sea-defer-done:') ||
    data.startsWith('/sea-boundary:')
  );
}

export function findMatchingCloseMarker(openComment: Node): Comment | null {
  let curr = openComment.nextSibling;
  let depth = 1;
  while (curr) {
    if (isOpenMarker(curr)) {
      depth++;
    } else if (isCloseMarker(curr)) {
      depth--;
      if (depth === 0) return curr as Comment;
    }
    curr = curr.nextSibling;
  }
  return null;
}

export function findMatchingOpenMarker(closeComment: Node): Comment | null {
  let curr = closeComment.previousSibling;
  let depth = 1;
  while (curr) {
    if (isCloseMarker(curr)) {
      depth++;
    } else if (isOpenMarker(curr)) {
      depth--;
      if (depth === 0) return curr as Comment;
    }
    curr = curr.previousSibling;
  }
  return null;
}

export function collectMarkerPairs(
  listStart: Node,
  listEnd: Node
): Array<[Comment, Comment]> {
  const pairs: Array<[Comment, Comment]> = [];
  let curr = listStart.nextSibling;
  while (curr && curr !== listEnd) {
    if (isOpenMarker(curr)) {
      const open = curr as Comment;
      const close = findMatchingCloseMarker(open);
      if (!close) break;
      pairs.push([open, close]);
      curr = close.nextSibling;
    } else {
      curr = curr.nextSibling;
    }
  }
  return pairs;
}

export function child(parent: Node | HydrationHandle | null): Node | null {
  if (!parent) return null;
  const first = isHydrateHandle(parent) ? parent.firstChild : parent.firstChild;
  if (hydrationStack.length > 0 && isOpenMarker(first)) {
    return findMatchingCloseMarker(first!);
  }
  return first;
}

export function sibling(node: Node | null): Node | null {
  if (!node) return null;
  const next = node.nextSibling;
  if (hydrationStack.length > 0 && isOpenMarker(next)) {
    return findMatchingCloseMarker(next!);
  }
  return next;
}

export function claimHydratedText(anchor: Node): Text {
  const open = findMatchingOpenMarker(anchor);
  if (open) {
    const first = open.nextSibling;
    if (first && first !== anchor && first.nodeType === 3) {
      // Remove any extra split text nodes if present so nodeValue controls the full slot
      let extra = first.nextSibling;
      while (extra && extra !== anchor && extra.nodeType === 3) {
        const nextExtra = extra.nextSibling;
        extra.parentNode?.removeChild(extra);
        extra = nextExtra;
      }
      return first as Text;
    }
  }
  const textNode = document.createTextNode('');
  anchor.parentNode?.insertBefore(textNode, anchor);
  return textNode;
}
