import { Panel } from '@xyflow/react';
import { useStudioStore } from '../../store/useStudioStore';

/** Microsoft WAF-style legend + diagram metadata (title, last updated). */
export function DiagramLegend() {
  const diagram = useStudioStore((s) => s.activeDiagram);
  if (!diagram) return null;
  const updated = (diagram as { updated_at?: string }).updated_at;
  return (
    <Panel position="top-right" className="!m-3">
      <div
        id="diagram-legend"
        className="w-52 rounded-lg border border-[#E5E7EB] bg-white/95 p-3 text-[11px] text-[#0F172A] shadow-sm"
      >
        <div className="truncate text-xs font-semibold">{diagram.title}</div>
        {updated && (
          <div className="mb-2 text-[10px] text-slate-500">
            Updated {new Date(updated.includes('Z') ? updated : updated + 'Z').toLocaleString()}
          </div>
        )}
        <div className="mt-2 space-y-1.5">
          <Row label="Network / data flow" color="#0078D4" dashed />
          <Row label="Structural / governance" color="#64748B" />
        </div>
        <div className="mt-2 text-[10px] text-slate-500">
          Arrows point from initiator → dependency.
        </div>
      </div>
    </Panel>
  );
}

function Row({ label, color, dashed }: { label: string; color: string; dashed?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <svg width="28" height="8">
        <line x1="0" y1="4" x2="22" y2="4" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '4 2' : undefined} />
        <polygon points="22,0 28,4 22,8" fill={color} />
      </svg>
      <span>{label}</span>
    </div>
  );
}
