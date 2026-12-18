import { inflateSync, strFromU8 } from "fflate";
import { flowNodeVisual } from "./Flowchart";
import {
  FLOW_LIMITS,
  FLOW_NODE_STYLES,
  FLOW_SHAPES,
  FLOW_TONES,
  parseFlowchart,
  serializeFlowchart,
  type FlowchartData,
  type FlowEdge,
  type FlowNode,
  type FlowNodeStyle,
  type FlowPoint,
  type FlowPort,
  type FlowShape,
  type FlowSide,
  type FlowTone,
} from "./flowchartData";
import { resolveEdgeSides } from "./flowchartGeometry";

const MAX_DRAWIO_BYTES = 5_000_000;
const MAX_INFLATED_BYTES = 10_000_000;

export function isDrawioFileName(name: string): boolean {
  return /\.(?:drawio|drawio\.xml|drawio\.svg)$/i.test(name);
}

export function isDrawioContent(text: string): boolean {
  const head = text.slice(0, 8192);
  if (
    /^\s*(?:<\?xml\b[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:mxfile|mxGraphModel)\b/i.test(
      head,
    )
  ) {
    return true;
  }
  return /<svg\b[^>]*\bcontent\s*=\s*(?:"[^"]*(?:mxfile|mxGraphModel)|'[^']*(?:mxfile|mxGraphModel))/i.test(
    head,
  );
}

export function formatExportTimestamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

export function cleanFlowchartName(title?: string): string {
  return (title || "")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim()
    .replace(/\.(?:drawio\.xml|drawio\.svg|drawio|xml|svg)$/i, "")
    .trim();
}

export function flowchartExportBaseName(
  title?: string,
  typeLabel = "流程图",
  now = new Date(),
): string {
  const type = cleanFlowchartName(typeLabel) || "流程图";
  const name = cleanFlowchartName(title);
  const normalizedName =
    name &&
    name.toLowerCase() !== type.toLowerCase() &&
    name !== "流程图" &&
    name.toLowerCase() !== "flowchart"
      ? name
      : "";
  const stamp = formatExportTimestamp(now);
  return normalizedName ? `${type}-${normalizedName}-${stamp}` : `${type}-${stamp}`;
}

export function drawioDownloadName(
  title?: string,
  typeLabel = "流程图",
  now = new Date(),
): string {
  return `${flowchartExportBaseName(title, typeLabel, now)}.drawio`;
}

export function drawioCardTitle(fileName: string, fallback: string): string {
  const stem = fileName
    .trim()
    .replace(/\.(?:drawio\.xml|drawio\.svg|drawio|xml|svg)$/i, "")
    .trim();
  return stem || fallback;
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replace(/\r\n|\r|\n/g, "&#xa;");
}

function shapeToDrawioStyle(shape: FlowShape): string {
  switch (shape) {
    case "terminal":
      return "rounded=1;whiteSpace=wrap;html=0;arcSize=50;";
    case "process":
      return "rounded=1;whiteSpace=wrap;html=0;arcSize=14;";
    case "decision":
      return "rhombus;whiteSpace=wrap;html=0;";
    case "data":
      return "shape=parallelogram;perimeter=parallelogramPerimeter;whiteSpace=wrap;html=0;fixedSize=1;";
    case "document":
      return "shape=document;whiteSpace=wrap;html=0;boundedLbl=1;";
    case "database":
      return "shape=cylinder3;whiteSpace=wrap;html=0;boundedLbl=1;backgroundOutline=1;size=15;";
  }
}

function sideCoords(side: FlowSide): [number, number] {
  switch (side) {
    case "n":
      return [0.5, 0];
    case "e":
      return [1, 0.5];
    case "s":
      return [0.5, 1];
    case "w":
      return [0, 0.5];
  }
}

