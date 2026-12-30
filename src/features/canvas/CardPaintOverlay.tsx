import { useEffect, useRef, useState } from "react";
import { isPdfFile } from "./clipboard";
import {
  cardContentBox,
  projectCardStrokes,
  visibleCardStrokes,
} from "./cardPaint";
import { cardRect } from "./geometry";
import { t as tr } from "../../shared/i18n";
import { ChevronLeft, ChevronRight, Paintbrush, X } from "../../shared/icons";
import { PaintControls } from "./PaintControls";
import { StrokeView } from "./PaintLayer";
import type { CardStroke } from "./presentation";
import type { Card, Rect, View } from "../../data";

export function CardStrokeLayer({
  card,
  rect,
}: {
  card: Card;
  rect: Pick<Rect, "width" | "height">;
}) {
  const strokes = visibleCardStrokes(card);
  if (!strokes.length) return null;
  const box = cardContentBox(card, rect);
  const projected = projectCardStrokes(strokes, box);
  return (
    <svg
      className="card-paint-strokes"
      data-card-strokes={card.id}
      aria-hidden="true"
      focusable="false"
    >
      <StrokeView strokes={projected} />
    </svg>
  );
}

export function CardPaintCanvas({
  card,
  view,
  color,
  width,
  canDraw,
  onBegin,
  onCommit,
  onExit,
}: {
  card: Card;
  view: View;
  color: string;
  width: number;
  canDraw: () => boolean;
  onBegin?: () => void;
  onCommit: (stroke: CardStroke) => void;
  onExit: () => void;
}) {
  const [draft, setDraft] = useState<CardStroke>();
  const current = useRef<CardStroke | undefined>(undefined);
  const pointerId = useRef<number | undefined>(undefined);
  const rect = cardRect(card);
  const box = cardContentBox(card, rect);
  const originX = rect.x + box.x;
  const originY = rect.y + box.y;
  const boxW = Math.max(1, box.width);
  const boxH = Math.max(1, box.height);
  const pdf = isPdfFile(card);
  const pdfPage = pdf ? card.pdfPage || 1 : undefined;

  const cancel = () => {
    current.current = undefined;
    pointerId.current = undefined;
    setDraft(undefined);
  };

  useEffect(() => {
    cancel();
  }, [card.id, pdfPage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (current.current) {
        cancel();
      } else {
        onExit();
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", cancel);
    };
  }, [onExit]);

  const points = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (
      e.nativeEvent.getCoalescedEvents?.().length
        ? e.nativeEvent.getCoalescedEvents()
        : [e.nativeEvent]
    ).map((p) => {
      const worldX = (p.clientX - r.left - view.x) / view.z;
      const worldY = (p.clientY - r.top - view.y) / view.z;
      return {
        x: (worldX - originX) / boxW,
        y: (worldY - originY) / boxH,
      };
    });
  };

  const diameter = Math.max(8, Math.round(width * view.z));
  const cursor = `<svg xmlns="http://www.w3.org/2000/svg" width="${diameter + 4}" height="${diameter + 4}" viewBox="-2 -2 ${diameter + 4} ${diameter + 4}"><circle cx="${diameter / 2}" cy="${diameter / 2}" r="${diameter / 2}" fill="none" stroke="white" stroke-width="3"/><circle cx="${diameter / 2}" cy="${diameter / 2}" r="${diameter / 2}" fill="none" stroke="black"/></svg>`;

  const projectedDraft = draft
    ? projectCardStrokes([draft], {
        x: originX,
        y: originY,
        width: boxW,
        height: boxH,
      })
    : undefined;

  return (
    <svg
      style={{
        cursor: `url("data:image/svg+xml,${encodeURIComponent(cursor)}") ${Math.round(diameter / 2) + 2} ${Math.round(diameter / 2) + 2}, crosshair`,
      }}
      className="paint-layer card-paint-layer paint-active"
      data-card-paint-layer={card.id}
      aria-label={tr("控件画笔图层")}
      onPointerDown={(e) => {
        if (
          e.button !== 0 ||
          e.ctrlKey ||
          e.metaKey ||
          pointerId.current !== undefined ||
          !canDraw()
        )
          return;
        onBegin?.();
        (document.activeElement as HTMLElement | null)?.blur();
        e.preventDefault();
        e.stopPropagation();
        const s: CardStroke = {
          id: crypto.randomUUID(),
          color,
          width,
          refWidth: boxW,
          ...(pdfPage ? { page: pdfPage } : {}),
          points: points(e),
        };
        current.current = s;
        pointerId.current = e.pointerId;
        setDraft(s);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }}
      onPointerMove={(e) => {
        const s = current.current;
        if (!s || pointerId.current !== e.pointerId) return;
        e.stopPropagation();
        const minWorldDist = 0.6 / view.z;
        const incoming = points(e).filter((p) => {
          const last = s.points.at(-1)!;
          return Math.hypot((p.x - last.x) * boxW, (p.y - last.y) * boxH) > minWorldDist;
        });
        if (s.points.length < 20000 && incoming.length) {
          const next = {
            ...s,
            points: [...s.points, ...incoming].slice(0, 20000),
          };
          current.current = next;
          setDraft(next);
        }
      }}
      onPointerUp={(e) => {
        if (!current.current || pointerId.current !== e.pointerId) return;
        e.stopPropagation();
        onCommit(current.current);
        cancel();
      }}
      onPointerCancel={(e) => {
        if (pointerId.current !== e.pointerId) return;
        e.stopPropagation();
        cancel();
      }}
      onLostPointerCapture={cancel}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => {
        if (current.current) e.stopPropagation();
      }}
    >
      <g transform={`translate(${view.x},${view.y}) scale(${view.z})`}>
        {projectedDraft && <StrokeView strokes={projectedDraft} />}
      </g>
    </svg>
  );
}

