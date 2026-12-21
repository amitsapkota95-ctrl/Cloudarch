import { Hono, type Context } from 'hono';
import {
  type AgentImportRequest,
  type AzureStatusResponse,
  type AzureSyncRequest,
  type ComponentMetadata,
  type ComponentRecord,
  type DiagramBreadcrumb,
  type DiagramDetailResponse,
  type DiagramEdgeRecord,
  type DiagramNodeRecord,
  type DiagramSummary,
  type NodeType,
  type SaveCanvasPayload,
  serializeMetadata,
} from '../shared/types';
import { resolveIconIdForServiceType, syncAzureTenantToD1 } from './azure';
import { seedInitialWorkspaceIfEmpty } from './seed';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

// Canonical 301 redirect: ipthings.com -> https://www.ipthings.com
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname === 'ipthings.com') {
    url.protocol = 'https:';
    url.hostname = 'www.ipthings.com';
    return c.redirect(url.toString(), 301);
  }
  await next();
});

// Health check
app.get('/api/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1 as ok').first();
    return c.json({ ok: true, database: 'connected' });
  } catch (err) {
    return c.json({ ok: false, error: (err as Error).message }, 500);
  }
});

// Helper: compute C4 drill-down breadcrumb trail
async function getBreadcrumbs(db: D1Database, diagramId: string): Promise<DiagramBreadcrumb[]> {
  const trail: DiagramBreadcrumb[] = [];
  const visited = new Set<string>();
  let currentId: string | null = diagramId;

  while (currentId && !visited.has(currentId) && trail.length < 12) {
    visited.add(currentId);
    const row: { id: string; title: string; parent_diagram_id: string | null } | null = await db
      .prepare('SELECT id, title, parent_diagram_id FROM diagrams WHERE id = ?')
      .bind(currentId)
      .first<{ id: string; title: string; parent_diagram_id: string | null }>();
    if (!row) break;
    trail.unshift({ id: row.id, title: row.title });
    currentId = row.parent_diagram_id;
  }

  return trail;
}

function sortRecordsTopologically<
  T extends { id: string; parent_node_id: string | null; node_type: string },
