import catalog from '../shared/azureServiceCatalog.json';
import {
  type AzureSyncRequest,
  type AzureSyncResult,
  buildAzurePortalUrl,
  type ComponentMetadata,
  parseMetadata,
  serializeMetadata,
} from '../shared/types';
import type { Env } from './types';

export const AZURE_RESOURCES_KQL = `Resources | project azure_resource_id = id, name, service_type = tolower(type), region = location, resourceGroup, subscriptionId, sku = coalesce(tostring(sku.name), tostring(properties.sku.name), ""), tags, properties`;

export const AZURE_CONTAINERS_KQL = `ResourceContainers | where type in~ ('microsoft.resources/subscriptions', 'microsoft.resources/subscriptions/resourcegroups') | project id, name, type, subscriptionId, resourceGroup`;

interface ResourceGraphResourceRow {
  azure_resource_id: string;
  name: string;
  service_type: string;
  region?: string;
  resourceGroup?: string;
  subscriptionId?: string;
  sku?: string | null;
  tags?: Record<string, string> | null;
  properties?: Record<string, unknown> | null;
}

interface ResourceGraphContainerRow {
  id: string;
  name: string;
  type: string;
  subscriptionId?: string;
  resourceGroup?: string;
}

type EdgeCategory = 'privateLink' | 'vnetPeering' | 'vnetIntegration' | 'nsgAndNetwork' | 'other';

interface DiscoveredEdge {
  sourceAzureId: string;
  targetAzureId: string;
  label: string;
  animated: boolean;
  category: EdgeCategory;
}

const SERVICE_TYPE_TO_ICON: Record<string, string> = {};
for (const [slug, info] of Object.entries(catalog.bySlug)) {
  if (info.serviceType) {
    SERVICE_TYPE_TO_ICON[info.serviceType.toLowerCase()] = slug;
  }
}
for (const [svcType, slug] of Object.entries(catalog.extraServiceTypeToSlug)) {
  SERVICE_TYPE_TO_ICON[svcType.toLowerCase()] = slug;
}

export function resolveIconIdForServiceType(serviceType: string | null | undefined): string {
  if (!serviceType) return 'generic-azure';
  const normalized = serviceType.toLowerCase().trim();
  if (normalized === 'microsoft.resources/subscriptions/resourcegroups') {
    return 'resource-groups';
  }
  if (SERVICE_TYPE_TO_ICON[normalized]) {
    return SERVICE_TYPE_TO_ICON[normalized];
  }
  const parts = normalized.split('/');
  if (parts.length > 2) {
    const parentType = `${parts[0]}/${parts[1]}`;
    if (SERVICE_TYPE_TO_ICON[parentType]) {
      return SERVICE_TYPE_TO_ICON[parentType];
    }
  }
  return 'generic-azure';
}

function isGroupServiceType(serviceType: string): boolean {
  const lower = serviceType.toLowerCase();
  return (
    lower === 'microsoft.resources/subscriptions' ||
    lower === 'microsoft.resources/resourcegroups' ||
    lower === 'microsoft.resources/subscriptions/resourcegroups' ||
    lower === 'microsoft.network/virtualnetworks' ||
    lower === 'microsoft.network/virtualnetworks/subnets'
  );
}

function inferGroupKind(serviceType: string): ComponentMetadata['groupKind'] {
  const lower = serviceType.toLowerCase();
  if (lower === 'microsoft.resources/subscriptions') return 'subscription';
  if (
    lower === 'microsoft.resources/resourcegroups' ||
    lower === 'microsoft.resources/subscriptions/resourcegroups'
  ) {
    return 'resource-group';
  }
  if (lower === 'microsoft.network/virtualnetworks') return 'vnet';
  if (lower === 'microsoft.network/virtualnetworks/subnets') return 'subnet';
  return 'boundary';
}

function slugId(prefix: string, raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42);
  return `${prefix}-${clean || 'default'}`;
}

function extractVnetIdFromSubnetId(subnetId: string): string | null {
  const match = subnetId.match(
    /^(\/subscriptions\/[^/]+\/resourcegroups\/[^/]+\/providers\/microsoft\.network\/virtualnetworks\/[^/]+)\/subnets\/[^/]+$/i
  );
  return match ? match[1].toLowerCase() : null;
}

/**
 * Pure Web fetch() OAuth2 client-credentials token request to Azure Entra ID.
 */
async function fetchAzureAccessToken(
  tenantId: string,
  clientId: string,
  clientSecret: string
): Promise<string> {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://management.azure.com/.default',
  });

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Entra ID OAuth2 failed (${res.status}): ${errText.slice(0, 320)}`);
  }

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('Entra ID OAuth2 response did not include an access_token.');
  }
  return data.access_token;
}

/**
 * Pure Web fetch() Azure Resource Graph REST query with $skipToken pagination.
 */
async function queryAzureResourceGraph<T>(
  accessToken: string,
  kqlQuery: string,
  subscriptionIds?: string[]
): Promise<T[]> {
  const endpoint =
    'https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01';
  const rows: T[] = [];
  let skipToken: string | undefined;

  for (let page = 0; page < 8; page++) {
    const payload: Record<string, unknown> = {
      query: kqlQuery,
      options: {
        resultFormat: 'objectArray',
        $top: 500,
        ...(skipToken ? { $skipToken: skipToken } : {}),
      },
    };
    if (subscriptionIds && subscriptionIds.length > 0) {
      payload.subscriptions = subscriptionIds;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Azure Resource Graph error (${res.status}): ${errText.slice(0, 360)}`);
    }

    const json = (await res.json()) as { data?: T[]; $skipToken?: string };
    if (Array.isArray(json.data)) {
      rows.push(...json.data);
    }
    if (!json.$skipToken) break;
    skipToken = json.$skipToken;
  }

  return rows;
}

