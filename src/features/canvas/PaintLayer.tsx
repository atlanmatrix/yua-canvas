import { t as tr } from "../../shared/i18n";
import { useEffect, useRef, useState } from "react";
import { type Stroke, strokePath } from "./presentation";
import type { View } from "../../data";
export function StrokeView({ strokes = [] }: { strokes?: Stroke[] }) {
  return (
    <g
      className="paint-strokes"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {strokes.map((s) => (
        <path
          key={s.id}
          data-stroke-id={s.id}
          d={strokePath(s)}
          stroke={s.color}
          strokeWidth={s.width}
        />
      ))}
    </g>
  );
}
export function PaintLayer({
  strokes,
  active,
  hidden = false,
  onBegin,
  view,
  color,
  width,
  onCommit,
  canDraw,
}: {
  strokes?: Stroke[];
  active: boolean;
  hidden?: boolean;
  onBegin?: () => void;
  view: View;
  color: string;
  width: number;
  onCommit: (s: Stroke) => void;
  canDraw: () => boolean;
}) {
  const [draft, setDraft] = useState<Stroke>();
  const current = useRef<Stroke | undefined>(undefined),
    pointerId = useRef<number | undefined>(undefined),
    surface = useRef<SVGSVGElement>(null);
  const cancel = () => {
    current.current = undefined;
    pointerId.current = undefined;
    setDraft(undefined);
  };
  useEffect(() => {
    if (!active) cancel();
  }, [active]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && current.current) {
        e.preventDefault();
        cancel();
      }
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
    };
  }, []);
  const points = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return (
      e.nativeEvent.getCoalescedEvents?.().length
        ? e.nativeEvent.getCoalescedEvents()
        : [e.nativeEvent]
    ).map((p) => ({
      x: (p.clientX - r.left - view.x) / view.z,
      y: (p.clientY - r.top - view.y) / view.z,
    }));
  };
  const diameter = Math.max(8, Math.round(width * view.z));
  const cursor = `<svg xmlns="http://www.w3.org/2000/svg" width="${diameter + 4}" height="${diameter + 4}" viewBox="-2 -2 ${diameter + 4} ${diameter + 4}"><circle cx="${diameter/2}" cy="${diameter/2}" r="${diameter/2}" fill="none" stroke="white" stroke-width="3"/><circle cx="${diameter/2}" cy="${diameter/2}" r="${diameter/2}" fill="none" stroke="black"/></svg>`;
  return (
    <svg
      ref={surface}
      style={active ? { cursor: `url("data:image/svg+xml,${encodeURIComponent(cursor)}") ${Math.round(diameter / 2) + 2} ${Math.round(diameter / 2) + 2}, crosshair` } : undefined}
      className={`paint-layer ${active ? "paint-active" : ""}`}
      aria-label={tr("画笔图层")}
      onPointerDown={(e) => {
        if (
          !active ||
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
        const s = { id: crypto.randomUUID(), color, width, points: points(e) };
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
        const incoming = points(e).filter((p) => {
          const last = s.points.at(-1)!;
          return Math.hypot(p.x - last.x, p.y - last.y) > 0.6 / view.z;
        });
        if (s.points.length < 20000) {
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
        {(!hidden || draft) && (
          <StrokeView strokes={draft ? [...(strokes || []), draft] : strokes} />
        )}
      </g>
    </svg>
  );
}
