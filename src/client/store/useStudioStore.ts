import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  MarkerType,
  type NodeChange,
} from '@xyflow/react';
import { temporal } from 'zundo';
import { create } from 'zustand';
import {
  type AzureIconManifestItem,
  type ComponentMetadata,
  type ComponentRecord,
  type DiagramBreadcrumb,
  type DiagramEdgeRecord,
  type DiagramNodeRecord,
  type DiagramSummary,
  type SaveCanvasPayload,
  serializeMetadata,
} from '../../shared/types';
import { api } from '../lib/api';
import {
  assignOptimalEdgeHandles,
  computeElkLayout,
  type LayoutDirection,
} from '../lib/elkLayout';
import {
  computeReparentedPosition,
  findDeepestEnclosingGroup,
  getAbsolutePosition,
  getNodeDimensions,
  sortNodesTopologically,
} from '../lib/geometry';
import type {
  CanvasClipboard,
  CanvasContextMenuState,
  CanvasTool,
  StudioEdge,
  StudioNode,
} from '../types/canvas';

const CONTAINER_ICON_IDS = new Set([
  'tenant-properties',
  'management-groups',
  'subscriptions',
  'resource-groups',
  'virtual-networks',
  'subnet',
  'network-security-groups',
  'app-service-environments',
  'availability-sets',
]);

