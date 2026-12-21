import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { StudioEdge, StudioNode } from '../types/canvas';
import { getAbsolutePosition, getNodeDimensions, isDescendantOf } from './geometry';

let elkPromise: Promise<
  InstanceType<(typeof import('elkjs/lib/elk.bundled.js'))['default']>
> | null = null;

async function getElk() {
  if (!elkPromise) {
    elkPromise = import('elkjs/lib/elk.bundled.js').then((mod) => new mod.default());
  }
  return elkPromise;
}

export type LayoutDirection = 'RIGHT' | 'DOWN';

/**
 * Assigns clean directional perimeter handles (right->left, bottom->top, etc.)
 * based on post-layout absolute node centers so synced and auto-laid-out arrows
 * flow cleanly without U-turns. Preserves explicitly-placed handles on manual edges.
 */
export function assignOptimalEdgeHandles(
  nodes: StudioNode[],
  edges: StudioEdge[]
): StudioEdge[] {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const centers = new Map<string, { cx: number; cy: number }>();

  for (const n of nodes) {
    const abs = getAbsolutePosition(n, nodeById);
    const dims = getNodeDimensions(n);
    centers.set(n.id, {
      cx: abs.x + dims.width / 2,
      cy: abs.y + dims.height / 2,
    });
  }

  return edges.map((edge) => {
    const isAzureSync = edge.data?.sourceKind === 'azure_sync';
    const hasCustomHandles = Boolean(edge.sourceHandle && edge.targetHandle);
    if (!isAzureSync && hasCustomHandles) return edge;

    const s = centers.get(edge.source);
    const t = centers.get(edge.target);
    if (!s || !t) return edge;

    const dx = t.cx - s.cx;
    const dy = t.cy - s.cy;

    let sourceHandle: string;
    let targetHandle: string;
    if (Math.abs(dx) >= Math.abs(dy) * 0.75) {
      sourceHandle = dx >= 0 ? 'right' : 'left';
      targetHandle = dx >= 0 ? 'left' : 'right';
    } else {
      sourceHandle = dy >= 0 ? 'bottom' : 'top';
      targetHandle = dy >= 0 ? 'top' : 'bottom';
    }

    return {
      ...edge,
      sourceHandle,
      targetHandle,
    };
  });
}

/**
 * Runs hierarchical ELK auto-layout across arbitrary Azure nesting depths
 * (Tenant/Subscription -> RG -> VNet -> Subnets -> Services) and cross-RG VNet Peering:
 * - Preserves exact coordinates of pinned service/note nodes.
 * - Preserves outer (x, y) of pinned Group containers while STILL laying out unpinned children inside them
 *   (expanding the container only if needed so children never overflow).
 * - Filters out ancestor<->descendant edges so compound ELK layout never throws.
 */
