import {
  Activity,
  ArrowDownRight,
  ArrowLeftRight,
  Box,
  Boxes,
  CheckSquare,
  ClipboardPaste,
  Copy,
  CopyPlus,
  CornerUpRight,
  FolderPlus,
  Group,
  LayoutGrid,
  Maximize2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Redo2,
  SlidersHorizontal,
  Smartphone,
  StickyNote,
  Trash2,
  Undo2,
  Ungroup,
  Unlink,
} from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { findDeepestEnclosingGroup } from '../../lib/geometry';
import { useStudioStore } from '../../store/useStudioStore';

interface CanvasContextMenuProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  onFitView: () => void;
}

interface MenuItemProps {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  danger?: boolean;
  accent?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

function MenuItem({
  icon,
  label,
  shortcut,
  danger,
  accent,
  disabled,
  onClick,
}: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onClick();
      }}
      className={`flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-[12px] transition-colors ${
        disabled
          ? 'cursor-not-allowed text-[#CBD5E1]'
          : danger
            ? 'cursor-pointer text-red-600 hover:bg-red-50'
            : accent
              ? 'cursor-pointer font-medium text-[#0078D4] hover:bg-[#0078D4]/[0.07]'
              : 'cursor-pointer text-[#0F172A] hover:bg-[#F1F5F9]'
      }`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <span
          className={`shrink-0 ${
            disabled
              ? 'text-[#CBD5E1]'
              : danger
                ? 'text-red-500'
                : accent
                  ? 'text-[#0078D4]'
                  : 'text-[#64748B]'
          }`}
        >
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {shortcut && (
        <span className="font-mono-meta shrink-0 text-[10.5px] text-[#94A3B8]">{shortcut}</span>
      )}
    </button>
  );
}

function MenuDivider() {
  return <div className="my-1 border-t border-[#F1F5F9]" />;
}

const EDGE_PRESETS = ['VNet Peering', 'Private Link', 'VNet Integration', 'HTTPS / WAF', 'Diagnostics'];

