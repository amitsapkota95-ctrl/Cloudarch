import { toPng, toSvg } from 'html-to-image';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileCode2,
  Film,
  Image as ImageIcon,
  Loader2,
  Smartphone,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReelOverlayJson } from '../../shared/types';
import { useStudioStore } from '../store/useStudioStore';

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'azure-reel'
  );
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function ReelExportModal() {
  const reelModalOpen = useStudioStore((s) => s.reelModalOpen);
  const setReelModalOpen = useStudioStore((s) => s.setReelModalOpen);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const iconMap = useStudioStore((s) => s.iconMap);
  const showToast = useStudioStore((s) => s.showToast);

  const exportStageRef = useRef<HTMLDivElement>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState<'png' | 'svg' | null>(null);
  const [copied, setCopied] = useState(false);

  // Candidate service/group nodes (excluding notes)
  const candidateNodes = useMemo(
    () => nodes.filter((n) => n.data.nodeType !== 'note'),
    [nodes]
  );

  // Initialize selection from canvas multi-selection (if 2-5 selected) or first 3 service nodes
  useEffect(() => {
    if (!reelModalOpen) return;
    setCopied(false);
    const canvasSelected = candidateNodes.filter((n) => n.selected).map((n) => n.id);
    if (canvasSelected.length >= 2 && canvasSelected.length <= 5) {
      setSelectedIds(canvasSelected);
    } else if (canvasSelected.length > 5) {
      setSelectedIds(canvasSelected.slice(0, 5));
    } else {
      const services = candidateNodes.filter((n) => n.data.nodeType === 'service');
      const defaults = (services.length >= 2 ? services : candidateNodes)
        .slice(0, Math.min(4, candidateNodes.length))
        .map((n) => n.id);
      setSelectedIds(defaults);
    }
  }, [reelModalOpen, candidateNodes]);

  const selectedNodes = useMemo(
    () => selectedIds.map((id) => candidateNodes.find((n) => n.id === id)).filter(Boolean) as typeof candidateNodes,
    [selectedIds, candidateNodes]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const relevantEdges = useMemo(
    () => edges.filter((e) => selectedIdSet.has(e.source) && selectedIdSet.has(e.target)),
    [edges, selectedIdSet]
  );

  const reelJson: ReelOverlayJson = useMemo(
    () => ({
      format: '9:16-reel',
      diagramTitle: activeDiagram?.title || 'Azure Architecture',
      exportedAt: new Date().toISOString(),
      nodes: selectedNodes.map((n) => {
        const comp = n.data.component;
        const icon = comp
          ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure')
          : iconMap.get('generic-azure');
        return {
          id: n.id,
          name: comp?.name || n.id,
          iconPath: icon?.path || '/azure-icons/generic-azure.svg',
          sku: comp?.sku || null,
        };
      }),
      edges: relevantEdges.map((e) => ({
        from: e.source,
        to: e.target,
        label: typeof e.label === 'string' ? e.label : null,
      })),
    }),
    [activeDiagram?.title, selectedNodes, relevantEdges, iconMap]
  );

  if (!reelModalOpen) return null;

  const isValidSelection = selectedNodes.length >= 2 && selectedNodes.length <= 5;

  const toggleNode = (nodeId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(nodeId)) {
        return prev.filter((id) => id !== nodeId);
      }
      if (prev.length >= 5) {
        showToast('9:16 Reel mode supports up to 5 nodes for crisp readability', 'info');
        return prev;
      }
      return [...prev, nodeId];
    });
  };

  const handleExportTransparentImage = async (kind: 'png' | 'svg') => {
    if (!exportStageRef.current || !isValidSelection) return;
    setExporting(kind);
    try {
      const filename = `${slugify(activeDiagram?.title || 'azure-reel')}-9x16-overlay.${kind}`;
      if (kind === 'png') {
        const dataUrl = await toPng(exportStageRef.current, {
          backgroundColor: undefined,
          pixelRatio: 3,
          cacheBust: true,
        });
        triggerDownload(dataUrl, filename);
        showToast('Exported transparent 9:16 PNG overlay', 'success');
      } else {
        const dataUrl = await toSvg(exportStageRef.current, {
          backgroundColor: 'transparent',
          cacheBust: true,
        });
        triggerDownload(dataUrl, filename);
        showToast('Exported transparent 9:16 SVG overlay', 'success');
      }
    } catch (err) {
      showToast(`Export failed: ${(err as Error).message}`, 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(reelJson, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${slugify(activeDiagram?.title || 'azure-reel')}-hyperframes.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Downloaded Hyperframes / Remotion JSON', 'success');
  };

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(JSON.stringify(reelJson, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    showToast('Copied Hyperframes JSON to clipboard', 'success');
  };

  // Compute clean horizontal flow layout inside the top-of-head 9:16 overlay box
  const nameById = new Map(selectedNodes.map((n) => [n.id, n.data.component?.name || n.id]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4 backdrop-blur-[1px]">
      <div
        id="reel-export-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reel-modal-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-[#E5E7EB] bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0078D4]/10 text-[#0078D4]">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 id="reel-modal-title" className="text-[14px] font-semibold text-[#0F172A]">
                9:16 Reel &amp; Hyperframes Export
              </h2>
              <p className="text-[11.5px] text-[#64748B]">
                Select 2–5 nodes for transparent top-of-head vertical video overlays or Remotion JSON
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={() => setReelModalOpen(false)}
            className="rounded p-1 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main 2-column content */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
          {/* Left: Node Selector (2–5 nodes) + JSON Preview */}
          <div className="studio-scroll flex flex-col gap-4 overflow-y-auto border-b border-[#E5E7EB] p-5 md:col-span-5 md:border-b-0 md:border-r">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#0F172A]">
                  Spotlight Nodes (2–5)
                </span>
                <span
                  className={`font-mono-meta rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                    isValidSelection
                      ? 'bg-[#0078D4]/10 text-[#0078D4]'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {selectedNodes.length} / 5 selected
                </span>
              </div>

              <div className="studio-scroll max-h-52 space-y-1 overflow-y-auto pr-1">
                {candidateNodes.map((node) => {
                  const comp = node.data.component;
                  const icon = comp
                    ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure')
                    : iconMap.get('generic-azure');
                  const checked = selectedIdSet.has(node.id);
                  return (
                    <label
                      key={node.id}
                      className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-[12px] transition-colors cursor-pointer ${
                        checked
                          ? 'border-[#0078D4] bg-[#0078D4]/[0.04]'
                          : 'border-[#E5E7EB] bg-white hover:bg-[#FAFAFA]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleNode(node.id)}
                        className="h-3.5 w-3.5 accent-[#0078D4] cursor-pointer"
                      />
                      <img
                        src={icon?.path || '/azure-icons/generic-azure.svg'}
                        alt={comp?.name || 'Azure'}
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[#0F172A]">
                          {comp?.name || node.id}
                        </div>
                        {comp?.sku && (
                          <div className="font-mono-meta truncate text-[10px] text-[#64748B]">
                            {comp.sku}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
              {!isValidSelection && (
                <p className="mt-1.5 text-[11px] text-amber-700">
                  Select between 2 and 5 nodes to enable transparent overlay &amp; Hyperframes export.
                </p>
              )}
            </div>

            {/* Structured JSON preview */}
            <div className="flex flex-1 flex-col">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#0F172A]">
                  Hyperframes / Remotion JSON
                </span>
                <button
                  type="button"
                  disabled={!isValidSelection}
                  onClick={() => void handleCopyJson()}
                  className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer"
                >
                  {copied ? <Check className="h-3 w-3 text-[#0078D4]" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="font-mono-meta studio-scroll max-h-48 flex-1 overflow-auto rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] p-3 text-[10.5px] leading-relaxed text-[#334155]">
                {JSON.stringify(reelJson, null, 2)}
              </pre>
            </div>
          </div>

          {/* Right: 9:16 Vertical Top-of-Head Overlay Stage */}
          <div className="flex flex-col items-center justify-center bg-[#FAFAFA] p-5 md:col-span-7">
            <div className="mb-2 flex items-center gap-2 text-[11px] text-[#64748B]">
              <span>9:16 Vertical Video Preview</span>
              <span>·</span>
              <span>Transparent alpha export (no grid / chrome)</span>
            </div>

            {/* Simulated 9:16 frame with subtle checkerboard showing transparency */}
            <div
              className="relative flex aspect-[9/16] h-[440px] flex-col rounded-2xl border border-[#CBD5E1] shadow-sm overflow-hidden"
              style={{
                backgroundImage:
                  'linear-gradient(45deg, #EFEFEF 25%, transparent 25%), linear-gradient(-45deg, #EFEFEF 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #EFEFEF 75%), linear-gradient(-45deg, transparent 75%, #EFEFEF 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                backgroundColor: '#FFFFFF',
              }}
            >
              {/* Safe zone label (outside export DOM ref!) */}
              <div className="pointer-events-none px-3 pt-2.5 text-center text-[9.5px] font-medium uppercase tracking-wider text-[#94A3B8]">
                Top-of-Head Overlay Zone
              </div>

              {/* PURE EXPORTABLE OVERLAY DOM (transparent, zero grid, zero chrome) */}
              <div
                ref={exportStageRef}
                className="flex flex-col items-center justify-center px-3.5 py-3"
                style={{ backgroundColor: 'transparent' }}
              >
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {selectedNodes.map((node, idx) => {
                    const comp = node.data.component;
                    const icon = comp
                      ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure')
                      : iconMap.get('generic-azure');
                    const edgeToNext =
                      idx < selectedNodes.length - 1
                        ? relevantEdges.find(
                            (e) =>
                              (e.source === node.id && e.target === selectedNodes[idx + 1].id) ||
                              (e.target === node.id && e.source === selectedNodes[idx + 1].id)
                          )
                        : null;

                    return (
                      <div key={node.id} className="flex items-center gap-1.5">
                        <div className="flex flex-col items-center rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 shadow-[0_2px_8px_rgba(15,23,42,0.08)] min-w-[78px] max-w-[104px]">
                          <img
                            src={icon?.path || '/azure-icons/generic-azure.svg'}
                            alt={comp?.name || 'Azure'}
                            className="h-7 w-7 object-contain"
                          />
                          <span className="mt-1.5 max-w-[92px] truncate text-center text-[10px] font-semibold text-[#0F172A]">
                            {comp?.name || node.id}
                          </span>
                          {comp?.sku && (
                            <span className="font-mono-meta mt-0.5 max-w-[92px] truncate text-center text-[8.5px] text-[#64748B]">
                              {comp.sku}
                            </span>
                          )}
                        </div>

                        {idx < selectedNodes.length - 1 && edgeToNext && (
                          <div className="flex flex-col items-center">
                            <ArrowRight className="h-3.5 w-3.5 text-[#0078D4]" />
                            {edgeToNext.label && (
                              <span className="mt-0.5 max-w-[64px] truncate rounded-full border border-[#E5E7EB] bg-white px-1.5 py-0.2 text-[8px] font-medium text-[#475569]">
                                {String(edgeToNext.label)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Extra cross-edges summary pills if non-adjacent selected nodes connect */}
                {relevantEdges.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1">
                    {relevantEdges.slice(0, 4).map((edge) => (
                      <span
                        key={edge.id}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-white/95 px-2 py-0.5 text-[8.5px] font-medium text-[#334155] shadow-2xs"
                      >
                        <span className="max-w-[64px] truncate">{nameById.get(edge.source)}</span>
                        <span className="text-[#0078D4]">→</span>
                        <span className="max-w-[64px] truncate">{nameById.get(edge.target)}</span>
                        {edge.label && (
                          <span className="text-[#64748B]">· {String(edge.label)}</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Visual speaker headroom guide (outside exportStageRef) */}
              <div className="pointer-events-none mt-auto flex flex-1 flex-col items-center justify-end border-t border-dashed border-[#CBD5E1] pb-6 text-center">
                <div className="h-14 w-14 rounded-full border border-dashed border-[#CBD5E1] bg-white/40" />
                <div className="mt-1.5 h-10 w-24 rounded-t-full border-x border-t border-dashed border-[#CBD5E1] bg-white/40" />
                <span className="mt-2 text-[9.5px] text-[#94A3B8]">
                  Speaker framing safe area (not exported)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] bg-[#FAFAFA] px-5 py-3 rounded-b-xl">
          <span className="text-[11.5px] text-[#64748B]">
            Exports only the top overlay cards with transparent alpha background.
          </span>
          <div className="flex items-center gap-2">
            <button
              id="reel-download-json-btn"
              type="button"
              disabled={!isValidSelection}
              onClick={handleDownloadJson}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
            >
              <Film className="h-3.5 w-3.5 text-[#0078D4]" />
              Hyperframes JSON
            </button>
            <button
              id="reel-download-svg-btn"
              type="button"
              disabled={!isValidSelection || exporting !== null}
              onClick={() => void handleExportTransparentImage('svg')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
            >
              {exporting === 'svg' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5 text-[#475569]" />
              )}
              Transparent SVG
            </button>
            <button
              id="reel-download-png-btn"
              type="button"
              disabled={!isValidSelection || exporting !== null}
              onClick={() => void handleExportTransparentImage('png')}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0078D4] px-3.5 text-[12px] font-medium text-white hover:bg-[#0066B4] disabled:opacity-40 cursor-pointer"
            >
              {exporting === 'png' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5" />
              )}
              <Download className="h-3 w-3" />
              Transparent PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
