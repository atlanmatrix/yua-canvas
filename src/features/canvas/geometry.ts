import { isTextFile } from "./clipboard";
import { galleryIconGridLayout } from "../gallery/galleryData";
import { type Board, type Card, type Group, type Rect, attachParents } from "../../data/boardModel";
import { activeConversionModes, isCalculatorToolKind } from "../tools/tools";
let cachedTextContext: CanvasRenderingContext2D | null | undefined;
function getTextContext(): CanvasRenderingContext2D | null {
  if (cachedTextContext !== undefined) return cachedTextContext;
  if (typeof document === "undefined") {
    cachedTextContext = null;
    return null;
  }
  cachedTextContext = document.createElement("canvas").getContext("2d");
  return cachedTextContext;
}
type CardGeometry = Pick<Card, "x" | "y" | "width" | "height"> &
  Partial<
    Pick<
      Card,
      | "kind"
      | "displayMode"
      | "customSize"
      | "editableFile"
      | "previewWidth"
      | "previewHeight"
      | "mime"
      | "title"
      | "contentAspectRatio"
      | "locked"
      | "masked"
      | "text"
      | "gallery"
      | "galleryViewMode"
    >
  >;
export const pdfGeometry = (c: Pick<CardGeometry, "kind" | "mime" | "title">) =>
  c.kind === "file" &&
  (c.mime === "application/pdf" || /\.pdf$/i.test(c.title || ""));
export function contentCardSize(c: CardGeometry) {
  const factor = pdfGeometry(c) ? 1.5 : 1;
  const width = (c.width || 240) * factor;
  return {
    width,
    height: c.contentAspectRatio
      ? width / c.contentAspectRatio
      : (c.height || 250) * factor,
  };
}

// Document widths exclude the two 1px frame edges and the reading insets.
const documentLayouts = {
  medium: { contentWidth: 410, insetX: 24, insetY: 16 },
  large: { contentWidth: 820, insetX: 48, insetY: 32 },
};
export function documentReadingPreset(
  c?: Pick<Card, "displayMode" | "customSize">,
) {
  const large =
    c?.displayMode === "large" ||
    (c?.displayMode === "custom" && c.customSize?.base === "large");
  return documentLayouts[large ? "large" : "medium"];
}
export function documentLayout(c: CardGeometry) {
  if (c.locked || c.kind !== "file" || pdfGeometry(c) || !isTextFile(c))
    return;
  return documentReadingPreset(c);
}

