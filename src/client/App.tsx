import { ReactFlowProvider } from '@xyflow/react';
import { useEffect } from 'react';
import { StudioCanvas } from './components/canvas/StudioCanvas';
import { LeftSidebar } from './components/LeftSidebar';
import { ReelExportModal } from './components/ReelExportModal';
import { RightInspector } from './components/RightInspector';
import { SyncAzureModal } from './components/SyncAzureModal';
import { TopBar } from './components/TopBar';
import { useStudioStore } from './store/useStudioStore';

export default function App() {
  const bootstrap = useStudioStore((s) => s.bootstrap);
  const toast = useStudioStore((s) => s.toast);
  const clearToast = useStudioStore((s) => s.clearToast);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Global keyboard shortcuts: Tools (V/B/G/A/T), Edit (E/F2), Copy/Paste/Duplicate/SelectAll, Undo/Redo, Search (Cmd+K), Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        useStudioStore.getState().setSidebarOpen(true);
        setTimeout(() => {
          document.getElementById('sidebar-search-input')?.focus();
        }, 20);
        return;
      }

      if (e.key === 'Escape') {
        const state = useStudioStore.getState();
        if (state.contextMenu) {
          state.setContextMenu(null);
          return;
        }
        if (state.editingNodeId) {
          state.setEditingNodeId(null);
          return;
        }
        if (state.editingEdgeId) {
          state.setEditingEdgeId(null);
          return;
        }
        if (state.pendingConnection) {
          state.cancelPendingConnection();
          return;
        }
        if (state.modelPickerNodeId) {
          state.setModelPickerNodeId(null);
          return;
        }
        if (state.activeTool !== 'select') {
          state.setActiveTool('select');
          return;
        }
        state.setSelection(null, null, false);
        state.setSyncModalOpen(false);
        state.setReelModalOpen(false);
        return;
      }

      if (isInput) return;

      const lower = e.key.toLowerCase();
      const state = useStudioStore.getState();
      const selectedNodeIds = state.nodes.filter((n) => n.selected).map((n) => n.id);
      const effectiveNodeIds =
        selectedNodeIds.length > 0
          ? selectedNodeIds
          : state.selectedNodeId
            ? [state.selectedNodeId]
            : [];

      if ((e.metaKey || e.ctrlKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useStudioStore.temporal.getState().redo();
        } else {
          useStudioStore.temporal.getState().undo();
        }
        void state.saveCanvasNow();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && lower === 'c') {
        if (effectiveNodeIds.length > 0) {
          e.preventDefault();
          state.copyNodes(effectiveNodeIds);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && lower === 'v') {
        if (state.clipboard && state.clipboard.nodes.length > 0) {
          e.preventDefault();
          void state.pasteClipboard();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && lower === 'd') {
        if (effectiveNodeIds.length > 0) {
          e.preventDefault();
          void state.duplicateNodes(effectiveNodeIds);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && lower === 'a') {
        if (state.nodes.length > 0) {
          e.preventDefault();
          state.selectAllNodes();
        }
        return;
      }

      if (e.key === 'F2') {
        if (effectiveNodeIds.length === 1) {
          const targetNode = state.nodes.find((n) => n.id === effectiveNodeIds[0]);
          if (targetNode && !targetNode.data.isPlaceholder) {
            e.preventDefault();
            state.setEditingNodeId(targetNode.id);
          }
        }
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (lower === 'v') state.setActiveTool('select');
        else if (lower === 'b') state.setActiveTool('box');
        else if (lower === 'g') state.setActiveTool('group');
        else if (lower === 'a') state.setActiveTool('arrow');
        else if (lower === 't') state.setActiveTool('text');
        else if (lower === 'e' && effectiveNodeIds.length === 1) {
          state.openInspectorForNode(effectiveNodeIds[0]);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <ReactFlowProvider>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#FAFAFA] text-[#0F172A]">
        <TopBar />

        <main className="relative flex min-h-0 flex-1 overflow-hidden">
          <LeftSidebar />
          <StudioCanvas />
          <RightInspector />
        </main>

        <SyncAzureModal />
        <ReelExportModal />

        {/* Minimalist Editorial Toast */}
        {toast && (
          <div
            role="status"
            onClick={clearToast}
            className={`fixed bottom-14 right-4 z-50 flex items-center gap-2 rounded-lg border px-3.5 py-2 text-[12px] font-medium shadow-md cursor-pointer transition-all ${
              toast.kind === 'error'
                ? 'border-red-200 bg-red-50 text-red-800'
                : toast.kind === 'success'
                  ? 'border-[#E5E7EB] bg-white text-[#0F172A]'
                  : 'border-[#E5E7EB] bg-white text-[#475569]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                toast.kind === 'error'
                  ? 'bg-red-500'
                  : toast.kind === 'success'
                    ? 'bg-[#0078D4]'
                    : 'bg-[#94A3B8]'
              }`}
            />
            {toast.text}
          </div>
        )}
      </div>
    </ReactFlowProvider>
  );
}
