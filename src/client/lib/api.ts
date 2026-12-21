import type {
  AzureIconManifestItem,
  AzureStatusResponse,
  AzureSyncRequest,
  AzureSyncResult,
  ComponentRecord,
  DiagramDetailResponse,
  DiagramSummary,
  SaveCanvasPayload,
} from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) msg = errBody.error;
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  fetchIconManifest: async (): Promise<AzureIconManifestItem[]> => {
    const res = await fetch('/azure-icons/manifest.json');
    if (!res.ok) throw new Error('Failed to load Azure icon manifest');
    return (await res.json()) as AzureIconManifestItem[];
  },

  listDiagrams: () => requestJson<{ diagrams: DiagramSummary[] }>('/api/diagrams'),

  getDiagram: (id: string) =>
    requestJson<DiagramDetailResponse>(`/api/diagrams/${encodeURIComponent(id)}/graph`),

  createDiagram: (payload: {
    title: string;
    parent_diagram_id?: string | null;
    link_from_node_id?: string | null;
  }) =>
    requestJson<{ diagram: DiagramSummary }>('/api/diagrams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  renameDiagram: (id: string, payload: { title?: string; parent_diagram_id?: string | null }) =>
    requestJson<{ diagram: DiagramSummary }>(`/api/diagrams/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteDiagram: (id: string) =>
    requestJson<{ deleted: string }>(`/api/diagrams/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  saveCanvas: (diagramId: string, payload: SaveCanvasPayload) =>
    requestJson<{ ok: boolean }>(`/api/diagrams/${encodeURIComponent(diagramId)}/graph`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listComponents: (q?: string) =>
    requestJson<{ components: ComponentRecord[] }>(
      q ? `/api/components?q=${encodeURIComponent(q)}` : '/api/components'
    ),

  createComponent: (payload: {
    id?: string;
    name: string;
    icon_id: string;
    service_type?: string | null;
    sku?: string | null;
    region?: string | null;
    azure_resource_id?: string | null;
    metadata_json?: string | null;
  }) =>
    requestJson<{ component: ComponentRecord }>('/api/components', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateComponent: (id: string, payload: Partial<ComponentRecord>) =>
    requestJson<{ component: ComponentRecord }>(`/api/components/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteComponent: (id: string) =>
    requestJson<{ deleted: string }>(`/api/components/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAzureStatus: () => requestJson<AzureStatusResponse>('/api/azure/status'),

  syncAzure: (payload: AzureSyncRequest) =>
    requestJson<AzureSyncResult>('/api/sync/azure', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
