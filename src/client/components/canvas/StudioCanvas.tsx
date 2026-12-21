import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ReactFlow,
  type ReactFlowInstance,
  SelectionMode,
} from '@xyflow/react';
import { Layers, Plus, Smartphone } from 'lucide-react';
import {
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AzureIconManifestItem, ComponentMetadata, ComponentRecord } from '../../../shared/types';
import {
  findDeepestEnclosingGroup,
  getAbsolutePosition,
  getNodeDimensions,
} from '../../lib/geometry';
import { useStudioStore } from '../../store/useStudioStore';
import type { StudioEdge, StudioNode } from '../../types/canvas';
import { ArchitectureEdge } from './ArchitectureEdge';
import { CanvasBottomHud } from './CanvasBottomHud';
import { CanvasToolRail } from './CanvasToolRail';
import { GroupNode } from './GroupNode';
import { NoteNode } from './NoteNode';
import { ServiceNode } from './ServiceNode';

interface DrawDraft {
  startScreen: { x: number; y: number };
  currentScreen: { x: number; y: number };
  startFlow: { x: number; y: number };
  currentFlow: { x: number; y: number };
}

function snap12(v: number): number {
  return Math.round(v / 12) * 12;
}

export function StudioCanvas() {
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const loading = useStudioStore((s) => s.loading);
  const activeTool = useStudioStore((s) => s.activeTool);
  const onNodesChange = useStudioStore((s) => s.onNodesChange);
  const onEdgesChange = useStudioStore((s) => s.onEdgesChange);
  const onConnect = useStudioStore((s) => s.onConnect);
  const setSelection = useStudioStore((s) => s.setSelection);
  const setHoveredGroupId = useStudioStore((s) => s.setHoveredGroupId);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const createPlaceholderNode = useStudioStore((s) => s.createPlaceholderNode);
  const reparentNodeOnDragStop = useStudioStore((s) => s.reparentNodeOnDragStop);
  const addServiceFromPalette = useStudioStore((s) => s.addServiceFromPalette);
  const addComponentFromInventory = useStudioStore((s) => s.addComponentFromInventory);
  const addGroupNode = useStudioStore((s) => s.addGroupNode);
  const addNoteNode = useStudioStore((s) => s.addNoteNode);

  const containerRef = useRef<HTMLDivElement>(null);
  const rfInstance = useRef<ReactFlowInstance<StudioNode, StudioEdge> | null>(null);
  const lastDiagramId = useRef<string | null>(null);
  const [drawDraft, setDrawDraft] = useState<DrawDraft | null>(null);

  const isDrawTool = activeTool === 'box' || activeTool === 'group' || activeTool === 'text';

  const nodeTypes = useMemo(
    () => ({
      service: ServiceNode,
      group: GroupNode,
      note: NoteNode,
    }),
    []
  );

  const edgeTypes = useMemo(
    () => ({
      architecture: ArchitectureEdge,
    }),
    []
  );

  useEffect(() => {
    if (!activeDiagram || loading) return;
    if (lastDiagramId.current !== activeDiagram.id) {
      lastDiagramId.current = activeDiagram.id;
      const timer = setTimeout(() => {
        rfInstance.current?.fitView({ padding: 0.16, duration: 240, maxZoom: 1.1 });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [activeDiagram, loading]);

  // Drag-and-drop from collapsible LeftSidebar (Palette / Inventory)
  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (rfInstance.current) {
        const flowPos = rfInstance.current.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });
        const enclosing = findDeepestEnclosingGroup(flowPos, nodes);
        setHoveredGroupId(enclosing?.group.id || null);
      }
    },
    [nodes, setHoveredGroupId]
  );

  const handleDragLeave = useCallback(() => {
    setHoveredGroupId(null);
  }, [setHoveredGroupId]);

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setHoveredGroupId(null);
      if (!rfInstance.current) return;

      const flowPos = rfInstance.current.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const enclosing = findDeepestEnclosingGroup(flowPos, nodes);
      const calcRelPos = (offsetX: number, offsetY: number) =>
        enclosing
          ? {
              x: Math.max(16, snap12(flowPos.x - enclosing.groupAbsPos.x - offsetX)),
              y: Math.max(52, snap12(flowPos.y - enclosing.groupAbsPos.y - offsetY)),
            }
          : { x: snap12(flowPos.x - offsetX), y: snap12(flowPos.y - offsetY) };

      const iconPayload = event.dataTransfer.getData('application/x-azure-icon');
      if (iconPayload) {
        const icon = JSON.parse(iconPayload) as AzureIconManifestItem;
        await addServiceFromPalette(icon, calcRelPos(98, 34), enclosing?.group.id || null);
        return;
      }

      const compPayload = event.dataTransfer.getData('application/x-azure-component');
      if (compPayload) {
        const comp = JSON.parse(compPayload) as ComponentRecord;
        addComponentFromInventory(comp, calcRelPos(98, 34), enclosing?.group.id || null);
        return;
      }

      const primitivePayload = event.dataTransfer.getData('application/x-studio-primitive');
      if (primitivePayload) {
        const parsed = JSON.parse(primitivePayload) as {
          kind: 'group' | 'note';
          groupKind?: ComponentMetadata['groupKind'];
        };
        if (parsed.kind === 'group') {
          await addGroupNode(
            calcRelPos(220, 120),
            parsed.groupKind || 'vnet',
            undefined,
            undefined,
            enclosing?.group.id || null
          );
        } else {
          await addNoteNode(calcRelPos(110, 56), undefined, enclosing?.group.id || null);
        }
      }
    },
    [
      addComponentFromInventory,
      addGroupNode,
      addNoteNode,
      addServiceFromPalette,
      nodes,
      setHoveredGroupId,
    ]
  );

  // Revision.app Draw-to-Create overlay handlers (Box / Dashed Group / Text)
  const handleDrawPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDrawTool || e.button !== 0 || !rfInstance.current || !containerRef.current) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = containerRef.current.getBoundingClientRect();
      const startScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const startFlow = rfInstance.current.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });

      const enclosing = findDeepestEnclosingGroup(startFlow, nodes);
      setHoveredGroupId(enclosing?.group.id || null);

      setDrawDraft({
        startScreen,
        currentScreen: startScreen,
        startFlow,
        currentFlow: startFlow,
      });
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [isDrawTool, nodes, setHoveredGroupId]
  );

  const handleDrawPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!drawDraft || !rfInstance.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const currentScreen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const currentFlow = rfInstance.current.screenToFlowPosition({
        x: e.clientX,
        y: e.clientY,
      });

      const centerFlow = {
        x: (drawDraft.startFlow.x + currentFlow.x) / 2,
        y: (drawDraft.startFlow.y + currentFlow.y) / 2,
      };
      const enclosing = findDeepestEnclosingGroup(centerFlow, nodes);
      setHoveredGroupId(enclosing?.group.id || null);

      setDrawDraft((prev) => (prev ? { ...prev, currentScreen, currentFlow } : null));
    },
    [drawDraft, nodes, setHoveredGroupId]
  );

  const handleDrawPointerUp = useCallback(
    async (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!drawDraft || !rfInstance.current) return;
      e.preventDefault();
      e.stopPropagation();

      const minX = Math.min(drawDraft.startFlow.x, drawDraft.currentFlow.x);
      const minY = Math.min(drawDraft.startFlow.y, drawDraft.currentFlow.y);
      const rawW = Math.abs(drawDraft.currentFlow.x - drawDraft.startFlow.x);
      const rawH = Math.abs(drawDraft.currentFlow.y - drawDraft.startFlow.y);

      const isClickPlacement = rawW < 18 && rawH < 18;
      const defaultW = activeTool === 'group' ? 380 : activeTool === 'text' ? 232 : 188;
      const defaultH = activeTool === 'group' ? 220 : activeTool === 'text' ? 112 : 64;

      const finalW = isClickPlacement ? defaultW : Math.max(snap12(rawW), activeTool === 'group' ? 200 : 148);
      const finalH = isClickPlacement ? defaultH : Math.max(snap12(rawH), activeTool === 'group' ? 120 : 52);
      const worldX = snap12(isClickPlacement ? minX - finalW / 2 : minX);
      const worldY = snap12(isClickPlacement ? minY - finalH / 2 : minY);

      const centerPoint = { x: worldX + finalW / 2, y: worldY + finalH / 2 };
      const enclosing = findDeepestEnclosingGroup(centerPoint, nodes);

      const targetX = enclosing ? snap12(worldX - enclosing.groupAbsPos.x) : worldX;
      const targetY = enclosing ? snap12(worldY - enclosing.groupAbsPos.y) : worldY;

      setDrawDraft(null);
      setHoveredGroupId(null);

      if (activeTool === 'text') {
        await addNoteNode({ x: targetX, y: targetY }, { width: finalW, height: finalH }, enclosing?.group.id || null);
      } else {
        createPlaceholderNode(
          activeTool === 'group' ? 'group' : 'service',
          { x: targetX, y: targetY, width: finalW, height: finalH },
          enclosing?.group.id || null
        );
      }
    },
    [activeTool, addNoteNode, createPlaceholderNode, drawDraft, nodes, setHoveredGroupId]
  );

  // Live group highlighting while dragging an existing node across groups
  const handleNodeDrag = useCallback(
    (_: unknown, draggedNode: StudioNode) => {
      const nodeById = new Map(nodes.map((n) => [n.id, n]));
      nodeById.set(draggedNode.id, draggedNode);
      const abs = getAbsolutePosition(draggedNode, nodeById);
      const dims = getNodeDimensions(draggedNode);
      const center = { x: abs.x + dims.width / 2, y: abs.y + dims.height / 2 };
      const enclosing = findDeepestEnclosingGroup(center, nodes, draggedNode.id);
      setHoveredGroupId(enclosing?.group.id || null);
    },
    [nodes, setHoveredGroupId]
  );

  const handleNodeDragStop = useCallback(
    (_: unknown, draggedNode: StudioNode) => {
      reparentNodeOnDragStop(draggedNode.id);
    },
    [reparentNodeOnDragStop]
  );

  const selectedServiceCount = useMemo(
    () => nodes.filter((n) => n.selected && n.data.nodeType !== 'note').length,
    [nodes]
  );

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full flex-1 bg-[#FAFAFA] ${
        activeTool === 'arrow' ? 'arrow-mode' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <ReactFlow<StudioNode, StudioEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionMode={ConnectionMode.Loose}
        onInit={(instance) => {
          rfInstance.current = instance;
        }}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onNodeClick={(_, node) => {
          setSelection(node.id, null);
        }}
        onEdgeClick={(_, edge) => {
          setSelection(null, edge.id, true);
        }}
        onPaneClick={() => {
          setSelection(null, null, false);
          setModelPickerNodeId(null);
        }}
        onNodeDoubleClick={(_, node) => {
          if (node.data.isPlaceholder) {
            setModelPickerNodeId(node.id);
          } else if (node.data.childDiagramId) {
            void openDiagram(node.data.childDiagramId);
          }
        }}
        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"
        selectionMode={SelectionMode.Partial}
        snapToGrid
        snapGrid={[12, 12]}
        fitViewOptions={{ padding: 0.16, maxZoom: 1.1 }}
        minZoom={0.2}
        maxZoom={2.2}
        deleteKeyCode={['Backspace', 'Delete']}
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{
          type: 'architecture',
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.15} color="#D5DAE2" />
        <CanvasBottomHud />
      </ReactFlow>

      {/* Revision.app Floating Left Tool Rail */}
      <CanvasToolRail />

      {/* Interactive Draw-to-Create Overlay when Box, Group, or Text tool is active */}
      {isDrawTool && (
        <div
          id="canvas-draw-overlay"
          onPointerDown={handleDrawPointerDown}
          onPointerMove={handleDrawPointerMove}
          onPointerUp={(e) => void handleDrawPointerUp(e)}
          className="absolute inset-0 z-20 cursor-crosshair"
        >
          {drawDraft && (
            <div
              style={{
                left: Math.min(drawDraft.startScreen.x, drawDraft.currentScreen.x),
                top: Math.min(drawDraft.startScreen.y, drawDraft.currentScreen.y),
                width: Math.abs(drawDraft.currentScreen.x - drawDraft.startScreen.x),
                height: Math.abs(drawDraft.currentScreen.y - drawDraft.startScreen.y),
              }}
              className={`pointer-events-none absolute rounded-lg border-[1.5px] ${
                activeTool === 'group'
                  ? 'border-dashed border-[#0078D4] bg-[#0078D4]/[0.05]'
                  : activeTool === 'text'
                    ? 'border-dashed border-amber-500 bg-[#FFFDF5]/80'
                    : 'border-dashed border-[#0078D4] bg-white/75 shadow-xs'
              }`}
            />
          )}
        </div>
      )}

      {/* Floating 9:16 Reel trigger when 2-5 nodes are selected */}
      {selectedServiceCount >= 2 && selectedServiceCount <= 5 && (
        <div className="absolute bottom-3.5 left-1/2 z-30 -translate-x-1/2">
          <button
            type="button"
            onClick={() => useStudioStore.getState().setReelModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[#0078D4] bg-white px-4 py-1.5 text-[12px] font-medium text-[#0F172A] shadow-md hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5 text-[#0078D4]" />
            <span>{selectedServiceCount} nodes selected</span>
            <span className="text-[#0078D4] font-semibold">Export 9:16 Reel →</span>
          </button>
        </div>
      )}

      {/* Subtle empty canvas state */}
      {!loading && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pointer-events-auto max-w-sm rounded-xl border border-[#E5E7EB] bg-white/95 p-6 text-center shadow-xs">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#FAFAFA]">
              <Layers className="h-5 w-5 text-[#475569]" />
            </div>
            <h2 className="text-[14px] font-semibold text-[#0F172A]">Empty Architecture Canvas</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#64748B]">
              Press <kbd className="font-mono-meta rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1">B</kbd> to draw a component box,{' '}
              <kbd className="font-mono-meta rounded border border-[#E5E7EB] bg-[#F8FAFC] px-1">G</kbd> for a dashed group, or sync live resources from Azure.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => useStudioStore.getState().setActiveTool('box')}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Draw Component
              </button>
              <button
                type="button"
                onClick={() => useStudioStore.getState().setSyncModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#0078D4] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#0066B4] cursor-pointer"
              >
                Sync Azure
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
