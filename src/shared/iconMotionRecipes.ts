export type MotionPhase =
  "hover" | "leave" | "press" | "click" | "entry" | "busy";
export type MotionPart = {
  nodes: SVGGeometryElement[];
  frames: Keyframe[];
  name: string;
  origin?: string;
  delay?: number;
  duration?: number;
  easing?: string;
  wrap?: boolean;
};
export const iconSmoothEasing = "cubic-bezier(.45,0,.2,1)";
type Elements = SVGGeometryElement[];
const list = (value: Elements, test: (node: SVGGeometryElement) => boolean) =>
  value.filter(test);
const d = (node: Element) => node.getAttribute("d") || "";
const tag = (nodes: Elements, name: string) =>
  list(nodes, (node) => node.tagName.toLowerCase() === name);
const linear = (nodes: Elements) =>
  list(
    nodes,
    (node) =>
      node.tagName === "line" ||
      (node.tagName === "path" && !/[acqst]/i.test(d(node))),
  );
const dots = (nodes: Elements) =>
  list(
    nodes,
    (node) =>
      /h\.01/.test(d(node)) ||
      (node.tagName === "circle" && Number(node.getAttribute("r")) < 2),
  );
const identity = "translate(0px, 0px) rotate(0deg) scale(1)";

function reverseEasing(easing: string | undefined) {
  if (easing === "ease-in") return "ease-out";
  if (easing === "ease-out") return "ease-in";
  return easing;
}

function reverseFrames(frames: Keyframe[]): Keyframe[] {
  const last = frames.length - 1;
  const offsets = frames.map((frame, i) =>
    frame.offset != null ? frame.offset : i / last,
  );
  return frames.map((_, i) => {
    const sourceIndex = last - i;
    const reversed: Keyframe = { ...frames[sourceIndex] };
    if (i === 0 || i === last) delete reversed.offset;
    else reversed.offset = Number((1 - offsets[sourceIndex]).toFixed(4));
    const segmentEasing =
      sourceIndex > 0
        ? reverseEasing(frames[sourceIndex - 1].easing)
        : undefined;
    if (segmentEasing) reversed.easing = segmentEasing;
    else delete reversed.easing;
    return reversed;
  });
}

export const iconMotionFamilies: Record<string, string> = {};
for (const [family, names] of Object.entries({
  settings: "Settings Settings2",
  appearance: "Sun Moon Monitor",
  transfer: "Upload Download FileUp FolderUp",
  document: "Copy ClipboardPaste Scissors Save NotebookPen",
  viewport: "Plus Minus Maximize Square",
  navigation:
    "ArrowLeft ArrowUpRight Link2 LogOut ChevronUp ChevronDown ChevronLeft ChevronRight ChevronsLeft ChevronsRight Hand MousePointer2",
  history: "Undo2 Redo2 RotateCcw RotateCw RefreshCw Repeat",
  visibility: "Eye EyeOff LockKeyhole Lock",
  remove: "Trash2 Delete X Unlink",
  drawing: "Paintbrush Pencil Palette Highlighter",
  typography: "Type Bold Italic Underline Strikethrough",
  layout:
    "PanelsTopLeft PanelsLeftBottom LayoutGrid List AlignStartHorizontal AlignCenterHorizontal AlignEndHorizontal AlignStartVertical AlignCenterVertical AlignEndVertical",
  tasks: "ListTodo ListChecks Check MoreHorizontal WrapText ArrowLeftRight",
  assistance:
    "Pin PinOff MapPin MessageSquare Mail CircleHelp Info Search User UserPlus Users",
  agent: "Bot Send Play Terminal Code2 VSCodeIcon",
  spatial: "Box Network Workflow GitBranch Shapes Sparkles",
  files: "Image ImagePlus FileText Folder",
  tools:
    "Calculator CalendarDays CalendarRange CalendarCheck CalendarOff CalendarSync Clock ClockPlus Briefcase Building2 Thermometer Ruler CloudSun CloudFog CloudLightning CloudMoon CloudRain CloudSnow MoonStar Plane ReceiptText",
  status: "Cloud WifiOff CircleAlert FileWarning Bell BellOff",
}))
  for (const name of names.split(" ")) iconMotionFamilies[name] = family;

