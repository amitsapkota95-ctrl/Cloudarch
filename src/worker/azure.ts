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

export const AZURE_RESOURCES_KQL = `Resources | project azure_resource_id = id, name, service_type = tolower(type), kind = tolower(tostring(kind)), region = location, resourceGroup, subscriptionId, sku = coalesce(tostring(sku.name), tostring(properties.sku.name), tostring(properties.hardwareProfile.vmSize), ""), tags, properties`;

export const AZURE_CONTAINERS_KQL = `ResourceContainers | where type in~ ('microsoft.resources/subscriptions', 'microsoft.resources/subscriptions/resourcegroups') | project id, name, type, location, tags, properties, subscriptionId, resourceGroup`;

interface ResourceGraphResourceRow {
  azure_resource_id: string;
  name: string;
  service_type: string;
  kind?: string | null;
  region?: string | null;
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
  location?: string | null;
  tags?: Record<string, string> | null;
  properties?: Record<string, unknown> | null;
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

export function resolveIconIdForServiceType(
  serviceType: string | null | undefined,
  kind?: string | null
): string {
  if (!serviceType) return 'generic-azure';
  const normalized = serviceType.toLowerCase().trim();
  const kindLower = (kind || '').toLowerCase();

  if (normalized === 'microsoft.resources/subscriptions/resourcegroups') {
    return 'resource-groups';
  }
  if (normalized === 'microsoft.web/sites' && kindLower.includes('functionapp')) {
    return 'function-apps';
  }
  if (normalized === 'microsoft.cognitiveservices/accounts') {
    if (!kindLower || kindLower.includes('openai') || kindLower.includes('aiservices')) {
      return 'azure-openai';
    }
    return 'cognitive-services';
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

function deriveResourceSku(r: ResourceGraphResourceRow): string | null {
  const typeLower = r.service_type.toLowerCase();
  const props = (r.properties || {}) as Record<string, unknown>;
  const rawSku = r.sku && r.sku.trim() ? r.sku.trim() : null;

  if (typeLower === 'microsoft.network/virtualnetworks') {
    const addrSpace = props.addressSpace as { addressPrefixes?: unknown } | undefined;
    if (Array.isArray(addrSpace?.addressPrefixes)) {
      const prefixes = addrSpace.addressPrefixes.filter(
        (p): p is string => typeof p === 'string' && p.trim().length > 0
      );
      if (prefixes.length > 0) return prefixes.slice(0, 2).join(', ');
    }
    return rawSku;
  }

  if (typeLower === 'microsoft.network/virtualnetworks/subnets') {
    if (typeof props.addressPrefix === 'string' && props.addressPrefix.trim()) {
      return props.addressPrefix.trim();
    }
    if (Array.isArray(props.addressPrefixes)) {
      const prefixes = props.addressPrefixes.filter(
        (p): p is string => typeof p === 'string' && p.trim().length > 0
      );
      if (prefixes.length > 0) return prefixes.slice(0, 2).join(', ');
    }
    return rawSku;
  }

  if (typeLower === 'microsoft.compute/virtualmachines') {
    const hw = props.hardwareProfile as { vmSize?: unknown } | undefined;
    if (typeof hw?.vmSize === 'string' && hw.vmSize.trim()) return hw.vmSize.trim();
    return rawSku;
  }

  if (typeLower === 'microsoft.network/publicipaddresses') {
    const ip = typeof props.ipAddress === 'string' && props.ipAddress.trim() ? props.ipAddress.trim() : null;
    if (ip && rawSku) return `${ip} · ${rawSku}`;
    return ip || rawSku;
  }

  if (typeLower === 'microsoft.network/azurefirewalls') {
    const fwSku = props.sku as { tier?: string; name?: string } | undefined;
    const parts = [fwSku?.tier, fwSku?.name].filter(Boolean);
    if (parts.length > 0) return parts.join(' · ');
    return rawSku;
  }

  if (typeLower === 'microsoft.containerservice/managedclusters') {
    const k8sVer =
      typeof props.kubernetesVersion === 'string' && props.kubernetesVersion.trim()
        ? `k8s ${props.kubernetesVersion.trim()}`
        : null;
    const parts = [rawSku, k8sVer].filter(Boolean);
    if (parts.length > 0) return parts.join(' · ');
    return rawSku;
  }

  if (typeLower === 'microsoft.documentdb/databaseaccounts') {
    const offer =
      typeof props.databaseAccountOfferType === 'string' ? props.databaseAccountOfferType.trim() : null;
    return rawSku || offer;
  }

  if (typeLower === 'microsoft.web/sites') {
    if (rawSku) return rawSku;
    const kindLower = (r.kind || '').toLowerCase();
    if (kindLower.includes('functionapp')) {
      return kindLower.includes('linux') ? 'Functions · Linux' : 'Functions';
    }
    if (kindLower.includes('linux')) return 'App Service · Linux';
    return null;
  }

  return rawSku;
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

function extractParentResourceId(armId: string, childSegmentRegex: RegExp): string | null {
  const match = armId.match(childSegmentRegex);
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

  for (let page = 0; page < 20; page++) {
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
 * Extracts Azure topology:
 * - Synthesizes real Subnet group containers from vnet.properties.subnets[] (nested inside VNet)
 * - Private Endpoints -> privateLinkServiceId (Private Link) + Subnet nesting
 * - VNet Peerings -> remoteVirtualNetwork.id (VNet Peering)
 * - App Service / Functions -> virtualNetworkSubnetId (VNet Integration) + serverFarmId (App Service Plan)
 * - VMs -> NIC -> Subnet nesting, NIC NSG, Public IP, Load Balancer / App Gateway Backend Pool
 * - Subnet -> NSG, Route Table, NAT Gateway
 * - App Gateway, Load Balancer, Firewall, Bastion, AKS, Container Apps Env, Flex DB -> Subnet nesting & Public IPs
 * - SQL Database -> SQL Server, Container App -> Environment, App Insights / Diagnostics -> Log Analytics
 */
function extractAzureTopology(resources: ResourceGraphResourceRow[]): {
  visibleResources: ResourceGraphResourceRow[];
  parentByAzureId: Map<string, string>;
  edges: DiscoveredEdge[];
} {
  const nicInfoById = new Map<
    string,
    {
      subnetId?: string;
      vnetId?: string;
      nsgId?: string;
      publicIpIds: string[];
      lbIds: string[];
      appGwIds: string[];
    }
  >();
  const subnetNsgById = new Map<string, string>();
  const subnetRouteTableById = new Map<string, string>();
  const subnetNatGwById = new Map<string, string>();
  const subnetOwnerVnet = new Map<string, string>();
  const synthesizedSubnets: ResourceGraphResourceRow[] = [];
  const existingResourceIds = new Set(resources.map((r) => r.azure_resource_id.toLowerCase()));

  for (const r of resources) {
    const typeLower = r.service_type.toLowerCase();
    const idLower = r.azure_resource_id.toLowerCase();
    const props = (r.properties || {}) as Record<string, unknown>;

    if (typeLower === 'microsoft.network/networkinterfaces') {
      const ipConfigs = Array.isArray(props.ipConfigurations)
        ? (props.ipConfigurations as Array<Record<string, unknown>>)
        : [];
      let subnetId: string | undefined;
      const publicIpIds: string[] = [];
      const lbIds: string[] = [];
      const appGwIds: string[] = [];

      for (const cfg of ipConfigs) {
        const cfgProps = (cfg.properties || {}) as Record<string, unknown>;
        const sub = cfgProps.subnet as { id?: string } | undefined;
        if (sub?.id && !subnetId) {
          subnetId = sub.id.toLowerCase();
        }
        const pip = cfgProps.publicIPAddress as { id?: string } | undefined;
        if (pip?.id) {
          publicIpIds.push(pip.id.toLowerCase());
        }
        const lbPools = Array.isArray(cfgProps.loadBalancerBackendAddressPools)
          ? (cfgProps.loadBalancerBackendAddressPools as Array<{ id?: string }>)
          : [];
        for (const pool of lbPools) {
          if (!pool.id) continue;
          const lbId = extractParentResourceId(
            pool.id,
            /^(\/subscriptions\/[^/]+\/resourcegroups\/[^/]+\/providers\/microsoft\.network\/loadbalancers\/[^/]+)\/backendaddresspools\//i
          );
          if (lbId) lbIds.push(lbId);
        }
        const appGwPools = Array.isArray(cfgProps.applicationGatewayBackendAddressPools)
          ? (cfgProps.applicationGatewayBackendAddressPools as Array<{ id?: string }>)
          : [];
        for (const pool of appGwPools) {
          if (!pool.id) continue;
          const agwId = extractParentResourceId(
            pool.id,
            /^(\/subscriptions\/[^/]+\/resourcegroups\/[^/]+\/providers\/microsoft\.network\/applicationgateways\/[^/]+)\/backendaddresspools\//i
          );
          if (agwId) appGwIds.push(agwId);
        }
      }

      const nsg = props.networkSecurityGroup as { id?: string } | undefined;
      nicInfoById.set(idLower, {
        subnetId,
        vnetId: subnetId ? extractVnetIdFromSubnetId(subnetId) || undefined : undefined,
        nsgId: nsg?.id ? nsg.id.toLowerCase() : undefined,
        publicIpIds,
        lbIds,
        appGwIds,
      });
    }

    if (typeLower === 'microsoft.network/virtualnetworks') {
      const subnets = Array.isArray(props.subnets)
        ? (props.subnets as Array<Record<string, unknown>>)
        : [];
      for (const sub of subnets) {
        const subIdRaw = typeof sub.id === 'string' ? sub.id : null;
        if (!subIdRaw) continue;
        const subId = subIdRaw.toLowerCase();
        subnetOwnerVnet.set(subId, idLower);
        const subProps = (sub.properties || {}) as Record<string, unknown>;
        const nsg = subProps.networkSecurityGroup as { id?: string } | undefined;
        if (nsg?.id) {
          subnetNsgById.set(subId, nsg.id.toLowerCase());
        }
        const rt = subProps.routeTable as { id?: string } | undefined;
        if (rt?.id) {
          subnetRouteTableById.set(subId, rt.id.toLowerCase());
        }
        const natGw = subProps.natGateway as { id?: string } | undefined;
        if (natGw?.id) {
          subnetNatGwById.set(subId, natGw.id.toLowerCase());
        }

        // Synthesize a first-class Subnet container node nested under its parent VNet
        if (!existingResourceIds.has(subId)) {
          existingResourceIds.add(subId);
          const subName =
            typeof sub.name === 'string' && sub.name.trim()
              ? sub.name.trim()
              : subIdRaw.split('/').pop() || 'subnet';
          synthesizedSubnets.push({
            azure_resource_id: subIdRaw,
            name: subName,
            service_type: 'microsoft.network/virtualnetworks/subnets',
            region: r.region || null,
            resourceGroup: r.resourceGroup,
            subscriptionId: r.subscriptionId,
            sku:
              typeof subProps.addressPrefix === 'string'
                ? subProps.addressPrefix
                : Array.isArray(subProps.addressPrefixes) &&
                    typeof subProps.addressPrefixes[0] === 'string'
                  ? subProps.addressPrefixes[0]
                  : null,
            tags: {},
            properties: subProps,
          });
        }
      }
    }
  }

  // Filter out low-level NICs, OS disks, VM extensions & built-in SQL master DB from canvas clutter
  const visibleResources: ResourceGraphResourceRow[] = [
    ...resources.filter((r) => {
      const t = r.service_type.toLowerCase();
      if (
        t === 'microsoft.network/networkinterfaces' ||
        t === 'microsoft.compute/disks' ||
        t === 'microsoft.compute/virtualmachines/extensions' ||
        t === 'microsoft.portal/dashboards'
      ) {
        return false;
      }
      if (t === 'microsoft.sql/servers/databases' && r.name.toLowerCase().endsWith('/master')) {
        return false;
      }
      return true;
    }),
    ...synthesizedSubnets,
  ];

  const visibleById = new Map<string, ResourceGraphResourceRow>();
  for (const r of visibleResources) {
    visibleById.set(r.azure_resource_id.toLowerCase(), r);
  }

  const parentByAzureId = new Map<string, string>();
  // Nest every synthesized or queried Subnet directly inside its parent VNet
  for (const [subId, vnetId] of subnetOwnerVnet.entries()) {
    if (visibleById.has(subId) && visibleById.has(vnetId)) {
      parentByAzureId.set(subId, vnetId);
    }
  }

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

  // Subnet-level network attachments (NSG, Route Table, NAT Gateway)
  for (const [subId, nsgId] of subnetNsgById.entries()) {
    addEdge(subId, nsgId, 'Subnet NSG', 'nsgAndNetwork', false);
  }
  for (const [subId, rtId] of subnetRouteTableById.entries()) {
    addEdge(subId, rtId, 'Route Table', 'nsgAndNetwork', false);
  }
  for (const [subId, natId] of subnetNatGwById.entries()) {
    addEdge(subId, natId, 'NAT Gateway', 'nsgAndNetwork', false);
  }

  for (const res of visibleResources) {
    const idLower = res.azure_resource_id.toLowerCase();
    const typeLower = res.service_type.toLowerCase();
    const props = (res.properties || {}) as Record<string, unknown>;

    // 1. Private Endpoints -> privateLinkServiceId (Private Link) + Subnet nesting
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

    // 3. App Service / Functions -> virtualNetworkSubnetId (VNet Integration) + App Service Plan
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
      if (typeof props.serverFarmId === 'string') {
        addEdge(idLower, props.serverFarmId.toLowerCase(), 'Hosted on', 'other', false);
      }
    }

    // 4. VMs -> NIC -> Subnet nesting, NIC NSG, Public IP, Load Balancer & App Gateway Backend Pools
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
          // If the subnet isn't shown as its own node, surface the subnet NSG on the VM directly
          if (!visibleById.has(nicInfo.subnetId)) {
            const subnetNsg = subnetNsgById.get(nicInfo.subnetId);
            if (subnetNsg) {
              addEdge(idLower, subnetNsg, 'Subnet NSG', 'nsgAndNetwork', false);
            }
          }
        }
        if (nicInfo.nsgId) {
          addEdge(idLower, nicInfo.nsgId, 'NIC NSG', 'nsgAndNetwork', false);
        }
        for (const pipId of nicInfo.publicIpIds) {
          addEdge(pipId, idLower, 'Public IP', 'nsgAndNetwork', false);
        }
        for (const lbId of nicInfo.lbIds) {
          addEdge(lbId, idLower, 'Backend Pool', 'nsgAndNetwork', true);
        }
        for (const agwId of nicInfo.appGwIds) {
          addEdge(agwId, idLower, 'Backend Pool', 'nsgAndNetwork', true);
        }
      }
    }

    // 5. Application Gateways -> gatewayIPConfigurations subnet, Public IP & WAF Policy
    if (typeLower === 'microsoft.network/applicationgateways') {
      const gwConfigs = Array.isArray(props.gatewayIPConfigurations)
        ? (props.gatewayIPConfigurations as Array<Record<string, unknown>>)
        : [];
      for (const cfg of gwConfigs) {
        const sub = (cfg.properties as Record<string, unknown> | undefined)?.subnet as
          | { id?: string }
          | undefined;
        if (sub?.id) {
          const containerId = resolveContainerTarget(sub.id);
          if (containerId && containerId !== idLower) {
            parentByAzureId.set(idLower, containerId);
            break;
          }
        }
      }
      const feConfigs = Array.isArray(props.frontendIPConfigurations)
        ? (props.frontendIPConfigurations as Array<Record<string, unknown>>)
        : [];
      for (const fe of feConfigs) {
        const pip = (fe.properties as Record<string, unknown> | undefined)?.publicIPAddress as
          | { id?: string }
          | undefined;
        if (pip?.id) {
          addEdge(pip.id.toLowerCase(), idLower, 'Public IP', 'nsgAndNetwork', false);
        }
      }
      const waf = props.firewallPolicy as { id?: string } | undefined;
      if (waf?.id) {
        addEdge(idLower, waf.id.toLowerCase(), 'WAF Policy', 'nsgAndNetwork', false);
      }
    }

    // 6. Load Balancers -> frontendIPConfigurations subnet & Public IP
    if (typeLower === 'microsoft.network/loadbalancers') {
      const feConfigs = Array.isArray(props.frontendIPConfigurations)
        ? (props.frontendIPConfigurations as Array<Record<string, unknown>>)
        : [];
      for (const fe of feConfigs) {
        const feProps = (fe.properties || {}) as Record<string, unknown>;
        const sub = feProps.subnet as { id?: string } | undefined;
        if (sub?.id && !parentByAzureId.has(idLower)) {
          const containerId = resolveContainerTarget(sub.id);
          if (containerId && containerId !== idLower) {
            parentByAzureId.set(idLower, containerId);
          }
        }
        const pip = feProps.publicIPAddress as { id?: string } | undefined;
        if (pip?.id) {
          addEdge(pip.id.toLowerCase(), idLower, 'Public IP', 'nsgAndNetwork', false);
        }
      }
    }

    // 7. Azure Firewalls & Bastion Hosts -> ipConfigurations subnet, Public IP & Firewall Policy
    if (
      typeLower === 'microsoft.network/azurefirewalls' ||
      typeLower === 'microsoft.network/bastionhosts' ||
      typeLower === 'microsoft.network/virtualnetworkgateways'
    ) {
      const ipConfigs = Array.isArray(props.ipConfigurations)
        ? (props.ipConfigurations as Array<Record<string, unknown>>)
        : [];
      for (const cfg of ipConfigs) {
        const cfgProps = (cfg.properties || {}) as Record<string, unknown>;
        const sub = cfgProps.subnet as { id?: string } | undefined;
        if (sub?.id && !parentByAzureId.has(idLower)) {
          const containerId = resolveContainerTarget(sub.id);
          if (containerId && containerId !== idLower) {
            parentByAzureId.set(idLower, containerId);
          }
        }
        const pip = cfgProps.publicIPAddress as { id?: string } | undefined;
        if (pip?.id) {
          addEdge(pip.id.toLowerCase(), idLower, 'Public IP', 'nsgAndNetwork', false);
        }
      }
      const fwPolicy = props.firewallPolicy as { id?: string } | undefined;
      if (fwPolicy?.id) {
        addEdge(idLower, fwPolicy.id.toLowerCase(), 'Firewall Policy', 'nsgAndNetwork', false);
      }
    }

    // 8. NAT Gateways -> Public IPs
    if (typeLower === 'microsoft.network/natgateways') {
      const pips = Array.isArray(props.publicIpAddresses)
        ? (props.publicIpAddresses as Array<{ id?: string }>)
        : [];
      for (const pip of pips) {
        if (pip.id) {
          addEdge(idLower, pip.id.toLowerCase(), 'Outbound IP', 'nsgAndNetwork', false);
        }
      }
    }

    // 9. AKS -> Agent Pool Subnet + Log Analytics Workspace
    if (typeLower === 'microsoft.containerservice/managedclusters') {
      const pools = Array.isArray(props.agentPoolProfiles)
        ? (props.agentPoolProfiles as Array<Record<string, unknown>>)
        : [];
      for (const pool of pools) {
        if (typeof pool.vnetSubnetID === 'string') {
          const containerId = resolveContainerTarget(pool.vnetSubnetID);
          if (containerId && containerId !== idLower) {
            parentByAzureId.set(idLower, containerId);
            break;
          }
        }
      }
      const addons = (props.addonProfiles || {}) as Record<string, unknown>;
      const oms = (addons.omsagent as Record<string, unknown> | undefined)?.config as
        | Record<string, unknown>
        | undefined;
      const lawId =
        typeof oms?.logAnalyticsWorkspaceResourceID === 'string'
          ? oms.logAnalyticsWorkspaceResourceID
          : null;
      if (lawId) {
        addEdge(idLower, lawId.toLowerCase(), 'Diagnostics', 'other', false);
      }
    }

    // 10. Container Apps Environment -> Infrastructure Subnet & Container Apps -> Environment
    if (typeLower === 'microsoft.app/managedenvironments') {
      const vnetCfg = props.vnetConfiguration as { infrastructureSubnetId?: string } | undefined;
      if (vnetCfg?.infrastructureSubnetId) {
        const containerId = resolveContainerTarget(vnetCfg.infrastructureSubnetId);
        if (containerId && containerId !== idLower) {
          parentByAzureId.set(idLower, containerId);
        }
      }
    }
    if (typeLower === 'microsoft.app/containerapps') {
      const envId =
        typeof props.managedEnvironmentId === 'string'
          ? props.managedEnvironmentId
          : typeof props.environmentId === 'string'
            ? props.environmentId
            : null;
      if (envId) {
        addEdge(idLower, envId.toLowerCase(), 'Runs in', 'other', false);
      }
    }

    // 11. PostgreSQL / MySQL Flexible Server -> Delegated Subnet
    if (
      typeLower === 'microsoft.dbforpostgresql/flexibleservers' ||
      typeLower === 'microsoft.dbformysql/flexibleservers'
    ) {
      const net = props.network as { delegatedSubnetResourceId?: string } | undefined;
      if (net?.delegatedSubnetResourceId) {
        const containerId = resolveContainerTarget(net.delegatedSubnetResourceId);
        if (containerId && containerId !== idLower) {
          parentByAzureId.set(idLower, containerId);
        }
      }
    }

    // 12. SQL Databases -> Parent SQL Server
    if (typeLower === 'microsoft.sql/servers/databases') {
      const sqlServerId = extractParentResourceId(
        res.azure_resource_id,
        /^(\/subscriptions\/[^/]+\/resourcegroups\/[^/]+\/providers\/microsoft\.sql\/servers\/[^/]+)\/databases\//i
      );
      if (sqlServerId) {
        addEdge(sqlServerId, idLower, 'Hosts DB', 'other', false);
      }
    }

    // 13. Generic subnet containment fallback (Microsoft WAF Rule: never nest PaaS services inside a Subnet)
    const paasOutsideSubnet =
      typeLower === 'microsoft.storage/storageaccounts' ||
      typeLower === 'microsoft.keyvault/vaults' ||
      typeLower === 'microsoft.sql/servers' ||
      typeLower === 'microsoft.sql/servers/databases' ||
      typeLower === 'microsoft.documentdb/databaseaccounts' ||
      typeLower === 'microsoft.cognitiveservices/accounts' ||
      typeLower === 'microsoft.web/sites' ||
      typeLower === 'microsoft.web/serverfarms' ||
      typeLower === 'microsoft.containerregistry/registries' ||
      typeLower === 'microsoft.servicebus/namespaces' ||
      typeLower === 'microsoft.eventhub/namespaces' ||
      typeLower === 'microsoft.operationalinsights/workspaces' ||
      typeLower === 'microsoft.insights/components';

    if (!parentByAzureId.has(idLower) && !isGroupServiceType(typeLower) && !paasOutsideSubnet) {
      const subnetProp = props.subnet as { id?: string } | undefined;
      if (subnetProp?.id) {
        const containerId = resolveContainerTarget(subnetProp.id);
        if (containerId && containerId !== idLower) {
          parentByAzureId.set(idLower, containerId);
        }
      }
    }

    // 14. Diagnostics workspace reference (handles both workspaceResourceId & App Insights WorkspaceResourceId)
    const workspaceId =
      typeof props.workspaceResourceId === 'string'
        ? props.workspaceResourceId
        : typeof props.WorkspaceResourceId === 'string'
          ? props.WorkspaceResourceId
          : null;
    if (workspaceId) {
      addEdge(idLower, workspaceId.toLowerCase(), 'Diagnostics', 'other', false);
    }

    // Key Vault / Backend direct references if present
    if (typeof props.keyVaultResourceId === 'string') {
      addEdge(idLower, props.keyVaultResourceId.toLowerCase(), 'Key Vault Secrets', 'other', false);
    }
    if (typeof props.backendTargetId === 'string') {
      addEdge(idLower, props.backendTargetId.toLowerCase(), 'Routes to', 'other', true);
    }
  }

  // Microsoft WAF Rule: avoid duplicate overlapping arrows for reciprocal VNet Peerings.
  // Collapse A->B + B->A peerings into one clean directional arrow annotated "VNet Peering (2-way)" (Hub -> Spoke if detected).
  const peeringPairs = new Map<string, DiscoveredEdge[]>();
  const nonPeeringEdges: DiscoveredEdge[] = [];
  for (const edge of edges) {
    if (edge.category !== 'vnetPeering') {
      nonPeeringEdges.push(edge);
      continue;
    }
    const pairKey =
      edge.sourceAzureId < edge.targetAzureId
        ? `${edge.sourceAzureId}<>${edge.targetAzureId}`
        : `${edge.targetAzureId}<>${edge.sourceAzureId}`;
    const list = peeringPairs.get(pairKey) || [];
    list.push(edge);
    peeringPairs.set(pairKey, list);
  }

  const dedupedPeeringEdges: DiscoveredEdge[] = [];
  for (const pairList of peeringPairs.values()) {
    if (pairList.length === 1) {
      dedupedPeeringEdges.push(pairList[0]);
      continue;
    }
    const a = pairList[0].sourceAzureId;
    const b = pairList[0].targetAzureId;
    const aName = (visibleById.get(a)?.name || '').toLowerCase();
    const bName = (visibleById.get(b)?.name || '').toLowerCase();
    const aIsHub = aName.includes('hub') && !bName.includes('hub');
    const bIsHub = bName.includes('hub') && !aName.includes('hub');
    const [src, tgt] = aIsHub ? [a, b] : bIsHub ? [b, a] : a < b ? [a, b] : [b, a];
    dedupedPeeringEdges.push({
      sourceAzureId: src,
      targetAzureId: tgt,
      label: 'VNet Peering (2-way)',
      animated: true,
      category: 'vnetPeering',
    });
  }

  return {
    visibleResources,
    parentByAzureId,
    edges: [...nonPeeringEdges, ...dedupedPeeringEdges],
  };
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
      location: null,
      tags: { env: 'prod' },
      subscriptionId: subId,
    },
    {
      id: rgHubId,
      name: rgHub,
      type: 'microsoft.resources/subscriptions/resourcegroups',
      location: 'southeastasia',
      tags: { env: 'prod', role: 'hub' },
      subscriptionId: subId,
      resourceGroup: rgHub,
    },
    {
      id: rgAppId,
      name: rgApp,
      type: 'microsoft.resources/subscriptions/resourcegroups',
      location: 'eastus2',
      tags: { env: 'prod', role: 'workloads' },
      subscriptionId: subId,
      resourceGroup: rgApp,
    },
  ];

