import { useEffect, useRef } from "react";
import {
  connectionPath,
  dynamicSide,
  type ConnectionStyle,
  type Side,
} from "./connections";
import { connectionMarkers } from "./ConnectionArrow";

type Point = { x: number; y: number };
const OPPOSITE: Record<Side, Side> = { e: "w", w: "e", n: "s", s: "n" };

function draftPath(
  props: {
    from: Point;
    fromSide: Side;
    fromDynamic?: boolean;
    toSide?: Side;
    toDynamic?: boolean;
    reverse?: boolean;
    style?: ConnectionStyle;
  },
  position: Point,
) {
  const startSide = props.fromDynamic
    ? dynamicSide(props.from, position, props.fromSide)
    : props.fromSide;
  const endSide = props.toDynamic
    ? dynamicSide(position, props.from, props.toSide ?? OPPOSITE[startSide])
    : (props.toSide ?? OPPOSITE[startSide]);
  return props.reverse
    ? connectionPath(
        props.style?.routing,
        position,
        props.from,
        endSide,
        startSide,
      )
    : connectionPath(
        props.style?.routing,
        props.from,
        position,
        startSide,
        endSide,
      );
}

export function MagneticConnectionDraft(props: {
  from: Point;
  point: Point;
  fromSide: Side;
  fromDynamic?: boolean;
  toSide?: Side;
  toDynamic?: boolean;
  zoom: number;
  strength?: number;
  reverse?: boolean;
  style?: ConnectionStyle;
  arrowIdPrefix?: string;
}) {
  const path = useRef<SVGPathElement>(null);
  const tip = useRef<SVGGElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const state = useRef({
    position: { ...props.point },
    velocity: { x: 0, y: 0 },
    frame: 0,
    last: 0,
  });
  const wake = useRef<() => void>(() => {});
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const apply = (p: typeof props, position: Point) => {
      path.current?.setAttribute("d", draftPath(p, position));
      tip.current?.setAttribute(
        "transform",
        `translate(${position.x} ${position.y}) scale(${1 / p.zoom})`,
      );
    };
    const tick = (now: number) => {
      const s = state.current;
      s.frame = 0;
      const p = latest.current;
      if (media.matches) {
        s.position.x = p.point.x;
        s.position.y = p.point.y;
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.last = 0;
        apply(p, s.position);
        return;
      }
      const dt = Math.min(
        0.032,
        Math.max(0.001, (now - (s.last || now - 16)) / 1000),
      );
      s.last = now;
      // A damped spring gives the loose cable a little weight during capture/release.
      for (const axis of ["x", "y"] as const) {
        s.velocity[axis] +=
          ((p.point[axis] - s.position[axis]) * 620 - s.velocity[axis] * 38) *
          dt;
        s.position[axis] += s.velocity[axis] * dt;
      }
      const dist = Math.hypot(
        p.point.x - s.position.x,
        p.point.y - s.position.y,
      );
      const speed = Math.hypot(s.velocity.x, s.velocity.y);
      if (dist < 0.05 && speed < 0.5) {
        s.position.x = p.point.x;
        s.position.y = p.point.y;
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.last = 0;
        apply(p, s.position);
        return;
      }
      apply(p, s.position);
      s.frame = requestAnimationFrame(tick);
    };
    wake.current = () => {
      const s = state.current;
      if (media.matches) {
        if (s.frame) {
          cancelAnimationFrame(s.frame);
          s.frame = 0;
        }
        const p = latest.current;
        s.position.x = p.point.x;
        s.position.y = p.point.y;
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.last = 0;
        apply(p, s.position);
        return;
      }
      if (!s.frame) {
        s.last = 0;
        s.frame = requestAnimationFrame(tick);
      }
    };
    wake.current();
    return () => {
      if (state.current.frame) {
        cancelAnimationFrame(state.current.frame);
        state.current.frame = 0;
      }
    };
  }, []);
  useEffect(() => {
    wake.current();
  }, [
    props.from.x,
    props.from.y,
    props.point.x,
    props.point.y,
    props.fromSide,
    props.fromDynamic,
    props.toSide,
    props.toDynamic,
    props.zoom,
    props.reverse,
    props.style?.routing,
  ]);
  const initialPos = state.current.position;
  return (
    <g className={`magnetic-draft ${props.toSide ? "is-captured" : ""}`}>
      <path
        ref={path}
        className="connection-path draft"
        d={draftPath(props, initialPos)}
        {...connectionMarkers(
          props.style?.arrowheads,
          props.arrowIdPrefix || "canvas-connection-arrow",
        )}
      />
      <g
        ref={tip}
        className="magnetic-tip"
        transform={`translate(${initialPos.x} ${initialPos.y}) scale(${1 / props.zoom})`}
      >
        <circle className="magnetic-field" r={18 + (props.strength ?? 0) * 9} />
        <circle className="magnetic-core" r="4" />
      </g>
    </g>
  );
}
