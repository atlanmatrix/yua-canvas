export const FLOW_SHAPES = {
  terminal: { name: "开始 / 结束", width: 116, height: 46, tone: "mint" },
  process: { name: "处理步骤", width: 144, height: 56, tone: "blue" },
  decision: { name: "条件判断", width: 152, height: 88, tone: "amber" },
  data: { name: "输入 / 输出", width: 144, height: 56, tone: "violet" },
  document: { name: "文档", width: 144, height: 64, tone: "neutral" },
  database: { name: "数据库", width: 128, height: 70, tone: "neutral" },
} as const;
export const FLOW_TONES = {
  neutral: "中性",
  blue: "蓝色",
  mint: "绿色",
  amber: "黄色",
  violet: "紫色",
  rose: "红色",
} as const;
export const FLOW_NODE_STYLES = {
  soft: "柔和",
  solid: "实色",
  outline: "线框",
  dashed: "虚线",
  gradient: "渐变",
  sketch: "手绘",
} as const;
export const FLOW_SIDES = ["n", "e", "s", "w"] as const;
export const FLOW_ROUTINGS = ["curve", "elbow"] as const;
export const FLOW_ARROWHEADS = ["none", "end", "both"] as const;
export const FLOW_SELECTION_EFFECTS = ["highlight", "flow"] as const;
export const FLOW_LIMITS = {
  nodes: 300,
  edges: 600,
  label: 180,
  edgeLabel: 300,
  position: 100_000,
};
export type FlowSide = (typeof FLOW_SIDES)[number];
export type FlowShape = keyof typeof FLOW_SHAPES;
export type FlowTone = keyof typeof FLOW_TONES;
export type FlowNodeStyle = keyof typeof FLOW_NODE_STYLES;
export type FlowRouting = (typeof FLOW_ROUTINGS)[number];
export type FlowArrowheads = (typeof FLOW_ARROWHEADS)[number];
export type FlowSelectionEffect = (typeof FLOW_SELECTION_EFFECTS)[number];
export type FlowDefaultEdgeStyle = {
  routing?: FlowRouting;
  arrowheads?: FlowArrowheads;
  selectionEffect?: FlowSelectionEffect;
  alwaysFlow?: boolean;
};
export type FlowPoint = { x: number; y: number };
export type FlowNode = FlowPoint & {
  id: string;
  shape: FlowShape;
  tone: FlowTone;
  style?: FlowNodeStyle;
  label: string;
  width: number;
  height: number;
};
export type FlowPort = { node: string; side?: FlowSide };
export type FlowEdge = {
  id: string;
  from: FlowPort;
  to: FlowPort;
  label: string;
  labelPosition?: number;
  waypoints?: FlowPoint[];
  routing?: FlowRouting;
  arrowheads?: FlowArrowheads;
  selectionEffect?: FlowSelectionEffect;
  alwaysFlow?: boolean;
};
export type FlowchartData = {
  version: 1;
  defaultEdgeStyle?: FlowDefaultEdgeStyle;
  nodes: FlowNode[];
  edges: FlowEdge[];
};

export function normalizeDefaultEdgeStyle(
  style?: FlowDefaultEdgeStyle,
): FlowDefaultEdgeStyle | undefined {
  if (!style) return undefined;
  const clean: FlowDefaultEdgeStyle = {};
  if (style.routing && style.routing !== "elbow") clean.routing = style.routing;
  if (style.arrowheads && style.arrowheads !== "end")
    clean.arrowheads = style.arrowheads;
  if (style.selectionEffect && style.selectionEffect !== "highlight")
    clean.selectionEffect = style.selectionEffect;
  if (style.alwaysFlow) clean.alwaysFlow = true;
  return Object.keys(clean).length ? clean : undefined;
}
export const FLOW_TEMPLATES = [
  { kind: "approval", name: "标准审批流" },
  { kind: "branch", name: "条件分支" },
  { kind: "pipeline", name: "横向阶段流" },
  { kind: "blank", name: "空白画布" },
] as const;
export type FlowTemplateKind = (typeof FLOW_TEMPLATES)[number]["kind"];

export function newFlowNode(
  shape: FlowShape,
  point: FlowPoint,
  label: string,
): FlowNode {
  const { width, height, tone } = FLOW_SHAPES[shape];
  return {
    id: crypto.randomUUID(),
    shape,
    tone,
    label,
    width,
    height,
    ...point,
  };
}

function makeEdge(
  from: FlowNode,
  to: FlowNode,
  fromSide?: FlowSide,
  toSide?: FlowSide,
  label = "",
): FlowEdge {
  return {
    id: crypto.randomUUID(),
    from: fromSide ? { node: from.id, side: fromSide } : { node: from.id },
    to: toSide ? { node: to.id, side: toSide } : { node: to.id },
    label,
  };
}

