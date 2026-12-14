import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  connectionGeometry,
  sameEndpoint,
  type Connection,
  type Endpoint,
  type MagneticTarget,
  type Reconnect,
  type Side,
} from "./connections";
import {
  FLOW_LIMITS,
  FLOW_SHAPES,
  FLOW_SIDES,
  createFlowTemplate,
  newFlowNode,
  parseFlowchart,
  serializeFlowchart,
  type FlowchartData,
  type FlowEdge,
  type FlowNode,
  type FlowNodeStyle,
  type FlowPoint,
  type FlowShape,
  type FlowTemplateKind,
} from "./flowchartData";
import {
  drawioDownloadName,
  exportFlowchartDrawio,
  isDrawioContent,
  isDrawioFileName,
  parseDrawioFlowchart,
} from "./flowchartDrawio";
import {
  autoLayoutFlowchart,
  computeDraggedEdgeWaypoints,
  createFlowGeometryResolver,
  fitNodeSizeForLabel,
  flowPort,
  flowToConnection,
  nextNodePlacement,
  oppositeSide,
  prepareEdgeSegmentDrag,
  snapFlowMove,
  type AlignmentGuide,
  type EdgeSegmentDragPlan,
} from "./flowchartGeometry";
import { flowLayout } from "./Flowchart";
import { cardRect, resizeRect } from "./geometry";
import { t as tr } from "./i18n";
import {
  MAX_CANVAS_ZOOM,
  MIN_CANVAS_ZOOM,
  type Board,
  type Card,
  type Rect,
  type View,
} from "./storage";
import { easeOutNonlinear } from "./useAnimatedView";

export type FlowModePhase =
  | "preparing"
  | "entering"
  | "active"
  | "exiting-start"
  | "exiting";

export type FlowchartSession = {
  cardId: string;
  title: string;
  phase: FlowModePhase;
  origin: FlowPoint;
  stageOrigin: FlowPoint;
  previewScale: number;
  exitTransform: {
    dx: number;
    dy: number;
    scale: number;
    originX: number;
    originY: number;
  };
  previousView: View;
};

export type FlowTool = "select" | "hand" | FlowShape;

export type FlowContextMenu = {
  x: number;
  y: number;
  kind: "canvas" | "node" | "connection";
  id?: string;
  world: FlowPoint;
};

export type FlowNotice = {
  text: string;
  tone: "ok" | "error";
};

export type ConnectingState = {
  from: Endpoint;
  point: FlowPoint;
  pointerId?: number;
  reconnect?: Reconnect;
};

type FlowHistoryState = {
  past: FlowchartData[];
  current: FlowchartData;
  future: FlowchartData[];
};

type FlowGesture = {
  kind: "pan" | "move" | "resize" | "select" | "link" | "create" | "edge-drag";
  pointerId: number;
  button?: number;
  x: number;
  y: number;
  view: View;
  moved: boolean;
  startX?: number;
  startY?: number;
  ids?: string[];
  baseIds?: string[];
  movingNodes?: FlowNode[];
  movingBounds?: Rect;
  movingEdgeWaypoints?: Map<string, FlowPoint[]>;
  nodeId?: string;
  bounds?: Rect;
  edge?: string;
  edgeId?: string;
  dragPlan?: EdgeSegmentDragPlan;
  from?: Endpoint;
  reconnect?: Reconnect;
  createShape?: FlowShape;
};

type RightPanGesture = {
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
};

const EMPTY_FLOW: FlowchartData = { version: 1, nodes: [], edges: [] };
const ENTER_DURATION_MS = 400;
const EXIT_DURATION_MS = 360;
const MAX_DRAWIO_BYTES = 5_000_000;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const clampPos = (value: number) =>
  clamp(Math.round(value), -FLOW_LIMITS.position, FLOW_LIMITS.position);

function nodesBounds(nodes: FlowNode[]): Rect {
  const x = Math.min(...nodes.map((n) => n.x));
  const y = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  return { x, y, width: maxX - x, height: maxY - y };
}

function flowNodesToCards(nodes: FlowNode[]): Card[] {
  return nodes.map((node) => ({
    id: node.id,
    kind: "file",
    title: node.label || tr(FLOW_SHAPES[node.shape].name),
    text: node.label,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    color: "#ffffff",
  }));
}