>(items: T[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const depthCache = new Map<string, number>();

  const getDepth = (id: string): number => {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const visited = new Set<string>([id]);
    let depth = 0;
    let current = byId.get(id);
    while (current?.parent_node_id && byId.has(current.parent_node_id) && !visited.has(current.parent_node_id)) {
      visited.add(current.parent_node_id);
      current = byId.get(current.parent_node_id);
      depth++;
    }
    depthCache.set(id, depth);
    return depth;
  };

  return [...items].sort((a, b) => {
    const ag = a.node_type === 'group' ? 0 : 1;
    const bg = b.node_type === 'group' ? 0 : 1;
    if (ag !== bg) return ag - bg;
    const depthDiff = getDepth(a.id) - getDepth(b.id);
    if (depthDiff !== 0) return depthDiff;
    return a.id.localeCompare(b.id);
  });
}

// Helper: load diagram graph (diagram metadata, breadcrumbs, hydrated nodes, edges)
async function handleGetDiagramGraph(c: Context<{ Bindings: Env }>) {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'Missing diagram id' }, 400);
  const diagram = await c.env.DB.prepare('SELECT * FROM diagrams WHERE id = ?')
    .bind(id)
    .first<DiagramSummary>();

  if (!diagram) {
    return c.json({ error: 'Diagram not found' }, 404);
  }

  const [breadcrumbs, nodesRes, edgesRes] = await Promise.all([
    getBreadcrumbs(c.env.DB, id),
    c.env.DB.prepare(
      `SELECT
        n.id, n.diagram_id, n.component_id, n.parent_node_id, n.node_type,
        n.pos_x, n.pos_y, n.width, n.height, n.child_diagram_id, n.is_pinned,
        comp.id AS comp_id, comp.name AS comp_name, comp.icon_id AS comp_icon_id,
        comp.service_type AS comp_service_type, comp.sku AS comp_sku,
        comp.region AS comp_region, comp.azure_resource_id AS comp_azure_resource_id,
        comp.metadata_json AS comp_metadata_json, comp.updated_at AS comp_updated_at,
        (SELECT COUNT(DISTINCT dn2.diagram_id) FROM diagram_nodes dn2 WHERE dn2.component_id = comp.id) AS comp_usage_count
      FROM diagram_nodes n
      LEFT JOIN components comp ON comp.id = n.component_id
      WHERE n.diagram_id = ?`
    )
      .bind(id)
      .all<Record<string, unknown>>(),
    c.env.DB.prepare('SELECT * FROM diagram_edges WHERE diagram_id = ?')
      .bind(id)
      .all<DiagramEdgeRecord>(),
  ]);

  const rawNodes: DiagramNodeRecord[] = (nodesRes.results || []).map((row) => ({
    id: String(row.id),
    diagram_id: String(row.diagram_id),
    component_id: row.component_id ? String(row.component_id) : null,
    parent_node_id: row.parent_node_id ? String(row.parent_node_id) : null,
    node_type: row.node_type as DiagramNodeRecord['node_type'],
    pos_x: Number(row.pos_x),
    pos_y: Number(row.pos_y),
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    child_diagram_id: row.child_diagram_id ? String(row.child_diagram_id) : null,
    is_pinned: Number(row.is_pinned || 0),
    component: row.comp_id
      ? {
          id: String(row.comp_id),
          name: String(row.comp_name),
          icon_id: String(row.comp_icon_id),
          service_type: row.comp_service_type ? String(row.comp_service_type) : null,
          sku: row.comp_sku ? String(row.comp_sku) : null,
          region: row.comp_region ? String(row.comp_region) : null,
          azure_resource_id: row.comp_azure_resource_id ? String(row.comp_azure_resource_id) : null,
          metadata_json: row.comp_metadata_json ? String(row.comp_metadata_json) : null,
          updated_at: String(row.comp_updated_at || ''),
          usage_count: Number(row.comp_usage_count || 1),
        }
      : null,
  }));

  const nodes = sortRecordsTopologically(rawNodes);

  const payload: DiagramDetailResponse = {
    diagram,
    breadcrumbs,
    nodes,
    edges: edgesRes.results || [],
  };

  return c.json(payload);
}

// Helper: save diagram graph (nodes + edges in a single D1 batch)
async function handlePutDiagramGraph(c: Context<{ Bindings: Env }>) {
  const diagramId = c.req.param('id');
  if (!diagramId) return c.json({ error: 'Missing diagram id' }, 400);
  const body = await c.req.json<SaveCanvasPayload>();

  const exists = await c.env.DB.prepare('SELECT id FROM diagrams WHERE id = ?')
    .bind(diagramId)
    .first();
  if (!exists) {
    return c.json({ error: 'Diagram not found' }, 404);
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('DELETE FROM diagram_edges WHERE diagram_id = ?').bind(diagramId),
    c.env.DB.prepare('DELETE FROM diagram_nodes WHERE diagram_id = ?').bind(diagramId),
  ];

  const sortedNodes = sortRecordsTopologically(body.nodes || []);

  for (const n of sortedNodes) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO diagram_nodes
         (id, diagram_id, component_id, parent_node_id, node_type, pos_x, pos_y, width, height, child_diagram_id, is_pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        n.id,
        diagramId,
        n.component_id,
        n.parent_node_id,
        n.node_type,
        Number(n.pos_x) || 0,
        Number(n.pos_y) || 0,
        n.width !== null && n.width !== undefined ? Number(n.width) : null,
        n.height !== null && n.height !== undefined ? Number(n.height) : null,
        n.child_diagram_id || null,
        n.is_pinned ? 1 : 0
      )
    );
  }

  for (const e of body.edges || []) {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO diagram_edges
         (id, diagram_id, source_node_id, target_node_id, source_handle, target_handle, label, animated, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        e.id,
        diagramId,
        e.source_node_id,
        e.target_node_id,
        e.source_handle ?? null,
        e.target_handle ?? null,
        e.label ?? null,
        e.animated ? 1 : 0,
        e.source || 'manual'
      )
    );
  }

  await c.env.DB.batch(statements);
  return c.json({
    ok: true,
    savedNodes: sortedNodes.length,
    savedEdges: (body.edges || []).length,
  });
}

