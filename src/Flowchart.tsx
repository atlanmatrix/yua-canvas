import {
  memo,
  useContext,
  useId,
  useMemo,
  type ReactNode,
  type SVGProps,
} from "react";
import { ConnectionArrow, connectionMarkers } from "./ConnectionArrow";
import { FullContentExportContext } from "./ExportPreviewContext";
import { t as tr, useDarkTheme } from "./i18n";
import {
  parseFlowchart,
  type FlowchartData,
  type FlowEdge,
  type FlowNode,
  type FlowNodeStyle,
  type FlowShape,
  type FlowTone,
} from "./flowchartData";
import {
  createFlowGeometryResolver,
  flowEdgeGeometry,
} from "./flowchartGeometry";
import "./styles/features/flowchart.css";

type ToneVisuals = {
  fill: string;
  stroke: string;
  solidFill: string;
  solidStroke: string;
  gradFrom: string;
  gradTo: string;
  sketchFill: string;
};

const palettes: Record<FlowTone, { light: ToneVisuals; dark: ToneVisuals }> = {
  neutral: {
    light: {
      fill: "#f8fafc",
      stroke: "#94a3b8",
      solidFill: "#334155",
      solidStroke: "#1e293b",
      gradFrom: "#ffffff",
      gradTo: "#e2e8f0",
      sketchFill: "#f8fafc",
    },
    dark: {
      fill: "#263143",
      stroke: "#7b8ba5",
      solidFill: "#475569",
      solidStroke: "#94a3b8",
      gradFrom: "#334155",
      gradTo: "#1e293b",
      sketchFill: "#243042",
    },
  },
  blue: {
    light: {
      fill: "#eff6ff",
      stroke: "#60a5fa",
      solidFill: "#2563eb",
      solidStroke: "#1d4ed8",
      gradFrom: "#ffffff",
      gradTo: "#dbeafe",
      sketchFill: "#eff6ff",
    },
    dark: {
      fill: "#1e3459",
      stroke: "#60a5fa",
      solidFill: "#1d4ed8",
      solidStroke: "#60a5fa",
      gradFrom: "#284475",
      gradTo: "#172554",
      sketchFill: "#1c3152",
    },
  },
  mint: {
    light: {
      fill: "#ecfdf5",
      stroke: "#34d399",
      solidFill: "#047857",
      solidStroke: "#065f46",
      gradFrom: "#ffffff",
      gradTo: "#d1fae5",
      sketchFill: "#ecfdf5",
    },
    dark: {
      fill: "#1a3d33",
      stroke: "#4ade80",
      solidFill: "#047857",
      solidStroke: "#4ade80",
      gradFrom: "#214e41",
      gradTo: "#132a23",
      sketchFill: "#18372e",
    },
  },
  amber: {
    light: {
      fill: "#fffbeb",
      stroke: "#f59e0b",
      solidFill: "#b45309",
      solidStroke: "#92400e",
      gradFrom: "#ffffff",
      gradTo: "#fef3c7",
      sketchFill: "#fffbeb",
    },
    dark: {
      fill: "#443219",
      stroke: "#fbbf24",
      solidFill: "#b45309",
      solidStroke: "#fbbf24",
      gradFrom: "#563f1e",
      gradTo: "#322411",
      sketchFill: "#3e2d17",
    },
  },
  violet: {
    light: {
      fill: "#f5f3ff",
      stroke: "#a78bfa",
      solidFill: "#6d28d9",
      solidStroke: "#5b21b6",
      gradFrom: "#ffffff",
      gradTo: "#ede9fe",
      sketchFill: "#f5f3ff",
    },
    dark: {
      fill: "#352854",
      stroke: "#a78bfa",
      solidFill: "#6d28d9",
      solidStroke: "#c4b5fd",
      gradFrom: "#44336b",
      gradTo: "#271d3f",
      sketchFill: "#31244d",
    },
  },
  rose: {
    light: {
      fill: "#fff1f2",
      stroke: "#fb7185",
      solidFill: "#be123c",
      solidStroke: "#9f1239",
      gradFrom: "#ffffff",
      gradTo: "#ffe4e6",
      sketchFill: "#fff1f2",
    },
    dark: {
      fill: "#4a2533",
      stroke: "#fb7185",
      solidFill: "#be123c",
      solidStroke: "#fda4af",
      gradFrom: "#5c2e40",
      gradTo: "#381a26",
      sketchFill: "#43212e",
    },
  },
};

