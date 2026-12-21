import {
  ArrowDownRight,
  ArrowLeftRight,
  ExternalLink,
  FolderPlus,
  Layers,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  type ComponentMetadata,
  parseMetadata,
  serializeMetadata,
} from '../../shared/types';
import { isDescendantOf } from '../lib/geometry';
import { useStudioStore } from '../store/useStudioStore';

export function RightInspector() {
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const diagrams = useStudioStore((s) => s.diagrams);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const manifest = useStudioStore((s) => s.manifest);
  const iconMap = useStudioStore((s) => s.iconMap);
  const selectedNodeId = useStudioStore((s) => s.selectedNodeId);
  const selectedEdgeId = useStudioStore((s) => s.selectedEdgeId);
  const inspectorOpen = useStudioStore((s) => s.inspectorOpen);
  const setInspectorOpen = useStudioStore((s) => s.setInspectorOpen);

  const setSelection = useStudioStore((s) => s.setSelection);
  const updateComponent = useStudioStore((s) => s.updateComponent);
  const updateNodePlacement = useStudioStore((s) => s.updateNodePlacement);
  const unlinkNodeComponent = useStudioStore((s) => s.unlinkNodeComponent);
  const removeNodeFromDiagram = useStudioStore((s) => s.removeNodeFromDiagram);
  const deleteComponentEverywhere = useStudioStore((s) => s.deleteComponentEverywhere);
  const createDiagram = useStudioStore((s) => s.createDiagram);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const updateEdge = useStudioStore((s) => s.updateEdge);
  const reverseEdge = useStudioStore((s) => s.reverseEdge);
  const deleteEdge = useStudioStore((s) => s.deleteEdge);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) || null,
    [edges, selectedEdgeId]
  );

  // Local controlled inputs synced with selection
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [region, setRegion] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [portalUrl, setPortalUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [tagKey, setTagKey] = useState('');
  const [tagVal, setTagVal] = useState('');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [iconSearch, setIconSearch] = useState('');
  const [edgeLabel, setEdgeLabel] = useState('');
  const [unlinking, setUnlinking] = useState(false);

  useEffect(() => {
    setIconPickerOpen(false);
    setIconSearch('');
    if (selectedNode?.data.component) {
      const comp = selectedNode.data.component;
      const meta = parseMetadata(comp.metadata_json);
      setName(comp.name || '');
      setSku(comp.sku || '');
      setRegion(comp.region || '');
      setServiceType(comp.service_type || '');
      setPortalUrl(meta.portalUrl || '');
      setNotes(meta.notes || '');
    }
  }, [
    selectedNode?.id,
    selectedNode?.data.componentId,
    selectedNode?.data.component?.name,
    selectedNode?.data.component?.updated_at,
  ]);

  useEffect(() => {
    if (selectedEdge) {
      setEdgeLabel(typeof selectedEdge.label === 'string' ? selectedEdge.label : '');
    }
  }, [selectedEdge?.id, selectedEdge?.label]);

  const filteredIcons = useMemo(() => {
    const q = iconSearch.trim().toLowerCase();
    if (!q) return manifest.slice(0, 36);
    return manifest
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.id.toLowerCase().includes(q) ||
          i.aliases.some((a) => a.toLowerCase().includes(q))
      )
      .slice(0, 36);
  }, [manifest, iconSearch]);

  if (!inspectorOpen || (!selectedNode && !selectedEdge)) return null;

  // Edge Inspector
  if (selectedEdge) {
    return (
      <aside
        id="right-inspector"
        className="z-20 flex h-full w-[316px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <div>
            <div className="text-[12.5px] font-semibold text-[#0F172A]">Connection Inspector</div>
            <div className="text-[11px] text-[#64748B]">
              Source: {selectedEdge.data?.sourceKind === 'azure_sync' ? 'Azure Discovery' : 'Manual'}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close inspector"
            onClick={() => {
              setInspectorOpen(false);
              setSelection(null, null, false);
            }}
            className="rounded p-1 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-4">
          <div>
            <label className="block text-[11px] font-medium text-[#475569] mb-1">
              Label / Protocol
            </label>
            <input
              id="edge-label-input"
              type="text"
              value={edgeLabel}
              onChange={(e) => {
                setEdgeLabel(e.target.value);
                updateEdge(selectedEdge.id, { label: e.target.value });
              }}
              placeholder="e.g. VNet Peering / Private Link"
              className="h-8 w-full rounded-md border border-[#E5E7EB] px-2.5 text-[12.5px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-1">
              {['VNet Peering', 'Private Link', 'VNet Integration', 'HTTPS / WAF', 'Diagnostics'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setEdgeLabel(preset);
                      updateEdge(selectedEdge.id, {
                        label: preset,
                        animated:
                          preset === 'VNet Peering' ||
                          preset === 'Private Link' ||
                          preset === 'VNet Integration',
                      });
                    }}
                    className={`rounded-full border px-2 py-0.5 text-[10.5px] transition-colors cursor-pointer ${
                      edgeLabel === preset
                        ? 'border-[#0078D4] bg-[#0078D4]/[0.08] font-medium text-[#0078D4]'
                        : 'border-[#E5E7EB] bg-[#FAFAFA] text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                    }`}
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
          </div>

          <label className="flex items-center justify-between rounded-lg border border-[#E5E7EB] px-3 py-2.5 cursor-pointer">
            <div>
              <div className="text-[12px] font-medium text-[#0F172A]">Animated Traffic Flow</div>
              <div className="text-[11px] text-[#64748B]">Show subtle directional dash motion</div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(selectedEdge.animated)}
              onChange={(e) => updateEdge(selectedEdge.id, { animated: e.target.checked })}
              className="h-4 w-4 accent-[#0078D4] cursor-pointer"
            />
          </label>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => reverseEdge(selectedEdge.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Reverse
            </button>
            <button
              type="button"
              onClick={() => deleteEdge(selectedEdge.id)}
              className="inline-flex items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50/60 px-3 py-1.5 text-[12px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // Node Inspector
  if (!selectedNode) return null;
  const comp = selectedNode.data.component;
  const meta: ComponentMetadata = parseMetadata(comp?.metadata_json);
  const tags = meta.tags || {};
  const icon = comp ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure') : iconMap.get('generic-azure');
  const isNote = selectedNode.data.nodeType === 'note';
  const isGroup = selectedNode.data.nodeType === 'group';
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const availableGroups = nodes.filter(
    (n) =>
      n.data.nodeType === 'group' &&
      n.id !== selectedNode.id &&
      !isDescendantOf(n.id, selectedNode.id, nodeById)
  );
  const candidateChildDiagrams = diagrams.filter((d) => d.id !== activeDiagram?.id);

  const commitComponentMeta = (nextMetaPatch: Partial<ComponentMetadata>) => {
    if (!comp) return;
    const merged: ComponentMetadata = { ...meta, ...nextMetaPatch };
    void updateComponent(comp.id, { metadata_json: serializeMetadata(merged) });
  };

  const handleAddTag = () => {
    const k = tagKey.trim();
    const v = tagVal.trim();
    if (!k || !comp) return;
    commitComponentMeta({ tags: { ...tags, [k]: v || 'true' } });
    setTagKey('');
    setTagVal('');
  };

  const handleRemoveTag = (keyToRemove: string) => {
    const next = { ...tags };
    delete next[keyToRemove];
    commitComponentMeta({ tags: next });
  };

  const handleCreateChildDiagram = async () => {
    if (!activeDiagram) return;
    const childTitle = `${comp?.name || 'Component'} — Deep Dive`;
    const created = await createDiagram(childTitle, activeDiagram.id, selectedNode.id);
    updateNodePlacement(selectedNode.id, { childDiagramId: created.id });
    await openDiagram(created.id);
  };

  return (
    <aside
      id="right-inspector"
      className="z-20 flex h-full w-[320px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {!isNote && (
            <button
              type="button"
              onClick={() => setIconPickerOpen((o) => !o)}
              title="Click to change Azure icon"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] bg-[#FAFAFA] hover:border-[#0078D4] transition-colors cursor-pointer"
            >
              <img
                src={icon?.path || '/azure-icons/generic-azure.svg'}
                alt={comp?.name || 'Icon'}
                className="h-6 w-6 object-contain"
              />
            </button>
          )}
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-[#0F172A]">
              {comp?.name || 'Selected Node'}
            </div>
            <div className="text-[11px] capitalize text-[#64748B]">
              {selectedNode.data.nodeType} node
            </div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close inspector"
          onClick={() => setInspectorOpen(false)}
          className="rounded p-1 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Inline Icon Picker */}
      {iconPickerOpen && comp && (
        <div className="border-b border-[#E5E7EB] bg-[#FAFAFA] p-3">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#94A3B8]" />
            <input
              type="text"
              value={iconSearch}
              onChange={(e) => setIconSearch(e.target.value)}
              placeholder="Swap Azure icon..."
              className="h-7 w-full rounded-md border border-[#E5E7EB] bg-white pl-8 pr-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
            />
          </div>
          <div className="studio-scroll grid max-h-40 grid-cols-6 gap-1 overflow-y-auto">
            {filteredIcons.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.name}
                onClick={() => {
                  void updateComponent(comp.id, {
                    icon_id: item.id,
                    service_type: item.serviceType || comp.service_type,
                  });
                  setIconPickerOpen(false);
                }}
                className={`flex h-9 w-9 items-center justify-center rounded-md border bg-white p-1.5 hover:border-[#0078D4] cursor-pointer ${
                  comp.icon_id === item.id ? 'border-[#0078D4] ring-1 ring-[#0078D4]' : 'border-[#E5E7EB]'
                }`}
              >
                <img src={item.path} alt={item.name} className="h-5 w-5 object-contain" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Inspector Body */}
      <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-4">
        {/* Shared / Linked component notice + 1-click Unlink */}
        {comp && (() => {
          const sameCanvasCount = nodes.filter((n) => n.data.componentId === comp.id).length;
          const diagramCount = comp.usage_count ?? 1;
          const isLinked = sameCanvasCount > 1 || diagramCount > 1;
          if (!isLinked) return null;

          const isSameCanvasDup = sameCanvasCount > 1;
          return (
            <div
              id="inspector-linked-banner"
              className={`rounded-lg border px-3 py-2.5 text-[11.5px] text-[#0F172A] ${
                isSameCanvasDup
                  ? 'border-amber-200 bg-amber-50/75'
                  : 'border-[#0078D4]/25 bg-[#0078D4]/[0.05]'
              }`}
            >
              <div className="flex items-start gap-2">
                <Layers
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    isSameCanvasDup ? 'text-amber-600' : 'text-[#0078D4]'
                  }`}
                />
                <span className="leading-snug">
                  {isSameCanvasDup ? (
                    <>
                      Linked to <strong>{sameCanvasCount} blocks</strong> on this canvas
                      {diagramCount > 1 ? ` (across ${diagramCount} diagrams)` : ''}. Renaming edits all linked blocks together.
                    </>
                  ) : (
                    <>
                      Shared across <strong>{diagramCount} diagrams</strong>. Updating metadata syncs every instance via D1.
                    </>
                  )}
                </span>
              </div>
              <button
                id="inspector-unlink-btn"
                type="button"
                disabled={unlinking}
                onClick={async () => {
                  setUnlinking(true);
                  try {
                    await unlinkNodeComponent(selectedNode.id);
                  } finally {
                    setUnlinking(false);
                  }
                }}
                className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#0F172A] hover:border-[#0078D4] hover:text-[#0078D4] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Unlink className="h-3.5 w-3.5" />
                {unlinking ? 'Unlinking...' : 'Make Independent (Unlink)'}
              </button>
            </div>
          );
        })()}

        {/* Pin / Unpin Position */}
        <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] px-3 py-2">
          <div>
            <div className="text-[12px] font-medium text-[#0F172A]">Pin Position</div>
            <div className="text-[10.5px] text-[#64748B]">
              Lock coordinates during ELK layout & Azure sync
            </div>
          </div>
          <button
            id="inspector-pin-btn"
            type="button"
            onClick={() =>
              updateNodePlacement(selectedNode.id, { isPinned: !selectedNode.data.isPinned })
            }
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer ${
              selectedNode.data.isPinned
                ? 'bg-[#0078D4] text-white'
                : 'border border-[#E5E7EB] bg-white text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {selectedNode.data.isPinned ? (
              <>
                <PinOff className="h-3 w-3" />
                Pinned
              </>
            ) : (
              <>
                <Pin className="h-3 w-3" />
                Pin
              </>
            )}
          </button>
        </div>

        {/* Name */}
        {comp && (
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#475569]">Name</label>
            <input
              id="inspector-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name.trim() && name.trim() !== comp.name) {
                  void updateComponent(comp.id, { name: name.trim() });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim()) {
                  void updateComponent(comp.id, { name: name.trim() });
                }
              }}
              className="h-8 w-full rounded-md border border-[#E5E7EB] px-2.5 text-[12.5px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
            />
          </div>
        )}

        {/* Note body or Azure Metadata fields */}
        {isNote && comp ? (
          <>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                Note Content
              </label>
              <textarea
                rows={5}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => commitComponentMeta({ notes })}
                className="w-full rounded-md border border-[#E5E7EB] p-2.5 text-[12px] leading-relaxed text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[#475569]">Tone</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['amber', 'slate', 'azure'] as const).map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => commitComponentMeta({ tone })}
                    className={`rounded-md border py-1.5 text-[11.5px] capitalize cursor-pointer ${
                      (meta.tone || 'amber') === tone
                        ? 'border-[#0078D4] bg-[#0078D4]/[0.07] font-medium text-[#0078D4]'
                        : 'border-[#E5E7EB] bg-white text-[#475569]'
                    }`}
                  >
                    {tone}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : comp ? (
          <>
            {/* SKU & Region */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                  {isGroup ? 'CIDR / SKU' : 'SKU / Tier'}
                </label>
                <input
                  id="inspector-sku-input"
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  onBlur={() => void updateComponent(comp.id, { sku: sku.trim() || null })}
                  placeholder="Standard_D4s_v5"
                  className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] px-2 text-[11.5px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#475569]">Region</label>
                <input
                  id="inspector-region-input"
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  onBlur={() => void updateComponent(comp.id, { region: region.trim() || null })}
                  placeholder="eastus2"
                  className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] px-2 text-[11.5px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
                />
              </div>
            </div>

            {/* Service Type */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                Azure Service Type
              </label>
              <input
                type="text"
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value)}
                onBlur={() =>
                  void updateComponent(comp.id, { service_type: serviceType.trim() || null })
                }
                placeholder="microsoft.containerservice/managedclusters"
                className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] bg-[#FAFAFA] px-2.5 text-[11px] text-[#475569] focus:border-[#0078D4] focus:bg-white focus:outline-none"
              />
            </div>

            {/* Azure Portal URL */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-[#475569]">Azure Portal URL</label>
                {portalUrl && (
                  <a
                    href={portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#0078D4] hover:underline"
                  >
                    Open in Portal
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <input
                id="inspector-portal-url-input"
                type="url"
                value={portalUrl}
                onChange={(e) => setPortalUrl(e.target.value)}
                onBlur={() => commitComponentMeta({ portalUrl: portalUrl.trim() || undefined })}
                placeholder="https://portal.azure.com/#resource/..."
                className="h-8 w-full rounded-md border border-[#E5E7EB] px-2.5 text-[11.5px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
              />
            </div>

            {/* Tags */}
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[#475569]">Tags</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {Object.entries(tags).length === 0 ? (
                  <span className="text-[11px] text-[#94A3B8]">No tags attached</span>
                ) : (
                  Object.entries(tags).map(([k, v]) => (
                    <span
                      key={k}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#FAFAFA] px-2 py-0.5 text-[11px] text-[#334155]"
                    >
                      <span className="font-medium text-[#0F172A]">{k}:</span>
                      <span className="font-mono-meta text-[10.5px]">{v}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(k)}
                        className="ml-0.5 text-[#94A3B8] hover:text-red-600 cursor-pointer"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={tagKey}
                  onChange={(e) => setTagKey(e.target.value)}
                  placeholder="key"
                  className="h-7 w-1/2 rounded-md border border-[#E5E7EB] px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
                />
                <input
                  type="text"
                  value={tagVal}
                  onChange={(e) => setTagVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddTag();
                  }}
                  placeholder="value"
                  className="h-7 w-1/2 rounded-md border border-[#E5E7EB] px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  disabled={!tagKey.trim()}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] bg-[#FAFAFA] text-[#475569] hover:border-[#0078D4] hover:text-[#0078D4] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* C4 Drill-Down Link */}
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] p-3 space-y-2">
              <div className="text-[11.5px] font-semibold text-[#0F172A]">
                C4 Drill-Down Diagram
              </div>
              <select
                id="inspector-child-diagram-select"
                value={selectedNode.data.childDiagramId || ''}
                onChange={(e) =>
                  updateNodePlacement(selectedNode.id, {
                    childDiagramId: e.target.value || null,
                  })
                }
                className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2 text-[12px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
              >
                <option value="">None (no drill-down)</option>
                {candidateChildDiagrams.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                {selectedNode.data.childDiagramId ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedNode.data.childDiagramId) {
                        void openDiagram(selectedNode.data.childDiagramId);
                      }
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-[#0078D4] px-2.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0066B4] cursor-pointer"
                  >
                    Open Child Diagram
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleCreateChildDiagram()}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#0F172A] hover:border-[#0078D4] hover:text-[#0078D4] cursor-pointer"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Create & Link Child Diagram
                  </button>
                )}
              </div>
            </div>

            {/* Parent Group Container Selector (for services and nested groups like VNet -> RG, Subnet -> VNet) */}
            {availableGroups.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                  Parent Group Container
                </label>
                <select
                  value={selectedNode.parentId || ''}
                  onChange={(e) => {
                    const nextParent = e.target.value || undefined;
                    updateNodePlacement(selectedNode.id, {
                      parentId: nextParent,
                    });
                  }}
                  className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2 text-[12px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
                >
                  <option value="">Top-level canvas</option>
                  {availableGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.data.component?.name || g.id}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        ) : null}

        {/* Danger / Removal Actions */}
        <div className="border-t border-[#E5E7EB] pt-3 space-y-1.5">
          <button
            type="button"
            onClick={() => removeNodeFromDiagram(selectedNode.id)}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove from this diagram
          </button>
          {comp && !isNote && (
            <button
              type="button"
              onClick={() => void deleteComponentEverywhere(comp.id)}
              className="flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[11.5px] font-medium text-red-600 hover:bg-red-50 cursor-pointer"
            >
              Delete component from Inventory & all diagrams
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
