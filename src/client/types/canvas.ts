import type { Edge, Node } from '@xyflow/react';
import type { ComponentRecord, EdgeSource, NodeType } from '../../shared/types';

export type CanvasTool = 'select' | 'box' | 'group' | 'arrow' | 'text';

export interface StudioNodeData extends Record<string, unknown> {
  nodeType: NodeType;
  componentId: string | null;
  component: ComponentRecord | null;
  childDiagramId: string | null;
  isPinned: boolean;
  isPlaceholder?: boolean;
}

export interface StudioEdgeData extends Record<string, unknown> {
  sourceKind: EdgeSource;
}

export type StudioNode = Node<StudioNodeData, NodeType>;
export type StudioEdge = Edge<StudioEdgeData>;

export type CanvasContextMenuState =
  | {
      kind: 'pane';
      x: number;
      y: number;
      flowPos: { x: number; y: number };
    }
  | {
      kind: 'node';
      x: number;
      y: number;
      flowPos: { x: number; y: number };
      nodeId: string;
    }
  | {
      kind: 'selection';
      x: number;
      y: number;
      flowPos: { x: number; y: number };
      nodeIds: string[];
    }
  | {
      kind: 'edge';
      x: number;
      y: number;
      flowPos: { x: number; y: number };
      edgeId: string;
    };

export interface CanvasClipboard {
  nodes: StudioNode[];
  edges: StudioEdge[];
  /** World positions at copy time so cross-diagram paste preserves layout cleanly */
  absPositions: Record<string, { x: number; y: number }>;
  pasteCount: number;
}