export function exportFlowchartDrawio(
  data: FlowchartData,
  title = "流程图",
): string {
  const nodeMap = new Map(data.nodes.map((node) => [node.id, node]));
  const cellIds = new Map<string, string>();
  data.nodes.forEach((node, index) => {
    cellIds.set(node.id, `n-${index + 1}`);
  });

  const cells: string[] = ['<mxCell id="0" />', '<mxCell id="1" parent="0" />'];

  for (const node of data.nodes) {
    const id = cellIds.get(node.id)!;
    const visual = flowNodeVisual(node.tone, node.style, false);
    const fillColor =
      node.style === "outline" || node.style === "dashed" ? "none" : visual.fill;
    const fontColor = visual.textColor === "#ffffff" ? "#ffffff" : "#0f172a";
    const extraStyle =
      (node.style === "dashed" ? "dashed=1;" : "") +
      (node.style === "gradient" && visual.gradientTo
        ? `gradientColor=${visual.gradientTo};`
        : "") +
      (node.style === "sketch" ? "sketch=1;" : "") +
      (node.style && node.style !== "soft" ? `yuaStyle=${node.style};` : "");
    const style =
      shapeToDrawioStyle(node.shape) +
      `fillColor=${fillColor};strokeColor=${visual.stroke};fontColor=${fontColor};${extraStyle}yuaShape=${node.shape};yuaTone=${node.tone};`;
    cells.push(
      `<mxCell id="${id}" value="${escapeXmlAttr(node.label)}" style="${escapeXmlAttr(style)}" vertex="1" parent="1"><mxGeometry x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" as="geometry" /></mxCell>`,
    );
  }

  data.edges.forEach((edge, index) => {
    const source = nodeMap.get(edge.from.node);
    const target = nodeMap.get(edge.to.node);
    const sourceCellId = cellIds.get(edge.from.node);
    const targetCellId = cellIds.get(edge.to.node);
    if (!source || !target || !sourceCellId || !targetCellId) return;

    const { fromSide, toSide } = resolveEdgeSides(
      source,
      target,
      edge.from.side,
      edge.to.side,
    );
    const [exitX, exitY] = sideCoords(fromSide);
    const [entryX, entryY] = sideCoords(toSide);

    const routingStyle =
      edge.routing === "curve"
        ? "edgeStyle=orthogonalEdgeStyle;curved=1;orthogonalLoop=1;jettySize=auto;"
        : "edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;";
    const arrowheads = edge.arrowheads ?? "end";
    const arrowStyle =
      arrowheads === "both"
        ? "endArrow=classic;startArrow=classic;"
        : arrowheads === "none"
          ? "endArrow=none;startArrow=none;"
          : "endArrow=classic;startArrow=none;";
    const flowStyle = edge.alwaysFlow ? "dashed=1;flowAnimation=1;" : "";
    const selectionStyle =
      edge.selectionEffect === "flow" ? "yuaSelectionEffect=flow;" : "";

    const style =
      routingStyle +
      `exitX=${exitX};exitY=${exitY};exitDx=0;exitDy=0;entryX=${entryX};entryY=${entryY};entryDx=0;entryDy=0;` +
      arrowStyle +
      flowStyle +
      selectionStyle +
      "html=0;strokeColor=#64748b;fontColor=#334155;";

    const geomAttr =
      edge.label && edge.labelPosition !== undefined
        ? ` x="${((edge.labelPosition - 0.5) * 2).toFixed(4)}"`
        : "";
    const geomXml = edge.waypoints?.length
      ? `<mxGeometry${geomAttr} relative="1" as="geometry"><Array as="points">${edge.waypoints
          .map((p) => `<mxPoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`)
          .join("")}</Array></mxGeometry>`
      : `<mxGeometry${geomAttr} relative="1" as="geometry" />`;
    cells.push(
      `<mxCell id="e-${index + 1}" value="${escapeXmlAttr(edge.label)}" style="${escapeXmlAttr(style)}" edge="1" parent="1" source="${sourceCellId}" target="${targetCellId}">${geomXml}</mxCell>`,
    );
  });

  const safeTitle = escapeXmlAttr(title.trim() || "Flowchart");
  const diagramId = `d-${crypto.randomUUID().slice(0, 8)}`;
  const modified = new Date().toISOString();
  return (
    `<mxfile host="yua-canvas" modified="${escapeXmlAttr(modified)}" version="24.7.17" type="device">` +
    `<diagram id="${diagramId}" name="${safeTitle}">` +
    `<mxGraphModel dx="1000" dy="600" grid="1" gridSize="8" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="827" pageHeight="1169" math="0" shadow="0">` +
    `<root>${cells.join("")}</root>` +
    `</mxGraphModel>` +
    `</diagram>` +
    `</mxfile>`
  );
}