function inferGroupKindFromIconId(iconId: string): ComponentMetadata['groupKind'] {
  if (iconId === 'tenant-properties') return 'tenant';
  if (iconId === 'subscriptions' || iconId === 'management-groups') return 'subscription';
  if (iconId === 'resource-groups') return 'resource-group';
  if (iconId === 'virtual-networks') return 'vnet';
  if (iconId === 'subnet') return 'subnet';
  if (iconId === 'availability-sets') return 'zone';
  return 'boundary';
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

export interface ToastMessage {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

interface StudioState {
  // Persisted canvas state (tracked by zundo temporal history)
  nodes: StudioNode[];
  edges: StudioEdge[];

  // Metadata & workspace state
  diagrams: DiagramSummary[];
  activeDiagram: DiagramSummary | null;
  breadcrumbs: DiagramBreadcrumb[];
  inventory: ComponentRecord[];
  manifest: AzureIconManifestItem[];
  iconMap: Map<string, AzureIconManifestItem>;

  // Revision.app draw-first UI state
  loading: boolean;
  isLayouting: boolean;
  saveStatus: SaveStatus;
  activeTool: CanvasTool;
  pendingConnection: { nodeId: string; handleId?: string } | null;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  inspectorOpen: boolean;
  modelPickerNodeId: string | null;
  hoveredGroupId: string | null;
  contextMenu: CanvasContextMenuState | null;
  editingNodeId: string | null;
  editingEdgeId: string | null;
  clipboard: CanvasClipboard | null;
  sidebarOpen: boolean;
  sidebarTab: 'palette' | 'inventory';
  syncModalOpen: boolean;
  reelModalOpen: boolean;
  toast: ToastMessage | null;

  // Actions
  bootstrap: () => Promise<void>;
  refreshDiagrams: () => Promise<void>;
  refreshInventory: () => Promise<void>;
  openDiagram: (diagramId: string) => Promise<void>;
  createDiagram: (
    title: string,
    parentDiagramId?: string | null,
    linkFromNodeId?: string | null
  ) => Promise<DiagramSummary>;
  renameDiagram: (diagramId: string, title: string) => Promise<void>;
  deleteDiagram: (diagramId: string) => Promise<void>;

  onNodesChange: (changes: NodeChange<StudioNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<StudioEdge>[]) => void;
  onConnect: (connection: Connection) => void;

  setActiveTool: (tool: CanvasTool) => void;
  startPendingConnection: (nodeId: string, handleId?: string) => void;
  completePendingConnection: (targetNodeId: string, targetHandleId?: string) => void;
  cancelPendingConnection: () => void;
  setSelection: (nodeId: string | null, edgeId: string | null, openInspector?: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  openInspectorForNode: (nodeId: string) => void;
  setModelPickerNodeId: (nodeId: string | null) => void;
  setHoveredGroupId: (groupId: string | null) => void;
  setContextMenu: (menu: CanvasContextMenuState | null) => void;
  setEditingNodeId: (nodeId: string | null) => void;
  setEditingEdgeId: (edgeId: string | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarTab: (tab: 'palette' | 'inventory') => void;
  setSyncModalOpen: (open: boolean) => void;
  setReelModalOpen: (open: boolean) => void;
  showToast: (text: string, kind?: ToastMessage['kind']) => void;
  clearToast: () => void;

  // Draw-first Revision.app workflow actions
  createPlaceholderNode: (
    nodeType: 'service' | 'group',
    bounds: { x: number; y: number; width: number; height: number },
    parentNodeId?: string | null
  ) => string;
  bindNodeToComponent: (nodeId: string, component: ComponentRecord) => void;
  createAndBindComponent: (
    nodeId: string,
    payload: {
      name: string;
      iconId: string;
      serviceType?: string | null;
      sku?: string | null;
      region?: string | null;
      groupKind?: ComponentMetadata['groupKind'];
    }
  ) => Promise<void>;
  duplicateNode: (nodeId: string, asPlaceholder?: boolean) => string | null;
  copyNodes: (nodeIds: string[]) => void;
  pasteClipboard: (
    targetFlowPos?: { x: number; y: number },
    targetParentId?: string | null
  ) => Promise<void>;
  duplicateNodes: (nodeIds: string[]) => Promise<void>;
  unlinkNodeComponent: (nodeId: string) => Promise<void>;
  reparentNodeOnDragStop: (nodeId: string) => void;
  wrapNodesInGroup: (
    nodeIds: string[],
    kind?: ComponentMetadata['groupKind']
  ) => Promise<void>;
  selectAllNodes: () => void;
  setNodesPinned: (nodeIds: string[], pinned: boolean) => void;

  addServiceFromPalette: (
    icon: AzureIconManifestItem,
    position: { x: number; y: number },
    parentNodeId?: string | null
  ) => Promise<void>;
  addComponentFromInventory: (
    component: ComponentRecord,
    position: { x: number; y: number },
    parentNodeId?: string | null
  ) => void;
  addGroupNode: (
    position: { x: number; y: number },
    kind?: ComponentMetadata['groupKind'],
    name?: string,
    size?: { width: number; height: number },
    parentNodeId?: string | null
  ) => Promise<void>;
  addNoteNode: (
    position: { x: number; y: number },
    size?: { width: number; height: number },
    parentNodeId?: string | null
  ) => Promise<void>;

  updateComponent: (componentId: string, patch: Partial<ComponentRecord>) => Promise<void>;
  updateNodePlacement: (
    nodeId: string,
    patch: Partial<{
      isPinned: boolean;
      childDiagramId: string | null;
      parentId: string | undefined;
      position: { x: number; y: number };
    }>
  ) => void;
  removeNodeFromDiagram: (nodeId: string) => void;
  removeNodesFromDiagram: (nodeIds: string[]) => void;
  deleteComponentEverywhere: (componentId: string) => Promise<void>;

  updateEdge: (edgeId: string, patch: Partial<{ label: string; animated: boolean }>) => void;
  reverseEdge: (edgeId: string) => void;
  deleteEdge: (edgeId: string) => void;

  runAutoLayout: (direction?: LayoutDirection) => Promise<void>;
  saveCanvasNow: () => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastCounter = 0;

function toStudioNodes(records: DiagramNodeRecord[]): StudioNode[] {
  const validIds = new Set(records.map((r) => r.id));

  const mapped: StudioNode[] = records.map((rec) => {
    const parentId =
      rec.parent_node_id && validIds.has(rec.parent_node_id) ? rec.parent_node_id : undefined;
    const width =
      rec.width ??
      (rec.node_type === 'group' ? 520 : rec.node_type === 'note' ? 224 : 196);
    const height =
      rec.height ??
      (rec.node_type === 'group' ? 320 : rec.node_type === 'note' ? 116 : 68);

    return {
      id: rec.id,
      type: rec.node_type,
      position: { x: rec.pos_x, y: rec.pos_y },
      parentId,
      width,
      height,
      style: { width, height },
      data: {
        nodeType: rec.node_type,
        componentId: rec.component_id,
        component: rec.component || null,
        childDiagramId: rec.child_diagram_id,
        isPinned: Boolean(rec.is_pinned),
        isPlaceholder: !rec.component_id && rec.node_type !== 'note',
      },
    };
  });

  return sortNodesTopologically(mapped);
}

function toStudioEdges(records: DiagramEdgeRecord[]): StudioEdge[] {
  return records.map((rec) => ({
    id: rec.id,
    source: rec.source_node_id,
    target: rec.target_node_id,
    sourceHandle: rec.source_handle || undefined,
    targetHandle: rec.target_handle || undefined,
    type: 'architecture',
    label: rec.label || undefined,
    animated: Boolean(rec.animated),
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 14,
      height: 14,
      color: rec.source === 'azure_sync' ? '#0078D4' : '#64748B',
    },
    data: {
      sourceKind: rec.source || 'manual',
    },
  }));
}

function toSavePayload(nodes: StudioNode[], edges: StudioEdge[]): SaveCanvasPayload {
  const ordered = sortNodesTopologically(nodes);
  return {
    nodes: ordered.map((n) => {
      const dims = getNodeDimensions(n);
      return {
        id: n.id,
        component_id: n.data.componentId,
        parent_node_id: n.parentId || null,
        node_type: n.data.nodeType,
        pos_x: Math.round(n.position.x),
        pos_y: Math.round(n.position.y),
        width: Math.round(dims.width),
        height: Math.round(dims.height),
        child_diagram_id: n.data.childDiagramId || null,
        is_pinned: n.data.isPinned ? 1 : 0,
      };
    }),
    edges: edges.map((e) => ({
      id: e.id,
      source_node_id: e.source,
      target_node_id: e.target,
      source_handle: e.sourceHandle ?? null,
      target_handle: e.targetHandle ?? null,
      label: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : null,
      animated: e.animated ? 1 : 0,
      source: e.data?.sourceKind || 'manual',
    })),
  };
}

function scheduleAutoSave(get: () => StudioState, set: (partial: Partial<StudioState>) => void) {
  set({ saveStatus: 'dirty' });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void get().saveCanvasNow();
  }, 600);
}

function collectNodesWithDescendants(
  allNodes: StudioNode[],
  rootIds: string[]
): StudioNode[] {
  const included = new Set<string>(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of allNodes) {
      if (n.parentId && included.has(n.parentId) && !included.has(n.id)) {
        included.add(n.id);
        grew = true;
      }
    }
  }
  return sortNodesTopologically(allNodes.filter((n) => included.has(n.id)));
}

async function cloneNodesAndEdgesIndependent(
  sourceNodes: StudioNode[],
  sourceEdges: StudioEdge[],
  sourceAbsPositions: Record<string, { x: number; y: number }>,
  currentNodes: StudioNode[],
  options: {
    targetFlowPos?: { x: number; y: number };
    targetParentId?: string | null;
    offset?: number;
  }
): Promise<{ clonedNodes: StudioNode[]; clonedEdges: StudioEdge[] }> {
  const sortedSource = sortNodesTopologically(sourceNodes);
  if (sortedSource.length === 0) return { clonedNodes: [], clonedEdges: [] };

  const sourceIdSet = new Set(sortedSource.map((n) => n.id));
  const currentNodeById = new Map(currentNodes.map((n) => [n.id, n]));

  // Compute world bounding box of the source selection
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of sortedSource) {
    const abs = sourceAbsPositions[n.id] || n.position;
    const dims = getNodeDimensions(n);
    minX = Math.min(minX, abs.x);
    minY = Math.min(minY, abs.y);
    maxX = Math.max(maxX, abs.x + dims.width);
    maxY = Math.max(maxY, abs.y + dims.height);
  }
  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);

  // Resolve target parent when pasting at a specific flow position
  let resolvedParentId: string | undefined;
  let resolvedParentAbs: { x: number; y: number } | null = null;
  if (options.targetFlowPos) {
    if (options.targetParentId) {
      const explicitParent = currentNodeById.get(options.targetParentId);
      if (explicitParent && explicitParent.data.nodeType === 'group') {
        resolvedParentId = explicitParent.id;
        resolvedParentAbs = getAbsolutePosition(explicitParent, currentNodeById);
      }
    } else {
      const hasGroupRoot = sortedSource.some(
        (n) => !n.parentId || !sourceIdSet.has(n.parentId) ? n.data.nodeType === 'group' : false
      );
      const enclosing = findDeepestEnclosingGroup(
        options.targetFlowPos,
        currentNodes,
        undefined,
        hasGroupRoot ? { width: bboxW, height: bboxH } : undefined
      );
      if (enclosing) {
        resolvedParentId = enclosing.group.id;
        resolvedParentAbs = enclosing.groupAbsPos;
      }
    }
  }

  // Clone every unique non-null D1 component into a brand-new independent D1 component
  const oldToNewComp = new Map<string, ComponentRecord>();
  const uniqueComponents = new Map<string, ComponentRecord>();
  for (const n of sortedSource) {
    if (n.data.component && !uniqueComponents.has(n.data.component.id)) {
      uniqueComponents.set(n.data.component.id, n.data.component);
    }
  }

  const createdEntries = await Promise.all(
    Array.from(uniqueComponents.entries()).map(async ([oldCompId, comp]) => {
      const { component: fresh } = await api.createComponent({
        name: comp.name,
        icon_id: comp.icon_id,
        service_type: comp.service_type,
        sku: comp.sku,
        region: comp.region,
        azure_resource_id: null,
        metadata_json: comp.metadata_json,
      });
      return [oldCompId, { ...fresh, usage_count: 1 }] as const;
    })
  );
  for (const [oldCompId, fresh] of createdEntries) {
    oldToNewComp.set(oldCompId, fresh);
  }

  const idMap = new Map<string, string>();
  for (const n of sortedSource) {
    idMap.set(n.id, `node-${crypto.randomUUID().slice(0, 10)}`);
  }

  const offset = options.offset ?? 32;
  const clonedNodes: StudioNode[] = sortedSource.map((n) => {
    const newId = idMap.get(n.id)!;
    const dims = getNodeDimensions(n);
    const parentInSubtree = Boolean(n.parentId && sourceIdSet.has(n.parentId));
    const freshComp = n.data.component ? oldToNewComp.get(n.data.component.id) || null : null;

    let nextParentId: string | undefined;
    let nextPos: { x: number; y: number };

    if (parentInSubtree && n.parentId) {
      nextParentId = idMap.get(n.parentId);
      nextPos = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    } else if (options.targetFlowPos) {
      const abs = sourceAbsPositions[n.id] || n.position;
      const worldX = Math.round(options.targetFlowPos.x + (abs.x - minX));
      const worldY = Math.round(options.targetFlowPos.y + (abs.y - minY));
      if (resolvedParentId && resolvedParentAbs) {
        nextParentId = resolvedParentId;
        nextPos = {
          x: Math.max(16, Math.round(worldX - resolvedParentAbs.x)),
          y: Math.max(52, Math.round(worldY - resolvedParentAbs.y)),
        };
      } else {
        nextParentId = undefined;
        nextPos = { x: worldX, y: worldY };
      }
    } else {
      const parentStillExists = Boolean(n.parentId && currentNodeById.has(n.parentId));
      if (parentStillExists && n.parentId) {
        nextParentId = n.parentId;
        nextPos = {
          x: Math.round(n.position.x + offset),
          y: Math.round(n.position.y + offset),
        };
      } else {
        const abs = sourceAbsPositions[n.id] || n.position;
        nextParentId = undefined;
        nextPos = {
          x: Math.round(abs.x + offset),
          y: Math.round(abs.y + offset),
        };
      }
    }

    return {
      ...n,
      id: newId,
      parentId: nextParentId,
      position: nextPos,
      width: dims.width,
      height: dims.height,
      style: { width: dims.width, height: dims.height },
      selected: true,
      data: {
        ...n.data,
        componentId: freshComp?.id ?? null,
        component: freshComp,
        childDiagramId: null,
        isPinned: true,
        isPlaceholder: !freshComp && n.data.nodeType !== 'note',
      },
    };
  });

  const clonedEdges: StudioEdge[] = sourceEdges
    .filter((e) => idMap.has(e.source) && idMap.has(e.target))
    .map((e) => ({
      ...e,
      id: `edge-${crypto.randomUUID().slice(0, 10)}`,
      source: idMap.get(e.source)!,
      target: idMap.get(e.target)!,
      selected: false,
      data: {
        sourceKind: 'manual',
      },
    }));

  return { clonedNodes, clonedEdges };
}

