import type { DevToolsGraphEdge, DevToolsGraphNode } from './types';

export interface LayoutPosition {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rank: number;
}

export interface LayoutedNode extends DevToolsGraphNode {
  readonly layout: LayoutPosition;
}

export interface LayoutedEdge extends DevToolsGraphEdge {
  readonly path: string;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
}

export interface DagLayoutResult {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly LayoutedNode[];
  readonly edges: readonly LayoutedEdge[];
}

export interface LayoutOptions {
  nodeWidth?: number;
  nodeHeight?: number;
  rankSpacing?: number;
  nodeSpacing?: number;
  padding?: number;
}

export function computeDagLayout(
  nodes: readonly DevToolsGraphNode[],
  edges: readonly DevToolsGraphEdge[],
  options: LayoutOptions = {}
): DagLayoutResult {
  const nodeWidth = options.nodeWidth ?? 170;
  const nodeHeight = options.nodeHeight ?? 76;
  const rankSpacing = options.rankSpacing ?? 80;
  const nodeSpacing = options.nodeSpacing ?? 30;
  const padding = options.padding ?? 40;

  if (nodes.length === 0) {
    return { width: 300, height: 200, nodes: [], edges: [] };
  }

  const nodeMap = new Map<number, DevToolsGraphNode>();
  for (const n of nodes) nodeMap.set(n.id, n);

  // Determine ranks:
  // rank 0: pure signals (no dependencies)
  // rank 1..N: computeds based on dependency max rank + 1
  // rank max: effects
  const ranks = new Map<number, number>();
  const visitState = new Map<number, 1 | 2>();

  const computeRank = (id: number): number => {
    if (ranks.has(id)) return ranks.get(id)!;
    const state = visitState.get(id);
    if (state === 1) return 0; // prevent cycle crash
    if (state === 2) return ranks.get(id) ?? 0;
    visitState.set(id, 1);

    const node = nodeMap.get(id);
    if (!node || node.dependencies.length === 0) {
      visitState.set(id, 2);
      ranks.set(id, 0);
      return 0;
    }

    let maxDepRank = 0;
    for (const depId of node.dependencies) {
      const r = computeRank(depId);
      if (r > maxDepRank) maxDepRank = r;
    }

    const r = node.kind === 'effect' ? Math.max(maxDepRank + 1, 2) : maxDepRank + 1;
    visitState.set(id, 2);
    ranks.set(id, r);
    return r;
  };

  for (const n of nodes) {
    computeRank(n.id);
  }

  // Group nodes by rank
  const rankGroups = new Map<number, number[]>();
  let maxRank = 0;
  for (const [id, r] of ranks.entries()) {
    if (r > maxRank) maxRank = r;
    const group = rankGroups.get(r) ?? [];
    group.push(id);
    rankGroups.set(r, group);
  }

  let maxRowHeight = 0;
  for (const group of rankGroups.values()) {
    const colHeight = group.length * nodeHeight + (group.length - 1) * nodeSpacing;
    if (colHeight > maxRowHeight) maxRowHeight = colHeight;
  }

  const positions = new Map<number, LayoutPosition>();
  const totalWidth = padding * 2 + (maxRank + 1) * nodeWidth + maxRank * rankSpacing;
  const totalHeight = Math.max(400, padding * 2 + maxRowHeight);

  for (let r = 0; r <= maxRank; r++) {
    const group = rankGroups.get(r) ?? [];
    const colHeight = group.length * nodeHeight + (group.length - 1) * nodeSpacing;
    const startY = padding + (maxRowHeight - colHeight) / 2;
    const x = padding + r * (nodeWidth + rankSpacing);

    for (let i = 0; i < group.length; i++) {
      const id = group[i]!;
      const y = startY + i * (nodeHeight + nodeSpacing);
      positions.set(id, {
        x,
        y,
        width: nodeWidth,
        height: nodeHeight,
        rank: r,
      });
    }
  }

  const layoutedNodes: LayoutedNode[] = nodes.map((n) => {
    const layout = positions.get(n.id) ?? {
      x: padding,
      y: padding,
      width: nodeWidth,
      height: nodeHeight,
      rank: 0,
    };
    return { ...n, layout };
  });

  const layoutedEdges: LayoutedEdge[] = [];
  for (const e of edges) {
    const srcPos = positions.get(e.source);
    const tgtPos = positions.get(e.target);
    if (!srcPos || !tgtPos) continue;

    const startX = srcPos.x + srcPos.width;
    const startY = srcPos.y + srcPos.height / 2;
    const endX = tgtPos.x;
    const endY = tgtPos.y + tgtPos.height / 2;

    const dx = Math.max(30, (endX - startX) * 0.45);
    const path = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;

    layoutedEdges.push({
      ...e,
      path,
      startX,
      startY,
      endX,
      endY,
    });
  }

  return {
    width: totalWidth,
    height: totalHeight,
    nodes: layoutedNodes,
    edges: layoutedEdges,
  };
}
