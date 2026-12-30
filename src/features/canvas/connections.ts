import type { Board, Card, ImageAnchor } from "../../data";
import { cardRect } from "./geometry";
import { cardContentBox } from "./presentation";
export type Side = "n" | "e" | "s" | "w";
type Point = { x: number; y: number };
export type Endpoint = {
  card: string;
  side: Side;
  task?: string;
  anchor?: string;
};
export type MagneticTarget = Endpoint & {
  pullX: number;
  pullY: number;
  strength: number;
};
export type ConnectionRouting = "curve" | "elbow";
export type ConnectionArrowheads = "none" | "end" | "both";
export type ConnectionSelectionEffect = "highlight" | "flow";
export type ConnectionStyle = {
  routing?: ConnectionRouting;
  arrowheads?: ConnectionArrowheads;
  selectionEffect?: ConnectionSelectionEffect;
  alwaysFlow?: boolean;
};
export type Connection = ConnectionStyle & {
  id: string;
  from: Endpoint;
  to: Endpoint;
  label?: string;
  labelPosition?: number;
  waypoints?: Point[];
  updatedAt?: number;
};
export type Reconnect = { id: string; end: "from" | "to" };
export type ConnectionGeometryResolver = {
  point: (endpoint: Endpoint) => Point;
  bounds: (
    cardId: string,
  ) => { x: number; y: number; width: number; height: number } | undefined;
};
export function anchorSide(anchor: Pick<ImageAnchor, "x" | "y">): Side {
  const distances: [Side, number][] = [
    ["w", anchor.x],
    ["e", 1 - anchor.x],
    ["n", anchor.y],
    ["s", 1 - anchor.y],
  ];
  return distances.sort((a, b) => a[1] - b[1])[0][0];
}
export function dynamicSide(from: Point, to: Point, fallback: Side): Side {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) return fallback;
  return Math.abs(dx) >= Math.abs(dy)
    ? dx >= 0
      ? "e"
      : "w"
    : dy >= 0
      ? "s"
      : "n";
}
export function hasVisibleAnchor(endpoint: Endpoint, cards: Card[]): boolean {
  if (!endpoint.anchor) return false;
  const card = cards.find((c) => c.id === endpoint.card);
  return (
    !!card &&
    card.kind === "image" &&
    !card.masked &&
    !card.locked &&
    card.displayMode !== "small" &&
    !!card.anchors?.some((a) => a.id === endpoint.anchor)
  );
}
export const sameEndpoint = (a: Endpoint, b: Endpoint) =>
  a.card === b.card &&
  a.task === b.task &&
  a.anchor === b.anchor &&
  (!!a.anchor || a.side === b.side);

// Keep identity, label and order when changing an existing connection.
export function connectEndpoints(
  board: Board,
  fixed: Endpoint,
  target: Endpoint,
  reconnect?: Reconnect,
): Board {
  const links = board.connections || [];
  const from = reconnect?.end === "from" ? target : fixed;
  const to = reconnect?.end === "from" ? fixed : target;
  if (
    from.card === to.card ||
    !validEndpoint(from, board.cards) ||
    !validEndpoint(to, board.cards) ||
    links.some(
      (link) => sameEndpoint(link.from, from) && sameEndpoint(link.to, to),
    )
  )
    return board;
  if (!reconnect)
    return {
      ...board,
      connections: [...links, { id: crypto.randomUUID(), from, to }],
    };
  if (!links.some((link) => link.id === reconnect.id)) return board;
  return {
    ...board,
    connections: links.map((link) =>
      link.id === reconnect.id ? { ...link, from, to } : link,
    ),
  };
}

