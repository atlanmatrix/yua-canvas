import {
  connectionGeometry,
  simplifyOrthogonalPoints,
  type Connection,
  type ConnectionGeometryResolver,
} from "../canvas/connections";
import {
  FLOW_LIMITS,
  FLOW_SHAPES,
  type FlowchartData,
  type FlowEdge,
  type FlowNode,
  type FlowPoint,
  type FlowRouting,
  type FlowShape,
  type FlowSide,
} from "./flowchartData";

const normal: Record<FlowSide, FlowPoint> = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
};

const opposite: Record<FlowSide, FlowSide> = {
  n: "s",
  s: "n",
  e: "w",
  w: "e",
};

export function oppositeSide(side: FlowSide): FlowSide {
  return opposite[side];
}

export function flowPort(node: FlowNode, side: FlowSide): FlowPoint {
  const direction = normal[side];
  const horizontalInset =
    node.shape === "data" ? Math.min(15, node.width / 8) / 2 : 0;
  const bottomInset =
    node.shape === "document" && side === "s"
      ? Math.min(12, node.height / 5) * 0.28
      : 0;
  return {
    x:
      node.x +
      node.width / 2 +
      direction.x * (node.width / 2 - horizontalInset),
    y:
      node.y +
      node.height / 2 +
      (direction.y * node.height) / 2 -
      bottomInset,
  };
}

export function resolveEdgeSides(
  source: FlowNode,
  target: FlowNode,
  from?: FlowSide,
  to?: FlowSide,
): { fromSide: FlowSide; toSide: FlowSide } {
  const dx = target.x + target.width / 2 - (source.x + source.width / 2);
  const dy = target.y + target.height / 2 - (source.y + source.height / 2);
  const direction: FlowSide =
    Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "w" : "e") : dy < 0 ? "n" : "s";
  return {
    fromSide: from ?? direction,
    toSide: to ?? opposite[direction],
  };
}

export function flowToConnection(
  edge: FlowEdge,
  nodes: Map<string, FlowNode>,
): Connection | undefined {
  const source = nodes.get(edge.from.node);
  const target = nodes.get(edge.to.node);
  if (!source || !target) return undefined;
  const { fromSide, toSide } = resolveEdgeSides(
    source,
    target,
    edge.from.side,
    edge.to.side,
  );
  return {
    id: edge.id,
    from: { card: edge.from.node, side: fromSide },
    to: { card: edge.to.node, side: toSide },
    label: edge.label || undefined,
    labelPosition: edge.labelPosition,
    waypoints: edge.waypoints,
    routing: edge.routing ?? "elbow",
    arrowheads: edge.arrowheads ?? "end",
    selectionEffect: edge.selectionEffect,
    alwaysFlow: edge.alwaysFlow,
  };
}

export function createFlowGeometryResolver(
  nodes: Map<string, FlowNode>,
): ConnectionGeometryResolver {
  return {
    point(endpoint) {
      const node = nodes.get(endpoint.card);
      return node ? flowPort(node, endpoint.side) : { x: 0, y: 0 };
    },
    bounds(id) {
      const node = nodes.get(id);
      return node
        ? { x: node.x, y: node.y, width: node.width, height: node.height }
        : undefined;
    },
  };
}

export function flowEdgeGeometry(
  edge: FlowEdge,
  nodes: Map<string, FlowNode>,
  resolver = createFlowGeometryResolver(nodes),
) {
  const connection = flowToConnection(edge, nodes);
  if (!connection) return undefined;
  return {
    connection,
    ...connectionGeometry(connection, [], undefined, resolver),
  };
}

export type AlignmentGuide = {
  axis: "x" | "y";
  value: number;
  from: number;
  to: number;
};

