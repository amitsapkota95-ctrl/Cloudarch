import { getNodesBounds, getViewportForBounds } from '@xyflow/react';
import { toPng, toSvg } from 'html-to-image';
import {
  type AzureIconManifestItem,
  type DiagramBreadcrumb,
  type DiagramSummary,
  parseMetadata,
} from '../../shared/types';
import type { StudioEdge, StudioNode } from '../types/canvas';

function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'azure-architecture'
  );
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function getViewportElement(): HTMLElement {
  const el = document.querySelector('.react-flow__viewport') as HTMLElement | null;
  if (!el) {
    throw new Error('Diagram canvas viewport is not mounted.');
  }
  return el;
}

function computeExportFrame(nodes: StudioNode[]) {
  const bounds = getNodesBounds(nodes);
  const padding = 64;
  const imageWidth = Math.max(Math.ceil(bounds.width + padding * 2), 640);
  const imageHeight = Math.max(Math.ceil(bounds.height + padding * 2), 400);
  const viewport = getViewportForBounds(bounds, imageWidth, imageHeight, 0.2, 2, 0.08);
  return { imageWidth, imageHeight, viewport };
}

export async function exportDiagramAsPng(nodes: StudioNode[], title: string): Promise<void> {
  if (nodes.length === 0) throw new Error('Add at least one node before exporting.');
  const viewportEl = getViewportElement();
  const { imageWidth, imageHeight, viewport } = computeExportFrame(nodes);

  const dataUrl = await toPng(viewportEl, {
    backgroundColor: '#FAFAFA',
    width: imageWidth,
    height: imageHeight,
    pixelRatio: 2,
    style: {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
    filter: (domNode) => {
      if (!(domNode instanceof HTMLElement)) return true;
      return !domNode.classList.contains('react-flow__resize-control');
    },
  });

  triggerDownload(dataUrl, `${slugifyFilename(title)}.png`);
}

export async function exportDiagramAsTransparentSvg(
  nodes: StudioNode[],
  title: string
): Promise<void> {
  if (nodes.length === 0) throw new Error('Add at least one node before exporting.');
  const viewportEl = getViewportElement();
  const { imageWidth, imageHeight, viewport } = computeExportFrame(nodes);

  const dataUrl = await toSvg(viewportEl, {
    backgroundColor: 'transparent',
    width: imageWidth,
    height: imageHeight,
    style: {
      width: `${imageWidth}px`,
      height: `${imageHeight}px`,
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
    filter: (domNode) => {
      if (!(domNode instanceof HTMLElement)) return true;
      return !domNode.classList.contains('react-flow__resize-control');
    },
  });

  triggerDownload(dataUrl, `${slugifyFilename(title)}.svg`);
}

/**
 * Generates a structured Remotion / Hyperframes animation JSON ("Reel JSON")
 * with normalized absolute coordinates and topological reveal timings.
 */
export function buildReelJson(params: {
  diagram: DiagramSummary;
  breadcrumbs: DiagramBreadcrumb[];
  nodes: StudioNode[];
  edges: StudioEdge[];
  iconMap: Map<string, AzureIconManifestItem>;
}) {
  const { diagram, breadcrumbs, nodes, edges, iconMap } = params;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  // Compute absolute positions for nested child nodes
  const getAbsolutePos = (node: StudioNode): { x: number; y: number } => {
    let x = node.position.x;
    let y = node.position.y;
    let current = node;
    const visited = new Set<string>([node.id]);
    while (current.parentId && nodeById.has(current.parentId) && !visited.has(current.parentId)) {
      const parent = nodeById.get(current.parentId)!;
      visited.add(parent.id);
      x += parent.position.x;
      y += parent.position.y;
      current = parent;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };

  // Compute topological depth for staggered Remotion reveal beats
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (inDegree.has(e.target) && outgoing.has(e.source)) {
      inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
      outgoing.get(e.source)!.push(e.target);
    }
  }

  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if (n.data.nodeType === 'group') {
      depth.set(n.id, 0);
    } else if ((inDegree.get(n.id) || 0) === 0) {
      depth.set(n.id, 1);
      queue.push(n.id);
    }
  }
  while (queue.length > 0) {
    const id = queue.shift()!;
    const d = depth.get(id) ?? 1;
    for (const next of outgoing.get(id) || []) {
      const candidate = d + 1;
      if ((depth.get(next) ?? -1) < candidate) {
        depth.set(next, candidate);
        queue.push(next);
      }
    }
  }

  const fps = 30;
  const frameStep = 14;
  let maxFrame = 90;

  const absNodes = nodes.map((node) => {
    const pos = getAbsolutePos(node);
    const width = Math.round(
      node.width ??
        (typeof node.style?.width === 'number' ? node.style.width : node.measured?.width) ??
        (node.data.nodeType === 'group' ? 520 : 204)
    );
    const height = Math.round(
      node.height ??
        (typeof node.style?.height === 'number' ? node.style.height : node.measured?.height) ??
        (node.data.nodeType === 'group' ? 340 : 78)
    );
    return { node, pos, width, height };
  });

  const minX = absNodes.length ? Math.min(...absNodes.map((n) => n.pos.x)) : 0;
  const minY = absNodes.length ? Math.min(...absNodes.map((n) => n.pos.y)) : 0;
  const maxX = absNodes.length ? Math.max(...absNodes.map((n) => n.pos.x + n.width)) : 1280;
  const maxY = absNodes.length ? Math.max(...absNodes.map((n) => n.pos.y + n.height)) : 720;

  const reelNodes = absNodes.map(({ node, pos, width, height }) => {
    const comp = node.data.component;
    const meta = parseMetadata(comp?.metadata_json);
    const icon = comp ? iconMap.get(comp.icon_id) || iconMap.get('generic-azure') : null;
    const stage = node.data.nodeType === 'group' ? 0 : (depth.get(node.id) ?? 1);
    const enterFrame = stage * frameStep;
    maxFrame = Math.max(maxFrame, enterFrame + 45);

    return {
      id: node.id,
      componentId: node.data.componentId,
      nodeType: node.data.nodeType,
      parentNodeId: node.parentId || null,
      childDiagramId: node.data.childDiagramId,
      isPinned: node.data.isPinned,
      bounds: {
        x: pos.x - minX,
        y: pos.y - minY,
        width,
        height,
      },
      animation: {
        stage,
        enterFrame,
        durationFrames: 18,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      },
      component: comp
        ? {
            name: comp.name,
            iconId: comp.icon_id,
            iconPath: icon?.path || '/azure-icons/generic-azure.svg',
            serviceType: comp.service_type,
            sku: comp.sku,
            region: comp.region,
            azureResourceId: comp.azure_resource_id,
            tags: meta.tags || {},
            portalUrl: meta.portalUrl || null,
            notes: meta.notes || null,
          }
        : null,
    };
  });

  const reelEdges = edges.map((edge) => {
    const srcStage = depth.get(edge.source) ?? 1;
    const tgtStage = depth.get(edge.target) ?? 2;
    const enterFrame = Math.max(srcStage, tgtStage) * frameStep + 8;
    maxFrame = Math.max(maxFrame, enterFrame + 45);

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: typeof edge.label === 'string' ? edge.label : null,
      animated: Boolean(edge.animated),
      sourceKind: edge.data?.sourceKind || 'manual',
      animation: {
        enterFrame,
        durationFrames: 20,
      },
    };
  });

  return {
    schemaVersion: '1.0',
    format: 'azure-architecture-studio/reel-json',
    compatibleWith: ['remotion', 'hyperframes'],
    exportedAt: new Date().toISOString(),
    composition: {
      fps,
      durationInFrames: maxFrame,
      canvasWidth: Math.max(maxX - minX + 120, 800),
      canvasHeight: Math.max(maxY - minY + 120, 500),
      padding: 60,
      theme: {
        background: '#FAFAFA',
        surface: '#FFFFFF',
        border: '#E5E7EB',
        ink: '#0F172A',
        accent: '#0078D4',
      },
    },
    diagram: {
      id: diagram.id,
      title: diagram.title,
      parentDiagramId: diagram.parent_diagram_id,
      breadcrumbs,
    },
    nodes: reelNodes,
    edges: reelEdges,
  };
}

export function exportDiagramAsReelJson(params: {
  diagram: DiagramSummary;
  breadcrumbs: DiagramBreadcrumb[];
  nodes: StudioNode[];
  edges: StudioEdge[];
  iconMap: Map<string, AzureIconManifestItem>;
}): void {
  const payload = buildReelJson(params);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, `${slugifyFilename(params.diagram.title)}.reel.json`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