export function validEndpoint(
  value: unknown,
  cards: Card[],
): value is Endpoint {
  if (!value || typeof value !== "object") return false;
  const e = value as Endpoint,
    c = cards.find((c) => c.id === e.card);
  if (!c || !["n", "e", "s", "w"].includes(e.side)) return false;
  if (e.task !== undefined && e.anchor !== undefined) return false;
  if (e.task !== undefined) {
    return (
      typeof e.task === "string" &&
      (c.kind === "todo" || c.locked === true) &&
      (e.side === "e" || e.side === "w") &&
      (!!c.tasks?.some((t) => t.id === e.task) ||
        (c.locked === true && !!c.lock?.taskIds?.includes(e.task)))
    );
  }
  if (e.anchor !== undefined) {
    return (
      typeof e.anchor === "string" &&
      (c.kind === "image" || c.locked === true) &&
      (!!c.anchors?.some((a) => a.id === e.anchor) ||
        (c.locked === true && !!c.lock?.anchorIds?.includes(e.anchor)))
    );
  }
  return true;
}
export function pruneConnections(board: Board): Board {
  const next = board.connections?.filter(
    (c) =>
      c.from.card !== c.to.card &&
      validEndpoint(c.from, board.cards) &&
      validEndpoint(c.to, board.cards),
  );
  return next?.length === board.connections?.length
    ? board
    : { ...board, connections: next };
}
export function endpointPoint(
  endpoint: Endpoint,
  cards: Card[],
  offsets: Record<string, { y: number; visible: boolean }> = {},
) {
  const card = cards.find((c) => c.id === endpoint.card);
  if (!card) return { x: 0, y: 0 };
  const b = cardRect(card);
  if (
    endpoint.anchor &&
    card.kind === "image" &&
    !card.masked &&
    !card.locked &&
    card.displayMode !== "small"
  ) {
    const anchor = card.anchors?.find((a) => a.id === endpoint.anchor);
    if (anchor) {
      const box = cardContentBox(card, b);
      return {
        x: b.x + box.x + anchor.x * box.width,
        y: b.y + box.y + anchor.y * box.height,
      };
    }
  }
  const index = card.tasks?.findIndex((t) => t.id === endpoint.task) ?? 0;
  const taskY =
    offsets[`${card.id}:${endpoint.task}`]?.y ??
    Math.min(b.height - 10, 54 + index * 32);
  return {
    x:
      b.x +
      (endpoint.side === "w"
        ? 0
        : endpoint.side === "e"
          ? b.width
          : b.width / 2),
    y:
      b.y +
      (endpoint.task
        ? taskY
        : endpoint.side === "n"
          ? 0
          : endpoint.side === "s"
            ? b.height
            : b.height / 2),
  };
}
const normals = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
};
function curvePoints(from: Point, to: Point, fromSide: Side, toSide: Side) {
  const distance = Math.max(
      48,
      Math.min(300, Math.hypot(to.x - from.x, to.y - from.y) / 2),
    ),
    a = normals[fromSide],
    b = normals[toSide];
  const horizontal = Math.abs(from.y - to.y) < 1 && a.y === 0 && b.y === 0;
  const vertical = Math.abs(from.x - to.x) < 1 && a.x === 0 && b.x === 0;
  const bend = Math.min(28, distance * 0.2);
  return [
    from,
    {
      x: from.x + a.x * distance + (vertical ? bend : 0),
      y: from.y + a.y * distance + (horizontal ? bend : 0),
    },
    {
      x: to.x + b.x * distance + (vertical ? bend : 0),
      y: to.y + b.y * distance + (horizontal ? bend : 0),
    },
    to,
  ];
}
export function curve(...args: Parameters<typeof curvePoints>) {
  return curvePath(curvePoints(...args));
}
function curvePath([from, a, b, to]: Point[]) {
  return `M ${from.x} ${from.y} C ${a.x} ${a.y}, ${b.x} ${b.y}, ${to.x} ${to.y}`;
}
function routeBounds(points: Point[]) {
  const x = Math.min(...points.map((p) => p.x)),
    y = Math.min(...points.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) - x,
    height: Math.max(...points.map((p) => p.y)) - y,
  };
}
export function curveMidpoint(...args: Parameters<typeof curvePoints>) {
  return bezierMidpoint(curvePoints(...args));
}
function bezierMidpoint([from, a, b, to]: Point[]) {
  return {
    x: (from.x + 3 * a.x + 3 * b.x + to.x) / 8,
    y: (from.y + 3 * a.y + 3 * b.y + to.y) / 8,
  };
}

