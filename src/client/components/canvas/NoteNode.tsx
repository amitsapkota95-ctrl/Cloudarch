import { type NodeProps, NodeResizer } from '@xyflow/react';
import { Pin, StickyNote } from 'lucide-react';
import { memo } from 'react';
import { parseMetadata } from '../../../shared/types';
import type { StudioNode } from '../../types/canvas';
import { FloatingNodeToolbar } from './FloatingNodeToolbar';

function NoteNodeComponent({ id, data, selected, parentId }: NodeProps<StudioNode>) {
  const comp = data.component;
  const meta = parseMetadata(comp?.metadata_json);

  const toneClasses =
    meta.tone === 'slate'
      ? 'bg-[#F8FAFC] border-[#CBD5E1]'
      : meta.tone === 'azure'
        ? 'bg-[#F0F7FC] border-[#BDD9F0]'
        : 'bg-[#FFFDF5] border-[#E7DEC3]';

  return (
    <div
      className={`studio-node relative h-full w-full rounded-lg border px-3 py-2.5 transition-all duration-150 ${toneClasses} ${
        selected
          ? 'is-selected !border-[#0078D4] shadow-[0_0_0_2px_rgba(0,120,212,0.14)]'
          : 'shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
      }`}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={160}
        minHeight={72}
        lineClassName="!border-[#0078D4]"
        handleClassName="!h-2 !w-2 !rounded-[2px] !border-[#0078D4] !bg-white"
      />
      <FloatingNodeToolbar
        nodeId={id}
        selected={Boolean(selected)}
        isPlaceholder={false}
        isPinned={data.isPinned}
        childDiagramId={null}
        hasParent={Boolean(parentId)}
        componentName={comp?.name}
      />
      <div className="flex items-center justify-between gap-1.5 mb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <StickyNote className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
          <span className="truncate text-[11.5px] font-semibold text-[#0F172A]">
            {comp?.name || 'Note'}
          </span>
        </div>
        {data.isPinned && <Pin className="h-3 w-3 shrink-0 text-[#64748B]" />}
      </div>
      <p className="text-[11.5px] leading-[1.45] text-[#475569] whitespace-pre-wrap break-words">
        {meta.notes || 'Click Edit (pencil) to write architecture notes.'}
      </p>
    </div>
  );
}

export const NoteNode = memo(NoteNodeComponent);