// ============================================================================
// Diagrams CRUD + Graph Batch Routes
// ============================================================================

app.get('/api/diagrams', async (c) => {
  await seedInitialWorkspaceIfEmpty(c.env.DB);
  const result = await c.env.DB.prepare(
    `SELECT
      d.id,
      d.title,
      d.parent_diagram_id,
      d.created_at,
      (SELECT COUNT(*) FROM diagram_nodes n WHERE n.diagram_id = d.id) AS node_count,
      (SELECT COUNT(*) FROM diagram_edges e WHERE e.diagram_id = d.id) AS edge_count
    FROM diagrams d
    ORDER BY d.parent_diagram_id IS NOT NULL, d.created_at ASC`
  ).all<DiagramSummary>();

  return c.json({ diagrams: result.results || [] });
});

app.post('/api/diagrams', async (c) => {
  const body = await c.req.json<{
    title?: string;
    parent_diagram_id?: string | null;
    link_from_node_id?: string | null;
  }>();

  const title = body.title?.trim() || 'Untitled Architecture';
  const id = `diag-${crypto.randomUUID().slice(0, 8)}`;
  const parentDiagramId = body.parent_diagram_id || null;

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, ?)').bind(
      id,
      title,
      parentDiagramId
    ),
  ];

  if (body.link_from_node_id) {
    statements.push(
      c.env.DB.prepare('UPDATE diagram_nodes SET child_diagram_id = ? WHERE id = ?').bind(
        id,
        body.link_from_node_id
      )
    );
  }

  await c.env.DB.batch(statements);

  const created = await c.env.DB.prepare('SELECT * FROM diagrams WHERE id = ?')
    .bind(id)
    .first<DiagramSummary>();

  return c.json({ diagram: created }, 201);
});

