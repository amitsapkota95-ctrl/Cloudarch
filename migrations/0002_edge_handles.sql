-- Persist exact perimeter anchor handle IDs for Revision-style multi-anchor connectors
ALTER TABLE diagram_edges ADD COLUMN source_handle TEXT;
ALTER TABLE diagram_edges ADD COLUMN target_handle TEXT;
