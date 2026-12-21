import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
  useReactFlow,
} from '@xyflow/react';
import { memo, useEffect, useRef, useState } from 'react';
import { useStudioStore } from '../../store/useStudioStore';
import type { StudioEdge } from '../../types/canvas';

function ArchitectureEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  selected,
  markerEnd,
  data,
}: EdgeProps<StudioEdge>) {
  const isEditing = useStudioStore((s) => s.editingEdgeId === id);
  const setEditingEdgeId = useStudioStore((s) => s.setEditingEdgeId);
  const updateEdge = useStudioStore((s) => s.updateEdge);
  const setSelection = useStudioStore((s) => s.setSelection);
  const setContextMenu = useStudioStore((s) => s.setContextMenu);
  const { screenToFlowPosition } = useReactFlow();

  const [draftLabel, setDraftLabel] = useState(typeof label === 'string' ? label : '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing) {
      setDraftLabel(typeof label === 'string' ? label : '');
      const t = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 10);
      return () => clearTimeout(t);
    }
  }, [isEditing, label]);

  const commitLabel = () => {
    updateEdge(id, { label: draftLabel.trim() });
    setEditingEdgeId(null);
  };

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 6,
  });

  const isAzureSync = data?.sourceKind === 'azure_sync';
  const stroke = selected ? '#0078D4' : isAzureSync ? '#0078D4' : '#94A3B8';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: selected ? 2 : 1.5,
          opacity: selected ? 1 : isAzureSync ? 0.88 : 0.92,
        }}
      />
      {(label || isEditing) && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
              zIndex: isEditing ? 45 : 30,
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (!isEditing) setSelection(null, id, true);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditingEdgeId(id);
            }}
            onContextMenu={(e) => {
              if (isEditing) return;
              e.preventDefault();
              e.stopPropagation();
              const canvasEl = document.getElementById('studio-canvas-container');
              const rect = canvasEl?.getBoundingClientRect();
              const x = rect ? e.clientX - rect.left : e.clientX;
              const y = rect ? e.clientY - rect.top : e.clientY;
              setSelection(null, id, false);
              setContextMenu({
                kind: 'edge',
                x,
                y,
                flowPos: screenToFlowPosition({ x: e.clientX, y: e.clientY }),
                edgeId: id,
              });
            }}
            className={`nodrag nopan rounded-full text-[10.5px] font-medium tracking-[-0.01em] shadow-[0_1px_2px_rgba(15,23,42,0.06)] transition-colors ${
              isEditing
                ? 'border border-[#0078D4] bg-white px-1.5 py-0.5'
                : selected
                  ? 'border border-[#0078D4] bg-white px-2.5 py-0.5 text-[#0078D4] cursor-pointer'
                  : 'border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-[#334155] hover:border-[#0078D4] cursor-pointer'
            }`}
          >
            {isEditing ? (
              <input
                ref={inputRef}
                type="text"
                value={draftLabel}
                onChange={(e) => setDraftLabel(e.target.value)}
                onBlur={commitLabel}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitLabel();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditingEdgeId(null);
                  }
                }}
                placeholder="Label (e.g. VNet Peering)"
                aria-label="Edit connection label"
                className="w-32 bg-transparent text-center text-[10.5px] font-medium text-[#0F172A] focus:outline-none"
              />
            ) : (
              String(label)
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const ArchitectureEdge = memo(ArchitectureEdgeComponent);
