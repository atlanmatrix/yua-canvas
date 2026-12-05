import { noteCardHref } from "./noteLinks";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { type Board, type Card, groupDepth } from "./storage";
import type { CSSProperties } from "react";
import { Folder, PanelsTopLeft, FileText } from "./icons";
import { cardRect } from "./geometry";
import { strokeBounds, surfaceColor, customColor } from "./presentation";
import { connectionGeometry, hasVisibleAnchor } from "./connections";
import { ConnectionArrow, connectionMarkers } from "./ConnectionArrow";
import { StrokeView } from "./PaintLayer";
import { cardStrokeWorldBounds } from "./cardPaint";
import { CardStrokeLayer } from "./CardPaintOverlay";
import {
  diagramFrameStyle,
  PreviewFrame,
  StaticContent,
  TypeIcon,
  Mask,
  Remark,
  GroupList,
  groupCards,
  groupFrame,
  presentationHidden,
} from "./CardPresentation";
import { ExportPreviewContext } from "./ExportPreviewContext";
import { readPreviewText } from "./previewCache";
import { isTextFile, isMarkdownFile, isPdfFile } from "./clipboard";
import { t as tr } from "./i18n";

const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function ExportContent({
  card,
  workspaceRoot,
}: {
  card: Card;
  workspaceRoot?: Board;
}) {
  if (card.kind === "canvas")
    return (
      <>
        <svg className="canvas-card-inner-border">
          <rect x="0.5" y="0.5" rx="10" />
        </svg>
        <div className="canvas-card-preview">
          <button>
            <PanelsTopLeft size={36} />
          </button>
        </div>
        <div className="attachment-title">
          <PanelsTopLeft size={16} />
          <span>{card.title || tr("子画布")}</span>
        </div>
      </>
    );
  const header =
    card.kind === "file" && !isTextFile(card) && !isPdfFile(card);
  return (
    <>
      {header && (
        <div className="card-top">
          <span>
            <FileText size={13} /> FILE
          </span>
        </div>
      )}
      <StaticContent card={card} workspaceRoot={workspaceRoot} />
    </>
  );
}

