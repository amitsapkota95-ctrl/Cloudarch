import {
  AlertCircle,
  CheckCircle2,
  CloudDownload,
  Eye,
  LayoutGrid,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AzureStatusResponse, AzureSyncResult } from '../../shared/types';
import { api } from '../lib/api';
import { useStudioStore } from '../store/useStudioStore';

export function SyncAzureModal() {
  const syncModalOpen = useStudioStore((s) => s.syncModalOpen);
  const setSyncModalOpen = useStudioStore((s) => s.setSyncModalOpen);
  const activeDiagram = useStudioStore((s) => s.activeDiagram);
  const openDiagram = useStudioStore((s) => s.openDiagram);
  const refreshDiagrams = useStudioStore((s) => s.refreshDiagrams);
  const refreshInventory = useStudioStore((s) => s.refreshInventory);
  const runAutoLayout = useStudioStore((s) => s.runAutoLayout);
  const showToast = useStudioStore((s) => s.showToast);

  const [status, setStatus] = useState<AzureStatusResponse | null>(null);
  const [mode, setMode] = useState<'live' | 'mock'>('live');
  const [dryRun, setDryRun] = useState(false);
  const [target, setTarget] = useState<'auto' | 'current' | 'new'>('auto');
  const [newDiagramTitle, setNewDiagramTitle] = useState('');
  const [resourceGroupFilter, setResourceGroupFilter] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [subscriptions, setSubscriptions] = useState('');
  const [kqlQuery, setKqlQuery] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AzureSyncResult | null>(null);

  useEffect(() => {
    if (!syncModalOpen) return;
    setError(null);
    setResult(null);
    void api
      .getAzureStatus()
      .then((res) => {
        setStatus(res);
        setMode(res.configured ? 'live' : 'mock');
      })
      .catch(() => {
        setMode('mock');
      });
  }, [syncModalOpen]);

  if (!syncModalOpen) return null;

  const handleRunSync = async (forceDryRun?: boolean) => {
    const isDryRun = forceDryRun ?? dryRun;
    setSyncing(true);
    setError(null);
    setResult(null);
    try {
      const subList = subscriptions
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const syncRes = await api.syncAzure({
        mock: mode === 'mock',
        dryRun: isDryRun,
        diagramId: target === 'current' ? activeDiagram?.id : undefined,
        newDiagramTitle: target === 'new' ? newDiagramTitle.trim() || 'Azure Discovery' : undefined,
        resourceGroupFilter: resourceGroupFilter.trim() || undefined,
        tenantId: mode === 'live' ? tenantId.trim() || undefined : undefined,
        clientId: mode === 'live' ? clientId.trim() || undefined : undefined,
        clientSecret: mode === 'live' ? clientSecret.trim() || undefined : undefined,
        subscriptionIds: subList.length > 0 ? subList : undefined,
        kqlQuery: kqlQuery.trim() || undefined,
      });

      setResult(syncRes);

      if (!isDryRun) {
        await refreshDiagrams();
        await refreshInventory();
        if (syncRes.diagramId) {
          await openDiagram(syncRes.diagramId);
          await runAutoLayout('RIGHT');
        }
        showToast(
          `Synced ${syncRes.componentsUpserted} Azure components & ${syncRes.edgesDiscovered} edges`,
          'success'
        );
      } else {
        showToast(
          `Dry-run preview: ${syncRes.componentsUpserted} components, ${syncRes.edgesDiscovered} edges`,
          'info'
        );
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sync-azure-title"
        className="w-full max-w-lg rounded-xl border border-[#E5E7EB] bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0078D4]/10 text-[#0078D4]">
              <CloudDownload className="h-4 w-4" />
            </div>
            <div>
              <h2 id="sync-azure-title" className="text-[14px] font-semibold text-[#0F172A]">
                Sync Azure Tenant (<code className="font-mono-meta text-[12px]">/api/sync/azure</code>)
              </h2>
              <p className="text-[11.5px] text-[#64748B]">
                Dual-KQL Resource Graph discovery · Microsoft WAF layout · preserves pinned nodes &amp; manual edges
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={() => setSyncModalOpen(false)}
            className="rounded p-1 text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="studio-scroll max-h-[70vh] space-y-4 overflow-y-auto p-5">
          {/* Mode selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                mode === 'live'
                  ? 'border-[#0078D4] bg-[#0078D4]/[0.04]'
                  : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0F172A]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0078D4]" />
                Live Resource Graph
              </div>
              <span className="mt-0.5 text-[11px] text-[#64748B]">
                {status?.configured
                  ? 'Worker secrets configured'
                  : 'Entra ID OAuth2 + Resource Graph'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMode('mock')}
              className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                mode === 'mock'
                  ? 'border-[#0078D4] bg-[#0078D4]/[0.04]'
                  : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0F172A]">
                <Sparkles className="h-3.5 w-3.5 text-[#0078D4]" />
                Mock Tenant Mode
              </div>
              <span className="mt-0.5 text-[11px] text-[#64748B]">
                Hub/Spoke PE, Peering, VNet Int &amp; VM/NSG
              </span>
            </button>
          </div>

          {/* Target Diagram & Filter */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                Diagram Strategy
              </label>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value as 'auto' | 'current' | 'new')}
                className="h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-[12px] text-[#0F172A] focus:border-[#0078D4] focus:outline-none"
              >
                <option value="auto">Auto Subscription &amp; RG C4 hierarchy</option>
                <option value="new">Full Architecture on Single Canvas</option>
                {activeDiagram && (
                  <option value="current">Merge into &ldquo;{activeDiagram.title}&rdquo;</option>
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                Resource Group Filter
              </label>
              <input
                type="text"
                value={resourceGroupFilter}
                onChange={(e) => setResourceGroupFilter(e.target.value)}
                placeholder="All RGs (optional)"
                className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] px-2.5 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
          </div>

          {target === 'new' && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569]">
                New Diagram Title
              </label>
              <input
                type="text"
                value={newDiagramTitle}
                onChange={(e) => setNewDiagramTitle(e.target.value)}
                placeholder="Azure Live Discovery"
                className="h-8 w-full rounded-md border border-[#E5E7EB] px-2.5 text-[12px] focus:border-[#0078D4] focus:outline-none"
              />
            </div>
          )}

          {/* Dry-Run Toggle */}
          <label className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] px-3 py-2 cursor-pointer">
            <div className="flex items-center gap-2">
              <Eye className="h-3.5 w-3.5 text-[#475569]" />
              <div>
                <div className="text-[12px] font-medium text-[#0F172A]">Dry-Run Preview Mode</div>
                <div className="text-[10.5px] text-[#64748B]">
                  Inspect discovered containers, components &amp; edges without writing to D1
                </div>
              </div>
            </div>
            <input
              id="sync-dry-run-checkbox"
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="h-4 w-4 accent-[#0078D4] cursor-pointer"
            />
          </label>

          {/* Live SPN Credentials */}
          {mode === 'live' && (
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold text-[#0F172A]">
                  Entra ID Service Principal (Reader role)
                </span>
                {status?.configured && (
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 border border-emerald-200">
                    Worker Secrets Ready
                  </span>
                )}
              </div>
              <p className="text-[11px] leading-relaxed text-[#64748B]">
                Uses <code className="font-mono-meta">AZURE_TENANT_ID</code>,{' '}
                <code className="font-mono-meta">AZURE_CLIENT_ID</code>, and{' '}
                <code className="font-mono-meta">AZURE_CLIENT_SECRET</code> secrets if left blank.
              </p>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  placeholder="Tenant ID (UUID)"
                  className="font-mono-meta h-8 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
                />
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="Client ID (App ID)"
                  className="font-mono-meta h-8 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
                />
              </div>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="Client Secret"
                className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
              />
              <input
                type="text"
                value={subscriptions}
                onChange={(e) => setSubscriptions(e.target.value)}
                placeholder="Subscription IDs (comma-separated, optional)"
                className="font-mono-meta h-8 w-full rounded-md border border-[#E5E7EB] bg-white px-2 text-[11.5px] focus:border-[#0078D4] focus:outline-none"
              />

              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="text-[11px] font-medium text-[#0078D4] hover:underline cursor-pointer"
              >
                {showAdvanced ? 'Hide custom KQL override' : 'Customize Resources KQL query'}
              </button>

              {showAdvanced && (
                <textarea
                  rows={3}
                  value={kqlQuery}
                  onChange={(e) => setKqlQuery(e.target.value)}
                  placeholder='Resources | project azure_resource_id = id, name, service_type = tolower(type), kind = tolower(tostring(kind)), region = location, resourceGroup, subscriptionId, sku = coalesce(tostring(sku.name), tostring(properties.sku.name), tostring(properties.hardwareProfile.vmSize), ""), tags, properties'
                  className="font-mono-meta w-full rounded-md border border-[#E5E7EB] bg-white p-2 text-[10.5px] focus:border-[#0078D4] focus:outline-none"
                />
              )}
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Sync Result Summary */}
          {result && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-[12px] text-emerald-950">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {result.dryRun ? 'Dry-Run Discovery Preview' : 'Sync Complete'} ({result.mode})
                </div>
                {result.createdDiagramIds.length > 0 && (
                  <span className="font-mono-meta text-[10.5px] text-emerald-800">
                    +{result.createdDiagramIds.length} diagram{result.createdDiagramIds.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11.5px]">
                <div>
                  Subscriptions / RGs:{' '}
                  <strong>
                    {result.subscriptionsDiscovered} / {result.resourceGroupsDiscovered}
                  </strong>
                </div>
                <div>
                  Components upserted: <strong>{result.componentsUpserted}</strong>
                </div>
                <div>
                  Nodes placed: <strong>{result.nodesPlaced}</strong>
                </div>
                <div>
                  Pinned preserved: <strong>{result.nodesPreservedPinned}</strong>
                </div>
              </div>

              {/* Extracted Azure Relationship Breakdown */}
              <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-emerald-200/80 pt-2 text-[10.5px]">
                <span className="rounded bg-white/90 px-2 py-0.5 border border-emerald-200">
                  Private Link: <strong>{result.edgeBreakdown.privateLink}</strong>
                </span>
                <span className="rounded bg-white/90 px-2 py-0.5 border border-emerald-200">
                  VNet Peering: <strong>{result.edgeBreakdown.vnetPeering}</strong>
                </span>
                <span className="rounded bg-white/90 px-2 py-0.5 border border-emerald-200">
                  VNet Integration: <strong>{result.edgeBreakdown.vnetIntegration}</strong>
                </span>
                <span className="rounded bg-white/90 px-2 py-0.5 border border-emerald-200">
                  NSG / Network: <strong>{result.edgeBreakdown.nsgAndNetwork}</strong>
                </span>
              </div>

              {!result.dryRun ? (
                <button
                  type="button"
                  onClick={() => {
                    setSyncModalOpen(false);
                    void runAutoLayout('RIGHT');
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-white border border-emerald-300 px-3 py-1.5 text-[11.5px] font-medium text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Run ELK Auto-Layout on Synced Diagram
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDryRun(false);
                    void handleRunSync(false);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[#0078D4] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#0066B4] cursor-pointer"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  Apply Sync to D1 Now
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] bg-[#FAFAFA] px-5 py-3 rounded-b-xl">
          <button
            type="button"
            onClick={() => setSyncModalOpen(false)}
            className="h-8 rounded-md border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            Close
          </button>
          <button
            id="confirm-sync-azure-btn"
            type="button"
            disabled={syncing}
            onClick={() => void handleRunSync()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0078D4] px-3.5 text-[12px] font-medium text-white hover:bg-[#0066B4] disabled:opacity-50 cursor-pointer"
          >
            {syncing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Discovering...
              </>
            ) : dryRun ? (
              <>
                <Eye className="h-3.5 w-3.5" />
                Run Dry-Run Preview
              </>
            ) : (
              <>
                <CloudDownload className="h-3.5 w-3.5" />
                {mode === 'mock' ? 'Run Mock Sync' : 'Sync Tenant Now'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