function parseXmlDocument(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("无法解析 draw.io 文件");
  }
  return doc;
}

function decodeDiagramPayload(raw: string): Element | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("<")) {
    try {
      const doc = parseXmlDocument(trimmed);
      return doc.documentElement.tagName === "mxGraphModel"
        ? doc.documentElement
        : doc.querySelector("mxGraphModel");
    } catch {
      return null;
    }
  }

  const compact = trimmed.replace(/\s+/g, "");
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const inflated = inflateSync(bytes);
    if (inflated.byteLength > MAX_INFLATED_BYTES) {
      throw new Error("draw.io 文件过大");
    }
    const decoded = decodeURIComponent(strFromU8(inflated));
    const doc = parseXmlDocument(decoded);
    return doc.documentElement.tagName === "mxGraphModel"
      ? doc.documentElement
      : doc.querySelector("mxGraphModel");
  } catch (error) {
    if (error instanceof Error && error.message === "draw.io 文件过大") {
      throw error;
    }
  }

  try {
    const uriDecoded = decodeURIComponent(trimmed);
    if (uriDecoded.trim().startsWith("<")) {
      const doc = parseXmlDocument(uriDecoded);
      return doc.documentElement.tagName === "mxGraphModel"
        ? doc.documentElement
        : doc.querySelector("mxGraphModel");
    }
  } catch {
    // Fall through
  }
  return null;
}

function extractGraphModel(xml: string, depth = 0): Element {
  if (depth > 3) throw new Error("无法解析 draw.io 文件");
  const doc = parseXmlDocument(xml);
  const rootEl = doc.documentElement;
  const tag = rootEl.localName || rootEl.tagName;

  if (tag === "svg") {
    const embedded = rootEl.getAttribute("content");
    if (!embedded) throw new Error("无法解析 draw.io 文件");
    return extractGraphModel(embedded, depth + 1);
  }

  if (tag === "mxGraphModel") {
    return rootEl;
  }

  if (tag === "mxfile") {
    const diagrams = Array.from(rootEl.getElementsByTagName("diagram"));
    let firstModel: Element | null = null;
    for (const diagram of diagrams) {
      let model: Element | null = null;
      const direct = Array.from(diagram.children).find(
        (el) => (el.localName || el.tagName) === "mxGraphModel",
      );
      if (direct) {
        model = direct;
      } else {
        model = decodeDiagramPayload(diagram.textContent || "");
      }
      if (model) {
        if (!firstModel) firstModel = model;
        if (model.querySelector('mxCell[vertex="1"], object, UserObject')) {
          return model;
        }
      }
    }
    if (firstModel) return firstModel;
  }

  throw new Error("无法解析 draw.io 文件");
}

function parseStyleTokens(style: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of style.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) {
      map.set(trimmed, "");
    } else {
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
  }
  return map;
}