function elbowPoints(
  from: Point,
  to: Point,
  fromSide: Side,
  toSide: Side,
  outerEdge?: (vertical: boolean) => number,
) {
  // Route in coordinates where the start port is horizontal.
  const vertical = normals[fromSide].x === 0;
  const swap = ({ x, y }: Point) => ({ x: y, y: x });
  const [start, end, a, b] = [from, to, normals[fromSide], normals[toSide]].map(
    (point) => (vertical ? swap(point) : point),
  );
  const lead = 24;
  const startLead = start.x + a.x * lead;
  const endLead = end.x + b.x * lead;
  const points = [start];
  if (b.y) {
    if ((end.x - start.x) * a.x > 0 && (start.y - end.y) * b.y > 0) {
      points.push({ x: end.x, y: start.y });
    } else {
      // Keep both port segments even when a lead lands on the other port's axis.
      const x = startLead === end.x ? startLead + a.x * lead : startLead;
      const y = end.y + b.y * lead;
      const cross = y === start.y ? y + b.y * lead : y;
      points.push({ x, y: start.y }, { x, y: cross }, { x: end.x, y: cross });
    }
  } else if (a.x !== b.x && (end.x - start.x) * a.x > 0) {
    const mid = (start.x + end.x) / 2;
    points.push({ x: mid, y: start.y }, { x: mid, y: end.y });
  } else if (a.x === b.x && start.y !== end.y) {
    const x =
      a.x > 0 ? Math.max(startLead, endLead) : Math.min(startLead, endLead);
    points.push({ x, y: start.y }, { x, y: end.y });
  } else {
    // Opposed ports facing away from each other need room outside both cards.
    const y = (outerEdge?.(vertical) ?? Math.min(start.y, end.y)) - lead;
    const x = startLead === endLead ? startLead + a.x * lead : startLead;
    points.push(
      { x, y: start.y },
      { x, y },
      { x: endLead, y },
      { x: endLead, y: end.y },
    );
  }
  points.push(end);
  return points
    .filter(
      (p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y,
    )
    .map((point) => (vertical ? swap(point) : point));
}

function polylinePath(points: Point[]) {
  return `M ${points.map(({ x, y }) => `${x} ${y}`).join(" L ")}`;
}

function polylineMidpoint(points: Point[]) {
  const lengths = points
    .slice(1)
    .map(
      (point, i) =>
        Math.abs(point.x - points[i].x) + Math.abs(point.y - points[i].y),
    );
  let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (remaining <= length) {
      const [a, b] = [points[i], points[i + 1]];
      const fraction = remaining / length;
      return {
        x: a.x + (b.x - a.x) * fraction,
        y: a.y + (b.y - a.y) * fraction,
      };
    }
    remaining -= length;
  }
  return points[0];
}

export function connectionPath(
  routing: ConnectionRouting | undefined,
  ...args: Parameters<typeof curvePoints>
) {
  return routing === "elbow"
    ? polylinePath(elbowPoints(...args))
    : curve(...args);
}

const ANCHOR_HIT_TRIM = 12;

const lerpPoint = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function splitCubic([p0, p1, p2, p3]: Point[], t: number): [Point[], Point[]] {
  const q0 = lerpPoint(p0, p1, t);
  const q1 = lerpPoint(p1, p2, t);
  const q2 = lerpPoint(p2, p3, t);
  const r0 = lerpPoint(q0, q1, t);
  const r1 = lerpPoint(q1, q2, t);
  const s = lerpPoint(r0, r1, t);
  return [
    [p0, q0, r0, s],
    [s, r1, q2, p3],
  ];
}

function cubicPoint([p0, p1, p2, p3]: Point[], t: number): Point {
  const u = 1 - t;
  return {
    x:
      u * u * u * p0.x +
      3 * u * u * t * p1.x +
      3 * u * t * t * p2.x +
      t * t * t * p3.x,
    y:
      u * u * u * p0.y +
      3 * u * u * t * p1.y +
      3 * u * t * t * p2.y +
      t * t * t * p3.y,
  };
}