export function CardPaintToolbar({
  card,
  view,
  surface,
  color,
  width,
  hidden,
  canUndo,
  hasStrokes,
  onColor,
  onWidth,
  onUndo,
  onClear,
  onHidden,
  onPdfPageChange,
  onExit,
}: {
  card: Card;
  view: View;
  surface: React.RefObject<HTMLDivElement | null>;
  color: string;
  width: number;
  hidden: boolean;
  canUndo: boolean;
  hasStrokes: boolean;
  onColor: (v: string) => void;
  onWidth: (v: number) => void;
  onUndo: () => void;
  onClear: () => void;
  onHidden: () => void;
  onPdfPageChange?: (page: number) => void;
  onExit: () => void;
}) {
  const rect = cardRect(card);
  const surfaceW = surface.current?.clientWidth || window.innerWidth;
  const surfaceH = surface.current?.clientHeight || window.innerHeight;
  const anchorRight = (rect.x + rect.width) * view.z + view.x;
  const anchorTop = rect.y * view.z + view.y;
  const estimatedW = isPdfFile(card) ? 450 : 350;
  const left = Math.max(
    12,
    Math.min(surfaceW - estimatedW - 12, anchorRight - estimatedW),
  );
  const top = Math.max(68, Math.min(surfaceH - 96, anchorTop - 54));
  const pdf = isPdfFile(card);
  const pdfPage = card.pdfPage || 1;

  return (
    <div
      className="card-paint-toolbar"
      role="region"
      aria-label={tr("控件画笔工具栏")}
      style={{ left, top }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span className="card-paint-badge" title={card.title}>
        <Paintbrush size={14} aria-hidden="true" />
        <span>{tr("控件画笔")}</span>
      </span>
      <PaintControls
        active
        color={color}
        width={width}
        hidden={hidden}
        canUndo={canUndo}
        hasStrokes={hasStrokes}
        onColor={onColor}
        onWidth={onWidth}
        onUndo={onUndo}
        onClear={onClear}
        onHidden={onHidden}
      />
      {pdf && onPdfPageChange && (
        <div className="card-paint-pdf-nav" role="group" aria-label={tr("PDF 页码")}>
          <button
            type="button"
            aria-label={tr("上一页")}
            data-tooltip={tr("上一页")}
            disabled={pdfPage <= 1}
            onClick={() => onPdfPageChange(Math.max(1, pdfPage - 1))}
          >
            <ChevronLeft size={16} />
          </button>
          <span>{tr("第 {0} 页", String(pdfPage))}</span>
          <button
            type="button"
            aria-label={tr("下一页")}
            data-tooltip={tr("下一页")}
            onClick={() => onPdfPageChange(pdfPage + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      <button
        type="button"
        className="card-paint-exit"
        aria-label={tr("退出控件画笔")}
        data-tooltip={tr("退出控件画笔")}
        onClick={onExit}
      >
        <X size={16} />
      </button>
    </div>
  );
}