export async function waitForExportContent(scene: HTMLElement) {
  await frame();
  await frame();
  // Wait for asynchronous PDF/diagram previews instead of exporting placeholders.
  const deadline = performance.now() + 30000;
  while (
    scene.querySelector(
      '.pdf-preview[aria-busy="true"],[data-diagram-state="loading"],[data-file-preview-state="loading"]',
    )
  ) {
    if (performance.now() > deadline)
      throw new Error(tr("预览尚未完成，请稍后重试导出"));
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  await document.fonts.ready;
  await Promise.all(
    [...scene.querySelectorAll("img")].map((img) =>
      img.decode().catch(() => {}),
    ),
  );
}

export function ExportMarks({
  board,
  cards,
  includeStrokes = true,
  layer = "all",
}: {
  board: Board;
  cards: Card[];
  includeStrokes?: boolean;
  layer?: "all" | "back" | "anchor";
}) {
  const arrow = `export-arrow-${crypto.randomUUID()}`;
  const isAnchorEdge = (edge: NonNullable<Board["connections"]>[number]) =>
    hasVisibleAnchor(edge.from, cards) || hasVisibleAnchor(edge.to, cards);
  const edges = (board.connections || []).filter(
    (edge) =>
      [edge.from.card, edge.to.card].every((id) =>
        cards.some((card) => card.id === id),
      ) &&
      (layer === "all" ||
        (layer === "anchor" ? isAnchorEdge(edge) : !isAnchorEdge(edge))),
  );
  if (layer === "anchor" && !edges.length) return null;
  return (
    <svg
      data-export-layer={
        layer === "anchor" ? "anchor-connections" : "connections"
      }
      style={{
        position: "absolute",
        width: 1,
        height: 1,
        overflow: "visible",
        ...(layer === "anchor"
          ? { pointerEvents: "none", zIndex: 999 }
          : undefined),
      }}
    >
      <defs>
        <ConnectionArrow id={arrow} size={8} color="var(--connection-color)" />
      </defs>
      {includeStrokes && layer !== "anchor" && (
        <StrokeView strokes={board.strokesHidden ? [] : board.strokes} />
      )}
      {edges.map((c) => {
        const { from, to, d, midpoint } = connectionGeometry(c, cards);
        return (
          <g key={c.id}>
            <path
              d={d}
              stroke="var(--connection-color)"
              strokeWidth={2}
              strokeDasharray={c.alwaysFlow ? "8 6" : undefined}
              fill="none"
              {...connectionMarkers(c.arrowheads, arrow)}
            />
            {hasVisibleAnchor(c.from, cards) && (
              <circle
                cx={from.x}
                cy={from.y}
                r={4.5}
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth={2}
              />
            )}
            {hasVisibleAnchor(c.to, cards) && (
              <circle
                cx={to.x}
                cy={to.y}
                r={4.5}
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth={2}
              />
            )}
            {c.label && (
              <text
                x={midpoint.x}
                y={midpoint.y - 8}
                textAnchor="middle"
                fill="currentColor"
                fontSize={12}
              >
                {c.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
export function ExportStrokes({ board }: { board: Board }) {
  if (board.strokesHidden || !board.strokes?.length) return null;
  return (
    <svg
      data-export-layer="strokes"
      style={{
        position: "absolute",
        width: 1,
        height: 1,
        overflow: "visible",
        pointerEvents: "none",
        zIndex: 1000,
      }}
    >
      <StrokeView strokes={board.strokes} />
    </svg>
  );
}
/** A frozen, readonly scene: never mounts agent settings, live embeds or selection UI. */
export async function withExportScene(
  board: Board,
  capture: (
    scene: HTMLElement,
    cards: Card[],
    pixelRatio: number,
  ) => Promise<Blob>,
): Promise<Blob> {
  board = await (await import("./encryption")).sealBoard(board);
  const cards = board.cards.filter((c) => !presentationHidden(board, c.group));
  const groups = board.groups
    .filter((g) => g.bounds && !presentationHidden(board, g.parent))
    .sort(
      (a, b) => groupDepth(board.groups, a.id) - groupDepth(board.groups, b.id),
    );
  const previews = new Map(cards.map((card) => [card.id, card]));
  for (const group of groups) {
    if (group.masked || group.displayMode !== "list") continue;
    const children = groupCards(board, group.id);
    const active =
      children.find((card) => card.id === group.activeCard) || children[0];
    if (active) previews.set(active.id, active);
  }
  const edges = (board.connections || []).filter((c) =>
    [c.from.card, c.to.card].every((id) =>
      cards.some((card) => card.id === id),
    ),
  );
  const rects = [
    ...cards.map(cardRect),
    ...cards.flatMap((c) => cardStrokeWorldBounds(c)),
    ...groups.map(groupFrame),
    ...strokeBounds(board.strokesHidden ? [] : board.strokes),
  ];
  if (!rects.length) throw new Error(tr("没有可导出的内容"));
  for (const edge of edges) rects.push(connectionGeometry(edge, cards).bounds);
  const x = Math.min(...rects.map((r) => r.x)) - 32;
  const y = Math.min(...rects.map((r) => r.y)) - 40;
  let width = Math.ceil(Math.max(...rects.map((r) => r.x + r.width)) - x + 32);
  let height = Math.ceil(
    Math.max(...rects.map((r) => r.y + r.height)) - y + 32,
  );
  const host = document.createElement("div");
  host.inert = true;
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;";
  document.body.append(host);
  const root = createRoot(host);
  try {
    await Promise.all(
      [...previews.values()]
        .filter((c) => !c.masked && c.blob && isTextFile(c))
        .map((c) =>
          readPreviewText(c.blob!, isMarkdownFile(c) ? c.blob!.size : 65536),
        ),
    );
    const pixelRatio = Math.min(
      2,
      8192 / width,
      8192 / height,
      Math.sqrt(16_000_000 / (width * height)),
    );
    flushSync(() =>
      root.render(
        <ExportPreviewContext.Provider value={pixelRatio}>
          <div
            className="png-export"
            style={{
              position: "relative",
              width,
              height,
              overflow: "hidden",
              background: "var(--canvas-bg)",
              color: "var(--ink)",
            }}
          >
            <div style={{ position: "absolute", left: -x, top: -y }}>
              {groups.map((g) => (
                <div
                  key={g.id}
                  className="group-boundary"
                  style={{
                    position: "absolute",
                    left: groupFrame(g).x,
                    top: groupFrame(g).y,
                    width: groupFrame(g).width,
                    height: groupFrame(g).height,
                    background: g.color,
                    ...({ "--group-header-color": g.color } as CSSProperties),
                    pointerEvents: "none",
                  }}
                >
                  <button className="group-title">
                    <Folder size={14} />
                    {g.masked ? tr("已遮罩") : g.name}
                  </button>
                  {g.masked ? (
                    <Mask />
                  ) : g.displayMode === "list" ? (
                    <GroupList group={g} cards={groupCards(board, g.id)} />
                  ) : null}
                  {!g.masked && <Remark text={g.remark} />}
                </div>
              ))}
              <ExportMarks
                board={board}
                cards={cards}
                includeStrokes={false}
                layer="back"
              />
              {cards.map((c) => {
                const r = cardRect(c),
                  address = noteCardHref(c);
                return (
                  <div
                    key={c.id}
                    className={`card card-${c.kind}${address ? " is-link-note" : ""}`}
                    data-custom-color={customColor(c.color)}
                    style={{
                      position: "absolute",
                      left: r.x,
                      top: r.y,
                      width: r.width,
                      height: r.height,
                      background:
                        c.kind === "miniature"
                          ? "transparent"
                          : surfaceColor(
                              c.color,
                              address ? "var(--address-surface)" : undefined,
                            ),
                      ...diagramFrameStyle(c),
                      transform: "none",
                    }}
                  >
                    {c.masked ? (
                      <Mask />
                    ) : c.kind !== "canvas" && c.displayMode === "small" ? (
                      <TypeIcon card={c} showName />
                    ) : (
                      <PreviewFrame card={c}>
                        <ExportContent card={c} workspaceRoot={board} />
                      </PreviewFrame>
                    )}
                    <CardStrokeLayer card={c} rect={r} />
                    {!c.masked && <Remark text={c.remark} />}
                  </div>
                );
              })}
              <ExportMarks
                board={board}
                cards={cards}
                includeStrokes={false}
                layer="anchor"
              />
              <ExportStrokes board={board} />
            </div>
          </div>
        </ExportPreviewContext.Provider>,
      ),
    );
    const scene = host.firstElementChild as HTMLElement;
    await waitForExportContent(scene);
    // Remarks and long edge labels can extend beyond their component frames.
    const bounds = scene.getBoundingClientRect();
    let left = 0,
      top = 0,
      right = width,
      bottom = height;
    for (const annotation of scene.querySelectorAll(
      ".component-remark,svg text",
    )) {
      const r = annotation.getBoundingClientRect();
      left = Math.min(left, r.left - bounds.left - 24);
      top = Math.min(top, r.top - bounds.top - 24);
      right = Math.max(right, r.right - bounds.left + 24);
      bottom = Math.max(bottom, r.bottom - bounds.top + 24);
    }
    width = Math.ceil(right - left);
    height = Math.ceil(bottom - top);
    const world = scene.firstElementChild as HTMLElement;
    world.style.left = `${-x - left}px`;
    world.style.top = `${-y - top}px`;
    scene.style.width = `${width}px`;
    scene.style.height = `${height}px`;
    const ratio = Math.min(
      pixelRatio,
      8192 / width,
      8192 / height,
      Math.sqrt(16_000_000 / (width * height)),
    );
    return await capture(scene, cards, ratio);
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function renderScenePng(
  scene: HTMLElement,
  pixelRatio: number,
): Promise<Blob> {
  const { toBlob } = await import("html-to-image");
  const blob = await toBlob(scene, {
    pixelRatio,
    skipFonts: true,
    filter: (node) =>
      !(node instanceof Element && node.matches(".pdf-navigation")),
  });
  if (!blob) throw new Error(tr("导出失败，请重试"));
  return blob;
}

export function exportPng(board: Board): Promise<Blob> {
  return withExportScene(board, (scene, _cards, ratio) =>
    renderScenePng(scene, ratio),
  );
}