export function CanvasContextMenu({ containerRef, onFitView }: CanvasContextMenuProps) {
  const contextMenu = useStudioStore((s) => s.contextMenu);
  const setContextMenu = useStudioStore((s) => s.setContextMenu);
  const nodes = useStudioStore((s) => s.nodes);
  const edges = useStudioStore((s) => s.edges);
  const clipboard = useStudioStore((s) => s.clipboard);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);

  const setEditingNodeId = useStudioStore((s) => s.setEditingNodeId);
  const setEditingEdgeId = useStudioStore((s) => s.setEditingEdgeId);
  const openInspectorForNode = useStudioStore((s) => s.openInspectorForNode);
  const setSelection = useStudioStore((s) => s.setSelection);
  const setModelPickerNodeId = useStudioStore((s) => s.setModelPickerNodeId);
  const startPendingConnection = useStudioStore((s) => s.startPendingConnection);
  const copyNodes = useStudioStore((s) => s.copyNodes);
  const pasteClipboard = useStudioStore((s) => s.pasteClipboard);
  const duplicateNodes = useStudioStore((s) => s.duplicateNodes);
  const unlinkNodeComponent = useStudioStore((s) => s.unlinkNodeComponent);
  const updateNodePlacement = useStudioStore((s) => s.updateNodePlacement);
  const removeNodesFromDiagram = useStudioStore((s) => s.removeNodesFromDiagram);
  const wrapNodesInGroup = useStudioStore((s) => s.wrapNodesInGroup);
  const selectAllNodes = useStudioStore((s) => s.selectAllNodes);
  const setNodesPinned = useStudioStore((s) => s.setNodesPinned);
  const createPlaceholderNode = useStudioStore((s) => s.createPlaceholderNode);
  const addGroupNode = useStudioStore((s) => s.addGroupNode);
  const addNoteNode = useStudioStore((s) => s.addNoteNode);
  const createDiagram = useStudioStore((s) => s.createDiagram);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const updateEdge = useStudioStore((s) => s.updateEdge);
  const reverseEdge = useStudioStore((s) => s.reverseEdge);
  const deleteEdge = useStudioStore((s) => s.deleteEdge);
  const runAutoLayout = useStudioStore((s) => s.runAutoLayout);
  const setReelModalOpen = useStudioStore((s) => s.setReelModalOpen);
  const saveCanvasNow = useStudioStore((s) => s.saveCanvasNow);

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const close = () => setContextMenu(null);

  // Clamp rendered menu cleanly inside the canvas container viewport
  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current || !containerRef.current) {
      setPos(null);
      return;
    }
    const containerRect = containerRef.current.getBoundingClientRect();
    const menuW = menuRef.current.offsetWidth || 236;
    const menuH = menuRef.current.offsetHeight || 280;
    const margin = 10;

    let left = contextMenu.x;
    let top = contextMenu.y;

    if (left + menuW + margin > containerRect.width) {
      left = Math.max(margin, containerRect.width - menuW - margin);
    }
    if (top + menuH + margin > containerRect.height) {
      top = Math.max(margin, containerRect.height - menuH - margin);
    }
    setPos({ left, top });
  }, [contextMenu, containerRef]);

  // Dismiss on outside click / mousedown
  useEffect(() => {
    if (!contextMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setContextMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [contextMenu, setContextMenu]);

  if (!contextMenu) return null;

  const hasClipboard = Boolean(clipboard && clipboard.nodes.length > 0);
  const canUndo = useStudioStore.temporal.getState().pastStates.length > 0;
  const canRedo = useStudioStore.temporal.getState().futureStates.length > 0;

  const snap12 = (v: number) => Math.round(v / 12) * 12;

  const getRelPosForPaneClick = (
    flowPos: { x: number; y: number },
    offsetX: number,
    offsetY: number
  ) => {
    const enclosing = findDeepestEnclosingGroup(flowPos, nodes);
    if (enclosing) {
      return {
        parentId: enclosing.group.id,
        position: {
          x: Math.max(16, snap12(flowPos.x - enclosing.groupAbsPos.x - offsetX)),
          y: Math.max(52, snap12(flowPos.y - enclosing.groupAbsPos.y - offsetY)),
        },
      };
    }
    return {
      parentId: null,
      position: {
        x: snap12(flowPos.x - offsetX),
        y: snap12(flowPos.y - offsetY),
      },
    };
  };

  let content: ReactNode = null;

  if (contextMenu.kind === 'node') {
    const node = nodes.find((n) => n.id === contextMenu.nodeId);
    if (!node) return null;

    const comp = node.data.component;
    const isPlaceholder = Boolean(node.data.isPlaceholder || !comp);
    const isNote = node.data.nodeType === 'note';
    const isGroup = node.data.nodeType === 'group';
    const compId = node.data.componentId;
    const sameCanvasCount = compId ? nodes.filter((n) => n.data.componentId === compId).length : 0;
    const diagramCount = comp?.usage_count ?? 1;
    const isLinkedShared = Boolean(compId && (sameCanvasCount > 1 || diagramCount > 1));

    const handleCreateChildDiagram = async () => {
      if (!activeDiagram) return;
      close();
      const title = `${comp?.name || 'Component'} — Detail`;
      const created = await createDiagram(title, activeDiagram.id, node.id);
      updateNodePlacement(node.id, { childDiagramId: created.id });
      await openDiagram(created.id);
    };

    content = (
      <>
        <div className="px-2.5 py-1 text-[10.5px] font-semibold text-[#64748B] truncate border-b border-[#F1F5F9] mb-1">
          {isPlaceholder ? 'Placeholder Block' : comp?.name || 'Node'}
        </div>

        {!isPlaceholder && (
          <MenuItem
            icon={<Pencil className="h-3.5 w-3.5" />}
            label={isNote ? 'Edit Note Inline' : 'Rename Inline'}
            shortcut="F2"
            onClick={() => {
              setEditingNodeId(node.id);
              close();
            }}
          />
        )}

        <MenuItem
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          label="Edit Properties…"
          shortcut="E"
          onClick={() => {
            openInspectorForNode(node.id);
            close();
          }}
        />

        {!isPlaceholder && !isNote && (
          <MenuItem
            icon={<CornerUpRight className="h-3.5 w-3.5" />}
            label="Connect Arrow…"
            shortcut="A"
            accent
            onClick={() => {
              startPendingConnection(node.id);
              close();
            }}
          />
        )}

        <MenuDivider />

        <MenuItem
          icon={<Copy className="h-3.5 w-3.5" />}
          label={isGroup ? 'Copy Group & Contents' : 'Copy'}
          shortcut="⌘C"
          onClick={() => {
            copyNodes([node.id]);
            close();
          }}
        />

        <MenuItem
          icon={<CopyPlus className="h-3.5 w-3.5" />}
          label={isGroup ? 'Duplicate Group' : 'Duplicate'}
          shortcut="⌘D"
          onClick={() => {
            void duplicateNodes([node.id]);
          }}
        />

        {hasClipboard && (
          <MenuItem
            icon={<ClipboardPaste className="h-3.5 w-3.5" />}
            label={isGroup ? 'Paste Inside Group' : 'Paste Here'}
            shortcut="⌘V"
            onClick={() => {
              void pasteClipboard(contextMenu.flowPos, isGroup ? node.id : null);
            }}
          />
        )}

        <MenuDivider />

        {!isNote && (
          <MenuItem
            icon={<Boxes className="h-3.5 w-3.5" />}
            label={isPlaceholder ? 'Pick Azure Service…' : 'Swap Azure Service…'}
            onClick={() => {
              setModelPickerNodeId(node.id);
              close();
            }}
          />
        )}

        {!isPlaceholder && isLinkedShared && (
          <MenuItem
            icon={<Unlink className="h-3.5 w-3.5 text-amber-600" />}
            label="Make Independent (Unlink)"
            onClick={() => {
              close();
              void unlinkNodeComponent(node.id);
            }}
          />
        )}

        <MenuItem
          icon={
            node.data.isPinned ? (
              <PinOff className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3.5 w-3.5" />
            )
          }
          label={node.data.isPinned ? 'Unpin Position' : 'Pin Position'}
          onClick={() => {
            updateNodePlacement(node.id, { isPinned: !node.data.isPinned });
            close();
          }}
        />

        {node.parentId && (
          <MenuItem
            icon={<Ungroup className="h-3.5 w-3.5" />}
            label="Detach from Group"
            onClick={() => {
              updateNodePlacement(node.id, { parentId: undefined });
              close();
            }}
          />
        )}

        {!isPlaceholder && !isNote && (
          node.data.childDiagramId ? (
            <MenuItem
              icon={<ArrowDownRight className="h-3.5 w-3.5" />}
              label="Open C4 Sub-diagram"
              onClick={() => {
                const targetId = node.data.childDiagramId;
                close();
                if (targetId) void openDiagram(targetId);
              }}
            />
          ) : (
            <MenuItem
              icon={<FolderPlus className="h-3.5 w-3.5" />}
              label="Create C4 Sub-diagram"
              onClick={() => void handleCreateChildDiagram()}
            />
          )
        )}

        <MenuDivider />

        <MenuItem
          icon={<Trash2 className="h-3.5 w-3.5" />}
          label="Delete"
          shortcut="Del"
          danger
          onClick={() => {
            removeNodesFromDiagram([node.id]);
          }}
        />
      </>
    );
  } else if (contextMenu.kind === 'selection') {
    const selectedNodes = nodes.filter((n) => contextMenu.nodeIds.includes(n.id));
    if (selectedNodes.length === 0) return null;

    const allPinned = selectedNodes.every((n) => n.data.isPinned);
    const nonNoteCount = selectedNodes.filter((n) => n.data.nodeType !== 'note').length;

    content = (
      <>
        <div className="px-2.5 py-1 text-[10.5px] font-semibold text-[#64748B] border-b border-[#F1F5F9] mb-1">
          {selectedNodes.length} items selected
        </div>

        <MenuItem
          icon={<Copy className="h-3.5 w-3.5" />}
          label={`Copy Selected (${selectedNodes.length})`}
          shortcut="⌘C"
          onClick={() => {
            copyNodes(contextMenu.nodeIds);
            close();
          }}
        />

        <MenuItem
          icon={<CopyPlus className="h-3.5 w-3.5" />}
          label="Duplicate Selected"
          shortcut="⌘D"
          onClick={() => {
            void duplicateNodes(contextMenu.nodeIds);
          }}
        />

        {hasClipboard && (
          <MenuItem
            icon={<ClipboardPaste className="h-3.5 w-3.5" />}
            label="Paste Here"
            shortcut="⌘V"
            onClick={() => {
              void pasteClipboard(contextMenu.flowPos, null);
            }}
          />
        )}

        <MenuDivider />

        <MenuItem
          icon={<Group className="h-3.5 w-3.5" />}
          label="Group in Resource Group"
          onClick={() => {
            void wrapNodesInGroup(contextMenu.nodeIds, 'resource-group');
          }}
        />

        <MenuItem
          icon={<Box className="h-3.5 w-3.5" />}
          label="Group in Virtual Network"
          onClick={() => {
            void wrapNodesInGroup(contextMenu.nodeIds, 'vnet');
          }}
        />

        {nonNoteCount >= 2 && nonNoteCount <= 5 && (
          <MenuItem
            icon={<Smartphone className="h-3.5 w-3.5" />}
            label="Export 9:16 Reel…"
            accent
            onClick={() => {
              setReelModalOpen(true);
              close();
            }}
          />
        )}

        <MenuItem
          icon={allPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          label={allPinned ? 'Unpin All Selected' : 'Pin All Selected'}
          onClick={() => {
            setNodesPinned(contextMenu.nodeIds, !allPinned);
          }}
        />

        <MenuDivider />

        <MenuItem
          icon={<Trash2 className="h-3.5 w-3.5" />}
          label={`Delete Selected (${selectedNodes.length})`}
          shortcut="Del"
          danger
          onClick={() => {
            removeNodesFromDiagram(contextMenu.nodeIds);
          }}
        />
      </>
    );
  } else if (contextMenu.kind === 'edge') {
    const edge = edges.find((e) => e.id === contextMenu.edgeId);
    if (!edge) return null;

    const currentLabel = typeof edge.label === 'string' ? edge.label : '';

    content = (
      <>
        <div className="px-2.5 py-1 text-[10.5px] font-semibold text-[#64748B] truncate border-b border-[#F1F5F9] mb-1">
          {currentLabel ? `Connection: ${currentLabel}` : 'Connection Arrow'}
        </div>

        <MenuItem
          icon={<Pencil className="h-3.5 w-3.5" />}
          label="Edit Label Inline"
          onClick={() => {
            setEditingEdgeId(edge.id);
            close();
          }}
        />

        <MenuItem
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          label="Inspect Connection…"
          onClick={() => {
            setSelection(null, edge.id, true);
            close();
          }}
        />

        <div className="px-2 py-1.5">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Azure Presets
          </div>
          <div className="flex flex-wrap gap-1">
            {EDGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  updateEdge(edge.id, {
                    label: preset,
                    animated:
                      preset === 'VNet Peering' ||
                      preset === 'Private Link' ||
                      preset === 'VNet Integration',
                  });
                  close();
                }}
                className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
                  currentLabel === preset
                    ? 'border-[#0078D4] bg-[#0078D4]/[0.08] font-medium text-[#0078D4]'
                    : 'border-[#E5E7EB] bg-[#FAFAFA] text-[#475569] hover:border-[#0078D4] hover:text-[#0078D4]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <MenuDivider />

        <MenuItem
          icon={<Activity className="h-3.5 w-3.5" />}
          label={edge.animated ? 'Disable Animated Flow' : 'Enable Animated Flow'}
          onClick={() => {
            updateEdge(edge.id, { animated: !edge.animated });
            close();
          }}
        />

        <MenuItem
          icon={<ArrowLeftRight className="h-3.5 w-3.5" />}
          label="Reverse Direction"
          onClick={() => {
            reverseEdge(edge.id);
            close();
          }}
        />

        <MenuDivider />

        <MenuItem
          icon={<Trash2 className="h-3.5 w-3.5" />}
          label="Delete Connection"
          shortcut="Del"
          danger
          onClick={() => {
            deleteEdge(edge.id);
            close();
          }}
        />
      </>
    );
  } else {
    // Empty Canvas Pane Context Menu
    content = (
      <>
        <MenuItem
          icon={<ClipboardPaste className="h-3.5 w-3.5" />}
          label={
            hasClipboard
              ? `Paste Here (${clipboard!.nodes.length})`
              : 'Paste Here'
          }
          shortcut="⌘V"
          disabled={!hasClipboard}
          onClick={() => {
            void pasteClipboard(contextMenu.flowPos, null);
          }}
        />

        <MenuDivider />

        <MenuItem
          icon={<Plus className="h-3.5 w-3.5" />}
          label="Add Azure Service Here…"
          accent
          onClick={() => {
            const { parentId, position } = getRelPosForPaneClick(contextMenu.flowPos, 98, 34);
            createPlaceholderNode('service', { ...position, width: 196, height: 68 }, parentId);
          }}
        />

        <MenuItem
          icon={<Box className="h-3.5 w-3.5" />}
          label="Add Resource Group"
          onClick={() => {
            const { parentId, position } = getRelPosForPaneClick(contextMenu.flowPos, 240, 140);
            close();
            void addGroupNode(position, 'resource-group', undefined, undefined, parentId);
          }}
        />

        <MenuItem
          icon={<Box className="h-3.5 w-3.5" />}
          label="Add Virtual Network"
          onClick={() => {
            const { parentId, position } = getRelPosForPaneClick(contextMenu.flowPos, 220, 130);
            close();
            void addGroupNode(position, 'vnet', undefined, undefined, parentId);
          }}
        />

        <MenuItem
          icon={<Box className="h-3.5 w-3.5" />}
          label="Add Subnet"
          onClick={() => {
            const { parentId, position } = getRelPosForPaneClick(contextMenu.flowPos, 150, 90);
            close();
            void addGroupNode(position, 'subnet', undefined, undefined, parentId);
          }}
        />

        <MenuItem
          icon={<StickyNote className="h-3.5 w-3.5" />}
          label="Add Sticky Note"
          onClick={() => {
            const { parentId, position } = getRelPosForPaneClick(contextMenu.flowPos, 116, 56);
            close();
            void addNoteNode(position, undefined, parentId);
          }}
        />

        <MenuDivider />

        <MenuItem
          icon={<LayoutGrid className="h-3.5 w-3.5" />}
          label="Auto-Layout (ELK)"
          onClick={() => {
            close();
            void runAutoLayout('RIGHT');
          }}
        />

        <MenuItem
          icon={<Maximize2 className="h-3.5 w-3.5" />}
          label="Fit View to Canvas"
          onClick={() => {
            onFitView();
            close();
          }}
        />

        <MenuItem
          icon={<CheckSquare className="h-3.5 w-3.5" />}
          label="Select All"
          shortcut="⌘A"
          disabled={nodes.length === 0}
          onClick={() => {
            selectAllNodes();
          }}
        />

        <MenuDivider />

        <MenuItem
          icon={<Undo2 className="h-3.5 w-3.5" />}
          label="Undo"
          shortcut="⌘Z"
          disabled={!canUndo}
          onClick={() => {
            useStudioStore.temporal.getState().undo();
            void saveCanvasNow();
            close();
          }}
        />

        <MenuItem
          icon={<Redo2 className="h-3.5 w-3.5" />}
          label="Redo"
          shortcut="⇧⌘Z"
          disabled={!canRedo}
          onClick={() => {
            useStudioStore.temporal.getState().redo();
            void saveCanvasNow();
            close();
          }}
        />
      </>
    );
  }

  return (
    <div
      ref={menuRef}
      id="canvas-context-menu"
      role="menu"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        left: pos ? pos.left : contextMenu.x,
        top: pos ? pos.top : contextMenu.y,
        visibility: pos ? 'visible' : 'hidden',
      }}
      className="absolute z-50 w-[238px] rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-[0_14px_34px_rgba(15,23,42,0.16)] select-none"
    >
      {content}
    </div>
  );
}
