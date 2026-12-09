import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { CanvasContextMenu, ColorSwatches, ContextSubmenu, MenuSection } from "./CanvasContextMenu";
import { ConnectionArrow } from "./ConnectionArrow";
import { ConnectionStyleMenu } from "./ConnectionStyleMenu";
import { ConnectionTargetDialog } from "./ConnectionTargetDialog";
import { ConnectionView } from "./ConnectionView";
import { FlowShapeView, flowLayout, flowPalette } from "./Flowchart";
import { FlowNodeCard } from "./FlowNodeCard";
import { MagneticConnectionDraft } from "./MagneticConnectionDraft";
import { MenuButton } from "./MenuShortcut";
import {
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
  FLOW_TEMPLATES,
  FLOW_TONES,
  createFlowTemplate,
  newFlowNode,
  parseFlowchart,
  serializeFlowchart,
  type FlowEdge,
  type FlowNode,
  type FlowPoint,
  type FlowShape,
  type FlowTemplateKind,
  type FlowTone,
  type FlowchartData,
} from "./flowchartData";
import {
  drawioDownloadName,
  exportFlowchartDrawio,
  parseDrawioFlowchart,
} from "./flowchartDrawio";
import {
  autoLayoutFlowchart,
  createFlowGeometryResolver,
  fitNodeSizeForLabel,
  flowPort,
  flowToConnection,
  nextNodePlacement,
  oppositeSide,
  snapFlowMove,
  type AlignmentGuide,
} from "./flowchartGeometry";
import { resizeRect } from "./geometry";
import { t as tr, useDarkTheme } from "./i18n";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Copy,
  Download,
  Hand,
  LogOut,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Scissors,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Workflow,
  X,
} from "./icons";
import type { Card, View } from "./storage";
import { useCanvasTouch } from "./useCanvasTouch";

type ToolMode = "select" | "hand";
type History = {
  past: FlowchartData[];
  current: FlowchartData;
  future: FlowchartData[];
};
type MenuState = {
  kind: "canvas" | "node" | "connection";
  id: string;
  x: number;
  y: number;
};
type Gesture = {
  kind: "pan" | "move" | "resize" | "select" | "link" | "create";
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
  movingBounds?: { x: number; y: number; width: number; height: number };
  nodeId?: string;
  bounds?: { x: number; y: number; width: number; height: number };
  edge?: string;
  from?: Endpoint;
  reconnect?: Reconnect;
  createShape?: FlowShape;
  context?: { kind: "canvas" | "node" | "connection"; id: string };
};

const MIN_FLOW_ZOOM = 0.1;
const MAX_FLOW_ZOOM = 4;
const shapes = Object.keys(FLOW_SHAPES) as FlowShape[];
const tones = Object.keys(FLOW_TONES) as FlowTone[];
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const clampPos = (value: number) =>
  clamp(Math.round(value), -FLOW_LIMITS.position, FLOW_LIMITS.position);

function nodesBounds(nodes: FlowNode[]) {
  const x = Math.min(...nodes.map((n) => n.x));
  const y = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  return { x, y, width: maxX - x, height: maxY - y };
}

