import { useEffect, useRef, useState, type RefObject } from "react";
import { FlowchartPreview } from "./Flowchart";
import { MindMap } from "./MindMap";
import { useCanvasTouch } from "./useCanvasTouch";
import { LockedContent } from "./ComponentLock";
import { useCanvasWheelGuard } from "./useCanvasWheelGuard";
import { AgentCard } from "./AgentCard";
import { MatterCard } from "./MatterCard";
import { Attachment } from "./Attachment";
import { GalleryCard } from "./GalleryCard";
import { ToolCard } from "./ToolCard";
import { isToolKind } from "./tools";
import { t as tr } from "./i18n";
import { surfaceColor, customColor, strokeBounds } from "./presentation";
import {
  diagramFrameStyle,
  PreviewFrame,
  TodoHeading,
  TypeIcon,
  Mask,
  Remark,
  GroupList,
  presentationHidden,
  groupFrame,
  groupCards,
} from "./CardPresentation";
import { StrokeView } from "./PaintLayer";
import {
  type Board,
  type Card,
  type View,
  MIN_CANVAS_ZOOM,
  MAX_CANVAS_ZOOM,
  exportBoard,
} from "./storage";
import { cardRect } from "./geometry";
import { cardStrokeWorldBounds } from "./cardPaint";
import { CardStrokeLayer } from "./CardPaintOverlay";
import { connectionGeometry, hasVisibleAnchor } from "./connections";
import { ConnectionArrow, connectionMarkers } from "./ConnectionArrow";
import { Diagram } from "./Markdown";
import { isXlsxFile, officeKind } from "./files";
import { PdfPreview } from "./PdfPreview";
import { isPdfFile, isTextFile } from "./clipboard";
import { Miniature } from "./Miniature";
import { ApplicationCard } from "./ApplicationCard";
import { isApplicationKind } from "./appAssociations";

function Asset({ card }: { card: Card }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!card.blob) return;
    const u = URL.createObjectURL(card.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [card.blob]);
  const encryptedDownload =
    card.lock || card.inheritedLock
      ? (e: React.MouseEvent) => {
          e.preventDefault();
          void exportBoard({ version: 1, cards: [card], groups: [] })
            .then((raw) => {
              const u = URL.createObjectURL(
                new Blob([raw], { type: "application/json" }),
              );
              const a = document.createElement("a");
              a.href = u;
              a.download = "encrypted-component.canvas.json";
              a.click();
              setTimeout(() => URL.revokeObjectURL(u), 1000);
            })
            .catch(() => {});
        }
      : undefined;
  return card.kind === "image" ? (
    <a href={url} download={card.title} onClick={encryptedDownload}>
      <img src={url} alt={card.title} />
    </a>
  ) : (
    <a href={url} download={card.title} onClick={encryptedDownload}>
      {tr("下载 ")}
      {card.title}
    </a>
  );
}

export function fitBoardRect(board: Board, el: HTMLElement): View | null {
  const rects = [
    ...board.cards.map(cardRect),
    ...board.cards.flatMap((c) => cardStrokeWorldBounds(c)),
    ...strokeBounds(board.strokes),
  ];
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x)),
    y = Math.min(...rects.map((r) => r.y)),
    w = Math.max(...rects.map((r) => r.x + r.width)) - x,
    h = Math.max(...rects.map((r) => r.y + r.height)) - y;
  const { clientWidth, clientHeight } = el;
  const inset = Math.min(32, clientWidth / 10, clientHeight / 10);
  const z = Math.max(
    MIN_CANVAS_ZOOM,
    Math.min(
      1,
      (clientWidth - 2 * inset) / Math.max(w, 1),
      (clientHeight - 2 * inset) / Math.max(h, 1),
    ),
  );
  return { x: inset - x * z, y: inset - y * z, z };
}

export function centerRectInViewport(
  rect: { x: number; y: number; width: number; height: number },
  el: HTMLElement,
  preferredZoom = 1,
): View {
  const { clientWidth, clientHeight } = el;
  const padding = 80;
  const maxFitZ = Math.min(
    preferredZoom,
    (Math.max(clientWidth - padding, 120)) / Math.max(rect.width, 1),
    (Math.max(clientHeight - padding, 120)) / Math.max(rect.height, 1),
  );
  const z = Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, maxFitZ));
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return {
    x: clientWidth / 2 - cx * z,
    y: clientHeight / 2 - cy * z,
    z,
  };
}

