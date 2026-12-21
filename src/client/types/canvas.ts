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