/**
 * Extracts Azure topology edges & parent group nesting from Resource Graph properties:
 * - Private Endpoints -> privateLinkServiceId (Private Link)
 * - VNet Peerings -> remoteVirtualNetwork.id (VNet Peering)
 * - App Service / Functions -> virtualNetworkSubnetId (VNet Integration)
 * - VMs -> NIC -> Subnet/NSG nesting
 */
function extractAzureTopology(resources: ResourceGraphResourceRow[]): {
  visibleResources: ResourceGraphResourceRow[];
  parentByAzureId: Map<string, string>;
  edges: DiscoveredEdge[];
} {
  // Synthesize subnet group nodes if VNets expose inline properties.subnets and they are referenced
  const nicInfoById = new Map<string, { subnetId?: string; vnetId?: string; nsgId?: string }>();
  const subnetNsgById = new Map<string, string>();
  const subnetOwnerVnet = new Map<string, string>();

  for (const r of resources) {
    const typeLower = r.service_type.toLowerCase();
    const idLower = r.azure_resource_id.toLowerCase();
    const props = (r.properties || {}) as Record<string, unknown>;

    if (typeLower === 'microsoft.network/networkinterfaces') {
      const ipConfigs = Array.isArray(props.ipConfigurations)
        ? (props.ipConfigurations as Array<Record<string, unknown>>)
        : [];
      let subnetId: string | undefined;
      for (const cfg of ipConfigs) {
        const cfgProps = (cfg.properties || {}) as Record<string, unknown>;
        const sub = cfgProps.subnet as { id?: string } | undefined;
        if (sub?.id) {
          subnetId = sub.id.toLowerCase();
          break;
        }
      }
      const nsg = props.networkSecurityGroup as { id?: string } | undefined;
      nicInfoById.set(idLower, {
        subnetId,
        vnetId: subnetId ? extractVnetIdFromSubnetId(subnetId) || undefined : undefined,
        nsgId: nsg?.id ? nsg.id.toLowerCase() : undefined,
      });
    }

    if (typeLower === 'microsoft.network/virtualnetworks') {
      const subnets = Array.isArray(props.subnets)
        ? (props.subnets as Array<Record<string, unknown>>)
        : [];
      for (const sub of subnets) {
        const subId = typeof sub.id === 'string' ? sub.id.toLowerCase() : null;
        if (!subId) continue;
        subnetOwnerVnet.set(subId, idLower);
        const subProps = (sub.properties || {}) as Record<string, unknown>;
        const nsg = subProps.networkSecurityGroup as { id?: string } | undefined;
        if (nsg?.id) {
          subnetNsgById.set(subId, nsg.id.toLowerCase());
        }
      }
    }
  }

  // Filter out low-level NICs & OS disks from canvas clutter while keeping them for VM -> Subnet/NSG bridging
  const visibleResources = resources.filter((r) => {
    const t = r.service_type.toLowerCase();
    return t !== 'microsoft.network/networkinterfaces' && t !== 'microsoft.compute/disks';
  });

  const visibleById = new Map<string, ResourceGraphResourceRow>();
  for (const r of visibleResources) {
    visibleById.set(r.azure_resource_id.toLowerCase(), r);
  }

  const parentByAzureId = new Map<string, string>();
  const edges: DiscoveredEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (
    src: string,
    tgt: string,
    label: string,
    category: EdgeCategory,
    animated = false
  ) => {
    if (!src || !tgt || src === tgt) return;
    if (!visibleById.has(src) || !visibleById.has(tgt)) return;
    const key = `${src}->${tgt}::${label}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ sourceAzureId: src, targetAzureId: tgt, label, animated, category });
  };

  const resolveContainerTarget = (subnetOrVnetId: string): string | null => {
    const lower = subnetOrVnetId.toLowerCase();
    if (visibleById.has(lower)) return lower;
    const vnetId = extractVnetIdFromSubnetId(lower) || subnetOwnerVnet.get(lower) || null;
    if (vnetId && visibleById.has(vnetId)) return vnetId;
    return null;
  };

  for (const res of visibleResources) {
    const idLower = res.azure_resource_id.toLowerCase();
    const typeLower = res.service_type.toLowerCase();
    const props = (res.properties || {}) as Record<string, unknown>;

    // 1. Private Endpoints -> privateLinkServiceId (Private Link)
    if (typeLower === 'microsoft.network/privateendpoints') {
      const conns = [
        ...(Array.isArray(props.privateLinkServiceConnections)
          ? (props.privateLinkServiceConnections as Array<Record<string, unknown>>)
          : []),
        ...(Array.isArray(props.manualPrivateLinkServiceConnections)
          ? (props.manualPrivateLinkServiceConnections as Array<Record<string, unknown>>)
          : []),
      ];
      for (const conn of conns) {
        const cProps = (conn.properties || {}) as Record<string, unknown>;
        const targetId =
          typeof cProps.privateLinkServiceId === 'string'
            ? cProps.privateLinkServiceId.toLowerCase()
            : null;
        if (targetId) {
          addEdge(idLower, targetId, 'Private Link', 'privateLink', true);
        }
      }

      const peSubnet = props.subnet as { id?: string } | undefined;
      if (peSubnet?.id) {
        const containerId = resolveContainerTarget(peSubnet.id);
        if (containerId && containerId !== idLower) {
          parentByAzureId.set(idLower, containerId);
        }
      }
    }

    // 2. VNet Peerings -> remoteVirtualNetwork.id (VNet Peering)
    if (typeLower === 'microsoft.network/virtualnetworks') {
      const peerings = Array.isArray(props.virtualNetworkPeerings)
        ? (props.virtualNetworkPeerings as Array<Record<string, unknown>>)
        : [];
      for (const p of peerings) {
        const pProps = (p.properties || {}) as Record<string, unknown>;
        const remoteVnet = pProps.remoteVirtualNetwork as { id?: string } | undefined;
        if (remoteVnet?.id) {
          addEdge(idLower, remoteVnet.id.toLowerCase(), 'VNet Peering', 'vnetPeering', true);
        }
      }
    }

    // 3. App Service / Functions -> virtualNetworkSubnetId (VNet Integration)
    if (
      typeLower === 'microsoft.web/sites' ||
      typeLower === 'microsoft.web/sites/functions' ||
      typeof props.virtualNetworkSubnetId === 'string'
    ) {
      const vnetSubnetId =
        typeof props.virtualNetworkSubnetId === 'string' ? props.virtualNetworkSubnetId : null;
      if (vnetSubnetId) {
        const targetContainer = resolveContainerTarget(vnetSubnetId);
        if (targetContainer) {
          addEdge(idLower, targetContainer, 'VNet Integration', 'vnetIntegration', true);
        }
      }
    }

    // 4. VMs -> NIC -> Subnet/NSG nesting
    if (typeLower === 'microsoft.compute/virtualmachines') {
      const netProfile = (props.networkProfile || {}) as Record<string, unknown>;
      const nics = Array.isArray(netProfile.networkInterfaces)
        ? (netProfile.networkInterfaces as Array<{ id?: string }>)
        : [];
      for (const nicRef of nics) {
        if (!nicRef.id) continue;
        const nicInfo = nicInfoById.get(nicRef.id.toLowerCase());
        if (!nicInfo) continue;

        if (nicInfo.subnetId) {
          const containerId = resolveContainerTarget(nicInfo.subnetId);
          if (containerId && containerId !== idLower) {
            parentByAzureId.set(idLower, containerId);
          }
          const subnetNsg = subnetNsgById.get(nicInfo.subnetId);
          if (subnetNsg) {
            addEdge(idLower, subnetNsg, 'Subnet NSG', 'nsgAndNetwork', false);
          }
        }
        if (nicInfo.nsgId) {
          addEdge(idLower, nicInfo.nsgId, 'NIC NSG', 'nsgAndNetwork', false);
        }
      }
    }

    // Generic subnet containment (e.g., Firewall, Application Gateway, AKS, Container Apps)
    if (!parentByAzureId.has(idLower) && !isGroupServiceType(typeLower)) {
      const subnetProp = props.subnet as { id?: string } | undefined;
      if (subnetProp?.id) {
        const containerId = resolveContainerTarget(subnetProp.id);
        if (containerId && containerId !== idLower) {
          parentByAzureId.set(idLower, containerId);
        }
      }
    }

    // Diagnostics workspace reference
    if (typeof props.workspaceResourceId === 'string') {
      addEdge(
        idLower,
        props.workspaceResourceId.toLowerCase(),
        'Diagnostics',
        'other',
        false
      );
    }

    // Key Vault / Backend direct references if present
    if (typeof props.keyVaultResourceId === 'string') {
      addEdge(idLower, props.keyVaultResourceId.toLowerCase(), 'Key Vault Secrets', 'other', false);
    }
    if (typeof props.backendTargetId === 'string') {
      addEdge(idLower, props.backendTargetId.toLowerCase(), 'Routes to', 'other', true);
    }
  }

  return { visibleResources, parentByAzureId, edges };
}

/**
 * Realistic dual-query mock Azure Resource Graph dataset for local testing
 * before configuring live Entra ID Service Principal secrets.
 */
function buildMockDiscoveryDataset(resourceGroupFilter?: string): {
  containers: ResourceGraphContainerRow[];
  resources: ResourceGraphResourceRow[];
} {
  const subId = '8f3c1a20-9b44-4c8d-9f12-7a0e54c219ab';
  const subArmId = `/subscriptions/${subId}`;
  const rgHub = 'rg-hub-network-prod';
  const rgApp = resourceGroupFilter?.trim() || 'rg-app-workloads-prod';

  const rgHubId = `${subArmId}/resourceGroups/${rgHub}`;
  const rgAppId = `${subArmId}/resourceGroups/${rgApp}`;

  const vnetHubId = `${rgHubId}/providers/Microsoft.Network/virtualNetworks/vnet-hub-eastus2`;
  const vnetSpokeId = `${rgAppId}/providers/Microsoft.Network/virtualNetworks/vnet-spoke-app-eastus2`;
  const snetAppId = `${vnetSpokeId}/subnets/snet-app-integration`;
  const snetVmId = `${vnetSpokeId}/subnets/snet-vm-compute`;
  const snetPeId = `${vnetSpokeId}/subnets/snet-private-endpoints`;
  const snetFwId = `${vnetHubId}/subnets/AzureFirewallSubnet`;

  const nsgComputeId = `${rgAppId}/providers/Microsoft.Network/networkSecurityGroups/nsg-compute-prod`;
  const nicVmId = `${rgAppId}/providers/Microsoft.Network/networkInterfaces/nic-batch-runner-01`;
  const vmId = `${rgAppId}/providers/Microsoft.Compute/virtualMachines/vm-batch-runner-01`;
  const appSvcId = `${rgAppId}/providers/Microsoft.Web/sites/app-checkout-api`;
  const sqlId = `${rgAppId}/providers/Microsoft.Sql/servers/sql-checkout-prod`;
  const peSqlId = `${rgAppId}/providers/Microsoft.Network/privateEndpoints/pe-sql-checkout`;
  const kvId = `${rgAppId}/providers/Microsoft.KeyVault/vaults/kv-checkout-prod`;
  const aoaiId = `${rgAppId}/providers/Microsoft.CognitiveServices/accounts/aoai-checkout-prod`;
  const peAoaiId = `${rgAppId}/providers/Microsoft.Network/privateEndpoints/pe-aoai-checkout`;
  const fwId = `${rgHubId}/providers/Microsoft.Network/azureFirewalls/afw-hub-eastus2`;
  const bastionId = `${rgHubId}/providers/Microsoft.Network/bastionHosts/bas-hub-eastus2`;
  const lawId = `${rgHubId}/providers/Microsoft.OperationalInsights/workspaces/law-hub-platform`;

  const allContainers: ResourceGraphContainerRow[] = [
    {
      id: subArmId,
      name: 'sub-production-platform',
      type: 'microsoft.resources/subscriptions',
      subscriptionId: subId,
    },
    {
      id: rgHubId,
      name: rgHub,
      type: 'microsoft.resources/subscriptions/resourcegroups',
      subscriptionId: subId,
      resourceGroup: rgHub,
    },
    {
      id: rgAppId,
      name: rgApp,
      type: 'microsoft.resources/subscriptions/resourcegroups',
      subscriptionId: subId,
      resourceGroup: rgApp,
    },
  ];

  const allResources: ResourceGraphResourceRow[] = [
    {
      azure_resource_id: vnetHubId,
      name: 'vnet-hub-eastus2',
      service_type: 'microsoft.network/virtualnetworks',
      region: 'eastus2',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: '10.0.0.0/16',
      tags: { env: 'prod', role: 'hub' },
      properties: {
        virtualNetworkPeerings: [
          {
            name: 'peer-hub-to-spoke',
            properties: { remoteVirtualNetwork: { id: vnetSpokeId } },
          },
        ],
      },
    },
    {
      azure_resource_id: fwId,
      name: 'afw-hub-eastus2',
      service_type: 'microsoft.network/azurefirewalls',
      region: 'eastus2',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: 'AZFW_VNet',
      tags: { env: 'prod', tier: 'Premium' },
      properties: {
        subnet: { id: snetFwId },
        workspaceResourceId: lawId,
      },
    },
    {
      azure_resource_id: bastionId,
      name: 'bas-hub-eastus2',
      service_type: 'microsoft.network/bastionhosts',
      region: 'eastus2',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: 'Standard',
      tags: { env: 'prod' },
      properties: {
        subnet: { id: snetFwId },
      },
    },
    {
      azure_resource_id: lawId,
      name: 'law-hub-platform',
      service_type: 'microsoft.operationalinsights/workspaces',
      region: 'eastus2',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: 'PerGB2018',
      tags: { env: 'prod', retention: '90d' },
      properties: {},
    },
    {
      azure_resource_id: vnetSpokeId,
      name: 'vnet-spoke-app-eastus2',
      service_type: 'microsoft.network/virtualnetworks',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: '10.40.0.0/16',
      tags: { env: 'prod', role: 'spoke' },
      properties: {
        subnets: [
          {
            id: snetVmId,
            name: 'snet-vm-compute',
            properties: { networkSecurityGroup: { id: nsgComputeId } },
          },
          { id: snetAppId, name: 'snet-app-integration', properties: {} },
          { id: snetPeId, name: 'snet-private-endpoints', properties: {} },
        ],
        virtualNetworkPeerings: [
          {
            name: 'peer-spoke-to-hub',
            properties: { remoteVirtualNetwork: { id: vnetHubId } },
          },
        ],
      },
    },
    {
      azure_resource_id: appSvcId,
      name: 'app-checkout-api',
      service_type: 'microsoft.web/sites',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: 'P1v3',
      tags: { env: 'prod', team: 'checkout' },
      properties: {
        virtualNetworkSubnetId: snetAppId,
        keyVaultResourceId: kvId,
        backendTargetId: peSqlId,
      },
    },
    {
      azure_resource_id: nicVmId,
      name: 'nic-batch-runner-01',
      service_type: 'microsoft.network/networkinterfaces',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: '',
      tags: { env: 'prod' },
      properties: {
        networkSecurityGroup: { id: nsgComputeId },
        ipConfigurations: [{ properties: { subnet: { id: snetVmId } } }],
      },
    },
    {
      azure_resource_id: vmId,
      name: 'vm-batch-runner-01',
      service_type: 'microsoft.compute/virtualmachines',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: 'Standard_D4s_v5',
      tags: { env: 'prod', role: 'batch' },
      properties: {
        networkProfile: { networkInterfaces: [{ id: nicVmId }] },
        keyVaultResourceId: kvId,
      },
    },
    {
      azure_resource_id: nsgComputeId,
      name: 'nsg-compute-prod',
      service_type: 'microsoft.network/networksecuritygroups',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: '',
      tags: { env: 'prod', rules: 'strict' },
      properties: {
        subnet: { id: snetVmId },
      },
    },
    {
      azure_resource_id: peSqlId,
      name: 'pe-sql-checkout',
      service_type: 'microsoft.network/privateendpoints',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: '',
      tags: { env: 'prod' },
      properties: {
        subnet: { id: snetPeId },
        privateLinkServiceConnections: [{ properties: { privateLinkServiceId: sqlId } }],
      },
    },
    {
      azure_resource_id: sqlId,
      name: 'sql-checkout-prod',
      service_type: 'microsoft.sql/servers',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: 'GP_Gen5_4',
      tags: { env: 'prod', pii: 'true' },
      properties: {},
    },
    {
      azure_resource_id: peAoaiId,
      name: 'pe-aoai-checkout',
      service_type: 'microsoft.network/privateendpoints',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: '',
      tags: { env: 'prod' },
      properties: {
        subnet: { id: snetPeId },
        privateLinkServiceConnections: [{ properties: { privateLinkServiceId: aoaiId } }],
      },
    },
    {
      azure_resource_id: aoaiId,
      name: 'aoai-checkout-prod',
      service_type: 'microsoft.cognitiveservices/accounts',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: 'S0',
      tags: { env: 'prod', model: 'gpt-4o' },
      properties: {},
    },
    {
      azure_resource_id: kvId,
      name: 'kv-checkout-prod',
      service_type: 'microsoft.keyvault/vaults',
      region: 'eastus2',
      resourceGroup: rgApp,
      subscriptionId: subId,
      sku: 'standard',
      tags: { env: 'prod', rbac: 'true' },
      properties: {
        subnet: { id: snetPeId },
      },
    },
  ];

  if (resourceGroupFilter?.trim()) {
    const rgLower = resourceGroupFilter.trim().toLowerCase();
    return {
      containers: allContainers.filter(
        (c) =>
          c.type.toLowerCase() === 'microsoft.resources/subscriptions' ||
          (c.resourceGroup || c.name).toLowerCase() === rgLower
      ),
      resources: allResources.filter((r) => (r.resourceGroup || '').toLowerCase() === rgLower),
    };
  }

  return { containers: allContainers, resources: allResources };
}

export async function syncAzureTenantToD1(
  db: D1Database,
  env: Env,
  req: AzureSyncRequest
): Promise<AzureSyncResult> {
  const tenantId = req.tenantId?.trim() || env.AZURE_TENANT_ID?.trim();
  const clientId = req.clientId?.trim() || env.AZURE_CLIENT_ID?.trim();
  const clientSecret = req.clientSecret?.trim() || env.AZURE_CLIENT_SECRET?.trim();
  const envSubs = env.AZURE_SUBSCRIPTION_IDS
    ? env.AZURE_SUBSCRIPTION_IDS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;
  const subscriptionIds =
    req.subscriptionIds && req.subscriptionIds.length > 0 ? req.subscriptionIds : envSubs;

  const isMock = Boolean(req.mock || req.simulate);
  const dryRun = Boolean(req.dryRun);
  const warnings: string[] = [];

  let containers: ResourceGraphContainerRow[] = [];
  let rawResources: ResourceGraphResourceRow[] = [];

  if (isMock) {
    const mockData = buildMockDiscoveryDataset(req.resourceGroupFilter);
    containers = mockData.containers;
    rawResources = mockData.resources;
  } else {
    if (!tenantId || !clientId || !clientSecret) {
      throw new Error(
        'Missing Azure credentials. Configure AZURE_TENANT_ID, AZURE_CLIENT_ID, and AZURE_CLIENT_SECRET as Worker secrets (or provide them in the Sync modal), or enable Mock / Dry-Run mode to test locally.'
      );
    }

    const token = await fetchAzureAccessToken(tenantId, clientId, clientSecret);

    const rgClause = req.resourceGroupFilter?.trim()
      ? ` | where resourceGroup =~ '${req.resourceGroupFilter.trim().replace(/'/g, "''")}'`
      : '';
    const resourcesKql = req.kqlQuery?.trim() || `${AZURE_RESOURCES_KQL}${rgClause}`;

    const [queriedResources, queriedContainers] = await Promise.all([
      queryAzureResourceGraph<ResourceGraphResourceRow>(token, resourcesKql, subscriptionIds),
      queryAzureResourceGraph<ResourceGraphContainerRow>(token, AZURE_CONTAINERS_KQL, subscriptionIds),
    ]);

    rawResources = queriedResources;
    containers = queriedContainers;
  }

  const subscriptions = containers.filter(
    (c) => c.type.toLowerCase() === 'microsoft.resources/subscriptions'
  );
  const resourceGroups = containers.filter(
    (c) => c.type.toLowerCase() === 'microsoft.resources/subscriptions/resourcegroups'
  );

  const { visibleResources, parentByAzureId, edges } = extractAzureTopology(rawResources);

  const edgeBreakdown = {
    privateLink: edges.filter((e) => e.category === 'privateLink').length,
    vnetPeering: edges.filter((e) => e.category === 'vnetPeering').length,
    vnetIntegration: edges.filter((e) => e.category === 'vnetIntegration').length,
    nsgAndNetwork: edges.filter((e) => e.category === 'nsgAndNetwork').length,
    other: edges.filter((e) => e.category === 'other').length,
  };

  // Load existing components & diagrams to check upserts and pinned preservation
  const [existingCompsRes, existingDiagsRes] = await Promise.all([
    db
      .prepare('SELECT id, azure_resource_id, metadata_json FROM components WHERE azure_resource_id IS NOT NULL')
      .all<{ id: string; azure_resource_id: string; metadata_json: string | null }>(),
    db.prepare('SELECT id, title, parent_diagram_id FROM diagrams').all<{
      id: string;
      title: string;
      parent_diagram_id: string | null;
    }>(),
  ]);

  const existingCompByAzureId = new Map<string, { id: string; metadata_json: string | null }>();
  for (const row of existingCompsRes.results || []) {
    existingCompByAzureId.set(row.azure_resource_id.toLowerCase(), {
      id: row.id,
      metadata_json: row.metadata_json,
    });
  }

  const existingDiagramIds = new Set((existingDiagsRes.results || []).map((d) => d.id));
  const statements: D1PreparedStatement[] = [];
  const compIdByAzureId = new Map<string, string>();
  const createdDiagramIds: string[] = [];

  // Upsert container components (Subscriptions + Resource Groups) & visible Azure resources
  const allComponentsToUpsert: Array<{
    azureId: string;
    name: string;
    serviceType: string;
    sku: string | null;
    region: string | null;
    tags: Record<string, string>;
    subscriptionId?: string;
    resourceGroup?: string;
  }> = [
    ...containers.map((c) => ({
      azureId: c.id,
      name: c.name,
      serviceType: c.type.toLowerCase(),
      sku: null,
      region: null,
      tags: {},
      subscriptionId: c.subscriptionId,
      resourceGroup: c.resourceGroup,
    })),
    ...visibleResources.map((r) => ({
      azureId: r.azure_resource_id,
      name: r.name,
      serviceType: r.service_type.toLowerCase(),
      sku: r.sku && r.sku.trim() ? r.sku.trim() : null,
      region: r.region || null,
      tags: r.tags || {},
      subscriptionId: r.subscriptionId,
      resourceGroup: r.resourceGroup,
    })),
  ];

  for (const item of allComponentsToUpsert) {
    const lowerId = item.azureId.toLowerCase();
    const existing = existingCompByAzureId.get(lowerId);
    const compId = existing?.id || `comp-${crypto.randomUUID().slice(0, 10)}`;
    compIdByAzureId.set(lowerId, compId);

    const iconId = resolveIconIdForServiceType(item.serviceType);
    if (iconId === 'generic-azure') {
      warnings.push(`Unmatched Azure type "${item.serviceType}" mapped to generic fallback icon.`);
    }

    const prevMeta = parseMetadata(existing?.metadata_json);
    const mergedMeta: ComponentMetadata = {
      ...prevMeta,
      tags: Object.keys(item.tags).length > 0 ? item.tags : prevMeta.tags || {},
      portalUrl: buildAzurePortalUrl(item.azureId, tenantId) || prevMeta.portalUrl,
      subscriptionId: item.subscriptionId || prevMeta.subscriptionId,
      resourceGroup: item.resourceGroup || prevMeta.resourceGroup,
      ...(isGroupServiceType(item.serviceType) ? { groupKind: inferGroupKind(item.serviceType) } : {}),
    };

    if (existing) {
      statements.push(
        db
          .prepare(
            `UPDATE components
             SET name = ?, icon_id = ?, service_type = ?, sku = ?, region = ?, metadata_json = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          )
          .bind(
            item.name,
            iconId,
            item.serviceType,
            item.sku,
            item.region,
            serializeMetadata(mergedMeta),
            compId
          )
      );
    } else {
      statements.push(
        db
          .prepare(
            `INSERT INTO components
             (id, name, icon_id, service_type, sku, region, azure_resource_id, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            compId,
            item.name,
            iconId,
            item.serviceType,
            item.sku,
            item.region,
            item.azureId,
            serializeMetadata(mergedMeta)
          )
      );
    }
  }

  // Helper to sync a set of resources + edges into a target diagram while NEVER moving pinned nodes or deleting manual edges
  let totalNodesPlaced = 0;
  let totalNodesPreservedPinned = 0;
  let totalEdgesWritten = 0;

  const syncIntoDiagram = async (
    targetDiagramId: string,
    items: Array<{
      azureId: string;
      serviceType: string;
      childDiagramId?: string | null;
    }>,
    diagramEdges: DiscoveredEdge[]
  ) => {
    const existingNodesRes = await db
      .prepare('SELECT * FROM diagram_nodes WHERE diagram_id = ?')
      .bind(targetDiagramId)
      .all<{
        id: string;
        component_id: string | null;
        parent_node_id: string | null;
        node_type: string;
        pos_x: number;
        pos_y: number;
        width: number | null;
        height: number | null;
        child_diagram_id: string | null;
        is_pinned: number;
      }>();

    const existingNodeByCompId = new Map<string, (typeof existingNodesRes.results)[number]>();
    for (const n of existingNodesRes.results || []) {
      if (n.component_id) existingNodeByCompId.set(n.component_id, n);
    }

    const sorted = [...items].sort((a, b) => {
      const ag = isGroupServiceType(a.serviceType) ? 0 : 1;
      const bg = isGroupServiceType(b.serviceType) ? 0 : 1;
      return ag - bg;
    });

    const nodeIdByAzureId = new Map<string, string>();
    for (const item of sorted) {
      const lowerId = item.azureId.toLowerCase();
      const compId = compIdByAzureId.get(lowerId);
      if (!compId) continue;
      const existing = existingNodeByCompId.get(compId);
      nodeIdByAzureId.set(lowerId, existing?.id || `node-${crypto.randomUUID().slice(0, 10)}`);
    }

    let groupIdx = 0;
    let rootIdx = 0;
    const childCountByParent = new Map<string, number>();

    for (const item of sorted) {
      const lowerId = item.azureId.toLowerCase();
      const compId = compIdByAzureId.get(lowerId);
      const nodeId = nodeIdByAzureId.get(lowerId);
      if (!compId || !nodeId) continue;

      const existing = existingNodeByCompId.get(compId);
      const parentAzureId = parentByAzureId.get(lowerId);
      const parentNodeId =
        parentAzureId && nodeIdByAzureId.has(parentAzureId)
          ? nodeIdByAzureId.get(parentAzureId)!
          : null;
      const nodeType = isGroupServiceType(item.serviceType) ? 'group' : 'service';

      if (existing) {
        if (existing.is_pinned) {
          // Critical rule: never overwrite pos_x/pos_y of pinned nodes!
          totalNodesPreservedPinned++;
          if (item.childDiagramId && !existing.child_diagram_id) {
            statements.push(
              db
                .prepare('UPDATE diagram_nodes SET child_diagram_id = ? WHERE id = ?')
                .bind(item.childDiagramId, existing.id)
            );
          }
        } else {
          statements.push(
            db
              .prepare(
                'UPDATE diagram_nodes SET parent_node_id = ?, child_diagram_id = COALESCE(child_diagram_id, ?) WHERE id = ?'
              )
              .bind(parentNodeId ?? existing.parent_node_id, item.childDiagramId || null, existing.id)
          );
        }
        continue;
      }

      let posX = 48;
      let posY = 80;
      let width = 208;
      let height = 80;

      if (nodeType === 'group') {
        posX = 320 + groupIdx * 760;
        posY = 60;
        width = 700;
        height = 460;
        groupIdx++;
      } else if (parentNodeId) {
        const idx = childCountByParent.get(parentNodeId) || 0;
        childCountByParent.set(parentNodeId, idx + 1);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        posX = 36 + col * 280;
        posY = 66 + row * 124;
      } else {
        const col = rootIdx % 2;
        const row = Math.floor(rootIdx / 2);
        posX = col === 0 ? 40 : 1080;
        posY = 80 + row * 128;
        rootIdx++;
      }

      statements.push(
        db
          .prepare(
            `INSERT INTO diagram_nodes
             (id, diagram_id, component_id, parent_node_id, node_type, pos_x, pos_y, width, height, child_diagram_id, is_pinned)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
          )
          .bind(
            nodeId,
            targetDiagramId,
            compId,
            parentNodeId,
            nodeType,
            posX,
            posY,
            width,
            height,
            item.childDiagramId || null
          )
      );
      totalNodesPlaced++;
    }

    // Critical rule: only replace source = 'azure_sync' edges, NEVER delete source = 'manual' edges!
    statements.push(
      db
        .prepare(`DELETE FROM diagram_edges WHERE diagram_id = ? AND source = 'azure_sync'`)
        .bind(targetDiagramId)
    );

    for (const edge of diagramEdges) {
      const srcNodeId = nodeIdByAzureId.get(edge.sourceAzureId);
      const tgtNodeId = nodeIdByAzureId.get(edge.targetAzureId);
      if (!srcNodeId || !tgtNodeId) continue;

      statements.push(
        db
          .prepare(
            `INSERT INTO diagram_edges
             (id, diagram_id, source_node_id, target_node_id, label, animated, source)
             VALUES (?, ?, ?, ?, ?, ?, 'azure_sync')`
          )
          .bind(
            `edge-az-${crypto.randomUUID().slice(0, 10)}`,
            targetDiagramId,
            srcNodeId,
            tgtNodeId,
            edge.label,
            edge.animated ? 1 : 0
          )
      );
      totalEdgesWritten++;
    }
  };

  let primaryDiagramId = req.diagramId || '';

  if (req.diagramId) {
    // Explicit single-diagram target mode
    await syncIntoDiagram(
      req.diagramId,
      visibleResources.map((r) => ({
        azureId: r.azure_resource_id,
        serviceType: r.service_type,
      })),
      edges
    );
  } else if (req.newDiagramTitle?.trim()) {
    // Explicit single new diagram requested
    primaryDiagramId = `diag-${crypto.randomUUID().slice(0, 8)}`;
    createdDiagramIds.push(primaryDiagramId);
    statements.push(
      db
        .prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, NULL)')
        .bind(primaryDiagramId, req.newDiagramTitle.trim())
    );
    await syncIntoDiagram(
      primaryDiagramId,
      visibleResources.map((r) => ({
        azureId: r.azure_resource_id,
        serviceType: r.service_type,
      })),
      edges
    );
  } else {
    // Auto-create Subscription & Resource Group C4 hierarchy if missing!
    const subDiagramBySubId = new Map<string, string>();
    const rgDiagramByKey = new Map<string, string>();

    for (const sub of subscriptions) {
      const subKey = (sub.subscriptionId || sub.name).toLowerCase();
      const diagId = slugId('diag-sub', sub.name);
      subDiagramBySubId.set(subKey, diagId);
      if (!primaryDiagramId) primaryDiagramId = diagId;

      if (!existingDiagramIds.has(diagId)) {
        existingDiagramIds.add(diagId);
        createdDiagramIds.push(diagId);
        statements.push(
          db
            .prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, NULL)')
            .bind(diagId, `Subscription: ${sub.name}`)
        );
      }
    }

    for (const rg of resourceGroups) {
      const subKey = (rg.subscriptionId || '').toLowerCase();
      const parentDiagId = subDiagramBySubId.get(subKey) || null;
      const rgName = rg.resourceGroup || rg.name;
      const diagId = slugId('diag-rg', `${rgName}`);
      rgDiagramByKey.set(`${subKey}::${rgName.toLowerCase()}`, diagId);

      if (!existingDiagramIds.has(diagId)) {
        existingDiagramIds.add(diagId);
        createdDiagramIds.push(diagId);
        statements.push(
          db
            .prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, ?)')
            .bind(diagId, `RG: ${rgName}`, parentDiagId)
        );
      }
    }

    // Fallback if ResourceContainers returned no subscriptions/RGs
    if (!primaryDiagramId) {
      primaryDiagramId = `diag-az-${crypto.randomUUID().slice(0, 8)}`;
      createdDiagramIds.push(primaryDiagramId);
      statements.push(
        db
          .prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, NULL)')
          .bind(primaryDiagramId, `Azure Discovery (${new Date().toISOString().slice(0, 10)})`)
      );
      await syncIntoDiagram(
        primaryDiagramId,
        visibleResources.map((r) => ({
          azureId: r.azure_resource_id,
          serviceType: r.service_type,
        })),
        edges
      );
    } else {
      // Populate each Subscription overview diagram with its RGs (linked via child_diagram_id!) + VNets + VNet Peerings
      for (const sub of subscriptions) {
        const subKey = (sub.subscriptionId || sub.name).toLowerCase();
        const subDiagId = subDiagramBySubId.get(subKey)!;
        const subRgs = resourceGroups.filter((rg) => (rg.subscriptionId || '').toLowerCase() === subKey);
        const subVnets = visibleResources.filter(
          (r) =>
            (r.subscriptionId || '').toLowerCase() === subKey &&
            r.service_type.toLowerCase() === 'microsoft.network/virtualnetworks'
        );

        const overviewItems = [
          ...subRgs.map((rg) => {
            const rgName = rg.resourceGroup || rg.name;
            return {
              azureId: rg.id,
              // Place RGs as clickable drill-down service cards in the Subscription C4 overview
              serviceType: 'microsoft.resources/rg-overview-card',
              childDiagramId: rgDiagramByKey.get(`${subKey}::${rgName.toLowerCase()}`) || null,
            };
          }),
          ...subVnets.map((v) => ({
            azureId: v.azure_resource_id,
            serviceType: 'microsoft.network/vnet-overview-card',
            childDiagramId:
              rgDiagramByKey.get(`${subKey}::${(v.resourceGroup || '').toLowerCase()}`) || null,
          })),
        ];

        // Connect each VNet to its RG + include VNet Peerings on the subscription overview!
        const overviewEdges: DiscoveredEdge[] = [
          ...edges.filter((e) => e.category === 'vnetPeering'),
        ];
        for (const v of subVnets) {
          const owningRg = subRgs.find(
            (rg) => (rg.resourceGroup || rg.name).toLowerCase() === (v.resourceGroup || '').toLowerCase()
          );
          if (owningRg) {
            overviewEdges.push({
              sourceAzureId: owningRg.id.toLowerCase(),
              targetAzureId: v.azure_resource_id.toLowerCase(),
              label: 'Contains VNet',
              animated: false,
              category: 'nsgAndNetwork',
            });
          }
        }

        await syncIntoDiagram(subDiagId, overviewItems, overviewEdges);
      }

      // Populate each Resource Group diagram with its resources, VNet/Subnet grouping & edges
      for (const rg of resourceGroups) {
        const subKey = (rg.subscriptionId || '').toLowerCase();
        const rgName = rg.resourceGroup || rg.name;
        const rgDiagId = rgDiagramByKey.get(`${subKey}::${rgName.toLowerCase()}`)!;
        const rgResources = visibleResources.filter(
          (r) =>
            (r.resourceGroup || '').toLowerCase() === rgName.toLowerCase() &&
            (!subKey || (r.subscriptionId || '').toLowerCase() === subKey)
        );
        const rgIdSet = new Set(rgResources.map((r) => r.azure_resource_id.toLowerCase()));
        const rgEdges = edges.filter(
          (e) => rgIdSet.has(e.sourceAzureId) && rgIdSet.has(e.targetAzureId)
        );

        await syncIntoDiagram(
          rgDiagId,
          rgResources.map((r) => ({
            azureId: r.azure_resource_id,
            serviceType: r.service_type,
          })),
          rgEdges
        );
      }

      // If filtering to a single RG, open that RG diagram directly
      if (req.resourceGroupFilter?.trim() && resourceGroups.length === 1) {
        const rg = resourceGroups[0];
        const key = `${(rg.subscriptionId || '').toLowerCase()}::${(rg.resourceGroup || rg.name).toLowerCase()}`;
        primaryDiagramId = rgDiagramByKey.get(key) || primaryDiagramId;
      }
    }
  }

  if (!dryRun) {
    for (let i = 0; i < statements.length; i += 80) {
      await db.batch(statements.slice(i, i + 80));
    }
  }

  return {
    diagramId: primaryDiagramId,
    createdDiagramIds,
    mode: isMock ? 'mock' : 'live',
    dryRun,
    subscriptionsDiscovered: subscriptions.length,
    resourceGroupsDiscovered: resourceGroups.length,
    componentsUpserted: allComponentsToUpsert.length,
    nodesPlaced: totalNodesPlaced,
    nodesPreservedPinned: totalNodesPreservedPinned,
    edgesDiscovered: dryRun ? edges.length : Math.max(totalEdgesWritten, edges.length),
    edgeBreakdown,
    warnings: Array.from(new Set(warnings)).slice(0, 10),
  };
}