export function newFlowchart(
  translate: (key: string) => string,
): FlowchartData {
  const start = newFlowNode("terminal", { x: 109, y: 8 }, translate("开始"));
  const task = newFlowNode("process", { x: 95, y: 96 }, translate("处理步骤"));
  const decision = newFlowNode(
    "decision",
    { x: 91, y: 196 },
    translate("通过判断？"),
  );
  const finish = newFlowNode("terminal", { x: 109, y: 342 }, translate("结束"));
  const retry = {
    ...newFlowNode("process", { x: 319, y: 212 }, translate("返回修改")),
    tone: "rose" as const,
  };
  return {
    version: 1,
    nodes: [start, task, decision, finish, retry],
    edges: [
      makeEdge(start, task, "s", "n"),
      makeEdge(task, decision, "s", "n"),
      makeEdge(decision, finish, "s", "n", translate("是")),
      makeEdge(decision, retry, "e", "w", translate("否")),
      makeEdge(retry, task, "n", "e"),
    ],
  };
}

export function createFlowTemplate(
  kind: FlowTemplateKind,
  translate: (key: string) => string,
): FlowchartData {
  switch (kind) {
    case "blank":
      return { version: 1, nodes: [], edges: [] };
    case "approval":
      return newFlowchart(translate);
    case "branch": {
      const start = newFlowNode(
        "terminal",
        { x: 194, y: 8 },
        translate("开始"),
      );
      const decision = newFlowNode(
        "decision",
        { x: 176, y: 104 },
        translate("通过判断？"),
      );
      const left = newFlowNode(
        "process",
        { x: 36, y: 248 },
        translate("方案 A"),
      );
      const right = {
        ...newFlowNode("process", { x: 324, y: 248 }, translate("方案 B")),
        tone: "violet" as const,
      };
      const finish = newFlowNode(
        "terminal",
        { x: 194, y: 368 },
        translate("结束"),
      );
      return {
        version: 1,
        nodes: [start, decision, left, right, finish],
        edges: [
          makeEdge(start, decision, "s", "n"),
          makeEdge(decision, left, "w", "n", translate("是")),
          makeEdge(decision, right, "e", "n", translate("否")),
          makeEdge(left, finish, "s", "w"),
          makeEdge(right, finish, "s", "e"),
        ],
      };
    }
    case "pipeline": {
      const confirm = newFlowNode(
        "terminal",
        { x: 8, y: 125 },
        translate("需求确认"),
      );
      const design = newFlowNode(
        "process",
        { x: 184, y: 120 },
        translate("方案设计"),
      );
      const build = {
        ...newFlowNode("process", { x: 388, y: 120 }, translate("开发实现")),
        tone: "violet" as const,
      };
      const launch = newFlowNode(
        "terminal",
        { x: 592, y: 125 },
        translate("验收上线"),
      );
      return {
        version: 1,
        nodes: [confirm, design, build, launch],
        edges: [
          makeEdge(confirm, design, "e", "w"),
          makeEdge(design, build, "e", "w"),
          makeEdge(build, launch, "e", "w"),
        ],
      };
    }
  }
}

export function serializeFlowchart(data: FlowchartData): string {
  const serializePort = (port: FlowPort): FlowPort =>
    port.side ? { node: port.node, side: port.side } : { node: port.node };
  const normalizedDefaultEdgeStyle = normalizeDefaultEdgeStyle(
    data.defaultEdgeStyle,
  );
  const clean: FlowchartData = {
    version: 1,
    ...(normalizedDefaultEdgeStyle
      ? { defaultEdgeStyle: normalizedDefaultEdgeStyle }
      : {}),
    nodes: data.nodes.map(
      ({ id, shape, tone, style, label, width, height, x, y }) => ({
        id,
        shape,
        tone,
        ...(style && style !== "soft" ? { style } : {}),
        label,
        width,
        height,
        x,
        y,
      }),
    ),
    edges: data.edges.map((edge) => {
      const next: FlowEdge = {
        id: edge.id,
        from: serializePort(edge.from),
        to: serializePort(edge.to),
        label: edge.label,
      };
      if (edge.label && edge.labelPosition !== undefined)
        next.labelPosition = edge.labelPosition;
      if (edge.waypoints?.length)
        next.waypoints = edge.waypoints.map(({ x, y }) => ({
          x: Math.round(x),
          y: Math.round(y),
        }));
      if (edge.routing && edge.routing !== "elbow")
        next.routing = edge.routing;
      if (edge.arrowheads && edge.arrowheads !== "end")
        next.arrowheads = edge.arrowheads;
      if (edge.selectionEffect && edge.selectionEffect !== "highlight")
        next.selectionEffect = edge.selectionEffect;
      if (edge.alwaysFlow) next.alwaysFlow = true;
      return next;
    }),
  };
  return JSON.stringify(clean);
}