export const cardRect = (c: CardGeometry): Rect => {
  const { width, height } = contentCardSize(c);
  if (c.kind !== "canvas" && c.displayMode === "small") {
    let width = 56;
    if (c.title && !c.masked && !c.locked) {
      const ctx = getTextContext();
      const measured = ctx
        ? ((ctx.font = "13px system-ui"), ctx.measureText(c.title).width)
        : c.title.length * 8;
      width = Math.min(320, 56 + Math.ceil(measured));
    }
    return { x: c.x, y: c.y, width, height: 56 };
  }
  if (c.displayMode === "custom" && c.customSize) {
    const { width, height } = c.customSize;
    return {
      x: c.x,
      y: c.y,
      width,
      height,
    };
  }
  const layout = documentLayout(c);
  if (
    layout &&
    !(c.displayMode === "medium" && (c.previewWidth || c.previewHeight))
  ) {
    return {
      x: c.x,
      y: c.y,
      width: layout.contentWidth + 2 * layout.insetX + 2,
      height: Math.round(layout.contentWidth * 0.75) + 2 * layout.insetY + 2,
    };
  }
  if (isCalculatorToolKind(c.kind || "")) {
    const count = activeConversionModes(c.kind!, c.text).length;
    const extraHeight = count > 0 ? count * 38 + 2 : 0;
    if (c.displayMode === "large") {
      return { x: c.x, y: c.y, width: 384, height: 408 + extraHeight };
    }
    if (c.displayMode === "medium" && !c.previewWidth && !c.previewHeight) {
      return { x: c.x, y: c.y, width: 268, height: 380 + extraHeight };
    }
  }
  if (c.kind === "matter" && c.displayMode === "large") {
    return { x: c.x, y: c.y, width: 420, height: 260 };
  }
  if (c.kind === "matter" && c.displayMode === "medium" && !c.previewWidth && !c.previewHeight) {
    return { x: c.x, y: c.y, width: 300, height: 184 };
  }
  if (
    c.kind === "gallery" &&
    c.galleryViewMode === "icon" &&
    (c.gallery?.length || 0) > 0 &&
    c.displayMode !== "small" &&
    c.displayMode !== "custom" &&
    !(c.displayMode === "medium" && (c.previewWidth || c.previewHeight))
  ) {
    const iconLayout = galleryIconGridLayout(c.gallery!.length, c.displayMode);
    return {
      x: c.x,
      y: c.y,
      width: iconLayout.width,
      height: iconLayout.height,
    };
  }
  if (c.kind !== "canvas" && c.displayMode === "medium") {
    const mediumWidth = documentLayouts.medium.contentWidth;
    const scale = pdfGeometry(c)
      ? 1 / 1.5
      : Math.min(1, mediumWidth / width, (mediumWidth * 0.75) / height);
    const previewWidth = c.previewWidth || width * scale;
    const previewHeight =
      c.previewHeight ||
      (c.contentAspectRatio
        ? previewWidth / c.contentAspectRatio
        : height * scale);
    return {
      x: c.x,
      y: c.y,
      width: previewWidth,
      height: previewHeight,
    };
  }
  return { x: c.x, y: c.y, width, height };
};

// Older versions recorded a manual resize as a medium preview override.
export function savedCustomSize(card: Card) {
  if (card.customSize) return card.customSize;
  if (card.previewWidth || card.previewHeight) {
    const { width, height } = cardRect({ ...card, displayMode: "medium" });
    return { width, height };
  }
}

export function resizeRect(
  bounds: Rect,
  edge: string,
  dx: number,
  dy: number,
  proportional = false,
  minWidth = 64,
  minHeight = 32,
  maxWidth = 8000,
) {
  const horizontal = edge.includes("e") || edge.includes("w");
  const vertical = edge.includes("n") || edge.includes("s");
  let width = bounds.width + (edge.includes("w") ? -dx : horizontal ? dx : 0);
  let height = bounds.height + (edge.includes("n") ? -dy : vertical ? dy : 0);
  if (proportional) {
    const sx = width / bounds.width,
      sy = height / bounds.height;
    let scale = !horizontal
      ? sy
      : !vertical
        ? sx
        : Math.abs(sx - 1) >= Math.abs(sy - 1)
          ? sx
          : sy;
    scale = Math.max(
      Math.max(minWidth / bounds.width, minHeight / bounds.height),
      Math.min(maxWidth / bounds.width, 8000 / bounds.height, scale),
    );
    width = bounds.width * scale;
    height = bounds.height * scale;
  } else {
    if (horizontal) width = Math.max(minWidth, Math.min(maxWidth, width));
    if (vertical) height = Math.max(minHeight, Math.min(8000, height));
  }
  return {
    x: edge.includes("w")
      ? bounds.x + bounds.width - width
      : proportional && !horizontal
        ? bounds.x + (bounds.width - width) / 2
        : bounds.x,
    y: edge.includes("n")
      ? bounds.y + bounds.height - height
      : proportional && !vertical
        ? bounds.y + (bounds.height - height) / 2
        : bounds.y,
    width,
    height,
  };
}

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width - 0.001 &&
  a.x + a.width > b.x + 0.001 &&
  a.y < b.y + b.height - 0.001 &&
  a.y + a.height > b.y + 0.001;
export const contains = (a: Rect, b: Rect) =>
  b.x >= a.x - 0.001 &&
  b.y >= a.y - 0.001 &&
  b.x + b.width <= a.x + a.width + 0.001 &&
  b.y + b.height <= a.y + a.height + 0.001;

