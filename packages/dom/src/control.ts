import {
  batch,
  createOwner,
  disposeOwner,
  effect,
  getOwner,
  handleOwnerError,
  onCleanup,
  runWithOwner,
  signal,
  untrack,
  type Owner,
  type Signal,
} from '@sea/reactivity';
import {
  collectMarkerPairs,
  findMatchingOpenMarker,
  isHydrateHandle,
  isHydrating,
  withHydrationScope,
} from './hydration';
import { moveRangeBefore, removeInclusiveRange, removeRange } from './template';
import {
  attachTransitionOwner,
  captureFlipRects,
  hasBlockOutros,
  playFlipAnimations,
  runBlockOutros,
} from './transitions';

export function ifBlock(
  anchor: Node,
  getBranchIndex: () => number,
  branchFns: Array<() => Node>
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }

  const parentOwner = getOwner();
  let activeIndex = -1;
  let activeOwner: Owner | null = null;
  let outroRange: { start: Comment; end: Comment; owner: Owner } | null = null;
  let isInitialHydrate = matchedStart !== null;

  const disposeActiveImmediate = (): void => {
    if (outroRange) {
      disposeOwner(outroRange.owner);
      removeInclusiveRange(outroRange.start, outroRange.end);
      outroRange = null;
    }
    if (activeOwner) {
      const toDispose = activeOwner;
      activeOwner = null;
      disposeOwner(toDispose);
    }
    removeRange(start, anchor);
  };

  const retireActiveBranch = (): void => {
    if (!activeOwner) {
      removeRange(start, anchor);
      return;
    }
    const prevOwner = activeOwner;
    activeOwner = null;

    if (!hasBlockOutros(prevOwner)) {
      disposeOwner(prevOwner);
      removeRange(start, anchor);
      return;
    }

    // Move exiting nodes into a dedicated outro sub-range so incoming branch renders cleanly
    if (outroRange) {
      disposeOwner(outroRange.owner);
      removeInclusiveRange(outroRange.start, outroRange.end);
      outroRange = null;
    }
    const outStart = document.createComment('');
    const outEnd = document.createComment('');
    const parent = start.parentNode;
    if (parent) {
      parent.insertBefore(outStart, start.nextSibling);
      parent.insertBefore(outEnd, anchor);
    }
    const currentRange = { start: outStart, end: outEnd, owner: prevOwner };
    outroRange = currentRange;

    void runBlockOutros(prevOwner).then(() => {
      disposeOwner(prevOwner);
      removeInclusiveRange(outStart, outEnd);
      if (outroRange === currentRange) {
        outroRange = null;
      }
    });
  };

  onCleanup(disposeActiveImmediate);

  effect(() => {
    const nextIndex = getBranchIndex();
    if (!isInitialHydrate && nextIndex === activeIndex) return;

    untrack(() => {
      if (isInitialHydrate) {
        isInitialHydrate = false;
        activeIndex = nextIndex;
        if (nextIndex >= 0 && nextIndex < branchFns.length) {
          const fn = branchFns[nextIndex];
          if (fn) {
            const branchOwner = createOwner(parentOwner, false);
            attachTransitionOwner(parentOwner, branchOwner);
            activeOwner = branchOwner;
            const node = withHydrationScope(start, anchor, () => runWithOwner(branchOwner, fn));
            if (!isHydrateHandle(node)) {
              removeRange(start, anchor);
              anchor.parentNode?.insertBefore(node, anchor);
            }
          }
        } else {
          removeRange(start, anchor);
        }
        return;
      }

      retireActiveBranch();
      activeIndex = nextIndex;
      if (nextIndex >= 0 && nextIndex < branchFns.length) {
        const fn = branchFns[nextIndex];
        if (fn) {
          const branchOwner = createOwner(parentOwner, false);
          attachTransitionOwner(parentOwner, branchOwner);
          activeOwner = branchOwner;
          const node = runWithOwner(branchOwner, fn);
          anchor.parentNode?.insertBefore(node, anchor);
        }
      }
    });
  });
}

