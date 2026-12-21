import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Download,
  FileCode2,
  Film,
  FolderPlus,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  PanelLeft,
  Redo2,
  Smartphone,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import {
  exportDiagramAsPng,
  exportDiagramAsReelJson,
  exportDiagramAsTransparentSvg,
} from '../lib/exporters';
import { useStudioStore } from '../store/useStudioStore';

export function TopBar() {
  const diagrams = useStudioStore((s) => s.diagrams);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const breadcrumbs = useStudioStore((s) => s.breadcrumbs);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const iconMap = useStudioStore((s) => s.iconMap);
  const sidebarOpen = useStudioStore((s) => s.sidebarOpen);
  const saveStatus = useStudioStore((s) => s.saveStatus);
  const isLayouting = useStudioStore((s) => s.isLayouting);

  const setSidebarOpen = useStudioStore((s) => s.setSidebarOpen);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const createDiagram = useStudioStore((s) => s.createDiagram);
  const deleteDiagram = useStudioStore((s) => s.deleteDiagram);
  const runAutoLayout = useStudioStore((s) => s.runAutoLayout);
  const setSyncModalOpen = useStudioStore((s) => s.setSyncModalOpen);
  const setReelModalOpen = useStudioStore((s) => s.setReelModalOpen);
  const showToast = useStudioStore((s) => s.showToast);

  // Zundo temporal undo/redo state
  const pastLength = useStore(useStudioStore.temporal, (s) => s.pastStates.length);
  const futureLength = useStore(useStudioStore.temporal, (s) => s.futureStates.length);

  const [diagramMenuOpen, setDiagramMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [newDiagramTitle, setNewDiagramTitle] = useState('');
  const [exporting, setExporting] = useState(false);

  const diagramMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (diagramMenuRef.current && !diagramMenuRef.current.contains(e.target as Node)) {
        setDiagramMenuOpen(false);
      }
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleUndo = () => {
    useStudioStore.temporal.getState().undo();
    void useStudioStore.getState().saveCanvasNow();
  };

  const handleRedo = () => {
    useStudioStore.temporal.getState().redo();
    void useStudioStore.getState().saveCanvasNow();
  };

  const handleCreateDiagram = async () => {
    const title = newDiagramTitle.trim();
    if (!title) return;
    const created = await createDiagram(title, null, null);
    setNewDiagramTitle('');
    setDiagramMenuOpen(false);
    await openDiagram(created.id);
  };

  const handleExport = async (kind: 'png' | 'svg' | 'reel') => {
    if (!activeDiagram) return;
    setExportMenuOpen(false);
    setExporting(true);
    try {
      if (kind === 'png') {
        await exportDiagramAsPng(nodes, activeDiagram.title);
        showToast('Exported PNG image', 'success');
      } else if (kind === 'svg') {
        await exportDiagramAsTransparentSvg(nodes, activeDiagram.title);
        showToast('Exported transparent SVG', 'success');
      } else {
        exportDiagramAsReelJson({
          diagram: activeDiagram,
          breadcrumbs,
          nodes,
          edges,
          iconMap,
        });
        showToast('Exported Reel JSON for Remotion / Hyperframes', 'success');
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] bg-white px-3">
      {/* Left: Sidebar toggle, Brand, Diagram switcher & C4 Breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          id="toggle-sidebar-btn"
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors cursor-pointer"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 pr-2 border-r border-[#E5E7EB]">
          <img
            src="/azure-icons/generic-azure.svg"
            alt="Azure Architecture Studio"
            className="h-5 w-5"
          />
          <h1 className="text-[13px] font-semibold tracking-[-0.015em] text-[#0F172A] whitespace-nowrap">
            Azure Architecture Studio
          </h1>
        </div>

        {/* Diagram Switcher + C4 Drill-Down Breadcrumbs */}
        <nav aria-label="C4 diagram hierarchy" className="flex min-w-0 items-center gap-1">
          <div className="relative" ref={diagramMenuRef}>
            <button
              id="diagram-switcher-btn"
              type="button"
              onClick={() => setDiagramMenuOpen((o) => !o)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#FAFAFA] px-2 text-[11.5px] font-medium text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              <span>Diagrams</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {diagramMenuOpen && (
              <div className="absolute left-0 top-9 z-50 w-72 rounded-lg border border-[#E5E7EB] bg-white p-2 shadow-lg">
                <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B]">
                  All Diagrams ({diagrams.length})
                </div>
                <div className="studio-scroll max-h-56 overflow-y-auto py-1">
                  {diagrams.map((d) => {
                    const isActive = d.id === activeDiagram?.id;
                    return (
                      <div
                        key={d.id}
                        className={`group flex items-center justify-between rounded-md px-2 py-1.5 text-[12px] ${
                          isActive
                            ? 'bg-[#0078D4]/[0.08] font-medium text-[#0078D4]'
                            : 'text-[#0F172A] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDiagramMenuOpen(false);
                            void openDiagram(d.id);
                          }}
                          className="flex flex-1 items-center gap-1.5 truncate text-left cursor-pointer"
                        >
                          {d.parent_diagram_id && (
                            <span className="text-[10px] text-[#94A3B8]">↳</span>
                          )}
                          <span className="truncate">{d.title}</span>
                          <span className="font-mono-meta text-[10px] text-[#94A3B8]">
                            ({d.node_count ?? 0})
                          </span>
                        </button>
                        {diagrams.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDiagramMenuOpen(false);
                              void deleteDiagram(d.id);
                            }}
                            title="Delete diagram"
                            className="opacity-0 group-hover:opacity-100 rounded p-1 text-[#94A3B8] hover:bg-red-50 hover:text-red-600 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-1.5 border-t border-[#F1F5F9] pt-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newDiagramTitle}
                      onChange={(e) => setNewDiagramTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleCreateDiagram();
                      }}
                      placeholder="New diagram title..."
                      className="h-7 flex-1 rounded-md border border-[#E5E7EB] px-2 text-[12px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0078D4] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCreateDiagram()}
                      disabled={!newDiagramTitle.trim()}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0078D4] px-2 text-[11.5px] font-medium text-white hover:bg-[#0066B4] disabled:opacity-40 cursor-pointer"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <ol className="flex min-w-0 items-center gap-0.5 pl-1">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <li key={crumb.id} className="flex min-w-0 items-center gap-0.5">
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />}
                  {isLast ? (
                    <span className="truncate max-w-[240px] rounded px-1.5 py-0.5 text-[12.5px] font-medium text-[#0F172A]">
                      {crumb.title}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void openDiagram(crumb.id)}
                      className="truncate max-w-[180px] rounded px-1.5 py-0.5 text-[12.5px] text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] transition-colors cursor-pointer"
                    >
                      {crumb.title}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {/* Right: Save Status, Undo/Redo, Auto-Layout (ELK), Sync Azure, Export */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Save Indicator */}
        <span
          className="hidden sm:inline-flex items-center gap-1.5 px-2 text-[11px] text-[#64748B]"
          title="Cloudflare D1 persistence status"
        >
          {saveStatus === 'saving' ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-[#0078D4]" />
              Saving
            </>
          ) : saveStatus === 'dirty' ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              Unsaved
            </>
          ) : saveStatus === 'error' ? (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
              Error
            </>
          ) : (
            <>
              <Check className="h-3 w-3 text-[#64748B]" />
              Saved
            </>
          )}
        </span>

        {/* Undo / Redo */}
        <div className="flex items-center rounded-md border border-[#E5E7EB] bg-white">
          <button
            id="undo-btn"
            type="button"
            onClick={handleUndo}
            disabled={pastLength === 0}
            title="Undo (Ctrl/Cmd + Z)"
            className="inline-flex h-7 w-7 items-center justify-center text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-35 cursor-pointer rounded-l-md"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <div className="h-4 w-px bg-[#E5E7EB]" />
          <button
            id="redo-btn"
            type="button"
            onClick={handleRedo}
            disabled={futureLength === 0}
            title="Redo (Ctrl/Cmd + Shift + Z)"
            className="inline-flex h-7 w-7 items-center justify-center text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-35 cursor-pointer rounded-r-md"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Auto-Layout (ELK) */}
        <button
          id="auto-layout-btn"
          type="button"
          disabled={isLayouting || nodes.length === 0}
          onClick={() => void runAutoLayout('RIGHT')}
          title="Run hierarchical ELK auto-layout (respects pinned nodes)"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-45 transition-colors cursor-pointer"
        >
          {isLayouting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0078D4]" />
          ) : (
            <LayoutGrid className="h-3.5 w-3.5 text-[#475569]" />
          )}
          <span>Auto-Layout (ELK)</span>
        </button>

        {/* Sync Azure (Primary Action) */}
        <button
          id="sync-azure-btn"
          type="button"
          onClick={() => setSyncModalOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0078D4] px-3 text-[12px] font-medium text-white hover:bg-[#0066B4] transition-colors cursor-pointer"
        >
          <CloudDownload className="h-3.5 w-3.5" />
          <span>Sync Azure</span>
        </button>

        {/* Export Dropdown */}
        <div className="relative" ref={exportMenuRef}>
          <button
            id="export-menu-btn"
            type="button"
            disabled={exporting}
            onClick={() => setExportMenuOpen((o) => !o)}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5 text-[#475569]" />
            )}
            <span>Export</span>
            <ChevronDown className="h-3 w-3 text-[#64748B]" />
          </button>

          {exportMenuOpen && (
            <div className="absolute right-0 top-9 z-50 w-56 rounded-lg border border-[#E5E7EB] bg-white p-1.5 shadow-lg">
              <button
                id="export-png-btn"
                type="button"
                onClick={() => void handleExport('png')}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <ImageIcon className="h-4 w-4 text-[#475569]" />
                <div>
                  <div className="font-medium">PNG Image</div>
                  <div className="text-[10.5px] text-[#64748B]">2x retina paper canvas</div>
                </div>
              </button>

              <button
                id="export-svg-btn"
                type="button"
                onClick={() => void handleExport('svg')}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <FileCode2 className="h-4 w-4 text-[#475569]" />
                <div>
                  <div className="font-medium">Transparent SVG</div>
                  <div className="text-[10.5px] text-[#64748B]">Vector export for slides & docs</div>
                </div>
              </button>

              <div className="my-1 border-t border-[#F1F5F9]" />

              <button
                id="export-reel-mode-btn"
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  setReelModalOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Smartphone className="h-4 w-4 text-[#0078D4]" />
                <div>
                  <div className="font-medium">9:16 Reel / Hyperframes</div>
                  <div className="text-[10.5px] text-[#64748B]">2–5 node transparent overlay</div>
                </div>
              </button>

              <button
                id="export-reel-btn"
                type="button"
                onClick={() => void handleExport('reel')}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Film className="h-4 w-4 text-[#475569]" />
                <div>
                  <div className="font-medium">Full Diagram Reel JSON</div>
                  <div className="text-[10.5px] text-[#64748B]">Complete Remotion timeline</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
