import { NodeToolbar, Position } from '@xyflow/react';
import { Box, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AzureIconManifestItem, ComponentMetadata, ComponentRecord } from '../../../shared/types';
import { useStudioStore } from '../../store/useStudioStore';

interface ModelPickerPopoverProps {
  nodeId: string;
  isGroup: boolean;
}

type PickerOption =
  | { kind: 'inventory'; component: ComponentRecord; iconPath: string; subtitle: string }
  | { kind: 'azure'; icon: AzureIconManifestItem }
  | { kind: 'custom'; name: string };

const GROUP_ICON_IDS = new Set([
  'tenant-properties',
  'subscriptions',
  'resource-groups',
  'virtual-networks',
  'subnet',
  'network-security-groups',
  'app-service-environments',
  'management-groups',
  'availability-sets',
]);

export function ModelPickerPopover({ nodeId, isGroup }: ModelPickerPopoverProps) {
  const modelPickerNodeId = useStudioStore((s) => s.modelPickerNodeId);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const inventory = useStudioStore((s) => s.inventory);
  const manifest = useStudioStore((s) => s.manifest);
  const iconMap = useStudioStore((s) => s.iconMap);
  const bindNodeToComponent = useStudioStore((s) => s.bindNodeToComponent);
  const createAndBindComponent = useStudioStore((s) => s.createAndBindComponent);

  const isOpen = modelPickerNodeId === nodeId;
  const [query, setQuery] = useState('');
  const [createMode, setCreateMode] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [customName, setCustomName] = useState('');
  const [selectedNewIcon, setSelectedNewIcon] = useState<AzureIconManifestItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [flipUp, setFlipUp] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setCreateMode(false);
    setActiveIndex(0);
    setCustomName('');
    setSelectedNewIcon(
      isGroup
        ? iconMap.get('virtual-networks') || iconMap.get('resource-groups') || null
        : iconMap.get('generic-azure') || null
    );
    // Flip popover upward if node sits in the lower half of the viewport (Revision.app behavior)
    const nodeEl = document.querySelector(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`);
    if (nodeEl) {
      const rect = nodeEl.getBoundingClientRect();
      setFlipUp(window.innerHeight - rect.bottom < 340 && rect.top > 300);
    } else {
      setFlipUp(false);
    }
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [isOpen, isGroup, iconMap, nodeId]);

  const normalized = query.trim().toLowerCase();

  const matchingInventory = useMemo(() => {
    const filtered = inventory.filter((comp) => {
      if (!normalized) return true;
      return (
        comp.name.toLowerCase().includes(normalized) ||
        (comp.service_type || '').toLowerCase().includes(normalized) ||
        (comp.sku || '').toLowerCase().includes(normalized) ||
        (comp.region || '').toLowerCase().includes(normalized)
      );
    });
    return filtered.slice(0, 12);
  }, [inventory, normalized]);

  const matchingAzureIcons = useMemo(() => {
    if (!normalized && !createMode) {
      if (isGroup) {
        return manifest.filter((m) => GROUP_ICON_IDS.has(m.id)).slice(0, 8);
      }
      return [];
    }
    return manifest
      .filter((item) => {
        if (!normalized) return isGroup ? GROUP_ICON_IDS.has(item.id) : true;
        return (
          item.name.toLowerCase().includes(normalized) ||
          item.id.toLowerCase().includes(normalized) ||
          item.category.toLowerCase().includes(normalized) ||
          (item.serviceType || '').toLowerCase().includes(normalized) ||
          item.aliases.some((a) => a.toLowerCase().includes(normalized))
        );
      })
      .slice(0, 12);
  }, [manifest, normalized, createMode, isGroup]);

  const flatOptions = useMemo<PickerOption[]>(() => {
    const opts: PickerOption[] = [];
    if (!createMode) {
      for (const comp of matchingInventory) {
        const icon = iconMap.get(comp.icon_id) || iconMap.get('generic-azure');
        const subtitle =
          comp.sku ||
          icon?.name ||
          (comp.service_type ? comp.service_type.split('/').pop() || '' : 'Component');
        opts.push({
          kind: 'inventory',
          component: comp,
          iconPath: icon?.path || '/azure-icons/generic-azure.svg',
          subtitle,
        });
      }
    }
    for (const icon of matchingAzureIcons) {
      opts.push({ kind: 'azure', icon });
    }
    if (query.trim().length > 0 && !createMode) {
      opts.push({ kind: 'custom', name: query.trim() });
    }
    return opts;
  }, [createMode, matchingInventory, matchingAzureIcons, iconMap, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, createMode]);

  const inferGroupKind = (iconId: string): ComponentMetadata['groupKind'] => {
    if (iconId === 'virtual-networks') return 'vnet';
    if (iconId === 'subnet') return 'subnet';
    if (iconId === 'resource-groups') return 'resource-group';
    if (iconId === 'subscriptions') return 'subscription';
    return 'boundary';
  };

  const handleSelectOption = async (opt: PickerOption) => {
    if (submitting) return;
    if (opt.kind === 'inventory') {
      bindNodeToComponent(nodeId, opt.component);
      return;
    }
    setSubmitting(true);
    try {
      if (opt.kind === 'azure') {
        await createAndBindComponent(nodeId, {
          name: opt.icon.name,
          iconId: opt.icon.id,
          serviceType: opt.icon.serviceType,
          groupKind: isGroup ? inferGroupKind(opt.icon.id) : undefined,
        });
      } else {
        const fallbackIcon = matchingAzureIcons[0];
        await createAndBindComponent(nodeId, {
          name: opt.name,
          iconId: fallbackIcon?.id || (isGroup ? 'resource-groups' : 'generic-azure'),
          serviceType: fallbackIcon?.serviceType || null,
          groupKind: isGroup ? 'boundary' : undefined,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCustom = async () => {
    const finalName = customName.trim() || selectedNewIcon?.name || 'New Azure Resource';
    setSubmitting(true);
    try {
      await createAndBindComponent(nodeId, {
        name: finalName,
        iconId: selectedNewIcon?.id || (isGroup ? 'resource-groups' : 'generic-azure'),
        serviceType: selectedNewIcon?.serviceType || null,
        groupKind: isGroup ? inferGroupKind(selectedNewIcon?.id || 'resource-groups') : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <NodeToolbar
      nodeId={nodeId}
      isVisible={isOpen}
      position={flipUp ? Position.Top : Position.Bottom}
      offset={flipUp ? 48 : 10}
      align="start"
      className="z-50"
    >
      <div
        id="model-picker-popover"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="nodrag nopan nowheel w-[308px] rounded-xl border border-[#E5E7EB] bg-white shadow-[0_12px_32px_rgba(15,23,42,0.14)] overflow-hidden"
      >
        {/* Revision.app Popover Header */}
        <div className="border-b border-[#F1F5F9] px-3.5 pt-3 pb-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-semibold text-[#0F172A]">
                {createMode ? 'Create a new Azure component' : 'Reuse a component from the model'}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-[#64748B]">
                {createMode ? (
                  <>
                    Pick an Azure icon &amp; name, or{' '}
                    <button
                      type="button"
                      onClick={() => setCreateMode(false)}
                      className="font-medium text-[#0078D4] hover:underline cursor-pointer"
                    >
                      reuse an existing one.
                    </button>
                  </>
                ) : (
                  <>
                    Select an existing component in the model or{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setCreateMode(true);
                        setCustomName(query.trim());
                      }}
                      className="font-medium text-[#0078D4] hover:underline cursor-pointer"
                    >
                      create a new one.
                    </button>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close component picker"
              onClick={() => setModelPickerNodeId(null)}
              className="rounded p-0.5 text-[#94A3B8] hover:bg-[#F8FAFC] hover:text-[#475569] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {createMode ? (
            <div className="mt-2.5 space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#E5E7EB] bg-[#FAFAFA]">
                  <img
                    src={selectedNewIcon?.path || '/azure-icons/generic-azure.svg'}
                    alt="Selected Azure icon"
                    className="h-5 w-5 object-contain"
                  />
                </div>
                <input
                  ref={inputRef}
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateCustom();
                    if (e.key === 'Escape') setModelPickerNodeId(null);
                  }}
                  placeholder={isGroup ? 'e.g. Subnet B, Virtual Network 1...' : 'e.g. Table, Logic App A...'}
                  className="h-8 flex-1 rounded-md border border-[#0078D4] px-2.5 text-[12px] text-[#0F172A] focus:outline-none"
                />
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#94A3B8]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter Azure icons (pe, vnet, sql, aks...)"
                  className="h-7 w-full rounded-md border border-[#E5E7EB] bg-[#FAFAFA] pl-8 pr-2 text-[11.5px] text-[#0F172A] focus:border-[#0078D4] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="relative mt-2.5">
              <input
                ref={inputRef}
                id="model-picker-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIndex((i) => Math.min(i + 1, Math.max(0, flatOptions.length - 1)));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIndex((i) => Math.max(i - 1, 0));
                  } else if (e.key === 'Enter' && flatOptions[activeIndex]) {
                    e.preventDefault();
                    void handleSelectOption(flatOptions[activeIndex]);
                  } else if (e.key === 'Escape') {
                    setModelPickerNodeId(null);
                  }
                }}
                placeholder="Filter items or Azure services..."
                className="h-8 w-full rounded-md border border-[#0078D4] bg-white px-2.5 pr-7 text-[12px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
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
          )}
        </div>

        {/* Options List */}
        {createMode ? (
          <div className="p-2">
            <div className="studio-scroll grid max-h-44 grid-cols-2 gap-1 overflow-y-auto">
              {matchingAzureIcons.map((item) => {
                const isPicked = selectedNewIcon?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedNewIcon(item);
                      if (!customName.trim()) setCustomName(item.name);
                    }}
                    className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11.5px] transition-colors cursor-pointer ${
                      isPicked
                        ? 'border-[#0078D4] bg-[#0078D4]/[0.06] font-medium text-[#0F172A]'
                        : 'border-transparent hover:bg-[#F8FAFC] text-[#334155]'
                    }`}
                  >
                    <img src={item.path} alt={item.name} className="h-4 w-4 shrink-0 object-contain" />
                    <span className="truncate">{item.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex justify-end border-t border-[#F1F5F9] pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCreateCustom()}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0078D4] px-3 text-[11.5px] font-medium text-white hover:bg-[#0066B4] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Create &amp; Bind
              </button>
            </div>
          </div>
        ) : (
          <div className="studio-scroll max-h-60 overflow-y-auto p-1.5">
            {flatOptions.length === 0 ? (
              <div className="px-3 py-5 text-center text-[12px] text-[#94A3B8]">
                No matching components in D1 model.
              </div>
            ) : (
              <>
                {matchingInventory.length > 0 && (
                  <div className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                    In Model ({matchingInventory.length})
                  </div>
                )}
                {flatOptions.map((opt, idx) => {
                  const isActive = idx === activeIndex;
                  const showAzureHeader =
                    opt.kind === 'azure' &&
                    (idx === 0 || flatOptions[idx - 1].kind !== 'azure');

                  return (
                    <div key={opt.kind === 'inventory' ? opt.component.id : opt.kind === 'azure' ? `az-${opt.icon.id}` : 'custom'}>
                      {showAzureHeader && (
                        <div className="mt-1.5 border-t border-[#F1F5F9] px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                          Create New Azure Service
                        </div>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => void handleSelectOption(opt)}
                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          isActive ? 'bg-[#F1F5F9] text-[#0F172A]' : 'text-[#334155] hover:bg-[#F8FAFC]'
                        }`}
                      >
                        {opt.kind === 'inventory' ? (
                          <>
                            <img
                              src={opt.iconPath}
                              alt={opt.component.name}
                              className="h-4 w-4 shrink-0 object-contain"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] font-medium text-[#0F172A]">
                                {opt.component.name}
                              </div>
                              <div className="truncate text-[10px] text-[#64748B]">
                                {opt.subtitle}
                              </div>
                            </div>
                          </>
                        ) : opt.kind === 'azure' ? (
                          <>
                            <img
                              src={opt.icon.path}
                              alt={opt.icon.name}
                              className="h-4 w-4 shrink-0 object-contain"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] font-medium text-[#0F172A]">
                                {opt.icon.name}
                              </div>
                              <div className="truncate text-[10px] text-[#64748B]">
                                New · {opt.icon.category}
                              </div>
                            </div>
                            <Plus className="h-3.5 w-3.5 shrink-0 text-[#0078D4]" />
                          </>
                        ) : (
                          <>
                            <Box className="h-4 w-4 shrink-0 text-[#0078D4]" />
                            <div className="min-w-0 flex-1 text-[12px] font-medium text-[#0078D4]">
                              Create &ldquo;{opt.name}&rdquo;
                            </div>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}
      </div>
    </NodeToolbar>
  );
}