// ============================================================================
// AI Agent Import Endpoint: POST /api/diagrams/import (Bearer API_TOKEN)
// ============================================================================
app.post('/api/diagrams/import', async (c) => {
  const configuredToken = c.env.API_TOKEN?.trim();
  if (!configuredToken) {
    return c.json(
      {
        error:
          'API_TOKEN Worker secret is not configured. Set it via `npx wrangler secret put API_TOKEN` (or `.dev.vars` locally).',
      },
      503
    );
  }

  const authHeader = c.req.header('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const providedToken = match?.[1]?.trim();

  if (!providedToken || providedToken !== configuredToken) {
    return c.json({ error: 'Unauthorized: invalid or missing Bearer token.' }, 401);
  }

  const body = await c.req.json<AgentImportRequest>();
  if (!body || !Array.isArray(body.nodes)) {
    return c.json({ error: 'Invalid payload: expected { title, nodes: [...], edges?: [...] }.' }, 400);
  }

  const diagramId = `diag-${crypto.randomUUID().slice(0, 8)}`;
  const title = body.title?.trim() || 'Imported Architecture';
  const parentDiagramId = body.parent_diagram_id || null;

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('INSERT INTO diagrams (id, title, parent_diagram_id) VALUES (?, ?, ?)').bind(
      diagramId,
      title,
      parentDiagramId
    ),
  ];

  // Map external caller node IDs -> persisted D1 node IDs
  const nodeIdMap = new Map<string, string>();
  const preparedNodes = body.nodes.map((input, idx) => {
    const extId = input.id?.trim() || `n-${idx}`;
    const nodeId = `node-${crypto.randomUUID().slice(0, 10)}`;
    nodeIdMap.set(extId, nodeId);
    return { extId, nodeId, input, idx };
  });

  // Sort groups before services so parent_node_id ordering stays valid
  const orderedNodes = [...preparedNodes].sort((a, b) => {
    const ag = a.input.node_type === 'group' ? 0 : 1;
    const bg = b.input.node_type === 'group' ? 0 : 1;
    return ag - bg;
  });

  // Lookup existing components by azure_resource_id for clean upsert
  const existingCompsRes = await c.env.DB.prepare(
    'SELECT id, azure_resource_id FROM components WHERE azure_resource_id IS NOT NULL'
  ).all<{ id: string; azure_resource_id: string }>();
  const compByAzureId = new Map<string, string>();
  for (const row of existingCompsRes.results || []) {
    compByAzureId.set(row.azure_resource_id.toLowerCase(), row.id);
  }

  for (const { nodeId, input, idx } of orderedNodes) {
    const nodeType: NodeType = input.node_type || 'service';
    const iconId =
      input.icon_id?.trim() || resolveIconIdForServiceType(input.service_type || null);
    const meta: ComponentMetadata = {
      ...(input.tags ? { tags: input.tags } : {}),
      ...(input.portalUrl ? { portalUrl: input.portalUrl } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
    };
    const metaJson = Object.keys(meta).length > 0 ? serializeMetadata(meta) : null;

    const existingCompId = input.azure_resource_id
      ? compByAzureId.get(input.azure_resource_id.toLowerCase())
      : undefined;
    const compId = existingCompId || `comp-${crypto.randomUUID().slice(0, 10)}`;

    if (existingCompId) {
      statements.push(
        c.env.DB.prepare(
          `UPDATE components
           SET name = ?, icon_id = ?, service_type = ?, sku = ?, region = ?, metadata_json = COALESCE(?, metadata_json), updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`
        ).bind(
          input.name?.trim() || 'Azure Resource',
          iconId,
          input.service_type ?? null,
          input.sku ?? null,
          input.region ?? null,
          metaJson,
          compId
        )
      );
    } else {
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO components
           (id, name, icon_id, service_type, sku, region, azure_resource_id, metadata_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          compId,
          input.name?.trim() || 'Azure Resource',
          iconId,
          input.service_type ?? null,
          input.sku ?? null,
          input.region ?? null,
          input.azure_resource_id ?? null,
          metaJson
        )
      );
    }

    const mappedParentId =
      input.parent_node_id && nodeIdMap.has(input.parent_node_id)
        ? nodeIdMap.get(input.parent_node_id)!
        : null;
    const defaultCol = idx % 3;
    const defaultRow = Math.floor(idx / 3);
    const posX = typeof input.pos_x === 'number' ? input.pos_x : 60 + defaultCol * 280;
    const posY = typeof input.pos_y === 'number' ? input.pos_y : 80 + defaultRow * 140;
    const width =
      input.width ?? (nodeType === 'group' ? 560 : nodeType === 'note' ? 236 : 208);
    const height =
      input.height ?? (nodeType === 'group' ? 360 : nodeType === 'note' ? 124 : 80);

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO diagram_nodes
         (id, diagram_id, component_id, parent_node_id, node_type, pos_x, pos_y, width, height, child_diagram_id, is_pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        nodeId,
        diagramId,
        compId,
        mappedParentId,
        nodeType,
        posX,
        posY,
        width,
        height,
        input.child_diagram_id ?? null,
        input.is_pinned ? 1 : 0
      )
    );
  }

  let edgesCreated = 0;
  for (const edge of body.edges || []) {
    const rawFrom = edge.from || edge.source || edge.source_node_id || '';
    const rawTo = edge.to || edge.target || edge.target_node_id || '';
    const sourceNodeId = nodeIdMap.get(rawFrom);
    const targetNodeId = nodeIdMap.get(rawTo);
    if (!sourceNodeId || !targetNodeId) continue;

    statements.push(
      c.env.DB.prepare(
        `INSERT INTO diagram_edges
         (id, diagram_id, source_node_id, target_node_id, label, animated, source)
         VALUES (?, ?, ?, ?, ?, ?, 'manual')`
      ).bind(
        edge.id || `edge-${crypto.randomUUID().slice(0, 10)}`,
        diagramId,
        sourceNodeId,
        targetNodeId,
        edge.label ?? null,
        edge.animated ? 1 : 0
      )
    );
    edgesCreated++;
  }

  for (let i = 0; i < statements.length; i += 80) {
    await c.env.DB.batch(statements.slice(i, i + 80));
  }

  return c.json(
    {
      diagramId,
      title,
      nodesCreated: orderedNodes.length,
      edgesCreated,
    },
    201
  );
});

