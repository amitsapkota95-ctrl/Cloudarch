import { type NodeProps, NodeResizer } from '@xyflow/react';
import { ArrowDownRight, Pin } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { parseMetadata } from '../../../shared/types';
import { useStudioStore } from '../../store/useStudioStore';
import type { StudioNode } from '../../types/canvas';
import { FloatingNodeToolbar } from './FloatingNodeToolbar';
import { ModelPickerPopover } from './ModelPickerPopover';
import { PerimeterHandles } from './PerimeterHandles';

const GROUP_KIND_LABEL: Record<string, string> = {
  tenant: 'Entra Tenant',
  subscription: 'Subscription',
  'resource-group': 'Resource Group',
  vnet: 'Virtual Network',
  subnet: 'Subnet',
  zone: 'Availability Zone',
  boundary: 'Boundary',
};

function GroupNodeComponent({ id, data, selected, width, height, parentId }: NodeProps<StudioNode>) {
  const iconMap = useStudioStore((s) => s.iconMap);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const activeTool = useStudioStore((s) => s.activeTool);
  const hoveredGroupId = useStudioStore((s) => s.hoveredGroupId);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const isEditing = useStudioStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useStudioStore((s) => s.setEditingNodeId);
  const updateComponent = useStudioStore((s) => s.updateComponent);

  const comp = data.component;
  const isPlaceholder = Boolean(data.isPlaceholder || !comp);
  const isArrowMode = activeTool === 'arrow';
  const isDropTarget = hoveredGroupId === id;
  const resolvedW = width ?? 460;
  const resolvedH = height ?? 280;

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

  const meta = parseMetadata(comp?.metadata_json);
  const icon = comp
    ? iconMap.get(comp.icon_id) || iconMap.get('resource-groups')
    : iconMap.get('resource-groups');
  const iconSrc = icon?.path || '/azure-icons/generic-azure.svg';
  const kindLabel = GROUP_KIND_LABEL[meta.groupKind || 'boundary'] || icon?.name || 'Group';
  const subtitleParts = [kindLabel, comp?.sku, comp?.region].filter(Boolean);

  return (
    <div
      onClick={() => {
        if (isPlaceholder) setModelPickerNodeId(id);
      }}
      className={`studio-node relative h-full w-full rounded-xl transition-colors duration-150 ${
        isDropTarget
          ? 'border-[1.5px] border-dashed border-[#0078D4] bg-[#0078D4]/[0.035]'
          : selected
            ? 'is-selected border-[1.5px] border-dashed border-[#0078D4] bg-[#0078D4]/[0.02]'
            : 'border border-dashed border-[#94A3B8]/80 bg-white/40 hover:border-[#64748B]'
      }`}
    >
      <NodeResizer
        isVisible={selected && !isArrowMode}
        minWidth={200}
        minHeight={120}
        lineClassName="!border-[#0078D4]"
        handleClassName="!h-2.5 !w-2.5 !rounded-[2px] !border-[#0078D4] !bg-white"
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

      <ModelPickerPopover nodeId={id} isGroup={true} />

      {/* Revision.app airy top-left group header */}
      <div className="flex items-start justify-between gap-2 px-3 pt-2.5">
        {isPlaceholder ? (
          <span className="text-[12px] italic text-[#94A3B8] select-none">
            Placeholder group — select or create a component
          </span>
        ) : (
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <img
              src={iconSrc}
              alt={comp?.name || 'Group'}
              className="mt-0.5 h-5 w-5 shrink-0 object-contain pointer-events-none select-none"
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
                  aria-label="Rename Azure container"
                  className="nodrag nopan w-full max-w-[260px] rounded border border-[#0078D4] bg-white px-1.5 py-0 text-[12px] font-semibold leading-tight text-[#0F172A] focus:outline-none"
                />
              ) : (
                <div className="truncate text-[12px] font-semibold leading-tight tracking-[-0.01em] text-[#0F172A]">
                  {comp?.name || 'Azure Group'}
                </div>
              )}
              <div className="mt-0.5 truncate text-[10.5px] leading-tight text-[#64748B]">
                {subtitleParts.join(' · ')}
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {data.isPinned && (
            <span title="Pinned position" className="text-[#94A3B8]">
              <Pin className="h-3 w-3" />
            </span>
          )}
          {data.childDiagramId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (data.childDiagramId) void openDiagram(data.childDiagramId);
              }}
              className="nodrag inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-[#0078D4] bg-[#0078D4]/[0.07] hover:bg-[#0078D4]/[0.14] cursor-pointer"
            >
              Open
              <ArrowDownRight className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export const GroupNode = memo(GroupNodeComponent);
