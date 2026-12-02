import {
  iconMotionRecipe,
  iconSmoothEasing,
  type MotionPhase,
} from "./iconMotionRecipes";
import { resetGearMotions, stopGearMotion, turnGear } from "./gearMotion";
import { stopCubeMotion, turnCube } from "./cubeMotion";
import {
  iconMotionPaused,
  iconMotionPauseRemaining,
  onIconMotionPause,
  pauseIconMotion,
} from "./iconMotionActivity";
const active = new Map<
  SVGSVGElement,
  { phase: MotionPhase | "settle"; animations: Set<Animation> }
>();
type Pose = Record<string, string>;
const properties = [
  "transform",
  "opacity",
  "strokeWidth",
  "strokeDasharray",
  "strokeDashoffset",
];
const cssName = (property: string) =>
  property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
function isAtRest(pose: Pose) {
  if (pose.opacity !== undefined && Math.abs(Number(pose.opacity) - 1) > 0.02)
    return false;
  if (pose.transform && pose.transform !== "none") {
    const m = new DOMMatrix(pose.transform);
    if (
      Math.abs(m.a - 1) > 0.01 ||
      Math.abs(m.b) > 0.01 ||
      Math.abs(m.c) > 0.01 ||
      Math.abs(m.d - 1) > 0.01 ||
      Math.abs(m.e) > 0.5 ||
      Math.abs(m.f) > 0.5
    )
      return false;
  }
  return true;
}
function currentPoses(svg: SVGSVGElement) {
  const poses = new Map<SVGGeometryElement, Pose>();
  for (const animation of active.get(svg)?.animations || []) {
    if (animation.playState === "finished" || animation.playState === "idle")
      continue;
    const effect = animation.effect as KeyframeEffect;
    const node = effect.target as SVGGeometryElement;
    if (!node) continue;
    const style = getComputedStyle(node),
      pose = poses.get(node) || {};
    for (const property of properties) {
      if (effect.getKeyframes().some((frame) => property in frame))
        pose[property] = style.getPropertyValue(cssName(property));
    }
    if ("transform" in pose) pose.transformOrigin = style.transformOrigin;
    poses.set(node, pose);
  }
  return poses;
}
function track(
  svg: SVGSVGElement,
  run: { phase: MotionPhase | "settle"; animations: Set<Animation> },
  animation: Animation,
) {
  run.animations.add(animation);
  const finish = () => {
    run.animations.delete(animation);
    if (!run.animations.size && active.get(svg) === run) {
      active.delete(svg);
      delete svg.dataset.iconPhase;
    }
  };
  void animation.finished.then(finish, finish);
}
function returnToRest(
  svg: SVGSVGElement,
  run: { phase: MotionPhase | "settle"; animations: Set<Animation> },
  node: SVGGeometryElement,
  pose: Pose,
) {
  if (!Object.keys(pose).length) return;
  const style = getComputedStyle(node),
    rest: Pose = {};
  for (const property of Object.keys(pose))
    rest[property] = style.getPropertyValue(cssName(property));
  // A complete length of dash is visually solid; switch back to CSS 'none'
  // only after its offset reaches the nearest solid period boundary.
  if (rest.strokeDasharray === "none") {
    rest.strokeDasharray = pose.strokeDasharray;
    if (pose.strokeDashoffset && pose.strokeDasharray) {
      const nums =
        pose.strokeDasharray.match(/-?\d*\.?\d+/g)?.map(Number) || [];
      const period =
        nums.length >= 2
          ? nums[0] + nums[1]
          : nums.length === 1
            ? nums[0] * 2
            : 0;
      const current = parseFloat(pose.strokeDashoffset);
      if (period > 0 && Number.isFinite(current))
        rest.strokeDashoffset = `${Math.round(current / period) * period}px`;
    }
  }
  if (Object.keys(pose).every((property) => pose[property] === rest[property]))
    return;
  track(
    svg,
    run,
    node.animate([pose, rest], {
      duration: 260,
      easing: "cubic-bezier(.22,1,.36,1)",
    }),
  );
}
const busy = new Set<SVGSVGElement>();
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const iconSelector = "svg[data-ui-icon]:not([data-icon-static])";
const interactive =
  "button,a[href],[role=button],label:has(input[type=color]),.preference-slider";