function classifyHexTone(
  hex: string | undefined,
  fallback: FlowTone,
): FlowTone {
  if (!hex || hex === "none" || hex === "default") return fallback;
  let clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    clean = clean
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }
  if (!/^[0-9a-f]{6}$/i.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return "neutral";
  const s = d / (1 - Math.abs(2 * l - 1));
  if (s < 0.15 || l > 0.97 || l < 0.08) return "neutral";
  let h =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h >= 330 || h < 20) return "rose";
  if (h < 65) return "amber";
  if (h < 175) return "mint";
  if (h < 250) return "blue";
  return "violet";
}

function mapDrawioShape(styleMap: Map<string, string>): FlowShape {
  const yuaShape = styleMap.get("yuaShape");
  if (yuaShape && Object.hasOwn(FLOW_SHAPES, yuaShape)) {
    return yuaShape as FlowShape;
  }
  const shape = (styleMap.get("shape") || "").toLowerCase();
  if (
    styleMap.has("rhombus") ||
    shape === "rhombus" ||
    shape === "mxgraph.flowchart.decision" ||
    shape.endsWith(".decision")
  ) {
    return "decision";
  }
  if (
    styleMap.has("parallelogram") ||
    shape === "parallelogram" ||
    shape.includes("parallelogram") ||
    shape === "mxgraph.flowchart.data"
  ) {
    return "data";
  }
  if (
    styleMap.has("document") ||
    shape === "document" ||
    shape === "mxgraph.flowchart.document"
  ) {
    return "document";
  }
  if (
    styleMap.has("cylinder") ||
    styleMap.has("cylinder3") ||
    styleMap.has("datastore") ||
    shape === "cylinder" ||
    shape === "cylinder3" ||
    shape === "datastore" ||
    shape === "mxgraph.flowchart.database"
  ) {
    return "database";
  }
  const arcSize = Number(styleMap.get("arcSize"));
  if (
    styleMap.has("ellipse") ||
    shape === "ellipse" ||
    shape.includes("terminator") ||
    shape.includes("start") ||
    (styleMap.get("rounded") === "1" && Number.isFinite(arcSize) && arcSize >= 40)
  ) {
    return "terminal";
  }
  return "process";
}

function mapDrawioTone(styleMap: Map<string, string>, shape: FlowShape): FlowTone {
  const yuaTone = styleMap.get("yuaTone");
  if (yuaTone && Object.hasOwn(FLOW_TONES, yuaTone)) {
    return yuaTone as FlowTone;
  }
  const fill = styleMap.get("fillColor");
  if (fill && fill !== "none" && fill !== "default") {
    return classifyHexTone(fill, FLOW_SHAPES[shape].tone);
  }
  const stroke = styleMap.get("strokeColor");
  if (stroke && stroke !== "none" && stroke !== "default") {
    return classifyHexTone(stroke, FLOW_SHAPES[shape].tone);
  }
  return FLOW_SHAPES[shape].tone;
}

function mapDrawioStyle(styleMap: Map<string, string>): FlowNodeStyle | undefined {
  const explicit = styleMap.get("yuaStyle");
  if (explicit && Object.hasOwn(FLOW_NODE_STYLES, explicit)) {
    return explicit === "soft" ? undefined : (explicit as FlowNodeStyle);
  }
  if (styleMap.get("sketch") === "1") return "sketch";
  const grad = styleMap.get("gradientColor");
  if (grad && grad !== "none" && grad !== "default") return "gradient";
  if (styleMap.get("dashed") === "1") return "dashed";
  if (styleMap.get("fillColor") === "none") return "outline";
  const fontColor = styleMap.get("fontColor")?.toLowerCase();
  const fill = styleMap.get("fillColor");
  if (
    fill &&
    fill !== "none" &&
    fill !== "default" &&
    (fontColor === "#ffffff" || fontColor === "#fff")
  ) {
    return "solid";
  }
  return undefined;
}