export function parseFlowchart(text: string): FlowchartData {
  const invalid = () => new Error("流程图数据无效");
  if (text.length > 1_000_000) throw invalid();
  let data: FlowchartData;
  try {
    data = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (
    data?.version !== 1 ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges) ||
    data.nodes.length > FLOW_LIMITS.nodes ||
    data.edges.length > FLOW_LIMITS.edges
  )
    throw invalid();
  let defaultEdgeStyle: FlowDefaultEdgeStyle | undefined;
  if (data.defaultEdgeStyle !== undefined) {
    const s = data.defaultEdgeStyle;
    if (
      !s ||
      typeof s !== "object" ||
      Array.isArray(s) ||
      (s.routing !== undefined && !FLOW_ROUTINGS.includes(s.routing)) ||
      (s.arrowheads !== undefined && !FLOW_ARROWHEADS.includes(s.arrowheads)) ||
      (s.selectionEffect !== undefined &&
        !FLOW_SELECTION_EFFECTS.includes(s.selectionEffect)) ||
      (s.alwaysFlow !== undefined && typeof s.alwaysFlow !== "boolean")
    ) {
      throw invalid();
    }
    defaultEdgeStyle = normalizeDefaultEdgeStyle(s);
  }
  const idValid = (id: unknown) =>
    typeof id === "string" && id.length > 0 && id.length <= 128;
  const nodeIds = new Set<string>();
  const nodes = data.nodes.map((node) => {
    if (
      !node ||
      !idValid(node.id) ||
      nodeIds.has(node.id) ||
      !Object.hasOwn(FLOW_SHAPES, node.shape) ||
      !Object.hasOwn(FLOW_TONES, node.tone) ||
      (node.style !== undefined &&
        !Object.hasOwn(FLOW_NODE_STYLES, node.style)) ||
      typeof node.label !== "string" ||
      node.label.length > FLOW_LIMITS.label ||
      ![node.x, node.y].every(
        (value) =>
          Number.isFinite(value) && Math.abs(value) <= FLOW_LIMITS.position,
      ) ||
      ![node.width, node.height].every(
        (value) => Number.isFinite(value) && value >= 36 && value <= 2000,
      )
    )
      throw invalid();
    const { id, x, y, width, height, label, tone, shape, style } = node;
    nodeIds.add(id);
    return {
      id,
      x,
      y,
      width,
      height,
      label,
      tone,
      shape,
      ...(style && style !== "soft" ? { style } : {}),
    };
  });
  const portValid = (port: FlowPort) =>
    !!port &&
    nodeIds.has(port.node) &&
    (port.side === undefined || FLOW_SIDES.includes(port.side));
  const edgeIds = new Set<string>();
  const edges = data.edges.map((edge) => {
    if (
      !edge ||
      !idValid(edge.id) ||
      edgeIds.has(edge.id) ||
      !portValid(edge.from) ||
      !portValid(edge.to) ||
      edge.from.node === edge.to.node ||
      typeof edge.label !== "string" ||
      edge.label.length > FLOW_LIMITS.edgeLabel ||
      (edge.labelPosition !== undefined &&
        (typeof edge.labelPosition !== "number" ||
          !Number.isFinite(edge.labelPosition) ||
          edge.labelPosition < 0 ||
          edge.labelPosition > 1)) ||
      (edge.waypoints !== undefined &&
        (!Array.isArray(edge.waypoints) ||
          edge.waypoints.length > 24 ||
          !edge.waypoints.every(
            (pt) =>
              pt &&
              typeof pt === "object" &&
              Number.isFinite(pt.x) &&
              Number.isFinite(pt.y) &&
              Math.abs(pt.x) <= FLOW_LIMITS.position &&
              Math.abs(pt.y) <= FLOW_LIMITS.position,
          ))) ||
      (edge.routing !== undefined && !FLOW_ROUTINGS.includes(edge.routing)) ||
      (edge.arrowheads !== undefined &&
        !FLOW_ARROWHEADS.includes(edge.arrowheads)) ||
      (edge.selectionEffect !== undefined &&
        !FLOW_SELECTION_EFFECTS.includes(edge.selectionEffect)) ||
      (edge.alwaysFlow !== undefined && typeof edge.alwaysFlow !== "boolean")
    )
      throw invalid();
    edgeIds.add(edge.id);
    const parsed: FlowEdge = {
      id: edge.id,
      from:
        edge.from.side !== undefined
          ? { node: edge.from.node, side: edge.from.side }
          : { node: edge.from.node },
      to:
        edge.to.side !== undefined
          ? { node: edge.to.node, side: edge.to.side }
          : { node: edge.to.node },
      label: edge.label,
    };
    if (edge.labelPosition !== undefined)
      parsed.labelPosition = edge.labelPosition;
    if (edge.waypoints?.length)
      parsed.waypoints = edge.waypoints.map(({ x, y }) => ({
        x: Math.round(x),
        y: Math.round(y),
      }));
    if (edge.routing !== undefined) parsed.routing = edge.routing;
    if (edge.arrowheads !== undefined) parsed.arrowheads = edge.arrowheads;
    if (edge.selectionEffect !== undefined)
      parsed.selectionEffect = edge.selectionEffect;
    if (edge.alwaysFlow !== undefined) parsed.alwaysFlow = edge.alwaysFlow;
    return parsed;
  });
  return {
    version: 1,
    ...(defaultEdgeStyle ? { defaultEdgeStyle } : {}),
    nodes,
    edges,
  };
}