function decisionAutoLabel(
  sourceNode: FlowNode | undefined,
  edges: FlowEdge[],
): string {
  if (!sourceNode || sourceNode.shape !== "decision") return "";
  const outgoing = edges.filter((e) => e.from.node === sourceNode.id);
  const yes = tr("是");
  const no = tr("否");
  if (!outgoing.some((e) => e.label === yes)) return yes;
  if (outgoing.length === 1 && !outgoing.some((e) => e.label === no)) return no;
  return "";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

function viewportRect(surface: RefObject<HTMLDivElement | null>) {
  const r = surface.current?.getBoundingClientRect();
  return {
    left: r?.left ?? 0,
    top: r?.top ?? 0,
    width: r?.width || (typeof window !== "undefined" ? window.innerWidth : 1280),
    height:
      r?.height || (typeof window !== "undefined" ? window.innerHeight : 720),
  };
}

function fitBoundsToView(
  bounds: Rect,
  origin: FlowPoint,
  viewport: { width: number; height: number },
): View {
  const topInset = 84;
  const bottomInset = 108;
  const sideMargin = Math.min(72, viewport.width * 0.1);
  const availW = Math.max(160, viewport.width - sideMargin * 2);
  const availH = Math.max(160, viewport.height - topInset - bottomInset);
  const z = clamp(
    Math.min(
      availW / Math.max(1, bounds.width),
      availH / Math.max(1, bounds.height),
    ),
    MIN_CANVAS_ZOOM,
    1.2,
  );
  const worldCx = origin.x + bounds.x + bounds.width / 2;
  const worldCy = origin.y + bounds.y + bounds.height / 2;
  const screenCx = viewport.width / 2;
  const screenCy = topInset + availH / 2;
  return {
    z,
    x: screenCx - worldCx * z,
    y: screenCy - worldCy * z,
  };
}

export function useFlowchartMode({
  board,
  surface,
  view,
  setView,
  animateToView,
  cancelViewAnimation,
  begin,
  end,
  zoom,
  onSyncCard,
}: {
  board: Board;
  surface: RefObject<HTMLDivElement | null>;
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  animateToView: (
    target: View,
    options: {
      viewport: { width: number; height: number };
      duration?: number;
      easing?: (t: number) => number;
      onComplete?: () => void;
    },
  ) => void;
  cancelViewAnimation: () => void;
  begin: () => void;
  end: () => void;
  zoom: (delta: number | "reset") => void;
  onSyncCard: (cardId: string, text: string) => void;
}) {
  const arrowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [session, setSession] = useState<FlowchartSession | null>(null);
  const [history, setHistory] = useState<FlowHistoryState>({
    past: [],
    current: EMPTY_FLOW,
    future: [],
  });
  const [tool, setTool] = useState<FlowTool>("select");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [selectedEdge, setSelectedEdge] = useState<string | undefined>();
  const [editingNode, setEditingNode] = useState<string | undefined>();
  const [editingEdge, setEditingEdge] = useState<string | undefined>();
  const [menu, setMenu] = useState<FlowContextMenu | null>(null);
  const [drawioMenuOpen, setDrawioMenuOpen] = useState(false);
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [defaultStyle, setDefaultStyle] = useState<FlowNodeStyle>("soft");
  const [notice, setNotice] = useState<FlowNotice | null>(null);
  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const [nearbyTarget, setNearbyTarget] = useState<MagneticTarget | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [guides, setGuides] = useState<AlignmentGuide[]>([]);
  const [exitArmed, setExitArmed] = useState(false);
  const [dragCursor, setDragCursor] = useState(false);
  const [dockGhost, setDockGhost] = useState<{
    shape: FlowShape;
    x: number;
    y: number;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<SVGSVGElement | null>(null);
  const edgeEditorLayerRef = useRef<HTMLDivElement | null>(null);
  const drawioInputRef = useRef<HTMLInputElement | null>(null);

  const latestBoard = useRef(board);
  latestBoard.current = board;
  const latestView = useRef(view);
  latestView.current = view;
  const latestSession = useRef(session);
  latestSession.current = session;
  const latestData = useRef(history.current);
  latestData.current = history.current;
  const onSyncCardRef = useRef(onSyncCard);
  onSyncCardRef.current = onSyncCard;
  const endTxRef = useRef(end);
  endTxRef.current = end;

  const liveSnapshot = useRef<FlowchartData | null>(null);
  const lastSyncedRef = useRef("");
  const gestureRef = useRef<FlowGesture | null>(null);
  const rightPanRef = useRef<RightPanGesture | null>(null);
  const suppressRightContextRef = useRef(false);
  const exitArmedRef = useRef(false);
  const exitArmTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const transitionTimersRef = useRef<number[]>([]);
  const transitionRafsRef = useRef<number[]>([]);
  const txActiveRef = useRef(false);
  const spaceRef = useRef(false);
  const exitingRef = useRef(false);
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  const data = history.current;
  const isActive = session !== null;
  const isInteractive =
    session !== null &&
    session.phase !== "exiting-start" &&
    session.phase !== "exiting";
  const touchTapsEnabled =
    isInteractive && !editingNode && !editingEdge && !menu && !connecting;
  const isHandTool = tool === "hand" || spaceHeld;

  const showNotice = (text: string, tone: "ok" | "error" = "ok") => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice({ text, tone });
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, 2600);
  };

  const clearTransitionTimers = () => {
    for (const id of transitionTimersRef.current) {
      window.clearTimeout(id);
    }
    for (const id of transitionRafsRef.current) {
      cancelAnimationFrame(id);
    }
    transitionTimersRef.current = [];
    transitionRafsRef.current = [];
  };

  const clearExitArm = () => {
    if (exitArmTimerRef.current !== null) {
      window.clearTimeout(exitArmTimerRef.current);
      exitArmTimerRef.current = null;
    }
    exitArmedRef.current = false;
    setExitArmed(false);
  };

  const armExit = () => {
    if (exitArmTimerRef.current !== null) {
      window.clearTimeout(exitArmTimerRef.current);
    }
    exitArmedRef.current = true;
    setExitArmed(true);
    exitArmTimerRef.current = window.setTimeout(() => {
      exitArmTimerRef.current = null;
      exitArmedRef.current = false;
      setExitArmed(false);
    }, 1200);
  };

  useEffect(() => {
    return () => {
      clearTransitionTimers();
      clearExitArm();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (txActiveRef.current) {
        txActiveRef.current = false;
        endTxRef.current();
      }
    };
  }, []);

  // Keep live preview & board storage synchronized inside active transaction.
  useEffect(() => {
    const active = latestSession.current;
    if (!active || liveSnapshot.current) return;
    const serialized = serializeFlowchart(history.current);
    if (serialized !== lastSyncedRef.current) {
      lastSyncedRef.current = serialized;
      onSyncCardRef.current(active.cardId, serialized);
    }
  }, [history]);

  const toFlow = (
    clientX: number,
    clientY: number,
    currentView = latestView.current,
  ): FlowPoint => {
    const vp = viewportRect(surface);
    const origin = latestSession.current?.origin ?? { x: 0, y: 0 };
    return {
      x: (clientX - vp.left - currentView.x) / currentView.z - origin.x,
      y: (clientY - vp.top - currentView.y) / currentView.z - origin.y,
    };
  };

  const nodeMap = useMemo(
    () => new Map(data.nodes.map((node) => [node.id, node])),
    [data.nodes],
  );
  const resolver = useMemo(
    () => createFlowGeometryResolver(nodeMap),
    [nodeMap],
  );
  const syntheticCards = useMemo(
    () => flowNodesToCards(data.nodes),
    [data.nodes],
  );
  const connections = useMemo(
    () =>
      data.edges.flatMap((edge) => {
        const c = flowToConnection(edge, nodeMap);
        return c ? [c] : [];
      }),
    [data.edges, nodeMap],
  );
  const layout = useMemo(() => flowLayout(data), [data]);

  const setFlow = (
    update: (before: FlowchartData) => FlowchartData,
    recordHistory = true,
  ) => {
    setHistory(({ past, current, future }) => {
      const next = update(current);
      if (next === current) return { past, current, future };
      if (!recordHistory) return { past, current: next, future };
      return {
        past: [...past.slice(-59), current],
        current: next,
        future: [],
      };
    });
  };

  const beginLiveEdit = () => {
    if (!liveSnapshot.current) {
      liveSnapshot.current = latestData.current;
    }
  };

  const endLiveEdit = () => {
    const base = liveSnapshot.current;
    liveSnapshot.current = null;
    if (!base) return;
    setHistory(({ past, current, future }) => {
      if (current === base) return { past, current, future };
      return {
        past: [...past.slice(-59), base],
        current,
        future: [],
      };
    });
  };

  const cancelLiveEdit = () => {
    const base = liveSnapshot.current;
    liveSnapshot.current = null;
    if (!base) return;
    setHistory(({ past, future }) => ({
      past,
      current: base,
      future,
    }));
  };

  const stepHistory = (redo: boolean) => {
    liveSnapshot.current = null;
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setMenu(null);
    setHistory(({ past, current, future }) => {
      if (redo && future.length) {
        const next = future[0];
        const ids = new Set(next.nodes.map((n) => n.id));
        const edgeIds = new Set(next.edges.map((e) => e.id));
        setSelection((sel) => sel.filter((id) => ids.has(id)));
        setSelectedEdge((e) => (e && edgeIds.has(e) ? e : undefined));
        return {
          past: [...past, current],
          current: next,
          future: future.slice(1),
        };
      }
      if (!redo && past.length) {
        const next = past[past.length - 1];
        const ids = new Set(next.nodes.map((n) => n.id));
        const edgeIds = new Set(next.edges.map((e) => e.id));
        setSelection((sel) => sel.filter((id) => ids.has(id)));
        setSelectedEdge((e) => (e && edgeIds.has(e) ? e : undefined));
        return {
          past: past.slice(0, -1),
          current: next,
          future: [current, ...future],
        };
      }
      return { past, current, future };
    });
  };

  const fitFlowchart = (targetData: FlowchartData = latestData.current) => {
    const active = latestSession.current;
    if (!active) return;
    const vp = viewportRect(surface);
    if (!vp.width || !vp.height) return;
    const targetLayout = flowLayout(targetData);
    const bounds =
      targetData.nodes.length > 0
        ? targetLayout.bounds
        : { x: 0, y: 0, width: 320, height: 220 };
    cancelViewAnimation();
    setView(
      fitBoundsToView(bounds, active.origin, {
        width: vp.width,
        height: vp.height,
      }),
    );
  };

  const enter = (card: Card) => {
    if (latestSession.current) return;
    clearTransitionTimers();
    cancelViewAnimation();
    clearExitArm();
    exitingRef.current = false;

    const initialData = parseFlowchart(card.text);
    const initialSerialized = serializeFlowchart(initialData);
    const initialLayout = flowLayout(initialData);
    const rect = cardRect(card);
    const hasNodes = initialData.nodes.length > 0;
    const bounds = hasNodes
      ? initialLayout.bounds
      : { x: 0, y: 0, width: rect.width, height: rect.height };
    const boundsCenter = {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    };
    const cardCenter = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
    const origin = {
      x: cardCenter.x - boundsCenter.x,
      y: cardCenter.y - boundsCenter.y,
    };
    const previewScale = hasNodes
      ? clamp(
          Math.min(
            rect.width / Math.max(1, bounds.width + 36),
            rect.height / Math.max(1, bounds.height + 36),
          ),
          0.08,
          2,
        )
      : 1;

    const vp = viewportRect(surface);
    const targetView = fitBoundsToView(bounds, origin, {
      width: vp.width,
      height: vp.height,
    });
    const reduced = prefersReducedMotion();

    begin();
    txActiveRef.current = true;
    liveSnapshot.current = null;
    lastSyncedRef.current = initialSerialized;
    gestureRef.current = null;
    rightPanRef.current = null;
    suppressRightContextRef.current = false;
    spaceRef.current = false;
    setSpaceHeld(false);
    setDragCursor(false);
    setTool("select");
    setSelection([]);
    setSelectedEdge(undefined);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    const firstStyle = initialData.nodes[0]?.style ?? "soft";
    const unifiedStyle =
      initialData.nodes.length > 0 &&
      initialData.nodes.every((n) => (n.style ?? "soft") === firstStyle)
        ? firstStyle
        : "soft";
    setDefaultStyle(unifiedStyle);
    setMenu(null);
    setDrawioMenuOpen(false);
    setStyleMenuOpen(false);
    setNotice(null);
    setConnecting(null);
    setNearbyTarget(null);
    setMarquee(null);
    setGuides([]);
    setHistory({ past: [], current: initialData, future: [] });

    const nextSession: FlowchartSession = {
      cardId: card.id,
      title: card.title || tr("流程图"),
      phase: reduced ? "active" : "preparing",
      origin,
      stageOrigin: boundsCenter,
      previewScale,
      exitTransform: {
        dx: 0,
        dy: 0,
        scale: previewScale,
        originX: boundsCenter.x,
        originY: boundsCenter.y,
      },
      previousView: { ...latestView.current },
    };
    latestSession.current = nextSession;
    setSession(nextSession);

    if (reduced) {
      setView(targetView);
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const r1 = requestAnimationFrame(() => {
      const r2 = requestAnimationFrame(() => {
        setSession((cur) => (cur ? { ...cur, phase: "entering" } : cur));
        animateToView(targetView, {
          viewport: { width: vp.width, height: vp.height },
          duration: ENTER_DURATION_MS,
          easing: easeOutNonlinear,
        });
        const done = window.setTimeout(() => {
          setSession((cur) => (cur ? { ...cur, phase: "active" } : cur));
          surface.current?.focus({ preventScroll: true });
        }, ENTER_DURATION_MS);
        transitionTimersRef.current.push(done);
      });
      transitionRafsRef.current.push(r2);
    });
    transitionRafsRef.current.push(r1);
  };

  const exit = () => {
    const active = latestSession.current;
    if (
      !active ||
      exitingRef.current ||
      active.phase === "exiting-start" ||
      active.phase === "exiting"
    ) {
      return;
    }
    exitingRef.current = true;
    clearTransitionTimers();
    cancelViewAnimation();
    clearExitArm();

    if (liveSnapshot.current) {
      endLiveEdit();
    }
    gestureRef.current = null;
    rightPanRef.current = null;
    suppressRightContextRef.current = false;
    spaceRef.current = false;
    setSpaceHeld(false);
    setDragCursor(false);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setMenu(null);
    setDrawioMenuOpen(false);
    setStyleMenuOpen(false);
    setConnecting(null);
    setNearbyTarget(null);
    setMarquee(null);
    setGuides([]);

    const finalSerialized = serializeFlowchart(latestData.current);
    if (finalSerialized !== lastSyncedRef.current) {
      lastSyncedRef.current = finalSerialized;
      onSyncCardRef.current(active.cardId, finalSerialized);
    }
    if (txActiveRef.current) {
      txActiveRef.current = false;
      endTxRef.current();
    }

    const card = latestBoard.current.cards.find((c) => c.id === active.cardId);
    const reduced = prefersReducedMotion();
    if (!card || reduced) {
      setView(active.previousView);
      latestSession.current = null;
      setSession(null);
      exitingRef.current = false;
      surface.current?.focus({ preventScroll: true });
      return;
    }

    const rect = cardRect(card);
    const cardCenter = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
    const exitData = latestData.current;
    const hasNodes = exitData.nodes.length > 0;
    const exitBounds = hasNodes
      ? flowLayout(exitData).bounds
      : { x: 0, y: 0, width: rect.width, height: rect.height };
    const exitCenter = {
      x: exitBounds.x + exitBounds.width / 2,
      y: exitBounds.y + exitBounds.height / 2,
    };
    const exitScale = hasNodes
      ? clamp(
          Math.min(
            rect.width / Math.max(1, exitBounds.width + 36),
            rect.height / Math.max(1, exitBounds.height + 36),
          ),
          0.08,
          2,
        )
      : 1;
    const exitTransform = {
      dx: cardCenter.x - (active.origin.x + exitCenter.x),
      dy: cardCenter.y - (active.origin.y + exitCenter.y),
      scale: exitScale,
      originX: exitCenter.x,
      originY: exitCenter.y,
    };
    const vp = viewportRect(surface);

    setSession((cur) =>
      cur ? { ...cur, phase: "exiting-start", exitTransform } : cur,
    );

    const r1 = requestAnimationFrame(() => {
      setSession((cur) => (cur ? { ...cur, phase: "exiting" } : cur));
      animateToView(active.previousView, {
        viewport: { width: vp.width, height: vp.height },
        duration: EXIT_DURATION_MS,
        easing: easeOutNonlinear,
      });
      const done = window.setTimeout(() => {
        latestSession.current = null;
        setSession(null);
        exitingRef.current = false;
        surface.current?.focus({ preventScroll: true });
      }, EXIT_DURATION_MS);
      transitionTimersRef.current.push(done);
    });
    transitionRafsRef.current.push(r1);
  };

  const forceClose = () => {
    const active = latestSession.current;
    if (!active) return;
    clearTransitionTimers();
    cancelViewAnimation();
    clearExitArm();
    exitingRef.current = false;
    gestureRef.current = null;
    rightPanRef.current = null;
    liveSnapshot.current = null;
    spaceRef.current = false;
    setSpaceHeld(false);
    setDragCursor(false);
    const finalSerialized = serializeFlowchart(latestData.current);
    if (finalSerialized !== lastSyncedRef.current) {
      lastSyncedRef.current = finalSerialized;
      onSyncCardRef.current(active.cardId, finalSerialized);
    }
    if (txActiveRef.current) {
      txActiveRef.current = false;
      endTxRef.current();
    }
    latestSession.current = null;
    setSession(null);
  };

  // Exit immediately if source card disappears from board (e.g. external delete).
  useEffect(() => {
    if (!session) return;
    if (!board.cards.some((c) => c.id === session.cardId)) {
      forceClose();
    }
  }, [board.cards, session]);

  const selectNode = (nodeId: string, additive = false) => {
    setSelectedEdge(undefined);
    setMenu(null);
    setSelection((cur) => {
      if (!additive) return [nodeId];
      return cur.includes(nodeId)
        ? cur.filter((id) => id !== nodeId)
        : [...cur, nodeId];
    });
  };

  const selectEdge = (edgeId: string) => {
    setSelection([]);
    setMenu(null);
    setSelectedEdge(edgeId);
  };

  const updateNode = (
    nodeId: string,
    patch: Partial<FlowNode>,
    recordHistory = true,
  ) => {
    if ("style" in patch) {
      setDefaultStyle(patch.style ?? "soft");
    }
    setFlow(
      (before) => ({
        ...before,
        nodes: before.nodes.map((node) => {
          if (node.id !== nodeId) return node;
          const nextShape = patch.shape ?? node.shape;
          if (patch.shape && patch.shape !== node.shape && !patch.width) {
            const fit = fitNodeSizeForLabel(
              {
                ...node,
                shape: nextShape,
                width: FLOW_SHAPES[nextShape].width,
                height: FLOW_SHAPES[nextShape].height,
              },
              node.label,
            );
            return {
              ...node,
              ...patch,
              width: Math.max(node.width, fit.width),
              height: Math.max(node.height, fit.height),
            };
          }
          return { ...node, ...patch };
        }),
      }),
      recordHistory,
    );
  };

  const applyStyleToAll = (style: FlowNodeStyle) => {
    setDefaultStyle(style);
    setStyleMenuOpen(false);
    setFlow((before) => {
      const nextVal = style === "soft" ? undefined : style;
      if (!before.nodes.some((n) => n.style !== nextVal)) return before;
      return {
        ...before,
        nodes: before.nodes.map((n) => ({ ...n, style: nextVal })),
      };
    });
  };

  const applyStyleToNodes = (ids: string[], style: FlowNodeStyle) => {
    setDefaultStyle(style);
    setFlow((before) => {
      const idSet = new Set(ids);
      const nextVal = style === "soft" ? undefined : style;
      if (!before.nodes.some((n) => idSet.has(n.id) && n.style !== nextVal)) {
        return before;
      }
      return {
        ...before,
        nodes: before.nodes.map((n) =>
          idSet.has(n.id) ? { ...n, style: nextVal } : n,
        ),
      };
    });
  };

  const updateEdge = (
    edgeId: string,
    patch: Partial<FlowEdge>,
    recordHistory = true,
  ) => {
    setFlow(
      (before) => ({
        ...before,
        edges: before.edges.map((edge) => {
          if (edge.id !== edgeId) return edge;
          const resetWaypoints =
            "routing" in patch &&
            !("waypoints" in patch) &&
            patch.routing !== edge.routing;
          return {
            ...edge,
            ...patch,
            ...(resetWaypoints ? { waypoints: undefined } : {}),
          };
        }),
      }),
      recordHistory,
    );
  };

  const reverseEdge = (edgeId: string) => {
    setFlow((before) => ({
      ...before,
      edges: before.edges.map((edge) =>
        edge.id === edgeId
          ? {
              ...edge,
              from: edge.to,
              to: edge.from,
              labelPosition:
                edge.labelPosition !== undefined
                  ? Number((1 - edge.labelPosition).toFixed(4))
                  : undefined,
              waypoints: edge.waypoints?.length
                ? [...edge.waypoints].reverse()
                : undefined,
            }
          : edge,
      ),
    }));
  };

  const commitNodeLabel = (
    nodeId: string,
    rawLabel: string,
    restoreFocus: boolean,
  ) => {
    const trimmed = rawLabel
      .replace(/\r\n?/g, "\n")
      .slice(0, FLOW_LIMITS.label)
      .trimEnd();
    setEditingNode((cur) => (cur === nodeId ? undefined : cur));
    setFlow((before) => {
      const target = before.nodes.find((n) => n.id === nodeId);
      if (!target || target.label === trimmed) return before;
      const sized = fitNodeSizeForLabel(target, trimmed);
      return {
        ...before,
        nodes: before.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                label: trimmed,
                width: Math.max(node.width, sized.width),
                height: Math.max(node.height, sized.height),
              }
            : node,
        ),
      };
    });
    if (restoreFocus) {
      requestAnimationFrame(() => {
        stageRef.current
          ?.querySelector<HTMLElement>(`[data-flow-node="${nodeId}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  };

  const cancelEditNode = () => {
    const nodeId = editingNode;
    setEditingNode(undefined);
    if (nodeId) {
      requestAnimationFrame(() => {
        stageRef.current
          ?.querySelector<HTMLElement>(`[data-flow-node="${nodeId}"]`)
          ?.focus({ preventScroll: true });
      });
    }
  };

  const createNodeAt = (
    shape: FlowShape,
    centerPoint: FlowPoint,
    startEditing = true,
  ) => {
    if (latestData.current.nodes.length >= FLOW_LIMITS.nodes) {
      showNotice(tr("节点数量已达上限"), "error");
      return undefined;
    }
    const base = FLOW_SHAPES[shape];
    const node = newFlowNode(
      shape,
      {
        x: clampPos(centerPoint.x - base.width / 2),
        y: clampPos(centerPoint.y - base.height / 2),
      },
      tr(base.name),
    );
    if (defaultStyle !== "soft") {
      node.style = defaultStyle;
    }
    setFlow((before) => {
      if (before.nodes.length >= FLOW_LIMITS.nodes) return before;
      return { ...before, nodes: [...before.nodes, node] };
    });
    setSelection([node.id]);
    setSelectedEdge(undefined);
    setMenu(null);
    if (startEditing) {
      setEditingNode(node.id);
    }
    return node;
  };

  const duplicateNodes = (ids: string[]) => {
    const picked = latestData.current.nodes.filter((n) => ids.includes(n.id));
    if (!picked.length) return;
    const nextIds: string[] = [];
    const idMap = new Map<string, string>();
    const clones: FlowNode[] = [];
    for (const src of picked) {
      if (latestData.current.nodes.length + clones.length >= FLOW_LIMITS.nodes)
        break;
      const copyId = crypto.randomUUID();
      idMap.set(src.id, copyId);
      nextIds.push(copyId);
      clones.push({
        ...src,
        id: copyId,
        x: clampPos(src.x + 28),
        y: clampPos(src.y + 28),
      });
    }
    if (!clones.length) return;
    const edgeClones: FlowEdge[] = latestData.current.edges
      .filter((e) => idMap.has(e.from.node) && idMap.has(e.to.node))
      .map((e) => ({
        ...e,
        id: crypto.randomUUID(),
        from: { ...e.from, node: idMap.get(e.from.node)! },
        to: { ...e.to, node: idMap.get(e.to.node)! },
        ...(e.waypoints?.length
          ? {
              waypoints: e.waypoints.map((p) => ({
                x: clampPos(p.x + 28),
                y: clampPos(p.y + 28),
              })),
            }
          : {}),
      }));
    setFlow((before) => ({
      ...before,
      nodes: [...before.nodes, ...clones].slice(0, FLOW_LIMITS.nodes),
      edges: [...before.edges, ...edgeClones].slice(0, FLOW_LIMITS.edges),
    }));
    setSelection(nextIds);
    setSelectedEdge(undefined);
  };

  const deleteNodes = (ids: string[]) => {
    if (!ids.length) return;
    const dead = new Set(ids);
    setEditingNode((cur) => (cur && dead.has(cur) ? undefined : cur));
    setSelection((cur) => cur.filter((id) => !dead.has(id)));
    setMenu(null);
    setFlow((before) => ({
      ...before,
      nodes: before.nodes.filter((n) => !dead.has(n.id)),
      edges: before.edges.filter(
        (e) => !dead.has(e.from.node) && !dead.has(e.to.node),
      ),
    }));
  };

  const deleteEdge = (edgeId: string) => {
    setEditingEdge((cur) => (cur === edgeId ? undefined : cur));
    setSelectedEdge((cur) => (cur === edgeId ? undefined : cur));
    setMenu(null);
    setFlow((before) => ({
      ...before,
      edges: before.edges.filter((e) => e.id !== edgeId),
    }));
  };

  const insertConnectedNode = (
    sourceId: string,
    side: Side,
    shape: FlowShape = "process",
  ) => {
    const before = latestData.current;
    const source = before.nodes.find((n) => n.id === sourceId);
    if (!source) return;
    if (
      before.nodes.length >= FLOW_LIMITS.nodes ||
      before.edges.length >= FLOW_LIMITS.edges
    ) {
      showNotice(tr("数量已达上限"), "error");
      return;
    }
    const pos = nextNodePlacement(source, side, shape, before.nodes);
    const created = newFlowNode(shape, pos, tr(FLOW_SHAPES[shape].name));
    const inherited =
      source.style ?? (defaultStyle !== "soft" ? defaultStyle : undefined);
    if (inherited) created.style = inherited;
    const edge: FlowEdge = {
      id: crypto.randomUUID(),
      from: { node: source.id, side },
      to: { node: created.id, side: oppositeSide(side) },
      label: decisionAutoLabel(source, before.edges),
    };
    setFlow((cur) => ({
      ...cur,
      nodes: [...cur.nodes, created],
      edges: [...cur.edges, edge],
    }));
    setSelection([created.id]);
    setSelectedEdge(undefined);
    setEditingNode(created.id);
  };

  const connectPorts = (
    fixed: Endpoint,
    target: Endpoint,
    reconnect?: Reconnect,
  ) => {
    const from = reconnect?.end === "from" ? target : fixed;
    const to = reconnect?.end === "from" ? fixed : target;
    if (from.card === to.card) return;
    const current = latestData.current;
    if (reconnect) {
      const dup = current.edges.some(
        (e) =>
          e.id !== reconnect.id &&
          sameEndpoint({ card: e.from.node, side: e.from.side ?? "s" }, from) &&
          sameEndpoint({ card: e.to.node, side: e.to.side ?? "n" }, to),
      );
      if (dup) return;
      setFlow((before) => ({
        ...before,
        edges: before.edges.map((e) =>
          e.id === reconnect.id
            ? {
                ...e,
                from: { node: from.card, side: from.side },
                to: { node: to.card, side: to.side },
                waypoints: undefined,
              }
            : e,
        ),
      }));
      return;
    }
    if (current.edges.length >= FLOW_LIMITS.edges) return;
    const dup = current.edges.some(
      (e) =>
        e.from.node === from.card &&
        (e.from.side ?? "s") === from.side &&
        e.to.node === to.card &&
        (e.to.side ?? "n") === to.side,
    );
    if (dup) return;
    const sourceNode = current.nodes.find((n) => n.id === from.card);
    const edge: FlowEdge = {
      id: crypto.randomUUID(),
      from: { node: from.card, side: from.side },
      to: { node: to.card, side: to.side },
      label: decisionAutoLabel(sourceNode, current.edges),
    };
    setFlow((before) => {
      if (before.edges.length >= FLOW_LIMITS.edges) return before;
      return { ...before, edges: [...before.edges, edge] };
    });
    setSelection([]);
    setSelectedEdge(edge.id);
  };

  const alignSelection = (
    axis: "left" | "centerX" | "right" | "top" | "centerY" | "bottom",
  ) => {
    if (selection.length < 2) return;
    const picked = latestData.current.nodes.filter((n) =>
      selection.includes(n.id),
    );
    if (picked.length < 2) return;
    const b = nodesBounds(picked);
    const idSet = new Set(picked.map((n) => n.id));
    setFlow((before) => ({
      ...before,
      nodes: before.nodes.map((node) => {
        if (!idSet.has(node.id)) return node;
        switch (axis) {
          case "left":
            return { ...node, x: clampPos(b.x) };
          case "centerX":
            return {
              ...node,
              x: clampPos(b.x + (b.width - node.width) / 2),
            };
          case "right":
            return { ...node, x: clampPos(b.x + b.width - node.width) };
          case "top":
            return { ...node, y: clampPos(b.y) };
          case "centerY":
            return {
              ...node,
              y: clampPos(b.y + (b.height - node.height) / 2),
            };
          case "bottom":
            return { ...node, y: clampPos(b.y + b.height - node.height) };
        }
      }),
    }));
  };

  const computeNearbyTarget = (
    fromCardId: string,
    point: FlowPoint,
    thresholdInWorld = 40 / Math.max(0.35, latestView.current.z),
  ): MagneticTarget | null => {
    let best: MagneticTarget | null = null;
    let bestDist = thresholdInWorld;
    for (const node of latestData.current.nodes) {
      if (node.id === fromCardId) continue;
      for (const side of FLOW_SIDES) {
        const port = flowPort(node, side);
        const dx = point.x - port.x;
        const dy = point.y - port.y;
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          const strength = clamp(1 - dist / thresholdInWorld, 0, 1);
          const pullMax = 8;
          const pullX = dist > 0.5 ? (dx / dist) * pullMax * strength : 0;
          const pullY = dist > 0.5 ? (dy / dist) * pullMax * strength : 0;
          best = {
            card: node.id,
            side,
            pullX: Number(pullX.toFixed(2)),
            pullY: Number(pullY.toFixed(2)),
            strength,
          };
        }
      }
    }
    return best;
  };

  const portPointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
    endpoint: Endpoint,
  ) => {
    if (!isInteractive || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    clearExitArm();
    setMenu(null);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    const pt = toFlow(e.clientX, e.clientY);
    gestureRef.current = {
      kind: "link",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: latestView.current,
      moved: false,
      from: endpoint,
    };
    setConnecting({ from: endpoint, point: pt, pointerId: e.pointerId });
    setNearbyTarget(null);
  };

  const startReconnect = (
    e: ReactPointerEvent,
    edgeId: string,
    endName: "from" | "to",
  ) => {
    if (!isInteractive || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const edge = latestData.current.edges.find((item) => item.id === edgeId);
    if (!edge) return;
    const conn = flowToConnection(edge, nodeMap);
    if (!conn) return;
    const fixed = endName === "from" ? conn.to : conn.from;
    const pt = toFlow(e.clientX, e.clientY);
    const reconnect: Reconnect = { id: edgeId, end: endName };
    gestureRef.current = {
      kind: "link",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: latestView.current,
      moved: false,
      from: fixed,
      reconnect,
    };
    setConnecting({
      from: fixed,
      point: pt,
      pointerId: e.pointerId,
      reconnect,
    });
    setNearbyTarget(null);
  };

  const keyboardConnect = (endpoint: Endpoint) => {
    if (!isInteractive) return;
    const cur = connecting;
    if (!cur) {
      const sourceNode = nodeMap.get(endpoint.card);
      const pt = sourceNode
        ? flowPort(sourceNode, endpoint.side)
        : { x: 0, y: 0 };
      setConnecting({ from: endpoint, point: pt });
      showNotice(tr("请选择另一个节点端口以连接，或点击端口旁快速延伸"), "ok");
      return;
    }
    if (cur.from.card === endpoint.card) {
      insertConnectedNode(endpoint.card, endpoint.side);
      setConnecting(null);
      setNearbyTarget(null);
      return;
    }
    connectPorts(cur.from, endpoint, cur.reconnect);
    setConnecting(null);
    setNearbyTarget(null);
  };

  const keyboardReconnect = (edgeId: string, endName: "from" | "to") => {
    if (!isInteractive) return;
    const edge = latestData.current.edges.find((item) => item.id === edgeId);
    if (!edge) return;
    const conn = flowToConnection(edge, nodeMap);
    if (!conn) return;
    const fixed = endName === "from" ? conn.to : conn.from;
    const moving = endName === "from" ? conn.from : conn.to;
    const targetNode = nodeMap.get(moving.card);
    setConnecting({
      from: fixed,
      point: targetNode ? flowPort(targetNode, moving.side) : { x: 0, y: 0 },
      reconnect: { id: edgeId, end: endName },
    });
  };

  const startEdgeDrag = (
    e: ReactPointerEvent,
    edgeId: string,
  ) => {
    if (!isInteractive || e.button !== 0 || isHandTool || e.ctrlKey || e.metaKey) {
      return;
    }
    clearExitArm();
    setMenu(null);
    setDrawioMenuOpen(false);
    setStyleMenuOpen(false);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    const edge = latestData.current.edges.find((item) => item.id === edgeId);
    const conn = edge ? flowToConnection(edge, nodeMap) : null;
    if (!edge || !conn) return;
    const geom = connectionGeometry(conn, syntheticCards, undefined, resolver);
    const curveMidpoint =
      edge.routing === "curve"
        ? edge.waypoints?.length
          ? edge.waypoints[0]
          : connectionGeometry(
              { ...conn, labelPosition: undefined },
              syntheticCards,
              undefined,
              resolver,
            ).midpoint
        : undefined;
    const dragPlan = prepareEdgeSegmentDrag(
      geom.points,
      edge.routing ?? "elbow",
      toFlow(e.clientX, e.clientY),
      curveMidpoint,
    );
    if (!dragPlan) return;
    gestureRef.current = {
      kind: "edge-drag",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: latestView.current,
      moved: false,
      edgeId,
      dragPlan,
    };
    beginLiveEdit();
  };

  const nodePointerDown = (
    e: ReactPointerEvent<HTMLElement>,
    nodeId: string,
  ) => {
    if (!isInteractive) return;
    clearExitArm();
    if (e.button === 2) {
      e.stopPropagation();
      rightPanRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        moved: false,
      };
      gestureRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        button: 2,
        x: e.clientX,
        y: e.clientY,
        view: latestView.current,
        moved: false,
      };
      return;
    }
    if (e.button !== 0) return;

    if (connecting) {
      e.stopPropagation();
      const pt = toFlow(e.clientX, e.clientY);
      const targetNode = nodeMap.get(nodeId);
      if (targetNode && connecting.from.card !== nodeId) {
        let bestSide: Side = "n";
        let bestDist = Infinity;
        for (const side of FLOW_SIDES) {
          const d = Math.hypot(
            pt.x - flowPort(targetNode, side).x,
            pt.y - flowPort(targetNode, side).y,
          );
          if (d < bestDist) {
            bestDist = d;
            bestSide = side;
          }
        }
        connectPorts(
          connecting.from,
          { card: nodeId, side: bestSide },
          connecting.reconnect,
        );
      }
      setConnecting(null);
      setNearbyTarget(null);
      return;
    }

    if (isHandTool || e.ctrlKey || e.metaKey) {
      e.stopPropagation();
      gestureRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        button: e.button,
        x: e.clientX,
        y: e.clientY,
        view: latestView.current,
        moved: false,
      };
      setDragCursor(true);
      return;
    }

    e.stopPropagation();
    if (editingNode === nodeId) return;
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setMenu(null);

    const additive = e.shiftKey;
    const nextSel = additive
      ? selection.includes(nodeId)
        ? selection
        : [...selection, nodeId]
      : selection.includes(nodeId)
        ? selection
        : [nodeId];
    setSelection(nextSel);
    setSelectedEdge(undefined);

    const movingNodes = latestData.current.nodes.filter((n) =>
      nextSel.includes(n.id),
    );
    if (!movingNodes.length) return;
    const movingIdSet = new Set(nextSel);
    const movingEdgeWaypoints = new Map<string, FlowPoint[]>();
    for (const edge of latestData.current.edges) {
      if (
        edge.waypoints?.length &&
        movingIdSet.has(edge.from.node) &&
        movingIdSet.has(edge.to.node)
      ) {
        movingEdgeWaypoints.set(
          edge.id,
          edge.waypoints.map((p) => ({ ...p })),
        );
      }
    }
    gestureRef.current = {
      kind: "move",
      pointerId: e.pointerId,
      button: 0,
      x: e.clientX,
      y: e.clientY,
      view: latestView.current,
      moved: false,
      ids: nextSel,
      movingNodes,
      movingBounds: nodesBounds(movingNodes),
      ...(movingEdgeWaypoints.size ? { movingEdgeWaypoints } : {}),
    };
    beginLiveEdit();
  };

  const resizePointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    node: FlowNode,
    edge: string,
  ) => {
    if (!isInteractive || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    clearExitArm();
    setMenu(null);
    setSelection([node.id]);
    setSelectedEdge(undefined);
    gestureRef.current = {
      kind: "resize",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      view: latestView.current,
      moved: false,
      nodeId: node.id,
      edge,
      bounds: { x: node.x, y: node.y, width: node.width, height: node.height },
    };
    beginLiveEdit();
  };

  const pointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    clearExitArm();
    setDrawioMenuOpen(false);
    setStyleMenuOpen(false);
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        ".floating-top, .bottom-tools, .zoom-controls, .flow-menu, .flow-node-toolbar, .flow-edge-toolbar, .flow-empty-state, .flow-edge-label-editor, .connection-label-editor",
      )
    ) {
      return;
    }

    if (connecting) {
      setConnecting(null);
      setNearbyTarget(null);
    }

    const modifierPan =
      e.button === 2 || (e.button === 0 && (e.ctrlKey || e.metaKey));
    if (e.button === 1 || modifierPan || (e.button === 0 && isHandTool)) {
      if (e.button === 2) {
        rightPanRef.current = {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved: false,
        };
      }
      e.preventDefault();
      gestureRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        button: e.button,
        x: e.clientX,
        y: e.clientY,
        view: latestView.current,
        moved: false,
      };
      if (e.button !== 2) setDragCursor(true);
      return;
    }

    if (e.button !== 0) return;

    setMenu(null);
    setEditingNode(undefined);
    setEditingEdge(undefined);

    const pt = toFlow(e.clientX, e.clientY);
    if (tool !== "select" && tool !== "hand") {
      gestureRef.current = {
        kind: "create",
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: pt.x,
        startY: pt.y,
        view: latestView.current,
        moved: false,
        createShape: tool,
      };
      return;
    }

    const baseIds = e.shiftKey ? selection : [];
    if (!e.shiftKey) {
      setSelection([]);
      setSelectedEdge(undefined);
    }
    gestureRef.current = {
      kind: "select",
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: pt.x,
      startY: pt.y,
      view: latestView.current,
      moved: false,
      baseIds,
    };
    setMarquee(null);
  };

  const captureActiveSurface = (pointerId: number) => {
    try {
      if (!surface.current?.hasPointerCapture?.(pointerId)) {
        surface.current?.setPointerCapture?.(pointerId);
      }
    } catch {}
  };

  const pointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    if (g.kind === "pan") {
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) > 4) {
        g.moved = true;
        captureActiveSurface(e.pointerId);
        if (g.button === 2 && rightPanRef.current?.pointerId === e.pointerId) {
          rightPanRef.current.moved = true;
        }
        setMenu(null);
        setDragCursor(true);
      }
      if (g.moved) {
        setView({
          z: g.view.z,
          x: g.view.x + dx,
          y: g.view.y + dy,
        });
      }
      return;
    }

    if (g.kind === "move" && g.movingNodes && g.movingBounds) {
      const dxScreen = e.clientX - g.x;
      const dyScreen = e.clientY - g.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < 3) return;
      if (!g.moved) captureActiveSurface(e.pointerId);
      g.moved = true;
      const rawDx = dxScreen / g.view.z;
      const rawDy = dyScreen / g.view.z;
      const movedSet = new Set(g.ids ?? []);
      const others = latestData.current.nodes.filter(
        (n) => !movedSet.has(n.id),
      );
      const snapped = e.altKey
        ? { dx: Math.round(rawDx), dy: Math.round(rawDy), guides: [] }
        : snapFlowMove(
            g.movingBounds,
            others,
            rawDx,
            rawDy,
            6 / Math.max(0.5, g.view.z),
          );
      setGuides(snapped.guides);
      const originById = new Map(g.movingNodes.map((n) => [n.id, n]));
      setFlow(
        (before) => ({
          ...before,
          nodes: before.nodes.map((node) => {
            const orig = originById.get(node.id);
            if (!orig) return node;
            return {
              ...node,
              x: clampPos(orig.x + snapped.dx),
              y: clampPos(orig.y + snapped.dy),
            };
          }),
          ...(g.movingEdgeWaypoints?.size
            ? {
                edges: before.edges.map((edge) => {
                  const origWaypoints = g.movingEdgeWaypoints!.get(edge.id);
                  if (!origWaypoints) return edge;
                  return {
                    ...edge,
                    waypoints: origWaypoints.map((pt) => ({
                      x: clampPos(pt.x + snapped.dx),
                      y: clampPos(pt.y + snapped.dy),
                    })),
                  };
                }),
              }
            : {}),
        }),
        false,
      );
      return;
    }

    if (g.kind === "resize" && g.nodeId && g.bounds && g.edge) {
      const dxScreen = e.clientX - g.x;
      const dyScreen = e.clientY - g.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < 2) return;
      if (!g.moved) captureActiveSurface(e.pointerId);
      g.moved = true;
      const dx = dxScreen / g.view.z;
      const dy = dyScreen / g.view.z;
      const nextRect = resizeRect(
        g.bounds,
        g.edge,
        dx,
        dy,
        e.shiftKey,
        88,
        40,
        720,
      );
      setFlow(
        (before) => ({
          ...before,
          nodes: before.nodes.map((node) =>
            node.id === g.nodeId
              ? {
                  ...node,
                  x: clampPos(nextRect.x),
                  y: clampPos(nextRect.y),
                  width: Math.round(nextRect.width),
                  height: Math.round(nextRect.height),
                }
              : node,
          ),
        }),
        false,
      );
      return;
    }

    if (g.kind === "link" && g.from) {
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 4) {
        g.moved = true;
        captureActiveSurface(e.pointerId);
      }
      const pt = toFlow(e.clientX, e.clientY, g.view);
      const target = computeNearbyTarget(g.from.card, pt);
      setNearbyTarget(target);
      setConnecting({
        from: g.from,
        point: pt,
        pointerId: e.pointerId,
        reconnect: g.reconnect,
      });
      return;
    }

    if (
      g.kind === "select" &&
      g.startX !== undefined &&
      g.startY !== undefined
    ) {
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return;
      if (!g.moved) captureActiveSurface(e.pointerId);
      g.moved = true;
      const cur = toFlow(e.clientX, e.clientY, g.view);
      const box: Rect = {
        x: Math.min(g.startX, cur.x),
        y: Math.min(g.startY, cur.y),
        width: Math.abs(cur.x - g.startX),
        height: Math.abs(cur.y - g.startY),
      };
      setMarquee(box);
      const inside = latestData.current.nodes
        .filter(
          (n) =>
            n.x < box.x + box.width &&
            n.x + n.width > box.x &&
            n.y < box.y + box.height &&
            n.y + n.height > box.y,
        )
        .map((n) => n.id);
      const base = g.baseIds ?? [];
      setSelection(Array.from(new Set([...base, ...inside])));
      return;
    }

    if (g.kind === "edge-drag" && g.edgeId && g.dragPlan) {
      const dxScreen = e.clientX - g.x;
      const dyScreen = e.clientY - g.y;
      if (!g.moved && Math.hypot(dxScreen, dyScreen) < 3) return;
      if (!g.moved) {
        captureActiveSurface(e.pointerId);
        g.moved = true;
        setDragCursor(true);
      }
      const nextWaypoints = computeDraggedEdgeWaypoints(g.dragPlan, {
        x: dxScreen / g.view.z,
        y: dyScreen / g.view.z,
      });
      setFlow(
        (before) => ({
          ...before,
          edges: before.edges.map((edge) =>
            edge.id === g.edgeId ? { ...edge, waypoints: nextWaypoints } : edge,
          ),
        }),
        false,
      );
      return;
    }
  };

  const pointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    setDragCursor(false);

    if (surface.current?.hasPointerCapture?.(e.pointerId)) {
      try {
        surface.current.releasePointerCapture(e.pointerId);
      } catch {}
    }

    if (g.kind === "pan") {
      if (g.button === 2 && rightPanRef.current?.pointerId === e.pointerId) {
        if (rightPanRef.current.moved) {
          suppressRightContextRef.current = true;
        }
        rightPanRef.current = null;
      }
      return;
    }

    if (g.kind === "move" || g.kind === "resize" || g.kind === "edge-drag") {
      setGuides([]);
      if (g.moved) endLiveEdit();
      else cancelLiveEdit();
      return;
    }

    if (g.kind === "select") {
      setMarquee(null);
      return;
    }

    if (g.kind === "create" && g.createShape) {
      const pt = toFlow(e.clientX, e.clientY, g.view);
      createNodeAt(g.createShape, pt, true);
      setTool("select");
      return;
    }

    if (g.kind === "link" && g.from) {
      const pt = toFlow(e.clientX, e.clientY, g.view);
      const target = computeNearbyTarget(g.from.card, pt);
      if (target) {
        connectPorts(
          g.from,
          { card: target.card, side: target.side },
          g.reconnect,
        );
      } else if (!g.moved && !g.reconnect) {
        insertConnectedNode(g.from.card, g.from.side);
      }
      setConnecting(null);
      setNearbyTarget(null);
    }
  };

  const getRightPanGesture = () =>
    gestureRef.current?.kind === "pan" && gestureRef.current.button === 2
      ? rightPanRef.current
      : null;

  const syncRightPanView = (next: View, clientX: number, clientY: number) => {
    const g = gestureRef.current;
    if (g && g.kind === "pan" && g.button === 2) {
      g.view = next;
      g.x = clientX;
      g.y = clientY;
      g.moved = true;
    }
    if (rightPanRef.current) {
      rightPanRef.current.moved = true;
    }
  };

  const cancelGesture = () => {
    gestureRef.current = null;
    rightPanRef.current = null;
    setDragCursor(false);
    setConnecting(null);
    setNearbyTarget(null);
    setMarquee(null);
    setGuides([]);
    cancelLiveEdit();
  };

  const consumeRightPanMenu = () => {
    if (!suppressRightContextRef.current) return false;
    suppressRightContextRef.current = false;
    return true;
  };

  const contextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    if (consumeRightPanMenu()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest(".floating-top, .bottom-tools, .zoom-controls")) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const pt = toFlow(e.clientX, e.clientY);
    const connEl = targetEl?.closest<HTMLElement>("[data-connection-id]");
    const connId = connEl?.dataset.connectionId;
    if (
      connId &&
      latestData.current.edges.some((edge) => edge.id === connId)
    ) {
      openEdgeMenu(connId, { x: e.clientX, y: e.clientY });
      return;
    }
    const nodeEl = targetEl?.closest<HTMLElement>("[data-flow-node]");
    if (nodeEl) {
      const id = nodeEl.dataset.flowNode;
      if (id && nodeMap.has(id)) {
        if (!selection.includes(id)) selectNode(id);
        setMenu({ x: e.clientX, y: e.clientY, kind: "node", id, world: pt });
        return;
      }
    }
    setMenu({ x: e.clientX, y: e.clientY, kind: "canvas", world: pt });
  };

  const openNodeMenu = (nodeId: string, point: { x: number; y: number }) => {
    if (!isInteractive) return;
    if (!selection.includes(nodeId)) selectNode(nodeId);
    setMenu({
      x: point.x,
      y: point.y,
      kind: "node",
      id: nodeId,
      world: toFlow(point.x, point.y),
    });
  };

  const openEdgeMenu = (edgeId: string, point: { x: number; y: number }) => {
    if (!isInteractive) return;
    selectEdge(edgeId);
    setMenu({
      x: point.x,
      y: point.y,
      kind: "connection",
      id: edgeId,
      world: toFlow(point.x, point.y),
    });
  };

  const canvasDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        "[data-flow-node], .connection-hit, .connection-label, .floating-top, .bottom-tools, .zoom-controls, .flow-menu, .flow-empty-state",
      )
    ) {
      return;
    }
    const shape =
      tool !== "select" && tool !== "hand" ? tool : ("process" as FlowShape);
    createNodeAt(shape, toFlow(e.clientX, e.clientY), true);
  };

  const autoLayout = (direction: "TB" | "LR") => {
    const next = autoLayoutFlowchart(latestData.current, direction);
    setFlow(() => next);
    setSelection([]);
    setSelectedEdge(undefined);
    fitFlowchart(next);
  };

  const applyTemplate = (kind: FlowTemplateKind) => {
    const next = createFlowTemplate(kind, tr);
    setFlow(() => next);
    setSelection([]);
    setSelectedEdge(undefined);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setMenu(null);
    setDrawioMenuOpen(false);
    fitFlowchart(next);
  };

  const exportDrawio = () => {
    const active = latestSession.current;
    if (!active) return;
    try {
      const xml = exportFlowchartDrawio(latestData.current, active.title);
      const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = drawioDownloadName(active.title);
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDrawioMenuOpen(false);
      showNotice(tr("已导出 .drawio 文件"), "ok");
    } catch {
      showNotice(tr("导出失败"), "error");
    }
  };

  const importDrawioFile = async (file: File) => {
    if (file.size > MAX_DRAWIO_BYTES) {
      showNotice(tr("文件过大，无法导入"), "error");
      return;
    }
    try {
      const text = await file.text();
      if (!isDrawioFileName(file.name) && !isDrawioContent(text)) {
        showNotice(tr("不是有效的 draw.io 流程图文件"), "error");
        return;
      }
      const parsed = parseDrawioFlowchart(text);
      setFlow(() => parsed);
      setSelection([]);
      setSelectedEdge(undefined);
      setEditingNode(undefined);
      setEditingEdge(undefined);
      setMenu(null);
      setDrawioMenuOpen(false);
      fitFlowchart(parsed);
      showNotice(tr("已导入 .drawio 文件"), "ok");
    } catch {
      showNotice(tr("无法解析 draw.io 文件"), "error");
    }
  };

  const dragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const dropFile = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!isInteractive) return;
    const files = Array.from(e.dataTransfer.files || []);
    const drawioFile = files.find((f) => isDrawioFileName(f.name));
    if (drawioFile) {
      e.preventDefault();
      e.stopPropagation();
      void importDrawioFile(drawioFile);
    }
  };

  // Global keyboard shortcuts while in Flowchart Mode.
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (!isInteractive) return;
    if (e.isComposing) return;
    const target = e.target as HTMLElement | null;
    const inInput = !!target?.closest(
      "input, textarea, select, [contenteditable='true']",
    );

    if (e.key === " " && !inInput) {
      if (!e.repeat) {
        spaceRef.current = true;
        setSpaceHeld(true);
      }
      e.preventDefault();
      return;
    }

    if (e.key === "Escape") {
      if (inInput) return;
      e.preventDefault();
      e.stopPropagation();
      if (drawioMenuOpen || styleMenuOpen) {
        setDrawioMenuOpen(false);
        setStyleMenuOpen(false);
        return;
      }
      if (menu) {
        setMenu(null);
        return;
      }
      if (connecting) {
        setConnecting(null);
        setNearbyTarget(null);
        return;
      }
      if (tool !== "select") {
        setTool("select");
        return;
      }
      if (selection.length || selectedEdge) {
        setSelection([]);
        setSelectedEdge(undefined);
        return;
      }
      if (exitArmedRef.current) {
        exit();
        return;
      }
      armExit();
      return;
    }

    clearExitArm();
    if (inInput) return;

    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      const low = e.key.toLowerCase();
      if (low === "z") {
        e.preventDefault();
        stepHistory(e.shiftKey);
        return;
      }
      if (low === "y") {
        e.preventDefault();
        stepHistory(true);
        return;
      }
      if (low === "d" && selection.length) {
        e.preventDefault();
        duplicateNodes(selection);
        return;
      }
      if (low === "a") {
        e.preventDefault();
        setSelection(latestData.current.nodes.map((n) => n.id));
        setSelectedEdge(undefined);
        return;
      }
    }

    if (mod || e.altKey) return;

    if (e.key === "Delete" || e.key === "Backspace") {
      if (selection.length) {
        e.preventDefault();
        deleteNodes(selection);
      } else if (selectedEdge) {
        e.preventDefault();
        deleteEdge(selectedEdge);
      }
      return;
    }

    if (e.key === "F2") {
      if (selectedEdge) {
        e.preventDefault();
        setEditingEdge(selectedEdge);
        return;
      }
      if (selection.length === 1) {
        e.preventDefault();
        setEditingNode(selection[0]);
        return;
      }
    }

    if (e.key === "v" || e.key === "V") {
      setTool("select");
    } else if (e.key === "h" || e.key === "H") {
      setTool("hand");
    } else if (e.key === "l" || e.key === "L") {
      autoLayout("TB");
    } else if (e.key === "0") {
      e.preventDefault();
      fitFlowchart();
    } else if (e.key === "1") {
      e.preventDefault();
      zoom("reset");
    } else if (e.key === "=" || e.key === "+") {
      e.preventDefault();
      zoom(0.2);
    } else if (e.key === "-") {
      e.preventDefault();
      zoom(-0.2);
    }
  };

  useEffect(() => {
    if (!isInteractive) return;
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && spaceRef.current) {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    const onBlur = () => {
      if (spaceRef.current) {
        spaceRef.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [isInteractive]);

  const handleTouchSelect = (id: string) => {
    if (!isInteractive) return;
    if (nodeMap.has(id)) {
      selectNode(id);
    }
  };

  const handleTouchMenu = (point: { x: number; y: number }, id?: string) => {
    if (!isInteractive) return;
    const world = toFlow(point.x, point.y);
    if (id && nodeMap.has(id)) {
      if (!selection.includes(id)) selectNode(id);
      setMenu({ x: point.x, y: point.y, kind: "node", id, world });
    } else {
      setMenu({ x: point.x, y: point.y, kind: "canvas", world });
    }
  };

  const connectingPreviewPath = useMemo(() => {
    if (!connecting) return null;
    const sourceNode = nodeMap.get(connecting.from.card);
    if (!sourceNode) return null;
    const snappedTarget = nearbyTarget
      ? nodeMap.get(nearbyTarget.card)
      : undefined;
    const previewConnection: Connection = {
      id: "__flow-preview__",
      from: connecting.from,
      to:
        nearbyTarget && snappedTarget
          ? { card: nearbyTarget.card, side: nearbyTarget.side }
          : { card: "__cursor__", side: oppositeSide(connecting.from.side) },
      routing: "elbow",
      arrowheads: "end",
    };
    const previewResolver = {
      point(endpoint: Endpoint) {
        if (endpoint.card === "__cursor__") return connecting.point;
        const node = nodeMap.get(endpoint.card);
        return node ? flowPort(node, endpoint.side) : connecting.point;
      },
      bounds(id: string) {
        if (id === "__cursor__") {
          return {
            x: connecting.point.x - 1,
            y: connecting.point.y - 1,
            width: 2,
            height: 2,
          };
        }
        return resolver.bounds(id);
      },
    };
    const geom = connectionGeometry(previewConnection, [], undefined, previewResolver);
    return geom.d;
  }, [connecting, nearbyTarget, nodeMap, resolver]);

  const selectedEdgeObj = useMemo(
    () =>
      selectedEdge
        ? data.edges.find((e) => e.id === selectedEdge)
        : undefined,
    [selectedEdge, data.edges],
  );
  const selectedEdgeGeometry = useMemo(() => {
    if (!selectedEdge) return undefined;
    const conn = connections.find((c) => c.id === selectedEdge);
    if (!conn) return undefined;
    return connectionGeometry(conn, syntheticCards, undefined, resolver);
  }, [selectedEdge, connections, syntheticCards, resolver]);

  return {
    arrowId,
    session,
    cardId: session?.cardId,
    phase: session?.phase,
    isActive,
    isInteractive,
    touchTapsEnabled,
    isHandTool,
    isConnecting: !!connecting,
    dragCursor,
    data,
    nodeMap,
    resolver,
    syntheticCards,
    connections,
    layout,
    tool,
    setTool,
    selection,
    selectedEdge,
    selectedEdgeObj,
    selectedEdgeGeometry,
    editingNode,
    editingEdge,
    setEditingEdge,
    menu,
    setMenu,
    drawioMenuOpen,
    setDrawioMenuOpen,
    defaultStyle,
    styleMenuOpen,
    setStyleMenuOpen,
    notice,
    dismissNotice: () => setNotice(null),
    connecting,
    connectingPreviewPath,
    nearbyTarget,
    marquee,
    guides,
    exitArmed,
    dockGhost,
    setDockGhost,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo: () => stepHistory(false),
    redo: () => stepHistory(true),
    stageRef,
    labelLayerRef,
    edgeEditorLayerRef,
    drawioInputRef,
    enter,
    exit,
    forceClose,
    clearExitArm,
    fitFlowchart,
    resetViewZoom: () => zoom("reset"),
    selectNode,
    selectEdge,
    startEditNode: (nodeId: string) => {
      setSelectedEdge(undefined);
      setSelection([nodeId]);
      setEditingNode(nodeId);
    },
    commitNodeLabel,
    cancelEditNode,
    updateNode,
    applyStyleToAll,
    applyStyleToNodes,
    duplicateNode: (nodeId: string) => duplicateNodes([nodeId]),
    duplicateNodes,
    deleteNode: (nodeId: string) => deleteNodes([nodeId]),
    deleteNodes,
    alignSelection,
    updateEdge,
    reverseEdge,
    deleteEdge,
    insertConnectedNode,
    createNodeAt,
    dropShapeAt: (shape: FlowShape, clientX: number, clientY: number) => {
      const pt = toFlow(clientX, clientY);
      createNodeAt(shape, pt, false);
      setTool("select");
    },
    autoLayout,
    applyTemplate,
    exportDrawio,
    importDrawioFile,
    beginLiveEdit,
    endLiveEdit,
    cancelLiveEdit,
    nodePointerDown,
    resizePointerDown,
    portPointerDown,
    startReconnect,
    startEdgeDrag,
    keyboardConnect,
    keyboardReconnect,
    openNodeMenu,
    openEdgeMenu,
    pointerDown,
    pointerMove,
    pointerUp,
    contextMenu,
    canvasDoubleClick,
    dragOver,
    dropFile,
    getRightPanGesture,
    syncRightPanView,
    cancelGesture,
    consumeRightPanMenu,
    handleTouchSelect,
    handleTouchMenu,
    handleTouchActivity: clearExitArm,
    triggerCreateCenter: (shape: FlowShape) => {
      const vp = viewportRect(surface);
      const center = toFlow(vp.left + vp.width / 2, vp.top + vp.height / 2);
      createNodeAt(shape, center, false);
      setTool("select");
    },
  };
}

export type FlowModeController = ReturnType<typeof useFlowchartMode>;