function extractDrawioLabel(
  raw: string,
  isHtml: boolean,
  maxLength: number,
): string {
  if (!raw) return "";
  const looksHtml =
    isHtml ||
    /<(?:br|div|p|span|b|strong|i|em|u|ul|ol|li|font|a|h[1-6])\b[^>]*>/i.test(
      raw,
    ) ||
    /&(?:nbsp|lt|gt|amp|quot|#\d+|#x[\da-f]+);/i.test(raw);
  if (!looksHtml) {
    return raw.replace(/\r\n|\r/g, "\n").trim().slice(0, maxLength);
  }
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc.querySelectorAll("script, style").forEach((el) => el.remove());
  doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  doc.querySelectorAll("div, p, li, tr, h1, h2, h3, h4, h5, h6").forEach((el) => {
    if (el.previousSibling) el.before("\n");
  });
  const text = (doc.body.textContent || "")
    .replaceAll("\u00a0", " ")
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.slice(0, maxLength);
}

function parsePortSide(
  xRaw: string | undefined,
  yRaw: string | undefined,
): FlowSide | undefined {
  if (xRaw === undefined || yRaw === undefined) return undefined;
  const x = Number(xRaw);
  const y = Number(yRaw);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  if (y <= 0.15) return "n";
  if (y >= 0.85) return "s";
  if (x <= 0.15) return "w";
  if (x >= 0.85) return "e";
  return undefined;
}

type RawGeom = {
  x: number;
  y: number;
  width: number;
  height: number;
  relative: boolean;
  points?: FlowPoint[];
};

type RawCell = {
  id: string;
  parent: string;
  value: string;
  style: string;
  styleMap: Map<string, string>;
  vertex: boolean;
  edge: boolean;
  source: string;
  target: string;
  geom: RawGeom;
};

export function parseDrawioFlowchart(text: string): FlowchartData {
  if (text.length > MAX_DRAWIO_BYTES) {
    throw new Error("draw.io 文件过大");
  }
  const model = extractGraphModel(text);
  const root =
    Array.from(model.children).find(
      (el) => (el.localName || el.tagName) === "root",
    ) || model.querySelector("root");
  if (!root) {
    throw new Error("无法解析 draw.io 文件");
  }

  const rawCells: RawCell[] = [];
  const cellById = new Map<string, RawCell>();

  for (const child of Array.from(root.children)) {
    const tag = child.localName || child.tagName;
    let mxCell: Element | null = null;
    let id = "";
    let value = "";
    if (tag === "mxCell") {
      mxCell = child;
      id = child.getAttribute("id") || "";
      value = child.getAttribute("value") || "";
    } else if (tag === "object" || tag === "UserObject") {
      mxCell = Array.from(child.children).find(
        (el) => (el.localName || el.tagName) === "mxCell",
      ) || null;
      if (!mxCell) continue;
      id = child.getAttribute("id") || mxCell.getAttribute("id") || "";
      value =
        child.getAttribute("label") ?? mxCell.getAttribute("value") ?? "";
    } else {
      continue;
    }

    const style = mxCell.getAttribute("style") || "";
    const geomEl = Array.from(mxCell.children).find(
      (el) => (el.localName || el.tagName) === "mxGeometry",
    );
    const num = (attr: string) => {
      const v = Number(geomEl?.getAttribute(attr));
      return Number.isFinite(v) ? v : 0;
    };
    let points: FlowPoint[] | undefined;
    if (geomEl) {
      const pointsArray = Array.from(geomEl.children).find(
        (el) =>
          (el.localName || el.tagName) === "Array" &&
          el.getAttribute("as") === "points",
      );
      if (pointsArray) {
        const parsed = Array.from(pointsArray.children)
          .filter((el) => (el.localName || el.tagName) === "mxPoint")
          .map((ptEl) => ({
            x: Number(ptEl.getAttribute("x")),
            y: Number(ptEl.getAttribute("y")),
          }))
          .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
        if (parsed.length) points = parsed;
      }
    }
    const record: RawCell = {
      id,
      parent: mxCell.getAttribute("parent") || "",
      value,
      style,
      styleMap: parseStyleTokens(style),
      vertex: mxCell.getAttribute("vertex") === "1",
      edge: mxCell.getAttribute("edge") === "1",
      source: mxCell.getAttribute("source") || "",
      target: mxCell.getAttribute("target") || "",
      geom: {
        x: num("x"),
        y: num("y"),
        width: num("width"),
        height: num("height"),
        relative: geomEl?.getAttribute("relative") === "1",
        ...(points ? { points } : {}),
      },
    };
    rawCells.push(record);
    if (id) cellById.set(id, record);
  }

  const edgeIds = new Set(
    rawCells.filter((cell) => cell.edge && cell.id).map((cell) => cell.id),
  );

  // Collect edgeLabel child cells mapped to their parent edge ID.
  const childEdgeLabels = new Map<string, { label: string; relX?: number }>();
  for (const cell of rawCells) {
    if (!cell.vertex) continue;
    const isEdgeLabel =
      edgeIds.has(cell.parent) ||
      (cell.styleMap.has("edgeLabel") && edgeIds.has(cell.parent));
    if (!isEdgeLabel) continue;
    const textLabel = extractDrawioLabel(
      cell.value,
      cell.styleMap.get("html") === "1",
      FLOW_LIMITS.edgeLabel,
    );
    if (!textLabel) continue;
    const relX =
      cell.geom.relative && Number.isFinite(cell.geom.x) && cell.geom.x >= -1 && cell.geom.x <= 1
        ? cell.geom.x
        : undefined;
    const prev = childEdgeLabels.get(cell.parent);
    if (prev) {
      childEdgeLabels.set(cell.parent, {
        label: `${prev.label} ${textLabel}`.trim().slice(0, FLOW_LIMITS.edgeLabel),
        relX: prev.relX ?? relX,
      });
    } else {
      childEdgeLabels.set(cell.parent, { label: textLabel, relX });
    }
  }

  const clampPos = (v: number) =>
    Math.max(-FLOW_LIMITS.position, Math.min(FLOW_LIMITS.position, Math.round(v)));
  const clampSize = (v: number, fallback: number) =>
    Math.max(36, Math.min(2000, Math.round(v > 0 ? v : fallback)));

  const nodeIdMap = new Map<string, string>();
  const nodes: FlowNode[] = [];
  const nodeMap = new Map<string, FlowNode>();

  for (const cell of rawCells) {
    if (!cell.vertex || !cell.id) continue;
    if (edgeIds.has(cell.parent) || cell.styleMap.has("edgeLabel")) continue;
    if (nodes.length >= FLOW_LIMITS.nodes) break;

    const label = extractDrawioLabel(
      cell.value,
      cell.styleMap.get("html") === "1",
      FLOW_LIMITS.label,
    );
    // Skip pure invisible container groups with no label.
    if (!label && cell.styleMap.get("group") === "") continue;

    // Resolve nested group/container coordinates relative to root layer.
    let absX = cell.geom.x;
    let absY = cell.geom.y;
    let parentId = cell.parent;
    const visited = new Set<string>([cell.id]);
    while (parentId && parentId !== "0" && parentId !== "1" && !visited.has(parentId)) {
      visited.add(parentId);
      const parentCell = cellById.get(parentId);
      if (!parentCell) break;
      if (parentCell.vertex && !parentCell.geom.relative) {
        absX += parentCell.geom.x;
        absY += parentCell.geom.y;
      }
      parentId = parentCell.parent;
    }

    const shape = mapDrawioShape(cell.styleMap);
    const tone = mapDrawioTone(cell.styleMap, shape);
    const style = mapDrawioStyle(cell.styleMap);
    const defaults = FLOW_SHAPES[shape];
    const id = crypto.randomUUID();
    const node: FlowNode = {
      id,
      shape,
      tone,
      ...(style ? { style } : {}),
      label,
      x: clampPos(absX),
      y: clampPos(absY),
      width: clampSize(cell.geom.width, defaults.width),
      height: clampSize(cell.geom.height, defaults.height),
    };
    nodeIdMap.set(cell.id, id);
    nodes.push(node);
    nodeMap.set(id, node);
  }

  const edges: FlowEdge[] = [];
  const edgeKeys = new Set<string>();

  for (const cell of rawCells) {
    if (!cell.edge) continue;
    if (edges.length >= FLOW_LIMITS.edges) break;
    const sourceNodeId = nodeIdMap.get(cell.source);
    const targetNodeId = nodeIdMap.get(cell.target);
    if (!sourceNodeId || !targetNodeId || sourceNodeId === targetNodeId) continue;

    const childLabel = cell.id ? childEdgeLabels.get(cell.id) : undefined;
    const directLabel = extractDrawioLabel(
      cell.value,
      cell.styleMap.get("html") === "1",
      FLOW_LIMITS.edgeLabel,
    );
    const label = directLabel || childLabel?.label || "";

    let fromPort: FlowPort = {
      node: sourceNodeId,
      side: parsePortSide(cell.styleMap.get("exitX"), cell.styleMap.get("exitY")),
    };
    let toPort: FlowPort = {
      node: targetNodeId,
      side: parsePortSide(cell.styleMap.get("entryX"), cell.styleMap.get("entryY")),
    };

    const rawRelX =
      cell.geom.relative &&
      Number.isFinite(cell.geom.x) &&
      cell.geom.x !== 0 &&
      cell.geom.x >= -1 &&
      cell.geom.x <= 1
        ? cell.geom.x
        : childLabel?.relX;
    let labelPosition =
      label && rawRelX !== undefined
        ? Math.max(0.05, Math.min(0.95, Number((rawRelX / 2 + 0.5).toFixed(4))))
        : undefined;

    const endArrow = cell.styleMap.get("endArrow");
    const startArrow = cell.styleMap.get("startArrow");
    const hasEnd = endArrow !== "none";
    const hasStart = !!startArrow && startArrow !== "none";
    let waypoints = cell.geom.points?.length
      ? cell.geom.points.map((pt) => ({
          x: clampPos(pt.x),
          y: clampPos(pt.y),
        }))
      : undefined;

    let arrowheads: FlowEdge["arrowheads"] = "end";
    if (hasStart && hasEnd) {
      arrowheads = "both";
    } else if (!hasStart && !hasEnd) {
      arrowheads = "none";
    } else if (hasStart && !hasEnd) {
      const tmp = fromPort;
      fromPort = toPort;
      toPort = tmp;
      if (labelPosition !== undefined) {
        labelPosition = Number((1 - labelPosition).toFixed(4));
      }
      waypoints = waypoints ? [...waypoints].reverse() : undefined;
      arrowheads = "end";
    }

    const edgeKey = `${fromPort.node}:${fromPort.side ?? ""}->${toPort.node}:${toPort.side ?? ""}`;
    if (edgeKeys.has(edgeKey)) continue;
    edgeKeys.add(edgeKey);

    const edge: FlowEdge = {
      id: crypto.randomUUID(),
      from: fromPort,
      to: toPort,
      label,
    };
    if (labelPosition !== undefined) edge.labelPosition = labelPosition;
    if (cell.styleMap.get("curved") === "1") edge.routing = "curve";
    if (arrowheads !== "end") edge.arrowheads = arrowheads;
    if (
      cell.styleMap.get("dashed") === "1" ||
      cell.styleMap.get("flowAnimation") === "1"
    ) {
      edge.alwaysFlow = true;
    }
    if (cell.styleMap.get("yuaSelectionEffect") === "flow") {
      edge.selectionEffect = "flow";
    }
    if (waypoints?.length) {
      edge.waypoints = waypoints;
    }
    edges.push(edge);
  }

  return parseFlowchart(serializeFlowchart({ version: 1, nodes, edges }));
}
