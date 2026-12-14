import { t as tr } from "./i18n";
import { useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { type Card } from "./storage";
import {
  connectionGeometry,
  hasVisibleAnchor,
  projectConnectionLabelPosition,
  type Connection,
  type ConnectionGeometryResolver,
} from "./connections";
import { connectionMarkers } from "./ConnectionArrow";

function ConnectionLabelEditor({
  initialValue,
  midpoint,
  maxLength = 1000,
  onSave,
  onCancel,
}: {
  initialValue: string;
  midpoint: { x: number; y: number };
  maxLength?: number;
  onSave: (value: string, restoreFocus: boolean) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const finished = useRef(false);
  const commit = (restoreFocus: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onSave(value.trim(), restoreFocus);
  };
  return (
    <input
      className="connection-label-editor"
      style={{ left: midpoint.x - 120, top: midpoint.y - 16 }}
      aria-label={tr("连线文字")}
      autoFocus
      maxLength={maxLength}
      value={value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={() => commit(false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
          e.preventDefault();
          commit(true);
        }
        if (e.key === "Escape") {
          e.preventDefault();
          finished.current = true;
          onCancel();
        }
      }}
    />
  );
}

export function ConnectionView({
  connection,
  cards,
  offsets,
  selected,
  editing: controlledEditing,
  onEditingChange,
  editorLayer,
  labelLayer,
  anchorLayer,
  resolver,
  arrowIdPrefix = "canvas-connection-arrow",
  maxLabelLength = 1000,
  hitAriaLabel,
  onSelect,
  onOpenMenu,
  onReconnect,
  onPathDragStart,
  onKeyboardReconnect,
  onLabelChange,
  onLabelPositionChange,
  onLabelDragStart,
  onLabelDragEnd,
  onLabelDragCancel,
}: {
  connection: Connection;
  cards: Card[];
  offsets: Record<string, { y: number; visible: boolean }>;
  selected: boolean;
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  editorLayer: RefObject<HTMLDivElement | null>;
  labelLayer: RefObject<SVGSVGElement | null>;
  anchorLayer?: SVGSVGElement | null;
  resolver?: ConnectionGeometryResolver;
  arrowIdPrefix?: string;
  maxLabelLength?: number;
  hitAriaLabel?: string;
  onSelect: () => void;
  onOpenMenu: (point: { x: number; y: number }) => void;
  onReconnect?: (e: React.PointerEvent, end: "from" | "to") => void;
  onPathDragStart?: (e: React.PointerEvent) => void;
  onKeyboardReconnect: (end: "from" | "to") => void;
  onLabelChange: (label: string) => void;
  onLabelPositionChange?: (position: number) => void;
  onLabelDragStart?: () => void;
  onLabelDragEnd?: () => void;
  onLabelDragCancel?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [draggingLabel, setDraggingLabel] = useState(false);
  const [localEditing, setLocalEditing] = useState(false);
  const editing = controlledEditing ?? localEditing;
  const setEditing = (next: boolean) => {
    if (onEditingChange) onEditingChange(next);
    else setLocalEditing(next);
  };
  const hit = useRef<SVGPathElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const labelDrag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const suppressLabelClick = useRef(false);
  const { from, to, d, hitD, midpoint } = connectionGeometry(
    connection,
    cards,
    offsets,
    resolver,
  );
  const fromAnchor = resolver ? false : hasVisibleAnchor(connection.from, cards);
  const toAnchor = resolver ? false : hasVisibleAnchor(connection.to, cards);
  const aboveCards = !resolver && !!anchorLayer && (fromAnchor || toAnchor);
  const edit = () => {
    onSelect();
    setEditing(true);
  };
  const canDragPath = selected && !!onPathDragStart && !editing;
  const stateClass = selected ? "selected" : hovered ? "hovered" : "";
  const selectionEffect = connection.selectionEffect ?? "highlight";
  const flowing =
    !!connection.alwaysFlow || (selected && selectionEffect === "flow");
  const haloStateClass =
    selected && selectionEffect !== "flow"
      ? "selected"
      : hovered
        ? "hovered"
        : "";
  const pathClass = [
    "connection-path",
    stateClass,
    flowing ? "flowing" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const group = (
    <g
      data-connection-id={connection.id}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <path
        className={
          "connection-halo" + (haloStateClass ? " " + haloStateClass : "")
        }
        d={d}
        aria-hidden="true"
      />
      <path
        className={pathClass}
        d={d}
        {...connectionMarkers(
          connection.arrowheads,
          selected || hovered ? `${arrowIdPrefix}-selected` : arrowIdPrefix,
        )}
      />
      <path
        ref={hit}
        className={"connection-hit" + (canDragPath ? " is-draggable" : "")}
        data-draggable={canDragPath ? "true" : undefined}
        d={hitD}
        role="button"
        aria-label={hitAriaLabel ?? tr("选择连线")}
        aria-pressed={selected}
        aria-haspopup="menu"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
            e.preventDefault();
            e.stopPropagation();
            const matrix = e.currentTarget.getScreenCTM();
            if (!e.repeat && matrix)
              onOpenMenu(
                new DOMPoint(midpoint.x, midpoint.y).matrixTransform(matrix),
              );
          } else if (e.key === "Enter" || e.key === " " || e.key === "F2") {
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat) return;
            if (e.key === "F2") edit();
            else onSelect();
          }
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (canDragPath && e.button === 0 && !e.ctrlKey && !e.metaKey) {
            onPathDragStart(e);
          }
          touchStart.current =
            e.pointerType === "touch" ? { x: e.clientX, y: e.clientY } : null;
        }}
        onPointerCancel={() => {
          touchStart.current = null;
        }}
        onPointerMove={(e) => {
          const start = touchStart.current;
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6)
            touchStart.current = null;
        }}
        onPointerUp={(e) => {
          // A tap directly after a touch drag may have no compatibility click.
          const start = touchStart.current;
          touchStart.current = null;
          if (
            e.pointerType === "touch" &&
            start &&
            Math.hypot(e.clientX - start.x, e.clientY - start.y) <= 6
          )
            onSelect();
        }}
        onClick={onSelect}
        onDoubleClick={(e) => {
          e.stopPropagation();
          edit();
        }}
      />
    </g>
  );
  const labelTarget = aboveCards ? anchorLayer : labelLayer.current;
  const finishLabelDrag = (cancelled: boolean) => {
    const drag = labelDrag.current;
    labelDrag.current = null;
    if (!drag) return;
    if (drag.moved) {
      suppressLabelClick.current = true;
      setDraggingLabel(false);
      if (cancelled) onLabelDragCancel?.();
      else onLabelDragEnd?.();
    }
  };
  return (
    <>
      {aboveCards ? createPortal(group, anchorLayer) : group}
      {!editing &&
        onReconnect &&
        editorLayer.current &&
        createPortal(
          (["from", "to"] as const).map((end) => {
            const point = end === "from" ? from : to;
            const anchored = end === "from" ? fromAnchor : toAnchor;
            return (
              <button
                type="button"
                key={end}
                className="connection-reconnect"
                data-side={anchored ? undefined : connection[end].side}
                aria-label={tr(
                  end === "from" ? "拖动连线起点" : "拖动连线终点",
                )}
                title={tr(end === "from" ? "拖动连线起点" : "拖动连线终点")}
                style={{ left: point.x, top: point.y }}
                onPointerDown={(e) => onReconnect(e, end)}
                onClick={(e) => {
                  if (e.detail === 0) onKeyboardReconnect(end);
                }}
                aria-haspopup="dialog"
              />
            );
          }),
          editorLayer.current,
        )}
      {editing &&
        editorLayer.current &&
        createPortal(
          <ConnectionLabelEditor
            key={connection.id}
            initialValue={connection.label || ""}
            midpoint={midpoint}
            maxLength={maxLabelLength}
            onSave={(trimmed, restoreFocus) => {
              setEditing(false);
              if (trimmed !== (connection.label || "")) onLabelChange(trimmed);
              if (restoreFocus) hit.current?.focus({ preventScroll: true });
            }}
            onCancel={() => {
              setEditing(false);
              hit.current?.focus({ preventScroll: true });
            }}
          />,
          editorLayer.current,
        )}
      {!editing &&
        connection.label &&
        labelTarget &&
        createPortal(
          <foreignObject
            className="connection-label-host"
            x={midpoint.x - 130}
            y={midpoint.y - 18}
            width={260}
            height={36}
          >
            <div
              className={[
                "connection-label",
                stateClass,
                draggingLabel ? "dragging" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              data-connection-id={connection.id}
              onPointerEnter={() => setHovered(true)}
              onPointerLeave={() => setHovered(false)}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (
                  e.button !== 0 ||
                  e.ctrlKey ||
                  e.metaKey ||
                  !onLabelPositionChange
                )
                  return;
                suppressLabelClick.current = false;
                labelDrag.current = {
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startY: e.clientY,
                  moved: false,
                };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
              }}
              onPointerMove={(e) => {
                const drag = labelDrag.current;
                if (
                  !drag ||
                  drag.pointerId !== e.pointerId ||
                  !onLabelPositionChange
                )
                  return;
                if (
                  !drag.moved &&
                  Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) <=
                    4
                )
                  return;
                if (!drag.moved) {
                  drag.moved = true;
                  onLabelDragStart?.();
                  setDraggingLabel(true);
                }
                const svg = e.currentTarget.closest("svg");
                const ctm = svg?.getScreenCTM();
                if (!ctm) return;
                const world = new DOMPoint(
                  e.clientX,
                  e.clientY,
                ).matrixTransform(ctm.inverse());
                onLabelPositionChange(
                  projectConnectionLabelPosition(
                    connection,
                    cards,
                    world,
                    offsets,
                    resolver,
                  ),
                );
              }}
              onPointerUp={(e) => {
                if (labelDrag.current?.pointerId !== e.pointerId) return;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                finishLabelDrag(false);
              }}
              onPointerCancel={(e) => {
                if (labelDrag.current?.pointerId !== e.pointerId) return;
                finishLabelDrag(true);
              }}
              onLostPointerCapture={() => finishLabelDrag(false)}
              onClick={() => {
                if (suppressLabelClick.current) {
                  suppressLabelClick.current = false;
                  return;
                }
                onSelect();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (suppressLabelClick.current) {
                  suppressLabelClick.current = false;
                  return;
                }
                edit();
              }}
              title={connection.label}
            >
              {connection.label}
            </div>
          </foreignObject>,
          labelTarget,
        )}
    </>
  );
}
