import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
} from '@xyflow/react';
import { memo } from 'react';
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
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
              zIndex: 30,
            }}
            className={`nodrag nopan rounded-full px-2.5 py-0.5 text-[10.5px] font-medium tracking-[-0.01em] shadow-[0_1px_2px_rgba(15,23,42,0.06)] transition-colors ${
              selected
                ? 'border border-[#0078D4] bg-white text-[#0078D4]'
                : 'border border-[#E5E7EB] bg-white text-[#334155]'
            }`}
          >
            {String(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const ArchitectureEdge = memo(ArchitectureEdgeComponent);
