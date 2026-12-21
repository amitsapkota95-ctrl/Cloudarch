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
 * - edges: 10 (via CSS, elevated to 25 when selected)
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
 * Finds the deepest nested Group container enclosing a given world-space point.
 * - Excludes the dragged node and all its descendants (prevents cycles).
 * - If draggedGroupDims is provided (dragging a group), rejects target groups smaller than the dragged group.
 * - Tie-breaks overlapping equal-depth groups by smallest area.
 */
export function findDeepestEnclosingGroup(
  worldPoint: { x: number; y: number },
  nodes: StudioNode[],
  excludeNodeId?: string,
  draggedGroupDims?: { width: number; height: number }
): { group: StudioNode; groupAbsPos: { x: number; y: number } } | null {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const draggedArea = draggedGroupDims ? draggedGroupDims.width * draggedGroupDims.height : 0;

  let best: {
    group: StudioNode;
    groupAbsPos: { x: number; y: number };
    depth: number;
    area: number;
  } | null = null;

  for (const node of nodes) {
    if (node.data.nodeType !== 'group') continue;
    if (
      excludeNodeId &&
      (node.id === excludeNodeId || isDescendantOf(node.id, excludeNodeId, nodeById))
    ) {
      continue;
    }

    const abs = getAbsolutePosition(node, nodeById);
    const { width, height } = getNodeDimensions(node);
    const area = width * height;

    // Prevent a large container (e.g., Resource Group) from accidentally nesting inside a smaller one (e.g., Subnet)
    if (draggedArea > 0 && area <= draggedArea * 1.05) {
      continue;
    }

    if (
      worldPoint.x >= abs.x + 6 &&
      worldPoint.x <= abs.x + width - 6 &&
      worldPoint.y >= abs.y + 6 &&
      worldPoint.y <= abs.y + height - 6
    ) {
      const depth = getNodeDepth(node, nodeById);
      if (
        !best ||
        depth > best.depth ||
        (depth === best.depth && area < best.area)
      ) {
        best = { group: node, groupAbsPos: abs, depth, area };
      }
    }
  }

  return best ? { group: best.group, groupAbsPos: best.groupAbsPos } : null;
}

/**
 * Computes lossless parent-relative (or world-space) coordinates when reparenting or detaching a node,
 * so the node stays at the exact same visual position on screen.
 */
export function computeReparentedPosition(
  nodes: StudioNode[],
  nodeId: string,
  nextParentId: string | undefined
): { x: number; y: number } | null {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const target = nodeById.get(nodeId);
  if (!target) return null;

  const currentAbs = getAbsolutePosition(target, nodeById);
  if (!nextParentId) {
    return { x: Math.round(currentAbs.x), y: Math.round(currentAbs.y) };
  }

  const nextParent = nodeById.get(nextParentId);
  if (!nextParent) {
    return { x: Math.round(currentAbs.x), y: Math.round(currentAbs.y) };
  }

  const parentAbs = getAbsolutePosition(nextParent, nodeById);
  const parentDims = getNodeDimensions(nextParent);
  const relX = Math.round(currentAbs.x - parentAbs.x);
  const relY = Math.round(currentAbs.y - parentAbs.y);

  // If the node was visually outside the chosen inspector target group, place it cleanly inside its interior
  const isInside =
    relX >= 8 &&
    relY >= 40 &&
    relX <= parentDims.width - 40 &&
    relY <= parentDims.height - 30;

  return isInside ? { x: relX, y: relY } : { x: 32, y: 60 };
}