interface KeyedItemRecord<T> {
  key: unknown;
  itemSig: Signal<T>;
  indexSig: Signal<number>;
  start: Comment;
  end: Comment;
  owner: Owner;
}

/**
 * Computes indices of the Longest Increasing Subsequence of `arr` (ignoring entries `<= 0`).
 * Returns a Set of positions in `arr` that belong to the LIS and therefore do not need DOM moves.
 */
function computeLisIndices(arr: number[]): Set<number> {
  const n = arr.length;
  const p = new Int32Array(n);
  const result: number[] = [];

  for (let i = 0; i < n; i++) {
    const val = arr[i]!;
    if (val <= 0) continue;

    if (result.length === 0 || arr[result[result.length - 1]!]! < val) {
      p[i] = result.length > 0 ? result[result.length - 1]! : -1;
      result.push(i);
      continue;
    }

    let lo = 0;
    let hi = result.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[result[mid]!]! < val) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    if (val < arr[result[lo]!]!) {
      if (lo > 0) p[i] = result[lo - 1]!;
      else p[i] = -1;
      result[lo] = i;
    }
  }

  let u = result.length;
  let v = u > 0 ? result[u - 1]! : -1;
  const out = new Set<number>();
  while (u-- > 0 && v !== -1) {
    out.add(v);
    v = p[v]!;
  }
  return out;
}

