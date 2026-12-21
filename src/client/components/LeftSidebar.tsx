import {
  Box,
  ChevronDown,
  ChevronRight,
  Cloud,
  Layers,
  Plus,
  Search,
  StickyNote,
  X,
} from 'lucide-react';
import { type DragEvent, useMemo, useState } from 'react';
import type { AzureIconManifestItem, ComponentRecord } from '../../shared/types';
import { useStudioStore } from '../store/useStudioStore';

const FEATURED_ICON_IDS = [
  'front-door-and-cdn-profiles',
  'application-gateways',
  'api-management-services',
  'virtual-networks',
  'firewalls',
  'private-endpoints',
  'kubernetes-services',
  'worker-container-app',
  'app-services',
  'function-apps',
  'virtual-machine',
  'sql-database',
  'azure-cosmos-db',
  'azure-database-postgresql-server',
  'cache-redis',
  'storage-accounts',
  'azure-service-bus',
  'event-hubs',
  'key-vaults',
  'azure-openai',
  'log-analytics-workspaces',
  'resource-groups',
];

export function LeftSidebar() {
  const sidebarOpen = useStudioStore((s) => s.sidebarOpen);
  const sidebarTab = useStudioStore((s) => s.sidebarTab);
  const manifest = useStudioStore((s) => s.manifest);
  const iconMap = useStudioStore((s) => s.iconMap);
  const inventory = useStudioStore((s) => s.inventory);
  const nodes = useStudioStore((s) => s.nodes);

  const setSidebarTab = useStudioStore((s) => s.setSidebarTab);
  const addServiceFromPalette = useStudioStore((s) => s.addServiceFromPalette);
  const addComponentFromInventory = useStudioStore((s) => s.addComponentFromInventory);
  const addGroupNode = useStudioStore((s) => s.addGroupNode);
  const addNoteNode = useStudioStore((s) => s.addNoteNode);

  const onCanvasComponentIds = useMemo(
    () =>
      new Set(
        nodes.map((n) => n.data.componentId).filter((id): id is string => Boolean(id))
      ),
    [nodes]
  );

  const [query, setQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    'Core Azure': true,
    Networking: false,
    Compute: false,
    Containers: false,
    Databases: false,
  });

  const normalizedQuery = query.trim().toLowerCase();

  const filteredPalette = useMemo(() => {
    if (!normalizedQuery) return null;
    return manifest
      .filter((item) => {
        if (item.name.toLowerCase().includes(normalizedQuery)) return true;
        if (item.id.toLowerCase().includes(normalizedQuery)) return true;
        if (item.category.toLowerCase().includes(normalizedQuery)) return true;
        if (item.serviceType?.toLowerCase().includes(normalizedQuery)) return true;
        return item.aliases.some((a) => a.toLowerCase().includes(normalizedQuery));
      })
      .slice(0, 80);
  }, [manifest, normalizedQuery]);

  const groupedCategories = useMemo(() => {
    const featured: AzureIconManifestItem[] = [];
    for (const id of FEATURED_ICON_IDS) {
      const found = iconMap.get(id);
      if (found) featured.push(found);
    }

    const byCategory = new Map<string, AzureIconManifestItem[]>();
    for (const item of manifest) {
      const list = byCategory.get(item.category) || [];
      list.push(item);
      byCategory.set(item.category, list);
    }

    const entries: Array<{ category: string; items: AzureIconManifestItem[] }> = [
      { category: 'Core Azure', items: featured },
    ];
    for (const [category, items] of Array.from(byCategory.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      entries.push({ category, items });
    }
    return entries;
  }, [manifest, iconMap]);

  const filteredInventory = useMemo(() => {
    if (!normalizedQuery) return inventory;
    return inventory.filter(
      (comp) =>
        comp.name.toLowerCase().includes(normalizedQuery) ||
        (comp.service_type || '').toLowerCase().includes(normalizedQuery) ||
        (comp.sku || '').toLowerCase().includes(normalizedQuery) ||
        (comp.region || '').toLowerCase().includes(normalizedQuery)
    );
  }, [inventory, normalizedQuery]);

  if (!sidebarOpen) return null;

  const onDragStartIcon = (e: DragEvent, icon: AzureIconManifestItem) => {
    e.dataTransfer.setData('application/x-azure-icon', JSON.stringify(icon));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const onDragStartComponent = (e: DragEvent, comp: ComponentRecord) => {
    e.dataTransfer.setData('application/x-azure-component', JSON.stringify(comp));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const onDragStartPrimitive = (
    e: DragEvent,
    kind: 'group' | 'note',
    groupKind?: 'resource-group' | 'vnet' | 'subnet'
  ) => {
    e.dataTransfer.setData(
      'application/x-studio-primitive',
      JSON.stringify({ kind, groupKind: groupKind || 'vnet' })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  const quickPlaceOffset = () => ({
    x: 160 + Math.round(Math.random() * 140),
    y: 120 + Math.round(Math.random() * 120),
  });

  const renderIconRow = (icon: AzureIconManifestItem) => (
    <div
      key={icon.id}
      draggable
      onDragStart={(e) => onDragStartIcon(e, icon)}
      onClick={() => void addServiceFromPalette(icon, quickPlaceOffset())}
      title={`Drag onto canvas or click to add ${icon.name}`}
      className="group flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[12px] text-[#0F172A] hover:bg-[#F8FAFC] border border-transparent hover:border-[#E5E7EB] transition-colors cursor-grab active:cursor-grabbing"
    >
      <img
        src={icon.path}
        alt={icon.name}
        loading="lazy"
        className="h-5 w-5 shrink-0 object-contain pointer-events-none select-none"
        draggable={false}
      />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-[#0F172A]">{icon.name}</div>
        {icon.serviceType && (
          <div className="font-mono-meta truncate text-[10px] text-[#94A3B8]">
            {icon.serviceType.replace('microsoft.', '')}
          </div>
        )}
      </div>
      <Plus className="h-3.5 w-3.5 shrink-0 text-[#94A3B8] opacity-0 group-hover:opacity-100 transition-opacity" />
    </div>
  );

  return (
    <aside className="z-20 flex h-full w-[278px] shrink-0 flex-col border-r border-[#E5E7EB] bg-white">
      {/* Segmented Tabs: Palette | Inventory */}
      <div className="p-2.5 border-b border-[#E5E7EB]">
        <div className="grid grid-cols-2 rounded-lg bg-[#F1F5F9] p-0.5">
          <button
            id="tab-palette-btn"
            type="button"
            onClick={() => setSidebarTab('palette')}
            className={`rounded-md py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
              sidebarTab === 'palette'
                ? 'bg-white text-[#0F172A] shadow-2xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Azure Palette
          </button>
          <button
            id="tab-inventory-btn"
            type="button"
            onClick={() => setSidebarTab('inventory')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium transition-all cursor-pointer ${
              sidebarTab === 'inventory'
                ? 'bg-white text-[#0F172A] shadow-2xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <span>Inventory</span>
            <span className="font-mono-meta rounded-full bg-[#E2E8F0] px-1.5 py-0.2 text-[10px] text-[#475569]">
              {inventory.length}
            </span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#94A3B8]" />
          <input
            id="sidebar-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              sidebarTab === 'palette'
                ? 'Search Azure (aks, vnet, kv...)'
                : 'Filter D1 components...'
            }
            className="h-8 w-full rounded-md border border-[#E5E7EB] bg-[#FAFAFA] pl-8 pr-7 text-[12px] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0078D4] focus:bg-white focus:outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-2 text-[#94A3B8] hover:text-[#475569] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="studio-scroll flex-1 overflow-y-auto p-2.5">
        {sidebarTab === 'palette' ? (
          <>
            {/* Quick structural primitives */}
            {!normalizedQuery && (
              <div className="mb-3 grid grid-cols-2 gap-1.5">
                <button
                  id="add-rg-btn"
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStartPrimitive(e, 'group', 'resource-group')}
                  onClick={() => void addGroupNode(quickPlaceOffset(), 'resource-group')}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-[#CBD5E1] bg-[#FAFAFA] px-2 py-1.5 text-[11.5px] font-medium text-[#334155] hover:border-[#0078D4] hover:text-[#0078D4] transition-colors cursor-grab"
                >
                  <Box className="h-3.5 w-3.5" />
                  Resource Group
                </button>
                <button
                  id="add-group-btn"
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStartPrimitive(e, 'group', 'vnet')}
                  onClick={() => void addGroupNode(quickPlaceOffset(), 'vnet')}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-[#CBD5E1] bg-[#FAFAFA] px-2 py-1.5 text-[11.5px] font-medium text-[#334155] hover:border-[#0078D4] hover:text-[#0078D4] transition-colors cursor-grab"
                >
                  <Box className="h-3.5 w-3.5" />
                  Virtual Network
                </button>
                <button
                  id="add-subnet-btn"
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStartPrimitive(e, 'group', 'subnet')}
                  onClick={() => void addGroupNode(quickPlaceOffset(), 'subnet')}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-[#CBD5E1] bg-[#FAFAFA] px-2 py-1.5 text-[11.5px] font-medium text-[#334155] hover:border-[#0078D4] hover:text-[#0078D4] transition-colors cursor-grab"
                >
                  <Box className="h-3.5 w-3.5" />
                  Subnet
                </button>
                <button
                  id="add-note-btn"
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStartPrimitive(e, 'note')}
                  onClick={() => void addNoteNode(quickPlaceOffset())}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-[#E7DEC3] bg-[#FFFDF5] px-2 py-1.5 text-[11.5px] font-medium text-[#475569] hover:border-[#0078D4] hover:text-[#0078D4] transition-colors cursor-grab"
                >
                  <StickyNote className="h-3.5 w-3.5" />
                  Add Note
                </button>
              </div>
            )}

            {/* Search results or category accordions */}
            {filteredPalette ? (
              <div className="space-y-0.5">
                <div className="px-2 pb-1 text-[10.5px] font-medium text-[#64748B]">
                  {filteredPalette.length} matching service{filteredPalette.length === 1 ? '' : 's'}
                </div>
                {filteredPalette.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[12px] text-[#94A3B8]">
                    No Azure services match &ldquo;{query}&rdquo;.
                  </p>
                ) : (
                  filteredPalette.map(renderIconRow)
                )}
              </div>
            ) : (
              <div className="space-y-1">
                {groupedCategories.map(({ category, items }) => {
                  const isExpanded = Boolean(expandedCategories[category]);
                  return (
                    <div key={category}>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCategories((prev) => ({
                            ...prev,
                            [category]: !prev[category],
                          }))
                        }
                        className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-[11.5px] font-semibold text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                          )}
                          {category}
                        </span>
                        <span className="font-mono-meta text-[10px] font-normal text-[#94A3B8]">
                          {items.length}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="mt-0.5 space-y-0.5 pl-1">{items.map(renderIconRow)}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Master D1 Components Inventory Tab */
          <div className="space-y-1">
            <p className="px-1.5 pb-1.5 text-[11px] leading-snug text-[#64748B]">
              Drag existing D1 components onto any diagram to reuse them. Edits stay synchronized everywhere.
            </p>
            {filteredInventory.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#E5E7EB] p-5 text-center text-[12px] text-[#94A3B8]">
                No components in inventory yet.
              </div>
            ) : (
              filteredInventory.map((comp) => {
                const icon = iconMap.get(comp.icon_id) || iconMap.get('generic-azure');
                return (
                  <div
                    key={comp.id}
                    draggable
                    onDragStart={(e) => onDragStartComponent(e, comp)}
                    onClick={() => addComponentFromInventory(comp, quickPlaceOffset())}
                    title="Drag onto canvas or click to place a linked instance"
                    className="group flex items-start gap-2.5 rounded-lg border border-[#E5E7EB]/80 bg-white px-2.5 py-2 hover:border-[#0078D4] hover:bg-[#FAFAFA] transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <img
                      src={icon?.path || '/azure-icons/generic-azure.svg'}
                      alt={comp.name}
                      className="mt-0.5 h-5 w-5 shrink-0 object-contain pointer-events-none"
                      draggable={false}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[12px] font-medium text-[#0F172A]">
                          {comp.name}
                        </span>
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[#94A3B8] opacity-0 group-hover:opacity-100" />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#64748B]">
                        {comp.sku && <span className="font-mono-meta truncate">{comp.sku}</span>}
                        {comp.region && (
                          <span className="font-mono-meta text-[#94A3B8]">{comp.region}</span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-0.5 rounded bg-[#F8FAFC] border border-[#E5E7EB] px-1.5 py-0.2 text-[9.5px] text-[#64748B]">
                          <Layers className="h-2.5 w-2.5" />
                          {comp.usage_count ?? 0} diagram{(comp.usage_count ?? 0) === 1 ? '' : 's'}
                        </span>
                        {onCanvasComponentIds.has(comp.id) && (
                          <span className="inline-flex items-center gap-0.5 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.2 text-[9.5px] font-medium text-amber-700">
                            On canvas
                          </span>
                        )}
                        {comp.azure_resource_id && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[#0078D4]/[0.07] px-1.5 py-0.2 text-[9.5px] font-medium text-[#0078D4]">
                            <Cloud className="h-2.5 w-2.5" />
                            Azure
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
