import { type NodeProps, NodeResizer } from '@xyflow/react';
import { Pin, StickyNote } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { parseMetadata, serializeMetadata } from '../../../shared/types';
import { useStudioStore } from '../../store/useStudioStore';
import type { StudioNode } from '../../types/canvas';
import { FloatingNodeToolbar } from './FloatingNodeToolbar';

function NoteNodeComponent({ id, data, selected, parentId }: NodeProps<StudioNode>) {
  const isEditing = useStudioStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useStudioStore((s) => s.setEditingNodeId);
  const updateComponent = useStudioStore((s) => s.updateComponent);

  const comp = data.component;
  const meta = parseMetadata(comp?.metadata_json);

  const [draftTitle, setDraftTitle] = useState(comp?.name || 'Note');
  const [draftNotes, setDraftNotes] = useState(meta.notes || '');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isEditing && comp) {
      const m = parseMetadata(comp.metadata_json);
      setDraftTitle(comp.name || 'Note');
      setDraftNotes(m.notes || '');
      const t = setTimeout(() => {
        textareaRef.current?.focus();
        textareaRef.current?.select();
      }, 10);
      return () => clearTimeout(t);
    }
  }, [isEditing, comp?.id]);

  const commitInlineNote = () => {
    if (!comp) {
      setEditingNodeId(null);
      return;
    }
    const nextTitle = draftTitle.trim() || 'Note';
    const nextMeta = serializeMetadata({ ...meta, notes: draftNotes });
    if (nextTitle !== comp.name || nextMeta !== comp.metadata_json) {
      void updateComponent(comp.id, { name: nextTitle, metadata_json: nextMeta });
    }
    setEditingNodeId(null);
  };

  const toneClasses =
    meta.tone === 'slate'
      ? 'bg-[#F8FAFC] border-[#CBD5E1]'
      : meta.tone === 'azure'
        ? 'bg-[#F0F7FC] border-[#BDD9F0]'
        : 'bg-[#FFFDF5] border-[#E7DEC3]';

  return (
    <div
      className={`studio-node relative flex h-full w-full flex-col rounded-lg border px-3 py-2.5 transition-all duration-150 ${toneClasses} ${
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
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <StickyNote className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
          {isEditing ? (
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  textareaRef.current?.focus();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingNodeId(null);
                }
              }}
              aria-label="Note title"
              className="nodrag nopan w-full rounded border border-[#0078D4]/70 bg-white/90 px-1 py-0 text-[11.5px] font-semibold text-[#0F172A] focus:outline-none"
            />
          ) : (
            <span className="truncate text-[11.5px] font-semibold text-[#0F172A]">
              {comp?.name || 'Note'}
            </span>
          )}
        </div>
        {data.isPinned && <Pin className="h-3 w-3 shrink-0 text-[#64748B]" />}
      </div>
      {isEditing ? (
        <textarea
          ref={textareaRef}
          value={draftNotes}
          onChange={(e) => setDraftNotes(e.target.value)}
          onBlur={commitInlineNote}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              commitInlineNote();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingNodeId(null);
            }
          }}
          aria-label="Note body"
          className="nodrag nopan nowheel min-h-[48px] w-full flex-1 resize-none rounded border border-[#0078D4]/70 bg-white/90 p-1 text-[11.5px] leading-[1.45] text-[#0F172A] focus:outline-none"
        />
      ) : (
        <p className="text-[11.5px] leading-[1.45] text-[#475569] whitespace-pre-wrap break-words">
          {meta.notes || 'Double-click to write architecture notes.'}
        </p>
      )}
    </div>
  );
}

export const NoteNode = memo(NoteNodeComponent);
