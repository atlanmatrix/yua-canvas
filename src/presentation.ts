export type DisplayMode = "small" | "medium" | "large" | "custom";
export const FONT_FAMILIES = [
  "monospace",
  "system-ui",
  "serif",
  "Georgia",
] as const;
export type TextStyle = {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  color?: string;
  backgroundColor?: string;
};
export type TextRun = { from: number; to: number; style: TextStyle };
export function textSegments(
  text: string,
  runs?: TextRun[],
  base: TextStyle = {},
) {
  const segments: { text: string; style: TextStyle }[] = [];
  let offset = 0;
  for (const run of runs || []) {
    if (offset < run.from)
      segments.push({ text: text.slice(offset, run.from), style: base });
    segments.push({
      text: text.slice(run.from, run.to),
      style: { ...base, ...run.style },
    });
    offset = run.to;
  }
  if (offset < text.length)
    segments.push({ text: text.slice(offset), style: base });
  return segments;
}
export type Stroke = {
  id: string;
  color: string;
  width: number;
  points: { x: number; y: number }[];
};
export type CardStroke = Stroke & {
  page?: number;
  refWidth?: number;
};
const hex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const finite = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e7;
export function validPresentation(value: any, group = false): boolean {
  if (!value || typeof value !== "object") return false;
  if (
    value.displayMode !== undefined &&
    !(
      group ? ["flat", "list"] : ["small", "medium", "large", "custom"]
    ).includes(value.displayMode)
  )
    return false;
  if (value.masked !== undefined && typeof value.masked !== "boolean")
    return false;
  if (
    value.remark !== undefined &&
    (typeof value.remark !== "string" || value.remark.length > 10000)
  )
    return false;
  if (group)
    return (
      value.activeCard === undefined || typeof value.activeCard === "string"
    );
  for (const k of ["previewWidth", "previewHeight"])
    if (value[k] !== undefined && (!finite(value[k]) || value[k] <= 0))
      return false;
  const size = value.customSize;
  if (size !== undefined || value.displayMode === "custom") {
    if (
      !size ||
      !finite(size.width) ||
      size.width <= 0 ||
      !finite(size.height) ||
      size.height <= 0 ||
      (size.base !== undefined && size.base !== "large")
    )
      return false;
  }
  const s = value.textStyle;
  if (
    value.contentAspectRatio !== undefined &&
    (!Number.isFinite(value.contentAspectRatio) ||
      value.contentAspectRatio < 0.001 ||
      value.contentAspectRatio > 1000)
  )
    return false;
  if (value.textRuns !== undefined) {
    let end = 0;
    if (
      value.kind !== "text" ||
      !Array.isArray(value.textRuns) ||
      typeof value.text !== "string" ||
      !value.textRuns.every((r: TextRun) => {
        if (
          !r ||
          !Number.isInteger(r.from) ||
          !Number.isInteger(r.to) ||
          r.from < end ||
          r.from >= r.to ||
          r.to > value.text.length ||
          !r.style ||
          !validPresentation({ textStyle: r.style })
        )
          return false;
        end = r.to;
        return true;
      })
    )
      return false;
  }
  return (
    s === undefined ||
    (!!s &&
      typeof s === "object" &&
      !Array.isArray(s) &&
      (s.fontFamily === undefined || FONT_FAMILIES.includes(s.fontFamily)) &&
      (s.fontSize === undefined ||
        (Number.isFinite(s.fontSize) && s.fontSize >= 8 && s.fontSize <= 96)) &&
      (s.color === undefined || hex(s.color)) &&
      (s.backgroundColor === undefined || hex(s.backgroundColor)) &&
      ["bold", "italic", "underline", "strikethrough"].every(
        (k) => s[k] === undefined || typeof s[k] === "boolean",
      ))
  );
}
export function validStrokes(value: unknown): value is Stroke[] | undefined {
  if (value === undefined) return true;
  if (!Array.isArray(value) || value.length > 10000) return false;
  const ids = new Set<string>();
  let points = 0;
  return value.every((s) => {
    if (
      !s ||
      typeof s.id !== "string" ||
      ids.has(s.id) ||
      !hex(s.color) ||
      !Number.isFinite(s.width) ||
      s.width < 1 ||
      s.width > 48 ||
      !Array.isArray(s.points) ||
      !s.points.length ||
      s.points.length > 20000
    )
      return false;
    ids.add(s.id);
    points += s.points.length;
    return (
      points <= 500000 &&
      s.points.every((p: any) => p && finite(p.x) && finite(p.y))
    );
  });
}
export function validCardStrokes(
  value: unknown,
): value is CardStroke[] | undefined {
  if (!validStrokes(value)) return false;
  if (!value) return true;
  return value.every((s: any) => {
    if (
      s.page !== undefined &&
      (!Number.isSafeInteger(s.page) || s.page < 1 || s.page > 100000)
    )
      return false;
    if (
      s.refWidth !== undefined &&
      (typeof s.refWidth !== "number" ||
        !Number.isFinite(s.refWidth) ||
        s.refWidth <= 0 ||
        s.refWidth > 1e7)
    )
      return false;
    return true;
  });
}
export type ImageAnchor = { id: string; x: number; y: number };
export function validImageAnchors(
  value: unknown,
  kind?: unknown,
): value is ImageAnchor[] | undefined {
  if (value === undefined) return true;
  if (kind !== undefined && kind !== "image") return false;
  if (!Array.isArray(value) || value.length > 1000) return false;
  const ids = new Set<string>();
  return value.every((a: any) => {
    if (
      !a ||
      typeof a !== "object" ||
      typeof a.id !== "string" ||
      !a.id ||
      a.id.length > 200 ||
      ids.has(a.id) ||
      typeof a.x !== "number" ||
      typeof a.y !== "number" ||
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      a.x < 0 ||
      a.x > 1 ||
      a.y < 0 ||
      a.y > 1
    )
      return false;
    ids.add(a.id);
    return true;
  });
}
export function cardContentBox(
  card: { width?: number; height?: number; contentAspectRatio?: number },
  rect: { width: number; height: number },
) {
  const innerW = Math.max(1, rect.width - 2);
  const innerH = Math.max(1, rect.height - 2);
  const aspect =
    card.contentAspectRatio ||
    (card.width && card.height ? card.width / card.height : undefined);
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) {
    return { x: 1, y: 1, width: innerW, height: innerH };
  }
  const width = Math.min(innerW, innerH * aspect);
  const height = width / aspect;
  return {
    x: 1 + (innerW - width) / 2,
    y: 1 + (innerH - height) / 2,
    width,
    height,
  };
}
export function strokePath({ points }: Stroke): string {
  const [first] = points;
  if (!first) return "";
  if (points.length === 1) return `M${first.x},${first.y}l.01,0`;
  let path = `M${first.x},${first.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1];
    path += `Q${a.x},${a.y} ${(a.x + b.x) / 2},${(a.y + b.y) / 2}`;
  }
  const last = points.at(-1)!;
  return path + `L${last.x},${last.y}`;
}
export function strokeBounds(strokes: Stroke[] = []) {
  return strokes.map((s) => {
    const xs = s.points.map((p) => p.x),
      ys = s.points.map((p) => p.y),
      x = Math.min(...xs) - s.width / 2,
      y = Math.min(...ys) - s.width / 2;
    return {
      x,
      y,
      width: Math.max(...xs) - x + s.width / 2,
      height: Math.max(...ys) - y + s.width / 2,
    };
  });
}
export function textCss(s: TextStyle = {}) {
  return {
    fontFamily: s.fontFamily || "monospace",
    fontSize: s.fontSize || 13,
    lineHeight: `${Math.max(24, (s.fontSize || 13) * 1.5)}px`,
    fontWeight: s.bold ? 700 : 400,
    fontStyle: s.italic ? "italic" : "normal",
    textDecoration:
      [s.underline && "underline", s.strikethrough && "line-through"]
        .filter(Boolean)
        .join(" ") || "none",
    color: s.color || "var(--ink)",
    backgroundColor: s.backgroundColor,
  };
}
export function surfaceColor(color?: string, fallback = "var(--surface)") {
  return !color || ["#ffffff", "#fff", "#fffdf5"].includes(color.toLowerCase())
    ? fallback
    : color;
}
export function customColor(color?: string) {
  return (
    !!color && !["#ffffff", "#fff", "#fffdf5"].includes(color.toLowerCase())
  );
}

export function remarkBounds(
  rect: { x: number; y: number; width: number; height: number },
  text?: string,
) {
  return text
    ? [
        {
          x: rect.x + rect.width + 14,
          y: rect.y,
          width: 224,
          height: Math.min(
            260,
            Math.max(44, text.split("\n").length * 21 + 24),
          ),
        },
      ]
    : [];
}
