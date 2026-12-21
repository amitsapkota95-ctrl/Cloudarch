import type { StudioNode } from '../types/canvas';

export function getNodeDimensions(node: StudioNode): { width: number; height: number } {
  const styleW = typeof node.style?.width === 'number' ? node.style.width : undefined;
  const styleH = typeof node.style?.height === 'number' ? node.style.height : undefined;

  if (node.data.nodeType === 'group') {
    return {
      width: node.width ?? styleW ?? node.measured?.width ?? 420,
      height: node.height ?? styleH ?? node.measured?.height ?? 260,
    };
  }
  if (node.data.nodeType === 'note') {
    return {
      width: node.width ?? styleW ?? node.measured?.width ?? 224,
      height: node.height ?? styleH ?? node.measured?.height ?? 116,
    };
  }
  return {
    width: node.width ?? styleW ?? node.measured?.width ?? 196,
    height: node.height ?? styleH ?? node.measured?.height ?? 66,
  };
}

export function getAbsolutePosition(
  node: StudioNode,
  nodeById: Map<string, StudioNode>
): { x: number; y: number } {
  let x = node.position.x;
  let y = node.position.y;
  let current = node;
  const visited = new Set<string>([node.id]);

  while (current.parentId && nodeById.has(current.parentId) && !visited.has(current.parentId)) {
    const parent = nodeById.get(current.parentId)!;
    visited.add(parent.id);
    x += parent.position.x;
    y += parent.position.y;
    current = parent;
  }

  return { x, y };
}

export function getNodeDepth(node: StudioNode, nodeById: Map<string, StudioNode>): number {
  let depth = 0;
  let current = node;
  const visited = new Set<string>([node.id]);

  while (current.parentId && nodeById.has(current.parentId) && !visited.has(current.parentId)) {
    visited.add(current.parentId);
    current = nodeById.get(current.parentId)!;
    depth++;
  }
  return depth;
}

export function isDescendantOf(
  candidateId: string,
  potentialAncestorId: string,
  nodeById: Map<string, StudioNode>
): boolean {
  let current = nodeById.get(candidateId);
  const visited = new Set<string>();
  while (current?.parentId && !visited.has(current.parentId)) {
    if (current.parentId === potentialAncestorId) return true;
    visited.add(current.parentId);
    current = nodeById.get(current.parentId);
  }
  return false;
}

/**
 * Ensures parents always precede children (supporting 2, 3, 4+ nested Azure group levels)
 * and assigns deterministic zIndex layering:
 * - groups: depth (0, 1, 2, ...)
 * - edges: 10 (via CSS)
 * - services & notes: 20 + depth
 */
export function sortNodesTopologically(nodes: StudioNode[]): StudioNode[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const depthMap = new Map<string, number>();
  for (const n of nodes) {
    depthMap.set(n.id, getNodeDepth(n, nodeById));
  }

  return [...nodes]
    .sort((a, b) => {
      const aIsGroup = a.data.nodeType === 'group' ? 0 : 1;
      const bIsGroup = b.data.nodeType === 'group' ? 0 : 1;
      if (aIsGroup !== bIsGroup) return aIsGroup - bIsGroup;
      return (depthMap.get(a.id) ?? 0) - (depthMap.get(b.id) ?? 0);
    })
    .map((n) => {
      const depth = depthMap.get(n.id) ?? 0;
      const zIndex = n.data.nodeType === 'group' ? depth : 20 + depth;
      return n.zIndex === zIndex ? n : { ...n, zIndex };
    });
}

/**
 * Finds the deepest nested Group container enclosing a given world-space point,
 * converting the target point into parent-relative coordinates.
 */
export function findDeepestEnclosingGroup(
  worldPoint: { x: number; y: number },
  nodes: StudioNode[],
  excludeNodeId?: string
): { group: StudioNode; groupAbsPos: { x: number; y: number } } | null {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  let best: { group: StudioNode; groupAbsPos: { x: number; y: number }; depth: number } | null =
    null;

  for (const node of nodes) {
    if (node.data.nodeType !== 'group') continue;
    if (excludeNodeId && (node.id === excludeNodeId || isDescendantOf(node.id, excludeNodeId, nodeById))) {
      continue;
    }

    const abs = getAbsolutePosition(node, nodeById);
    const { width, height } = getNodeDimensions(node);

    if (
      worldPoint.x >= abs.x + 6 &&
      worldPoint.x <= abs.x + width - 6 &&
      worldPoint.y >= abs.y + 6 &&
      worldPoint.y <= abs.y + height - 6
    ) {
      const depth = getNodeDepth(node, nodeById);
      if (!best || depth > best.depth) {
        best = { group: node, groupAbsPos: abs, depth };
      }
    }
  }

  return best ? { group: best.group, groupAbsPos: best.groupAbsPos } : null;
}