function trimCubic(
  points: Point[],
  startTrim: number,
  endTrim: number,
): Point[] | undefined {
  const steps = 32;
  const lengths = [0];
  let prev = points[0];
  for (let i = 1; i <= steps; i++) {
    const next = cubicPoint(points, i / steps);
    lengths.push(lengths[i - 1] + Math.hypot(next.x - prev.x, next.y - prev.y));
    prev = next;
  }
  const total = lengths[steps];
  if (total <= startTrim + endTrim + 1) return undefined;
  const tAt = (target: number) => {
    if (target <= 0) return 0;
    if (target >= total) return 1;
    for (let i = 1; i <= steps; i++) {
      if (lengths[i] >= target) {
        const seg = lengths[i] - lengths[i - 1];
        const frac = seg > 0 ? (target - lengths[i - 1]) / seg : 0;
        return (i - 1 + frac) / steps;
      }
    }
    return 1;
  };
  const t0 = tAt(startTrim);
  const t1 = tAt(total - endTrim);
  if (t1 <= t0) return undefined;
  const [, tail] = t0 > 0 ? splitCubic(points, t0) : [points, points];
  if (t1 >= 1) return tail;
  const [trimmed] = splitCubic(tail, (t1 - t0) / (1 - t0));
  return trimmed;
}

function trimPolylineStart(points: Point[], distance: number): Point[] {
  if (distance <= 0 || points.length < 2) return points;
  let remaining = distance;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (remaining < len) {
      return [lerpPoint(a, b, remaining / len), ...points.slice(i + 1)];
    }
    remaining -= len;
  }
  return [];
}

function trimPolyline(
  points: Point[],
  startTrim: number,
  endTrim: number,
): Point[] | undefined {
  let result = trimPolylineStart(points, startTrim);
  if (endTrim > 0 && result.length >= 2) {
    result = trimPolylineStart([...result].reverse(), endTrim).reverse();
  }
  return result.length >= 2 ? result : undefined;
}

const LABEL_MIN_POSITION = 0.05;
const LABEL_MAX_POSITION = 0.95;

function polylinePointAt(points: Point[], fraction: number): Point {
  if (!points.length) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  const clamped = Math.max(0, Math.min(1, fraction));
  const lengths = points
    .slice(1)
    .map((point, i) => Math.hypot(point.x - points[i].x, point.y - points[i].y));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= 1e-6) return points[0];
  let remaining = total * clamped;
  for (const [i, length] of lengths.entries()) {
    if (remaining <= length || i === lengths.length - 1) {
      const [a, b] = [points[i], points[i + 1]];
      const t = length > 1e-6 ? Math.max(0, Math.min(1, remaining / length)) : 0;
      return lerpPoint(a, b, t);
    }
    remaining -= length;
  }
  return points[points.length - 1];
}

function sampleCubic(points: Point[], steps = 64): Point[] {
  const result: Point[] = [];
  for (let i = 0; i <= steps; i++) result.push(cubicPoint(points, i / steps));
  return result;
}

function cubicPointAtFraction(points: Point[], fraction: number): Point {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped === 0) return points[0];
  if (clamped === 1) return points[3];
  const steps = 64;
  const lengths = [0];
  let prev = points[0];
  for (let i = 1; i <= steps; i++) {
    const next = cubicPoint(points, i / steps);
    lengths.push(lengths[i - 1] + Math.hypot(next.x - prev.x, next.y - prev.y));
    prev = next;
  }
  const total = lengths[steps];
  if (total <= 1e-6) return points[0];
  const target = total * clamped;
  for (let i = 1; i <= steps; i++) {
    if (lengths[i] >= target) {
      const seg = lengths[i] - lengths[i - 1];
      const frac = seg > 0 ? (target - lengths[i - 1]) / seg : 0;
      return cubicPoint(points, (i - 1 + frac) / steps);
    }
  }
  return points[3];
}