export function eachBlock<T>(
  anchor: Node,
  getList: () => Iterable<T> | null | undefined,
  getKey: ((item: T, index: number) => unknown) | null,
  renderItem: (item: Signal<T>, index: Signal<number>) => Node,
  renderElse?: (() => Node) | null
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const listStart = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(listStart, anchor);
  }

  const parentOwner = getOwner();
  let currentItems: KeyedItemRecord<T>[] = [];
  let elseOwner: Owner | null = null;
  let isInitialHydrate = matchedStart !== null;
  const exitingRanges = new Set<{ start: Comment; end: Comment; owner: Owner }>();

  const disposeElse = (): void => {
    if (elseOwner) {
      const toDispose = elseOwner;
      elseOwner = null;
      disposeOwner(toDispose);
    }
    if (currentItems.length === 0 && exitingRanges.size === 0) {
      removeRange(listStart, anchor);
    }
  };

  const disposeAllItems = (immediate = false): void => {
    for (const ex of exitingRanges) {
      disposeOwner(ex.owner);
      removeInclusiveRange(ex.start, ex.end);
    }
    exitingRanges.clear();

    if (immediate) {
      for (let i = 0; i < currentItems.length; i++) {
        disposeOwner(currentItems[i]!.owner);
      }
      currentItems = [];
      removeRange(listStart, anchor);
      return;
    }

    const prev = currentItems;
    currentItems = [];
    for (let i = 0; i < prev.length; i++) {
      removeItem(prev[i]!);
    }
  };

  const mountItem = (item: T, index: number, key: unknown, refNode: Node): KeyedItemRecord<T> => {
    const itemSig = signal(item);
    const indexSig = signal(index);
    const itemOwner = createOwner(parentOwner, false);
    attachTransitionOwner(parentOwner, itemOwner);
    const start = document.createComment('');
    const end = document.createComment('');
    const frag = runWithOwner(itemOwner, () => renderItem(itemSig, indexSig));
    const parent = refNode.parentNode;
    if (parent) {
      parent.insertBefore(start, refNode);
      parent.insertBefore(frag, refNode);
      parent.insertBefore(end, refNode);
    }
    return { key, itemSig, indexSig, start, end, owner: itemOwner };
  };

  const removeItem = (rec: KeyedItemRecord<T>): void => {
    if (!hasBlockOutros(rec.owner)) {
      disposeOwner(rec.owner);
      removeInclusiveRange(rec.start, rec.end);
      return;
    }
    const ex = { start: rec.start, end: rec.end, owner: rec.owner };
    exitingRanges.add(ex);
    void runBlockOutros(rec.owner).then(() => {
      exitingRanges.delete(ex);
      disposeOwner(rec.owner);
      removeInclusiveRange(rec.start, rec.end);
    });
  };

  onCleanup(() => {
    disposeElse();
    disposeAllItems(true);
  });

  effect(() => {
    const rawList = getList();
    const nextList = rawList ? (Array.isArray(rawList) ? rawList : Array.from(rawList)) : [];

    untrack(() => {
      const nextLen = nextList.length;

      // Compute keys (if unkeyed, reconcile by index)
      const nextKeys: unknown[] = new Array(nextLen);
      if (getKey) {
        for (let i = 0; i < nextLen; i++) {
          nextKeys[i] = getKey(nextList[i]!, i);
        }
      } else {
        for (let i = 0; i < nextLen; i++) {
          nextKeys[i] = i;
        }
      }

      if (isInitialHydrate) {
        isInitialHydrate = false;
        if (nextLen === 0) {
          if (renderElse) {
            elseOwner = createOwner(parentOwner, false);
            const elseFrag = withHydrationScope(listStart, anchor, () =>
              runWithOwner(elseOwner!, renderElse)
            );
            if (!isHydrateHandle(elseFrag)) {
              removeRange(listStart, anchor);
              anchor.parentNode?.insertBefore(elseFrag, anchor);
            }
          } else {
            removeRange(listStart, anchor);
          }
          return;
        }

        const pairs = collectMarkerPairs(listStart, anchor);
        if (pairs.length === nextLen) {
          const mounted: KeyedItemRecord<T>[] = new Array(nextLen);
          for (let i = 0; i < nextLen; i++) {
            const [itemStart, itemEnd] = pairs[i]!;
            const itemSig = signal(nextList[i]!);
            const indexSig = signal(i);
            const itemOwner = createOwner(parentOwner, false);
            attachTransitionOwner(parentOwner, itemOwner);
            const frag = withHydrationScope(itemStart, itemEnd, () =>
              runWithOwner(itemOwner, () => renderItem(itemSig, indexSig))
            );
            if (!isHydrateHandle(frag)) {
              removeRange(itemStart, itemEnd);
              itemEnd.parentNode?.insertBefore(frag, itemEnd);
            }
            mounted[i] = {
              key: nextKeys[i],
              itemSig,
              indexSig,
              start: itemStart,
              end: itemEnd,
              owner: itemOwner,
            };
          }
          currentItems = mounted;
          return;
        }
        // Mismatched item count fallback: wipe SSR items and mount fresh
        removeRange(listStart, anchor);
      }

      // Empty list -> clear items and show `:else` if provided
      if (nextLen === 0) {
        if (currentItems.length > 0) {
          disposeAllItems();
        }
        if (renderElse && !elseOwner) {
          elseOwner = createOwner(parentOwner, false);
          const elseFrag = runWithOwner(elseOwner, renderElse);
          anchor.parentNode?.insertBefore(elseFrag, anchor);
        }
        return;
      }

      // Non-empty list -> tear down `:else` branch if active
      if (elseOwner) {
        disposeElse();
      }

      const oldLen = currentItems.length;
      if (oldLen === 0) {
        const mounted: KeyedItemRecord<T>[] = new Array(nextLen);
        for (let i = 0; i < nextLen; i++) {
          mounted[i] = mountItem(nextList[i]!, i, nextKeys[i], anchor);
        }
        currentItems = mounted;
        return;
      }

      const beforeRects = captureFlipRects(currentItems.map((it) => it.owner));

      batch(() => {
        let start = 0;
        let oldEnd = oldLen - 1;
        let newEnd = nextLen - 1;

        // 1. Common prefix
        while (start <= oldEnd && start <= newEnd) {
          const oldRec = currentItems[start]!;
          if (!Object.is(oldRec.key, nextKeys[start])) break;
          oldRec.itemSig.set(nextList[start]!);
          oldRec.indexSig.set(start);
          start++;
        }

        // 2. Common suffix
        while (oldEnd >= start && newEnd >= start) {
          const oldRec = currentItems[oldEnd]!;
          if (!Object.is(oldRec.key, nextKeys[newEnd])) break;
          oldRec.itemSig.set(nextList[newEnd]!);
          oldRec.indexSig.set(newEnd);
          oldEnd--;
          newEnd--;
        }

        const result: KeyedItemRecord<T>[] = new Array(nextLen);
        for (let i = 0; i < start; i++) {
          result[i] = currentItems[i]!;
        }
        for (let i = newEnd + 1; i < nextLen; i++) {
          result[i] = currentItems[oldLen - (nextLen - i)]!;
        }

        // 3. Pure insertion in the middle/end
        if (start > oldEnd) {
          const refNode = newEnd + 1 < nextLen ? result[newEnd + 1]!.start : anchor;
          for (let i = start; i <= newEnd; i++) {
            result[i] = mountItem(nextList[i]!, i, nextKeys[i], refNode);
          }
          currentItems = result;
          return;
        }

        // 4. Pure removal in the middle
        if (start > newEnd) {
          for (let i = start; i <= oldEnd; i++) {
            removeItem(currentItems[i]!);
          }
          currentItems = result;
          return;
        }

        // 5. General middle diff with LIS move minimization
        const keyToNewIndex = new Map<unknown, number>();
        for (let i = start; i <= newEnd; i++) {
          keyToNewIndex.set(nextKeys[i], i);
        }

        const toPatchCount = newEnd - start + 1;
        const newIndexToOldIndex = new Int32Array(toPatchCount);
        const reusedByNewIndex = new Array<KeyedItemRecord<T> | undefined>(toPatchCount);

        for (let i = start; i <= oldEnd; i++) {
          const oldRec = currentItems[i]!;
          const newIdx = keyToNewIndex.get(oldRec.key);
          if (newIdx === undefined) {
            removeItem(oldRec);
          } else {
            const relIdx = newIdx - start;
            newIndexToOldIndex[relIdx] = i + 1;
            oldRec.itemSig.set(nextList[newIdx]!);
            oldRec.indexSig.set(newIdx);
            reusedByNewIndex[relIdx] = oldRec;
            keyToNewIndex.delete(oldRec.key);
          }
        }

        const lisSet = computeLisIndices(newIndexToOldIndex as unknown as number[]);
        const parent = anchor.parentNode;

        for (let i = toPatchCount - 1; i >= 0; i--) {
          const nextIdx = start + i;
          const refNode = nextIdx + 1 < nextLen ? result[nextIdx + 1]!.start : anchor;
          if (newIndexToOldIndex[i] === 0) {
            result[nextIdx] = mountItem(nextList[nextIdx]!, nextIdx, nextKeys[nextIdx], refNode);
          } else {
            const rec = reusedByNewIndex[i]!;
            result[nextIdx] = rec;
            if (!lisSet.has(i) && parent) {
              moveRangeBefore(rec.start, rec.end, refNode, parent);
            }
          }
        }

        currentItems = result;
      });

      playFlipAnimations(beforeRects);
    });
  });
}