export const flowPalette = (tone: FlowTone, dark: boolean) => {
  const { fill, stroke } = palettes[tone][dark ? "dark" : "light"];
  return { fill, stroke };
};

export type FlowNodeVisual = {
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  textColor: string;
  gradientFrom?: string;
  gradientTo?: string;
  sketch?: boolean;
};

export function flowNodeVisual(
  tone: FlowTone,
  style: FlowNodeStyle | undefined,
  dark: boolean,
): FlowNodeVisual {
  const p = palettes[tone][dark ? "dark" : "light"];
  const defaultText = dark ? "#f1f5f9" : "#0f172a";
  switch (style) {
    case "solid":
      return {
        fill: p.solidFill,
        stroke: p.solidStroke,
        strokeWidth: 1.6,
        textColor: "#ffffff",
      };
    case "outline":
      return {
        fill: dark ? "#131c2e" : "#ffffff",
        stroke: p.stroke,
        strokeWidth: 2,
        textColor: defaultText,
      };
    case "dashed":
      return {
        fill: dark ? "rgba(19, 28, 46, 0.72)" : "rgba(255, 255, 255, 0.78)",
        stroke: p.stroke,
        strokeWidth: 1.8,
        strokeDasharray: "6 4",
        textColor: defaultText,
      };
    case "gradient":
      return {
        fill: p.gradFrom,
        gradientFrom: p.gradFrom,
        gradientTo: p.gradTo,
        stroke: p.stroke,
        strokeWidth: 1.5,
        textColor: defaultText,
      };
    case "sketch":
      return {
        fill: p.sketchFill,
        stroke: p.stroke,
        strokeWidth: 1.65,
        sketch: true,
        textColor: defaultText,
      };
    case "soft":
    default:
      return {
        fill: p.fill,
        stroke: p.stroke,
        strokeWidth: 1.6,
        textColor: defaultText,
      };
  }
}

function sketchShapePaths(
  shape: FlowShape,
  w: number,
  h: number,
): [string, string] {
  const d = Math.min(2.2, Math.min(w, h) * 0.045);
  const slant = Math.min(15, w / 8);
  const curve = Math.min(12, h / 5);
  const build = (p: number, q: number): string => {
    switch (shape) {
      case "terminal": {
        const r = h / 2;
        return `M ${r} ${p * 0.45} Q ${w * 0.5} ${-p} ${w - r} ${q * 0.45} C ${w + p * 0.5} 0 ${w + q * 0.5} ${h} ${w - r} ${h - p * 0.4} Q ${w * 0.5} ${h + q} ${r} ${h - q * 0.4} C ${-p * 0.5} ${h} ${-q * 0.5} 0 ${r} ${p * 0.45} Z`;
      }
      case "process": {
        const r = Math.min(8, h / 6);
        return `M ${r} ${p * 0.4} Q ${w * 0.5} ${-p} ${w - r} ${q * 0.4} Q ${w} 0 ${w - q * 0.4} ${r} Q ${w + p} ${h * 0.5} ${w - p * 0.4} ${h - r} Q ${w} ${h} ${w - r} ${h + q * 0.4} Q ${w * 0.5} ${h + p} ${r} ${h - p * 0.4} Q 0 ${h} ${q * 0.4} ${h - r} Q ${-p} ${h * 0.5} ${p * 0.4} ${r} Q 0 0 ${r} ${p * 0.4} Z`;
      }
      case "decision":
        return `M ${w / 2} ${-p * 0.3} Q ${w * 0.76} ${h * 0.24 - p} ${w + q * 0.3} ${h / 2} Q ${w * 0.76 + q} ${h * 0.76} ${w / 2} ${h + p * 0.3} Q ${w * 0.24} ${h * 0.76 + p} ${-q * 0.3} ${h / 2} Q ${w * 0.24 - q} ${h * 0.24} ${w / 2} ${-p * 0.3} Z`;
      case "data":
        return `M ${slant} ${p * 0.4} Q ${(slant + w) / 2} ${-p} ${w} ${q * 0.3} Q ${w - slant / 2 + q} ${h * 0.5} ${w - slant} ${h - p * 0.3} Q ${(w - slant) / 2} ${h + q} 0 ${h + p * 0.3} Q ${slant / 2 - p} ${h * 0.5} ${slant} ${p * 0.4} Z`;
      case "document":
        return `M ${p * 0.3} ${q * 0.4} Q ${w * 0.5} ${-p} ${w - q * 0.3} ${p * 0.3} Q ${w + p} ${(h - curve / 2) * 0.5} ${w} ${h - curve / 2} C ${w * 0.72} ${h + curve + q} ${w * 0.34} ${h - curve * 1.5 - p} 0 ${h} Q ${-q} ${h * 0.5} ${p * 0.3} ${q * 0.4} Z`;
      case "database":
        return `M ${p * 0.3} ${curve} C 0 ${-curve / 3 - p} ${w} ${-curve / 3 + q} ${w - q * 0.3} ${curve} Q ${w + p} ${h * 0.5} ${w} ${h - curve} C ${w} ${h + curve / 3 + p} 0 ${h + curve / 3 - q} 0 ${h - curve} Q ${-p} ${h * 0.5} ${p * 0.3} ${curve} M ${p * 0.2} ${curve} C 0 ${curve * 2.3 + q} ${w} ${curve * 2.3 - p} ${w - q * 0.2} ${curve}`;
    }
  };
  return [build(d, d * 0.7), build(-d * 0.85, d * 0.55)];
}