const decorative =
  ".component-type-icon,.component-mask,.tool-heading,.agent-header,.attachment-title,.card-top,.pin-bar,.toast,[role=alert]";
const cameraSurface = ".canvas,.share-surface,.canvas3d-stage";
const recent = new WeakMap<
  SVGSVGElement,
  { phase: MotionPhase; time: number }
>();
function hasLeaveMotion(svg: SVGSVGElement) {
  return (
    svg.dataset.uiIcon === "Settings" ||
    (svg.dataset.uiIcon === "ArrowLeft" &&
      !!svg.closest(".canvas-navigation")) ||
    (!!svg.closest(".bottom-tools") &&
      [
        "FileUp",
        "FolderUp",
        "Box",
        "ImagePlus",
        "ListTodo",
        "PanelsTopLeft",
      ].includes(svg.dataset.uiIcon || ""))
  );
}
function usable(svg: SVGSVGElement, allowBusy = false, explicit = false) {
  if (
    !svg.isConnected ||
    svg.hasAttribute("data-icon-static") ||
    svg.closest("[inert]") ||
    document.hidden ||
    reduced() ||
    (iconMotionPaused() && !explicit)
  )
    return false;
  if (
    !allowBusy &&
    (busy.has(svg) || svg.closest(":disabled,[aria-disabled=true]"))
  )
    return false;
  const box = svg.getBoundingClientRect();
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < innerHeight &&
    box.left < innerWidth
  );
}
export function stopIconMotion(svg: SVGSVGElement) {
  stopCubeMotion(svg);
  stopGearMotion(svg);
  const run = active.get(svg);
  active.delete(svg);
  run?.animations.forEach((animation) => animation.cancel());
  delete svg.dataset.iconPhase;
}
function settleIconMotion(svg: SVGSVGElement) {
  const poses = currentPoses(svg);
  stopIconMotion(svg);
  if (!usable(svg)) return;
  const run = { phase: "settle" as const, animations: new Set<Animation>() };
  active.set(svg, run);
  svg.dataset.iconPhase = "settle";
  for (const [node, pose] of poses) returnToRest(svg, run, node, pose);
  if (!run.animations.size) {
    active.delete(svg);
    delete svg.dataset.iconPhase;
  }
}
export function playIconMotion(svg: SVGSVGElement, phase: MotionPhase) {
  const explicit =
    (phase === "press" || phase === "click") && !!svg.closest(interactive);
  if (!usable(svg, phase === "busy", explicit)) return;
  if (
    svg.dataset.uiIcon === "Box" &&
    svg.closest(".bottom-tools") &&
    phase !== "busy" &&
    phase !== "entry"
  ) {
    const animations = turnCube(svg, phase);
    const existing = active.get(svg);
    if (
      existing &&
      animations.length > 0 &&
      animations.every((animation) => existing.animations.has(animation))
    ) {
      existing.phase = phase;
      svg.dataset.iconPhase = phase;
      return;
    }
    if (existing) {
      existing.animations.forEach((animation) => {
        if (!animations.includes(animation)) animation.cancel();
      });
    }
    const run = { phase, animations: new Set<Animation>() };
    active.set(svg, run);
    svg.dataset.iconPhase = phase;
    animations.forEach((animation) => track(svg, run, animation));
    return;
  }
  if (
    svg.dataset.uiIcon === "Settings" &&
    phase !== "busy" &&
    phase !== "entry"
  ) {
    // turnGear samples the old angle/velocity before cancelling its animation.
    const existing = active.get(svg);
    const animation = turnGear(svg, phase);
    existing?.animations.forEach((old) => {
      if (old !== animation) old.cancel();
    });
    if (animation) {
      const run = { phase, animations: new Set<Animation>() };
      active.set(svg, run);
      svg.dataset.iconPhase = phase;
      track(svg, run, animation);
    } else {
      active.delete(svg);
      delete svg.dataset.iconPhase;
    }
    return;
  }
  const last = recent.get(svg),
    now = performance.now();
  if (phase === "click" && last?.phase === phase && now - last.time < 70)
    return;
  const poses = currentPoses(svg);
  stopIconMotion(svg);
  const run = { phase, animations: new Set<Animation>() };
  const parts = iconMotionRecipe(svg, phase);
  if (!parts.length) return;
  // If a clipped wrap journey is interrupted mid-flight on leave, settle straight
  // back to rest instead of double-crossing the icon.
  if (
    phase === "leave" &&
    parts.every((part) => part.wrap) &&
    poses.size > 0 &&
    [...poses.values()].some((pose) => !isAtRest(pose))
  ) {
    active.set(svg, run);
    svg.dataset.iconPhase = phase;
    for (const [node, pose] of poses) returnToRest(svg, run, node, pose);
    if (!run.animations.size) {
      active.delete(svg);
      delete svg.dataset.iconPhase;
    }
    return;
  }
  recent.set(svg, { phase, time: now });
  active.set(svg, run);
  svg.dataset.iconPhase = phase;
  // Restore an interrupted gesture once before starting a stable infinite loop.
  // Repeating a captured matrix as the first frame can lose full rotations or
  // introduce a jump at every loop boundary.
  const bridgeBusy = phase === "busy" && poses.size > 0;
  // Several semantic parts can target different properties of the same path.
  const animated = new Map<SVGGeometryElement, Set<string>>();
  for (const part of parts)
    for (const node of part.nodes) {
      const keys = animated.get(node) || new Set<string>();
      for (const frame of part.frames)
        for (const property of properties)
          if (property in frame) keys.add(property);
      animated.set(node, keys);
    }
  for (const [node, pose] of poses) {
    const remaining = bridgeBusy
      ? pose
      : Object.fromEntries(
          Object.entries(pose).filter(
            ([property]) =>
              !animated.get(node)?.has(property) &&
              (property !== "transformOrigin" ||
                !animated.get(node)?.has("transform")),
          ),
        );
    returnToRest(svg, run, node, remaining);
  }
  for (const part of parts)
    for (const node of part.nodes) {
      node.setAttribute("data-motion-part", part.name);
      const frames: Keyframe[] = part.frames.map((frame) => ({
        ...frame,
        transformBox: "view-box",
        transformOrigin: part.origin || "12px 12px",
        easing:
          frame.easing ??
          (phase === "busy" && svg.dataset.uiIcon !== "Bot"
            ? "linear"
            : iconSmoothEasing),
      }));
      const pose = poses.get(node);
      if (pose && !bridgeBusy)
        for (const [property, value] of Object.entries(pose)) {
          if (
            property in frames[0] ||
            (property === "transformOrigin" && "transform" in frames[0])
          )
            frames[0][property] = value;
        }
      const animation = node.animate(frames, {
        duration:
          part.duration ??
          (phase === "busy"
            ? svg.dataset.uiIcon === "Bot"
              ? 2200
              : 1400
            : phase === "press"
              ? 160
              : phase === "hover"
                ? 440
                : 640),
        delay: (part.delay || 0) + (bridgeBusy ? 260 : 0),
        easing: part.easing ?? "linear",
        iterations: phase === "busy" ? Infinity : 1,
      });
      track(svg, run, animation);
    }
}
export function setIconBusy(svg: SVGSVGElement, value: boolean) {
  if (value) {
    busy.add(svg);
    playIconMotion(svg, "busy");
  } else {
    const wasBusy = busy.delete(svg);
    if (wasBusy && active.get(svg)?.phase === "busy") settleIconMotion(svg);
  }
}
export function releaseIconMotion(svg: SVGSVGElement) {
  busy.delete(svg);
  stopIconMotion(svg);
}
export function enterIconMotion(svg: SVGSVGElement) {
  if (
    !svg.closest(interactive) &&
    svg.closest(
      ".toast,[role=alert],[role=status],.component-mask,.diagram-error,.pdf-preview-error",
    )
  )
    playIconMotion(svg, "entry");
}
function owner(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest(interactive) ||
        target.closest(decorative) ||
        target.closest(iconSelector)
    : null;
}
function icons(control: Element, event?: { clientX: number }) {
  let result = [
    ...(control.matches(iconSelector) ? [control as SVGSVGElement] : []),
    ...control.querySelectorAll<SVGSVGElement>(iconSelector),
  ].filter((svg) => owner(svg) === control);
  if (control.matches(".preference-slider")) {
    const input = control.querySelector<HTMLInputElement>("input");
    const box = control.getBoundingClientRect();
    const index = event
      ? Math.max(
          0,
          Math.min(
            result.length - 1,
            Math.floor(
              ((event.clientX - box.left - 4) / (box.width - 8)) *
                result.length,
            ),
          ),
        )
      : Number(input?.value || 0);
    result = result[index] ? [result[index]] : [];
  }
  return result;
}
/** One delegated controller covers portals, menus, shares and dynamically added nodes. */
export function installIconMotion() {
  let press:
    | {
        pointer: number;
        x: number;
        y: number;
        cancelled: boolean;
        down: boolean;
        time: number;
        control: Element | null;
      }
    | undefined;
  let hover: Element | null = null;
  let sliderIcon: SVGSVGElement | undefined;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    [...active.keys()].forEach(stopIconMotion);
    resetGearMotions();
  };
  const resume = () => {
    clearTimeout(resumeTimer);
    const remaining = iconMotionPauseRemaining();
    if (remaining > 0) {
      resumeTimer = setTimeout(resume, Math.ceil(remaining) + 10);
      return;
    }
    busy.forEach((svg) => {
      if (!active.has(svg)) playIconMotion(svg, "busy");
    });
  };
  const removePause = onIconMotionPause(() => {
    // Camera changes caused by zoom/reset buttons must keep their click feedback.
    for (const [svg, run] of active) {
      if (
        (run.phase !== "click" && run.phase !== "press") ||
        !svg.closest(interactive)
      )
        stopIconMotion(svg);
    }
    resume();
  });
  const over = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    const next = owner(event.target);
    if (!next || next === owner(event.relatedTarget) || event.buttons) return;
    hover = next;
    const selected = icons(next, event);
    sliderIcon = next.matches(".preference-slider") ? selected[0] : undefined;
    selected.forEach((svg) => playIconMotion(svg, "hover"));
  };
  const leaveControl = (control: Element) => {
    icons(control).forEach((svg) => {
      if (hasLeaveMotion(svg)) playIconMotion(svg, "leave");
      else if (active.get(svg)?.phase === "hover") settleIconMotion(svg);
    });
  };
  const out = (event: PointerEvent) => {
    const current = owner(event.target);
    if (current && current !== owner(event.relatedTarget)) {
      if (!current.matches(":focus-visible")) leaveControl(current);
      if (hover === current) {
        hover = null;
        sliderIcon = undefined;
      }
    }
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (press?.down && press.pointer !== event.pointerId) {
      press.cancelled = true;
      cancel();
      return;
    }
    press = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      cancelled: false,
      down: true,
      time: performance.now(),
      control: owner(event.target),
    };
    if (press.control)
      icons(press.control, event).forEach((svg) =>
        playIconMotion(svg, "press"),
      );
  };
  const up = (event: PointerEvent) => {
    if (press?.pointer === event.pointerId) press.down = false;
  };
  const move = (event: PointerEvent) => {
    if (
      press &&
      event.pointerId === press.pointer &&
      event.buttons &&
      Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) >
        (event.pointerType === "touch" ? 8 : 4)
    ) {
      if (!press.cancelled) {
        press.cancelled = true;
        cancel();
      }
      if ((event.target as Element)?.closest?.(cameraSurface))
        pauseIconMotion();
    }
    if (event.buttons || !hover?.matches(".preference-slider")) return;
    const next = icons(hover, event)[0];
    if (next && next !== sliderIcon) {
      if (sliderIcon) settleIconMotion(sliderIcon);
      sliderIcon = next;
      playIconMotion(next, "hover");
    }
  };
  const click = (event: MouseEvent) => {
    const control = owner(event.target);
    const blocked = !!(
      event.detail &&
      press?.cancelled &&
      performance.now() - press.time < 1500
    );
    press = undefined;
    if (!control || blocked) return;
    // Non-action headers respond to exploration; their node owns selection.
    if (
      control.matches(interactive) ||
      control.matches(".component-type-icon,.component-mask") ||
      (control.matches(iconSelector) &&
        !!control.closest(
          ".card,.share-card,.group-list-card,.canvas3d-component,.miniature",
        )) ||
      (control.matches(
        ".tool-heading,.agent-header,.attachment-title,.card-top",
      ) &&
        !!control.closest(".card,.group-list-card"))
    )
      icons(control, event.detail ? event : undefined).forEach((svg) =>
        playIconMotion(svg, "click"),
      );
  };
  const focus = (event: FocusEvent) => {
    const control = owner(event.target);
    if (
      control &&
      event.target instanceof Element &&
      event.target.matches(":focus-visible")
    )
      icons(control).forEach((svg) => playIconMotion(svg, "hover"));
  };
  const input = (event: Event) => {
    if (
      !(event.target instanceof HTMLInputElement) ||
      !event.target.matches(".preference-range")
    )
      return;
    const control = event.target.closest(".preference-slider");
    if (control) icons(control).forEach((svg) => playIconMotion(svg, "click"));
  };
  const wheel = (event: WheelEvent) => {
    if ((event.target as Element)?.closest?.(cameraSurface))
      pauseIconMotion(220);
  };
  const abort = () => {
    if (press) press.cancelled = true;
    cancel();
  };
  const visibility = () => {
    if (document.hidden) abort();
    else resume();
  };
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const preference = () => {
    cancel();
    if (!media.matches) resume();
  };
  const listen = <K extends keyof DocumentEventMap>(
    type: K,
    fn: (e: DocumentEventMap[K]) => void,
  ) => document.addEventListener(type, fn, { capture: true, passive: true });
  listen("pointerover", over);
  listen("pointerout", out);
  listen("pointerdown", down);
  listen("pointermove", move);
  listen("pointerup", up);
  listen("click", click);
  listen("focusin", focus);
  const blur = (event: FocusEvent) => {
    const control = owner(event.target);
    if (control && !control.matches(":hover")) leaveControl(control);
  };
  listen("focusout", blur);
  listen("input", input);
  listen("wheel", wheel);
  listen("pointercancel", abort);
  listen("contextmenu", abort);
  listen("visibilitychange", visibility);
  window.addEventListener("blur", abort);
  window.addEventListener("focus", resume);
  media.addEventListener("change", preference);
  resume();
  return () => {
    removePause();
    clearTimeout(resumeTimer);
    cancel();
    document.removeEventListener("pointerover", over, true);
    document.removeEventListener("pointerout", out, true);
    document.removeEventListener("pointerdown", down, true);
    document.removeEventListener("pointermove", move, true);
    document.removeEventListener("pointerup", up, true);
    document.removeEventListener("click", click, true);
    document.removeEventListener("focusin", focus, true);
    document.removeEventListener("focusout", blur, true);
    document.removeEventListener("input", input, true);
    document.removeEventListener("wheel", wheel, true);
    document.removeEventListener("pointercancel", abort, true);
    document.removeEventListener("contextmenu", abort, true);
    document.removeEventListener("visibilitychange", visibility, true);
    window.removeEventListener("blur", abort);
    window.removeEventListener("focus", resume);
    media.removeEventListener("change", preference);
  };
}