export function snapFlowMove(
  movingBounds: { x: number; y: number; width: number; height: number },
  otherNodes: FlowNode[],
  dx: number,
  dy: number,
  threshold = 6,
): { dx: number; dy: number; guides: AlignmentGuide[] } {
  const mx = movingBounds.x + dx;
  const my = movingBounds.y + dy;
  const mw = movingBounds.width;
  const mh = movingBounds.height;

  const movingXs = [mx, mx + mw / 2, mx + mw];
  const movingYs = [my, my + mh / 2, my + mh];

  let bestDeltaX = 0;
  let bestDistX = threshold + 0.001;
  let snapValueX: number | undefined;

  let bestDeltaY = 0;
  let bestDistY = threshold + 0.001;
  let snapValueY: number | undefined;

  for (const other of otherNodes) {
    const otherXs = [other.x, other.x + other.width / 2, other.x + other.width];
    for (const candidate of movingXs) {
      for (const target of otherXs) {
        const delta = target - candidate;
        const dist = Math.abs(delta);
        if (dist < bestDistX) {
          bestDistX = dist;
          bestDeltaX = delta;
          snapValueX = target;
        }
      }
    }
    const otherYs = [other.y, other.y + other.height / 2, other.y + other.height];
    for (const candidate of movingYs) {
      for (const target of otherYs) {
        const delta = target - candidate;
        const dist = Math.abs(delta);
        if (dist < bestDistY) {
          bestDistY = dist;
          bestDeltaY = delta;
          snapValueY = target;
        }
      }
    }
  }

  const finalDx = Math.round(dx + bestDeltaX);
  const finalDy = Math.round(dy + bestDeltaY);
  const finalX = movingBounds.x + finalDx;
  const finalY = movingBounds.y + finalDy;
  const guides: AlignmentGuide[] = [];

  if (snapValueX !== undefined) {
    const matched = otherNodes.filter((other) =>
      [other.x, other.x + other.width / 2, other.x + other.width].some(
        (v) => Math.abs(v - snapValueX!) <= 0.5,
      ),
    );
    if (matched.length) {
      const top = Math.min(finalY, ...matched.map((n) => n.y)) - 14;
      const bottom =
        Math.max(finalY + mh, ...matched.map((n) => n.y + n.height)) + 14;
      guides.push({ axis: "x", value: snapValueX, from: top, to: bottom });
    }
  }

  if (snapValueY !== undefined) {
    const matched = otherNodes.filter((other) =>
      [other.y, other.y + other.height / 2, other.y + other.height].some(
        (v) => Math.abs(v - snapValueY!) <= 0.5,
      ),
    );
    if (matched.length) {
      const left = Math.min(finalX, ...matched.map((n) => n.x)) - 14;
      const right =
        Math.max(finalX + mw, ...matched.map((n) => n.x + n.width)) + 14;
      guides.push({ axis: "y", value: snapValueY, from: left, to: right });
    }
  }

  return { dx: finalDx, dy: finalDy, guides };
}

export function nextNodePlacement(
  source: FlowNode,
  side: FlowSide,
  shape: FlowShape,
  existing: FlowNode[],
): FlowPoint {
  const gap = 64;
  const { width, height } = FLOW_SHAPES[shape];
  let x =
    side === "e"
      ? source.x + source.width + gap
      : side === "w"
        ? source.x - width - gap
        : source.x + (source.width - width) / 2;
  let y =
    side === "s"
      ? source.y + source.height + gap
      : side === "n"
        ? source.y - height - gap
        : source.y + (source.height - height) / 2;
  x = Math.round(x);
  y = Math.round(y);
  const horizontal = side === "e" || side === "w";
  const collides = (px: number, py: number) =>
    existing.some(
      (item) =>
        item.x < px + width + 12 &&
        item.x + item.width + 12 > px &&
        item.y < py + height + 12 &&
        item.y + item.height + 12 > py,
    );
  for (let i = 0; i <= existing.length; i++) {
    if (!collides(x, y)) break;
    if (horizontal) y += 24;
    else x += 24;
  }
  return {
    x: Math.max(-FLOW_LIMITS.position, Math.min(FLOW_LIMITS.position, x)),
    y: Math.max(-FLOW_LIMITS.position, Math.min(FLOW_LIMITS.position, y)),
  };
}

export function fitNodeSizeForLabel(
  node: FlowNode,
  label: string,
): { width: number; height: number } {
  const lines = (label || "").split("\n");
  let maxLineWidth = 0;
  for (const line of lines) {
    let w = 0;
    for (const ch of line) {
      w += /[^\x00-\x7f]/.test(ch) ? 14 : 7.8;
    }
    if (w > maxLineWidth) maxLineWidth = w;
  }
  const padX =
    node.shape === "decision" ? 64 : node.shape === "data" ? 44 : 32;
  const desiredInnerWidth = Math.min(256, Math.max(80, Math.ceil(maxLineWidth)));
  const width = Math.min(
    320,
    Math.max(node.width, desiredInnerWidth + padX),
  );
  const effectiveLineBox =
    node.shape === "decision" ? Math.max(48, width * 0.56) : width - padX;
  let lineCount = 0;
  for (const line of lines) {
    let used = 0;
    let count = 1;
    for (const ch of line) {
      const adv = /[^\x00-\x7f]/.test(ch) ? 14 : 7.8;
      if (used > 0 && used + adv > effectiveLineBox) {
        count++;
        used = adv;
      } else {
        used += adv;
      }
    }
    lineCount += count;
  }
  const padY =
    node.shape === "decision"
      ? 36
      : node.shape === "database"
        ? 30
        : node.shape === "document"
          ? 24
          : 18;
  const lineHeight = 18;
  const height = Math.min(
    240,
    Math.max(node.height, Math.ceil(lineCount * lineHeight + padY)),
  );
  return { width, height };
}