function renderBaseShape(
  shape: FlowShape,
  w: number,
  h: number,
  svg: Pick<
    SVGProps<SVGElement>,
    "fill" | "stroke" | "strokeWidth" | "strokeLinejoin" | "strokeDasharray"
  >,
) {
  const slant = Math.min(15, w / 8);
  const curve = Math.min(12, h / 5);
  switch (shape) {
    case "terminal":
      return <rect width={w} height={h} rx={h / 2} {...svg} />;
    case "process":
      return <rect width={w} height={h} rx={Math.min(8, h / 6)} {...svg} />;
    case "decision":
      return (
        <polygon
          points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`}
          {...svg}
        />
      );
    case "data":
      return (
        <polygon
          points={`${slant},0 ${w},0 ${w - slant},${h} 0,${h}`}
          {...svg}
        />
      );
    case "document":
      return (
        <path
          d={`M0 0 H${w} V${h - curve / 2} C${w * 0.72} ${h + curve} ${w * 0.34} ${h - curve * 1.5} 0 ${h} Z`}
          {...svg}
        />
      );
    case "database":
      return (
        <g {...svg}>
          <path
            d={`M0 ${curve} C0 ${-curve / 3} ${w} ${-curve / 3} ${w} ${curve} V${h - curve} C${w} ${h + curve / 3} 0 ${h + curve / 3} 0 ${h - curve} Z`}
          />
          <path
            d={`M0 ${curve} C0 ${curve * 2.3} ${w} ${curve * 2.3} ${w} ${curve}`}
            fill="none"
          />
        </g>
      );
  }
}

export function FlowShapeView({
  shape,
  width: w,
  height: h,
  nodeStyle,
  gradientFrom,
  gradientTo,
  gradientId,
  fill,
  stroke,
  strokeWidth,
  strokeLinejoin,
  strokeDasharray,
}: {
  shape: FlowShape;
  width: number;
  height: number;
  nodeStyle?: FlowNodeStyle;
  gradientFrom?: string;
  gradientTo?: string;
  gradientId?: string;
} & Pick<
  SVGProps<SVGElement>,
  "fill" | "stroke" | "strokeWidth" | "strokeLinejoin" | "strokeDasharray"
>) {
  const effectiveFill =
    gradientFrom && gradientTo && gradientId ? `url(#${gradientId})` : fill;

  if (nodeStyle === "sketch") {
    const [primaryD, secondaryD] = sketchShapePaths(shape, w, h);
    const sw = typeof strokeWidth === "number" ? strokeWidth : Number(strokeWidth) || 1.6;
    return (
      <g>
        {renderBaseShape(shape, w, h, { fill: effectiveFill, stroke: "none" })}
        <g
          data-sketch-strokes="true"
          fill="none"
          stroke={stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={primaryD} strokeWidth={sw} />
          <path d={secondaryD} strokeWidth={Math.max(1, sw * 0.68)} opacity={0.55} />
        </g>
      </g>
    );
  }

  return (
    <>
      {gradientFrom && gradientTo && gradientId && (
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradientFrom} />
            <stop offset="100%" stopColor={gradientTo} />
          </linearGradient>
        </defs>
      )}
      {renderBaseShape(shape, w, h, {
        fill: effectiveFill,
        stroke,
        strokeWidth,
        strokeLinejoin,
        strokeDasharray,
      })}
    </>
  );
}

function measureTextWidth(text: string, cjkWidth = 14, asciiWidth = 7.6) {
  let width = 0;
  for (const ch of text) {
    width += /[^\x00-\x7f]/.test(ch) ? cjkWidth : asciiWidth;
  }
  return width;
}

function textLines(text: string, width: number, height: number) {
  const lines: string[] = [];
  const limit = Math.max(1, Math.floor(height / 17));
  let line = "",
    used = 0;
  for (const character of text) {
    const advance = /[^\x00-\x7f]/.test(character) ? 14 : 7.6;
    if (character === "\n" || (line && used + advance > width)) {
      lines.push(line);
      line = "";
      used = 0;
      if (lines.length === limit) {
        lines[limit - 1] =
          Array.from(lines[limit - 1])
            .slice(0, -1)
            .join("") + "…";
        return lines;
      }
    }
    if (character !== "\n") {
      line += character;
      used += advance;
    }
  }
  return [...lines, line];
}

export function FlowNodeView({
  node,
  dark,
}: {
  node: FlowNode;
  dark: boolean;
}) {
  const gradId = `flow-grad-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { width, height, shape, label } = node;
  const visual = flowNodeVisual(node.tone, node.style, dark);
  const maxWidth = Math.max(
    24,
    shape === "decision"
      ? width * 0.56
      : shape === "data"
        ? width - 32
        : width - 22,
  );
  const maxHeight =
    shape === "decision"
      ? height * 0.62
      : shape === "database"
        ? height - 20
        : height - 10;
  const lines = textLines(label, maxWidth, maxHeight);
  return (
    <g data-flow-style={node.style ?? "soft"}>
      <FlowShapeView
        shape={shape}
        width={width}
        height={height}
        nodeStyle={node.style}
        fill={visual.fill}
        stroke={visual.stroke}
        strokeWidth={visual.strokeWidth}
        strokeDasharray={visual.strokeDasharray}
        gradientFrom={visual.gradientFrom}
        gradientTo={visual.gradientTo}
        gradientId={gradId}
        strokeLinejoin="round"
      />
      <text
        fill={visual.textColor}
        fontSize="13.5"
        fontWeight="550"
        textAnchor="middle"
        dominantBaseline="central"
        pointerEvents="none"
      >
        {lines.map((line, i) => (
          <tspan
            key={i}
            x={width / 2}
            y={
              height / 2 +
              (i - (lines.length - 1) / 2) * 17 +
              (shape === "database" ? Math.min(7, height / 11) : 0)
            }
          >
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

export type FlowEdgeLayout = NonNullable<
  ReturnType<typeof flowEdgeGeometry>
> & {
  edge: FlowEdge;
};

function edgeLabelLayout(label: string) {
  const maxLineWidth = 220;
  const lines: string[] = [];
  let widest = 0;
  for (const rawLine of label.replace(/\r\n?/g, "\n").split("\n")) {
    if (!rawLine) {
      lines.push("");
      continue;
    }
    let current = "";
    let used = 0;
    for (const ch of rawLine) {
      const adv = /[^\x00-\x7f]/.test(ch) ? 12 : 6.8;
      if (current && used + adv > maxLineWidth) {
        lines.push(current);
        widest = Math.max(widest, used);
        current = ch;
        used = adv;
      } else {
        current += ch;
        used += adv;
      }
    }
    lines.push(current);
    widest = Math.max(widest, used);
  }
  const lineHeight = 15;
  const width = Math.max(28, Math.ceil(widest) + 16);
  const height = Math.max(22, lines.length * lineHeight + 8);
  return { lines, width, height, lineHeight };
}

export function flowLayout(data: FlowchartData) {
  const nodes = new Map(data.nodes.map((node) => [node.id, node]));
  const resolver = createFlowGeometryResolver(nodes);
  const edges: FlowEdgeLayout[] = data.edges.flatMap((edge) => {
    const geom = flowEdgeGeometry(edge, nodes, resolver);
    return geom ? [{ edge, ...geom }] : [];
  });
  const points = [
    ...data.nodes.flatMap((node) => [
      { x: node.x, y: node.y },
      { x: node.x + node.width, y: node.y + node.height },
    ]),
    ...edges.flatMap(({ edge, bounds: edgeBounds, midpoint }) => {
      const box = [
        { x: edgeBounds.x, y: edgeBounds.y },
        {
          x: edgeBounds.x + edgeBounds.width,
          y: edgeBounds.y + edgeBounds.height,
        },
      ];
      if (edge.label) {
        const pill = edgeLabelLayout(edge.label);
        const halfW = pill.width / 2 + 4;
        const halfH = pill.height / 2 + 4;
        box.push(
          { x: midpoint.x - halfW, y: midpoint.y - halfH },
          { x: midpoint.x + halfW, y: midpoint.y + halfH },
        );
      }
      return box;
    }),
  ];
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const bounds = points.length
    ? { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    : { x: 0, y: 0, width: 1, height: 1 };
  return { edges, bounds };
}

export function FlowEdgeView({
  layout,
  dark,
  selected,
  hit,
  markerId = "flow-preview-arrow",
}: {
  layout: FlowEdgeLayout;
  dark: boolean;
  selected?: boolean;
  hit?: boolean;
  markerId?: string;
}) {
  const { d, hitD, midpoint, edge } = layout;
  const ink = selected
    ? dark
      ? "#60a5fa"
      : "#2563eb"
    : dark
      ? "#94a3b8"
      : "#64748b";
  const pill = edge.label ? edgeLabelLayout(edge.label) : undefined;
  return (
    <>
      {hit && <path d={hitD} className="flow-edge-hit" />}
      <path
        d={d}
        stroke={ink}
        strokeWidth={selected ? 2.6 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={edge.alwaysFlow ? "8 6" : undefined}
        fill="none"
        {...connectionMarkers(edge.arrowheads ?? "end", markerId)}
      />
      {pill && (
        <g pointerEvents="none">
          <rect
            x={midpoint.x - pill.width / 2}
            y={midpoint.y - pill.height / 2}
            width={pill.width}
            height={pill.height}
            rx={11}
            fill={dark ? "#1a253a" : "#ffffff"}
            stroke={selected ? ink : dark ? "#454e5e" : "#d5dae4"}
            strokeWidth={1}
          />
          <text
            x={midpoint.x}
            y={midpoint.y}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize="11.5"
            fontWeight="600"
            fill={dark ? "#e2e8f0" : "#334155"}
          >
            {pill.lines.map((line, i) => (
              <tspan
                key={i}
                x={midpoint.x}
                y={
                  midpoint.y +
                  (i - (pill.lines.length - 1) / 2) * pill.lineHeight
                }
              >
                {line || " "}
              </tspan>
            ))}
          </text>
        </g>
      )}
    </>
  );
}

export function FlowArtwork({
  data,
  layout = flowLayout(data),
  dark,
  markerId = "flow-preview-arrow",
  renderNode,
  renderEdge,
}: {
  data: FlowchartData;
  layout?: ReturnType<typeof flowLayout>;
  dark: boolean;
  markerId?: string;
  renderNode?: (node: FlowNode, contents: ReactNode) => ReactNode;
  renderEdge?: (layout: FlowEdgeLayout) => ReactNode;
}) {
  return (
    <>
      {layout.edges.map((entry) =>
        renderEdge ? (
          renderEdge(entry)
        ) : (
          <FlowEdgeView
            key={entry.edge.id}
            layout={entry}
            dark={dark}
            markerId={markerId}
          />
        ),
      )}
      {data.nodes.map((node) => (
        <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
          {renderNode ? (
            renderNode(node, <FlowNodeView node={node} dark={dark} />)
          ) : (
            <FlowNodeView node={node} dark={dark} />
          )}
        </g>
      ))}
    </>
  );
}

export const FlowchartPreview = memo(function FlowchartPreview({
  text,
}: {
  text: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const fullContentExport = useContext(FullContentExportContext);
  const dark = useDarkTheme() && !fullContentExport;
  const data = useMemo(() => {
    try {
      return parseFlowchart(text);
    } catch {
      return undefined;
    }
  }, [text]);
  if (!data?.nodes.length)
    return (
      <div className="flow-preview flow-preview-empty">
        {tr(data ? "空流程图" : "流程图数据无效")}
      </div>
    );
  const layout = flowLayout(data);
  const { x, y, width, height } = layout.bounds;
  const markerId = `flow-preview-arrow-${uid}`;
  const edgeColor = dark ? "#94a3b8" : "#64748b";
  return (
    <svg
      className="flow-preview"
      role="img"
      aria-label={tr("流程图")}
      viewBox={`${x - 18} ${y - 18} ${width + 36} ${height + 36}`}
    >
      <defs>
        <ConnectionArrow id={markerId} size={9} color={edgeColor} />
      </defs>
      <FlowArtwork
        data={data}
        layout={layout}
        dark={dark}
        markerId={markerId}
      />
    </svg>
  );
});
