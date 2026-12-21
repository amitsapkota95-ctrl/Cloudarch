import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { memo, type MouseEvent, useEffect, useMemo } from 'react';
import { useStudioStore } from '../../store/useStudioStore';

interface PerimeterHandlesProps {
  nodeId: string;
  width: number;
  height: number;
  isArrowMode: boolean;
}

/**
 * Generates evenly spaced perimeter anchor dots along all four edges of a node.
 * Center handles keep canonical IDs ('top', 'bottom', 'left', 'right') and are marked
 * with 'primary-handle' so they are always easy to grab when hovering or selecting a card,
 * while Arrow mode reveals the full multi-anchor perimeter array.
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
  const pendingConnection = useStudioStore((s) => s.pendingConnection);
  const startPendingConnection = useStudioStore((s) => s.startPendingConnection);
  const completePendingConnection = useStudioStore((s) => s.completePendingConnection);

  const horizontalPercents = useMemo(() => computeAnchorOffsets(width, 76, 11), [width]);
  const verticalPercents = useMemo(() => computeAnchorOffsets(height, 72, 7), [height]);

  useEffect(() => {
    updateNodeInternals(nodeId);
  }, [nodeId, horizontalPercents.length, verticalPercents.length, updateNodeInternals]);

  const handleDotClick = (e: MouseEvent, handleId: string) => {
    e.stopPropagation();
    if (pendingConnection) {
      completePendingConnection(nodeId, handleId);
    } else {
      startPendingConnection(nodeId, handleId);
    }
  };

  const buildClass = (handleId: string, isPrimary: boolean) => {
    const isPendingSource =
      pendingConnection?.nodeId === nodeId && pendingConnection?.handleId === handleId;
    return [
      'perimeter-handle',
      isPrimary ? 'primary-handle' : 'secondary-handle',
      isArrowMode || Boolean(pendingConnection) ? 'is-arrow-mode' : '',
      isPendingSource ? 'is-pending-source' : '',
    ]
      .filter(Boolean)
      .join(' ');
  };

  return (
    <>
      {horizontalPercents.map((pct, idx) => {
        const id = getHandleId('top', idx, horizontalPercents.length);
        const isPrimary = id === 'top';
        return (
          <Handle
            key={`t-${idx}`}
            id={id}
            type="source"
            position={Position.Top}
            style={{ left: `${pct}%` }}
            className={buildClass(id, isPrimary)}
            onClick={(e) => handleDotClick(e, id)}
          />
        );
      })}
      {horizontalPercents.map((pct, idx) => {
        const id = getHandleId('bottom', idx, horizontalPercents.length);
        const isPrimary = id === 'bottom';
        return (
          <Handle
            key={`b-${idx}`}
            id={id}
            type="source"
            position={Position.Bottom}
            style={{ left: `${pct}%` }}
            className={buildClass(id, isPrimary)}
            onClick={(e) => handleDotClick(e, id)}
          />
        );
      })}
      {verticalPercents.map((pct, idx) => {
        const id = getHandleId('left', idx, verticalPercents.length);
        const isPrimary = id === 'left';
        return (
          <Handle
            key={`l-${idx}`}
            id={id}
            type="source"
            position={Position.Left}
            style={{ top: `${pct}%` }}
            className={buildClass(id, isPrimary)}
            onClick={(e) => handleDotClick(e, id)}
          />
        );
      })}
      {verticalPercents.map((pct, idx) => {
        const id = getHandleId('right', idx, verticalPercents.length);
        const isPrimary = id === 'right';
        return (
          <Handle
            key={`r-${idx}`}
            id={id}
            type="source"
            position={Position.Right}
            style={{ top: `${pct}%` }}
            className={buildClass(id, isPrimary)}
            onClick={(e) => handleDotClick(e, id)}
          />
        );
      })}
    </>
  );
}

export const PerimeterHandles = memo(PerimeterHandlesComponent);