export function autoLayoutFlowchart(
  data: FlowchartData,
  direction: "TB" | "LR",
): FlowchartData {
  if (!data.nodes.length) return data;
  const nodeMap = new Map(data.nodes.map((node) => [node.id, node]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, FlowEdge[]>();
  for (const node of data.nodes) {
    inDegree.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of data.edges) {
    if (!nodeMap.has(edge.from.node) || !nodeMap.has(edge.to.node)) continue;
    if (edge.from.node === edge.to.node) continue;
    inDegree.set(edge.to.node, (inDegree.get(edge.to.node) ?? 0) + 1);
    outgoing.get(edge.from.node)!.push(edge);
  }

  const orderedNodes = [...data.nodes].sort((a, b) => {
    const aTerm = a.shape === "terminal" && (inDegree.get(a.id) ?? 0) === 0 ? 0 : 1;
    const bTerm = b.shape === "terminal" && (inDegree.get(b.id) ?? 0) === 0 ? 0 : 1;
    if (aTerm !== bTerm) return aTerm - bTerm;
    const aIn = inDegree.get(a.id) ?? 0;
    const bIn = inDegree.get(b.id) ?? 0;
    if ((aIn === 0) !== (bIn === 0)) return aIn === 0 ? -1 : 1;
    return a.y - b.y || a.x - b.x;
  });

  // Break cycles via DFS so back-edges do not inflate downstream layers.
  const state = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<string>();
  const dfs = (id: string) => {
    state.set(id, 1);
    for (const edge of outgoing.get(id) ?? []) {
      const targetState = state.get(edge.to.node) ?? 0;
      if (targetState === 1) {
        backEdges.add(edge.id);
      } else if (targetState === 0) {
        dfs(edge.to.node);
      }
    }
    state.set(id, 2);
  };
  for (const node of orderedNodes) {
    if ((state.get(node.id) ?? 0) === 0) dfs(node.id);
  }

  // Longest-path layering on the acyclic forward edges.
  const dagIn = new Map<string, number>();
  const dagOut = new Map<string, string[]>();
  const dagParents = new Map<string, string[]>();
  for (const node of data.nodes) {
    dagIn.set(node.id, 0);
    dagOut.set(node.id, []);
    dagParents.set(node.id, []);
  }
  for (const edge of data.edges) {
    if (
      backEdges.has(edge.id) ||
      !nodeMap.has(edge.from.node) ||
      !nodeMap.has(edge.to.node) ||
      edge.from.node === edge.to.node
    )
      continue;
    dagOut.get(edge.from.node)!.push(edge.to.node);
    dagParents.get(edge.to.node)!.push(edge.from.node);
    dagIn.set(edge.to.node, (dagIn.get(edge.to.node) ?? 0) + 1);
  }

  const queue = orderedNodes
    .filter((node) => (dagIn.get(node.id) ?? 0) === 0)
    .map((node) => node.id);
  const layer = new Map<string, number>(
    data.nodes.map((node) => [node.id, 0]),
  );
  let head = 0;
  while (head < queue.length) {
    const id = queue[head++];
    const currentLayer = layer.get(id) ?? 0;
    for (const nextId of dagOut.get(id) ?? []) {
      if ((layer.get(nextId) ?? 0) <= currentLayer) {
        layer.set(nextId, currentLayer + 1);
      }
      const nextIn = (dagIn.get(nextId) ?? 0) - 1;
      dagIn.set(nextId, nextIn);
      if (nextIn === 0) queue.push(nextId);
    }
  }

  const maxLayer = Math.max(0, ...layer.values());
  const layers: FlowNode[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const node of data.nodes) {
    layers[layer.get(node.id) ?? 0].push(node);
  }

  const crossCoord = (node: FlowNode) =>
    direction === "TB" ? node.x + node.width / 2 : node.y + node.height / 2;
  layers[0].sort((a, b) => crossCoord(a) - crossCoord(b));

  const indexInLayer = new Map<string, number>();
  layers[0].forEach((node, idx) => indexInLayer.set(node.id, idx));

  for (let l = 1; l < layers.length; l++) {
    layers[l].sort((a, b) => {
      const pa = dagParents.get(a.id) ?? [];
      const pb = dagParents.get(b.id) ?? [];
      const ba = pa.length
        ? pa.reduce((sum, p) => sum + (indexInLayer.get(p) ?? 0), 0) /
          pa.length
        : Infinity;
      const bb = pb.length
        ? pb.reduce((sum, p) => sum + (indexInLayer.get(p) ?? 0), 0) /
          pb.length
        : Infinity;
      if (ba !== bb) return ba - bb;
      return crossCoord(a) - crossCoord(b);
    });
    layers[l].forEach((node, idx) => indexInLayer.set(node.id, idx));
  }

  const layerGap = 64;
  const siblingGap = 48;
  const layerMainSize = layers.map((group) =>
    Math.max(
      0,
      ...group.map((node) => (direction === "TB" ? node.height : node.width)),
    ),
  );
  const layerCrossSpan = layers.map((group) =>
    group.length
      ? group.reduce(
          (sum, node) => sum + (direction === "TB" ? node.width : node.height),
          0,
        ) +
        (group.length - 1) * siblingGap
      : 0,
  );
  const maxCrossSpan = Math.max(0, ...layerCrossSpan);

  const nextPositions = new Map<string, FlowPoint>();
  let mainOffset = 16;
  for (let l = 0; l < layers.length; l++) {
    const group = layers[l];
    const mainMax = layerMainSize[l];
    let crossOffset = 16 + (maxCrossSpan - layerCrossSpan[l]) / 2;
    for (const node of group) {
      const nodeMain = direction === "TB" ? node.height : node.width;
      const nodeCross = direction === "TB" ? node.width : node.height;
      const mainPos = mainOffset + (mainMax - nodeMain) / 2;
      nextPositions.set(
        node.id,
        direction === "TB"
          ? { x: Math.round(crossOffset), y: Math.round(mainPos) }
          : { x: Math.round(mainPos), y: Math.round(crossOffset) },
      );
      crossOffset += nodeCross + siblingGap;
    }
    mainOffset += mainMax + layerGap;
  }

  const nextNodes = data.nodes.map((node) => ({
    ...node,
    ...(nextPositions.get(node.id) ?? { x: node.x, y: node.y }),
  }));
  const nextNodeMap = new Map(nextNodes.map((node) => [node.id, node]));

  const nextEdges = data.edges.map((edge) => {
    const fromNode = nextNodeMap.get(edge.from.node);
    const toNode = nextNodeMap.get(edge.to.node);
    if (!fromNode || !toNode) return edge;
    const fromLayer = layer.get(fromNode.id) ?? 0;
    const toLayer = layer.get(toNode.id) ?? 0;
    const fromCenter = {
      x: fromNode.x + fromNode.width / 2,
      y: fromNode.y + fromNode.height / 2,
    };
    const toCenter = {
      x: toNode.x + toNode.width / 2,
      y: toNode.y + toNode.height / 2,
    };
    let fromSide: FlowSide;
    let toSide: FlowSide;
    if (direction === "TB") {
      if (toLayer > fromLayer) {
        fromSide = "s";
        toSide = "n";
      } else if (toLayer === fromLayer) {
        if (fromCenter.x <= toCenter.x) {
          fromSide = "e";
          toSide = "w";
        } else {
          fromSide = "w";
          toSide = "e";
        }
      } else if (Math.abs(fromCenter.x - toCenter.x) < 40) {
        fromSide = "e";
        toSide = "e";
      } else if (fromCenter.x > toCenter.x) {
        fromSide = "n";
        toSide = "e";
      } else {
        fromSide = "n";
        toSide = "w";
      }
    } else {
      if (toLayer > fromLayer) {
        fromSide = "e";
        toSide = "w";
      } else if (toLayer === fromLayer) {
        if (fromCenter.y <= toCenter.y) {
          fromSide = "s";
          toSide = "n";
        } else {
          fromSide = "n";
          toSide = "s";
        }
      } else if (Math.abs(fromCenter.y - toCenter.y) < 40) {
        fromSide = "s";
        toSide = "s";
      } else if (fromCenter.y > toCenter.y) {
        fromSide = "w";
        toSide = "s";
      } else {
        fromSide = "w";
        toSide = "n";
      }
    }
    return {
      ...edge,
      from: { node: edge.from.node, side: fromSide },
      to: { node: edge.to.node, side: toSide },
      waypoints: undefined,
    };
  });

  return {
    version: 1,
    ...(data.defaultEdgeStyle ? { defaultEdgeStyle: data.defaultEdgeStyle } : {}),
    nodes: nextNodes,
    edges: nextEdges,
  };
}

export type EdgeSegmentDragPlan =
  | {
      kind: "elbow";
      basePoints: FlowPoint[];
      segmentIndex: number;
      dragAxis: "x" | "y";
      baseCoord: number;
      snapCoords: number[];
    }
  | {
      kind: "curve";
      baseMidpoint: FlowPoint;
      normal: FlowPoint;
    };

function distanceToSegment(p: FlowPoint, a: FlowPoint, b: FlowPoint) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq),
  );
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

