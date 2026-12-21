export type NodeType = 'service' | 'group' | 'note';
export type EdgeSource = 'manual' | 'azure_sync';

export interface AzureIconManifestItem {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  serviceType: string | null;
  path: string;
}

export interface ComponentMetadata {
  tags?: Record<string, string>;
  portalUrl?: string;
  subscriptionId?: string;
  resourceGroup?: string;
  notes?: string;
  groupKind?: 'tenant' | 'subscription' | 'resource-group' | 'vnet' | 'subnet' | 'zone' | 'boundary';
  tone?: 'neutral' | 'azure' | 'amber' | 'slate';
}

export interface ComponentRecord {
  id: string;
  name: string;
  icon_id: string;
  service_type: string | null;
  sku: string | null;
  region: string | null;
  azure_resource_id: string | null;
  metadata_json: string | null;
  updated_at: string;
  usage_count?: number;
}

export interface DiagramSummary {
  id: string;
  title: string;
  parent_diagram_id: string | null;
  created_at: string;
  node_count?: number;
  edge_count?: number;
}

export interface DiagramBreadcrumb {
  id: string;
  title: string;
}

export interface DiagramNodeRecord {
  id: string;
  diagram_id: string;
  component_id: string | null;
  parent_node_id: string | null;
  node_type: NodeType;
  pos_x: number;
  pos_y: number;
  width: number | null;
  height: number | null;
  child_diagram_id: string | null;
  is_pinned: number;
  component?: ComponentRecord | null;
}

export interface DiagramEdgeRecord {
  id: string;
  diagram_id: string;
  source_node_id: string;
  target_node_id: string;
  source_handle?: string | null;
  target_handle?: string | null;
  label: string | null;
  animated: number;
  source: EdgeSource;
}

export interface DiagramDetailResponse {
  diagram: DiagramSummary;
  breadcrumbs: DiagramBreadcrumb[];
  nodes: DiagramNodeRecord[];
  edges: DiagramEdgeRecord[];
}

export interface SaveCanvasPayload {
  nodes: Array<{
    id: string;
    component_id: string | null;
    parent_node_id: string | null;
    node_type: NodeType;
    pos_x: number;
    pos_y: number;
    width: number | null;
    height: number | null;
    child_diagram_id: string | null;
    is_pinned: number;
  }>;
  edges: Array<{
    id: string;
    source_node_id: string;
    target_node_id: string;
    source_handle?: string | null;
    target_handle?: string | null;
    label: string | null;
    animated: number;
    source: EdgeSource;
  }>;
}

export interface AzureSyncRequest {
  diagramId?: string;
  newDiagramTitle?: string;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  subscriptionIds?: string[];
  resourceGroupFilter?: string;
  kqlQuery?: string;
  simulate?: boolean;
  mock?: boolean;
  dryRun?: boolean;
}

export interface AzureSyncResult {
  diagramId: string;
  createdDiagramIds: string[];
  mode: 'live' | 'mock';
  dryRun: boolean;
  subscriptionsDiscovered: number;
  resourceGroupsDiscovered: number;
  componentsUpserted: number;
  nodesPlaced: number;
  nodesPreservedPinned: number;
  edgesDiscovered: number;
  edgeBreakdown: {
    privateLink: number;
    vnetPeering: number;
    vnetIntegration: number;
    nsgAndNetwork: number;
    other: number;
  };
  warnings: string[];
}

export interface AgentImportNodeInput {
  id?: string;
  name: string;
  icon_id?: string;
  service_type?: string | null;
  node_type?: NodeType;
  sku?: string | null;
  region?: string | null;
  parent_node_id?: string | null;
  pos_x?: number;
  pos_y?: number;
  width?: number | null;
  height?: number | null;
  child_diagram_id?: string | null;
  is_pinned?: boolean | number;
  azure_resource_id?: string | null;
  tags?: Record<string, string>;
  portalUrl?: string;
  notes?: string;
}

export interface AgentImportEdgeInput {
  id?: string;
  from?: string;
  to?: string;
  source?: string;
  target?: string;
  source_node_id?: string;
  target_node_id?: string;
  label?: string | null;
  animated?: boolean | number;
}

export interface AgentImportRequest {
  title: string;
  parent_diagram_id?: string | null;
  nodes: AgentImportNodeInput[];
  edges?: AgentImportEdgeInput[];
}

export interface ReelOverlayJson {
  format: '9:16-reel';
  diagramTitle: string;
  exportedAt: string;
  nodes: Array<{
    id: string;
    name: string;
    iconPath: string;
    sku: string | null;
  }>;
  edges: Array<{
    from: string;
    to: string;
    label: string | null;
  }>;
}

export interface AzureStatusResponse {
  configured: boolean;
  hasTenantId: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
  subscriptionCount: number;
  hasApiToken: boolean;
}

export function parseMetadata(jsonStr: string | null | undefined): ComponentMetadata {
  if (!jsonStr) return {};
  try {
    const parsed = JSON.parse(jsonStr);
    if (parsed && typeof parsed === 'object') {
      return parsed as ComponentMetadata;
    }
    return {};
  } catch {
    return {};
  }
}

export function serializeMetadata(meta: ComponentMetadata): string {
  return JSON.stringify(meta);
}

export function buildAzurePortalUrl(azureResourceId: string | null | undefined, tenantId?: string): string | undefined {
  if (!azureResourceId) return undefined;
  const cleanId = azureResourceId.startsWith('/') ? azureResourceId : `/${azureResourceId}`;
  if (tenantId) {
    return `https://portal.azure.com/#@${encodeURIComponent(tenantId)}/resource${cleanId}`;
  }
  return `https://portal.azure.com/#resource${cleanId}`;
}
