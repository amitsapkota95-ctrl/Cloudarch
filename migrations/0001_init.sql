PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS components (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon_id TEXT NOT NULL,
  service_type TEXT,
  sku TEXT,
  region TEXT,
  azure_resource_id TEXT UNIQUE,
  metadata_json TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS diagrams (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  parent_diagram_id TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS diagram_nodes (
  id TEXT PRIMARY KEY,
  diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
  component_id TEXT REFERENCES components(id) ON DELETE CASCADE,
  parent_node_id TEXT,
  node_type TEXT NOT NULL, -- 'service' | 'group' | 'note'
  pos_x REAL NOT NULL,
  pos_y REAL NOT NULL,
  width REAL,
  height REAL,
  child_diagram_id TEXT,
  is_pinned INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS diagram_edges (
  id TEXT PRIMARY KEY,
  diagram_id TEXT NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  label TEXT,
  animated INTEGER DEFAULT 0,
  source TEXT DEFAULT 'manual' -- 'manual' | 'azure_sync'
);

CREATE INDEX IF NOT EXISTS idx_diagram_nodes_diagram ON diagram_nodes(diagram_id);
CREATE INDEX IF NOT EXISTS idx_diagram_nodes_component ON diagram_nodes(component_id);
CREATE INDEX IF NOT EXISTS idx_diagram_edges_diagram ON diagram_edges(diagram_id);
CREATE INDEX IF NOT EXISTS idx_components_azure_id ON components(azure_resource_id);
