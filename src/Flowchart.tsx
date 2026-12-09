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
  type FlowShape,
  type FlowTone,
} from "./flowchartData";
import {
  createFlowGeometryResolver,
  flowEdgeGeometry,
} from "./flowchartGeometry";
import "./styles/features/flowchart.css";

const palettes: Record<
  FlowTone,
  { light: [string, string]; dark: [string, string] }
> = {
  neutral: { light: ["#f8fafc", "#94a3b8"], dark: ["#263143", "#7b8ba5"] },
  blue: { light: ["#eff6ff", "#60a5fa"], dark: ["#1e3459", "#60a5fa"] },
  mint: { light: ["#ecfdf5", "#34d399"], dark: ["#1a3d33", "#4ade80"] },
  amber: { light: ["#fffbeb", "#f59e0b"], dark: ["#443219", "#fbbf24"] },
  violet: { light: ["#f5f3ff", "#a78bfa"], dark: ["#352854", "#a78bfa"] },
  rose: { light: ["#fff1f2", "#fb7185"], dark: ["#4a2533", "#fb7185"] },
};

export const flowPalette = (tone: FlowTone, dark: boolean) => {
  const [fill, stroke] = palettes[tone][dark ? "dark" : "light"];
  return { fill, stroke };
};

export function FlowShapeView({
  shape,
  width: w,
  height: h,
  ...svg
}: { shape: FlowShape; width: number; height: number } & Pick<
  SVGProps<SVGElement>,
  "fill" | "stroke" | "strokeWidth" | "strokeLinejoin"
>) {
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
  const { width, height, shape, label } = node;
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
    <>
      <FlowShapeView
        shape={shape}
        width={width}
        height={height}
        {...flowPalette(node.tone, dark)}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <text
        fill={dark ? "#f1f5f9" : "#0f172a"}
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
    </>
  );
}

export type FlowEdgeLayout = NonNullable<
  ReturnType<typeof flowEdgeGeometry>
> & {
  edge: FlowEdge;
};

function labelPillWidth(label: string) {
  const display = textLines(label.replaceAll("\n", " "), 128, 17)[0] || "";
  return {
    display,
    width: Math.max(28, Math.min(148, Math.ceil(measureTextWidth(display, 12, 6.8)) + 16)),
  };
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
        const halfW = labelPillWidth(edge.label).width / 2 + 4;
        box.push(
          { x: midpoint.x - halfW, y: midpoint.y - 12 },
          { x: midpoint.x + halfW, y: midpoint.y + 12 },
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
  const pill = edge.label ? labelPillWidth(edge.label) : undefined;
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
            y={midpoint.y - 11}
            width={pill.width}
            height={22}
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
            {pill.display}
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