export interface AwaitBlockCallbacks<T> {
  readonly pending?: () => Node;
  readonly then?: (value: T) => Node;
  readonly catch?: (err: unknown) => Node;
}

function isPromiseLike<T>(val: unknown): val is PromiseLike<T> {
  return (
    val !== null &&
    (typeof val === 'object' || typeof val === 'function') &&
    typeof (val as { then?: unknown }).then === 'function'
  );
}

export function awaitBlock<T>(
  anchor: Node,
  getPromise: () => T | PromiseLike<T>,
  callbacks: AwaitBlockCallbacks<T>
): void {
  const matchedStart = isHydrating() ? findMatchingOpenMarker(anchor) : null;
  const start = matchedStart ?? document.createComment('');
  if (!matchedStart) {
    anchor.parentNode?.insertBefore(start, anchor);
  }

  const parentOwner = getOwner();
  let activeOwner: Owner | null = null;
  let outroRange: { start: Comment; end: Comment; owner: Owner } | null = null;
  let requestToken = 0;
  let disposed = false;
  let initialHydrateStart = matchedStart;

  const disposeBranchImmediate = (): void => {
    if (outroRange) {
      disposeOwner(outroRange.owner);
      removeInclusiveRange(outroRange.start, outroRange.end);
      outroRange = null;
    }
    if (activeOwner) {
      const toDispose = activeOwner;
      activeOwner = null;
      disposeOwner(toDispose);
    }
    removeRange(start, anchor);
  };

  const renderBranch = (renderFn?: () => Node): void => {
    if (disposed) return;

    const prevOwner = activeOwner;
    activeOwner = null;

    const hydrateMarker = initialHydrateStart;
    initialHydrateStart = null;
    const isSyncHydrate =
      hydrateMarker !== null &&
      !(hydrateMarker as Comment).data.startsWith('sea-defer:');

    if (prevOwner) {
      if (hasBlockOutros(prevOwner)) {
        if (outroRange) {
          disposeOwner(outroRange.owner);
          removeInclusiveRange(outroRange.start, outroRange.end);
          outroRange = null;
        }
        const outStart = document.createComment('');
        const outEnd = document.createComment('');
        const parent = start.parentNode;
        if (parent) {
          parent.insertBefore(outStart, start.nextSibling);
          parent.insertBefore(outEnd, anchor);
        }
        const currentRange = { start: outStart, end: outEnd, owner: prevOwner };
        outroRange = currentRange;
        void runBlockOutros(prevOwner).then(() => {
          disposeOwner(prevOwner);
          removeInclusiveRange(outStart, outEnd);
          if (outroRange === currentRange) outroRange = null;
        });
      } else {
        disposeOwner(prevOwner);
        removeRange(start, anchor);
      }
    } else if (!isSyncHydrate && !hydrateMarker) {
      removeRange(start, anchor);
    }

    if (!renderFn) {
      if (hydrateMarker) removeRange(start, anchor);
      return;
    }

    const branchOwner = createOwner(parentOwner, false);
    attachTransitionOwner(parentOwner, branchOwner);
    activeOwner = branchOwner;

    if (hydrateMarker) {
      const node = withHydrationScope(start, anchor, () => runWithOwner(branchOwner, renderFn));
      if (!isHydrateHandle(node)) {
        removeRange(start, anchor);
        anchor.parentNode?.insertBefore(node, anchor);
      }
      return;
    }

    const node = runWithOwner(branchOwner, renderFn);
    anchor.parentNode?.insertBefore(node, anchor);
  };

  onCleanup(() => {
    disposed = true;
    requestToken++;
    disposeBranchImmediate();
  });

  effect(() => {
    const val = getPromise();
    const token = ++requestToken;

    untrack(() => {
      if (!isPromiseLike<T>(val)) {
        renderBranch(callbacks.then ? () => callbacks.then!(val) : undefined);
        return;
      }

      renderBranch(callbacks.pending);

      Promise.resolve(val).then(
        (resolved) => {
          if (disposed || token !== requestToken) return;
          renderBranch(callbacks.then ? () => callbacks.then!(resolved) : undefined);
        },
        (err) => {
          if (disposed || token !== requestToken) return;
          if (callbacks.catch) {
            renderBranch(() => callbacks.catch!(err));
          } else {
            renderBranch(undefined);
            handleOwnerError(parentOwner, err);
          }
        }
      );
    });
  });
}