function projectOnPolyline(points: Point[], target: Point): number {
  let total = 0;
  const segLengths: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(
      points[i + 1].x - points[i].x,
      points[i + 1].y - points[i].y,
    );
    segLengths.push(len);
    total += len;
  }
  if (total <= 1e-6) return 0.5;
  let bestDistSq = Infinity;
  let bestLen = total / 2;
  let walked = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const a = points[i],
      b = points[i + 1];
    const len = segLengths[i];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t =
      len > 1e-6
        ? Math.max(
            0,
            Math.min(
              1,
              ((target.x - a.x) * dx + (target.y - a.y) * dy) / (len * len),
            ),
          )
        : 0;
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const distSq = (target.x - px) ** 2 + (target.y - py) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestLen = walked + t * len;
    }
    walked += len;
  }
  return bestLen / total;
}

export function simplifyOrthogonalPoints(points: Point[]): Point[] {
  if (points.length <= 2) return points;
  let result = points.map((p) => ({ x: p.x, y: p.y }));
  let changed = true;
  while (changed && result.length > 2) {
    changed = false;
    const deduped: Point[] = [result[0]];
    for (let i = 1; i < result.length; i++) {
      const prev = deduped[deduped.length - 1];
      const cur = result[i];
      if (Math.abs(cur.x - prev.x) <= 0.5 && Math.abs(cur.y - prev.y) <= 0.5) {
        if (i === result.length - 1) {
          deduped[deduped.length - 1] = cur;
        }
        changed = true;
        continue;
      }
      deduped.push(cur);
    }
    const simplified: Point[] = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i++) {
      const a = simplified[simplified.length - 1];
      const b = deduped[i];
      const c = deduped[i + 1];
      const sameX =
        Math.abs(a.x - b.x) <= 0.5 && Math.abs(b.x - c.x) <= 0.5;
      const sameY =
        Math.abs(a.y - b.y) <= 0.5 && Math.abs(b.y - c.y) <= 0.5;
      if (sameX || sameY) {
        changed = true;
        continue;
      }
      simplified.push(b);
    }
    if (deduped.length >= 2) simplified.push(deduped[deduped.length - 1]);
    result = simplified;
  }
  return result;
}

function elbowPointsWithWaypoints(
  from: Point,
  to: Point,
  fromSide: Side,
  toSide: Side,
  waypoints: Point[],
): Point[] {
  const fromVert = normals[fromSide].x === 0;
  const toVert = normals[toSide].x === 0;
  let pts = waypoints.map((p) => ({ x: p.x, y: p.y }));
  if (pts.length === 1) {
    const wp = pts[0];
    if (fromVert && toVert) {
      pts = [
        { x: from.x, y: wp.y },
        { x: to.x, y: wp.y },
      ];
    } else if (!fromVert && !toVert) {
      pts = [
        { x: wp.x, y: from.y },
        { x: wp.x, y: to.y },
      ];
    } else if (fromVert) {
      pts = [
        { x: from.x, y: wp.y },
        { x: wp.x, y: wp.y },
        { x: wp.x, y: to.y },
      ];
    } else {
      pts = [
        { x: wp.x, y: from.y },
        { x: wp.x, y: wp.y },
        { x: to.x, y: wp.y },
      ];
    }
  } else if (pts.length >= 2) {
    const firstHoriz =
      Math.abs(pts[1].y - pts[0].y) <= Math.abs(pts[1].x - pts[0].x);
    if (fromVert) {
      if (firstHoriz) {
        pts[0] = { x: from.x, y: pts[0].y };
      } else if (Math.abs(pts[0].x - from.x) > 0.5) {
        pts.unshift({ x: from.x, y: pts[0].y });
      }
    } else {
      if (!firstHoriz) {
        pts[0] = { x: pts[0].x, y: from.y };
      } else if (Math.abs(pts[0].y - from.y) > 0.5) {
        pts.unshift({ x: pts[0].x, y: from.y });
      }
    }
    const last = pts.length - 1;
    const lastHoriz =
      Math.abs(pts[last].y - pts[last - 1].y) <=
      Math.abs(pts[last].x - pts[last - 1].x);
    if (toVert) {
      if (lastHoriz) {
        pts[last] = { x: to.x, y: pts[last].y };
      } else if (Math.abs(pts[last].x - to.x) > 0.5) {
        pts.push({ x: to.x, y: pts[last].y });
      }
    } else {
      if (!lastHoriz) {
        pts[last] = { x: pts[last].x, y: to.y };
      } else if (Math.abs(pts[last].y - to.y) > 0.5) {
        pts.push({ x: pts[last].x, y: to.y });
      }
    }
  }
  return simplifyOrthogonalPoints([from, ...pts, to]);
}

