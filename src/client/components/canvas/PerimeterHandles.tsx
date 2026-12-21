import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { memo, useEffect, useMemo } from 'react';

interface PerimeterHandlesProps {
  nodeId: string;
  width: number;
  height: number;
  isArrowMode: boolean;
}

/**
 * Generates evenly spaced perimeter anchor dots along all four edges of a node
 * (matching Revision.app's Storage Account / Private Link parallel connector dots).
 * Uses odd counts so the exact center handle keeps canonical IDs ('top', 'bottom', 'left', 'right').
 */
function computeAnchorOffsets(lengthPx: number, spacingPx = 76, maxCount = 11): number[] {
  const raw = Math.max(1, Math.min(maxCount, Math.floor(lengthPx / spacingPx)));
  const count = raw % 2 === 0 ? Math.min(maxCount, raw + 1) : raw;
  if (count === 1) return [50];
  const step = 100 / (count + 1);
  return Array.from({ length: count }, (_, idx) => Number(((idx + 1) * step).toFixed(2)));
}

function getHandleId(side: 'top' | 'bottom' | 'left' | 'right', idx: number, total: number): string {
  const mid = Math.floor(total / 2);
  if (idx === mid) return side;
  return `${side}-${idx}`;
}

function PerimeterHandlesComponent({
  nodeId,
  width,
  height,
  isArrowMode,
}: PerimeterHandlesProps) {
  const updateNodeInternals = useUpdateNodeInternals();

  const horizontalPercents = useMemo(() => computeAnchorOffsets(width, 76, 11), [width]);
  const verticalPercents = useMemo(() => computeAnchorOffsets(height, 72, 7), [height]);

  useEffect(() => {
    updateNodeInternals(nodeId);
  }, [nodeId, horizontalPercents.length, verticalPercents.length, updateNodeInternals]);

  const handleClass = isArrowMode
    ? 'perimeter-handle is-arrow-mode'
    : 'perimeter-handle';

  return (
    <>
      {horizontalPercents.map((pct, idx) => (
        <Handle
          key={`t-${idx}`}
          id={getHandleId('top', idx, horizontalPercents.length)}
          type="source"
          position={Position.Top}
          style={{ left: `${pct}%` }}
          className={handleClass}
        />
      ))}
      {horizontalPercents.map((pct, idx) => (
        <Handle
          key={`b-${idx}`}
          id={getHandleId('bottom', idx, horizontalPercents.length)}
          type="source"
          position={Position.Bottom}
          style={{ left: `${pct}%` }}
          className={handleClass}
        />
      ))}
      {verticalPercents.map((pct, idx) => (
        <Handle
          key={`l-${idx}`}
          id={getHandleId('left', idx, verticalPercents.length)}
          type="source"
          position={Position.Left}
          style={{ top: `${pct}%` }}
          className={handleClass}
        />
      ))}
      {verticalPercents.map((pct, idx) => (
        <Handle
          key={`r-${idx}`}
          id={getHandleId('right', idx, verticalPercents.length)}
          type="source"
          position={Position.Right}
          style={{ top: `${pct}%` }}
          className={handleClass}
        />
      ))}
    </>
  );
}

export const PerimeterHandles = memo(PerimeterHandlesComponent);