// Diagram Graph (GET / PUT /api/diagrams/:id/graph + backward-compatible aliases)
app.get('/api/diagrams/:id/graph', handleGetDiagramGraph);
app.put('/api/diagrams/:id/graph', handlePutDiagramGraph);
app.get('/api/diagrams/:id', handleGetDiagramGraph);
app.put('/api/diagrams/:id/canvas', handlePutDiagramGraph);

// Update Diagram metadata (PUT + PATCH)
async function handleUpdateDiagram(c: Context<{ Bindings: Env }>) {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'Missing diagram id' }, 400);
  const body = await c.req.json<{ title?: string; parent_diagram_id?: string | null }>();

  const existing = await c.env.DB.prepare('SELECT * FROM diagrams WHERE id = ?')
    .bind(id)
    .first<DiagramSummary>();
  if (!existing) {
    return c.json({ error: 'Diagram not found' }, 404);
  }

  const nextTitle = body.title !== undefined ? body.title.trim() || existing.title : existing.title;
  const nextParent =
    body.parent_diagram_id !== undefined ? body.parent_diagram_id : existing.parent_diagram_id;

  await c.env.DB.prepare('UPDATE diagrams SET title = ?, parent_diagram_id = ? WHERE id = ?')
    .bind(nextTitle, nextParent, id)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM diagrams WHERE id = ?')
    .bind(id)
    .first<DiagramSummary>();

  return c.json({ diagram: updated });
}

app.put('/api/diagrams/:id', handleUpdateDiagram);
app.patch('/api/diagrams/:id', handleUpdateDiagram);

app.delete('/api/diagrams/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE diagram_nodes SET child_diagram_id = NULL WHERE child_diagram_id = ?').bind(id),
    c.env.DB.prepare('UPDATE diagrams SET parent_diagram_id = NULL WHERE parent_diagram_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM diagram_edges WHERE diagram_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM diagram_nodes WHERE diagram_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM diagrams WHERE id = ?').bind(id),
  ]);
  return c.json({ deleted: id });
});

// ============================================================================
// Master Components CRUD: GET/POST/PUT/PATCH/DELETE /api/components
// ============================================================================

app.get('/api/components', async (c) => {
  const q = c.req.query('q')?.trim().toLowerCase();
  const includeNotes = c.req.query('includeNotes') === 'true';

  const result = await c.env.DB.prepare(
    `SELECT
      comp.*,
      (SELECT COUNT(DISTINCT n.diagram_id) FROM diagram_nodes n WHERE n.component_id = comp.id) AS usage_count
    FROM components comp
    ${includeNotes ? '' : "WHERE COALESCE(comp.service_type, '') != 'studio.note'"}
    ORDER BY comp.updated_at DESC, comp.name ASC`
  ).all<ComponentRecord>();

  let components = result.results || [];
  if (q) {
    components = components.filter(
      (comp) =>
        comp.name.toLowerCase().includes(q) ||
        (comp.service_type || '').toLowerCase().includes(q) ||
        (comp.sku || '').toLowerCase().includes(q) ||
        (comp.region || '').toLowerCase().includes(q) ||
        comp.icon_id.toLowerCase().includes(q)
    );
  }

  return c.json({ components });
});