/** Select SVG geometry by meaning/attributes, never by child position. */
export function iconMotionRecipe(
  svg: SVGSVGElement,
  phase: MotionPhase,
): MotionPart[] {
  const name = svg.dataset.uiIcon || "";
  const all = [
    ...svg.querySelectorAll<SVGGeometryElement>(
      ":scope > path,:scope > circle,:scope > rect,:scope > line,:scope > polyline,:scope > polygon,:scope > ellipse",
    ),
  ];
  const shapes = list(all, (node) => !node.hasAttribute("data-icon-detail"));
  const paths = tag(shapes, "path"),
    circles = tag(shapes, "circle"),
    rects = tag(shapes, "rect");
  const result: MotionPart[] = [];
  const strength =
    phase === "hover"
      ? 1.8
      : phase === "busy"
        ? 1.4
        : phase === "press"
          ? 1.6
          : 2.2;
  const amplify = (value: string) =>
    value.replace(
      /(translate(?:X|Y)?|rotate|skew(?:X|Y)?|scale(?:X|Y)?)\(([^)]+)\)/g,
      (_, kind: string, values: string) =>
        `${kind}(${values.replace(/-?\d*\.?\d+/g, (number) => {
          const value = Number(number);
          return String(
            Number(
              (kind.startsWith("scale")
                ? 1 + (value - 1) * strength
                : value * strength
              ).toFixed(3),
            ),
          );
        })})`,
    );
  const transform = (
    nodes: Elements,
    value: string,
    part: string,
    origin = "12px 12px",
  ) =>
    result.push({
      nodes,
      name: part,
      origin,
      frames: [
        { transform: identity },
        { transform: amplify(value), offset: 0.42 },
        { transform: identity },
      ],
    });
  const move = (nodes: Elements, x: number, y: number, part: string) =>
    transform(nodes, `translate(${x}px,${y}px)`, part);
  const rotate = (
    nodes: Elements,
    angle: number,
    part: string,
    origin?: string,
  ) => transform(nodes, `rotate(${angle}deg)`, part, origin);
  const draw = (nodes: Elements, part: string) => {
    for (const node of nodes) {
      if (getComputedStyle(node).stroke === "none") continue;
      let length: number;
      try {
        length = node.getTotalLength();
      } catch {
        continue;
      }
      if (!length) continue;
      if (length < 0.5) {
        // Tiny dot strokes (e.g. h.01) vanish under dash gaps; pulse opacity gently instead.
        result.push({
          nodes: [node],
          name: part,
          frames: [
            { opacity: 1 },
            { opacity: 0.35, offset: 0.42 },
            { opacity: 1 },
          ],
        });
        continue;
      }
      if (phase === "entry") {
        // Extra gap avoids a round-linecap dot remaining visible at dashoffset = length.
        const gap = length + 2;
        result.push({
          nodes: [node],
          name: part,
          frames: [
            {
              strokeDasharray: `${length} ${gap}`,
              strokeDashoffset: gap,
              opacity: 0.7,
            },
            {
              strokeDasharray: `${length} ${gap}`,
              strokeDashoffset: 0,
              opacity: 1,
            },
          ],
        });
        continue;
      }
      if (phase === "hover") {
        // Send a subtle shimmer gap forward along the stroke without erasing it backwards.
        const gap = Math.max(3, Math.min(length * 0.35, 10));
        result.push({
          nodes: [node],
          name: part,
          easing: iconSmoothEasing,
          frames: [
            {
              strokeDasharray: `${length} ${gap}`,
              strokeDashoffset: 0,
              easing: "linear",
            },
            {
              strokeDasharray: `${length} ${gap}`,
              strokeDashoffset: -(length + gap),
              easing: "linear",
            },
          ],
        });
        continue;
      }
      // Click: continuous forward wipe-and-redraw following the stroke direction.
      const gap = length + 2;
      result.push({
        nodes: [node],
        name: part,
        easing: iconSmoothEasing,
        frames: [
          {
            strokeDasharray: `${length} ${gap}`,
            strokeDashoffset: 0,
            opacity: 1,
            easing: "linear",
          },
          {
            strokeDasharray: `${length} ${gap}`,
            strokeDashoffset: -(length + 1),
            opacity: 0.75,
            offset: 0.42,
            easing: "linear",
          },
          {
            strokeDasharray: `${length} ${gap}`,
            strokeDashoffset: -(length + gap),
            opacity: 1,
            easing: "linear",
          },
        ],
      });
    }
  };
  const stagger = (nodes: Elements, part: string, axis: "x" | "y" = "y") =>
    nodes.forEach((node, i) => {
      move([node], axis === "x" ? 1 : 0, axis === "y" ? -1 : 0, part);
      result[result.length - 1].delay = Math.min(i * 22, 110);
    });
  const blink = (nodes: Elements, part = "eyes", origin = "12px 12px") =>
    result.push({
      nodes,
      name: part,
      origin,
      frames: [
        { transform: "scaleY(1)" },
        { transform: "scaleY(.16)", offset: phase === "busy" ? 0.12 : 0.5 },
        { transform: "scaleY(1)", offset: phase === "busy" ? 0.22 : 1 },
        ...(phase === "busy" ? [{ transform: "scaleY(1)" }] : []),
      ],
    });
  // These gestures are directional journeys, including a fully clipped wrap.
  // Keep the wrap discrete: interpolation across the viewport would flash it.
  if (phase === "hover" || phase === "leave" || phase === "click") {
    const sign = phase === "leave" ? 1 : -1;
    if (name === "ArrowLeft" && svg.closest(".canvas-navigation")) {
      result.push({
        nodes: shapes,
        name: "travel-arrow",
        duration: 1100,
        wrap: true,
        frames: [
          { transform: "translateX(0px)", easing: "ease-in-out" },
          {
            transform: `translateX(${-sign * 3}px)`,
            offset: 0.34,
            easing: "ease-in",
          },
          {
            transform: `translateX(${sign * 28}px)`,
            offset: 0.58,
            easing: "steps(1, end)",
          },
          {
            transform: `translateX(${-sign * 28}px)`,
            offset: 0.59,
            easing: "ease-out",
          },
          { transform: "translateX(0px)" },
        ],
      });
      return result;
    }
    if (["FileUp", "FolderUp"].includes(name) && svg.closest(".toolbar")) {
      result.push({
        nodes: linear(shapes),
        name: "travel-arrow",
        duration: 600,
        wrap: true,
        frames: [
          { transform: "translateY(0px)", easing: "ease-in-out" },
          {
            transform: `translateY(${-sign * 2}px)`,
            offset: 0.16,
            easing: "ease-in",
          },
          {
            transform: `translateY(${sign * 28}px)`,
            offset: 0.49,
            easing: "steps(1, end)",
          },
          {
            transform: `translateY(${-sign * 28}px)`,
            offset: 0.5,
            easing: "ease-out",
          },
          { transform: "translateY(0px)" },
        ],
      });
      return result;
    }
  }
  if (svg.closest(".bottom-tools") && phase !== "press" && phase !== "busy") {
    const reverse = phase === "leave";
    if (name === "ImagePlus") {
      const frames: Keyframe[] = [
        { transform: "translate(0px, 0px)", opacity: 1 },
        {
          transform: "translate(4px, 10px)",
          opacity: 0,
          offset: 0.48,
          easing: "steps(1, end)",
        },
        {
          transform: "translate(-6px, 10px)",
          opacity: 0,
          offset: 0.5,
          easing: "linear",
        },
        {
          transform: "translate(-3px, 3px)",
          opacity: 1,
          offset: 0.76,
          easing: "ease-out",
        },
        { transform: "translate(0px, 0px)", opacity: 1 },
      ];
      result.push({
        nodes: circles,
        name: "sun-orbit",
        duration: 600,
        wrap: true,
        frames: reverse ? reverseFrames(frames) : frames,
      });
      return result;
    }
    if (name === "PanelsTopLeft") {
      const frames: Keyframe[] = [
        { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
        {
          transform: "translate(-18px, -18px) scale(1.7)",
          opacity: 0,
          offset: 0.49,
          easing: "steps(1, end)",
        },
        {
          transform: "translate(15px, 15px) scale(.2)",
          opacity: 0,
          offset: 0.5,
        },
        { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
      ];
      result.push({
        nodes: paths,
        name: "canvas-expand",
        duration: 600,
        wrap: true,
        frames: reverse ? reverseFrames(frames) : frames,
      });
      return result;
    }
    if (name === "ListTodo") {
      const tick = list(paths, (node) => /^m3 17/i.test(d(node)));
      for (const node of tick) {
        const length = node.getTotalLength();
        result.push({
          nodes: [node],
          name: "todo-check",
          duration: 600,
          frames: reverse
            ? [
                {
                  strokeDasharray: `${length} ${length}`,
                  strokeDashoffset: 0,
                  opacity: 1,
                },
                {
                  strokeDasharray: `${length} ${length}`,
                  strokeDashoffset: length,
                  opacity: 0,
                },
              ]
            : [
                {
                  strokeDasharray: `${length} ${length}`,
                  strokeDashoffset: length,
                  opacity: 0,
                },
                {
                  strokeDasharray: `${length} ${length}`,
                  strokeDashoffset: length,
                  opacity: 0,
                  offset: 0.25,
                },
                {
                  strokeDasharray: `${length} ${length}`,
                  strokeDashoffset: 0,
                  opacity: 1,
                },
              ],
        });
      }
      result.push({
        nodes: list(all, (node) => node.dataset.iconDetail === "todo-square"),
        name: "todo-square",
        duration: 600,
        frames: reverse
          ? [{ opacity: 0 }, { opacity: 1, offset: 0.75 }, { opacity: 1 }]
          : [{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }],
      });
      return result;
    }
    const ink = all.find((node) => node.dataset.iconDetail === "pen-ink");
    if (name === "Paintbrush" && ink) {
      // The nib follows the same cubic S curve as the ink, then lifts smoothly home.
      const frames: Keyframe[] = [];
      const inkFrames: Keyframe[] = [];
      const length = ink.getTotalLength(),
        start = ink.getPointAtLength(0);
      for (let i = 0; i <= 24; i++) {
        const t = i / 24,
          progress = t * t * (3 - 2 * t);
        const point = ink.getPointAtLength(length * progress);
        frames.push({
          transform: `translate(${point.x - start.x}px,${point.y - start.y}px)`,
          offset: t * 0.7,
          ...(i < 24 ? { easing: "linear" } : {}),
        });
        inkFrames.push({
          strokeDashoffset: 1 - progress,
          opacity: i ? 1 : 0,
          offset: t * 0.7,
          ...(i < 24 ? { easing: "linear" } : {}),
        });
      }
      frames.push(
        { transform: "translate(0px,0px)", offset: 0.86 },
        { transform: "translate(0px,0px)" },
      );
      result.push({ nodes: shapes, name: "pen-sweep", duration: 900, frames });
      result.push({
        nodes: [ink],
        name: "pen-ink",
        duration: 900,
        frames: [...inkFrames, { strokeDashoffset: 0, opacity: 0 }],
      });
      return result;
    }
  }
  if (phase === "press") {
    transform(shapes, "scale(.95)", "press");
    return result;
  }
  if (phase === "busy") {
    if (name === "Bot") {
      blink(
        list(paths, (node) => /^M(9|15) 13/.test(d(node))),
        "eyes",
        "12px 14px",
      );
      move(
        list(paths, (node) => d(node).startsWith("M12 8")),
        0,
        -0.6,
        "antenna",
      );
    } else
      result.push({
        nodes: shapes,
        name: "progress",
        frames: [
          { transform: "rotate(0deg)" },
          { transform: `rotate(${name === "RotateCcw" ? -360 : 360}deg)` },
        ],
      });
    return result;
  }
  switch (name) {
    case "Settings":
      rotate(paths, phase === "hover" ? 15 : 30, "gear");
      break;
    case "Settings2":
      circles.forEach((node) =>
        move(
          [node],
          Number(node.getAttribute("cy")) < 12 ? 0.9 : -0.9,
          0,
          "slider",
        ),
      );
      break;
    case "Sun":
      rotate(paths, 12, "rays");
      transform(circles, "scale(1.07)", "sun");
      break;
    case "Moon":
      rotate(paths, -9, "moon", "15px 8px");
      break;
    case "Monitor":
      draw(rects, "screen");
      move(tag(shapes, "line"), 0, -0.5, "stand");
      break;
    case "Upload":
    case "Download":
    case "FileUp":
    case "FolderUp":
      move(linear(shapes), 0, name === "Download" ? 1.5 : -1.5, "arrow");
      break;
    case "Copy":
      move(rects, 0.8, 0.8, "front-page");
      move(paths, -0.5, -0.5, "back-page");
      break;
    case "ClipboardPaste":
      move(linear(paths), 1.5, 0, "paste-arrow");
      move(rects, 0, 0.6, "clip");
      break;
    case "Scissors":
      rotate(
        list(
          shapes,
          (node) =>
            node.getAttribute("cy") === "6" || /^M8\.12|^M14\.8/.test(d(node)),
        ),
        -8,
        "blade-upper",
      );
      rotate(
        list(
          shapes,
          (node) => node.getAttribute("cy") === "18" || /^M20 4/.test(d(node)),
        ),
        8,
        "blade-lower",
      );
      break;
    case "Save":
      move(
        list(paths, (node) => /^M7 3/.test(d(node))),
        0.7,
        0,
        "save-shutter",
      );
      draw(
        list(paths, (node) => /^M17 21/.test(d(node))),
        "save-slot",
      );
      break;
    case "Plus":
    case "Minus":
      transform(shapes, "scale(1.1)", "sign");
      break;
    case "Maximize":
      transform(shapes, "scale(1.1)", "corners");
      break;
    case "Square":
      transform(shapes, "scale(.9)", "stop");
      break;
    case "ArrowLeft":
    case "ChevronLeft":
      move(
        linear(shapes).length ? linear(shapes) : shapes,
        -1.5,
        0,
        "direction",
      );
      break;
    case "Delete":
      move(shapes, -1.2, 0, "direction");
      break;
    case "ChevronRight":
    case "LogOut":
      move(linear(shapes), 1.5, 0, "direction");
      break;
    case "ArrowUpRight":
      move(shapes, 1.1, -1.1, "direction");
      break;
    case "ChevronUp":
      move(shapes, 0, -1.5, "direction");
      break;
    case "ChevronDown":
      move(shapes, 0, 1.5, "direction");
      break;
    case "Link2":
      paths.forEach((node) =>
        move(
          [node],
          node.getBBox().x + node.getBBox().width / 2 < 12 ? 0.6 : -0.6,
          0,
          "link",
        ),
      );
      draw(tag(shapes, "line"), "link-bridge");
      break;
    case "RotateCcw":
    case "RotateCw":
    case "RefreshCw": {
      const sign = name === "RotateCcw" ? -1 : 1;
      result.push({
        nodes: shapes,
        name: "rotation",
        ...(phase === "hover"
          ? {
              frames: [
                { transform: "rotate(0deg)" },
                {
                  transform: `rotate(${sign * 18 * strength}deg)`,
                  offset: 0.5,
                },
                { transform: "rotate(0deg)" },
              ],
            }
          : {
              // Use 120deg waypoints so matrix decomposition from an interrupted
              // press/hover pose never collapses a 360deg rotation to 0deg.
              easing: iconSmoothEasing,
              frames: [
                { transform: "rotate(0deg)", easing: "linear" },
                {
                  transform: `rotate(${sign * 120}deg)`,
                  offset: 1 / 3,
                  easing: "linear",
                },
                {
                  transform: `rotate(${sign * 240}deg)`,
                  offset: 2 / 3,
                  easing: "linear",
                },
                { transform: `rotate(${sign * 360}deg)`, easing: "linear" },
              ],
            }),
      });
      break;
    }
    case "Undo2":
      draw(paths, "undo-arc");
      rotate(shapes, -12, "undo");
      break;
    case "Eye":
      blink(shapes);
      break;
    case "EyeOff":
      blink(list(shapes, (node) => !/^m2 2/.test(d(node))));
      draw(
        list(paths, (node) => /^m2 2/.test(d(node))),
        "slash",
      );
      break;
    case "LockKeyhole":
      move(paths, 0, -0.8, "shackle");
      transform(circles, "scale(1.15)", "keyhole", "12px 16px");
      break;
    case "Trash2":
      rotate(
        list(paths, (node) => {
          const box = node.getBBox();
          return box.y <= 6 && box.height <= 5;
        }),
        -9,
        "lid",
        "4px 6px",
      );
      break;
    case "X":
      transform(shapes, "scale(.87)", "close");
      break;
    case "Unlink":
      paths.forEach((node) => {
        const lowerLeft = node.getBBox().x < 10;
        move([node], lowerLeft ? -0.7 : 0.7, lowerLeft ? 0.7 : -0.7, "link");
      });
      draw(tag(shapes, "line"), "spark");
      break;
    case "Paintbrush":
    case "Pencil":
    case "Highlighter":
      rotate(shapes, -7, "nib", "3px 21px");
      break;
    case "Palette": {
      const ordered = [...circles].sort((a, b) => {
        const angle = (n: SVGGeometryElement) =>
          Math.atan2(
            Number(n.getAttribute("cy")) - 12,
            Number(n.getAttribute("cx")) - 12,
          );
        return angle(a) - angle(b);
      });
      stagger(ordered, "pigment");
      break;
    }
    case "Bold": {
      const base =
        parseFloat(getComputedStyle(shapes[0] || svg).strokeWidth) || 2;
      result.push({
        nodes: shapes,
        name: "weight",
        frames: [
          { strokeWidth: base },
          { strokeWidth: Number((base * 1.3).toFixed(2)), offset: 0.5 },
          { strokeWidth: base },
        ],
      });
      break;
    }
    case "Italic":
      transform(shapes, "skewX(-5deg)", "italic");
      break;
    case "Underline":
    case "Strikethrough":
      draw(tag(shapes, "line"), "decoration");
      break;
    case "Type":
      draw(shapes, "letter");
      break;
    case "PanelsTopLeft":
    case "PanelsLeftBottom":
      draw(paths, "divider");
      break;
    case "LayoutGrid":
      stagger(rects, "cell");
      break;
    case "List": {
      const rows = new Map<number, Elements>();
      for (const node of linear(paths)) {
        const y = Math.round(node.getBBox().y);
        const group = rows.get(y) || [];
        group.push(node);
        rows.set(y, group);
      }
      [...rows.entries()]
        .sort(([a], [b]) => a - b)
        .forEach(([, group], i) => {
          move(group, 1, 0, "row");
          result[result.length - 1].delay = Math.min(i * 36, 110);
        });
      break;
    }
    case "ListTodo":
      draw(
        list(paths, (node) => /^m3 17/.test(d(node))),
        "tick",
      );
      stagger(
        list(paths, (node) => /^M13 /.test(d(node))),
        "task",
        "x",
      );
      break;
    case "Check":
      draw(shapes, "tick");
      break;
    case "MoreHorizontal":
      stagger(
        [...circles].sort(
          (a, b) => Number(a.getAttribute("cx")) - Number(b.getAttribute("cx")),
        ),
        "dot",
      );
      break;
    case "WrapText":
      draw(paths, "wrap");
      break;
    case "ArrowLeftRight":
      shapes.forEach((node) =>
        move([node], node.getBBox().y < 12 ? -1.3 : 1.3, 0, "exchange"),
      );
      break;
    case "Pin":
      transform(shapes, "translateY(0.8px) rotate(7deg)", "pin", "12px 20px");
      break;
    case "MessageSquare":
      transform(shapes, "scale(1.05)", "bubble", "6px 19px");
      break;
    case "Mail":
      draw(paths, "flap");
      move(rects, 0, -0.5, "envelope");
      break;
    case "CircleHelp":
      rotate(paths, -6, "question");
      draw(paths, "question-stroke");
      break;
    case "Info":
      draw(linear(shapes), "info");
      transform(circles, "scale(1.04)", "info-ring");
      break;
    case "Search":
      transform(circles, "scale(1.06)", "lens", "11px 11px");
      move(paths, 0.35, 0.35, "handle");
      break;
    case "Bot":
      blink(
        list(paths, (node) => /^M(9|15) 13/.test(d(node))),
        "eyes",
        "12px 14px",
      );
      move(
        list(paths, (node) => d(node).startsWith("M12 8")),
        0,
        -1,
        "antenna",
      );
      break;
    case "Send":
      move(shapes, 1.7, -1.7, "flight");
      break;
    case "Play":
      move(shapes, 1.2, 0, "play");
      break;
    case "Terminal":
      move(
        list(
          shapes,
          (node) => node.tagName === "polyline" || /^m4 17/i.test(d(node)),
        ),
        1,
        0,
        "prompt",
      );
      draw(
        list(paths, (node) => /^M12 19/i.test(d(node))),
        "cursor",
      );
      break;
    case "Code2":
      shapes.forEach((node) => {
        const box = node.getBBox();
        const center = box.x + box.width / 2;
        if (center < 10) move([node], -1, 0, "bracket");
        else if (center > 14) move([node], 1, 0, "bracket");
        else rotate([node], -6, "slash");
      });
      break;
    case "VSCodeIcon":
      transform(shapes, "skewX(-3deg) scale(1.025)", "bracket");
      break;
    case "Box":
      draw(linear(paths), "edge");
      rotate(shapes, 3, "cube");
      break;
    case "Workflow":
    case "Network":
      rects.forEach((node) => {
        const center =
          Number(node.getAttribute("x")) +
          Number(node.getAttribute("width")) / 2;
        move([node], center < 11 ? -0.7 : center > 13 ? 0.7 : 0, -0.5, "node");
      });
      draw(paths, "connection");
      break;
    case "Image":
    case "ImagePlus":
      move(circles, 0, -0.8, "image-sun");
      draw(
        list(paths, (node) => /^m21 15|^m3 16|^m21 16/i.test(d(node))),
        "landscape",
      );
      if (name === "ImagePlus")
        transform(
          list(paths, (node) => /^M16 5|^M19 2/.test(d(node))),
          "scale(1.1)",
          "image-plus",
          "19px 5px",
        );
      break;
    case "FileText":
      draw(linear(paths), "file-lines");
      transform(
        list(paths, (node) => /^M14 2/.test(d(node))),
        "scale(1.06)",
        "fold",
        "14px 8px",
      );
      break;
    case "Folder":
      transform(paths, "skewX(-3deg) scaleY(.96)", "folder", "3px 20px");
      break;
    case "Calculator": {
      const ordered = [...dots(shapes)].sort((a, b) => {
        const ba = a.getBBox(),
          bb = b.getBBox();
        return Math.round(ba.y) - Math.round(bb.y) || ba.x - bb.x;
      });
      stagger(ordered, "key");
      break;
    }
    case "CalendarDays":
      stagger(dots(shapes), "date");
      move(
        list(paths, (node) => /^M3 9/.test(d(node))),
        0,
        -0.8,
        "page",
      );
      break;
    case "CalendarCheck": {
      const check = list(paths, (node) => /^m9 15/i.test(d(node)));
      draw(check.length ? check : paths.slice(-1), "check");
      move(
        list(paths, (node) => /^M3 9/.test(d(node))),
        0,
        -0.8,
        "page",
      );
      break;
    }
    case "Thermometer":
      draw(paths, "tube");
      result.push({
        nodes: list(all, (node) => node.hasAttribute("data-icon-detail")),
        name: "mercury",
        frames: [
          { strokeDasharray: "10 10", strokeDashoffset: 10, opacity: 0 },
          {
            strokeDasharray: "10 10",
            strokeDashoffset: 0,
            opacity: 0.65,
            offset: 0.55,
          },
          { strokeDasharray: "10 10", strokeDashoffset: 0, opacity: 0 },
        ],
      });
      break;
    case "Ruler": {
      const ticks = list(paths, (node) => d(node).length < 30).sort(
        (a, b) => a.getBBox().x - b.getBBox().x,
      );
      draw(ticks, "tick-marks");
      break;
    }
    case "CloudSun":
      move(
        list(paths, (node) => /^M13 22/.test(d(node))),
        0.6,
        0,
        "cloud",
      );
      rotate(linear(paths), -8, "sun", "12px 12px");
      break;
    case "Cloud":
      move(paths, 1.1, 0, "cloud");
      if (phase !== "hover")
        result.push({
          nodes: list(all, (node) => node.hasAttribute("data-icon-detail")),
          name: "sync-wave",
          frames: [
            { transform: "scale(.7)", opacity: 0 },
            { transform: "scale(1)", opacity: 0.3, offset: 0.4 },
            { transform: "scale(1.4)", opacity: 0 },
          ],
        });
      break;
    case "WifiOff":
      draw(paths, "signal");
      break;
    case "CircleAlert":
    case "FileWarning":
      draw(linear(shapes), "warning");
      transform(circles, "scale(1.04)", "warning-ring");
      break;
    case "Redo2":
      draw(paths, "redo-arc");
      rotate(shapes, 12, "redo");
      break;
    case "Hand":
      rotate(shapes, -8, "hand", "12px 19px");
      break;
    case "MousePointer2":
      move(shapes, -0.8, -0.8, "pointer");
      break;
    case "AlignStartHorizontal":
      draw(linear(paths), "guide");
      move(rects, 0, -0.8, "block");
      break;
    case "AlignEndHorizontal":
      draw(linear(paths), "guide");
      move(rects, 0, 0.8, "block");
      break;
    case "AlignStartVertical":
      draw(linear(paths), "guide");
      move(rects, -0.8, 0, "block");
      break;
    case "AlignEndVertical":
      draw(linear(paths), "guide");
      move(rects, 0.8, 0, "block");
      break;
    case "AlignCenterHorizontal": {
      const guides = linear(paths);
      draw(guides, "guide");
      list(paths, (node) => !guides.includes(node)).forEach((node) =>
        move(
          [node],
          0,
          node.getBBox().y + node.getBBox().height / 2 < 12 ? 0.6 : -0.6,
          "block",
        ),
      );
      break;
    }
    case "AlignCenterVertical": {
      const guides = linear(paths);
      draw(guides, "guide");
      list(paths, (node) => !guides.includes(node)).forEach((node) =>
        move(
          [node],
          node.getBBox().x + node.getBBox().width / 2 < 12 ? 0.6 : -0.6,
          0,
          "block",
        ),
      );
      break;
    }
    case "GitBranch":
      draw(paths, "branch");
      stagger(circles, "node");
      break;
    case "Shapes":
      move(paths, 0, -0.7, "triangle");
      move(rects, -0.5, 0.5, "square");
      move(circles, 0.5, 0.5, "circle");
      break;
    case "Sparkles": {
      const glints = linear(paths);
      transform(
        list(paths, (node) => !glints.includes(node)),
        "scale(1.08) rotate(8deg)",
        "star",
      );
      draw(glints, "glint");
      transform(circles, "scale(1.15)", "spark", "4px 20px");
      break;
    }
    default:
      draw(shapes, "outline");
  }
  // Keep a useful local stroke response if an upstream icon shape changes.
  if (!result.some((part) => part.nodes.length)) draw(shapes, "outline");
  return result.filter((part) => part.nodes.length);
}