export type ConflictVisualState = "active" | "pending" | "resolved";

export function ReadOnlyBoardSurface({
  board,
  scope,
  view,
  onViewChange,
  onEnterSubCanvas,
  onUnlockCard,
  conflictStates,
  onEntityClick,
  overlayBanner,
  surfaceRef,
  enableKeyboardShortcuts = true,
  markerId = "canvas-connection-arrow",
}: {
  board: Board;
  scope: string;
  view: View;
  onViewChange: (next: View | ((prev: View) => View)) => void;
  onEnterSubCanvas?: (card: Card) => void;
  onUnlockCard?: (card: Card) => void;
  conflictStates?: Map<string, ConflictVisualState>;
  onEntityClick?: (
    entityType: "card" | "connection" | "group",
    entityId: string,
  ) => void;
  overlayBanner?: string;
  surfaceRef?: RefObject<HTMLDivElement | null>;
  enableKeyboardShortcuts?: boolean;
  markerId?: string;
}) {
  const localSurface = useRef<HTMLDivElement>(null);
  const surface = surfaceRef ?? localSurface;
  const drag = useRef<
    { id: number; x: number; y: number; moved: boolean } | undefined
  >(undefined);

  useCanvasWheelGuard(surface, { enabled: !!board });

  const zoomAt = (nextZ: number, clientX?: number, clientY?: number) => {
    const clamped = Math.max(
      MIN_CANVAS_ZOOM,
      Math.min(MAX_CANVAS_ZOOM, nextZ),
    );
    onViewChange((v) => {
      const box = surface.current?.getBoundingClientRect();
      const px =
        clientX !== undefined && box
          ? clientX - box.left
          : (box?.width || 0) / 2;
      const py =
        clientY !== undefined && box
          ? clientY - box.top
          : (box?.height || 0) / 2;
      const ratio = clamped / v.z;
      return {
        x: px - (px - v.x) * ratio,
        y: py - (py - v.y) * ratio,
        z: clamped,
      };
    });
  };
  const stepZoom = (delta: number) =>
    zoomAt(Math.round((view.z + delta) * 10) / 10);

  const fitBoard = () => {
    if (!surface.current) return;
    const next = fitBoardRect(board, surface.current);
    if (next) onViewChange(next);
  };

  useEffect(() => {
    const clearDrag = () => {
      drag.current = undefined;
    };
    window.addEventListener("blur", clearDrag);
    if (!enableKeyboardShortcuts) {
      return () => {
        window.removeEventListener("blur", clearDrag);
      };
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.altKey ||
        document.querySelector('[role="dialog"]')
      )
        return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.isContentEditable || target?.closest("input,textarea,select"))
        return;
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stepZoom(0.2);
      } else if (e.key === "-") {
        e.preventDefault();
        stepZoom(-0.2);
      } else if (e.key === "0") {
        e.preventDefault();
        fitBoard();
      } else if (e.key === "1") {
        e.preventDefault();
        zoomAt(1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("blur", clearDrag);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [board, view.z, enableKeyboardShortcuts]);

  const touch = useCanvasTouch({
    scope,
    surface,
    view,
    tapsEnabled: false,
    minZoom: MIN_CANVAS_ZOOM,
    maxZoom: MAX_CANVAS_ZOOM,
    onViewChange: (next) => onViewChange(next),
    onCancel: () => {
      drag.current = undefined;
    },
    onActivity: () => {},
    onMenu: () => {},
  });

  return (
    <div
      className="share-surface"
      ref={surface}
      onPointerDownCapture={touch.down}
      onPointerMoveCapture={touch.move}
      onPointerUpCapture={touch.up}
      onPointerCancelCapture={touch.up}
      onLostPointerCapture={(e) => {
        touch.lostCapture(e);
        if (drag.current?.id === e.pointerId) drag.current = undefined;
      }}
      onClickCapture={touch.click}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("button,a"))
          return;
        drag.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved: false,
        };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }}
      onPointerMove={(e) => {
        if (drag.current?.id !== e.pointerId) return;
        const dx = e.clientX - drag.current.x,
          dy = e.clientY - drag.current.y;
        const moved =
          drag.current.moved || Math.abs(dx) > 3 || Math.abs(dy) > 3;
        drag.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved,
        };
        onViewChange((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }}
      onPointerUp={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = undefined;
      }}
      onPointerCancel={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = undefined;
      }}
      onWheel={(e) => {
        if (!surface.current?.contains(e.target as Node)) return;
        if (e.ctrlKey || e.metaKey)
          zoomAt(view.z * Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
        else
          onViewChange((v) => ({
            ...v,
            x: v.x - e.deltaX,
            y: v.y - e.deltaY,
          }));
      }}
    >
      {overlayBanner && (
        <div className="conflict-surface-banner" role="status">
          {overlayBanner}
        </div>
      )}
      <div
        className="share-world"
        style={{
          transform: `translate(${view.x}px,${view.y}px) scale(${view.z})`,
        }}
      >
        {board.groups
          .filter((g) => !presentationHidden(board, g.parent))
          .map(
            (g) =>
              g.bounds && (
                <div
                  key={g.id}
                  className="share-group"
                  data-conflict-state={conflictStates?.get(`group:${g.id}`)}
                  onClick={() => {
                    if (conflictStates?.has(`group:${g.id}`)) {
                      onEntityClick?.("group", g.id);
                    }
                  }}
                  style={{
                    left: groupFrame(g).x,
                    top: groupFrame(g).y,
                    width: groupFrame(g).width,
                    height: groupFrame(g).height,
                    background: g.color,
                  }}
                >
                  <span>{g.masked ? tr("已遮罩") : g.name}</span>
                  {g.masked ? (
                    <Mask />
                  ) : g.displayMode === "list" ? (
                    <GroupList group={g} cards={groupCards(board, g.id)} />
                  ) : null}
                  {!g.masked && <Remark text={g.remark} />}
                </div>
              ),
          )}
        <svg className="share-connections">
          <ConnectionArrow
            id={markerId}
            size={8}
            color="var(--connection-color)"
          />
          {board.connections
            ?.filter(
              (c) =>
                !hasVisibleAnchor(c.from, board.cards) &&
                !hasVisibleAnchor(c.to, board.cards) &&
                [c.from.card, c.to.card].every((id) => {
                  const card = board.cards.find((c) => c.id === id);
                  return card && !presentationHidden(board, card.group);
                }),
            )
            .map((c) => {
              const { d, midpoint } = connectionGeometry(c, board.cards);
              return (
                <g
                  key={c.id}
                  data-conflict-state={conflictStates?.get(`connection:${c.id}`)}
                  onClick={() => {
                    if (conflictStates?.has(`connection:${c.id}`)) {
                      onEntityClick?.("connection", c.id);
                    }
                  }}
                >
                  <path
                    className={
                      c.alwaysFlow ? "share-connection-flowing" : undefined
                    }
                    d={d}
                    stroke="var(--connection-color)"
                    strokeWidth="2"
                    fill="none"
                    {...connectionMarkers(c.arrowheads, markerId)}
                  />
                  {c.label && (
                    <text x={midpoint.x} y={midpoint.y} textAnchor="middle">
                      {c.label}
                    </text>
                  )}
                </g>
              );
            })}
        </svg>
        {board.cards
          .filter((c) => !presentationHidden(board, c.group))
          .map((c) => {
            const r = cardRect(c);
            const conflictState = conflictStates?.get(`card:${c.id}`);
            return (
              <article
                className={
                  "share-card" +
                  (c.kind === "miniature" ? " share-miniature" : "") +
                  (c.kind === "gallery" &&
                  !c.masked &&
                  !c.locked &&
                  c.displayMode !== "small"
                    ? " share-gallery"
                    : "")
                }
                key={c.id}
                data-card-id={c.id}
                data-conflict-state={conflictState}
                data-custom-color={customColor(c.color)}
                onClick={(e) => {
                  if (conflictState && !(e.target as HTMLElement).closest("button,a")) {
                    onEntityClick?.("card", c.id);
                  }
                }}
                style={{
                  left: r.x,
                  top: r.y,
                  width: r.width,
                  minHeight: r.height,
                  height: r.height,
                  background:
                    c.kind === "miniature" ||
                    (c.kind === "gallery" &&
                      !c.masked &&
                      !c.locked &&
                      c.displayMode !== "small")
                      ? "transparent"
                      : surfaceColor(c.color),
                  ...diagramFrameStyle(c),
                }}
              >
                {c.locked ? (
                  <LockedContent onUnlock={() => onUnlockCard?.(c)} />
                ) : c.masked ? (
                  <Mask />
                ) : c.displayMode === "small" ? (
                  <TypeIcon card={c} showName />
                ) : (
                  <PreviewFrame card={c}>
                    {c.kind === "agent" ? (
                      <AgentCard card={c} />
                    ) : c.kind === "matter" ? (
                      <MatterCard card={c} />
                    ) : isToolKind(c.kind) ? (
                      <ToolCard card={c} />
                    ) : isApplicationKind(c.kind) ? (
                      <ApplicationCard card={c} />
                    ) : c.kind === "miniature" ? (
                      <Miniature card={c} />
                    ) : c.kind === "canvas" ? (
                      <button
                        type="button"
                        onClick={() => onEnterSubCanvas?.(c)}
                      >
                        {tr("进入 ")}
                        {c.title}
                      </button>
                    ) : c.kind === "mindmap" ? (
                      <MindMap text={c.text} />
                    ) : c.kind === "flowchart" ? (
                      <FlowchartPreview text={c.text} />
                    ) : c.kind === "mermaid" ? (
                      <div className="mermaid-preview">
                        <Diagram
                          source={c.text}
                          language="mermaid"
                          standalone
                        />
                      </div>
                    ) : c.kind === "file" && (isXlsxFile(c) || officeKind(c)) ? (
                      <Attachment card={c} />
                    ) : isPdfFile(c) ? (
                      <PdfPreview card={c} />
                    ) : isTextFile(c) ? (
                      <Attachment card={c} />
                    ) : c.kind === "todo" ? (
                      <>
                        <TodoHeading title={c.title} />
                        <ul>
                          {c.tasks?.map((t) => (
                            <li key={t.id}>
                              {t.done ? "☑" : "☐"} {t.text}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : c.kind === "gallery" ? (
                      <GalleryCard card={c} readOnly />
                    ) : (
                      <>
                        <Asset card={c} />
                        {c.kind === "file" &&
                          /markdown/.test(c.mime || "") && (
                            <Attachment card={c} />
                          )}
                      </>
                    )}
                  </PreviewFrame>
                )}
                <CardStrokeLayer card={c} rect={r} />
                {!c.masked && c.kind === "flowchart" && c.displayMode !== "small" && c.title && (
                  <div className="flowchart-card-title">{c.title}</div>
                )}
                {!c.masked && <Remark text={c.remark} />}
              </article>
            );
          })}
        <svg className="share-connections share-anchor-connections">
          {board.connections
            ?.filter(
              (c) =>
                (hasVisibleAnchor(c.from, board.cards) ||
                  hasVisibleAnchor(c.to, board.cards)) &&
                [c.from.card, c.to.card].every((id) => {
                  const card = board.cards.find((c) => c.id === id);
                  return card && !presentationHidden(board, card.group);
                }),
            )
            .map((c) => {
              const { from, to, d, midpoint } = connectionGeometry(
                c,
                board.cards,
              );
              return (
                <g
                  key={c.id}
                  data-conflict-state={conflictStates?.get(`connection:${c.id}`)}
                >
                  <path
                    className={
                      c.alwaysFlow ? "share-connection-flowing" : undefined
                    }
                    d={d}
                    stroke="var(--connection-color)"
                    strokeWidth="2"
                    fill="none"
                    {...connectionMarkers(c.arrowheads, markerId)}
                  />
                  {hasVisibleAnchor(c.from, board.cards) && (
                    <circle
                      cx={from.x}
                      cy={from.y}
                      r={4.5}
                      fill="var(--accent)"
                      stroke="var(--surface)"
                      strokeWidth={2}
                    />
                  )}
                  {hasVisibleAnchor(c.to, board.cards) && (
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
                    <text x={midpoint.x} y={midpoint.y} textAnchor="middle">
                      {c.label}
                    </text>
                  )}
                </g>
              );
            })}
        </svg>
        <svg className="share-paint">
          {!board.strokesHidden && <StrokeView strokes={board.strokes} />}
        </svg>
      </div>
      <div className="share-zoom">
        <button
          type="button"
          aria-label={tr("缩小")}
          disabled={view.z <= MIN_CANVAS_ZOOM + 1e-4}
          onClick={() => stepZoom(-0.2)}
        >
          −
        </button>
        <button
          type="button"
          className="zoom-percentage"
          aria-label={tr("原始比例")}
          onClick={() => zoomAt(1)}
        >
          {Math.round(view.z * 100)}%
        </button>
        <button
          type="button"
          aria-label={tr("放大")}
          disabled={view.z >= MAX_CANVAS_ZOOM - 1e-4}
          onClick={() => stepZoom(0.2)}
        >
          ＋
        </button>
      </div>
    </div>
  );
}