function curvePointsWithWaypoint(
  from: Point,
  to: Point,
  fromSide: Side,
  toSide: Side,
  waypoint: Point,
): Point[] {
  const base = curvePoints(from, to, fromSide, toSide);
  const baseMid = bezierMidpoint(base);
  const dx = ((waypoint.x - baseMid.x) * 4) / 3;
  const dy = ((waypoint.y - baseMid.y) * 4) / 3;
  return [
    base[0],
    { x: base[1].x + dx, y: base[1].y + dy },
    { x: base[2].x + dx, y: base[2].y + dy },
    base[3],
  ];
}

function connectionRoute(
  connection: Connection,
  cards: Card[],
  offsets?: Parameters<typeof endpointPoint>[2],
  resolver?: ConnectionGeometryResolver,
) {
  const from = resolver
    ? resolver.point(connection.from)
    : endpointPoint(connection.from, cards, offsets);
  const to = resolver
    ? resolver.point(connection.to)
    : endpointPoint(connection.to, cards, offsets);
  const fromAnchor = resolver ? false : hasVisibleAnchor(connection.from, cards);
  const toAnchor = resolver ? false : hasVisibleAnchor(connection.to, cards);
  const fromSide = fromAnchor
    ? dynamicSide(from, to, connection.from.side)
    : connection.from.side;
  const toSide = toAnchor
    ? dynamicSide(to, from, connection.to.side)
    : connection.to.side;
  const args = [from, to, fromSide, toSide] as const;
  const elbow = connection.routing === "elbow";
  const points = elbow
    ? connection.waypoints?.length
      ? elbowPointsWithWaypoints(...args, connection.waypoints)
      : elbowPoints(...args, (vertical) => {
          const axis = vertical ? "x" : "y";
          const sourceBounds = resolver
            ? resolver.bounds(connection.from.card)
            : (() => {
                const source = cards.find(
                  (card) => card.id === connection.from.card,
                );
                return source ? cardRect(source) : undefined;
              })();
          const targetBounds = resolver
            ? resolver.bounds(connection.to.card)
            : (() => {
                const target = cards.find(
                  (card) => card.id === connection.to.card,
                );
                return target ? cardRect(target) : undefined;
              })();
          return Math.min(
            sourceBounds ? sourceBounds[axis] : from[axis],
            targetBounds ? targetBounds[axis] : to[axis],
          );
        })
    : connection.waypoints?.length
      ? curvePointsWithWaypoint(...args, connection.waypoints[0])
      : curvePoints(...args);
  return { from, to, fromAnchor, toAnchor, elbow, points };
}

export function projectConnectionLabelPosition(
  connection: Connection,
  cards: Card[],
  target: Point,
  offsets?: Parameters<typeof endpointPoint>[2],
  resolver?: ConnectionGeometryResolver,
): number {
  const { elbow, points } = connectionRoute(
    connection,
    cards,
    offsets,
    resolver,
  );
  const raw = projectOnPolyline(
    elbow ? points : sampleCubic(points),
    target,
  );
  const clamped = Math.max(
    LABEL_MIN_POSITION,
    Math.min(LABEL_MAX_POSITION, raw),
  );
  return Number(clamped.toFixed(4));
}