function flowNodesToCards(nodes: FlowNode[]): Card[] {
  return nodes.map((node) => ({
    id: node.id,
    kind: "text",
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
  sourceNode: FlowNode,
  edges: FlowEdge[],
  translate: (key: string) => string,
) {
  if (sourceNode.shape !== "decision") return "";
  const outgoing = edges.filter((e) => e.from.node === sourceNode.id);
  const yes = translate("是");
  const no = translate("否");
  if (!outgoing.some((e) => e.label === yes)) return yes;
  if (outgoing.length === 1 && !outgoing.some((e) => e.label === no)) return no;
  return "";
}

export type FlowSpacePhase =
  | "preparing"
  | "entering"
  | "active"
  | "exiting-start"
  | "exiting";

export function FlowchartEditor({
  text,
  title,
  spacePhase = "active",
  originFrame,
  onChange,
  onExit,
}: {
  text: string;
  title?: string;
  spacePhase?: FlowSpacePhase;
  originFrame?: { transform: string; clipPath: string };
  onChange: (text: string) => void;
  onExit: (latestText: string) => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const arrowPrefix = `flow-connection-arrow-${uid}`;
  const dark = useDarkTheme();

  const [history, setHistory] = useState<History>(() => ({
    past: [],
    current: parseFlowchart(text),
    future: [],
  }));
  const { current: data } = history;
  const liveSnapshot = useRef<FlowchartData | null>(null);
  const latestData = useRef(data);
  latestData.current = data;
  const lastSynced = useRef(serializeFlowchart(history.current));
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [selection, setSelection] = useState<string[]>([]);
  const [selectedEdge, setSelectedEdge] = useState<string>();
  const [editingNode, setEditingNode] = useState<string>();
  const [editingEdge, setEditingEdge] = useState<string>();
  const [tool, setTool] = useState<ToolMode>("select");
  const [spacePressed, setSpacePressed] = useState(false);
  const spaceRef = useRef(false);
  const [dragCursor, setDragCursor] = useState(false);
  const [touchMode, setTouchMode] = useState(false);
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
  const [marquee, setMarquee] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [guides, setGuides] = useState<AlignmentGuide[]>([]);
  const [linkDraft, setLinkDraft] = useState<{
    from: Endpoint;
    point: FlowPoint;
    to?: MagneticTarget;
    reconnect?: Reconnect;
  } | null>(null);
  const [createPreview, setCreatePreview] = useState<{
    shape: FlowShape;
    x: number;
    y: number;
  } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [layoutPopoverOpen, setLayoutPopoverOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [exitArmed, setExitArmed] = useState(false);
  const [targetPick, setTargetPick] = useState<{
    from: Endpoint;
    reconnect?: Reconnect;
  }>();

  const clipboard = useRef<{ nodes: FlowNode[]; edges: FlowEdge[] } | null>(
    null,
  );
  const gesture = useRef<Gesture | null>(null);
  const suppressToolbarClick = useRef(false);
  const pointer = useRef<FlowPoint | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const labelLayer = useRef<SVGSVGElement | null>(null);
  const [, setLabelLayerMounted] = useState<SVGSVGElement | null>(null);
  const editorLayer = useRef<HTMLDivElement | null>(null);
  const [, setEditorLayerMounted] = useState<HTMLDivElement | null>(null);
  const layoutTriggerRef = useRef<HTMLButtonElement>(null);
  const drawioInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | null>(null);
  const exitArmedRef = useRef(false);
  const exitArmTimer = useRef<number | null>(null);
  const exitingRef = useRef(false);
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) {
        window.clearTimeout(noticeTimer.current);
      }
      if (exitArmTimer.current !== null) {
        window.clearTimeout(exitArmTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (liveSnapshot.current) return;
    const serialized = serializeFlowchart(history.current);
    if (serialized !== lastSynced.current) {
      lastSynced.current = serialized;
      onChangeRef.current(serialized);
    }
  }, [history]);

  const clearExitArm = () => {
    if (exitArmTimer.current !== null) {
      window.clearTimeout(exitArmTimer.current);
      exitArmTimer.current = null;
    }
    exitArmedRef.current = false;
    setExitArmed(false);
  };

  const armExit = () => {
    if (exitArmTimer.current !== null) {
      window.clearTimeout(exitArmTimer.current);
    }
    exitArmedRef.current = true;
    setExitArmed(true);
    exitArmTimer.current = window.setTimeout(() => {
      exitArmTimer.current = null;
      exitArmedRef.current = false;
      setExitArmed(false);
    }, 1200);
  };

  const requestExit = () => {
    if (
      exitingRef.current ||
      spacePhase === "exiting-start" ||
      spacePhase === "exiting"
    )
      return;
    exitingRef.current = true;
    clearExitArm();
    onExit(serializeFlowchart(latestData.current));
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

  const fit = (targetLayout = layout) => {
    const el = surface.current;
    if (!el) return;
    const width = el.clientWidth;
    const height = el.clientHeight;
    if (!width || !height) return;
    const bounds = targetLayout.bounds;
    const margin = Math.min(64, width * 0.12, height * 0.12);
    const z = clamp(
      Math.min(
        (width - margin * 2) / Math.max(1, bounds.width),
        (height - margin * 2) / Math.max(1, bounds.height),
      ),
      MIN_FLOW_ZOOM,
      1.2,
    );
    setView({
      z,
      x: (width - bounds.width * z) / 2 - bounds.x * z,
      y: (height - bounds.height * z) / 2 - bounds.y * z,
    });
  };

  useLayoutEffect(() => {
    fit();
    surface.current?.focus({ preventScroll: true });
  }, []);

  const zoomAt = (factor: number, point?: FlowPoint) => {
    const el = surface.current;
    if (!el) return;
    const p = point || { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    setView((v) => {
      const z = clamp(v.z * factor, MIN_FLOW_ZOOM, MAX_FLOW_ZOOM);
      const ratio = z / v.z;
      return {
        z,
        x: p.x + (v.x - p.x) * ratio,
        y: p.y + (v.y - p.y) * ratio,
      };
    });
  };

  const resetZoom = () => {
    const el = surface.current;
    if (!el) return;
    const p = { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    setView((v) => {
      const z = 1;
      const ratio = z / v.z;
      return {
        z,
        x: p.x + (v.x - p.x) * ratio,
        y: p.y + (v.y - p.y) * ratio,
      };
    });
  };

  useLayoutEffect(() => {
    const el = surface.current;
    if (!el) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      event.stopPropagation();
      const units =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? el!.clientHeight
            : 1;
      const rightPan =
        gesture.current?.kind === "pan" && gesture.current.button === 2
          ? gesture.current
          : undefined;
      if (event.ctrlKey || event.metaKey || rightPan) {
        const r = el!.getBoundingClientRect();
        const px = event.clientX - r.left;
        const py = event.clientY - r.top;
        setView((v) => {
          const z = clamp(
            v.z * Math.exp((-event.deltaY * units) / 360),
            MIN_FLOW_ZOOM,
            MAX_FLOW_ZOOM,
          );
          const next = {
            z,
            x: px - ((px - v.x) * z) / v.z,
            y: py - ((py - v.y) * z) / v.z,
          };
          if (rightPan) {
            rightPan.view = next;
            rightPan.x = event.clientX;
            rightPan.y = event.clientY;
            rightPan.moved = true;
          }
          return next;
        });
      } else {
        setView((v) => ({
          ...v,
          x: v.x - event.deltaX * units,
          y: v.y - event.deltaY * units,
        }));
      }
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat) {
        if (
          e.target instanceof Element &&
          e.target.closest("input, textarea, select, [contenteditable=true]")
        )
          return;
        spaceRef.current = true;
        setSpacePressed(true);
      }
    };
    const onWindowKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        spaceRef.current = false;
        setSpacePressed(false);
      }
    };
    const onBlur = () => {
      spaceRef.current = false;
      setSpacePressed(false);
    };
    window.addEventListener("keydown", onWindowKeyDown);
    window.addEventListener("keyup", onWindowKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
      window.removeEventListener("keyup", onWindowKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const toWorld = (clientX: number, clientY: number): FlowPoint => {
    const r = surface.current!.getBoundingClientRect();
    return {
      x: (clientX - r.left - view.x) / view.z,
      y: (clientY - r.top - view.y) / view.z,
    };
  };

  const focusNodeEl = (id: string) => {
    surface.current
      ?.querySelector<HTMLElement>(`[data-flow-node="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  };

  const focusEdgeHit = (id: string) => {
    surface.current
      ?.querySelector<HTMLElement>(
        `[data-connection-id="${CSS.escape(id)}"] > .connection-hit`,
      )
      ?.focus({ preventScroll: true });
  };

  const addNodeAt = (
    shape: FlowShape,
    centerPoint?: FlowPoint,
    startEditing = false,
  ) => {
    if (data.nodes.length >= FLOW_LIMITS.nodes || !surface.current) return;
    const { width, height, name } = FLOW_SHAPES[shape];
    const center = centerPoint ?? {
      x: (surface.current.clientWidth / 2 - view.x) / view.z,
      y: (surface.current.clientHeight / 2 - view.y) / view.z,
    };
    let x = clampPos(center.x - width / 2);
    let y = clampPos(center.y - height / 2);
    if (!centerPoint) {
      for (let i = 0; i < data.nodes.length; i++) {
        if (
          !data.nodes.some(
            (item) =>
              item.x < x + width &&
              item.x + item.width > x &&
              item.y < y + height &&
              item.y + item.height > y,
          )
        )
          break;
        x = clampPos(x + 28);
        y = clampPos(y + 28);
      }
    }
    const item = newFlowNode(shape, { x, y }, tr(name));
    setFlow((before) => ({ ...before, nodes: [...before.nodes, item] }));
    setSelection([item.id]);
    setSelectedEdge(undefined);
    setTool("select");
    if (startEditing) {
      setEditingNode(item.id);
    } else {
      requestAnimationFrame(() => focusNodeEl(item.id));
    }
  };

  const updateNode = (id: string, patch: Partial<FlowNode>) =>
    setFlow((before) => ({
      ...before,
      nodes: before.nodes.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    }));

  const commitNodeLabel = (
    id: string,
    label: string,
    restoreFocus: boolean,
  ) => {
    setEditingNode(undefined);
    const target = data.nodes.find((n) => n.id === id);
    if (target && label !== target.label) {
      const nextSize = fitNodeSizeForLabel(target, label);
      updateNode(id, {
        label,
        width: nextSize.width,
        height: nextSize.height,
      });
    }
    if (restoreFocus) {
      requestAnimationFrame(() => focusNodeEl(id));
    }
  };

  const duplicateNodes = (ids: string[]) => {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const copied = data.nodes.filter((n) => idSet.has(n.id));
    if (!copied.length || data.nodes.length + copied.length > FLOW_LIMITS.nodes)
      return;
    const idMap = new Map<string, string>();
    const newNodes = copied.map((n) => {
      const nextId = crypto.randomUUID();
      idMap.set(n.id, nextId);
      return {
        ...n,
        id: nextId,
        x: clampPos(n.x + 28),
        y: clampPos(n.y + 28),
      };
    });
    const newEdges = data.edges
      .filter((e) => idSet.has(e.from.node) && idSet.has(e.to.node))
      .slice(0, Math.max(0, FLOW_LIMITS.edges - data.edges.length))
      .map((e) => ({
        ...e,
        id: crypto.randomUUID(),
        from: { ...e.from, node: idMap.get(e.from.node)! },
        to: { ...e.to, node: idMap.get(e.to.node)! },
      }));
    setFlow((before) => ({
      ...before,
      nodes: [...before.nodes, ...newNodes],
      edges: [...before.edges, ...newEdges],
    }));
    setSelection(newNodes.map((n) => n.id));
    setSelectedEdge(undefined);
  };

  const copySelection = () => {
    if (!selection.length) return;
    const idSet = new Set(selection);
    clipboard.current = {
      nodes: data.nodes.filter((n) => idSet.has(n.id)),
      edges: data.edges.filter(
        (e) => idSet.has(e.from.node) && idSet.has(e.to.node),
      ),
    };
  };

  const pasteClipboard = (atWorld?: FlowPoint) => {
    const clip = clipboard.current;
    if (!clip?.nodes.length) return;
    if (data.nodes.length + clip.nodes.length > FLOW_LIMITS.nodes) return;
    const box = nodesBounds(clip.nodes);
    const target = atWorld ?? {
      x: box.x + box.width / 2 + 32,
      y: box.y + box.height / 2 + 32,
    };
    const dx = Math.round(target.x - (box.x + box.width / 2));
    const dy = Math.round(target.y - (box.y + box.height / 2));
    const idMap = new Map<string, string>();
    const newNodes = clip.nodes.map((n) => {
      const nextId = crypto.randomUUID();
      idMap.set(n.id, nextId);
      return {
        ...n,
        id: nextId,
        x: clampPos(n.x + dx),
        y: clampPos(n.y + dy),
      };
    });
    const newEdges = clip.edges
      .slice(0, Math.max(0, FLOW_LIMITS.edges - data.edges.length))
      .map((e) => ({
        ...e,
        id: crypto.randomUUID(),
        from: { ...e.from, node: idMap.get(e.from.node)! },
        to: { ...e.to, node: idMap.get(e.to.node)! },
      }));
    setFlow((before) => ({
      ...before,
      nodes: [...before.nodes, ...newNodes],
      edges: [...before.edges, ...newEdges],
    }));
    setSelection(newNodes.map((n) => n.id));
    setSelectedEdge(undefined);
  };

  const deleteSelection = (explicitNodeIds?: string[], explicitEdgeId?: string) => {
    const nodeIds = new Set(explicitNodeIds ?? selection);
    const edgeId = explicitEdgeId ?? selectedEdge;
    if (!nodeIds.size && !edgeId) return;
    setFlow((before) => ({
      ...before,
      nodes: before.nodes.filter((item) => !nodeIds.has(item.id)),
      edges: before.edges.filter(
        (item) =>
          item.id !== edgeId &&
          !nodeIds.has(item.from.node) &&
          !nodeIds.has(item.to.node),
      ),
    }));
    setSelection([]);
    setSelectedEdge(undefined);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    surface.current?.focus({ preventScroll: true });
  };

  const connectFlowEndpoints = (
    from: Endpoint,
    to: Endpoint,
    reconnect?: Reconnect,
  ) => {
    const start = reconnect?.end === "from" ? to : from;
    const end = reconnect?.end === "from" ? from : to;
    if (start.card === end.card) return;
    const duplicate = data.edges.some(
      (edge) =>
        edge.id !== reconnect?.id &&
        edge.from.node === start.card &&
        edge.to.node === end.card &&
        edge.from.side === start.side &&
        edge.to.side === end.side,
    );
    if (duplicate) return;

    if (reconnect) {
      setFlow((before) => ({
        ...before,
        edges: before.edges.map((edge) =>
          edge.id === reconnect.id
            ? {
                ...edge,
                from: { node: start.card, side: start.side },
                to: { node: end.card, side: end.side },
              }
            : edge,
        ),
      }));
      setSelectedEdge(reconnect.id);
      setSelection([]);
      surface.current?.focus({ preventScroll: true });
      return;
    }

    if (data.edges.length >= FLOW_LIMITS.edges) return;
    const sourceNode = nodeMap.get(start.card);
    const autoLabel = sourceNode
      ? decisionAutoLabel(sourceNode, data.edges, tr)
      : "";
    const edge: FlowEdge = {
      id: crypto.randomUUID(),
      from: { node: start.card, side: start.side },
      to: { node: end.card, side: end.side },
      label: autoLabel,
    };
    setFlow((before) => ({
      ...before,
      edges: [...before.edges, edge],
    }));
    setSelectedEdge(edge.id);
    setSelection([]);
    surface.current?.focus({ preventScroll: true });
  };

  const quickExtendFromPort = (from: Endpoint, dropWorld?: FlowPoint) => {
    if (
      data.nodes.length >= FLOW_LIMITS.nodes ||
      data.edges.length >= FLOW_LIMITS.edges
    )
      return;
    const sourceNode = nodeMap.get(from.card);
    if (!sourceNode) return;
    const shape: FlowShape = "process";
    const { width, height, name } = FLOW_SHAPES[shape];
    const pos = dropWorld
      ? {
          x: clampPos(dropWorld.x - width / 2),
          y: clampPos(dropWorld.y - height / 2),
        }
      : nextNodePlacement(sourceNode, from.side, shape, data.nodes);
    const created = newFlowNode(shape, pos, tr(name));
    const autoLabel = decisionAutoLabel(sourceNode, data.edges, tr);
    const edge: FlowEdge = {
      id: crypto.randomUUID(),
      from: { node: sourceNode.id, side: from.side },
      to: { node: created.id, side: oppositeSide(from.side) },
      label: autoLabel,
    };
    setFlow((before) => ({
      ...before,
      nodes: [...before.nodes, created],
      edges: [...before.edges, edge],
    }));
    setSelection([created.id]);
    setSelectedEdge(undefined);
    setEditingNode(created.id);
  };

  const nearbyPort = (
    x: number,
    y: number,
    from: Endpoint,
  ): MagneticTarget | undefined => {
    let nearest: MagneticTarget | undefined;
    let distance = Infinity;
    const bounds = surface.current!.getBoundingClientRect();
    surface.current
      ?.querySelectorAll<HTMLElement>("[data-port-card]")
      .forEach((port) => {
        if (port.dataset.portCard === from.card) return;
        const endpoint: Endpoint = {
          card: port.dataset.portCard!,
          side: port.dataset.portSide as Side,
        };
        const targetNode = nodeMap.get(endpoint.card);
        if (!targetNode) return;
        const anchor = flowPort(targetNode, endpoint.side);
        const px = bounds.left + view.x + anchor.x * view.z;
        const py = bounds.top + view.y + anchor.y * view.z;
        const dx = x - px;
        const dy = y - py;
        const d = Math.hypot(dx, dy);
        const previous = linkDraft?.to;
        const retained = !!previous && sameEndpoint(previous, endpoint);
        const radius = retained ? 72 : 56;
        const hit = document.elementFromPoint(px, py);
        if (
          d < radius &&
          d < distance &&
          hit?.closest<HTMLElement>("[data-card-id]")?.dataset.cardId ===
            endpoint.card
        ) {
          distance = d;
          const strength = Math.max(0, 1 - d / 72);
          const pull =
            (Math.min(12, d * 0.3) * strength) / Math.max(1, d) / view.z;
          nearest = {
            ...endpoint,
            pullX: dx * pull,
            pullY: dy * pull,
            strength,
          };
        }
      });
    return nearest;
  };

  const startConnection = (
    e: ReactPointerEvent,
    from: Endpoint,
    reconnect?: Reconnect,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setMenu(null);
    setLayoutPopoverOpen(false);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setSelectedEdge(reconnect?.id);
    setSelection([]);
    surface.current?.focus({ preventScroll: true });
    if (reconnect) {
      setLinkDraft({
        reconnect,
        from,
        point: toWorld(e.clientX, e.clientY),
      });
    }
    gesture.current = {
      kind: "link",
      pointerId: e.pointerId,
      from,
      reconnect,
      x: e.clientX,
      y: e.clientY,
      view,
      moved: false,
    };
    try {
      surface.current?.setPointerCapture(e.pointerId);
    } catch {}
  };

  const startResize = (
    e: ReactPointerEvent,
    node: FlowNode,
    edge: string,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setMenu(null);
    setLayoutPopoverOpen(false);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setSelection([node.id]);
    setSelectedEdge(undefined);
    beginLiveEdit();
    gesture.current = {
      kind: "resize",
      pointerId: e.pointerId,
      nodeId: node.id,
      bounds: {
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
      },
      edge,
      x: e.clientX,
      y: e.clientY,
      view,
      moved: false,
    };
    try {
      surface.current?.setPointerCapture(e.pointerId);
    } catch {}
  };

  const startToolbarDrag = (e: ReactPointerEvent, shape: FlowShape) => {
    if (e.button !== 0 || data.nodes.length >= FLOW_LIMITS.nodes) return;
    suppressToolbarClick.current = false;
    setMenu(null);
    setLayoutPopoverOpen(false);
    setDragCursor(true);
    gesture.current = {
      kind: "create",
      pointerId: e.pointerId,
      createShape: shape,
      x: e.clientX,
      y: e.clientY,
      view,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const toolbarClick = (action: () => void) => {
    if (!suppressToolbarClick.current) action();
    suppressToolbarClick.current = false;
  };

  const pointerDown = (e: ReactPointerEvent<HTMLElement>, nodeId?: string) => {
    const target = e.target as Element;
    if (
      target.closest(
        ".flow-node-editor, .connection-label-editor, .flow-node-toolbar, .resize-handle, .connection-port, .connection-reconnect",
      )
    )
      return;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if (!target.closest('[role="menu"]')) setMenu(null);
    setLayoutPopoverOpen(false);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    surface.current?.focus({ preventScroll: true });

    const pan =
      e.button === 1 ||
      e.button === 2 ||
      tool === "hand" ||
      spaceRef.current ||
      (e.button === 0 && (e.ctrlKey || e.metaKey));

    let nextIds = selection;
    if (!pan) setSelectedEdge(undefined);
    if (nodeId && !pan) {
      if (e.shiftKey) {
        nextIds = selection.includes(nodeId)
          ? selection.filter((v) => v !== nodeId)
          : [...selection, nodeId];
      } else if (!selection.includes(nodeId)) {
        nextIds = [nodeId];
      }
      setSelection(nextIds);
    } else if (!pan && !e.shiftKey) {
      nextIds = [];
      setSelection([]);
    }

    const world = toWorld(e.clientX, e.clientY);
    const nodeTarget = target.closest<HTMLElement>("[data-card-id]");
    const connectionTarget = target.closest<HTMLElement>("[data-connection-id]");
    const movingNodes =
      !pan && nodeId
        ? data.nodes.filter((n) => nextIds.includes(n.id))
        : undefined;

    gesture.current = {
      kind: pan ? "pan" : nodeId ? "move" : "select",
      pointerId: e.pointerId,
      button: e.button,
      x: e.clientX,
      y: e.clientY,
      startX: world.x,
      startY: world.y,
      view,
      moved: false,
      ids: pan ? [] : nodeId ? nextIds : e.shiftKey ? selection : [],
      baseIds: e.shiftKey ? selection : [],
      movingNodes,
      movingBounds: movingNodes?.length ? nodesBounds(movingNodes) : undefined,
      context: nodeTarget
        ? { kind: "node", id: nodeTarget.dataset.cardId! }
        : connectionTarget
          ? {
              kind: "connection",
              id: connectionTarget.getAttribute("data-connection-id")!,
            }
          : e.button === 2
            ? { kind: "canvas", id: "" }
            : undefined,
    };

    setDragCursor(pan || !!nodeId);
    if (!pan && nodeId) beginLiveEdit();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const updateMarquee = (clientX: number, clientY: number) => {
    const g = gesture.current;
    if (g?.kind !== "select" || !surface.current) return;
    const world = toWorld(clientX, clientY);
    const sx = g.startX ?? world.x;
    const sy = g.startY ?? world.y;
    const x = Math.min(sx, world.x);
    const y = Math.min(sy, world.y);
    const w = Math.abs(world.x - sx);
    const h = Math.abs(world.y - sy);
    setMarquee({ x, y, w, h });
    setSelection([
      ...new Set([
        ...(g.baseIds ?? []),
        ...data.nodes
          .filter(
            (n) =>
              n.x < x + w &&
              n.x + n.width > x &&
              n.y < y + h &&
              n.y + n.height > y,
          )
          .map((n) => n.id),
      ]),
    ]);
  };

  useLayoutEffect(() => {
    const g = gesture.current;
    if (g?.kind === "select" && pointer.current) {
      updateMarquee(pointer.current.x, pointer.current.y);
    }
  }, [view]);

  const pointerMove = (e: ReactPointerEvent) => {
    pointer.current = { x: e.clientX, y: e.clientY };
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (
      e.pointerType === "touch" &&
      !g.moved &&
      (g.kind === "move" || g.kind === "pan") &&
      Math.hypot(dx, dy) <= 8
    )
      return;
    if (Math.hypot(dx, dy) > 4) g.moved = true;

    if (g.kind === "link" && g.from) {
      if (!g.moved && !g.reconnect) return;
      const to = nearbyPort(e.clientX, e.clientY, g.from);
      const targetNode = to ? nodeMap.get(to.card) : undefined;
      setLinkDraft({
        from: g.from,
        reconnect: g.reconnect,
        to,
        point:
          to && targetNode
            ? (() => {
                const p = flowPort(targetNode, to.side);
                return { x: p.x + to.pullX, y: p.y + to.pullY };
              })()
            : toWorld(e.clientX, e.clientY),
      });
      return;
    }

    if (g.kind === "create" && g.moved && g.createShape) {
      suppressToolbarClick.current = true;
      setCreatePreview({
        shape: g.createShape,
        x: e.clientX,
        y: e.clientY,
      });
      return;
    }

    if (g.kind === "pan" && (g.button !== 2 || g.moved)) {
      setView({
        ...g.view,
        x: g.view.x + dx,
        y: g.view.y + dy,
      });
      return;
    }

    if (
      g.kind === "resize" &&
      g.moved &&
      g.nodeId &&
      g.bounds &&
      g.edge
    ) {
      const rect = resizeRect(
        g.bounds,
        g.edge,
        dx / g.view.z,
        dy / g.view.z,
        e.shiftKey,
        64,
        36,
        2000,
      );
      const clampedHeight = Math.min(2000, Math.round(rect.height));
      setFlow(
        (before) => ({
          ...before,
          nodes: before.nodes.map((node) =>
            node.id === g.nodeId
              ? {
                  ...node,
                  x: clampPos(rect.x),
                  y: clampPos(rect.y),
                  width: Math.max(64, Math.min(2000, Math.round(rect.width))),
                  height: Math.max(36, clampedHeight),
                }
              : node,
          ),
        }),
        false,
      );
      return;
    }

    if (g.kind === "move" && g.moved && g.movingNodes && g.movingBounds) {
      const rawDx = dx / g.view.z;
      const rawDy = dy / g.view.z;
      const movingIds = new Set(g.movingNodes.map((n) => n.id));
      const others = data.nodes.filter((n) => !movingIds.has(n.id));
      const snapped =
        !e.altKey && others.length
          ? snapFlowMove(g.movingBounds, others, rawDx, rawDy, 6)
          : { dx: Math.round(rawDx), dy: Math.round(rawDy), guides: [] };
      setGuides(snapped.guides);
      const originals = new Map(g.movingNodes.map((n) => [n.id, n]));
      setFlow(
        (before) => ({
          ...before,
          nodes: before.nodes.map((node) => {
            const orig = originals.get(node.id);
            return orig
              ? {
                  ...node,
                  x: clampPos(orig.x + snapped.dx),
                  y: clampPos(orig.y + snapped.dy),
                }
              : node;
          }),
        }),
        false,
      );
      return;
    }

    if (g.kind === "select") {
      updateMarquee(e.clientX, e.clientY);
    }
  };

  const pointerUp = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gesture.current = null;
    setDragCursor(false);
    setMarquee(null);
    setGuides([]);
    setCreatePreview(null);

    if (g.kind === "link" && g.from) {
      const currentDraft = linkDraft;
      setLinkDraft(null);
      if (e.type !== "pointercancel") {
        if (!g.moved && !g.reconnect) {
          quickExtendFromPort(g.from);
        } else if (!g.reconnect || g.moved) {
          const hit = document.elementFromPoint(e.clientX, e.clientY);
          const port = hit?.closest<HTMLElement>("[data-port-card]");
          const cardNode = hit?.closest<HTMLElement>("[data-card-id]");
          let to: Endpoint | undefined =
            currentDraft?.to ?? nearbyPort(e.clientX, e.clientY, g.from);
          if (!to && port) {
            to = {
              card: port.dataset.portCard!,
              side: port.dataset.portSide as Side,
            };
          } else if (!to && cardNode && cardNode.dataset.cardId !== g.from.card) {
            const target = nodeMap.get(cardNode.dataset.cardId!);
            if (target) {
              const r = cardNode.getBoundingClientRect();
              const distances: [Side, number][] = [
                ["w", Math.abs(e.clientX - r.left)],
                ["e", Math.abs(e.clientX - r.right)],
                ["n", Math.abs(e.clientY - r.top)],
                ["s", Math.abs(e.clientY - r.bottom)],
              ];
              to = {
                card: target.id,
                side: distances.sort((a, b) => a[1] - b[1])[0][0],
              };
            }
          }
          if (to && to.card !== g.from.card) {
            connectFlowEndpoints(g.from, to, g.reconnect);
          } else if (
            !to &&
            !g.reconnect &&
            Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 36
          ) {
            quickExtendFromPort(g.from, toWorld(e.clientX, e.clientY));
          }
        }
      }
      return;
    }

    if (
      g.kind === "pan" &&
      g.button === 2 &&
      !g.moved &&
      e.type !== "pointercancel" &&
      g.context
    ) {
      if (g.context.kind === "connection") {
        setSelectedEdge(g.context.id);
        setSelection([]);
      } else {
        setSelectedEdge(undefined);
      }
      if (g.context.kind === "node") {
        if (!selection.includes(g.context.id)) setSelection([g.context.id]);
      }
      setMenu({ ...g.context, x: e.clientX, y: e.clientY });
      return;
    }

    if (
      g.kind === "create" &&
      g.moved &&
      g.createShape &&
      e.type !== "pointercancel"
    ) {
      const el = surface.current;
      if (el) {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(e.clientX, e.clientY);
        if (
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom &&
          !hit?.closest(
            ".toolbar, .floating-top, .zoom-controls, .flow-selection-bar, [role=menu]",
          )
        ) {
          addNodeAt(g.createShape, toWorld(e.clientX, e.clientY));
        }
      }
      return;
    }

    if (e.type === "pointercancel") {
      cancelLiveEdit();
    } else {
      endLiveEdit();
    }
  };

  const alignSelected = (
    mode: "left" | "centerX" | "right" | "top" | "centerY" | "bottom",
  ) => {
    if (selection.length < 2) return;
    const selected = data.nodes.filter((n) => selection.includes(n.id));
    const box = nodesBounds(selected);
    const idSet = new Set(selection);
    setFlow((before) => ({
      ...before,
      nodes: before.nodes.map((node) => {
        if (!idSet.has(node.id)) return node;
        switch (mode) {
          case "left":
            return { ...node, x: clampPos(box.x) };
          case "centerX":
            return {
              ...node,
              x: clampPos(box.x + (box.width - node.width) / 2),
            };
          case "right":
            return { ...node, x: clampPos(box.x + box.width - node.width) };
          case "top":
            return { ...node, y: clampPos(box.y) };
          case "centerY":
            return {
              ...node,
              y: clampPos(box.y + (box.height - node.height) / 2),
            };
          case "bottom":
            return { ...node, y: clampPos(box.y + box.height - node.height) };
        }
      }),
    }));
  };

  const applyAutoLayout = (direction: "TB" | "LR") => {
    const next = autoLayoutFlowchart(data, direction);
    setFlow(() => next);
    setLayoutPopoverOpen(false);
    setMenu(null);
    requestAnimationFrame(() => fit(flowLayout(next)));
  };

  const applyTemplate = (kind: FlowTemplateKind) => {
    const next = createFlowTemplate(kind, tr);
    setFlow(() => next);
    setSelection([]);
    setSelectedEdge(undefined);
    setEditingNode(undefined);
    setEditingEdge(undefined);
    setLayoutPopoverOpen(false);
    setMenu(null);
    requestAnimationFrame(() => fit(flowLayout(next)));
  };

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
    }
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice(undefined);
    }, 4500);
  };

  const clearNotice = () => {
    if (noticeTimer.current !== null) {
      window.clearTimeout(noticeTimer.current);
      noticeTimer.current = null;
    }
    setNotice(undefined);
  };

  const importDrawioFile = async (file?: File) => {
    if (!file) return;
    setLayoutPopoverOpen(false);
    setMenu(null);
    if (file.size > 5_000_000) {
      showNotice(tr("draw.io 文件过大"));
      return;
    }
    try {
      const content = await file.text();
      const imported = parseDrawioFlowchart(content);
      setFlow(() => imported);
      setSelection([]);
      setSelectedEdge(undefined);
      setEditingNode(undefined);
      setEditingEdge(undefined);
      clearNotice();
      requestAnimationFrame(() => fit(flowLayout(imported)));
    } catch (error) {
      const msg =
        error instanceof Error &&
        (error.message === "draw.io 文件过大" ||
          error.message === "无法解析 draw.io 文件")
          ? error.message
          : "无法解析 draw.io 文件";
      showNotice(tr(msg));
    }
  };

  const exportDrawio = () => {
    setLayoutPopoverOpen(false);
    setMenu(null);
    const xml = exportFlowchartDrawio(data, title?.trim() || tr("流程图"));
    const blob = new Blob([xml], { type: "application/xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = drawioDownloadName(title?.trim() || tr("流程图"));
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const touch = useCanvasTouch({
    scope: `flow-${uid}`,
    surface,
    view,
    tapsEnabled: !menu && !editingNode && !editingEdge,
    minZoom: MIN_FLOW_ZOOM,
    maxZoom: MAX_FLOW_ZOOM,
    onViewChange: setView,
    onCancel: () => {
      gesture.current = null;
      setDragCursor(false);
      setMarquee(null);
      setGuides([]);
      setLinkDraft(null);
      cancelLiveEdit();
    },
    onActivity: (moved) => {
      setTouchMode(true);
      if (moved) {
        setMenu(null);
        setLayoutPopoverOpen(false);
      }
    },
    onSelectCard: (id) => {
      setSelection([id]);
      setSelectedEdge(undefined);
    },
    onMenu: ({ kind, id, x, y }) => {
      if (kind === "connection") {
        setSelectedEdge(id);
        setSelection([]);
        setMenu({ kind: "connection", id, x, y });
      } else if (kind === "card") {
        if (!selection.includes(id)) setSelection([id]);
        setSelectedEdge(undefined);
        setMenu({ kind: "node", id, x, y });
      } else {
        setMenu({ kind: "canvas", id: "", x, y });
      }
    },
  });

  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (
      spacePhase === "exiting-start" ||
      spacePhase === "exiting" ||
      document.querySelector("dialog:modal")
    )
      return;
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;

    const key = e.key.toLowerCase();
    if (key === "escape") {
      e.preventDefault();
      e.stopPropagation();
      if (targetPick) {
        setTargetPick(undefined);
        clearExitArm();
      } else if (menu) {
        setMenu(null);
        clearExitArm();
        surface.current?.focus({ preventScroll: true });
      } else if (layoutPopoverOpen) {
        setLayoutPopoverOpen(false);
        clearExitArm();
        layoutTriggerRef.current?.focus({ preventScroll: true });
      } else if (gesture.current) {
        try {
          surface.current?.releasePointerCapture(gesture.current.pointerId);
        } catch {}
        gesture.current = null;
        setDragCursor(false);
        setMarquee(null);
        setGuides([]);
        setLinkDraft(null);
        setCreatePreview(null);
        cancelLiveEdit();
        clearExitArm();
      } else if (editingNode || editingEdge) {
        setEditingNode(undefined);
        setEditingEdge(undefined);
        clearExitArm();
        surface.current?.focus({ preventScroll: true });
      } else if (selection.length || selectedEdge || tool !== "select") {
        setSelection([]);
        setSelectedEdge(undefined);
        setTool("select");
        clearExitArm();
        surface.current?.focus({ preventScroll: true });
      } else {
        if (e.repeat) return;
        if (exitArmedRef.current) {
          requestExit();
        } else {
          armExit();
        }
      }
      return;
    }

    clearExitArm();

    const modified = e.metaKey || e.ctrlKey;
    if (modified && key === "enter") {
      e.preventDefault();
      requestExit();
      return;
    }

    const target = e.target as Element | null;
    if (target?.closest("input, textarea, select, [role=menu]")) return;

    if (modified && (key === "z" || key === "y")) {
      e.preventDefault();
      if (!gesture.current) stepHistory(e.shiftKey || key === "y");
      return;
    }

    if (modified) {
      if (key === "a") {
        e.preventDefault();
        setSelection(data.nodes.map((n) => n.id));
        setSelectedEdge(undefined);
      } else if (key === "c") {
        e.preventDefault();
        copySelection();
      } else if (key === "x") {
        e.preventDefault();
        copySelection();
        deleteSelection();
      } else if (key === "v") {
        e.preventDefault();
        pasteClipboard();
      } else if (key === "d") {
        e.preventDefault();
        duplicateNodes(selection);
      }
      return;
    }

    if (e.altKey) return;

    if (key === "delete" || key === "backspace") {
      e.preventDefault();
      if (!gesture.current) deleteSelection();
    } else if (key === "f2" || key === "enter") {
      if (selection.length === 1 && !target?.closest("button")) {
        e.preventDefault();
        setEditingNode(selection[0]);
      } else if (key === "f2" && selectedEdge) {
        e.preventDefault();
        setEditingEdge(selectedEdge);
      }
    } else if (
      ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key) &&
      selection.length &&
      !target?.closest(".connection-port, .connection-hit")
    ) {
      e.preventDefault();
      const step = e.shiftKey ? 24 : 8;
      const dx =
        key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
      const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
      const idSet = new Set(selection);
      setFlow((before) => ({
        ...before,
        nodes: before.nodes.map((node) =>
          idSet.has(node.id)
            ? { ...node, x: clampPos(node.x + dx), y: clampPos(node.y + dy) }
            : node,
        ),
      }));
    } else if (key === "v") {
      setTool("select");
    } else if (key === "h") {
      setTool((t) => (t === "hand" ? "select" : "hand"));
    } else if (key === "0") {
      fit();
    } else if (key === "1") {
      resetZoom();
    } else if (key === "=" || key === "+") {
      zoomAt(1.2);
    } else if (key === "-") {
      zoomAt(1 / 1.2);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const menuNode =
    menu?.kind === "node"
      ? data.nodes.find((n) => n.id === menu.id)
      : undefined;
  const menuEdge =
    menu?.kind === "connection"
      ? data.edges.find((e) => e.id === menu.id)
      : undefined;
  const menuConn = menuEdge ? flowToConnection(menuEdge, nodeMap) : undefined;
  const isConnecting = !!linkDraft;

  return (
    <section
      className={`flow-space flow-editor${dragCursor ? " is-grabbing" : ""}${isConnecting ? " connecting" : ""}${touchMode ? " touch-input" : ""}`}
      role="region"
      aria-label={tr("编辑流程图")}
      data-space-phase={spacePhase}
      tabIndex={-1}
      style={
        originFrame
          ? ({
              "--flow-from-transform": originFrame.transform,
              "--flow-from-clip": originFrame.clipPath,
            } as CSSProperties)
          : undefined
      }
      onWheel={(e) => e.stopPropagation()}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
      onLostPointerCapture={pointerUp}
      onPointerDownCapture={(e) => {
        clearExitArm();
        if (
          menu &&
          !(e.target as Element).closest('[role="menu"], .submenu-layer')
        ) {
          setMenu(null);
        }
        if (
          layoutPopoverOpen &&
          !(e.target as Element).closest(".flow-layout-anchor")
        ) {
          setLayoutPopoverOpen(false);
        }
      }}
    >
        <div
          ref={surface}
          className={`canvas flow-canvas-surface${tool === "hand" || spacePressed ? " hand-tool" : ""}`}
          tabIndex={-1}
          aria-label={tr("流程图画布")}
          style={
            {
              "--canvas-zoom": view.z,
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: "var(--grid-step) var(--grid-step)",
              "--grid-step": `${(view.z < 0.4 ? 48 : 24) * view.z}px`,
            } as CSSProperties
          }
          onPointerMoveCapture={touch.move}
          onPointerUpCapture={touch.up}
          onPointerCancelCapture={touch.up}
          onLostPointerCapture={touch.lostCapture}
          onClickCapture={touch.click}
          onDoubleClickCapture={touch.doubleClick}
          onPointerDownCapture={(e) => {
            if (touch.down(e)) return;
            if (
              (e.target as Element).closest(
                ".flow-node-editor, .connection-label-editor",
              )
            )
              return;
            if (
              e.button === 2 ||
              (e.button === 0 && (e.ctrlKey || e.metaKey))
            ) {
              if (e.button === 2) setMenu(null);
              e.stopPropagation();
              e.preventDefault();
              pointerDown(
                e,
                (e.target as Element).closest<HTMLElement>("[data-card-id]")
                  ?.dataset.cardId,
              );
            }
          }}
          onContextMenuCapture={(e) => {
            if (touch.context(e)) return;
            if (e.ctrlKey && e.button === 0) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            if (
              e.button === 2 &&
              !(e.target as Element).closest(
                ".flow-node-editor, .connection-label-editor",
              )
            ) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onPointerDown={(e) => pointerDown(e)}
          onDragOver={(e: ReactDragEvent) => {
            if (e.dataTransfer?.types?.includes("Files")) {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = "copy";
            }
          }}
          onDrop={(e: ReactDragEvent) => {
            const file = e.dataTransfer?.files?.[0];
            if (!file) return;
            e.preventDefault();
            e.stopPropagation();
            void importDrawioFile(file);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ kind: "canvas", id: "", x: e.clientX, y: e.clientY });
          }}
          onDoubleClick={(e) => {
            if (
              e.target === surface.current &&
              !e.ctrlKey &&
              !e.metaKey &&
              !document
                .elementFromPoint(e.clientX, e.clientY)
                ?.closest("[data-flow-node], [data-connection-id]")
            ) {
              addNodeAt("process", toWorld(e.clientX, e.clientY), true);
            }
          }}
        >
          <div
            className="world"
            style={{
              transform: `translate(${view.x}px,${view.y}px) scale(${view.z})`,
            }}
          >
            <svg className="connection-layer" aria-label={tr("流程图连线")}>
              <defs>
                <ConnectionArrow
                  id={arrowPrefix}
                  size={10}
                  color="var(--connection-color)"
                />
                <ConnectionArrow
                  id={`${arrowPrefix}-selected`}
                  size={10}
                  color="var(--accent)"
                />
              </defs>
              {connections
                .filter((c) => c.id !== linkDraft?.reconnect?.id)
                .map((c: Connection) => (
                  <ConnectionView
                    key={c.id}
                    connection={c}
                    cards={syntheticCards}
                    offsets={{}}
                    resolver={resolver}
                    arrowIdPrefix={arrowPrefix}
                    maxLabelLength={FLOW_LIMITS.edgeLabel}
                    hitAriaLabel={
                      c.label
                        ? tr("连线 {0}", c.label)
                        : tr("未命名连线")
                    }
                    selected={selectedEdge === c.id}
                    editing={editingEdge === c.id}
                    onEditingChange={(next) =>
                      setEditingEdge((current) =>
                        next ? c.id : current === c.id ? undefined : current,
                      )
                    }
                    onReconnect={
                      selectedEdge === c.id && !linkDraft
                        ? (e, end) =>
                            startConnection(
                              e,
                              c[end === "from" ? "to" : "from"],
                              { id: c.id, end },
                            )
                        : undefined
                    }
                    onKeyboardReconnect={(end) =>
                      setTargetPick({
                        from: c[end === "from" ? "to" : "from"],
                        reconnect: { id: c.id, end },
                      })
                    }
                    editorLayer={editorLayer}
                    labelLayer={labelLayer}
                    onSelect={() => {
                      setSelectedEdge(c.id);
                      setSelection([]);
                      setEditingNode(undefined);
                    }}
                    onOpenMenu={({ x, y }) => {
                      setSelectedEdge(c.id);
                      setSelection([]);
                      setMenu({ kind: "connection", id: c.id, x, y });
                    }}
                    onLabelChange={(label) =>
                      setFlow((before) => ({
                        ...before,
                        edges: before.edges.map((edge) =>
                          edge.id === c.id
                            ? {
                                ...edge,
                                label,
                                ...(label ? {} : { labelPosition: undefined }),
                              }
                            : edge,
                        ),
                      }))
                    }
                    onLabelPositionChange={(labelPosition) =>
                      setFlow(
                        (before) => ({
                          ...before,
                          edges: before.edges.map((edge) =>
                            edge.id === c.id ? { ...edge, labelPosition } : edge,
                          ),
                        }),
                        false,
                      )
                    }
                    onLabelDragStart={beginLiveEdit}
                    onLabelDragEnd={endLiveEdit}
                    onLabelDragCancel={cancelLiveEdit}
                  />
                ))}
              {linkDraft &&
                (() => {
                  const sourceNode = nodeMap.get(linkDraft.from.card);
                  if (!sourceNode) return null;
                  const edgeStyle = linkDraft.reconnect
                    ? connections.find((c) => c.id === linkDraft.reconnect?.id)
                    : { routing: "elbow" as const, arrowheads: "end" as const };
                  return (
                    <MagneticConnectionDraft
                      from={flowPort(sourceNode, linkDraft.from.side)}
                      point={linkDraft.point}
                      fromSide={linkDraft.from.side}
                      toSide={linkDraft.to?.side}
                      zoom={view.z}
                      reverse={linkDraft.reconnect?.end === "from"}
                      style={edgeStyle}
                      arrowIdPrefix={arrowPrefix}
                      strength={linkDraft.to?.strength}
                    />
                  );
                })()}
            </svg>
            <svg
              className="connection-label-layer"
              ref={(el) => {
                labelLayer.current = el;
                setLabelLayerMounted(el);
              }}
              aria-label={tr("连线标签")}
            />
            {guides.length > 0 && (
              <svg className="flow-guides-layer" aria-hidden="true">
                {guides.map((guide, idx) =>
                  guide.axis === "x" ? (
                    <line
                      key={idx}
                      x1={guide.value}
                      y1={guide.from}
                      x2={guide.value}
                      y2={guide.to}
                    />
                  ) : (
                    <line
                      key={idx}
                      x1={guide.from}
                      y1={guide.value}
                      x2={guide.to}
                      y2={guide.value}
                    />
                  ),
                )}
              </svg>
            )}
            {data.nodes.map((node) => (
              <FlowNodeCard
                key={node.id}
                node={node}
                dark={dark}
                selected={selection.includes(node.id)}
                multiSelected={selection.length > 1}
                editing={editingNode === node.id}
                menuOpen={menu?.kind === "node" && menu.id === node.id}
                connecting={isConnecting}
                connectionSource={linkDraft?.from.card === node.id}
                connectionTarget={
                  linkDraft?.to?.card === node.id ? linkDraft.to : undefined
                }
                onPointerDown={pointerDown}
                onSelect={(id) => {
                  setSelection([id]);
                  setSelectedEdge(undefined);
                }}
                onStartEditing={(id) => {
                  setSelection([id]);
                  setSelectedEdge(undefined);
                  setEditingEdge(undefined);
                  setEditingNode(id);
                }}
                onCommitLabel={commitNodeLabel}
                onCancelEditing={(id) => {
                  setEditingNode(undefined);
                  requestAnimationFrame(() => focusNodeEl(id));
                }}
                onOpenMenu={(id, pt) => {
                  setSelection([id]);
                  setSelectedEdge(undefined);
                  setMenu({ kind: "node", id, x: pt.x, y: pt.y });
                }}
                onUpdateNode={updateNode}
                onDuplicateNode={(id) => duplicateNodes([id])}
                onDeleteNode={(id) => deleteSelection([id])}
                onResizeStart={startResize}
                onPortPointerDown={(e, endpoint) =>
                  startConnection(e, endpoint)
                }
                onKeyboardConnect={(endpoint) =>
                  setTargetPick({ from: endpoint })
                }
              />
            ))}
            <div
              className="connection-edit-layer"
              ref={(el) => {
                editorLayer.current = el;
                setEditorLayerMounted(el);
              }}
            />
            {marquee && (
              <div
                className="marquee"
                style={{
                  left: marquee.x,
                  top: marquee.y,
                  width: marquee.w,
                  height: marquee.h,
                }}
              />
            )}
          </div>

          {!data.nodes.length && (
            <p className="flow-empty-stage">
              {tr("双击空白处或点击下方图形开始绘制")}
            </p>
          )}
        </div>

        <header className="floating-top flow-floating-top">
          <div className="flow-title-pill">
            <span className="flow-heading-icon" aria-hidden="true">
              <Workflow size={17} />
            </span>
            <h2>{title?.trim() || tr("流程图")}</h2>
            <span className="flow-counts">
              {tr(
                "{0} 个节点 · {1} 条连线",
                data.nodes.length,
                data.edges.length,
              )}
            </span>
          </div>
          <div className="floating-actions flow-header-actions">
            <button
              type="button"
              className="button flow-header-icon-btn"
              aria-label={tr("导入 draw.io")}
              data-tooltip={tr("导入 draw.io")}
              onClick={() => drawioInput.current?.click()}
            >
              <Upload size={15} />
            </button>
            <button
              type="button"
              className="button flow-header-icon-btn"
              aria-label={tr("导出 draw.io")}
              data-tooltip={tr("导出 draw.io")}
              onClick={exportDrawio}
            >
              <Download size={15} />
            </button>
            <button
              type="button"
              className="button flow-exit-button"
              data-exit-armed={exitArmed ? "true" : undefined}
              data-tooltip={tr("退出 (连续两次 Esc)")}
              onClick={requestExit}
            >
              <LogOut size={15} />
              <span>{tr("退出")}</span>
            </button>
          </div>
        </header>

        {exitArmed && !notice && (
          <div className="flow-exit-hint" role="status" aria-live="polite">
            {tr("再按一次 Esc 退出")}
          </div>
        )}

        {notice && (
          <div className="flow-notice" role="alert">
            <span>{notice}</span>
            <button
              type="button"
              aria-label={tr("关闭提示")}
              onClick={clearNotice}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {selection.length > 1 && !editingNode && !isConnecting && (
          <div
            className="flow-selection-bar"
            role="toolbar"
            aria-label={tr("批量操作")}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="flow-selection-count">
              {tr("已选 {0} 项", selection.length)}
            </span>
            <i />
            <div className="flow-toolbar-colors" role="group" aria-label={tr("颜色")}>
              {tones.map((tone) => {
                const sw = flowPalette(tone, dark);
                return (
                  <button
                    key={tone}
                    type="button"
                    className="flow-toolbar-swatch"
                    aria-label={tr("颜色：{0}", tr(FLOW_TONES[tone]))}
                    title={tr(FLOW_TONES[tone])}
                    style={{ background: sw.fill, borderColor: sw.stroke }}
                    onClick={() => {
                      const idSet = new Set(selection);
                      setFlow((before) => ({
                        ...before,
                        nodes: before.nodes.map((n) =>
                          idSet.has(n.id) ? { ...n, tone } : n,
                        ),
                      }));
                    }}
                  />
                );
              })}
            </div>
            <i />
            {(
              [
                ["left", "左对齐", AlignStartVertical],
                ["centerX", "水平居中", AlignCenterVertical],
                ["right", "右对齐", AlignEndVertical],
                ["top", "顶对齐", AlignStartHorizontal],
                ["centerY", "垂直居中", AlignCenterHorizontal],
                ["bottom", "底对齐", AlignEndHorizontal],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                aria-label={tr(label)}
                data-tooltip={tr(label)}
                onClick={() => alignSelected(mode)}
              >
                <Icon size={15} />
              </button>
            ))}
            <i />
            <button
              type="button"
              aria-label={tr("创建副本")}
              data-tooltip={tr("创建副本")}
              onClick={() => duplicateNodes(selection)}
            >
              <Copy size={15} />
            </button>
            <button
              type="button"
              className="flow-toolbar-danger"
              aria-label={tr("删除")}
              data-tooltip={tr("删除")}
              onClick={() => deleteSelection()}
            >
              <Trash2 size={15} />
            </button>
          </div>
        )}

        <div className="bottom-tools flow-bottom-tools">
          <div
            className="toolbar flow-bottom-toolbar"
            role="toolbar"
            aria-label={tr("流程图工具")}
          >
            <button
              type="button"
              aria-label={tr("撤销")}
              data-tooltip={`${tr("撤销")} (⌘Z)`}
              disabled={!history.past.length}
              onClick={() => stepHistory(false)}
            >
              <Undo2 size={16} />
            </button>
            <button
              type="button"
              aria-label={tr("重做")}
              data-tooltip={`${tr("重做")} (⌘⇧Z)`}
              disabled={!history.future.length}
              onClick={() => stepHistory(true)}
            >
              <Redo2 size={16} />
            </button>
            <i />
            <button
              type="button"
              aria-label={tr("选择")}
              data-tooltip={`${tr("选择")} (V)`}
              aria-pressed={tool === "select"}
              onClick={() => setTool("select")}
            >
              <MousePointer2 size={16} />
            </button>
            <button
              type="button"
              aria-label={tr("平移")}
              data-tooltip={`${tr("平移")} (H)`}
              aria-pressed={tool === "hand"}
              onClick={() => setTool("hand")}
            >
              <Hand size={16} />
            </button>
            <i />
            {shapes.map((shape) => {
              const entry = FLOW_SHAPES[shape];
              const sw = flowPalette(entry.tone, dark);
              return (
                <button
                  key={shape}
                  type="button"
                  className="flow-shape-tool"
                  aria-label={tr(entry.name)}
                  data-tooltip={tr(entry.name)}
                  disabled={data.nodes.length >= FLOW_LIMITS.nodes}
                  onPointerDown={(e) => startToolbarDrag(e, shape)}
                  onClick={() => toolbarClick(() => addNodeAt(shape))}
                >
                  <svg
                    viewBox="-2 -2 28 20"
                    width="22"
                    height="16"
                    aria-hidden="true"
                  >
                    <FlowShapeView
                      shape={shape}
                      width={24}
                      height={16}
                      fill={sw.fill}
                      stroke={sw.stroke}
                      strokeWidth={1.5}
                    />
                  </svg>
                </button>
              );
            })}
            <i />
            <div className="flow-layout-anchor">
              <button
                ref={layoutTriggerRef}
                type="button"
                aria-label={tr("整理与模板")}
                data-tooltip={tr("整理与模板")}
                aria-expanded={layoutPopoverOpen}
                onClick={() => setLayoutPopoverOpen((open) => !open)}
              >
                <Sparkles size={16} />
              </button>
              {layoutPopoverOpen && (
                <div
                  className="flow-layout-popover"
                  role="menu"
                  aria-label={tr("整理与模板")}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <MenuSection label={tr("整理布局")}>
                    <div className="connection-menu-heading">
                      {tr("整理布局")}
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!data.nodes.length}
                      onClick={() => applyAutoLayout("TB")}
                    >
                      {tr("纵向整理")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!data.nodes.length}
                      onClick={() => applyAutoLayout("LR")}
                    >
                      {tr("横向整理")}
                    </button>
                  </MenuSection>
                  <MenuSection label={tr("应用模板")}>
                    <div className="connection-menu-heading">
                      {tr("应用模板")}
                    </div>
                    {FLOW_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.kind}
                        type="button"
                        role="menuitem"
                        onClick={() => applyTemplate(tpl.kind)}
                      >
                        {tr(tpl.name)}
                      </button>
                    ))}
                  </MenuSection>
                  <MenuSection label="draw.io">
                    <div className="connection-menu-heading">draw.io</div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setLayoutPopoverOpen(false);
                        drawioInput.current?.click();
                      }}
                    >
                      {tr("导入 draw.io")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={exportDrawio}
                    >
                      {tr("导出 draw.io")}
                    </button>
                  </MenuSection>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="zoom-controls flow-zoom-controls" role="group" aria-label={tr("缩放")}>
          <button
            type="button"
            aria-label={tr("缩小")}
            data-tooltip={`${tr("缩小")} (-)`}
            onClick={() => zoomAt(1 / 1.2)}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="zoom-percentage"
            aria-label={tr("重置缩放为 100%")}
            data-tooltip={`${tr("重置缩放为 100%")} (1)`}
            onClick={resetZoom}
          >
            {Math.round(view.z * 100)}%
          </button>
          <button
            type="button"
            aria-label={tr("放大")}
            data-tooltip={`${tr("放大")} (+)`}
            onClick={() => zoomAt(1.2)}
          >
            <Plus size={14} />
          </button>
          <i />
          <button
            type="button"
            aria-label={tr("适应画布")}
            data-tooltip={`${tr("适应画布")} (0)`}
            onClick={() => fit()}
          >
            <Maximize size={14} />
          </button>
        </div>

        {createPreview &&
          (() => {
            const { width, height } = FLOW_SHAPES[createPreview.shape];
            return (
              <div
                className="creation-preview flow-creation-preview"
                style={{
                  left: createPreview.x - (width * view.z) / 2,
                  top: createPreview.y - (height * view.z) / 2,
                  width: width * view.z,
                  height: height * view.z,
                }}
              >
                <Workflow size={20} />
              </div>
            );
          })()}

        {menu && (
          <CanvasContextMenu x={menu.x} y={menu.y}>
            {menu.kind === "connection" && menuEdge && menuConn ? (
              <ConnectionStyleMenu
                routing={menuEdge.routing ?? "elbow"}
                arrowheads={menuEdge.arrowheads ?? "end"}
                selectionEffect={menuEdge.selectionEffect ?? "highlight"}
                alwaysFlow={!!menuEdge.alwaysFlow}
                hasLabel={!!menuEdge.label}
                canReverse={
                  !data.edges.some(
                    (other) =>
                      other.id !== menuEdge.id &&
                      other.from.node === menuEdge.to.node &&
                      other.to.node === menuEdge.from.node &&
                      other.from.side === menuEdge.to.side &&
                      other.to.side === menuEdge.from.side,
                  )
                }
                onChange={(style) => {
                  if (style) {
                    setFlow((before) => ({
                      ...before,
                      edges: before.edges.map((edge) =>
                        edge.id === menuEdge.id ? { ...edge, ...style } : edge,
                      ),
                    }));
                  }
                  setMenu(null);
                  focusEdgeHit(menuEdge.id);
                }}
                onEditLabel={() => {
                  setMenu(null);
                  setSelectedEdge(menuEdge.id);
                  setSelection([]);
                  setEditingEdge(menuEdge.id);
                }}
                onReverse={() => {
                  setFlow((before) => ({
                    ...before,
                    edges: before.edges.map((edge) =>
                      edge.id === menuEdge.id
                        ? {
                            ...edge,
                            from: edge.to,
                            to: edge.from,
                            ...(edge.labelPosition !== undefined
                              ? {
                                  labelPosition: Number(
                                    (1 - edge.labelPosition).toFixed(4),
                                  ),
                                }
                              : {}),
                          }
                        : edge,
                    ),
                  }));
                  setMenu(null);
                  focusEdgeHit(menuEdge.id);
                }}
                onDelete={() => {
                  deleteSelection([], menuEdge.id);
                  setMenu(null);
                }}
              />
            ) : menu.kind === "node" && menuNode ? (
              <>
                <MenuSection label={tr("编辑")}>
                  <MenuButton
                    shortcut="editLabel"
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      setSelection([menuNode.id]);
                      setEditingNode(menuNode.id);
                    }}
                  >
                    <Pencil size={14} />
                    {tr("编辑文字")}
                  </MenuButton>
                  <ContextSubmenu label={tr("切换图形")}>
                    {shapes.map((shape) => {
                      const entry = FLOW_SHAPES[shape];
                      const sw = flowPalette(menuNode.tone, dark);
                      return (
                        <button
                          key={shape}
                          role="menuitemradio"
                          aria-checked={menuNode.shape === shape}
                          onClick={() => {
                            if (menuNode.shape !== shape) {
                              updateNode(menuNode.id, { shape });
                            }
                            setMenu(null);
                          }}
                        >
                          <svg
                            viewBox="-2 -2 28 20"
                            width="20"
                            height="14"
                            aria-hidden="true"
                          >
                            <FlowShapeView
                              shape={shape}
                              width={24}
                              height={16}
                              fill={sw.fill}
                              stroke={sw.stroke}
                              strokeWidth={1.5}
                            />
                          </svg>
                          {tr(entry.name)}
                        </button>
                      );
                    })}
                  </ContextSubmenu>
                </MenuSection>
                <MenuSection label={tr("颜色")}>
                  <ColorSwatches
                    label={tr("颜色")}
                    optionLabel={tr("颜色")}
                    colors={tones.map((tone) => {
                      const sw = flowPalette(tone, dark);
                      return {
                        name: FLOW_TONES[tone],
                        value: tone,
                        background: sw.fill,
                      };
                    })}
                    value={menuNode.tone}
                    onChange={(tone) => {
                      const targets = selection.includes(menuNode.id)
                        ? selection
                        : [menuNode.id];
                      const idSet = new Set(targets);
                      setFlow((before) => ({
                        ...before,
                        nodes: before.nodes.map((n) =>
                          idSet.has(n.id) ? { ...n, tone } : n,
                        ),
                      }));
                      setMenu(null);
                    }}
                  />
                </MenuSection>
                <MenuSection label={tr("剪贴板")}>
                  <MenuButton
                    shortcut="copy"
                    role="menuitem"
                    onClick={() => {
                      copySelection();
                      setMenu(null);
                    }}
                  >
                    <Copy size={14} />
                    {tr("复制")}
                  </MenuButton>
                  <MenuButton
                    shortcut="cut"
                    role="menuitem"
                    onClick={() => {
                      copySelection();
                      deleteSelection();
                      setMenu(null);
                    }}
                  >
                    <Scissors size={14} />
                    {tr("剪切")}
                  </MenuButton>
                  <MenuButton
                    shortcut="duplicate"
                    role="menuitem"
                    onClick={() => {
                      duplicateNodes(
                        selection.includes(menuNode.id)
                          ? selection
                          : [menuNode.id],
                      );
                      setMenu(null);
                    }}
                  >
                    <Copy size={14} />
                    {tr("创建副本")}
                  </MenuButton>
                </MenuSection>
                <MenuSection label={tr("删除操作")}>
                  <MenuButton
                    shortcut="delete"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      deleteSelection(
                        selection.includes(menuNode.id)
                          ? selection
                          : [menuNode.id],
                      );
                      setMenu(null);
                    }}
                  >
                    <Trash2 size={14} />
                    {tr("删除")}
                  </MenuButton>
                </MenuSection>
              </>
            ) : (
              <>
                <MenuSection label={tr("新建")}>
                  <ContextSubmenu label={tr("新建图形")}>
                    {shapes.map((shape) => {
                      const entry = FLOW_SHAPES[shape];
                      const sw = flowPalette(entry.tone, dark);
                      return (
                        <button
                          key={shape}
                          role="menuitem"
                          disabled={data.nodes.length >= FLOW_LIMITS.nodes}
                          onClick={() => {
                            const world = toWorld(menu.x, menu.y);
                            setMenu(null);
                            addNodeAt(shape, world, true);
                          }}
                        >
                          <svg
                            viewBox="-2 -2 28 20"
                            width="20"
                            height="14"
                            aria-hidden="true"
                          >
                            <FlowShapeView
                              shape={shape}
                              width={24}
                              height={16}
                              fill={sw.fill}
                              stroke={sw.stroke}
                              strokeWidth={1.5}
                            />
                          </svg>
                          {tr(entry.name)}
                        </button>
                      );
                    })}
                  </ContextSubmenu>
                  <MenuButton
                    shortcut="paste"
                    role="menuitem"
                    disabled={!clipboard.current?.nodes.length}
                    onClick={() => {
                      pasteClipboard(toWorld(menu.x, menu.y));
                      setMenu(null);
                    }}
                  >
                    {tr("粘贴")}
                  </MenuButton>
                  <button
                    role="menuitem"
                    disabled={!data.nodes.length}
                    onClick={() => {
                      setSelection(data.nodes.map((n) => n.id));
                      setSelectedEdge(undefined);
                      setMenu(null);
                    }}
                  >
                    {tr("全选")}
                  </button>
                </MenuSection>
                <MenuSection label={tr("整理布局")}>
                  <ContextSubmenu
                    label={tr("整理布局")}
                    disabled={!data.nodes.length}
                  >
                    <button
                      role="menuitem"
                      onClick={() => applyAutoLayout("TB")}
                    >
                      {tr("纵向整理")}
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => applyAutoLayout("LR")}
                    >
                      {tr("横向整理")}
                    </button>
                  </ContextSubmenu>
                  <ContextSubmenu label={tr("应用模板")}>
                    {FLOW_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.kind}
                        role="menuitem"
                        onClick={() => applyTemplate(tpl.kind)}
                      >
                        {tr(tpl.name)}
                      </button>
                    ))}
                  </ContextSubmenu>
                </MenuSection>
                <MenuSection label="draw.io">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenu(null);
                      drawioInput.current?.click();
                    }}
                  >
                    <Upload size={14} />
                    {tr("导入 draw.io")}
                  </button>
                  <button role="menuitem" onClick={exportDrawio}>
                    <Download size={14} />
                    {tr("导出 draw.io")}
                  </button>
                </MenuSection>
              </>
            )}
          </CanvasContextMenu>
        )}

        {targetPick && (
          <ConnectionTargetDialog
            cards={syntheticCards}
            from={targetPick.from}
            connections={connections}
            reconnect={targetPick.reconnect}
            onConnect={(to) => {
              connectFlowEndpoints(targetPick.from, to, targetPick.reconnect);
              setTargetPick(undefined);
            }}
            onClose={() => setTargetPick(undefined)}
          />
        )}

        <input
          ref={drawioInput}
          data-testid="flow-drawio-import"
          type="file"
          accept=".drawio,.xml,.svg,application/xml,text/xml,image/svg+xml"
          hidden
          onChange={(e) => {
            void importDrawioFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
    </section>
  );
}