export async function computeElkLayout(
  nodes: StudioNode[],
  edges: StudioEdge[],
  direction: LayoutDirection = 'RIGHT'
): Promise<StudioNode[]> {
  if (nodes.length === 0) return nodes;

  const nodeById = new Map<string, StudioNode>();
  const childrenByParent = new Map<string | null, StudioNode[]>();

  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  for (const node of nodes) {
    const parentKey = node.parentId && nodeById.has(node.parentId) ? node.parentId : null;
    const list = childrenByParent.get(parentKey) || [];
    list.push(node);
    childrenByParent.set(parentKey, list);
  }

  // Determine whether a group contains any unpinned descendants (so pinned RGs still lay out unpinned internals!)
  const hasUnpinnedDescendant = (nodeId: string): boolean => {
    const kids = childrenByParent.get(nodeId) || [];
    for (const kid of kids) {
      if (!kid.data.isPinned) return true;
      if (kid.data.nodeType === 'group' && hasUnpinnedDescendant(kid.id)) return true;
    }
    return false;
  };

  const shouldIncludeInElk = (node: StudioNode): boolean => {
    if (!node.data.isPinned) return true;
    // Include pinned groups if they have unpinned children inside OR participate in VNet Peering layout
    if (node.data.nodeType === 'group' && hasUnpinnedDescendant(node.id)) return true;
    return false;
  };

  const buildElkNode = (node: StudioNode): ElkNode => {
    const { width, height } = getNodeDimensions(node);
    const eligibleChildren = (childrenByParent.get(node.id) || []).filter(shouldIncludeInElk);

    const elkNode: ElkNode = {
      id: node.id,
      width,
      height,
    };

    if (node.data.nodeType === 'group') {
      elkNode.layoutOptions = {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.padding': '[top=54,left=28,bottom=28,right=28]',
        'elk.spacing.nodeNode': '36',
        'elk.layered.spacing.nodeNodeBetweenLayers': '60',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': '(240, 140)',
      };
      if (eligibleChildren.length > 0) {
        elkNode.children = eligibleChildren.map(buildElkNode);
      }
    }

    return elkNode;
  };

  const eligibleRoots = (childrenByParent.get(null) || []).filter(shouldIncludeInElk);
  if (eligibleRoots.length === 0) return nodes;

  const includedIds = new Set<string>();
  const collectIds = (elkN: ElkNode) => {
    includedIds.add(elkN.id);
    for (const c of elkN.children || []) collectIds(c);
  };

  const rootChildren = eligibleRoots.map(buildElkNode);
  for (const rc of rootChildren) collectIds(rc);

  // Exclude self-loops and ancestor<->descendant edges (which ELK layered compound graphs reject)
  const elkEdges: ElkExtendedEdge[] = edges
    .filter((e) => {
      if (e.source === e.target) return false;
      if (!includedIds.has(e.source) || !includedIds.has(e.target)) return false;
      if (isDescendantOf(e.source, e.target, nodeById) || isDescendantOf(e.target, e.source, nodeById)) {
        return false;
      }
      return true;
    })
    .map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
    }));

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '48',
      'elk.layered.spacing.nodeNodeBetweenLayers': '80',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
    children: rootChildren,
    edges: elkEdges,
  };

  const elk = await getElk();
  const laidOut = await elk.layout(graph);

  const nextPositions = new Map<
    string,
    { x: number; y: number; width?: number; height?: number }
  >();
  const walkResult = (elkNode: ElkNode, isRoot = false) => {
    if (!isRoot && elkNode.x !== undefined && elkNode.y !== undefined) {
      nextPositions.set(elkNode.id, {
        x: Math.round(elkNode.x),
        y: Math.round(elkNode.y),
        width: elkNode.width ? Math.round(elkNode.width) : undefined,
        height: elkNode.height ? Math.round(elkNode.height) : undefined,
      });
    }
    for (const child of elkNode.children || []) {
      walkResult(child, false);
    }
  };
  walkResult(laidOut, true);

  return nodes.map((node) => {
    const computed = nextPositions.get(node.id);
    if (!computed) return node;

    if (node.data.nodeType === 'group') {
      const currentDims = getNodeDimensions(node);
      if (node.data.isPinned) {
        // Keep pinned container's outer position, only expand size if laid-out children need more room
        const nextW = Math.max(currentDims.width, computed.width ?? currentDims.width);
        const nextH = Math.max(currentDims.height, computed.height ?? currentDims.height);
        return {
          ...node,
          width: nextW,
          height: nextH,
          style: {
            ...node.style,
            width: nextW,
            height: nextH,
          },
        };
      }

      const nextW = Math.max(computed.width ?? currentDims.width, 240);
      const nextH = Math.max(computed.height ?? currentDims.height, 140);
      return {
        ...node,
        position: { x: computed.x, y: computed.y },
        width: nextW,
        height: nextH,
        style: {
          ...node.style,
          width: nextW,
          height: nextH,
        },
      };
    }

    if (node.data.isPinned) {
      return node;
    }

    return {
      ...node,
      position: { x: computed.x, y: computed.y },
    };
  });
}
