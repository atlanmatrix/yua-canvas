export type AnchorRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export type ScheduleRevealOrigin = {
  rect: AnchorRect;
  radius: number;
  background: string;
};

export function toAnchorRect(el: Element): AnchorRect {
  const r = el.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

/** Capture the geometry/colors of the element the schedule page grows from. */
export function captureScheduleRevealOrigin(
  el: Element | null | undefined,
): ScheduleRevealOrigin | null {
  if (!el || typeof window === "undefined") return null;
  const rect = toAnchorRect(el);
  if (rect.width <= 0 || rect.height <= 0) return null;
  const cs = window.getComputedStyle(el);
  const radius = Math.min(
    parseFloat(cs.borderTopLeftRadius) || 0,
    rect.height / 2,
    rect.width / 2,
  );
  const bg = cs.backgroundColor;
  const transparent = !bg || bg === "transparent" || /rgba\(.*,\s*0\)$/.test(bg);
  return { rect, radius, background: transparent ? "" : bg };
}