export const useStudioStore = create<StudioState>()(
  temporal(
    (set, get) => ({
      nodes: [],
      edges: [],
      diagrams: [],
      activeDiagram: null,
      breadcrumbs: [],
      inventory: [],
      manifest: [],
      iconMap: new Map(),

      loading: true,
      isLayouting: false,
      saveStatus: 'saved',
      activeTool: 'select',
      pendingConnection: null,
      selectedNodeId: null,
      selectedEdgeId: null,
      inspectorOpen: false,
      modelPickerNodeId: null,
      hoveredGroupId: null,
      contextMenu: null,
      editingNodeId: null,
      editingEdgeId: null,
      clipboard: null,
      sidebarOpen: false, // Revision.app airy canvas default (toggleable via top-left panel button or Cmd+K)
      sidebarTab: 'palette',
      syncModalOpen: false,
      reelModalOpen: false,
      toast: null,

      bootstrap: async () => {
        set({ loading: true });
        try {
          const [manifest, diagramsRes, inventoryRes] = await Promise.all([
            api.fetchIconManifest(),
            api.listDiagrams(),
            api.listComponents(),
          ]);

          const iconMap = new Map<string, AzureIconManifestItem>();
          for (const item of manifest) {
            iconMap.set(item.id, item);
          }

          set({
            manifest,
            iconMap,
            diagrams: diagramsRes.diagrams,
            inventory: inventoryRes.components,
          });

          const firstDiagram =
            diagramsRes.diagrams.find((d) => !d.parent_diagram_id) || diagramsRes.diagrams[0];
          if (firstDiagram) {
            await get().openDiagram(firstDiagram.id);
          }
        } catch (err) {
          get().showToast((err as Error).message, 'error');
        } finally {
          set({ loading: false });
        }
      },

      refreshDiagrams: async () => {
        const res = await api.listDiagrams();
        set({ diagrams: res.diagrams });
      },

      refreshInventory: async () => {
        const res = await api.listComponents();
        set({ inventory: res.components });
      },

      openDiagram: async (diagramId: string) => {
        if (get().saveStatus === 'dirty' && get().activeDiagram) {
          await get().saveCanvasNow();
        }
        set({
          loading: true,
          pendingConnection: null,
          selectedNodeId: null,
          selectedEdgeId: null,
          inspectorOpen: false,
          modelPickerNodeId: null,
          hoveredGroupId: null,
          contextMenu: null,
          editingNodeId: null,
          editingEdgeId: null,
        });
        try {
          const detail = await api.getDiagram(diagramId);
          set({
            activeDiagram: detail.diagram,
            breadcrumbs: detail.breadcrumbs,
            nodes: toStudioNodes(detail.nodes),
            edges: toStudioEdges(detail.edges),
            saveStatus: 'saved',
          });
          useStudioStore.temporal.getState().clear();
        } catch (err) {
          get().showToast((err as Error).message, 'error');
        } finally {
          set({ loading: false });
        }
      },

      createDiagram: async (title, parentDiagramId = null, linkFromNodeId = null) => {
        const { diagram } = await api.createDiagram({
          title,
          parent_diagram_id: parentDiagramId,
          link_from_node_id: linkFromNodeId,
        });

        if (linkFromNodeId) {
          set({
            nodes: get().nodes.map((n) =>
              n.id === linkFromNodeId
                ? { ...n, data: { ...n.data, childDiagramId: diagram.id } }
                : n
            ),
          });
        }

        await get().refreshDiagrams();
        get().showToast(`Created "${diagram.title}"`, 'success');
        return diagram;
      },

      renameDiagram: async (diagramId, title) => {
        const { diagram } = await api.renameDiagram(diagramId, { title });
        await get().refreshDiagrams();
        if (get().activeDiagram?.id === diagramId) {
          set({
            activeDiagram: diagram,
            breadcrumbs: get().breadcrumbs.map((b) =>
              b.id === diagramId ? { ...b, title: diagram.title } : b
            ),
          });
        }
        get().showToast('Diagram renamed', 'success');
      },

      deleteDiagram: async (diagramId) => {
        await api.deleteDiagram(diagramId);
        await get().refreshDiagrams();
        const remaining = get().diagrams;
        if (get().activeDiagram?.id === diagramId) {
          if (remaining.length > 0) {
            await get().openDiagram(remaining[0].id);
          } else {
            const fresh = await get().createDiagram('New Architecture');
            await get().openDiagram(fresh.id);
          }
        }
        get().showToast('Diagram deleted', 'info');
      },

      onNodesChange: (changes) => {
        const prev = get().nodes;
        let next = applyNodeChanges(changes, prev);

        // Spec rule: Dragging any node manually automatically sets is_pinned = 1
        const finishedDragIds = new Set<string>();
        for (const c of changes) {
          if (c.type === 'position' && c.dragging === false) {
            finishedDragIds.add(c.id);
          }
        }
        if (finishedDragIds.size > 0) {
          next = next.map((node) =>
            finishedDragIds.has(node.id) && !node.data.isPinned
              ? { ...node, data: { ...node.data, isPinned: true } }
              : node
          );
        }

        const meaningfulChange = changes.some(
          (c) => c.type === 'position' || c.type === 'remove' || c.type === 'dimensions'
        );
        set({ nodes: next });
        if (meaningfulChange) {
          const shouldSave = changes.some(
            (c) =>
              c.type === 'remove' ||
              (c.type === 'position' && c.dragging === false) ||
              (c.type === 'dimensions' && c.resizing === false)
          );
          if (shouldSave) {
            scheduleAutoSave(get, set);
          }
        }
      },

      onEdgesChange: (changes) => {
        const next = applyEdgeChanges(changes, get().edges);
        set({ edges: next });
        if (changes.some((c) => c.type === 'remove')) {
          scheduleAutoSave(get, set);
        }
      },

      onConnect: (connection) => {
        const allNodes = get().nodes;
        const srcNode = allNodes.find((n) => n.id === connection.source);
        const tgtNode = allNodes.find((n) => n.id === connection.target);
        const srcType = (srcNode?.data.component?.service_type || '').toLowerCase();
        const tgtType = (tgtNode?.data.component?.service_type || '').toLowerCase();
        const srcIcon = srcNode?.data.component?.icon_id || '';
        const tgtIcon = tgtNode?.data.component?.icon_id || '';

        const isSrcVnet = srcIcon === 'virtual-networks' || srcType === 'microsoft.network/virtualnetworks';
        const isTgtVnet = tgtIcon === 'virtual-networks' || tgtType === 'microsoft.network/virtualnetworks';
        const isSrcPe = srcIcon === 'private-endpoints' || srcType === 'microsoft.network/privateendpoints';
        const isTgtPe = tgtIcon === 'private-endpoints' || tgtType === 'microsoft.network/privateendpoints';
        const isSrcApp = srcIcon === 'app-services' || srcIcon === 'function-apps' || srcType.startsWith('microsoft.web/sites');
        const isTgtSubnetOrVnet = isTgtVnet || tgtIcon === 'subnet' || tgtType.includes('/subnets');

        let autoLabel: string | undefined;
        let autoAnimated = false;
        if (isSrcVnet && isTgtVnet) {
          autoLabel = 'VNet Peering';
          autoAnimated = true;
        } else if (isSrcPe || isTgtPe) {
          autoLabel = 'Private Link';
          autoAnimated = true;
        } else if (isSrcApp && isTgtSubnetOrVnet) {
          autoLabel = 'VNet Integration';
          autoAnimated = true;
        }

        const newEdge: StudioEdge = {
          id: `edge-${crypto.randomUUID().slice(0, 10)}`,
          source: connection.source,
          target: connection.target,
          sourceHandle: connection.sourceHandle || undefined,
          targetHandle: connection.targetHandle || undefined,
          type: 'architecture',
          label: autoLabel,
          animated: autoAnimated,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
            color: autoAnimated ? '#0078D4' : '#64748B',
          },
          data: {
            sourceKind: 'manual',
          },
        };
        set({
          edges: addEdge(newEdge, get().edges),
          selectedEdgeId: newEdge.id,
          selectedNodeId: null,
          inspectorOpen: true,
        });
        scheduleAutoSave(get, set);
      },

      setActiveTool: (tool) =>
        set({
          activeTool: tool,
          pendingConnection: null,
          modelPickerNodeId: null,
          hoveredGroupId: null,
        }),

      startPendingConnection: (nodeId, handleId) =>
        set({
          activeTool: 'arrow',
          pendingConnection: { nodeId, handleId },
          modelPickerNodeId: null,
          inspectorOpen: false,
        }),

      completePendingConnection: (targetNodeId, targetHandleId) => {
        const pending = get().pendingConnection;
        if (!pending) return;
        if (pending.nodeId === targetNodeId) {
          set({ pendingConnection: null });
          return;
        }
        // Smart default handle selection when user clicked a node body instead of a specific dot
        const allNodes = get().nodes;
        const nodeById = new Map(allNodes.map((n) => [n.id, n]));
        const srcNode = nodeById.get(pending.nodeId);
        const tgtNode = nodeById.get(targetNodeId);

        let srcHandle = pending.handleId;
        let tgtHandle = targetHandleId;
        if (srcNode && tgtNode && (!srcHandle || !tgtHandle)) {
          const sAbs = getAbsolutePosition(srcNode, nodeById);
          const tAbs = getAbsolutePosition(tgtNode, nodeById);
          const sDims = getNodeDimensions(srcNode);
          const tDims = getNodeDimensions(tgtNode);
          const dx = tAbs.x + tDims.width / 2 - (sAbs.x + sDims.width / 2);
          const dy = tAbs.y + tDims.height / 2 - (sAbs.y + sDims.height / 2);
          if (Math.abs(dx) >= Math.abs(dy)) {
            srcHandle = srcHandle || (dx >= 0 ? 'right' : 'left');
            tgtHandle = tgtHandle || (dx >= 0 ? 'left' : 'right');
          } else {
            srcHandle = srcHandle || (dy >= 0 ? 'bottom' : 'top');
            tgtHandle = tgtHandle || (dy >= 0 ? 'top' : 'bottom');
          }
        }

        get().onConnect({
          source: pending.nodeId,
          target: targetNodeId,
          sourceHandle: srcHandle || null,
          targetHandle: tgtHandle || null,
        });
        set({ pendingConnection: null, activeTool: 'select' });
      },

      cancelPendingConnection: () => set({ pendingConnection: null }),

      setSelection: (nodeId, edgeId, openInspector) => {
        const nextInspector =
          openInspector !== undefined
            ? openInspector
            : edgeId !== null
              ? true
              : nodeId === null
                ? false
                : get().inspectorOpen;
        set({
          selectedNodeId: nodeId,
          selectedEdgeId: edgeId,
          inspectorOpen: nextInspector,
          ...(nodeId === null ? { modelPickerNodeId: null } : {}),
        });
      },

      setInspectorOpen: (open) => set({ inspectorOpen: open }),

      openInspectorForNode: (nodeId) =>
        set({
          selectedNodeId: nodeId,
          selectedEdgeId: null,
          inspectorOpen: true,
          modelPickerNodeId: null,
        }),

      setModelPickerNodeId: (nodeId) => set({ modelPickerNodeId: nodeId }),
      setHoveredGroupId: (groupId) => set({ hoveredGroupId: groupId }),
      setContextMenu: (menu) => set({ contextMenu: menu }),
      setEditingNodeId: (nodeId) =>
        set({
          editingNodeId: nodeId,
          ...(nodeId ? { editingEdgeId: null, contextMenu: null, modelPickerNodeId: null } : {}),
        }),
      setEditingEdgeId: (edgeId) =>
        set({
          editingEdgeId: edgeId,
          ...(edgeId ? { editingNodeId: null, contextMenu: null, modelPickerNodeId: null } : {}),
        }),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setSidebarTab: (tab) => set({ sidebarTab: tab }),
      setSyncModalOpen: (open) => set({ syncModalOpen: open }),
      setReelModalOpen: (open) => set({ reelModalOpen: open }),

      showToast: (text, kind = 'info') => {
        toastCounter += 1;
        const id = toastCounter;
        set({ toast: { id, kind, text } });
        setTimeout(() => {
          if (get().toast?.id === id) {
            set({ toast: null });
          }
        }, 3600);
      },
      clearToast: () => set({ toast: null }),

      createPlaceholderNode: (nodeType, bounds, parentNodeId = null) => {
        const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const width = Math.max(Math.round(bounds.width), nodeType === 'group' ? 220 : 148);
        const height = Math.max(Math.round(bounds.height), nodeType === 'group' ? 130 : 54);

        const placeholder: StudioNode = {
          id: nodeId,
          type: nodeType,
          position: { x: Math.round(bounds.x), y: Math.round(bounds.y) },
          parentId: parentNodeId || undefined,
          width,
          height,
          style: { width, height },
          selected: true,
          data: {
            nodeType,
            componentId: null,
            component: null,
            childDiagramId: null,
            isPinned: true,
            isPlaceholder: true,
          },
        };

        const cleared = get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
        set({
          nodes: sortNodesTopologically([...cleared, placeholder]),
          selectedNodeId: nodeId,
          selectedEdgeId: null,
          inspectorOpen: false,
          modelPickerNodeId: nodeId,
          activeTool: 'select',
          hoveredGroupId: null,
          contextMenu: null,
        });
        scheduleAutoSave(get, set);
        return nodeId;
      },

      bindNodeToComponent: (nodeId, component) => {
        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    componentId: component.id,
                    component,
                    isPlaceholder: false,
                  },
                }
              : n
          ),
          modelPickerNodeId: null,
        });
        void get().saveCanvasNow().then(() => get().refreshInventory());
      },

      createAndBindComponent: async (nodeId, payload) => {
        const targetNode = get().nodes.find((n) => n.id === nodeId);
        const isGroup = targetNode?.data.nodeType === 'group';
        const meta: ComponentMetadata = {
          tags: { env: 'prod' },
          ...(isGroup ? { groupKind: payload.groupKind || 'boundary' } : {}),
        };

        const { component } = await api.createComponent({
          name: payload.name.trim() || 'Azure Resource',
          icon_id: payload.iconId || (isGroup ? 'resource-groups' : 'generic-azure'),
          service_type: payload.serviceType ?? null,
          sku: payload.sku ?? null,
          region: payload.region ?? 'eastus2',
          metadata_json: serializeMetadata(meta),
        });

        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    componentId: component.id,
                    component: { ...component, usage_count: 1 },
                    isPlaceholder: false,
                  },
                }
              : n
          ),
          modelPickerNodeId: null,
        });
        await get().saveCanvasNow();
        await get().refreshInventory();
      },

      duplicateNode: (nodeId, asPlaceholder = true) => {
        const source = get().nodes.find((n) => n.id === nodeId);
        if (!source) return null;
        const dims = getNodeDimensions(source);
        const nextId = `node-${crypto.randomUUID().slice(0, 10)}`;

        const copy: StudioNode = {
          id: nextId,
          type: source.type,
          position: {
            x: Math.round(source.position.x + dims.width + 24),
            y: Math.round(source.position.y),
          },
          parentId: source.parentId,
          width: dims.width,
          height: dims.height,
          style: { width: dims.width, height: dims.height },
          selected: true,
          data: asPlaceholder && source.data.nodeType !== 'note'
            ? {
                nodeType: source.data.nodeType,
                componentId: null,
                component: null,
                childDiagramId: null,
                isPinned: true,
                isPlaceholder: true,
              }
            : {
                ...source.data,
                childDiagramId: null,
                isPinned: true,
              },
        };

        const cleared = get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
        set({
          nodes: sortNodesTopologically([...cleared, copy]),
          selectedNodeId: nextId,
          selectedEdgeId: null,
          modelPickerNodeId: copy.data.isPlaceholder ? nextId : null,
        });
        scheduleAutoSave(get, set);
        return nextId;
      },

      copyNodes: (nodeIds) => {
        if (nodeIds.length === 0) return;
        const allNodes = get().nodes;
        const collected = collectNodesWithDescendants(allNodes, nodeIds);
        if (collected.length === 0) return;

        const nodeById = new Map(allNodes.map((n) => [n.id, n]));
        const absPositions: Record<string, { x: number; y: number }> = {};
        const collectedIds = new Set<string>();
        for (const n of collected) {
          collectedIds.add(n.id);
          absPositions[n.id] = getAbsolutePosition(n, nodeById);
        }

        const internalEdges = get().edges.filter(
          (e) => collectedIds.has(e.source) && collectedIds.has(e.target)
        );

        set({
          clipboard: {
            nodes: collected.map((n) => ({ ...n, data: { ...n.data } })),
            edges: internalEdges.map((e) => ({ ...e })),
            absPositions,
            pasteCount: 0,
          },
        });
        get().showToast(
          `Copied ${collected.length} item${collected.length === 1 ? '' : 's'}`,
          'info'
        );
      },

      pasteClipboard: async (targetFlowPos, targetParentId = null) => {
        const clip = get().clipboard;
        if (!clip || clip.nodes.length === 0) return;

        const nextPasteCount = clip.pasteCount + 1;
        set({ clipboard: { ...clip, pasteCount: nextPasteCount }, contextMenu: null });

        try {
          const currentNodes = get().nodes;
          const { clonedNodes, clonedEdges } = await cloneNodesAndEdgesIndependent(
            clip.nodes,
            clip.edges,
            clip.absPositions,
            currentNodes,
            {
              targetFlowPos,
              targetParentId,
              offset: 32 * nextPasteCount,
            }
          );
          if (clonedNodes.length === 0) return;

          const cleared = currentNodes.map((n) => (n.selected ? { ...n, selected: false } : n));
          const firstId = clonedNodes[0].id;
          set({
            nodes: sortNodesTopologically([...cleared, ...clonedNodes]),
            edges: [...get().edges, ...clonedEdges],
            selectedNodeId: clonedNodes.length === 1 ? firstId : null,
            selectedEdgeId: null,
            modelPickerNodeId: null,
          });
          await get().saveCanvasNow();
          await get().refreshInventory();
          get().showToast(
            `Pasted ${clonedNodes.length} independent item${clonedNodes.length === 1 ? '' : 's'}`,
            'success'
          );
        } catch (err) {
          get().showToast(`Paste failed: ${(err as Error).message}`, 'error');
        }
      },

      duplicateNodes: async (nodeIds) => {
        if (nodeIds.length === 0) return;
        const allNodes = get().nodes;
        const collected = collectNodesWithDescendants(allNodes, nodeIds);
        if (collected.length === 0) return;

        const nodeById = new Map(allNodes.map((n) => [n.id, n]));
        const absPositions: Record<string, { x: number; y: number }> = {};
        const collectedIds = new Set<string>();
        for (const n of collected) {
          collectedIds.add(n.id);
          absPositions[n.id] = getAbsolutePosition(n, nodeById);
        }
        const internalEdges = get().edges.filter(
          (e) => collectedIds.has(e.source) && collectedIds.has(e.target)
        );

        set({ contextMenu: null });
        try {
          const { clonedNodes, clonedEdges } = await cloneNodesAndEdgesIndependent(
            collected,
            internalEdges,
            absPositions,
            allNodes,
            { offset: 36 }
          );
          if (clonedNodes.length === 0) return;

          const cleared = allNodes.map((n) => (n.selected ? { ...n, selected: false } : n));
          const firstId = clonedNodes[0].id;
          set({
            nodes: sortNodesTopologically([...cleared, ...clonedNodes]),
            edges: [...get().edges, ...clonedEdges],
            selectedNodeId: clonedNodes.length === 1 ? firstId : null,
            selectedEdgeId: null,
            modelPickerNodeId: null,
          });
          await get().saveCanvasNow();
          await get().refreshInventory();
          get().showToast(
            `Duplicated ${clonedNodes.length} independent item${clonedNodes.length === 1 ? '' : 's'}`,
            'success'
          );
        } catch (err) {
          get().showToast(`Duplicate failed: ${(err as Error).message}`, 'error');
        }
      },

      wrapNodesInGroup: async (nodeIds, kind = 'resource-group') => {
        if (nodeIds.length === 0) return;
        const allNodes = get().nodes;
        const idSet = new Set(nodeIds);
        // Only reparent top-level nodes of the selection (keep nested descendants attached to their parents)
        const topLevelSelected = allNodes.filter(
          (n) => idSet.has(n.id) && (!n.parentId || !idSet.has(n.parentId))
        );
        if (topLevelSelected.length === 0) return;

        const nodeById = new Map(allNodes.map((n) => [n.id, n]));
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (const n of topLevelSelected) {
          const abs = getAbsolutePosition(n, nodeById);
          const dims = getNodeDimensions(n);
          minX = Math.min(minX, abs.x);
          minY = Math.min(minY, abs.y);
          maxX = Math.max(maxX, abs.x + dims.width);
          maxY = Math.max(maxY, abs.y + dims.height);
        }

        // Preserve common parent if every top-level selected node shares the exact same parent group
        const firstParent = topLevelSelected[0].parentId;
        const commonParentId = topLevelSelected.every((n) => n.parentId === firstParent)
          ? firstParent
          : undefined;
        const commonParentNode = commonParentId ? nodeById.get(commonParentId) : undefined;
        const commonParentAbs = commonParentNode
          ? getAbsolutePosition(commonParentNode, nodeById)
          : { x: 0, y: 0 };

        const padX = 36;
        const padTop = 64;
        const padBottom = 32;
        const groupWorldX = Math.round(minX - padX);
        const groupWorldY = Math.round(minY - padTop);
        const groupW = Math.max(280, Math.round(maxX - minX + padX * 2));
        const groupH = Math.max(180, Math.round(maxY - minY + padTop + padBottom));

        const iconByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'tenant-properties',
          subscription: 'subscriptions',
          'resource-group': 'resource-groups',
          vnet: 'virtual-networks',
          subnet: 'subnet',
          zone: 'availability-sets',
          boundary: 'resource-groups',
        };
        const nameByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'External Entra Tenant',
          subscription: 'sub-production',
          'resource-group': 'rg-workload-prod',
          vnet: 'vnet-spoke-prod',
          subnet: 'snet-app-tier',
          zone: 'Availability Zone 1',
          boundary: 'Trust Boundary',
        };
        const serviceTypeByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'microsoft.directory/tenants',
          subscription: 'microsoft.resources/subscriptions',
          'resource-group': 'microsoft.resources/resourcegroups',
          vnet: 'microsoft.network/virtualnetworks',
          subnet: 'microsoft.network/virtualnetworks/subnets',
          zone: 'microsoft.compute/availabilitysets',
          boundary: 'microsoft.resources/boundary',
        };

        const { component } = await api.createComponent({
          name: nameByKind[kind] || 'rg-workload-prod',
          icon_id: iconByKind[kind] || 'resource-groups',
          service_type: serviceTypeByKind[kind] || 'microsoft.resources/resourcegroups',
          sku: kind === 'vnet' ? '10.10.0.0/16' : kind === 'subnet' ? '10.10.1.0/24' : null,
          region: 'eastus2',
          metadata_json: serializeMetadata({ groupKind: kind }),
        });

        const groupId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const groupNode: StudioNode = {
          id: groupId,
          type: 'group',
          parentId: commonParentId,
          position: {
            x: Math.round(groupWorldX - commonParentAbs.x),
            y: Math.round(groupWorldY - commonParentAbs.y),
          },
          width: groupW,
          height: groupH,
          style: { width: groupW, height: groupH },
          selected: true,
          data: {
            nodeType: 'group',
            componentId: component.id,
            component: { ...component, usage_count: 1 },
            childDiagramId: null,
            isPinned: true,
            isPlaceholder: false,
          },
        };

        const topLevelSet = new Set(topLevelSelected.map((n) => n.id));
        const updatedNodes = allNodes.map((n) => {
          if (!topLevelSet.has(n.id)) return n.selected ? { ...n, selected: false } : n;
          const abs = getAbsolutePosition(n, nodeById);
          return {
            ...n,
            parentId: groupId,
            selected: false,
            position: {
              x: Math.round(abs.x - groupWorldX),
              y: Math.round(abs.y - groupWorldY),
            },
          };
        });

        set({
          nodes: sortNodesTopologically([...updatedNodes, groupNode]),
          selectedNodeId: groupId,
          selectedEdgeId: null,
          contextMenu: null,
        });
        await get().saveCanvasNow();
        await get().refreshInventory();
        get().showToast(`Grouped ${topLevelSelected.length} items into ${component.name}`, 'success');
      },

      selectAllNodes: () => {
        set({
          nodes: get().nodes.map((n) => (n.selected ? n : { ...n, selected: true })),
          selectedEdgeId: null,
          contextMenu: null,
        });
      },

      setNodesPinned: (nodeIds, pinned) => {
        if (nodeIds.length === 0) return;
        const idSet = new Set(nodeIds);
        set({
          nodes: get().nodes.map((n) =>
            idSet.has(n.id) ? { ...n, data: { ...n.data, isPinned: pinned } } : n
          ),
          contextMenu: null,
        });
        scheduleAutoSave(get, set);
      },

      unlinkNodeComponent: async (nodeId) => {
        const target = get().nodes.find((n) => n.id === nodeId);
        const comp = target?.data.component;
        if (!target || !comp) return;

        const { component: freshComp } = await api.createComponent({
          name: `${comp.name} (Copy)`,
          icon_id: comp.icon_id,
          service_type: comp.service_type,
          sku: comp.sku,
          region: comp.region,
          azure_resource_id: null,
          metadata_json: comp.metadata_json,
        });

        set({
          nodes: get().nodes.map((n) =>
            n.id === nodeId
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    componentId: freshComp.id,
                    component: { ...freshComp, usage_count: 1 },
                    isPlaceholder: false,
                  },
                }
              : n
          ),
        });
        await get().saveCanvasNow();
        await get().refreshInventory();
        get().showToast(`Made "${freshComp.name}" an independent component`, 'success');
      },

      reparentNodeOnDragStop: (nodeId) => {
        const allNodes = get().nodes;
        const target = allNodes.find((n) => n.id === nodeId);
        if (!target) {
          set({ hoveredGroupId: null });
          return;
        }

        const nodeById = new Map(allNodes.map((n) => [n.id, n]));
        const abs = getAbsolutePosition(target, nodeById);
        const dims = getNodeDimensions(target);
        const center = { x: abs.x + dims.width / 2, y: abs.y + dims.height / 2 };

        const enclosing = findDeepestEnclosingGroup(
          center,
          allNodes,
          nodeId,
          target.data.nodeType === 'group' ? dims : undefined
        );
        const nextParentId = enclosing?.group.id;

        if (nextParentId === target.parentId) {
          set({ hoveredGroupId: null });
          return;
        }

        const nextPos = enclosing
          ? {
              x: Math.round(abs.x - enclosing.groupAbsPos.x),
              y: Math.round(abs.y - enclosing.groupAbsPos.y),
            }
          : {
              x: Math.round(abs.x),
              y: Math.round(abs.y),
            };

        const updated = allNodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                parentId: nextParentId,
                position: nextPos,
                data: { ...n.data, isPinned: true },
              }
            : n
        );

        set({
          nodes: sortNodesTopologically(updated),
          hoveredGroupId: null,
        });
        scheduleAutoSave(get, set);
      },

      addServiceFromPalette: async (icon, position, parentNodeId = null) => {
        const isGroup = CONTAINER_ICON_IDS.has(icon.id);

        const meta: ComponentMetadata = {
          tags: { env: 'prod' },
          ...(isGroup ? { groupKind: inferGroupKindFromIconId(icon.id) } : {}),
        };

        const { component } = await api.createComponent({
          name: icon.name,
          icon_id: icon.id,
          service_type: icon.serviceType,
          region: 'eastus2',
          metadata_json: serializeMetadata(meta),
        });

        const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const nodeType = isGroup ? 'group' : 'service';
        const width = isGroup ? (icon.id === 'subnet' ? 320 : 460) : 196;
        const height = isGroup ? (icon.id === 'subnet' ? 190 : 280) : 68;
        const newNode: StudioNode = {
          id: nodeId,
          type: nodeType,
          position: { x: Math.round(position.x), y: Math.round(position.y) },
          parentId: parentNodeId || undefined,
          width,
          height,
          style: { width, height },
          data: {
            nodeType,
            componentId: component.id,
            component: { ...component, usage_count: 1 },
            childDiagramId: null,
            isPinned: false,
            isPlaceholder: false,
          },
        };

        set({
          nodes: sortNodesTopologically([...get().nodes, newNode]),
          selectedNodeId: nodeId,
          selectedEdgeId: null,
        });
        await get().saveCanvasNow();
        await get().refreshInventory();
      },

      addComponentFromInventory: (component, position, parentNodeId = null) => {
        const isGroup = CONTAINER_ICON_IDS.has(component.icon_id);

        const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const nodeType = isGroup ? 'group' : 'service';
        const width = isGroup ? (component.icon_id === 'subnet' ? 320 : 460) : 196;
        const height = isGroup ? (component.icon_id === 'subnet' ? 190 : 280) : 68;
        const newNode: StudioNode = {
          id: nodeId,
          type: nodeType,
          position: { x: Math.round(position.x), y: Math.round(position.y) },
          parentId: parentNodeId || undefined,
          width,
          height,
          style: { width, height },
          data: {
            nodeType,
            componentId: component.id,
            component,
            childDiagramId: null,
            isPinned: false,
            isPlaceholder: false,
          },
        };

        set({
          nodes: sortNodesTopologically([...get().nodes, newNode]),
          selectedNodeId: nodeId,
          selectedEdgeId: null,
        });
        void get().saveCanvasNow().then(() => get().refreshInventory());
      },

      addGroupNode: async (position, kind = 'vnet', name, size, parentNodeId = null) => {
        const iconByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'tenant-properties',
          subscription: 'subscriptions',
          'resource-group': 'resource-groups',
          vnet: 'virtual-networks',
          subnet: 'subnet',
          zone: 'availability-sets',
          boundary: 'resource-groups',
        };
        const labelByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'External Entra Tenant',
          subscription: 'sub-production',
          'resource-group': 'rg-workload-prod',
          vnet: 'vnet-spoke-prod',
          subnet: 'snet-app-tier',
          zone: 'Availability Zone 1',
          boundary: 'Trust Boundary',
        };
        const serviceTypeByKind: Record<NonNullable<ComponentMetadata['groupKind']>, string> = {
          tenant: 'microsoft.directory/tenants',
          subscription: 'microsoft.resources/subscriptions',
          'resource-group': 'microsoft.resources/resourcegroups',
          vnet: 'microsoft.network/virtualnetworks',
          subnet: 'microsoft.network/virtualnetworks/subnets',
          zone: 'microsoft.compute/availabilitysets',
          boundary: 'microsoft.resources/boundary',
        };

        const { component } = await api.createComponent({
          name: name || labelByKind[kind],
          icon_id: iconByKind[kind] || 'resource-groups',
          service_type: serviceTypeByKind[kind] || 'microsoft.resources/boundary',
          sku: kind === 'vnet' ? '10.10.0.0/16' : kind === 'subnet' ? '10.10.1.0/24' : null,
          region: 'eastus2',
          metadata_json: serializeMetadata({ groupKind: kind }),
        });

        const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const width =
          size?.width ??
          (kind === 'resource-group' || kind === 'subscription' || kind === 'tenant'
            ? 640
            : kind === 'subnet'
              ? 300
              : 460);
        const height =
          size?.height ??
          (kind === 'resource-group' || kind === 'subscription' || kind === 'tenant'
            ? 420
            : kind === 'subnet'
              ? 180
              : 280);
        const groupNode: StudioNode = {
          id: nodeId,
          type: 'group',
          position: { x: Math.round(position.x), y: Math.round(position.y) },
          parentId: parentNodeId || undefined,
          width,
          height,
          style: { width, height },
          data: {
            nodeType: 'group',
            componentId: component.id,
            component: { ...component, usage_count: 1 },
            childDiagramId: null,
            isPinned: false,
            isPlaceholder: false,
          },
        };

        set({
          nodes: sortNodesTopologically([...get().nodes, groupNode]),
          selectedNodeId: nodeId,
          selectedEdgeId: null,
        });
        await get().saveCanvasNow();
        await get().refreshInventory();
      },

      addNoteNode: async (position, size, parentNodeId = null) => {
        const { component } = await api.createComponent({
          name: 'Note',
          icon_id: 'generic-azure',
          service_type: 'studio.note',
          metadata_json: serializeMetadata({
            notes: 'Capture architecture notes, constraints, or callouts here.',
            tone: 'amber',
          }),
        });

        const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
        const width = size?.width ?? 232;
        const height = size?.height ?? 112;
        const noteNode: StudioNode = {
          id: nodeId,
          type: 'note',
          position: { x: Math.round(position.x), y: Math.round(position.y) },
          parentId: parentNodeId || undefined,
          width,
          height,
          style: { width, height },
          data: {
            nodeType: 'note',
            componentId: component.id,
            component,
            childDiagramId: null,
            isPinned: true,
            isPlaceholder: false,
          },
        };

        set({
          nodes: sortNodesTopologically([...get().nodes, noteNode]),
          selectedNodeId: nodeId,
          selectedEdgeId: null,
          inspectorOpen: true,
          activeTool: 'select',
        });
        await get().saveCanvasNow();
      },

      updateComponent: async (componentId, patch) => {
        set({
          nodes: get().nodes.map((n) =>
            n.data.componentId === componentId && n.data.component
              ? {
                  ...n,
                  data: {
                    ...n.data,
                    component: { ...n.data.component, ...patch },
                  },
                }
              : n
          ),
          inventory: get().inventory.map((c) => (c.id === componentId ? { ...c, ...patch } : c)),
        });

        try {
          const { component } = await api.updateComponent(componentId, patch);
          set({
            nodes: get().nodes.map((n) =>
              n.data.componentId === componentId
                ? { ...n, data: { ...n.data, component } }
                : n
            ),
            inventory: get().inventory.map((c) => (c.id === componentId ? component : c)),
          });
        } catch (err) {
          get().showToast((err as Error).message, 'error');
        }
      },

      updateNodePlacement: (nodeId, patch) => {
        const currentNodes = get().nodes;
        const updated = currentNodes.map((n) => {
          if (n.id !== nodeId) return n;
          const parentChanged = 'parentId' in patch && patch.parentId !== n.parentId;
          const nextParentId = 'parentId' in patch ? patch.parentId : n.parentId;
          const computedPos =
            parentChanged && !patch.position
              ? computeReparentedPosition(currentNodes, nodeId, nextParentId)
              : null;
          return {
            ...n,
            position: patch.position ?? computedPos ?? n.position,
            parentId: nextParentId,
            data: {
              ...n.data,
              isPinned: patch.isPinned !== undefined ? patch.isPinned : n.data.isPinned,
              childDiagramId:
                patch.childDiagramId !== undefined ? patch.childDiagramId : n.data.childDiagramId,
            },
          };
        });
        set({ nodes: sortNodesTopologically(updated) });
        scheduleAutoSave(get, set);
      },

      removeNodeFromDiagram: (nodeId) => {
        get().removeNodesFromDiagram([nodeId]);
      },

      removeNodesFromDiagram: (nodeIds) => {
        if (nodeIds.length === 0) return;
        const removeSet = new Set(nodeIds);
        const allNodes = get().nodes;
        const nodeById = new Map(allNodes.map((n) => [n.id, n]));

        const findSurvivingAncestor = (startParentId: string | undefined): StudioNode | null => {
          let cur = startParentId;
          const seen = new Set<string>();
          while (cur && !seen.has(cur)) {
            seen.add(cur);
            if (!removeSet.has(cur)) {
              return nodeById.get(cur) || null;
            }
            cur = nodeById.get(cur)?.parentId;
          }
          return null;
        };

        const nextNodes = allNodes
          .filter((n) => !removeSet.has(n.id))
          .map((n) => {
            if (n.parentId && removeSet.has(n.parentId)) {
              const abs = getAbsolutePosition(n, nodeById);
              const nextParent = findSurvivingAncestor(n.parentId);
              if (nextParent) {
                const parentAbs = getAbsolutePosition(nextParent, nodeById);
                return {
                  ...n,
                  parentId: nextParent.id,
                  position: {
                    x: Math.round(abs.x - parentAbs.x),
                    y: Math.round(abs.y - parentAbs.y),
                  },
                };
              }
              return {
                ...n,
                parentId: undefined,
                position: {
                  x: Math.round(abs.x),
                  y: Math.round(abs.y),
                },
              };
            }
            return n;
          });

        const nextEdges = get().edges.filter(
          (e) => !removeSet.has(e.source) && !removeSet.has(e.target)
        );
        const selRemoved = Boolean(get().selectedNodeId && removeSet.has(get().selectedNodeId!));
        set({
          nodes: sortNodesTopologically(nextNodes),
          edges: nextEdges,
          selectedNodeId: selRemoved ? null : get().selectedNodeId,
          modelPickerNodeId:
            get().modelPickerNodeId && removeSet.has(get().modelPickerNodeId!)
              ? null
              : get().modelPickerNodeId,
          editingNodeId:
            get().editingNodeId && removeSet.has(get().editingNodeId!)
              ? null
              : get().editingNodeId,
          inspectorOpen: selRemoved ? false : get().inspectorOpen,
          contextMenu: null,
        });
        void get().saveCanvasNow().then(() => get().refreshInventory());
      },

      deleteComponentEverywhere: async (componentId) => {
        await api.deleteComponent(componentId);
        const removedIds = new Set(
          get()
            .nodes.filter((n) => n.data.componentId === componentId)
            .map((n) => n.id)
        );
        set({
          nodes: get().nodes.filter((n) => !removedIds.has(n.id)),
          edges: get().edges.filter(
            (e) => !removedIds.has(e.source) && !removedIds.has(e.target)
          ),
          inventory: get().inventory.filter((c) => c.id !== componentId),
          selectedNodeId: null,
          inspectorOpen: false,
          modelPickerNodeId: null,
        });
        get().showToast('Deleted component from all diagrams', 'info');
      },

      updateEdge: (edgeId, patch) => {
        set({
          edges: get().edges.map((e) =>
            e.id === edgeId
              ? {
                  ...e,
                  label: patch.label !== undefined ? patch.label || undefined : e.label,
                  animated: patch.animated !== undefined ? patch.animated : e.animated,
                }
              : e
          ),
        });
        scheduleAutoSave(get, set);
      },

      reverseEdge: (edgeId) => {
        set({
          edges: get().edges.map((e) =>
            e.id === edgeId
              ? {
                  ...e,
                  source: e.target,
                  target: e.source,
                  sourceHandle: e.targetHandle,
                  targetHandle: e.sourceHandle,
                }
              : e
          ),
        });
        scheduleAutoSave(get, set);
      },

      deleteEdge: (edgeId) => {
        set({
          edges: get().edges.filter((e) => e.id !== edgeId),
          selectedEdgeId: get().selectedEdgeId === edgeId ? null : get().selectedEdgeId,
          inspectorOpen: get().selectedEdgeId === edgeId ? false : get().inspectorOpen,
        });
        scheduleAutoSave(get, set);
      },

      runAutoLayout: async (direction = 'RIGHT') => {
        set({ isLayouting: true });
        try {
          const laidOutNodes = sortNodesTopologically(
            await computeElkLayout(get().nodes, get().edges, direction)
          );
          const routedEdges = assignOptimalEdgeHandles(laidOutNodes, get().edges);
          set({ nodes: laidOutNodes, edges: routedEdges });
          await get().saveCanvasNow();
          const pinnedCount = laidOutNodes.filter((n) => n.data.isPinned).length;
          get().showToast(
            pinnedCount > 0
              ? `ELK layout applied (${pinnedCount} pinned node${pinnedCount > 1 ? 's' : ''} preserved)`
              : 'ELK auto-layout applied',
            'success'
          );
        } catch (err) {
          get().showToast(`Auto-layout failed: ${(err as Error).message}`, 'error');
        } finally {
          set({ isLayouting: false });
        }
      },

      saveCanvasNow: async () => {
        const active = get().activeDiagram;
        if (!active) return;
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        set({ saveStatus: 'saving' });
        try {
          await api.saveCanvas(active.id, toSavePayload(get().nodes, get().edges));
          set({ saveStatus: 'saved' });
        } catch (err) {
          set({ saveStatus: 'error' });
          get().showToast(`Save failed: ${(err as Error).message}`, 'error');
        }
      },
    }),
    {
      limit: 50,
      partialize: (state) => ({
        nodes: state.nodes,
        edges: state.edges,
      }),
      equality: (past, curr) => {
        if (past.nodes.length !== curr.nodes.length || past.edges.length !== curr.edges.length) {
          return false;
        }
        for (let i = 0; i < past.nodes.length; i++) {
          const a = past.nodes[i];
          const b = curr.nodes[i];
          if (
            a.id !== b.id ||
            a.position.x !== b.position.x ||
            a.position.y !== b.position.y ||
            a.width !== b.width ||
            a.height !== b.height ||
            a.parentId !== b.parentId ||
            a.data.componentId !== b.data.componentId ||
            a.data.isPinned !== b.data.isPinned ||
            a.data.childDiagramId !== b.data.childDiagramId
          ) {
            return false;
          }
        }
        for (let i = 0; i < past.edges.length; i++) {
          const a = past.edges[i];
          const b = curr.edges[i];
          if (
            a.id !== b.id ||
            a.source !== b.source ||
            a.target !== b.target ||
            a.sourceHandle !== b.sourceHandle ||
            a.targetHandle !== b.targetHandle ||
            a.label !== b.label ||
            a.animated !== b.animated
          ) {
            return false;
          }
        }
        return true;
      },
    }
  )
);
