import {
  CornerUpRight,
  MousePointer2,
  Redo2,
  Square,
  SquareDashed,
  Type,
  Undo2,
} from 'lucide-react';
import { useStore } from 'zustand';
import { useStudioStore } from '../../store/useStudioStore';
import type { CanvasTool } from '../../types/canvas';

interface ToolItem {
  id: CanvasTool;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TOOLS: ToolItem[] = [
  { id: 'select', label: 'Select / Pan', shortcut: 'V', icon: MousePointer2 },
  { id: 'box', label: 'Draw Component Box', shortcut: 'B', icon: Square },
  { id: 'group', label: 'Draw Dashed Group', shortcut: 'G', icon: SquareDashed },
  { id: 'arrow', label: 'Connect Arrow (Multi-Anchor)', shortcut: 'A', icon: CornerUpRight },
  { id: 'text', label: 'Add Note / Text', shortcut: 'T', icon: Type },
];

export function CanvasToolRail() {
  const activeTool = useStudioStore((s) => s.activeTool);
  const setActiveTool = useStudioStore((s) => s.setActiveTool);

  const pastLength = useStore(useStudioStore.temporal, (s) => s.pastStates.length);
  const futureLength = useStore(useStudioStore.temporal, (s) => s.futureStates.length);

  const handleUndo = () => {
    useStudioStore.temporal.getState().undo();
    void useStudioStore.getState().saveCanvasNow();
  };

  const handleRedo = () => {
    useStudioStore.temporal.getState().redo();
    void useStudioStore.getState().saveCanvasNow();
  };

  return (
    <div
      id="canvas-tool-rail"
      className="absolute left-3.5 top-3.5 z-30 flex flex-col items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.08)]"
    >
      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const isActive = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            id={`tool-${tool.id}-btn`}
            type="button"
            onClick={() => setActiveTool(tool.id)}
            title={`${tool.label} (${tool.shortcut})`}
            aria-label={`${tool.label} (${tool.shortcut})`}
            aria-pressed={isActive}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              isActive
                ? 'bg-[#0078D4] text-white shadow-2xs'
                : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}

      <div className="my-0.5 h-px w-5 bg-[#E5E7EB]" />

      <button
        type="button"
        onClick={handleUndo}
        disabled={pastLength === 0}
        title="Undo (Ctrl/Cmd + Z)"
        aria-label="Undo"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-30 cursor-pointer"
      >
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={handleRedo}
        disabled={futureLength === 0}
        title="Redo (Ctrl/Cmd + Shift + Z)"
        aria-label="Redo"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-30 cursor-pointer"
      >
        <Redo2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