export function settleGroups(board: Board, moved: string[]): Board {
  if (!board.groups.length) return board;
  let groups = board.groups.map((g) => ({
    ...g,
    bounds: g.bounds ? { ...g.bounds } : undefined,
  }));
  const expand = (id: string, rect: Rect) => {
    const g = groups.find((g) => g.id === id);
    if (g?.bounds && !contains(g.bounds, rect)) {
      const b = g.bounds;
      const x = Math.min(b.x, rect.x - 20),
        y = Math.min(b.y, rect.y - 45);
      g.bounds = {
        x,
        y,
        width: Math.max(b.x + b.width, rect.x + rect.width + 20) - x,
        height: Math.max(b.y + b.height, rect.y + rect.height + 20) - y,
      };
    }
  };
  const cards = board.cards.map((c) => {
    if (!moved.includes(c.id)) return c;
    const rect = cardRect(c),
      old = groups.find((g) => g.id === c.group);
    const target =
      old?.bounds && overlaps(old.bounds, rect)
        ? old
        : groups
            .filter((g) => g.bounds && overlaps(g.bounds, rect))
            .sort(
              (a, b) =>
                a.bounds!.width * a.bounds!.height -
                b.bounds!.width * b.bounds!.height,
            )[0];
    if (target) {
      expand(target.id, rect);
      return { ...c, group: target.id };
    }
    return { ...c, group: undefined };
  });
  // Retain a child's parent while their frames still intersect. Repeated passes
  // propagate growth through all ancestor levels without moving any content.
  for (let pass = 0; pass < groups.length; pass++) {
    let changed = false;
    for (const g of groups) {
      const parent = groups.find((p) => p.id === g.parent);
      if (
        g.bounds &&
        parent?.bounds &&
        overlaps(g.bounds, parent.bounds) &&
        !contains(parent.bounds, g.bounds)
      ) {
        expand(parent.id, g.bounds);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { ...board, cards, groups: attachParents(groups) };
}
export function updateGroupMembership(board: Board, previous?: Board): Board {
  const old = new Map(previous?.cards.map((c) => [c.id, c]) || []);
  const changed = board.cards.filter((c) => {
    const p = old.get(c.id);
    return (
      !p ||
      c.x !== p.x ||
      c.y !== p.y ||
      cardRect(c).width !== cardRect(p).width ||
      cardRect(c).height !== cardRect(p).height
    );
  });
  if (!changed.length) return board;
  return settleGroups(
    board,
    changed.map((c) => c.id),
  );
}

export function groupBounds(cards: Card[], frames: Rect[] = []): Rect {
  const rects = [...cards.map(cardRect), ...frames];
  if (!rects.length) return { x: 0, y: 0, width: 300, height: 300 };
  const x = Math.min(...rects.map((r) => r.x)) - 20,
    y = Math.min(...rects.map((r) => r.y)) - 45;
  return {
    x,
    y,
    width: Math.max(160, Math.max(...rects.map((r) => r.x + r.width)) + 20 - x),
    height: Math.max(
      120,
      Math.max(...rects.map((r) => r.y + r.height)) + 20 - y,
    ),
  };
}

// A card belongs to the smallest frame that fully contains its bounds.
export function containingGroup(
  card: Pick<Card, "x" | "y" | "width" | "height"> &
    Partial<
      Pick<Card, "kind" | "displayMode" | "previewWidth" | "previewHeight">
    >,
  groups: Group[],
): string | undefined {
  return groups
    .filter(
      (g) =>
        g.bounds &&
        card.x >= g.bounds.x &&
        card.y >= g.bounds.y &&
        card.x + cardRect(card).width <= g.bounds.x + g.bounds.width &&
        card.y + cardRect(card).height <= g.bounds.y + g.bounds.height,
    )
    .sort(
      (a, b) =>
        a.bounds!.width * a.bounds!.height - b.bounds!.width * b.bounds!.height,
    )[0]?.id;
}