export function connectionGeometry(
  connection: Connection,
  cards: Card[],
  offsets?: Parameters<typeof endpointPoint>[2],
  resolver?: ConnectionGeometryResolver,
) {
  const { from, to, fromAnchor, toAnchor, elbow, points } = connectionRoute(
    connection,
    cards,
    offsets,
    resolver,
  );
  const d = elbow ? polylinePath(points) : curvePath(points);
  let hitD = d;
  if (fromAnchor || toAnchor) {
    const startTrim = fromAnchor ? ANCHOR_HIT_TRIM : 0;
    const endTrim = toAnchor ? ANCHOR_HIT_TRIM : 0;
    const trimmed = elbow
      ? trimPolyline(points, startTrim, endTrim)
      : trimCubic(points, startTrim, endTrim);
    if (trimmed) hitD = elbow ? polylinePath(trimmed) : curvePath(trimmed);
  }
  const midpoint =
    connection.labelPosition !== undefined
      ? elbow
        ? polylinePointAt(points, connection.labelPosition)
        : cubicPointAtFraction(points, connection.labelPosition)
      : elbow
        ? polylineMidpoint(points)
        : bezierMidpoint(points);
  return {
    from,
    to,
    d,
    hitD,
    midpoint,
    points,
    bounds: routeBounds(points),
  };
}

function segmentIntersectsRect(
  a: Point,
  b: Point,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  const minX = rect.x;
  const maxX = rect.x + rect.width;
  const minY = rect.y;
  const maxY = rect.y + rect.height;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const checks: [number, number][] = [
    [-dx, a.x - minX],
    [dx, maxX - a.x],
    [-dy, a.y - minY],
    [dy, maxY - a.y],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) <= 1e-9) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

export function connectionIntersectsRect(
  connection: Connection,
  cards: Card[],
  rect: { x: number; y: number; width: number; height: number },
  offsets?: Parameters<typeof endpointPoint>[2],
  resolver?: ConnectionGeometryResolver,
): boolean {
  const { elbow, points } = connectionRoute(
    connection,
    cards,
    offsets,
    resolver,
  );
  const polyline = elbow ? points : sampleCubic(points, 32);
  const bounds = routeBounds(polyline);
  if (
    bounds.x > rect.x + rect.width ||
    bounds.x + bounds.width < rect.x ||
    bounds.y > rect.y + rect.height ||
    bounds.y + bounds.height < rect.y
  ) {
    return false;
  }
  if (polyline.length === 1) {
    return segmentIntersectsRect(polyline[0], polyline[0], rect);
  }
  for (let i = 0; i < polyline.length - 1; i++) {
    if (segmentIntersectsRect(polyline[i], polyline[i + 1], rect)) {
      return true;
    }
  }
  return false;
}

export type MixedConnectionStyle = {
  routing: ConnectionRouting | "mixed";
  arrowheads: ConnectionArrowheads | "mixed";
  selectionEffect: ConnectionSelectionEffect | "mixed";
  alwaysFlow: boolean | "mixed";
};

export function summarizeConnectionStyles(
  items: ConnectionStyle[],
  defaults: {
    routing: ConnectionRouting;
    arrowheads: ConnectionArrowheads;
    selectionEffect: ConnectionSelectionEffect;
  } = { routing: "curve", arrowheads: "end", selectionEffect: "highlight" },
): MixedConnectionStyle {
  if (!items.length) {
    return { ...defaults, alwaysFlow: false };
  }
  const routings = new Set(items.map((item) => item.routing ?? defaults.routing));
  const arrows = new Set(
    items.map((item) => item.arrowheads ?? defaults.arrowheads),
  );
  const effects = new Set(
    items.map((item) => item.selectionEffect ?? defaults.selectionEffect),
  );
  const flows = new Set(items.map((item) => !!item.alwaysFlow));
  return {
    routing: routings.size === 1 ? [...routings][0] : "mixed",
    arrowheads: arrows.size === 1 ? [...arrows][0] : "mixed",
    selectionEffect: effects.size === 1 ? [...effects][0] : "mixed",
    alwaysFlow: flows.size === 1 ? [...flows][0] : "mixed",
  };
}

