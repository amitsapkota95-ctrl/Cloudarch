import { NodeToolbar, Position } from '@xyflow/react';
import {
  ArrowDownRight,
  Boxes,
  Copy,
  CornerUpRight,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Trash2,
  Ungroup,
  Unlink,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useStudioStore } from '../../store/useStudioStore';

interface FloatingNodeToolbarProps {
  nodeId: string;
  selected: boolean;
  isPlaceholder: boolean;
  isPinned: boolean;
  childDiagramId: string | null;
  hasParent: boolean;
  componentName?: string;
}

export function FloatingNodeToolbar({
  nodeId,
  selected,
  isPlaceholder,
  isPinned,
  childDiagramId,
  hasParent,
  componentName,
}: FloatingNodeToolbarProps) {
  const nodes = useStudioStore((s) => s.nodes);
  const modelPickerNodeId = useStudioStore((s) => s.modelPickerNodeId);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const openInspectorForNode = useStudioStore((s) => s.openInspectorForNode);
  const startPendingConnection = useStudioStore((s) => s.startPendingConnection);
  const removeNodeFromDiagram = useStudioStore((s) => s.removeNodeFromDiagram);
  const updateNodePlacement = useStudioStore((s) => s.updateNodePlacement);
  const duplicateNodes = useStudioStore((s) => s.duplicateNodes);
  const unlinkNodeComponent = useStudioStore((s) => s.unlinkNodeComponent);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const createDiagram = useStudioStore((s) => s.createDiagram);
  const openDiagram = useStudioStore((s) => s.openDiagram);

  const [moreOpen, setMoreOpen] = useState(false);

  const isLinkedShared = useMemo(() => {
    const current = nodes.find((n) => n.id === nodeId);
    const compId = current?.data.componentId;
    if (!compId) return false;
    const sameCanvasCount = nodes.filter((n) => n.data.componentId === compId).length;
    const diagramCount = current.data.component?.usage_count ?? 1;
    return sameCanvasCount > 1 || diagramCount > 1;
  }, [nodes, nodeId]);

  useEffect(() => {
    if (!selected) setMoreOpen(false);
  }, [selected]);

  const pickerOpen = modelPickerNodeId === nodeId;
  const visible = selected || pickerOpen;

  const handleCreateChildDiagram = async () => {
    if (!activeDiagram) return;
    const title = `${componentName || 'Component'} — Detail`;
    const created = await createDiagram(title, activeDiagram.id, nodeId);
    updateNodePlacement(nodeId, { childDiagramId: created.id });
    await openDiagram(created.id);
  };

  return (
    <NodeToolbar
      nodeId={nodeId}
      isVisible={visible}
      position={Position.Top}
      offset={10}
      className="z-40"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="nodrag nopan relative flex items-center gap-0.5 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-[0_4px_14px_rgba(15,23,42,0.1)]"
      >
        {isPlaceholder ? (
          <button
            type="button"
            onClick={() => setModelPickerNodeId(pickerOpen ? null : nodeId)}
            title="Pick an Azure service or reuse an existing component"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
              pickerOpen
                ? 'bg-[#0078D4]/10 text-[#0078D4]'
                : 'text-[#0078D4] hover:bg-[#F8FAFC]'
            }`}
          >
            <Boxes className="h-4 w-4" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => startPendingConnection(nodeId)}
              title="Connect arrow to another service (A)"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[#0078D4] bg-[#0078D4]/[0.07] hover:bg-[#0078D4]/[0.14] transition-colors cursor-pointer"
            >
              <CornerUpRight className="h-3.5 w-3.5" />
              <span>Connect</span>
            </button>

            <button
              type="button"
              onClick={() => openInspectorForNode(nodeId)}
              title="Edit properties in Inspector (E)"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => removeNodeFromDiagram(nodeId)}
          title="Remove from diagram (Delete)"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475569] hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>

        {/* Only show direct drill-down button when a child diagram is already linked */}
        {!isPlaceholder && childDiagramId && (
          <button
            type="button"
            onClick={() => void openDiagram(childDiagramId)}
            title="Open linked C4 child diagram"
            className="inline-flex h-7 items-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0078D4] transition-colors cursor-pointer"
          >
            <span>Open</span>
            <ArrowDownRight className="h-3.5 w-3.5" />
          </button>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            title="More actions"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>

          {moreOpen && (
            <div className="absolute right-0 top-9 z-50 w-56 rounded-lg border border-[#E5E7EB] bg-white p-1 shadow-lg">
              {!isPlaceholder && isLinkedShared && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    void unlinkNodeComponent(nodeId);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium text-amber-800 hover:bg-amber-50 cursor-pointer"
                >
                  <Unlink className="h-3.5 w-3.5 text-amber-700" />
                  Make independent (Unlink)
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setModelPickerNodeId(nodeId);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Boxes className="h-3.5 w-3.5 text-[#0078D4]" />
                Swap / link component
              </button>

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  void duplicateNodes([nodeId]);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 text-[#475569]" />
                Duplicate block
              </button>

              {!isPlaceholder && !childDiagramId && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    void handleCreateChildDiagram();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-[#475569]" />
                  Create C4 sub-diagram
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  updateNodePlacement(nodeId, { isPinned: !isPinned });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                {isPinned ? (
                  <>
                    <PinOff className="h-3.5 w-3.5 text-[#475569]" />
                    Unpin position
                  </>
                ) : (
                  <>
                    <Pin className="h-3.5 w-3.5 text-[#475569]" />
                    Pin position
                  </>
                )}
              </button>

              {hasParent && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    updateNodePlacement(nodeId, { parentId: undefined });
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <Ungroup className="h-3.5 w-3.5 text-[#475569]" />
                  Detach from group
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </NodeToolbar>
  );
}
