import { useReactFlow, useViewport } from '@xyflow/react';
import { Check, History, Loader2, Maximize2, Minus, Plus } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';

export function CanvasBottomHud() {
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const activeTool = useStudioStore((s) => s.activeTool);
  const pendingConnection = useStudioStore((s) => s.pendingConnection);
  const { zoom } = useViewport();
  const { zoomIn, zoomOut, fitView, setViewport } = useReactFlow();

  const zoomPercent = Math.round(zoom * 100);

  return (
    <>
      {/* Bottom-left subtle save status pill (Revision.app style) */}
      <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-30 flex items-center gap-2">
        <div className="pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white/95 px-2.5 text-[11px] font-medium text-[#64748B] shadow-[0_1px_4px_rgba(15,23,42,0.05)] backdrop-blur-xs">
          {saveStatus === 'saving' ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-[#0078D4]" />
              <span>Saving to D1...</span>
            </>
          ) : saveStatus === 'dirty' ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              <span>Unsaved changes</span>
            </>
          ) : saveStatus === 'error' ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
              <span className="text-red-600">Save failed</span>
            </>
          ) : (
            <>
              <History className="h-3 w-3 text-[#94A3B8]" />
              <span>Updated now</span>
              <Check className="h-3 w-3 text-emerald-600" />
            </>
          )}
        </div>

        {/* Active drawing / connect mode hint pill */}
        {pendingConnection ? (
          <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#0078D4] bg-[#0078D4] px-3 text-[11px] font-medium text-white shadow-xs">
            Click any target service or anchor dot to connect · Esc to cancel
          </div>
        ) : activeTool !== 'select' ? (
          <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#0078D4]/30 bg-[#0078D4]/[0.06] px-2.5 text-[11px] font-medium text-[#0078D4]">
            {activeTool === 'box' && 'Click or drag to draw a component box · Esc to cancel'}
            {activeTool === 'group' && 'Click or drag to draw a dashed group · Esc to cancel'}
            {activeTool === 'arrow' && 'Click or drag between any two services or anchor dots · Esc to exit'}
            {activeTool === 'text' && 'Click or drag to place a note · Esc to cancel'}
          </div>
        ) : null}
      </div>

      {/* Bottom-right horizontal zoom & fit pill */}
      <div className="absolute bottom-3.5 right-3.5 z-30 flex items-center gap-1.5">
        <div className="flex h-8 items-center rounded-lg border border-[#E5E7EB] bg-white px-1 shadow-[0_1px_4px_rgba(15,23,42,0.05)]">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => zoomOut({ duration: 150 })}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 180 })}
            title="Reset zoom to 100%"
            className="font-mono-meta min-w-[44px] px-1 text-center text-[11px] font-medium text-[#334155] hover:text-[#0F172A] cursor-pointer"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => zoomIn({ duration: 150 })}
            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          aria-label="Fit diagram to screen"
          title="Fit diagram to screen"
          onClick={() => fitView({ padding: 0.16, duration: 220, maxZoom: 1.15 })}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#475569] shadow-[0_1px_4px_rgba(15,23,42,0.05)] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );
}
