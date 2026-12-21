import { type NodeProps, NodeResizer } from '@xyflow/react';
import { ArrowDownRight, Layers, Pin } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import type { StudioNode } from '../../types/canvas';
import { FloatingNodeToolbar } from './FloatingNodeToolbar';
import { ModelPickerPopover } from './ModelPickerPopover';
import { PerimeterHandles } from './PerimeterHandles';

function ServiceNodeComponent({ id, data, selected, width, height, parentId }: NodeProps<StudioNode>) {
  const iconMap = useStudioStore((s) => s.iconMap);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const activeTool = useStudioStore((s) => s.activeTool);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const isEditing = useStudioStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useStudioStore((s) => s.setEditingNodeId);
  const updateComponent = useStudioStore((s) => s.updateComponent);

  const comp = data.component;
  const isPlaceholder = Boolean(data.isPlaceholder || !comp);
  const isArrowMode = activeTool === 'arrow';
  const resolvedW = width ?? 196;
  const resolvedH = height ?? 68;

  const [draftName, setDraftName] = useState(comp?.name || '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing && comp) {
      setDraftName(comp.name || '');
      const t = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 10);
      return () => clearTimeout(t);
    }
  }, [isEditing, comp?.id]);

  const commitInlineName = () => {
    if (!comp) {
      setEditingNodeId(null);
      return;
    }
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== comp.name) {
      void updateComponent(comp.id, { name: trimmed });
    }
    setEditingNodeId(null);
  };

  const icon = comp
    ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure')
    : iconMap.get('generic-azure');
  const iconSrc = icon?.path || '/azure-icons/generic-azure.svg';
  const name = comp?.name || 'Placeholder text';
  const subtitleParts = [comp?.sku, comp?.region].filter(Boolean);
  const subtitle =
    subtitleParts.length > 0 ? subtitleParts.join(' · ') : icon?.name || 'Azure Service';
  const usageCount = comp?.usage_count ?? 1;

  return (
    <div
      onClick={() => {
        if (isPlaceholder) setModelPickerNodeId(id);
      }}
      className={`studio-node group relative flex h-full w-full flex-col justify-between rounded-lg bg-white px-3 py-2 transition-all duration-150 ${
        selected
          ? 'is-selected border-[1.5px] border-[#0078D4] shadow-[0_0_0_2px_rgba(0,120,212,0.12),0_2px_8px_rgba(15,23,42,0.06)]'
          : isPlaceholder
            ? 'border border-[#CBD5E1] shadow-[0_2px_8px_rgba(15,23,42,0.06)] hover:border-[#0078D4]'
            : 'border border-[#CBD5E1] shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-[#94A3B8] hover:shadow-[0_2px_6px_rgba(15,23,42,0.06)]'
      }`}
    >
      <NodeResizer
        isVisible={selected && !isArrowMode}
        minWidth={140}
        minHeight={48}
        lineClassName="!border-[#0078D4]"
        handleClassName="!h-2 !w-2 !rounded-[2px] !border-[#0078D4] !bg-white"
      />

      <PerimeterHandles
        nodeId={id}
        width={resolvedW}
        height={resolvedH}
        isArrowMode={isArrowMode}
      />

      <FloatingNodeToolbar
        nodeId={id}
        selected={Boolean(selected)}
        isPlaceholder={isPlaceholder}
        isPinned={data.isPinned}
        childDiagramId={data.childDiagramId}
        hasParent={Boolean(parentId)}
        componentName={comp?.name}
      />

      <ModelPickerPopover nodeId={id} isGroup={false} />

      {isPlaceholder ? (
        <div className="flex h-full items-center px-1">
          <span className="text-[12px] italic text-[#94A3B8] select-none">
            Placeholder text
          </span>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2.5 min-w-0">
            <img
              src={iconSrc}
              alt={name}
              className="mt-0.5 h-6 w-6 shrink-0 object-contain select-none pointer-events-none"
              draggable={false}
            />
            <div className="min-w-0 flex-1">
              {isEditing ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitInlineName}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitInlineName();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingNodeId(null);
                    }
                  }}
                  aria-label="Rename Azure service"
                  className="nodrag nopan w-full rounded border border-[#0078D4] bg-white px-1 py-0 text-[12.5px] font-semibold leading-tight text-[#0F172A] focus:outline-none"
                />
              ) : (
                <div className="truncate text-[12.5px] font-semibold leading-tight tracking-[-0.01em] text-[#0F172A]">
                  {name}
                </div>
              )}
              <div className="mt-0.5 truncate text-[10.5px] leading-tight text-[#64748B]">
                {subtitle}
              </div>
            </div>

            {data.isPinned && (
              <span
                title="Pinned position"
                className="mt-0.5 shrink-0 text-[#94A3B8]"
              >
                <Pin className="h-3 w-3" />
              </span>
            )}
          </div>

          {(data.childDiagramId || usageCount > 1) && resolvedH >= 64 && (
            <div className="mt-1.5 flex items-center justify-between gap-1.5 pt-1 border-t border-[#F1F5F9]">
              <div className="flex items-center gap-1">
                {usageCount > 1 && (
                  <span
                    title={`Shared across ${usageCount} diagrams`}
                    className="inline-flex items-center gap-0.5 rounded bg-[#F8FAFC] px-1.5 py-0.2 text-[9.5px] font-medium text-[#64748B] border border-[#E5E7EB]"
                  >
                    <Layers className="h-2.5 w-2.5" />
                    {usageCount}
                  </span>
                )}
              </div>

              {data.childDiagramId && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (data.childDiagramId) void openDiagram(data.childDiagramId);
                  }}
                  title="Drill down into child C4 diagram"
                  className="nodrag inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[#0078D4] bg-[#0078D4]/[0.07] hover:bg-[#0078D4]/[0.14] transition-colors cursor-pointer"
                >
                  Drill down
                  <ArrowDownRight className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export const ServiceNode = memo(ServiceNodeComponent);
