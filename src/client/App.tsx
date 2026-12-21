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

  // Global keyboard shortcuts: Tools (V/B/G/A/T), Edit (E), Duplicate (Cmd+D), Undo/Redo, Search (Cmd+K), Escape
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

      if ((e.metaKey || e.ctrlKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          useStudioStore.temporal.getState().redo();
        } else {
          useStudioStore.temporal.getState().undo();
        }
        void useStudioStore.getState().saveCanvasNow();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && lower === 'd') {
        const selectedId = useStudioStore.getState().selectedNodeId;
        if (selectedId) {
          e.preventDefault();
          useStudioStore.getState().duplicateNode(selectedId, true);
        }
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const state = useStudioStore.getState();
        if (lower === 'v') state.setActiveTool('select');
        else if (lower === 'b') state.setActiveTool('box');
        else if (lower === 'g') state.setActiveTool('group');
        else if (lower === 'a') state.setActiveTool('arrow');
        else if (lower === 't') state.setActiveTool('text');
        else if (lower === 'e' && state.selectedNodeId) {
          state.openInspectorForNode(state.selectedNodeId);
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
