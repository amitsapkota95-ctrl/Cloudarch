import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { StudioEdge, StudioNode } from '../types/canvas';

let elkPromise: Promise<InstanceType<(typeof import('elkjs/lib/elk.bundled.js'))['default']>> | null = null;

async function getElk() {
  if (!elkPromise) {
    elkPromise = import('elkjs/lib/elk.bundled.js').then((mod) => new mod.default());
  }
  return elkPromise;
}

export type LayoutDirection = 'RIGHT' | 'DOWN';

function getNodeSize(node: StudioNode): { width: number; height: number } {
  const measuredW = node.measured?.width;
  const measuredH = node.measured?.height;
  const styleW = typeof node.style?.width === 'number' ? node.style.width : undefined;
  const styleH = typeof node.style?.height === 'number' ? node.style.height : undefined;

  if (node.data.nodeType === 'group') {
    return {
      width: node.width ?? styleW ?? measuredW ?? 520,
      height: node.height ?? styleH ?? measuredH ?? 340,
    };
  }
  if (node.data.nodeType === 'note') {
    return {
      width: node.width ?? styleW ?? measuredW ?? 224,
      height: node.height ?? styleH ?? measuredH ?? 116,
    };
  }
  return {
    width: node.width ?? styleW ?? measuredW ?? 204,
    height: node.height ?? styleH ?? measuredH ?? 78,
  };
}

/**
 * Runs hierarchical ELK auto-layout on the current canvas while preserving
 * the exact coordinates of pinned nodes (isPinned === true).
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
    const parentKey = node.parentId && nodes.some((n) => n.id === node.parentId) ? node.parentId : null;
    const list = childrenByParent.get(parentKey) || [];
    list.push(node);
    childrenByParent.set(parentKey, list);
  }

  const buildElkNode = (node: StudioNode): ElkNode => {
    const { width, height } = getNodeSize(node);
    const children = (childrenByParent.get(node.id) || []).filter((c) => !c.data.isPinned);

    const elkNode: ElkNode = {
      id: node.id,
      width,
      height,
    };

    if (node.data.nodeType === 'group') {
      elkNode.layoutOptions = {
        'elk.algorithm': 'layered',
        'elk.direction': direction,
        'elk.padding': '[top=58,left=36,bottom=36,right=36]',
        'elk.spacing.nodeNode': '42',
        'elk.layered.spacing.nodeNodeBetweenLayers': '68',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': '(420, 260)',
      };
      if (children.length > 0) {
        elkNode.children = children.map(buildElkNode);
      }
    }

    return elkNode;
  };

  // Unpinned top-level nodes enter the ELK graph (excluding sticky notes that are pinned)
  const unpinnedRoots = (childrenByParent.get(null) || []).filter((n) => !n.data.isPinned);
  const includedIds = new Set<string>();
  const collectIds = (elkN: ElkNode) => {
    includedIds.add(elkN.id);
    for (const c of elkN.children || []) collectIds(c);
  };

  const rootChildren = unpinnedRoots.map(buildElkNode);
  for (const rc of rootChildren) collectIds(rc);

  const elkEdges: ElkExtendedEdge[] = edges
    .filter((e) => includedIds.has(e.source) && includedIds.has(e.target))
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
      'elk.spacing.nodeNode': '54',
      'elk.layered.spacing.nodeNodeBetweenLayers': '86',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
    children: rootChildren,
    edges: elkEdges,
  };

  const elk = await getElk();
  const laidOut = await elk.layout(graph);

  const nextPositions = new Map<string, { x: number; y: number; width?: number; height?: number }>();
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
    if (node.data.isPinned) {
      return node;
    }
    const computed = nextPositions.get(node.id);
    if (!computed) return node;

    if (node.data.nodeType === 'group') {
      const nextW = Math.max(computed.width ?? 420, 360);
      const nextH = Math.max(computed.height ?? 260, 220);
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

    return {
      ...node,
      position: { x: computed.x, y: computed.y },
    };
  });
}
