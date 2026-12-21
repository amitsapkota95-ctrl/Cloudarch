import { buildAzurePortalUrl, serializeMetadata } from '../shared/types';

/**
 * Seeds a realistic, editorial Azure Production Landing Zone with C4 drill-down
 * and shared multi-diagram components when the database is empty.
 */
export async function seedInitialWorkspaceIfEmpty(db: D1Database): Promise<boolean> {
  const existing = await db.prepare('SELECT COUNT(*) as count FROM diagrams').first<{ count: number }>();
  if (existing && Number(existing.count) > 0) {
    return false;
  }

  const subId = '00000000-1111-2222-3333-444444444444';
  const rgProd = `/subscriptions/${subId}/resourceGroups/rg-platform-prod`;

  const components = [
    {
      id: 'comp-afd-edge',
      name: 'afd-global-edge',
      icon_id: 'front-door-and-cdn-profiles',
      service_type: 'microsoft.cdn/profiles',
      sku: 'Premium_AzureFrontDoor',
      region: 'global',
      azure_resource_id: `${rgProd}/providers/Microsoft.Cdn/profiles/afd-global-edge`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', tier: 'edge', owner: 'platform' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.Cdn/profiles/afd-global-edge`),
        resourceGroup: 'rg-platform-prod',
        notes: 'Global WAF & edge routing entry point with TLS 1.3.',
      }),
    },
    {
      id: 'comp-vnet-prod',
      name: 'vnet-prod-eastus2',
      icon_id: 'virtual-networks',
      service_type: 'microsoft.network/virtualnetworks',
      sku: '10.20.0.0/16',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.Network/virtualNetworks/vnet-prod-eastus2`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', cidr: '10.20.0.0/16' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.Network/virtualNetworks/vnet-prod-eastus2`),
        resourceGroup: 'rg-platform-prod',
        groupKind: 'vnet',
      }),
    },
    {
      id: 'comp-appgw-prod',
      name: 'appgw-ingress-prod',
      icon_id: 'application-gateways',
      service_type: 'microsoft.network/applicationgateways',
      sku: 'WAF_v2',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.Network/applicationGateways/appgw-ingress-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', waf: 'prevention' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.Network/applicationGateways/appgw-ingress-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-apim-prod',
      name: 'apim-gateway-prod',
      icon_id: 'api-management-services',
      service_type: 'microsoft.apimanagement/service',
      sku: 'StandardV2',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.ApiManagement/service/apim-gateway-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', domain: 'api' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.ApiManagement/service/apim-gateway-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-aks-core',
      name: 'aks-core-prod',
      icon_id: 'kubernetes-services',
      service_type: 'microsoft.containerservice/managedclusters',
      sku: 'Standard_D4s_v5 (3-12)',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.ContainerService/managedClusters/aks-core-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', cni: 'cilium', owner: 'core-eng' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.ContainerService/managedClusters/aks-core-prod`),
        resourceGroup: 'rg-platform-prod',
        notes: 'Double-click to drill down into the AKS workload container diagram.',
      }),
    },
    {
      id: 'comp-sql-orders',
      name: 'sqldb-orders-prod',
      icon_id: 'sql-database',
      service_type: 'microsoft.sql/servers/databases',
      sku: 'GP_Gen5_4',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.Sql/servers/sql-platform-prod/databases/sqldb-orders-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', data: 'pii', backup: 'geo' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.Sql/servers/sql-platform-prod/databases/sqldb-orders-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-kv-platform',
      name: 'kv-platform-prod',
      icon_id: 'key-vaults',
      service_type: 'microsoft.keyvault/vaults',
      sku: 'Premium (HSM)',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.KeyVault/vaults/kv-platform-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', rbac: 'enabled' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.KeyVault/vaults/kv-platform-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-law-prod',
      name: 'law-observability-prod',
      icon_id: 'log-analytics-workspaces',
      service_type: 'microsoft.operationalinsights/workspaces',
      sku: 'PerGB2018',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.OperationalInsights/workspaces/law-observability-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', retention: '90d' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.OperationalInsights/workspaces/law-observability-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-acr-prod',
      name: 'acrplatformprod',
      icon_id: 'container-registries',
      service_type: 'microsoft.containerregistry/registries',
      sku: 'Premium',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.ContainerRegistry/registries/acrplatformprod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', privateLink: 'true' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.ContainerRegistry/registries/acrplatformprod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-sb-events',
      name: 'sb-domain-events',
      icon_id: 'azure-service-bus',
      service_type: 'microsoft.servicebus/namespaces',
      sku: 'Premium (1 MU)',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.ServiceBus/namespaces/sb-domain-events`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', messaging: 'async' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.ServiceBus/namespaces/sb-domain-events`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-redis-session',
      name: 'redis-session-prod',
      icon_id: 'cache-redis',
      service_type: 'microsoft.cache/redis',
      sku: 'Premium P1',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.Cache/redis/redis-session-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', tier: 'cache' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.Cache/redis/redis-session-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-aoai-prod',
      name: 'aoai-copilot-prod',
      icon_id: 'azure-openai',
      service_type: 'microsoft.cognitiveservices/accounts',
      sku: 'S0 (PTU)',
      region: 'eastus2',
      azure_resource_id: `${rgProd}/providers/Microsoft.CognitiveServices/accounts/aoai-copilot-prod`,
      metadata_json: serializeMetadata({
        tags: { env: 'prod', ai: 'gpt-4o' },
        portalUrl: buildAzurePortalUrl(`${rgProd}/providers/Microsoft.CognitiveServices/accounts/aoai-copilot-prod`),
        resourceGroup: 'rg-platform-prod',
      }),
    },
    {
      id: 'comp-note-root',
      name: 'Architecture Note',
      icon_id: 'generic-azure',
      service_type: 'studio.note',
      sku: null,
      region: null,
      azure_resource_id: null,
      metadata_json: serializeMetadata({
        notes: 'Double-click aks-core-prod to drill down into its C4 Container diagram. Shared components stay synchronized across every view.',
        tone: 'amber',
      }),
    },
  ];

  const statements: D1PreparedStatement[] = [];

  for (const c of components) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO components
          (id, name, icon_id, service_type, sku, region, azure_resource_id, metadata_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(c.id, c.name, c.icon_id, c.service_type, c.sku, c.region, c.azure_resource_id, c.metadata_json)
    );
  }

  // Diagrams: Root Context + Child C4 Container Diagram
  statements.push(
    db
      .prepare(`INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, ?)`)
      .bind('diag-root', 'Production Landing Zone', null),
    db
      .prepare(`INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, ?)`)
      .bind('diag-aks-containers', 'AKS Core — Workload Containers', 'diag-root')
  );

  // Root diagram nodes
  const rootNodes = [
    ['node-root-vnet', 'diag-root', 'comp-vnet-prod', null, 'group', 348, 56, 868, 464, null, 0],
    ['node-root-afd', 'diag-root', 'comp-afd-edge', null, 'service', 16, 224, 210, 78, null, 0],
    ['node-root-appgw', 'diag-root', 'comp-appgw-prod', 'node-root-vnet', 'service', 40, 174, 206, 78, null, 0],
    ['node-root-apim', 'diag-root', 'comp-apim-prod', 'node-root-vnet', 'service', 336, 74, 206, 78, null, 0],
    ['node-root-aks', 'diag-root', 'comp-aks-core', 'node-root-vnet', 'service', 336, 272, 210, 96, 'diag-aks-containers', 0],
    ['node-root-sql', 'diag-root', 'comp-sql-orders', 'node-root-vnet', 'service', 636, 110, 200, 94, null, 0],
    ['node-root-kv', 'diag-root', 'comp-kv-platform', 'node-root-vnet', 'service', 636, 286, 200, 94, null, 0],
    ['node-root-law', 'diag-root', 'comp-law-prod', null, 'service', 1324, 232, 214, 94, null, 0],
    ['node-root-note', 'diag-root', 'comp-note-root', null, 'note', 16, 376, 250, 122, null, 1],
  ] as const;

  for (const n of rootNodes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO diagram_nodes
          (id, diagram_id, component_id, parent_node_id, node_type, pos_x, pos_y, width, height, child_diagram_id, is_pinned)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(...n)
    );
  }

  // Root diagram edges
  const rootEdges = [
    ['edge-r1', 'diag-root', 'node-root-afd', 'node-root-appgw', 'HTTPS / WAF', 1, 'manual'],
    ['edge-r2', 'diag-root', 'node-root-appgw', 'node-root-apim', 'API routes', 0, 'manual'],
    ['edge-r3', 'diag-root', 'node-root-appgw', 'node-root-aks', 'Web ingress', 0, 'manual'],
    ['edge-r4', 'diag-root', 'node-root-apim', 'node-root-aks', 'mTLS internal', 1, 'manual'],
    ['edge-r5', 'diag-root', 'node-root-aks', 'node-root-sql', 'Private Link', 0, 'manual'],
    ['edge-r6', 'diag-root', 'node-root-aks', 'node-root-kv', 'CSI secrets', 0, 'manual'],
    ['edge-r7', 'diag-root', 'node-root-aks', 'node-root-law', 'OTel / Logs', 0, 'manual'],
  ] as const;

  for (const e of rootEdges) {
    statements.push(
      db
        .prepare(
          `INSERT INTO diagram_edges
          (id, diagram_id, source_node_id, target_node_id, label, animated, source)
          VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(...e)
    );
  }

  // Child diagram nodes (reusing comp-aks-core, comp-sql-orders, comp-kv-platform, comp-law-prod!)
  const childNodes = [
    ['node-c-aks', 'diag-aks-containers', 'comp-aks-core', null, 'service', 80, 190, 210, 80, null, 0],
    ['node-c-acr', 'diag-aks-containers', 'comp-acr-prod', null, 'service', 80, 48, 200, 76, null, 0],
    ['node-c-sb', 'diag-aks-containers', 'comp-sb-events', null, 'service', 370, 70, 204, 76, null, 0],
    ['node-c-redis', 'diag-aks-containers', 'comp-redis-session', null, 'service', 370, 192, 204, 76, null, 0],
    ['node-c-aoai', 'diag-aks-containers', 'comp-aoai-prod', null, 'service', 370, 314, 204, 76, null, 0],
    ['node-c-sql', 'diag-aks-containers', 'comp-sql-orders', null, 'service', 660, 118, 204, 76, null, 0],
    ['node-c-kv', 'diag-aks-containers', 'comp-kv-platform', null, 'service', 660, 260, 204, 76, null, 0],
    ['node-c-law', 'diag-aks-containers', 'comp-law-prod', null, 'service', 660, 386, 210, 76, null, 0],
  ] as const;

  for (const n of childNodes) {
    statements.push(
      db
        .prepare(
          `INSERT INTO diagram_nodes
          (id, diagram_id, component_id, parent_node_id, node_type, pos_x, pos_y, width, height, child_diagram_id, is_pinned)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(...n)
    );
  }

  const childEdges = [
    ['edge-c1', 'diag-aks-containers', 'node-c-acr', 'node-c-aks', 'Image pull', 0, 'manual'],
    ['edge-c2', 'diag-aks-containers', 'node-c-aks', 'node-c-sb', 'Domain events', 1, 'manual'],
    ['edge-c3', 'diag-aks-containers', 'node-c-aks', 'node-c-redis', 'Session cache', 0, 'manual'],
    ['edge-c4', 'diag-aks-containers', 'node-c-aks', 'node-c-aoai', 'Streaming LLM', 1, 'manual'],
    ['edge-c5', 'diag-aks-containers', 'node-c-sb', 'node-c-sql', 'Order worker', 0, 'manual'],
    ['edge-c6', 'diag-aks-containers', 'node-c-aks', 'node-c-kv', 'Workload ID', 0, 'manual'],
    ['edge-c7', 'diag-aks-containers', 'node-c-aks', 'node-c-law', 'Container Insights', 0, 'manual'],
  ] as const;

  for (const e of childEdges) {
    statements.push(
      db
        .prepare(
          `INSERT INTO diagram_edges
          (id, diagram_id, source_node_id, target_node_id, label, animated, source)
          VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(...e)
    );
  }

  await db.batch(statements);
  return true;
}