app.post('/api/components', async (c) => {
  const body = await c.req.json<{
    id?: string;
    name: string;
    icon_id?: string;
    service_type?: string | null;
    sku?: string | null;
    region?: string | null;
    azure_resource_id?: string | null;
    metadata_json?: string | null;
  }>();

  const id = body.id || `comp-${crypto.randomUUID().slice(0, 10)}`;
  const name = body.name?.trim() || 'New Azure Resource';
  const iconId = body.icon_id || 'generic-azure';

  await c.env.DB.prepare(
    `INSERT INTO components
     (id, name, icon_id, service_type, sku, region, azure_resource_id, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      name,
      iconId,
      body.service_type ?? null,
      body.sku ?? null,
      body.region ?? null,
      body.azure_resource_id ?? null,
      body.metadata_json ?? null
    )
    .run();

  const component = await c.env.DB.prepare(
    `SELECT comp.*, 0 AS usage_count FROM components comp WHERE comp.id = ?`
  )
    .bind(id)
    .first<ComponentRecord>();

  return c.json({ component }, 201);
});

async function handleUpdateComponent(c: Context<{ Bindings: Env }>) {
  const id = c.req.param('id');
  if (!id) return c.json({ error: 'Missing component id' }, 400);
  const existing = await c.env.DB.prepare('SELECT * FROM components WHERE id = ?')
    .bind(id)
    .first<ComponentRecord>();

  if (!existing) {
    return c.json({ error: 'Component not found' }, 404);
  }

  const body = await c.req.json<Partial<ComponentRecord>>();

  await c.env.DB.prepare(
    `UPDATE components
     SET name = ?, icon_id = ?, service_type = ?, sku = ?, region = ?,
         azure_resource_id = ?, metadata_json = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  )
    .bind(
      body.name !== undefined ? body.name : existing.name,
      body.icon_id !== undefined ? body.icon_id : existing.icon_id,
      body.service_type !== undefined ? body.service_type : existing.service_type,
      body.sku !== undefined ? body.sku : existing.sku,
      body.region !== undefined ? body.region : existing.region,
      body.azure_resource_id !== undefined ? body.azure_resource_id : existing.azure_resource_id,
      body.metadata_json !== undefined ? body.metadata_json : existing.metadata_json,
      id
    )
    .run();

  const updated = await c.env.DB.prepare(
    `SELECT comp.*,
      (SELECT COUNT(DISTINCT n.diagram_id) FROM diagram_nodes n WHERE n.component_id = comp.id) AS usage_count
     FROM components comp WHERE comp.id = ?`
  )
    .bind(id)
    .first<ComponentRecord>();

  return c.json({ component: updated });
}

app.put('/api/components/:id', handleUpdateComponent);
app.patch('/api/components/:id', handleUpdateComponent);

app.delete('/api/components/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare(
      `DELETE FROM diagram_edges
       WHERE source_node_id IN (SELECT id FROM diagram_nodes WHERE component_id = ?)
          OR target_node_id IN (SELECT id FROM diagram_nodes WHERE component_id = ?)`
    ).bind(id, id),
    c.env.DB.prepare('DELETE FROM diagram_nodes WHERE component_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM components WHERE id = ?').bind(id),
  ]);
  return c.json({ deleted: id });
});

// ============================================================================
// Live Azure Tenant Sync: POST /api/sync/azure (+ /api/azure/sync alias)
// ============================================================================

app.get('/api/azure/status', (c) => {
  const subs = c.env.AZURE_SUBSCRIPTION_IDS
    ? c.env.AZURE_SUBSCRIPTION_IDS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const status: AzureStatusResponse = {
    configured: Boolean(c.env.AZURE_TENANT_ID && c.env.AZURE_CLIENT_ID && c.env.AZURE_CLIENT_SECRET),
    hasTenantId: Boolean(c.env.AZURE_TENANT_ID),
    hasClientId: Boolean(c.env.AZURE_CLIENT_ID),
    hasClientSecret: Boolean(c.env.AZURE_CLIENT_SECRET),
    subscriptionCount: subs.length,
    hasApiToken: Boolean(c.env.API_TOKEN),
  };
  return c.json(status);
});

async function handleAzureSync(c: Context<{ Bindings: Env }>) {
  try {
    const req = (await c.req.json<AzureSyncRequest>().catch(() => ({}))) as AzureSyncRequest;
    const result = await syncAzureTenantToD1(c.env.DB, c.env, req);
    return c.json(result);
  } catch (err) {
    return c.json({ error: (err as Error).message }, 400);
  }
}

app.post('/api/sync/azure', handleAzureSync);
app.post('/api/azure/sync', handleAzureSync);

// Fallback for non-API routes to static assets when handled by worker
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