export function prepareEdgeSegmentDrag(
  points: FlowPoint[],
  routing: FlowRouting,
  downPoint: FlowPoint,
  midpoint?: FlowPoint,
): EdgeSegmentDragPlan | null {
  if (points.length < 2) return null;
  if (routing === "curve") {
    const start = points[0];
    const end = points[points.length - 1];
    const cx = end.x - start.x;
    const cy = end.y - start.y;
    const len = Math.hypot(cx, cy);
    const normalVec =
      len > 1e-3 ? { x: -cy / len, y: cx / len } : { x: 0, y: 1 };
    return {
      kind: "curve",
      baseMidpoint: midpoint ? { ...midpoint } : { ...points[1] },
      normal: normalVec,
    };
  }

  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) <= 1) continue;
    const d = distanceToSegment(downPoint, a, b);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (bestIdx < 0) return null;

  const a = points[bestIdx];
  const b = points[bestIdx + 1];
  const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const dragAxis: "x" | "y" = horiz ? "y" : "x";
  const basePoints = points.map((p) => ({ x: p.x, y: p.y }));
  let segIdx = bestIdx;
  const touchesStart = segIdx === 0;
  const touchesEnd = segIdx === basePoints.length - 2;
  const segLen = Math.hypot(b.x - a.x, b.y - a.y);

  if (touchesStart || touchesEnd) {
    const ux = segLen > 0 ? (b.x - a.x) / segLen : 0;
    const uy = segLen > 0 ? (b.y - a.y) / segLen : 0;
    const maxStub = touchesStart && touchesEnd ? segLen / 3 : segLen / 2;
    const stub =
      segLen < 12
        ? maxStub
        : Math.min(20, Math.max(4, Math.floor(maxStub)));
    if (touchesEnd) {
      const qEnd = {
        x: Math.round(b.x - ux * stub),
        y: Math.round(b.y - uy * stub),
      };
      basePoints.splice(basePoints.length - 1, 0, qEnd, { ...qEnd });
    }
    if (touchesStart) {
      const qStart = {
        x: Math.round(a.x + ux * stub),
        y: Math.round(a.y + uy * stub),
      };
      basePoints.splice(1, 0, qStart, { ...qStart });
      segIdx += 2;
    }
  }

  const snapCoords: number[] = [];
  const addSnap = (v: number) => {
    if (!snapCoords.some((s) => Math.abs(s - v) < 0.5)) snapCoords.push(v);
  };
  addSnap(points[0][dragAxis]);
  addSnap(points[points.length - 1][dragAxis]);
  if (bestIdx > 0) addSnap(points[bestIdx - 1][dragAxis]);
  if (bestIdx + 2 < points.length) addSnap(points[bestIdx + 2][dragAxis]);

  return {
    kind: "elbow",
    basePoints,
    segmentIndex: segIdx,
    dragAxis,
    baseCoord: basePoints[segIdx][dragAxis],
    snapCoords,
  };
}

export function computeDraggedEdgeWaypoints(
  plan: EdgeSegmentDragPlan,
  worldDelta: FlowPoint,
): FlowPoint[] | undefined {
  if (plan.kind === "curve") {
    const offset =
      worldDelta.x * plan.normal.x + worldDelta.y * plan.normal.y;
    return [
      {
        x: Math.round(plan.baseMidpoint.x + plan.normal.x * offset),
        y: Math.round(plan.baseMidpoint.y + plan.normal.y * offset),
      },
    ];
  }
  const raw = plan.baseCoord + worldDelta[plan.dragAxis];
  let next = Math.round(raw);
  for (const target of plan.snapCoords) {
    if (Math.abs(raw - target) <= 4) {
      next = Math.round(target);
      break;
    }
  }
  const pts = plan.basePoints.map((p) => ({ x: p.x, y: p.y }));
  pts[plan.segmentIndex][plan.dragAxis] = next;
  pts[plan.segmentIndex + 1][plan.dragAxis] = next;
  const simplified = simplifyOrthogonalPoints(pts);
  const interior = simplified.slice(1, -1).map((p) => ({
    x: Math.round(p.x),
    y: Math.round(p.y),
  }));
  return interior.length ? interior : undefined;
}