  const allResources: ResourceGraphResourceRow[] = [
    {
      azure_resource_id: vnetHubId,
      name: 'vnet-hub-eastus2',
      service_type: 'microsoft.network/virtualnetworks',
      region: 'southeastasia',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: '',
      tags: { env: 'prod', role: 'hub' },
      properties: {
        addressSpace: { addressPrefixes: ['10.0.0.0/16'] },
        subnets: [
          {
            id: snetFwId,
            name: 'AzureFirewallSubnet',
            properties: { addressPrefix: '10.0.1.0/26' },
          },
        ],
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
      region: 'southeastasia',
      resourceGroup: rgHub,
      subscriptionId: subId,
      sku: 'AZFW_VNet',
      tags: { env: 'prod', tier: 'Premium' },
      properties: {
        sku: { tier: 'Premium', name: 'AZFW_VNet' },
        subnet: { id: snetFwId },
        workspaceResourceId: lawId,
      },
    },
    {
      azure_resource_id: bastionId,
      name: 'bas-hub-eastus2',
      service_type: 'microsoft.network/bastionhosts',
      region: 'southeastasia',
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
      region: 'southeastasia',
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
      sku: '',
      tags: { env: 'prod', role: 'spoke' },
      properties: {
        addressSpace: { addressPrefixes: ['10.40.0.0/16'] },
        subnets: [
          {
            id: snetVmId,
            name: 'snet-vm-compute',
            properties: {
              addressPrefix: '10.40.1.0/24',
              networkSecurityGroup: { id: nsgComputeId },
            },
          },
          {
            id: snetAppId,
            name: 'snet-app-integration',
            properties: { addressPrefix: '10.40.2.0/24' },
          },
          {
            id: snetPeId,
            name: 'snet-private-endpoints',
            properties: { addressPrefix: '10.40.3.0/24' },
          },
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
      kind: 'app,linux',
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
      sku: '',
      tags: { env: 'prod', role: 'batch' },
      properties: {
        hardwareProfile: { vmSize: 'Standard_D4s_v5' },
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
      properties: {},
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
      kind: 'openai',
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
      properties: {},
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

    const escapedRg = req.resourceGroupFilter?.trim().replace(/'/g, "''");
    const rgClause = escapedRg ? ` | where resourceGroup =~ '${escapedRg}'` : '';
    const resourcesKql = req.kqlQuery?.trim() || `${AZURE_RESOURCES_KQL}${rgClause}`;
    const containersKql = escapedRg
      ? `${AZURE_CONTAINERS_KQL} | where type =~ 'microsoft.resources/subscriptions' or name =~ '${escapedRg}' or resourceGroup =~ '${escapedRg}'`
      : AZURE_CONTAINERS_KQL;

    const [queriedResources, queriedContainers] = await Promise.all([
      queryAzureResourceGraph<ResourceGraphResourceRow>(token, resourcesKql, subscriptionIds),
      queryAzureResourceGraph<ResourceGraphContainerRow>(token, containersKql, subscriptionIds),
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

  // Map every resourceGroup (subKey::rgName) -> RG ARM id (lowercase) for single-diagram nesting & cross-RG edges
  const rgIdBySubAndName = new Map<string, string>();
  for (const rg of resourceGroups) {
    const subKey = (rg.subscriptionId || '').toLowerCase();
    const rgName = (rg.resourceGroup || rg.name).toLowerCase();
    rgIdBySubAndName.set(`${subKey}::${rgName}`, rg.id.toLowerCase());
  }

  // Upsert container components (Subscriptions + Resource Groups WITH real location & tags) & visible Azure resources
  const allComponentsToUpsert: Array<{
    azureId: string;
    name: string;
    serviceType: string;
    kind?: string | null;
    sku: string | null;
    region: string | null;
    tags: Record<string, string>;
    subscriptionId?: string;
    resourceGroup?: string;
  }> = [
    ...containers.map((c) => {
      const typeLower = c.type.toLowerCase();
      const props = (c.properties || {}) as Record<string, unknown>;
      const subState = typeof props.state === 'string' ? props.state : null;
      return {
        azureId: c.id,
        name: c.name,
        serviceType: typeLower,
        kind: null,
        sku: typeLower === 'microsoft.resources/subscriptions' ? subState : null,
        region: c.location && c.location.trim() ? c.location.trim() : null,
        tags: c.tags || {},
        subscriptionId: c.subscriptionId,
        resourceGroup: c.resourceGroup || (typeLower.endsWith('/resourcegroups') ? c.name : undefined),
      };
    }),
    ...visibleResources.map((r) => ({
      azureId: r.azure_resource_id,
      name: r.name,
      serviceType: r.service_type.toLowerCase(),
      kind: r.kind || null,
      sku: deriveResourceSku(r),
      region: r.region && r.region.trim() ? r.region.trim() : null,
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

    const iconId = resolveIconIdForServiceType(item.serviceType, item.kind);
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
            lowerId,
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
    diagramEdges: DiscoveredEdge[],
    parentOverrides?: Map<string, string>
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

    const itemByAzureId = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      itemByAzureId.set(item.azureId.toLowerCase(), item);
    }

    const resolveParentAzureId = (lowerId: string): string | null => {
      const fromTopology = parentByAzureId.get(lowerId);
      if (fromTopology && itemByAzureId.has(fromTopology)) return fromTopology;
      const fromOverride = parentOverrides?.get(lowerId);
      if (fromOverride && itemByAzureId.has(fromOverride)) return fromOverride;
      return null;
    };

    // Sort topologically by nesting depth (RG -> VNet -> Subnet -> Service) so parents always precede children
    const depthCache = new Map<string, number>();
    const getDepth = (lowerId: string): number => {
      if (depthCache.has(lowerId)) return depthCache.get(lowerId)!;
      const seen = new Set<string>([lowerId]);
      let d = 0;
      let cur = resolveParentAzureId(lowerId);
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        d++;
        cur = resolveParentAzureId(cur);
      }
      depthCache.set(lowerId, d);
      return d;
    };

    const sorted = [...items].sort((a, b) => {
      const ag = isGroupServiceType(a.serviceType) ? 0 : 1;
      const bg = isGroupServiceType(b.serviceType) ? 0 : 1;
      if (ag !== bg) return ag - bg;
      const depthDiff = getDepth(a.azureId.toLowerCase()) - getDepth(b.azureId.toLowerCase());
      if (depthDiff !== 0) return depthDiff;
      return a.azureId.localeCompare(b.azureId);
    });

    const nodeIdByAzureId = new Map<string, string>();
    for (const item of sorted) {
      const lowerId = item.azureId.toLowerCase();
      const compId = compIdByAzureId.get(lowerId);
      if (!compId) continue;
      const existing = existingNodeByCompId.get(compId);
      nodeIdByAzureId.set(lowerId, existing?.id || `node-${crypto.randomUUID().slice(0, 10)}`);
    }

    // Pre-compute direct child counts so group containers size cleanly for their nested children
    const childrenByParentAzureId = new Map<string, string[]>();
    for (const item of sorted) {
      const lowerId = item.azureId.toLowerCase();
      const pAzure = resolveParentAzureId(lowerId);
      if (pAzure) {
        const list = childrenByParentAzureId.get(pAzure) || [];
        list.push(lowerId);
        childrenByParentAzureId.set(pAzure, list);
      }
    }

    const computeGroupSize = (lowerId: string): { width: number; height: number } => {
      const item = itemByAzureId.get(lowerId);
      const children = childrenByParentAzureId.get(lowerId) || [];
      const svcType = item?.serviceType.toLowerCase() || '';

      if (svcType === 'microsoft.network/virtualnetworks/subnets') {
        const cols = Math.min(2, Math.max(1, children.length));
        const rows = Math.max(1, Math.ceil(children.length / 2));
        return {
          width: Math.max(280, 48 + cols * 236),
          height: Math.max(148, 76 + rows * 104),
        };
      }

      if (svcType === 'microsoft.network/virtualnetworks') {
        const childGroups = children.filter((cid) =>
          isGroupServiceType(itemByAzureId.get(cid)?.serviceType || '')
        );
        const childServices = children.length - childGroups.length;
        if (childGroups.length > 0) {
          const cols = Math.min(2, childGroups.length);
          const rows = Math.ceil(childGroups.length / 2);
          return {
            width: Math.max(660, 64 + cols * 360),
            height: Math.max(360, 88 + rows * 240 + (childServices > 0 ? 120 : 0)),
          };
        }
        const rows = Math.max(1, Math.ceil(children.length / 2));
        return {
          width: 620,
          height: Math.max(280, 84 + rows * 116),
        };
      }

      // Resource Group or Subscription outer container
      const childGroups = children.filter((cid) =>
        isGroupServiceType(itemByAzureId.get(cid)?.serviceType || '')
      );
      const childServices = children.length - childGroups.length;
      return {
        width: childGroups.length > 0 ? Math.max(760, 100 + childGroups.length * 720) : 640,
        height:
          childGroups.length > 0
            ? Math.max(480, 120 + 440 + (childServices > 0 ? 150 : 0))
            : Math.max(320, 88 + Math.max(1, Math.ceil(children.length / 2)) * 118),
      };
    };

    let rootGroupX = 48;
    let rootSvcIdx = 0;
    const childGroupIdxByParent = new Map<string, number>();
    const childSvcIdxByParent = new Map<string, number>();

    for (const item of sorted) {
      const lowerId = item.azureId.toLowerCase();
      const compId = compIdByAzureId.get(lowerId);
      const nodeId = nodeIdByAzureId.get(lowerId);
      if (!compId || !nodeId) continue;

      const existing = existingNodeByCompId.get(compId);
      const parentAzureId = resolveParentAzureId(lowerId);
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
      let width = 216;
      let height = 78;

      if (nodeType === 'group') {
        const dims = computeGroupSize(lowerId);
        width = dims.width;
        height = dims.height;

        if (parentNodeId) {
          const idx = childGroupIdxByParent.get(parentNodeId) || 0;
          childGroupIdxByParent.set(parentNodeId, idx + 1);
          const isSubnet = item.serviceType.toLowerCase() === 'microsoft.network/virtualnetworks/subnets';
          if (isSubnet) {
            const col = idx % 2;
            const row = Math.floor(idx / 2);
            posX = 28 + col * 340;
            posY = 68 + row * 224;
          } else {
            posX = 32 + idx * 700;
            posY = 72;
          }
        } else {
          posX = rootGroupX;
          posY = 60;
          rootGroupX += width + 64;
        }
      } else if (parentNodeId) {
        const idx = childSvcIdxByParent.get(parentNodeId) || 0;
        childSvcIdxByParent.set(parentNodeId, idx + 1);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const parentHasSubgroups =
          parentAzureId &&
          (childrenByParentAzureId.get(parentAzureId) || []).some((cid) =>
            isGroupServiceType(itemByAzureId.get(cid)?.serviceType || '')
          );
        posX = 24 + col * 232;
        posY = (parentHasSubgroups ? 440 : 62) + row * 98;
      } else {
        const col = rootSvcIdx % 3;
        const row = Math.floor(rootSvcIdx / 3);
        posX = Math.max(48, rootGroupX > 48 ? rootGroupX + 24 + col * 244 : 48 + col * 244);
        posY = 80 + row * 116;
        rootSvcIdx++;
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

  // Helper for single-diagram target modes: include RGs as outer containers and nest top-level resources inside their RG
  const buildSingleDiagramBundle = () => {
    const rgParentOverrides = new Map<string, string>();
    for (const r of visibleResources) {
      const lowerId = r.azure_resource_id.toLowerCase();
      if (parentByAzureId.has(lowerId)) continue;
      const key = `${(r.subscriptionId || '').toLowerCase()}::${(r.resourceGroup || '').toLowerCase()}`;
      const rgId = rgIdBySubAndName.get(key);
      if (rgId) rgParentOverrides.set(lowerId, rgId);
    }

    const combinedItems = [
      ...resourceGroups.map((rg) => ({
        azureId: rg.id,
        serviceType: rg.type.toLowerCase(),
      })),
      ...visibleResources.map((r) => ({
        azureId: r.azure_resource_id,
        serviceType: r.service_type,
      })),
    ];

    return { combinedItems, rgParentOverrides };
  };

  if (req.diagramId) {
    // Explicit single-diagram target mode
    const { combinedItems, rgParentOverrides } = buildSingleDiagramBundle();
    await syncIntoDiagram(req.diagramId, combinedItems, edges, rgParentOverrides);
  } else if (req.newDiagramTitle?.trim()) {
    // Explicit single new diagram requested
    primaryDiagramId = `diag-${crypto.randomUUID().slice(0, 8)}`;
    createdDiagramIds.push(primaryDiagramId);
    statements.push(
      db
        .prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, NULL)')
        .bind(primaryDiagramId, req.newDiagramTitle.trim())
    );
    const { combinedItems, rgParentOverrides } = buildSingleDiagramBundle();
    await syncIntoDiagram(primaryDiagramId, combinedItems, edges, rgParentOverrides);
  } else {
    // Auto-create Subscription & Resource Group C4 hierarchy if missing!
    const subDiagramBySubId = new Map<string, string>();
    const rgDiagramByKey = new Map<string, string>();
    const multiSub = subscriptions.length > 1;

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
      const diagId = multiSub
        ? slugId('diag-rg', `${subKey.slice(0, 6)}-${rgName}`)
        : slugId('diag-rg', rgName);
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
      // Build resource -> RG ARM ID lookup for promoting cross-RG edges onto the Subscription overview
      const resourceToRgId = new Map<string, string>();
      for (const r of visibleResources) {
        const key = `${(r.subscriptionId || '').toLowerCase()}::${(r.resourceGroup || '').toLowerCase()}`;
        const rgId = rgIdBySubAndName.get(key);
        if (rgId) resourceToRgId.set(r.azure_resource_id.toLowerCase(), rgId);
      }

      // Populate each Subscription overview diagram with its RGs (with regions + child_diagram_id!) + VNets + VNet Peerings + Cross-RG links
      for (const sub of subscriptions) {
        const subKey = (sub.subscriptionId || sub.name).toLowerCase();
        const subDiagId = subDiagramBySubId.get(subKey)!;
        const subRgs = resourceGroups.filter((rg) => (rg.subscriptionId || '').toLowerCase() === subKey);
        const subRgIds = new Set(subRgs.map((rg) => rg.id.toLowerCase()));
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

        // Connect each VNet to its RG + include VNet Peerings + promote cross-RG edges (e.g. Private Link across RGs)
        const overviewEdges: DiscoveredEdge[] = [
          ...edges.filter((e) => e.category === 'vnetPeering'),
        ];
        const overviewEdgeKeys = new Set(
          overviewEdges.map((e) => `${e.sourceAzureId}->${e.targetAzureId}::${e.label}`)
        );

        for (const v of subVnets) {
          const owningRg = subRgs.find(
            (rg) => (rg.resourceGroup || rg.name).toLowerCase() === (v.resourceGroup || '').toLowerCase()
          );
          if (owningRg) {
            const k = `${owningRg.id.toLowerCase()}->${v.azure_resource_id.toLowerCase()}::Contains VNet`;
            if (!overviewEdgeKeys.has(k)) {
              overviewEdgeKeys.add(k);
              overviewEdges.push({
                sourceAzureId: owningRg.id.toLowerCase(),
                targetAzureId: v.azure_resource_id.toLowerCase(),
                label: 'Contains VNet',
                animated: false,
                category: 'nsgAndNetwork',
              });
            }
          }
        }

        // Promote cross-RG edges (Private Link, VNet Integration, Diagnostics, etc.) to RG -> RG edges on the Subscription overview
        for (const e of edges) {
          if (e.category === 'vnetPeering') continue;
          const srcRg = resourceToRgId.get(e.sourceAzureId);
          const tgtRg = resourceToRgId.get(e.targetAzureId);
          if (srcRg && tgtRg && srcRg !== tgtRg && subRgIds.has(srcRg) && subRgIds.has(tgtRg)) {
            const k = `${srcRg}->${tgtRg}::${e.label}`;
            if (!overviewEdgeKeys.has(k)) {
              overviewEdgeKeys.add(k);
              overviewEdges.push({
                sourceAzureId: srcRg,
                targetAzureId: tgtRg,
                label: e.label,
                animated: e.animated,
                category: e.category,
              });
            }
          }
        }

        await syncIntoDiagram(subDiagId, overviewItems, overviewEdges);
      }

      // Populate each Resource Group diagram with its resources, VNet -> Subnet -> Service grouping & edges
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
