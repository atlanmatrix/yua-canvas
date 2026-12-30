import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Briefcase,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  MapPin,
  Repeat,
} from "lucide-react";
import {
  ArrowUpRight,
  Bell,
  BellOff,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "../../shared/icons";
import {
  locale,
  t as tr,
  usePreferences,
} from "../../shared/i18n";
import type { CanvasToastTone } from "../../shared/CanvasToast";
import { ModalBackdrop } from "../../shared/ModalBackdrop";
import { ScheduleCellContextMenu } from "./ScheduleCellContextMenu";
import {
  ScheduleItemEditor,
  type ScheduleItemDraftInput,
  type ScheduleItemSavePayload,
} from "./ScheduleItemEditor";
import {
  addDaysIso,
  buildMonthWeekLayouts,
  collectScheduleHeaderSummary,
  diffDaysIso,
  effectiveItemReminder,
  formatClockTime,
  formatDateRange,
  formatFullDate,
  formatHalfDayRange,
  formatIsoDate,
  formatIsoMonth,
  formatMonthHeading,
  formatReimbursementAmount,
  formatReminderLead,
  formatRepeatSummary,
  getReimbursementStatusOnDate,
  getScheduleItemsForDate,
  hasActiveReminderRules,
  isHalfDayScheduleKind,
  isRecurringItem,
  isScheduleItemCompleted,
  itemSpanDays,
  MONTH_WEEKDAYS_EN,
  MONTH_WEEKDAYS_ZH,
  monthGridDays,
  moveScheduleItemByDays,
  occurrenceStartOnDate,
  occursOnDate,
  parseStartMinutes,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUSES,
  REIMBURSEMENT_TYPE_LABELS,
  resolveScheduleItemKind,
  resolveSchedulePanAxis,
  SCHEDULE_KIND_LABELS,
  SCHEDULE_TONE_LABELS,
  schedulePanDeltaMonths,
  setReimbursementStatusOnDate,
  shiftIsoMonthChecked,
  sortScheduleItems,
  toggleScheduleItemCompleted,
  type ReimbursementStatus,
  type ScheduleItem,
  type ScheduleItemKind,
  type SchedulePresetKind,
  type ScheduleState,
  type ScheduleSummaryEntry,
  type ScheduleTone,
} from "./scheduleData";
import { ScheduleKindBadge } from "./ScheduleKindBadge";
import {
  getNotificationPermission,
  type ReminderPermission,
} from "./scheduleReminders";
import {
  collectWorkspaceScheduleEntries,
  CONTENT_GROUP_ICONS,
} from "./scheduleWorkspace";
import type { Board } from "../../data";
import {
  captureScheduleRevealOrigin,
  toAnchorRect,
  type AnchorRect,
  type ScheduleRevealOrigin,
} from "./scheduleReveal";
import {
  PAN_PANE_GAP,
  ScheduleMonthGrid,
  ScheduleNeighborPane,
  computeSameDayReorderTarget,
  copyScheduleText,
  formatDisplayTime,
  handleCardLinkClick,
  isSameCollapsed,
  renderDayItemsStackView,
  renderNowLine,
  renderScheduleDetailsBody,
  type CellContextMenuState,
  type CollapsedEntry,
  type CollapsedPayload,
  type CollapsedPopoverState,
  type DayItemsStackContext,
  type DetailPopoverState,
  type DetailsBubbleState,
  type ItemDropPreview,
  type ReorderTargetState,
} from "./ScheduleMonthGrid";
export { captureScheduleRevealOrigin, type ScheduleRevealOrigin };

// Year/month nav: gentle, smoothly overlapped zoom-out -> glide -> settle-in.
const NAV_ZOOM_SCALE = 0.74;
const NAV_ZOOM_GAP = 32;
const NAV_SHRINK_MS = 540;
const NAV_TRAVEL_MS = 810;
const NAV_GROW_MS = 660;
const NAV_TRAVEL_LEAD_RATIO = 0.42;
const NAV_GROW_OVERLAP_RATIO = 0.44;

function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

/**
 * Stage transform for a camera offset (unscaled px) viewed at `scale`, zooming
 * around the viewport center. The translate component is the on-screen offset.
 */
function stageTransform(x: number, y: number, scale = 1): string {
  if (Math.abs(scale - 1) < 1e-4) return `translate3d(${x}px, ${y}px, 0)`;
  return `translate3d(${x * scale}px, ${y * scale}px, 0) scale(${scale})`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function monthDiff(fromMonth: string, toMonth: string): number {
  const [fy, fm] = fromMonth.split("-").map(Number);
  const [ty, tm] = toMonth.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/** Pane index range visible for a camera offset at the given zoom scale. */
function zoomedPanAxisRange(
  offset: number,
  step: number,
  size: number,
  scale: number,
): [number, number] {
  const center = -offset;
  const half = size / (2 * Math.max(0.05, scale));
  const lo = (center - half - size / 2) / step;
  const hi = (center + half + size / 2) / step;
  const min = Math.max(-3, Math.floor(lo + 1e-6) + 1);
  const max = Math.min(3, Math.ceil(hi - 1e-6) - 1);
  return [Math.min(min, 0), Math.max(max, 0)];
}

function computeBubbleLayout(anchor: AnchorRect, width = 300) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const w = Math.min(width, vw - 16);
  const margin = 8;
  const gap = 10;
  const spaceBelow = vh - anchor.bottom - margin - gap;
  const spaceAbove = anchor.top - margin - gap;
  const placement: "top" | "bottom" =
    spaceBelow < 220 && spaceAbove > spaceBelow ? "top" : "bottom";
  const anchorCenter = anchor.left + anchor.width / 2;
  const left = Math.max(margin, Math.min(anchorCenter - w / 2, vw - w - margin));
  const arrowX = Math.max(14, Math.min(w - 14, anchorCenter - left));
  const style: CSSProperties & Record<string, string | number> = {
    position: "fixed",
    left,
    width: w,
    "--bubble-arrow-x": `${Math.round(arrowX)}px`,
  };
  if (placement === "top") {
    style.bottom = Math.max(margin, vh - anchor.top + gap);
    style.maxHeight = Math.max(160, spaceAbove);
  } else {
    style.top = Math.max(margin, anchor.bottom + gap);
    style.maxHeight = Math.max(160, spaceBelow);
  }
  return { style, placement };
}

type ScheduleEditorState = {
  key: string;
  preset?: "meeting";
  defaultKind?: ScheduleItemKind;
  initial?: ScheduleItemDraftInput;
  defaultDate?: string;
  defaultEndDate?: string;
};

type DragRangeState = {
  pointerId: number;
  anchorDate: string;
  currentDate: string;
  active: boolean;
};

type ItemDragState = {
  pointerId: number;
  itemId: string;
  itemTitle: string;
  timeLabel: string;
  kind: ScheduleItemKind;
  tone: ScheduleTone;
  occStart: string;
  spanDays: number;
  linkedMatter: boolean;
  anchorDate: string;
  hoveredDate: string | null;
  reorderTarget?: ReorderTargetState | null;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  sourceWidth: number;
  active: boolean;
};


function computeGhostTransform(
  clientX: number,
  clientY: number,
  drag: Pick<ItemDragState, "grabOffsetX" | "grabOffsetY">,
): string {
  const x = Math.round(clientX - drag.grabOffsetX);
  const y = Math.round(clientY - drag.grabOffsetY);
  return `translate3d(${x}px, ${y}px, 0)`;
}

type PanSessionState = {
  phase: "dragging" | "settling";
  baseMonth: string;
  colMin: number;
  colMax: number;
  rowMin: number;
  rowMax: number;
  targetCol: number;
  targetRow: number;
  targetMonth: string;
  originOverride?: { col: number; row: number; monthIso: string };
};

type PendingSettleState = {
  mode: "drag" | "nav";
  baseMonth: string;
  targetCol: number;
  targetRow: number;
  targetMonth: string;
  changed: boolean;
  stepX: number;
  stepY: number;
  currentX: number;
  currentY: number;
  /** Nav zoom transition: current stage scale and inter-month gap (px). */
  currentScale?: number;
  currentGap?: number;
};

type PanGestureState = {
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  stepX: number;
  stepY: number;
  moved: boolean;
  baseMonth: string;
  cellDate: string | null;
};

function makeItemId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `sch-${crypto.randomUUID().slice(0, 8)}`
    : `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}


function resolvePanTarget(
  baseMonth: string,
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
): { targetCol: number; targetRow: number; targetMonth: string } {
  const rawCol = resolveSchedulePanAxis(offsetX, width);
  const rawRow = resolveSchedulePanAxis(offsetY, height);
  if (rawCol === 0 && rawRow === 0) {
    return { targetCol: 0, targetRow: 0, targetMonth: baseMonth };
  }
  const checked = shiftIsoMonthChecked(
    baseMonth,
    schedulePanDeltaMonths(rawCol, rawRow),
  );
  if (!checked) {
    return { targetCol: 0, targetRow: 0, targetMonth: baseMonth };
  }
  return { targetCol: rawCol, targetRow: rawRow, targetMonth: checked };
}

function computePopoverStyle(anchor: AnchorRect): CSSProperties {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const width = Math.min(340, vw - 16);
  const estimatedHeight = 250;
  const margin = 8;
  const gap = 8;
  const spaceBelow = vh - anchor.bottom - margin - gap;
  const spaceAbove = anchor.top - margin - gap;
  const openAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
  const left = Math.max(
    margin,
    Math.min(anchor.left, vw - width - margin),
  );
  if (openAbove) {
    return {
      position: "fixed",
      left,
      bottom: Math.max(margin, vh - anchor.top + gap),
      width,
      maxHeight: Math.max(180, spaceAbove),
    };
  }
  return {
    position: "fixed",
    left,
    top: Math.max(margin, anchor.bottom + gap),
    width,
    maxHeight: Math.max(180, spaceBelow),
  };
}


export function SchedulePage({
  state,
  onChange,
  onClose,
  onCloseStart,
  resolveCloseOrigin,
  saveStatus,
  notificationPermission,
  onRequestReminderPermission,
  now: externalNow,
  workspaceRoot,
  onEditMatter,
  onDeleteMatter,
  onToggleMatterCompleted,
  onMoveMatter,
  onReorderMatters,
  onNotify,
  onBeforeOpenLink,
  onNavigateToCard,
  revealFrom,
}: {
  state: ScheduleState;
  onChange?: (
    next: ScheduleState,
    options?: { navigationOnly?: boolean },
  ) => void;
  onClose: () => void;
  onCloseStart?: () => void;
  resolveCloseOrigin?: () => ScheduleRevealOrigin | null;
  saveStatus?: string;
  notificationPermission?: ReminderPermission;
  onRequestReminderPermission?: (
    fromButton?: boolean,
  ) => Promise<ReminderPermission>;
  now?: Date;
  workspaceRoot?: Board;
  onEditMatter?: (cardId: string, path: string[]) => void;
  onDeleteMatter?: (cardId: string, path: string[]) => void;
  onToggleMatterCompleted?: (
    cardId: string,
    path: string[],
    dateIso: string,
  ) => void;
  onMoveMatter?: (cardId: string, path: string[], deltaDays: number) => void;
  onReorderMatters?: (
    updates: Array<{ cardId: string; path: string[]; sortOrder: number }>,
  ) => void;
  onNotify?: (message: string, tone?: CanvasToastTone) => void;
  onBeforeOpenLink?: () => void;
  onNavigateToCard?: (path: string[], cardId: string) => void;
  /** When set, the page expands out of this element with a mask reveal. */
  revealFrom?: ScheduleRevealOrigin | null;
}) {
  usePreferences();
  const lang = locale();
  const editable = !!onChange;

  const [localNow, setLocalNow] = useState(() => externalNow || new Date());
  useEffect(() => {
    if (externalNow) {
      setLocalNow(externalNow);
      return;
    }
    let timer = 0;
    const scheduleTick = () => {
      const current = new Date();
      const delay =
        (60 - current.getSeconds()) * 1000 - current.getMilliseconds() + 50;
      timer = window.setTimeout(() => {
        setLocalNow(new Date());
        scheduleTick();
      }, Math.max(250, delay));
    };
    scheduleTick();
    return () => window.clearTimeout(timer);
  }, [externalNow]);
  const now = externalNow || localNow;

  const todayIso = formatIsoDate(now);
  const todayMonth = formatIsoMonth(now);
  const currentClock = formatClockTime(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const workspaceEntries = useMemo(
    () => collectWorkspaceScheduleEntries(workspaceRoot, now),
    [workspaceRoot, todayIso, lang],
  );
  const combinedItems = useMemo(
    () => [...state.items, ...workspaceEntries.matters.map((m) => m.item)],
    [state.items, workspaceEntries.matters],
  );
  const headerSummary = useMemo(
    () => collectScheduleHeaderSummary(combinedItems, now),
    [combinedItems, now],
  );

  // Local navigation overrides when viewing a read-only shared board.
  const [readonlyMonth, setReadonlyMonth] = useState<string | null>(null);
  const [readonlySelected, setReadonlySelected] = useState<string | null>(null);
  const activeMonth = (!editable && readonlyMonth) || state.month || todayMonth;
  const selectedDate =
    (!editable && readonlySelected) || state.selectedDate || todayIso;

  const [detailPopover, setDetailPopover] = useState<DetailPopoverState | null>(
    null,
  );
  const [detailsBubble, setDetailsBubble] = useState<DetailsBubbleState | null>(
    null,
  );
  const [summaryModalTab, setSummaryModalTab] = useState<
    "overdue" | "important" | null
  >(null);
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState<ScheduleEditorState | null>(
    null,
  );
  const [dragRange, setDragRange] = useState<DragRangeState | null>(null);
  const dragRangeRef = useRef<DragRangeState | null>(null);
  dragRangeRef.current = dragRange;
  const [itemDrag, setItemDrag] = useState<ItemDragState | null>(null);
  const itemDragRef = useRef<ItemDragState | null>(null);
  itemDragRef.current = itemDrag;
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const dragGhostPosRef = useRef({ clientX: 0, clientY: 0 });
  const [dragHoverNav, setDragHoverNav] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gridWrapRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const detailsBubbleRef = useRef<HTMLDivElement>(null);
  const collapsedRef = useRef<HTMLDivElement>(null);
  const cellMenuRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLElement>(null);
  const revealMaskRef = useRef<HTMLDivElement>(null);
  const [collapsedPopover, setCollapsedPopover] =
    useState<CollapsedPopoverState | null>(null);
  const [cellMenu, setCellMenu] = useState<CellContextMenuState | null>(null);
  const [revealing, setRevealing] = useState(
    () => !!revealFrom && !prefersReducedMotion(),
  );
  const [closingOrigin, setClosingOrigin] =
    useState<ScheduleRevealOrigin | null>(null);
  const closingRef = useRef(false);
  const revealAnimsRef = useRef<Animation[]>([]);
  const closeFromClipRef = useRef("inset(0px 0px 0px 0px round 0px)");
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [nowRail, setNowRail] = useState<{
    top: number;
    rowTop: number;
    rowBottom: number;
    todayLeft: number;
    todayRight: number;
  } | null>(null);
  const [, setRailTick] = useState(0);

  const [panSession, setPanSession] = useState<PanSessionState | null>(null);
  const panGestureRef = useRef<PanGestureState | null>(null);
  const settleRafRef = useRef<number | null>(null);
  const pendingSettleRef = useRef<PendingSettleState | null>(null);
  const stageOffsetRef = useRef<{ x: number; y: number; scale?: number } | null>(
    null,
  );
  const resetScrollAfterCommitRef = useRef(false);
  const panCleanupRef = useRef<(() => void) | null>(null);
  const contextSuppressCleanupRef = useRef<(() => void) | null>(null);

  const permission = notificationPermission ?? getNotificationPermission();
  const anyItemReminderEnabled = useMemo(
    () =>
      combinedItems.some((item) =>
        hasActiveReminderRules(
          effectiveItemReminder(item, state.reminderRules),
        ),
      ),
    [combinedItems, state.reminderRules],
  );
  const permissionMissing =
    anyItemReminderEnabled && permission !== "granted";

  const commit = (
    next: ScheduleState,
    options?: { navigationOnly?: boolean },
  ) => {
    const clean: ScheduleState = {
      version: 1,
      month: next.month,
      selectedDate: next.selectedDate,
      ...(next.baseDate ? { baseDate: next.baseDate } : {}),
      items: next.items,
    };
    onChange?.(clean, options);
  };

  const latestNavRef = useRef({
    state,
    activeMonth,
    editable,
    commit,
  });
  latestNavRef.current = { state, activeMonth, editable, commit };

  const commitNavMonth = (nextMonth: string, nextSelectedDate?: string) => {
    const nav = latestNavRef.current;
    const nextState: ScheduleState = {
      ...nav.state,
      month: nextMonth,
      ...(nextSelectedDate ? { selectedDate: nextSelectedDate } : {}),
    };
    latestNavRef.current = {
      ...nav,
      activeMonth: nextMonth,
      state: nextState,
    };
    if (nav.editable) {
      nav.commit(nextState, { navigationOnly: true });
    } else {
      setReadonlyMonth(nextMonth);
      if (nextSelectedDate) setReadonlySelected(nextSelectedDate);
    }
  };

  const resetStageStyle = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.transform = "";
    stage.style.removeProperty("--schedule-pan-gap");
  };

  const finishSettle = (targetMonth: string, changed: boolean) => {
    if (settleRafRef.current !== null) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }
    pendingSettleRef.current = null;
    panGestureRef.current = null;
    stageOffsetRef.current = null;
    resetScrollAfterCommitRef.current = changed;
    if (!changed) resetStageStyle();
    setPanSession(null);
    if (changed) {
      commitNavMonth(targetMonth);
    }
  };

  const cancelActivePan = () => {
    panCleanupRef.current?.();
    panCleanupRef.current = null;
    if (settleRafRef.current !== null) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }
    panGestureRef.current = null;
    pendingSettleRef.current = null;
    stageOffsetRef.current = null;
    resetScrollAfterCommitRef.current = false;
    resetStageStyle();
    setPanSession(null);
  };

  const beginSettle = (
    cur: PanGestureState,
    cancelled: boolean,
    instant: boolean,
  ) => {
    const resolved = cancelled
      ? { targetCol: 0, targetRow: 0, targetMonth: cur.baseMonth }
      : resolvePanTarget(
          cur.baseMonth,
          cur.offsetX,
          cur.offsetY,
          cur.stepX,
          cur.stepY,
        );
    const { targetCol, targetRow, targetMonth } = resolved;
    const goalX = -targetCol * cur.stepX;
    const goalY = -targetRow * cur.stepY;
    const startX = cur.offsetX;
    const startY = cur.offsetY;
    const changed = targetMonth !== cur.baseMonth;
    const dist = Math.hypot(goalX - startX, goalY - startY);
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (instant || reduceMotion || dist < 0.5) {
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${goalX}px, ${goalY}px, 0)`;
      }
      finishSettle(targetMonth, changed);
      return;
    }

    const settleState: PendingSettleState = {
      mode: "drag",
      baseMonth: cur.baseMonth,
      targetCol,
      targetRow,
      targetMonth,
      changed,
      stepX: cur.stepX,
      stepY: cur.stepY,
      currentX: startX,
      currentY: startY,
    };
    pendingSettleRef.current = settleState;
    stageOffsetRef.current = { x: startX, y: startY };
    setPanSession({
      phase: "settling",
      baseMonth: cur.baseMonth,
      colMin: targetCol - 1,
      colMax: targetCol + 1,
      rowMin: targetRow - 1,
      rowMax: targetRow + 1,
      targetCol,
      targetRow,
      targetMonth,
    });

    const minDim = Math.max(1, Math.min(cur.stepX, cur.stepY));
    const duration = Math.round(200 + Math.min(1, dist / minDim) * 120);
    let started: number | null = null;

    const step = (ts: number) => {
      if (pendingSettleRef.current !== settleState) return;
      if (started === null) started = ts;
      const elapsed = Math.max(0, ts - started);
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - (1 - t) ** 3;
      const x = startX + (goalX - startX) * eased;
      const y = startY + (goalY - startY) * eased;
      settleState.currentX = x;
      settleState.currentY = y;
      stageOffsetRef.current = { x, y };
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
      if (t < 1) {
        settleRafRef.current = requestAnimationFrame(step);
      } else {
        finishSettle(targetMonth, changed);
      }
    };
    settleRafRef.current = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    if (resetScrollAfterCommitRef.current) {
      resetScrollAfterCommitRef.current = false;
      if (gridWrapRef.current) {
        gridWrapRef.current.scrollTop = 0;
        gridWrapRef.current.scrollLeft = 0;
      }
    }
    if (panSession === null) {
      stageOffsetRef.current = null;
      resetStageStyle();
      return;
    }
    if (stageRef.current && stageOffsetRef.current) {
      const { x, y, scale } = stageOffsetRef.current;
      stageRef.current.style.transform = stageTransform(x, y, scale);
    }
  }, [panSession, activeMonth]);

  useEffect(() => {
    if (!panSession) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      viewport.removeEventListener("wheel", onWheel);
    };
  }, [panSession !== null]);

  useEffect(() => {
    return () => {
      panCleanupRef.current?.();
      panCleanupRef.current = null;
      contextSuppressCleanupRef.current?.();
      contextSuppressCleanupRef.current = null;
      if (settleRafRef.current !== null) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = null;
      }
    };
  }, []);

  const handleViewportPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (e.button !== 2 || e.pointerType === "touch") return;
    if (dragRangeRef.current?.active || itemDragRef.current?.active) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

    contextSuppressCleanupRef.current?.();
    contextSuppressCleanupRef.current = null;
    setCellMenu(null);

    const hadPendingSettle = Boolean(pendingSettleRef.current);
    let effectiveBaseMonth = latestNavRef.current.activeMonth;
    if (pendingSettleRef.current) {
      const pending = pendingSettleRef.current;
      if (settleRafRef.current !== null) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = null;
      }
      pendingSettleRef.current = null;
      stageOffsetRef.current = null;
      if (pending.changed || pending.mode === "nav") {
        effectiveBaseMonth = pending.targetMonth;
        if (gridWrapRef.current) {
          gridWrapRef.current.scrollTop = 0;
          gridWrapRef.current.scrollLeft = 0;
        }
        if (pending.changed) {
          commitNavMonth(pending.targetMonth);
        }
      }
      resetStageStyle();
      resetScrollAfterCommitRef.current = false;
      setPanSession(null);
    }

    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const targetEl = e.target as Element | null;
    const onWeekdayHeader = Boolean(targetEl?.closest(".schedule-month-weekdays"));
    const directCell = targetEl?.closest<HTMLElement>(
      ".schedule-month-cell[data-date]",
    );
    const cellDate =
      hadPendingSettle || onWeekdayHeader
        ? null
        : directCell?.dataset.date || dateAtPoint(e.clientX, e.clientY);

    panCleanupRef.current?.();
    const gesture: PanGestureState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: 0,
      offsetY: 0,
      stepX: rect.width + PAN_PANE_GAP,
      stepY: rect.height + PAN_PANE_GAP,
      moved: false,
      baseMonth: effectiveBaseMonth,
      cellDate,
    };
    panGestureRef.current = gesture;

    const cleanupListeners = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("contextmenu", onContextMenuCapture, true);
      window.removeEventListener("keydown", onKeyDownCapture, true);
      if (panCleanupRef.current === cleanupListeners) {
        panCleanupRef.current = null;
      }
    };

    const suppressTrailingContextMenu = () => {
      contextSuppressCleanupRef.current?.();
      let timerId = 0;
      const removeSuppress = () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
        window.removeEventListener("contextmenu", suppressOnce, true);
        if (contextSuppressCleanupRef.current === removeSuppress) {
          contextSuppressCleanupRef.current = null;
        }
      };
      const suppressOnce = (ce: MouseEvent) => {
        ce.preventDefault();
        ce.stopPropagation();
        removeSuppress();
      };
      window.addEventListener("contextmenu", suppressOnce, true);
      const rafId = window.requestAnimationFrame(() => {
        timerId = window.setTimeout(removeSuppress, 50);
      });
      contextSuppressCleanupRef.current = removeSuppress;
    };

    const finishPointerGesture = (
      cancelled: boolean,
      instant: boolean,
      endPoint?: { x: number; y: number },
    ) => {
      const cur = panGestureRef.current;
      cleanupListeners();
      if (!cur) return;
      if (!cur.moved) {
        panGestureRef.current = null;
        if (!cancelled && latestNavRef.current.editable && cur.cellDate) {
          suppressTrailingContextMenu();
          setDetailPopover(null);
          setCollapsedPopover(null);
          setCellMenu({
            dateIso: cur.cellDate,
            x: endPoint?.x ?? cur.startX,
            y: endPoint?.y ?? cur.startY,
          });
        }
        return;
      }
      suppressTrailingContextMenu();
      panGestureRef.current = null;
      beginSettle(cur, cancelled, instant);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const cur = panGestureRef.current;
      if (!cur || ev.pointerId !== cur.pointerId) return;
      if (cur.moved && (ev.buttons & 2) === 0) {
        finishPointerGesture(false, false, { x: ev.clientX, y: ev.clientY });
        return;
      }
      const dx = ev.clientX - cur.startX;
      const dy = ev.clientY - cur.startY;
      if (!cur.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        cur.moved = true;
        setDetailPopover(null);
        window.getSelection()?.removeAllRanges();
      }
      cur.offsetX = dx;
      cur.offsetY = dy;
      stageOffsetRef.current = { x: dx, y: dy };
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
      const { targetCol, targetRow, targetMonth } = resolvePanTarget(
        cur.baseMonth,
        dx,
        dy,
        cur.stepX,
        cur.stepY,
      );
      const windowCol = Math.round(-dx / cur.stepX) || 0;
      const windowRow = Math.round(-dy / cur.stepY) || 0;
      const colMin = windowCol - 1;
      const colMax = windowCol + 1;
      const rowMin = windowRow - 1;
      const rowMax = windowRow + 1;
      setPanSession((prev) => {
        if (
          prev &&
          prev.phase === "dragging" &&
          prev.baseMonth === cur.baseMonth &&
          prev.colMin === colMin &&
          prev.colMax === colMax &&
          prev.rowMin === rowMin &&
          prev.rowMax === rowMax &&
          prev.targetCol === targetCol &&
          prev.targetRow === targetRow &&
          prev.targetMonth === targetMonth
        ) {
          return prev;
        }
        return {
          phase: "dragging",
          baseMonth: cur.baseMonth,
          colMin,
          colMax,
          rowMin,
          rowMax,
          targetCol,
          targetRow,
          targetMonth,
        };
      });
    };

    const onPointerUp = (ev: PointerEvent) => {
      const cur = panGestureRef.current;
      if (!cur || ev.pointerId !== cur.pointerId) return;
      finishPointerGesture(false, false, { x: ev.clientX, y: ev.clientY });
    };

    const onPointerCancel = (ev: PointerEvent) => {
      const cur = panGestureRef.current;
      if (!cur || ev.pointerId !== cur.pointerId) return;
      finishPointerGesture(true, false);
    };

    const onWindowBlur = () => {
      finishPointerGesture(true, true);
    };

    const onContextMenuCapture = (ce: MouseEvent) => {
      ce.preventDefault();
      ce.stopPropagation();
    };

    const onKeyDownCapture = (ke: KeyboardEvent) => {
      if (ke.key === "Escape") {
        ke.preventDefault();
        ke.stopPropagation();
        finishPointerGesture(true, false);
      }
    };

    panCleanupRef.current = cleanupListeners;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("contextmenu", onContextMenuCapture, true);
    window.addEventListener("keydown", onKeyDownCapture, true);
  };

  const requestClose = () => {
    if (closingRef.current) return;
    cancelActivePan();
    setDetailPopover(null);
    setDetailsBubble(null);
    setSummaryModalTab(null);
    setCollapsedPopover(null);
    setCellMenu(null);
    const origin =
      resolveCloseOrigin?.() ??
      captureScheduleRevealOrigin(
        document.querySelector(".schedule-entry-button"),
      ) ??
      revealFrom ??
      null;
    const page = pageRef.current;
    const currentClip =
      revealing && page ? window.getComputedStyle(page).clipPath : "";
    closeFromClipRef.current =
      currentClip && currentClip.startsWith("inset(")
        ? currentClip
        : "inset(0px 0px 0px 0px round 0px)";
    if (
      !origin ||
      !page ||
      typeof page.animate !== "function" ||
      prefersReducedMotion()
    ) {
      closingRef.current = true;
      onCloseRef.current();
      return;
    }
    closingRef.current = true;
    for (const anim of revealAnimsRef.current) {
      anim.onfinish = null;
      anim.oncancel = null;
      anim.cancel();
    }
    revealAnimsRef.current = [];
    setRevealing(false);
    onCloseStart?.();
    setClosingOrigin(origin);
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;

  // Escape closes standalone schedule page when no drag, pan, inner modal/popover, or external dialog is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Escape") return;
      if (
        closingRef.current ||
        dragRange?.active ||
        itemDrag?.active ||
        panSession ||
        panGestureRef.current?.moved ||
        detailPopover ||
        detailsBubble ||
        summaryModalTab ||
        collapsedPopover ||
        cellMenu ||
        dayModalDate ||
        editorDraft
      )
        return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      requestCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    dragRange?.active,
    itemDrag?.active,
    panSession,
    detailPopover,
    detailsBubble,
    summaryModalTab,
    collapsedPopover,
    cellMenu,
    dayModalDate,
    editorDraft,
  ]);

  // Dismiss item detail popover on outside click or Escape
  useEffect(() => {
    if (!detailPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".schedule-item")) return;
      setDetailPopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDetailPopover(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [detailPopover]);

  // Dismiss item details info bubble on outside click or Escape
  useEffect(() => {
    if (!detailsBubble) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (detailsBubbleRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-details-trigger]"))
        return;
      setDetailsBubble(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDetailsBubble(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [detailsBubble]);

  // Dismiss collapsed-content bubble on outside click or Escape
  useEffect(() => {
    if (!collapsedPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (collapsedRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest(".schedule-collapsed-trigger")
      )
        return;
      setCollapsedPopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setCollapsedPopover(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [collapsedPopover]);

  // Dismiss date cell context menu on outside click, Escape, or window blur
  useEffect(() => {
    if (!cellMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (cellMenuRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest(".context-submenu, .submenu-bridge")
      )
        return;
      setCellMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setCellMenu(null);
      }
    };
    const onBlur = () => setCellMenu(null);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [cellMenu]);

  // Entry reveal: the page grows out of the entry button through an
  // expanding clip mask while a button-colored veil fades away.
  useLayoutEffect(() => {
    if (!revealing) return;
    const page = pageRef.current;
    const origin = revealFrom;
    if (
      !page ||
      !origin ||
      typeof page.animate !== "function" ||
      prefersReducedMotion()
    ) {
      setRevealing(false);
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = origin.rect;
    const from = `inset(${Math.max(0, r.top)}px ${Math.max(0, vw - r.right)}px ${Math.max(0, vh - r.bottom)}px ${Math.max(0, r.left)}px round ${origin.radius}px)`;
    const to = `inset(0px 0px 0px 0px round 0px)`;
    const duration = 620;
    const clip = page.animate([{ clipPath: from }, { clipPath: to }], {
      duration,
      easing: "cubic-bezier(0.76, 0, 0.24, 1)",
    });
    const veil = revealMaskRef.current?.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.28 },
        { opacity: 0, offset: 1 },
      ],
      { duration, easing: "cubic-bezier(0.33, 0, 0.2, 1)", fill: "forwards" },
    );
    const anims: Animation[] = [clip];
    if (veil) anims.push(veil);
    revealAnimsRef.current = anims;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (revealAnimsRef.current === anims) revealAnimsRef.current = [];
      setRevealing(false);
    };
    clip.onfinish = finish;
    clip.oncancel = finish;
    return () => {
      clip.onfinish = null;
      clip.oncancel = null;
      clip.cancel();
      veil?.cancel();
      if (revealAnimsRef.current === anims) revealAnimsRef.current = [];
    };
    // Mount-only: the reveal runs once per page open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Exit mask: shrink back into the schedule entry button (exact reverse of reveal).
  useLayoutEffect(() => {
    if (!closingOrigin) return;
    const page = pageRef.current;
    if (!page || typeof page.animate !== "function" || prefersReducedMotion()) {
      onCloseRef.current();
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = closingOrigin.rect;
    const from = closeFromClipRef.current;
    const to = `inset(${Math.max(0, r.top)}px ${Math.max(0, vw - r.right)}px ${Math.max(0, vh - r.bottom)}px ${Math.max(0, r.left)}px round ${closingOrigin.radius}px)`;
    const duration = 620;
    const clip = page.animate([{ clipPath: from }, { clipPath: to }], {
      duration,
      easing: "cubic-bezier(0.76, 0, 0.24, 1)",
      fill: "forwards",
    });
    const veil = revealMaskRef.current?.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 1, offset: 0.72 },
        { opacity: 1, offset: 1 },
      ],
      { duration, easing: "cubic-bezier(0.8, 0, 0.67, 1)", fill: "forwards" },
    );
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onCloseRef.current();
    };
    clip.onfinish = finish;
    clip.oncancel = finish;
    return () => {
      clip.onfinish = null;
      clip.oncancel = null;
      clip.cancel();
      veil?.cancel();
    };
  }, [closingOrigin]);

  useEffect(() => {
    const onResize = () => setRailTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Current-time rail: starts from the left screen edge (dimmed across non-today
  // cells) and crosses all the way through today's cell.
  useLayoutEffect(() => {
    const page = pageRef.current;
    const grid = gridRef.current;
    let next: typeof nowRail = null;
    if (page && grid && !panSession) {
      const cell = grid.querySelector<HTMLElement>(
        '.schedule-month-cell[data-today="true"]',
      );
      const row = cell?.closest<HTMLElement>(".schedule-month-week");
      if (cell && row) {
        const pr = page.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        const cr = cell.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, currentMinutes / (24 * 60)));
        const todayLeft = Math.max(0, Math.round(cr.left - pr.left));
        const todayRight = Math.max(todayLeft, Math.round(cr.right - pr.left));
        next = {
          top: Math.round(rr.top - pr.top + rr.height * ratio),
          rowTop: Math.round(rr.top - pr.top),
          rowBottom: Math.round(rr.bottom - pr.top),
          todayLeft,
          todayRight,
        };
      }
    }
    setNowRail((prev) =>
      prev === next ||
      (prev &&
        next &&
        prev.top === next.top &&
        prev.rowTop === next.rowTop &&
        prev.rowBottom === next.rowBottom &&
        prev.todayLeft === next.todayLeft &&
        prev.todayRight === next.todayRight)
        ? prev
        : next,
    );
  });
  const startNavTransition = (
    nextMonth: string,
    deltaCol: number,
    deltaRow: number,
    options?: {
      selectedDate?: string;
      originOverride?: { col: number; row: number; monthIso: string };
      clampStart?: boolean;
    },
  ) => {
    const pending = pendingSettleRef.current;
    if (panGestureRef.current) {
      panCleanupRef.current?.();
      panCleanupRef.current = null;
      panGestureRef.current = null;
    }
    setDetailPopover(null);
    setCollapsedPopover(null);
    setCellMenu(null);
    if (settleRafRef.current !== null) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }

    const rect = viewportRef.current?.getBoundingClientRect();
    const commitInstantly = () => {
      pendingSettleRef.current = null;
      stageOffsetRef.current = null;
      resetScrollAfterCommitRef.current = true;
      resetStageStyle();
      setPanSession(null);
      commitNavMonth(nextMonth, options?.selectedDate);
    };
    if (
      !rect ||
      rect.width <= 0 ||
      rect.height <= 0 ||
      prefersReducedMotion()
    ) {
      commitInstantly();
      return;
    }

    const width = rect.width;
    const height = rect.height;
    const stepX = width + PAN_PANE_GAP;
    const stepY = height + PAN_PANE_GAP;
    // Camera offset in pane units relative to the incoming month. Retargeting
    // mid-flight continues from wherever the previous transition currently is.
    const prevNormX =
      pending && pending.stepX > 0 ? pending.currentX / pending.stepX : 0;
    const prevNormY =
      pending && pending.stepY > 0 ? pending.currentY / pending.stepY : 0;
    const rawStartNX = prevNormX + (pending ? pending.targetCol : 0) + deltaCol;
    const rawStartNY = prevNormY + (pending ? pending.targetRow : 0) + deltaRow;
    const startNX = options?.clampStart
      ? Math.max(-2, Math.min(2, rawStartNX))
      : rawStartNX;
    const startNY = options?.clampStart
      ? Math.max(-2, Math.min(2, rawStartNY))
      : rawStartNY;
    if (Math.hypot(startNX, startNY) < 1e-3) {
      commitInstantly();
      return;
    }
    const startScale = pending?.currentScale ?? 1;
    const startGap = pending?.currentGap ?? PAN_PANE_GAP;

    // Gently pull back, begin gliding before shrink finishes, and ease back in
    // before the glide stops so scale, gap, and position move as one fluid arc.
    const shrinkRatio = Math.max(
      0,
      Math.min(1, (startScale - NAV_ZOOM_SCALE) / (1 - NAV_ZOOM_SCALE)),
    );
    const shrinkMs = NAV_SHRINK_MS * shrinkRatio;
    const dist = Math.hypot(startNX, startNY);
    const travelMs = NAV_TRAVEL_MS * (0.8 + 0.2 * Math.min(2.5, dist));
    const travelStart = shrinkMs * NAV_TRAVEL_LEAD_RATIO;
    const travelEnd = travelStart + travelMs;
    const growStart = Math.max(
      shrinkMs,
      travelEnd - NAV_GROW_MS * NAV_GROW_OVERLAP_RATIO,
    );
    const totalMs = Math.max(travelEnd, growStart + NAV_GROW_MS);
    const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

    const frameAt = (elapsed: number) => {
      let scale: number;
      let gap: number;
      if (shrinkMs > 0 && elapsed < shrinkMs) {
        const p = easeInOutSine(elapsed / shrinkMs);
        scale = lerp(startScale, NAV_ZOOM_SCALE, p);
        gap = lerp(startGap, NAV_ZOOM_GAP, p);
      } else if (elapsed < growStart) {
        scale = NAV_ZOOM_SCALE;
        gap =
          shrinkMs > 0
            ? NAV_ZOOM_GAP
            : lerp(
                startGap,
                NAV_ZOOM_GAP,
                easeInOutSine(growStart > 0 ? elapsed / growStart : 1),
              );
      } else {
        const p = easeInOutSine((elapsed - growStart) / NAV_GROW_MS);
        scale = lerp(NAV_ZOOM_SCALE, 1, p);
        gap = lerp(NAV_ZOOM_GAP, PAN_PANE_GAP, p);
      }
      const travelP =
        elapsed <= travelStart
          ? 0
          : elapsed >= travelEnd
            ? 1
            : easeInOutSine((elapsed - travelStart) / travelMs);
      const nx = startNX * (1 - travelP);
      const ny = startNY * (1 - travelP);
      return {
        scale,
        gap,
        nx,
        ny,
        x: nx * (width + gap),
        y: ny * (height + gap),
      };
    };

    // Mount every pane the whole transition will reveal up front so nothing
    // pops in mid-flight.
    const startFrame = frameAt(0);
    const startCols = zoomedPanAxisRange(
      startNX * (width + NAV_ZOOM_GAP),
      width + NAV_ZOOM_GAP,
      width,
      NAV_ZOOM_SCALE,
    );
    const endCols = zoomedPanAxisRange(0, width + NAV_ZOOM_GAP, width, NAV_ZOOM_SCALE);
    const startRows = zoomedPanAxisRange(
      startNY * (height + NAV_ZOOM_GAP),
      height + NAV_ZOOM_GAP,
      height,
      NAV_ZOOM_SCALE,
    );
    const endRows = zoomedPanAxisRange(
      0,
      height + NAV_ZOOM_GAP,
      height,
      NAV_ZOOM_SCALE,
    );
    const colMin = Math.min(startCols[0], endCols[0]);
    const colMax = Math.max(startCols[1], endCols[1]);
    const rowMin = Math.min(startRows[0], endRows[0]);
    const rowMax = Math.max(startRows[1], endRows[1]);

    const settleState: PendingSettleState = {
      mode: "nav",
      baseMonth: nextMonth,
      targetCol: 0,
      targetRow: 0,
      targetMonth: nextMonth,
      changed: false,
      stepX,
      stepY,
      currentX: startNX * stepX,
      currentY: startNY * stepY,
      currentScale: startScale,
      currentGap: startGap,
    };
    pendingSettleRef.current = settleState;
    stageOffsetRef.current = {
      x: startFrame.x,
      y: startFrame.y,
      scale: startFrame.scale,
    };
    stageRef.current?.style.setProperty(
      "--schedule-pan-gap",
      `${startFrame.gap}px`,
    );
    resetScrollAfterCommitRef.current = true;
    commitNavMonth(nextMonth, options?.selectedDate);
    setPanSession({
      phase: "settling",
      baseMonth: nextMonth,
      colMin,
      colMax,
      rowMin,
      rowMax,
      targetCol: 0,
      targetRow: 0,
      targetMonth: nextMonth,
      ...(options?.originOverride
        ? { originOverride: options.originOverride }
        : {}),
    });

    // Advance a virtual clock with a per-frame cap: the first frames are
    // expensive (neighbor panes mount), and a long hitch must not swallow
    // the whole shrink phase.
    let lastTs: number | null = null;
    let elapsed = 0;
    const step = (ts: number) => {
      if (pendingSettleRef.current !== settleState) return;
      if (lastTs !== null) elapsed += Math.min(34, Math.max(0, ts - lastTs));
      lastTs = ts;
      const frame = frameAt(elapsed);
      settleState.currentX = frame.nx * stepX;
      settleState.currentY = frame.ny * stepY;
      settleState.currentScale = frame.scale;
      settleState.currentGap = frame.gap;
      stageOffsetRef.current = { x: frame.x, y: frame.y, scale: frame.scale };
      const stage = stageRef.current;
      if (stage) {
        stage.style.setProperty("--schedule-pan-gap", `${frame.gap}px`);
        stage.style.transform = stageTransform(frame.x, frame.y, frame.scale);
      }
      if (elapsed < totalMs) {
        settleRafRef.current = requestAnimationFrame(step);
      } else {
        finishSettle(nextMonth, false);
      }
    };
    settleRafRef.current = requestAnimationFrame(step);
  };

  const shiftMonth = (deltaCol: number, deltaRow: number) => {
    const deltaMonths = schedulePanDeltaMonths(deltaCol, deltaRow);
    if (deltaMonths === 0) return;
    const pending = pendingSettleRef.current;
    const fromMonth = pending
      ? pending.targetMonth
      : latestNavRef.current.activeMonth;
    const nextMonth = shiftIsoMonthChecked(fromMonth, deltaMonths);
    if (!nextMonth || nextMonth === fromMonth) return;
    startNavTransition(nextMonth, deltaCol, deltaRow);
  };

  const jumpToday = () => {
    const pending = pendingSettleRef.current;
    const fromMonth = pending
      ? pending.targetMonth
      : latestNavRef.current.activeMonth;
    const diff = monthDiff(fromMonth, todayMonth);
    if (diff === 0) {
      setDetailPopover(null);
      setCollapsedPopover(null);
      setCellMenu(null);
      if (!pending) {
        cancelActivePan();
        if (gridWrapRef.current) {
          gridWrapRef.current.scrollTop = 0;
          gridWrapRef.current.scrollLeft = 0;
        }
      }
      commitNavMonth(todayMonth, todayIso);
      return;
    }
    const rawCol = Math.round(diff / 12);
    const rawRow = diff - rawCol * 12;
    const visCol = Math.max(-2, Math.min(2, rawCol));
    const visRow = Math.max(-2, Math.min(2, rawRow));
    const clamped = visCol !== rawCol || visRow !== rawRow;
    startNavTransition(todayMonth, visCol, visRow, {
      selectedDate: todayIso,
      clampStart: clamped,
      originOverride:
        clamped && !pending
          ? { col: -visCol, row: -visRow, monthIso: fromMonth }
          : undefined,
    });
  };

  const selectDay = (dateIso: string) => {
    const nextMonth = dateIso.slice(0, 7);
    if (nextMonth !== activeMonth) {
      cancelActivePan();
    }
    if (editable) {
      if (state.selectedDate === dateIso && state.month === nextMonth) return;
      commit(
        { ...state, month: nextMonth, selectedDate: dateIso },
        { navigationOnly: true },
      );
    } else {
      setReadonlySelected(dateIso);
      setReadonlyMonth(nextMonth);
    }
  };

  const openNewDraft = (
    date?: string,
    endDate?: string,
    defaultKind?: ScheduleItemKind,
  ) => {
    if (!editable) return;
    setDetailPopover(null);
    setCellMenu(null);
    setEditorDraft({
      key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      defaultDate: date,
      defaultEndDate: endDate,
      ...(defaultKind ? { defaultKind } : {}),
    });
  };

  const dateAtPoint = (
    clientX: number,
    clientY: number,
    options?: { clampX?: boolean },
  ): string | null => {
    const grid = gridRef.current;
    if (!grid) return null;
    const gridRect = grid.getBoundingClientRect();
    if (options?.clampX === false) {
      if (
        gridRect.width <= 0 ||
        clientX < gridRect.left ||
        clientX > gridRect.right ||
        clientY < gridRect.top ||
        clientY > gridRect.bottom
      ) {
        return null;
      }
      const wrap = gridWrapRef.current;
      if (wrap) {
        const wrapRect = wrap.getBoundingClientRect();
        if (
          clientX < wrapRect.left ||
          clientX > wrapRect.right ||
          clientY < wrapRect.top ||
          clientY > wrapRect.bottom
        ) {
          return null;
        }
      }
    }
    if (typeof document.elementsFromPoint === "function") {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const cell = el.closest<HTMLElement>(".schedule-month-cell[data-date]");
        if (cell && grid.contains(cell) && cell.dataset.date) {
          return cell.dataset.date;
        }
      }
    }
    if (
      clientY < gridRect.top ||
      clientY > gridRect.bottom ||
      gridRect.width <= 0
    ) {
      return null;
    }
    if (
      options?.clampX === false &&
      (clientX < gridRect.left || clientX > gridRect.right)
    ) {
      return null;
    }
    const targetX =
      options?.clampX === false
        ? clientX
        : Math.max(gridRect.left + 1, Math.min(gridRect.right - 1, clientX));
    const cells = grid.querySelectorAll<HTMLElement>(
      ".schedule-month-cell[data-date]",
    );
    for (const cell of cells) {
      const r = cell.getBoundingClientRect();
      if (
        targetX >= r.left &&
        targetX <= r.right &&
        clientY >= r.top &&
        clientY <= r.bottom
      ) {
        return cell.dataset.date || null;
      }
    }
    return null;
  };

  const startCellDrag = (
    e: {
      button: number;
      pointerType: string;
      pointerId: number;
      target: EventTarget | null;
    },
    cellDate: string,
  ) => {
    if (!editable || e.button !== 0 || e.pointerType === "touch") return;
    if (
      itemDragRef.current ||
      panGestureRef.current?.moved ||
      settleRafRef.current !== null
    )
      return;
    if (
      (e.target as Element | null)?.closest(
        "button, a, input, textarea, select, .schedule-item",
      )
    )
      return;
    if (detailPopover) setDetailPopover(null);
    if (cellMenu) setCellMenu(null);
    const next: DragRangeState = {
      pointerId: e.pointerId,
      anchorDate: cellDate,
      currentDate: cellDate,
      active: false,
    };
    dragRangeRef.current = next;
    setDragRange(next);
  };

  const isDraggingRange = dragRange !== null;
  useEffect(() => {
    if (!isDraggingRange) return;
    const cancelDrag = () => {
      dragRangeRef.current = null;
      setDragRange(null);
    };
    const onPointerMove = (e: PointerEvent) => {
      const cur = dragRangeRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      const hovered = dateAtPoint(e.clientX, e.clientY);
      if (!hovered || hovered === cur.currentDate) return;
      const nextActive = cur.active || hovered !== cur.anchorDate;
      if (nextActive) window.getSelection()?.removeAllRanges();
      const next: DragRangeState = {
        ...cur,
        currentDate: hovered,
        active: nextActive,
      };
      dragRangeRef.current = next;
      setDragRange(next);
    };
    const onPointerUp = (e: PointerEvent) => {
      const cur = dragRangeRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      cancelDrag();
      if (!cur.active) return;
      suppressNextClickRef.current = true;
      window.requestAnimationFrame(() => {
        suppressNextClickRef.current = false;
      });
      const [start, end] =
        cur.anchorDate <= cur.currentDate
          ? [cur.anchorDate, cur.currentDate]
          : [cur.currentDate, cur.anchorDate];
      if (start < end) {
        openNewDraft(start, end);
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      const cur = dragRangeRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      cancelDrag();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dragRangeRef.current?.active) {
        e.preventDefault();
        e.stopPropagation();
        cancelDrag();
      }
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isDraggingRange]);

  const dragSelection =
    dragRange &&
    dragRange.active &&
    dragRange.anchorDate !== dragRange.currentDate
      ? dragRange.anchorDate <= dragRange.currentDate
        ? { start: dragRange.anchorDate, end: dragRange.currentDate }
        : { start: dragRange.currentDate, end: dragRange.anchorDate }
      : null;

  const moveItemByDays = (
    itemId: string,
    deltaDays: number,
    targetDate?: string,
  ) => {
    const nav = latestNavRef.current;
    if (!nav.editable || !deltaDays || !Number.isFinite(deltaDays)) return;
    const linkedMatter = workspaceEntries.mattersByItemId.get(itemId);
    if (linkedMatter) {
      onMoveMatter?.(linkedMatter.cardId, linkedMatter.path, deltaDays);
      if (detailPopover?.itemId === itemId) setDetailPopover(null);
      return;
    }
    const target = nav.state.items.find((i) => i.id === itemId);
    if (!target) return;
    const moved = moveScheduleItemByDays(target, deltaDays);
    nav.commit({
      ...nav.state,
      month: nav.activeMonth,
      selectedDate: targetDate || moved.date,
      items: nav.state.items.map((item) =>
        item.id === itemId ? moved : item,
      ),
    });
    if (detailPopover?.itemId === itemId) setDetailPopover(null);
  };

  const reorderDayItems = (
    dateIso: string,
    draggedId: string,
    target: ReorderTargetState,
  ) => {
    const nav = latestNavRef.current;
    if (!nav.editable) return;
    const allDaySingles = getScheduleItemsForDate(
      [...nav.state.items, ...workspaceEntries.matters.map((m) => m.item)],
      dateIso,
      todayIso,
    ).filter((it) => itemSpanDays(it, todayIso) === 0);
    const dragged = allDaySingles.find((it) => it.id === draggedId);
    if (!dragged) return;
    const remaining = allDaySingles.filter((it) => it.id !== draggedId);
    let targetIdx = remaining.findIndex((it) => it.id === target.targetItemId);
    if (targetIdx === -1) return;
    if (target.position === "after") targetIdx += 1;
    const reordered = [
      ...remaining.slice(0, targetIdx),
      dragged,
      ...remaining.slice(targetIdx),
    ];
    if (!reordered.some((it, i) => it.id !== allDaySingles[i]?.id)) return;

    const orderMap = new Map<string, number>();
    reordered.forEach((it, idx) => orderMap.set(it.id, idx));

    const matterUpdates: Array<{
      cardId: string;
      path: string[];
      sortOrder: number;
    }> = [];
    let touchedState = false;
    const nextStateItems = nav.state.items.map((it) => {
      const ord = orderMap.get(it.id);
      if (ord === undefined) return it;
      touchedState = true;
      return { ...it, sortOrder: ord };
    });
    for (const [itemId, ord] of orderMap.entries()) {
      const lm = workspaceEntries.mattersByItemId.get(itemId);
      if (lm) {
        matterUpdates.push({ cardId: lm.cardId, path: lm.path, sortOrder: ord });
      }
    }
    if (touchedState) {
      nav.commit({
        ...nav.state,
        items: sortScheduleItems(nextStateItems, todayIso),
      });
    }
    if (matterUpdates.length > 0) {
      onReorderMatters?.(matterUpdates);
    }
  };

  const latestItemMoveRef = useRef({
    moveItemByDays,
    reorderDayItems,
    shiftNavMonth: (deltaMonths: number) => {
      const fromMonth = latestNavRef.current.activeMonth;
      const nextMonth = shiftIsoMonthChecked(fromMonth, deltaMonths);
      if (!nextMonth || nextMonth === fromMonth) return;
      cancelActivePan();
      commitNavMonth(nextMonth);
    },
  });
  latestItemMoveRef.current = {
    moveItemByDays,
    reorderDayItems,
    shiftNavMonth: (deltaMonths: number) => {
      const fromMonth = latestNavRef.current.activeMonth;
      const nextMonth = shiftIsoMonthChecked(fromMonth, deltaMonths);
      if (!nextMonth || nextMonth === fromMonth) return;
      cancelActivePan();
      commitNavMonth(nextMonth);
    },
  };

  const startItemDrag = (
    e: ReactPointerEvent<HTMLElement>,
    payload: {
      item: ScheduleItem;
      occStart: string;
      anchorDate: string;
      timeLabel: string;
    },
  ) => {
    if (!editable || e.button !== 0 || e.pointerType === "touch") return;
    if (
      panGestureRef.current?.moved ||
      settleRafRef.current !== null ||
      panSession
    )
      return;
    const targetEl = e.target as Element | null;
    const isReimbCreationHit = Boolean(
      targetEl?.closest('.schedule-reimb-day-hit[data-creation-day="true"]'),
    );
    if (
      !isReimbCreationHit &&
      targetEl?.closest(
        ".schedule-item-check, button, a, input, textarea, select, [role='checkbox']",
      )
    ) {
      return;
    }
    e.stopPropagation();
    if (cellMenu) setCellMenu(null);
    if (dragRangeRef.current) {
      dragRangeRef.current = null;
      setDragRange(null);
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const linkedMatter = workspaceEntries.mattersByItemId.has(payload.item.id);
    if (linkedMatter && !onMoveMatter) return;
    const spanDays = itemSpanDays(payload.item, todayIso);
    const next: ItemDragState = {
      pointerId: e.pointerId,
      itemId: payload.item.id,
      itemTitle: payload.item.title,
      timeLabel: payload.timeLabel,
      kind: resolveScheduleItemKind(payload.item),
      tone: payload.item.tone || "normal",
      occStart: payload.occStart,
      spanDays,
      linkedMatter,
      anchorDate: payload.anchorDate,
      hoveredDate: payload.anchorDate,
      startX: e.clientX,
      startY: e.clientY,
      grabOffsetX: Math.max(
        8,
        Math.min(Math.max(16, rect.width) - 8, e.clientX - rect.left),
      ),
      grabOffsetY: Math.max(
        6,
        Math.min(Math.max(12, rect.height) - 6, e.clientY - rect.top),
      ),
      sourceWidth: Math.max(110, Math.min(240, Math.round(rect.width))),
      active: false,
    };
    dragGhostPosRef.current = { clientX: e.clientX, clientY: e.clientY };
    itemDragRef.current = next;
    setItemDrag(next);
  };

  const isDraggingItem = itemDrag !== null;
  useEffect(() => {
    if (!isDraggingItem) return;
    let activeNavKey: string | null = null;
    let navTimer: number | null = null;
    let navRepeatTimer: number | null = null;
    const clearNavTimers = () => {
      if (navTimer !== null) {
        window.clearTimeout(navTimer);
        navTimer = null;
      }
      if (navRepeatTimer !== null) {
        window.clearInterval(navRepeatTimer);
        navRepeatTimer = null;
      }
    };
    const navDeltaForKey = (navKey: string | null): number => {
      if (navKey === "prev-year") return -12;
      if (navKey === "prev-month") return -1;
      if (navKey === "next-month") return 1;
      if (navKey === "next-year") return 12;
      return 0;
    };
    const setHoverNavKey = (nextNavKey: string | null) => {
      if (nextNavKey === activeNavKey) return;
      activeNavKey = nextNavKey;
      clearNavTimers();
      setDragHoverNav(nextNavKey);
      const deltaMonths = navDeltaForKey(nextNavKey);
      if (!deltaMonths) return;
      navTimer = window.setTimeout(() => {
        const cur = itemDragRef.current;
        if (!cur || !cur.active) return;
        latestItemMoveRef.current.shiftNavMonth(deltaMonths);
        navRepeatTimer = window.setInterval(() => {
          const latest = itemDragRef.current;
          if (!latest || !latest.active) return;
          latestItemMoveRef.current.shiftNavMonth(deltaMonths);
        }, 700);
      }, 450);
    };
    const cancelDrag = () => {
      clearNavTimers();
      activeNavKey = null;
      setDragHoverNav(null);
      itemDragRef.current = null;
      setItemDrag(null);
    };
    const suppressTrailingClick = () => {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
    };
    const onPointerMove = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      if (!cur.active) {
        const dist = Math.hypot(
          e.clientX - cur.startX,
          e.clientY - cur.startY,
        );
        if (dist < 5) return;
        window.getSelection()?.removeAllRanges();
        setDetailPopover(null);
        setCollapsedPopover(null);
        setCellMenu(null);
      }
      dragGhostPosRef.current = { clientX: e.clientX, clientY: e.clientY };
      if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = computeGhostTransform(
          e.clientX,
          e.clientY,
          cur,
        );
      }
      const hoveredNavEl =
        typeof document.elementFromPoint === "function"
          ? document
              .elementFromPoint(e.clientX, e.clientY)
              ?.closest<HTMLElement>("[data-drag-nav]")
          : null;
      const nextNavKey = hoveredNavEl?.dataset.dragNav || null;
      setHoverNavKey(nextNavKey);
      const nextHovered = nextNavKey
        ? null
        : dateAtPoint(e.clientX, e.clientY, { clampX: false });
      const nextReorder =
        cur.spanDays === 0 && nextHovered === cur.anchorDate
          ? computeSameDayReorderTarget(
              gridRef.current,
              cur.anchorDate,
              cur.itemId,
              e.clientY,
            )
          : null;
      const reorderChanged =
        (nextReorder?.date ?? null) !== (cur.reorderTarget?.date ?? null) ||
        (nextReorder?.targetItemId ?? null) !==
          (cur.reorderTarget?.targetItemId ?? null) ||
        (nextReorder?.position ?? null) !==
          (cur.reorderTarget?.position ?? null);
      if (!cur.active || nextHovered !== cur.hoveredDate || reorderChanged) {
        const next: ItemDragState = {
          ...cur,
          hoveredDate: nextHovered,
          reorderTarget: nextReorder,
          active: true,
        };
        itemDragRef.current = next;
        setItemDrag(next);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      if (
        !cur ||
        e.pointerId !== cur.pointerId ||
        (e.pointerType === "mouse" && e.button !== 0)
      )
        return;
      const wasActive = cur.active;
      const pendingReorder = cur.reorderTarget;
      cancelDrag();
      if (!wasActive) return;
      suppressTrailingClick();
      const dropDate = dateAtPoint(e.clientX, e.clientY, { clampX: false });
      if (!dropDate) return;
      const deltaDays = diffDaysIso(cur.anchorDate, dropDate);
      if (deltaDays !== 0) {
        latestItemMoveRef.current.moveItemByDays(
          cur.itemId,
          deltaDays,
          dropDate,
        );
      } else if (cur.spanDays === 0 && pendingReorder?.date === cur.anchorDate) {
        latestItemMoveRef.current.reorderDayItems(
          cur.anchorDate,
          cur.itemId,
          pendingReorder,
        );
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      const cur = itemDragRef.current;
      if (!cur || e.pointerId !== cur.pointerId) return;
      cancelDrag();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && itemDragRef.current?.active) {
        e.preventDefault();
        e.stopPropagation();
        cancelDrag();
      }
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearNavTimers();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [isDraggingItem]);

  const itemDropPreview: ItemDropPreview | null = useMemo(() => {
    if (!itemDrag?.active || !itemDrag.hoveredDate) return null;
    const deltaDays = diffDaysIso(itemDrag.anchorDate, itemDrag.hoveredDate);
    if (deltaDays === 0) return null;
    const start = addDaysIso(itemDrag.occStart, deltaDays);
    const end = addDaysIso(start, itemDrag.spanDays);
    return {
      start,
      end,
      tone: itemDrag.tone,
      title: itemDrag.itemTitle,
      timeLabel: itemDrag.timeLabel,
    };
  }, [itemDrag]);

  const openEditDraft = (item: ScheduleItem) => {
    if (!editable) return;
    setCellMenu(null);
    const linkedMatter = workspaceEntries.mattersByItemId.get(item.id);
    if (linkedMatter) {
      setDetailPopover(null);
      onEditMatter?.(linkedMatter.cardId, linkedMatter.path);
      return;
    }
    setDetailPopover(null);
    setEditorDraft({
      key: `edit-${item.id}`,
      initial: {
        id: item.id,
        kind: resolveScheduleItemKind(item),
        date: item.date,
        endDate: item.endDate,
        startHalf: item.startHalf,
        endHalf: item.endHalf,
        location: item.location,
        time: item.time,
        title: item.title,
        details: item.details,
        tone: item.tone || "normal",
        repeat: item.repeat || "none",
        repeatWeekdays: item.repeatWeekdays,
        repeatUntil: item.repeatUntil,
        checkable: !!item.checkable,
        reminder: effectiveItemReminder(item, state.reminderRules),
        presetKind: item.presetKind,
        reimbursement: item.reimbursement,
        meetingCardId: item.meetingCardId,
      },
    });
  };

  const updateReimbursementStatus = (
    itemId: string,
    targetDate: string,
    nextStatus: ReimbursementStatus,
  ) => {
    if (!editable) return;
    const existing = state.items.find((i) => i.id === itemId);
    if (!existing?.reimbursement) return;
    if (
      existing.reimbursement.status === "paid" &&
      targetDate !== existing.date
    ) {
      return;
    }
    const updated = setReimbursementStatusOnDate(
      existing,
      targetDate,
      nextStatus,
      todayIso,
    );
    commit({
      ...state,
      items: state.items.map((item) => (item.id === itemId ? updated : item)),
    });
    setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
  };

  const toggleItemCompleted = (itemId: string, dateIso: string) => {
    if (!editable) return;
    const linkedMatter = workspaceEntries.mattersByItemId.get(itemId);
    if (linkedMatter) {
      onToggleMatterCompleted?.(linkedMatter.cardId, linkedMatter.path, dateIso);
      return;
    }
    const nextItems = state.items.map((item) =>
      item.id === itemId ? toggleScheduleItemCompleted(item, dateIso) : item,
    );
    commit({ ...state, items: nextItems });
  };

  const quickConfirmSummaryEntry = (entry: ScheduleSummaryEntry) => {
    if (!editable) return;
    const linkedMatter = workspaceEntries.mattersByItemId.get(entry.item.id);
    if (linkedMatter) {
      if (entry.item.checkable) {
        onToggleMatterCompleted?.(
          linkedMatter.cardId,
          linkedMatter.path,
          entry.occurrenceDate,
        );
      }
      return;
    }
    const nextItems = state.items.map((item) => {
      if (item.id !== entry.item.id) return item;
      const checkableItem = item.checkable ? item : { ...item, checkable: true };
      return toggleScheduleItemCompleted(checkableItem, entry.occurrenceDate);
    });
    commit({ ...state, items: nextItems });
  };

  const deleteItemById = (itemId: string) => {
    if (!editable) return;
    const linkedMatter = workspaceEntries.mattersByItemId.get(itemId);
    if (linkedMatter) {
      onDeleteMatter?.(linkedMatter.cardId, linkedMatter.path);
      setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
      setDetailsBubble((prev) => (prev?.itemId === itemId ? null : prev));
      return;
    }
    commit({
      ...state,
      items: state.items.filter((i) => i.id !== itemId),
    });
    setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
    setDetailsBubble((prev) => (prev?.itemId === itemId ? null : prev));
    if (editorDraft?.initial?.id === itemId) {
      setEditorDraft(null);
    }
  };

  const saveDraft = async (payload: ScheduleItemSavePayload) => {
    const existing = payload.id
      ? state.items.find((i) => i.id === payload.id)
      : undefined;
    const savedKind = payload.kind ?? (existing ? resolveScheduleItemKind(existing) : undefined);
    const entry: ScheduleItem = {
      id: payload.id || makeItemId(),
      ...(savedKind ? { kind: savedKind } : {}),
      date: payload.date,
      time: payload.time,
      title: payload.title,
      tone: payload.tone,
      reminder: payload.reminder,
    };
    if (payload.details && payload.details.trim()) {
      entry.details = payload.details.trim();
    }
    if (payload.reimbursement) {
      entry.kind = "reimbursement";
      entry.presetKind = "reimbursement";
      entry.reimbursement = payload.reimbursement;
    } else {
      const preservedPreset =
        savedKind &&
        ["trip", "comp-leave", "leave", "overtime"].includes(savedKind)
          ? (savedKind as SchedulePresetKind)
          : !savedKind &&
              payload.presetKind &&
              payload.presetKind !== "reimbursement"
            ? payload.presetKind
            : undefined;
      if (preservedPreset) entry.presetKind = preservedPreset;
      if (payload.endDate && payload.endDate > payload.date) {
        entry.endDate = payload.endDate;
      }
      if (payload.startHalf) entry.startHalf = payload.startHalf;
      if (payload.endHalf) entry.endHalf = payload.endHalf;
      if (payload.location && payload.location.trim()) {
        entry.location = payload.location.trim();
      }
      if (payload.repeat && payload.repeat !== "none") {
        entry.repeat = payload.repeat;
        if (payload.repeat === "weekly" && payload.repeatWeekdays?.length) {
          const defaultDow =
            (new Date(`${payload.date}T00:00:00Z`).getUTCDay() + 7) % 7;
          if (
            payload.repeatWeekdays.length > 1 ||
            payload.repeatWeekdays[0] !== defaultDow
          ) {
            entry.repeatWeekdays = [...payload.repeatWeekdays];
          }
        }
        if (payload.repeatUntil) {
          entry.repeatUntil = payload.repeatUntil;
        }
      }
      if (payload.checkable) {
        entry.checkable = true;
        let completedDates = existing?.completedDates
          ? [...existing.completedDates]
          : [];
        if (
          existing &&
          !isRecurringItem(existing) &&
          !isRecurringItem(entry) &&
          existing.date !== entry.date &&
          completedDates.includes(existing.date)
        ) {
          completedDates = [entry.date];
        }
        completedDates = completedDates.filter((d) =>
          occursOnDate(entry, d, todayIso),
        );
        if (completedDates.length > 0) {
          entry.completedDates = completedDates;
        }
      }
    }
    if (
      existing &&
      existing.date === entry.date &&
      typeof existing.sortOrder === "number" &&
      Number.isFinite(existing.sortOrder)
    ) {
      entry.sortOrder = existing.sortOrder;
    }
    if (existing?.meetingCardId) {
      entry.meetingCardId = existing.meetingCardId;
    }
    const nextItems = existing
      ? state.items.map((i) => (i.id === entry.id ? entry : i))
      : [...state.items, entry];
    const shouldFocusEntryDate = !existing || existing.date !== entry.date;
    const nextState: ScheduleState = {
      ...state,
      month: shouldFocusEntryDate ? entry.date.slice(0, 7) : state.month,
      selectedDate: shouldFocusEntryDate ? entry.date : state.selectedDate,
      items: nextItems,
    };
    commit(nextState);
    if (dayModalDate && !occursOnDate(entry, dayModalDate, todayIso)) {
      setDayModalDate(entry.date);
    }
    setEditorDraft(null);
    const entryStart = parseStartMinutes(entry.time);
    const hasUpcomingOccurrence =
      (entry.endDate || entry.date) >= todayIso ||
      (isRecurringItem(entry) &&
        (!entry.repeatUntil || entry.repeatUntil >= todayIso));
    const shouldRequestPermission =
      hasActiveReminderRules(payload.reminder) ||
      (permission === "default" &&
        (!savedKind || savedKind === "reminder" || savedKind === "meeting") &&
        hasUpcomingOccurrence &&
        entryStart !== undefined &&
        entryStart >= 0);
    if (shouldRequestPermission && onRequestReminderPermission) {
      await onRequestReminderPermission(false);
    }
  };

  const deleteDraftItem = () => {
    if (!editorDraft?.initial?.id) return;
    deleteItemById(editorDraft.initial.id);
  };

  const monthHeading = useMemo(
    () => formatMonthHeading(activeMonth, lang),
    [activeMonth, lang],
  );
  const displayedMonth = panSession?.targetMonth ?? activeMonth;
  const displayedMonthHeading = useMemo(
    () => formatMonthHeading(displayedMonth, lang),
    [displayedMonth, lang],
  );
  const monthCells = useMemo(() => monthGridDays(activeMonth), [activeMonth]);
  const monthWeeks = useMemo(
    () => buildMonthWeekLayouts(monthCells, combinedItems, todayIso),
    [monthCells, combinedItems, todayIso],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    if (!combinedItems.length) return map;
    const dates = new Set<string>(monthCells.map((cell) => cell.date));
    if (selectedDate) dates.add(selectedDate);
    for (const dateIso of dates) {
      const matched = getScheduleItemsForDate(combinedItems, dateIso, todayIso);
      if (matched.length > 0) map.set(dateIso, matched);
    }
    return map;
  }, [combinedItems, monthCells, selectedDate, todayIso]);

  const neighborPanes = useMemo(() => {
    if (!panSession) return [];
    const override = panSession.originOverride;
    const panes: {
      col: number;
      row: number;
      monthIso: string;
      isTarget: boolean;
    }[] = [];
    for (let col = panSession.colMin; col <= panSession.colMax; col++) {
      for (let row = panSession.rowMin; row <= panSession.rowMax; row++) {
        if (col === 0 && row === 0) continue;
        const isOverride =
          override && override.col === col && override.row === row;
        const monthIso = isOverride
          ? override.monthIso
          : shiftIsoMonthChecked(
              panSession.baseMonth,
              schedulePanDeltaMonths(col, row),
            );
        if (!monthIso) continue;
        if (!isOverride && override && monthIso === override.monthIso) continue;
        panes.push({
          col,
          row,
          monthIso,
          isTarget:
            col === panSession.targetCol && row === panSession.targetRow,
        });
      }
    }
    return panes;
  }, [panSession]);

  const closeDraft = () => {
    setEditorDraft(null);
  };

  const toggleDetailPopover = (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
    clickedDate?: string,
  ) => {
    setCellMenu(null);
    setDetailsBubble(null);
    setDetailPopover((prev) =>
      prev &&
      prev.itemId === itemId &&
      prev.dateIso === dateIso &&
      prev.clickedDate === clickedDate
        ? null
        : { itemId, dateIso, clickedDate, rect },
    );
  };

  const toggleDetailsBubble = (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
  ) => {
    setCellMenu(null);
    setDetailPopover(null);
    setDetailsBubble((prev) =>
      prev && prev.itemId === itemId && prev.dateIso === dateIso
        ? null
        : { itemId, dateIso, rect },
    );
  };

  const toggleCollapsed = (payload: CollapsedPayload, rect: AnchorRect) => {
    setCellMenu(null);
    setDetailPopover(null);
    setDetailsBubble(null);
    setCollapsedPopover((prev) =>
      isSameCollapsed(prev, payload) ? null : { ...payload, rect },
    );
  };

  const modalStackCtx: DayItemsStackContext = {
    interactive: true,
    editable,
    todayIso,
    currentClock,
    currentMinutes,
    lang,
    mattersByItemId: workspaceEntries.mattersByItemId,
    hasToggleMatterCompleted: !!onToggleMatterCompleted,
    detailPopover,
    detailsBubble,
    onTogglePopover: toggleDetailPopover,
    onSetReimbursementStatus: updateReimbursementStatus,
    onToggleDetailsBubble: toggleDetailsBubble,
    onToggleItemCompleted: toggleItemCompleted,
    onOpenEditDraft: openEditDraft,
    onBeforeOpenLink,
    onNavigateToCard,
  };

  const weekdayHeaders =
    lang === "en-US" ? MONTH_WEEKDAYS_EN : MONTH_WEEKDAYS_ZH;

  const dayModalItems = useMemo(
    () =>
      dayModalDate
        ? getScheduleItemsForDate(combinedItems, dayModalDate, todayIso)
        : [],
    [dayModalDate, combinedItems, todayIso],
  );
  const dayModalCreatedGroups = useMemo(
    () =>
      dayModalDate
        ? workspaceEntries.createdGroupsByDate.get(dayModalDate) || []
        : [],
    [dayModalDate, workspaceEntries],
  );
  const dayModalCreatedCount = dayModalDate
    ? workspaceEntries.createdCountByDate.get(dayModalDate) || 0
    : 0;

  const tripItems = useMemo(
    () =>
      state.items
        .filter((i) => resolveScheduleItemKind(i) === "trip")
        .sort((a, b) => b.date.localeCompare(a.date)),
    [state.items],
  );

  const activePopoverItem = detailPopover
    ? combinedItems.find((i) => i.id === detailPopover.itemId)
    : undefined;
  const activeDetailsItem = detailsBubble
    ? combinedItems.find((i) => i.id === detailsBubble.itemId)
    : undefined;

  const collapsedBubble = (() => {
    if (!collapsedPopover || typeof document === "undefined") return null;
    const { style, placement } = computeBubbleLayout(collapsedPopover.rect);
    const dateIso = collapsedPopover.dateIso;
    let title: string;
    let body: ReactNode;
    if (collapsedPopover.kind === "items") {
      const rows = collapsedPopover.entries
        .map((entry) => ({
          entry,
          item: combinedItems.find((i) => i.id === entry.itemId),
        }))
        .filter(
          (row): row is { entry: CollapsedEntry; item: ScheduleItem } =>
            !!row.item,
        );
      title = tr("{0} 项折叠日程", String(rows.length));
      body = (
        <div className="schedule-collapsed-list">
          {rows.map(({ entry, item }) => {
            const completed = isScheduleItemCompleted(item, entry.dateIso);
            const span = itemSpanDays(item, todayIso);
            const occStart =
              occurrenceStartOnDate(item, entry.dateIso, todayIso) ||
              entry.dateIso;
            const clickedDate = entry.clickedDate || entry.dateIso;
            const isReimb = !!item.reimbursement;
            const itemKind = resolveScheduleItemKind(item);
            const reimbCanFullEdit = !isReimb || clickedDate === item.date;
            const timeLabel =
              span > 0
                ? formatDateRange(occStart, addDaysIso(occStart, span), lang)
                : formatDisplayTime(item.time);
            return (
              <div
                key={`${item.id}-${entry.dateIso}`}
                className="schedule-item schedule-collapsed-item"
                role="button"
                tabIndex={0}
                data-kind={itemKind}
                data-tone={item.tone || "normal"}
                data-reimbursement={isReimb ? "true" : undefined}
                data-reimbursement-status={
                  isReimb
                    ? getReimbursementStatusOnDate(item, clickedDate)
                    : undefined
                }
                data-editable={editable && reimbCanFullEdit ? "true" : undefined}
                data-dragging-source={
                  itemDrag?.active && itemDrag.itemId === item.id
                    ? "true"
                    : undefined
                }
                data-completed={completed ? "true" : undefined}
                onPointerDown={
                  editable && reimbCanFullEdit
                    ? (e) =>
                        startItemDrag(e, {
                          item,
                          occStart,
                          anchorDate: clickedDate,
                          timeLabel: timeLabel || "",
                        })
                    : undefined
                }
                onClick={(e) => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  const rect = toAnchorRect(e.currentTarget);
                  setCollapsedPopover(null);
                  setDetailPopover({
                    itemId: item.id,
                    dateIso: entry.dateIso,
                    clickedDate: isReimb ? clickedDate : undefined,
                    rect,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    const rect = toAnchorRect(e.currentTarget);
                    setCollapsedPopover(null);
                    setDetailPopover({
                      itemId: item.id,
                      dateIso: entry.dateIso,
                      clickedDate: isReimb ? clickedDate : undefined,
                      rect,
                    });
                  }
                }}
              >
                {timeLabel && !isReimb && (
                  <span className="schedule-item-time">{timeLabel}</span>
                )}
                <ScheduleKindBadge kind={itemKind} showTitle />
                <span className="schedule-item-title">{item.title}</span>
                {isReimb && item.reimbursement && (
                  <>
                    {item.reimbursement.amount !== undefined && (
                      <span className="schedule-reimb-amount">
                        {formatReimbursementAmount(
                          item.reimbursement.amount,
                          lang,
                        )}
                      </span>
                    )}
                    <span
                      className="schedule-reimb-status-pill"
                      data-reimbursement-status={getReimbursementStatusOnDate(
                        item,
                        clickedDate,
                      )}
                    >
                      {tr(
                        REIMBURSEMENT_STATUS_LABELS[
                          getReimbursementStatusOnDate(item, clickedDate)
                        ],
                      )}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      );
    } else {
      const allGroups = workspaceEntries.createdGroupsByDate.get(dateIso) || [];
      const groupKey = collapsedPopover.groupKey;
      const groups = groupKey
        ? allGroups.filter((g) => g.key === groupKey)
        : allGroups;
      const total = groups.reduce((sum, g) => sum + g.items.length, 0);
      title =
        groupKey && groups[0]
          ? `${groups[0].label} · ${total}`
          : tr("当日创建内容") + ` · ${total}`;
      body = (
        <div className="schedule-collapsed-list">
          {groups.map((group) => {
            const GroupIcon = CONTENT_GROUP_ICONS[group.key];
            return (
              <div
                key={group.key}
                className="schedule-day-created-group"
                data-content-group={group.key}
              >
                {!groupKey && (
                  <div className="schedule-day-created-group-head">
                    <GroupIcon size={13} aria-hidden="true" />
                    <span>{group.label}</span>
                    <span className="schedule-created-group-count">
                      {group.items.length}
                    </span>
                  </div>
                )}
                <div className="schedule-day-created-list">
                  {group.items.map((entry) => (
                    <a
                      key={entry.cardId}
                      className="schedule-day-created-link"
                      href={entry.href}
                      data-card-link-id={entry.cardId}
                      data-content-group={group.key}
                      onPointerDown={() => onBeforeOpenLink?.()}
                      onClick={(e) =>
                        handleCardLinkClick(
                          e,
                          entry.path,
                          entry.cardId,
                          onNavigateToCard,
                          onBeforeOpenLink,
                        )
                      }
                    >
                      <span className="schedule-day-created-time">
                        {entry.timeLabel}
                      </span>
                      <span className="schedule-day-created-label">
                        {entry.label}
                      </span>
                      <ArrowUpRight
                        size={13}
                        className="schedule-created-link-icon"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      );
    }
    return createPortal(
      <div
        ref={collapsedRef}
        className="schedule-collapsed-popover"
        role="dialog"
        aria-label={tr("折叠内容")}
        data-kind={collapsedPopover.kind}
        data-placement={placement}
        style={style}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="schedule-popover-head">
          <div className="schedule-collapsed-heading">
            <span className="schedule-collapsed-date">
              {formatFullDate(dateIso, lang)}
            </span>
            <span className="schedule-collapsed-title">{title}</span>
          </div>
          <button
            type="button"
            className="schedule-popover-close"
            aria-label={tr("关闭")}
            onClick={() => setCollapsedPopover(null)}
          >
            <X size={15} />
          </button>
        </div>
        <div className="schedule-collapsed-body">{body}</div>
      </div>,
      document.body,
    );
  })();

  const portals =
    typeof document !== "undefined" ? (
      <>
        {collapsedBubble}
        {detailPopover &&
          activePopoverItem &&
          (() => {
            const item = activePopoverItem;
            const linkedMatter = workspaceEntries.mattersByItemId.get(item.id);
            const checkboxDisabled =
              !editable || (!!linkedMatter && !onToggleMatterCompleted);
            const dateIso = detailPopover.dateIso;
            const spanDays = itemSpanDays(item, todayIso);
            const occStart =
              occurrenceStartOnDate(item, dateIso, todayIso) || item.date;
            const occEnd =
              spanDays > 0 ? addDaysIso(occStart, spanDays) : undefined;
            if (item.reimbursement) {
              const reimb = item.reimbursement;
              const targetDate = detailPopover.clickedDate || dateIso;
              const isCreationDay = targetDate === item.date;
              const isPaid = reimb.status === "paid";
              const statusOnDate = getReimbursementStatusOnDate(item, targetDate);
              const reimbType = reimb.reimbursementType || "general";
              const linkedTrip =
                reimbType === "trip" && reimb.linkedTripId
                  ? state.items.find((i) => i.id === reimb.linkedTripId)
                  : undefined;
              const showBreakdown =
                !!reimb.amounts?.length &&
                (reimb.amounts.length > 1 ||
                  reimb.amounts.some((a) => Boolean(a.label?.trim())));
              const amountText =
                reimb.amount !== undefined
                  ? formatReimbursementAmount(reimb.amount, lang)
                  : "";
              const mode = isCreationDay
                ? "creation"
                : isPaid
                  ? "readonly"
                  : "status-only";
              return createPortal(
                <div
                  ref={popoverRef}
                  className="schedule-item-popover"
                  role="dialog"
                  aria-label={tr("报销状态")}
                  data-kind="reimbursement"
                  data-tone={item.tone || "normal"}
                  data-reimbursement="true"
                  data-reimbursement-status={statusOnDate}
                  data-reimbursement-mode={mode}
                  data-clicked-date={targetDate}
                  style={computePopoverStyle(detailPopover.rect)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onWheel={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setDetailPopover(null);
                    }
                  }}
                >
                  <div className="schedule-popover-head">
                    <div className="schedule-popover-title-row">
                      <ScheduleKindBadge kind="reimbursement" showTitle />
                      <span
                        className="schedule-reimb-status-pill"
                        data-reimbursement-status={statusOnDate}
                      >
                        {tr(REIMBURSEMENT_STATUS_LABELS[statusOnDate])}
                      </span>
                      <span className="schedule-reimb-type-pill">
                        {tr(REIMBURSEMENT_TYPE_LABELS[reimbType])}
                      </span>
                      {amountText && (
                        <span className="schedule-reimb-amount is-popover">
                          {amountText}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="schedule-popover-close"
                      aria-label={tr("关闭")}
                      onClick={() => setDetailPopover(null)}
                    >
                      <X size={15} />
                    </button>
                  </div>

                  <div className="schedule-popover-content">{item.title}</div>

                  {isCreationDay && item.details && (
                    <div className="schedule-popover-details">
                      {renderScheduleDetailsBody(item.details, {
                        onNotify,
                        onBeforeOpenLink,
                      })}
                    </div>
                  )}

                  {showBreakdown && reimb.amounts && (
                    <div className="schedule-reimb-amounts-breakdown">
                      {reimb.amounts.map((entry, idx) => (
                        <div
                          key={entry.id || idx}
                          className="schedule-reimb-breakdown-row"
                        >
                          <span className="schedule-reimb-breakdown-label">
                            {entry.label || tr("金额 {0}", String(idx + 1))}
                          </span>
                          <span className="schedule-reimb-breakdown-val">
                            {formatReimbursementAmount(entry.amount, lang)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="schedule-popover-meta">
                    <div className="schedule-popover-meta-row">
                      <CalendarDays size={13} aria-hidden="true" />
                      <span>
                        {isCreationDay
                          ? formatDateRange(occStart, occEnd, lang)
                          : `${formatFullDate(targetDate, lang)} · ${tr("创建于 {0}", item.date)}`}
                      </span>
                    </div>
                    {linkedTrip && (
                      <div className="schedule-popover-meta-row">
                        <Briefcase size={13} aria-hidden="true" />
                        <span>
                          {tr(
                            "关联出差：{0}",
                            linkedTrip.location
                              ? `${linkedTrip.title} · ${linkedTrip.location}`
                              : linkedTrip.title,
                          )}
                        </span>
                      </div>
                    )}
                    {isPaid && reimb.paidDate && (
                      <div className="schedule-popover-meta-row">
                        <Check size={13} aria-hidden="true" />
                        <span>{tr("发放日期：{0}", reimb.paidDate)}</span>
                      </div>
                    )}
                  </div>

                  {!isCreationDay && isPaid ? (
                    <p className="schedule-reimb-readonly-hint">
                      {tr("已发放，不可再修改状态（如需调整请点击创建当天）")}
                    </p>
                  ) : (
                    editable && (
                      <div
                        className="schedule-reimb-status-picker"
                        role="group"
                        aria-label={tr("报销状态")}
                      >
                        {REIMBURSEMENT_STATUSES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            className="schedule-reimb-status-btn"
                            data-reimbursement-status={st}
                            data-active={statusOnDate === st ? "true" : undefined}
                            aria-pressed={statusOnDate === st}
                            onClick={() =>
                              updateReimbursementStatus(item.id, targetDate, st)
                            }
                          >
                            {tr(REIMBURSEMENT_STATUS_LABELS[st])}
                          </button>
                        ))}
                      </div>
                    )
                  )}

                  {isCreationDay && editable && (
                    <div className="schedule-popover-actions">
                      <button
                        type="button"
                        className="schedule-danger-btn"
                        onClick={() => deleteItemById(item.id)}
                      >
                        <Trash2 size={13} />
                        {tr("删除日程")}
                      </button>
                      <button
                        type="button"
                        className="schedule-primary"
                        onClick={() => openEditDraft(item)}
                      >
                        <Pencil size={13} />
                        {tr("编辑日程")}
                      </button>
                    </div>
                  )}
                </div>,
                document.body,
              );
            }
            const itemKind = resolveScheduleItemKind(item);
            const itemIsHalfDay = isHalfDayScheduleKind(itemKind);
            const itemIsRecordOrTodo =
              itemKind === "record" || itemKind === "todo";
            const showImportancePill =
              !!linkedMatter ||
              itemKind === "reminder" ||
              itemKind === "record" ||
              itemKind === "todo";
            const showTimeMeta = !itemIsRecordOrTodo;
            const showReminderMeta =
              !!linkedMatter || (!itemIsRecordOrTodo && !itemIsHalfDay);
            const dateDisplay =
              itemIsHalfDay && (item.startHalf || item.endHalf)
                ? formatHalfDayRange(
                    occStart,
                    item.startHalf,
                    occEnd,
                    item.endHalf,
                    lang,
                  )
                : formatDateRange(occStart, occEnd, lang);
            const itemReminder = effectiveItemReminder(
              item,
              state.reminderRules,
            );
            const reminderEnabled = hasActiveReminderRules(itemReminder);
            const recurring = isRecurringItem(item);
            const repeatLabel = recurring
              ? formatRepeatSummary(item, lang)
              : "";
            const completed = isScheduleItemCompleted(item, dateIso);
            return createPortal(
              <div
                ref={popoverRef}
                className="schedule-item-popover"
                role="dialog"
                aria-label={tr("日程详情")}
                data-kind={itemKind}
                data-tone={item.tone || "normal"}
                data-source={linkedMatter ? "matter" : undefined}
                style={computePopoverStyle(detailPopover.rect)}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDetailPopover(null);
                  }
                }}
              >
                <div className="schedule-popover-head">
                  <div className="schedule-popover-title-row">
                    {item.checkable && (
                      <input
                        type="checkbox"
                        className="schedule-item-check"
                        checked={completed}
                        disabled={checkboxDisabled}
                        aria-label={tr(
                          linkedMatter ? "完成事项 {0}" : "完成日程 {0}",
                          item.title,
                        )}
                        onChange={() => toggleItemCompleted(item.id, dateIso)}
                      />
                    )}
                    <span
                      className="schedule-popover-kind"
                      data-kind={itemKind}
                    >
                      <ScheduleKindBadge kind={itemKind} showTitle />
                      <span>{tr(SCHEDULE_KIND_LABELS[itemKind])}</span>
                    </span>
                    {showImportancePill && (
                      <span
                        className="schedule-popover-tone"
                        data-tone={item.tone || "normal"}
                      >
                        {tr(SCHEDULE_TONE_LABELS[item.tone || "normal"])}
                      </span>
                    )}
                    {linkedMatter && (
                      <span className="schedule-popover-source">
                        {tr("关联事项")}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="schedule-popover-close"
                    aria-label={tr("关闭")}
                    onClick={() => setDetailPopover(null)}
                  >
                    <X size={15} />
                  </button>
                </div>

                <div
                  className="schedule-popover-content"
                  data-completed={completed ? "true" : undefined}
                >
                  {item.title}
                </div>

                {item.details && (
                  <div className="schedule-popover-details">
                    {renderScheduleDetailsBody(item.details, {
                      onNotify,
                      onBeforeOpenLink,
                    })}
                  </div>
                )}

                <div className="schedule-popover-meta">
                  <div className="schedule-popover-meta-row">
                    <CalendarDays size={13} aria-hidden="true" />
                    <span>{dateDisplay}</span>
                  </div>
                  {itemKind === "trip" && item.location && (
                    <div className="schedule-popover-meta-row">
                      <MapPin size={13} aria-hidden="true" />
                      <span>{item.location}</span>
                    </div>
                  )}
                  {showTimeMeta && (
                    <div className="schedule-popover-meta-row">
                      <Clock size={13} aria-hidden="true" />
                      <span>
                        {formatDisplayTime(item.time) || tr("未指定时间")}
                      </span>
                    </div>
                  )}
                  {recurring && (
                    <div className="schedule-popover-meta-row">
                      <Repeat size={13} aria-hidden="true" />
                      <span>
                        {repeatLabel}
                        {item.repeatUntil
                          ? ` · ${tr("至 {0}", item.repeatUntil)}`
                          : ""}
                      </span>
                    </div>
                  )}
                  {showReminderMeta && (
                    <div className="schedule-popover-meta-row">
                      {reminderEnabled ? (
                        <Bell size={13} aria-hidden="true" />
                      ) : (
                        <BellOff size={13} aria-hidden="true" />
                      )}
                      <span>
                        {reminderEnabled
                          ? tr("提醒：{0}", formatReminderLead(itemReminder, lang))
                          : tr("提醒：已关闭")}
                      </span>
                    </div>
                  )}
                </div>

                {(editable || linkedMatter) && (
                  <div className="schedule-popover-actions">
                    {editable && (
                      <button
                        type="button"
                        className="schedule-danger-btn"
                        onClick={() => deleteItemById(item.id)}
                      >
                        <Trash2 size={13} />
                        {tr(linkedMatter ? "删除事项" : "删除日程")}
                      </button>
                    )}
                    {linkedMatter && (
                      <a
                        className="schedule-popover-link"
                        href={linkedMatter.href}
                        onPointerDown={() => onBeforeOpenLink?.()}
                        onClick={(e) =>
                          handleCardLinkClick(
                            e,
                            linkedMatter.path,
                            linkedMatter.cardId,
                            onNavigateToCard,
                            onBeforeOpenLink,
                          )
                        }
                      >
                        <ArrowUpRight size={13} aria-hidden="true" />
                        {tr("在画布中定位")}
                      </a>
                    )}
                    {editable && (
                      <button
                        type="button"
                        className="schedule-primary"
                        onClick={() => openEditDraft(item)}
                      >
                        <Pencil size={13} />
                        {tr(linkedMatter ? "编辑事项" : "编辑日程")}
                      </button>
                    )}
                  </div>
                )}
              </div>,
              document.body,
            );
          })()}

        {dayModalDate &&
          createPortal(
            <ModalBackdrop
              onClick={(e) => {
                if (e.target === e.currentTarget) setDayModalDate(null);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setDayModalDate(null);
                }
              }}
            >
              <div
                className="modal schedule-day-modal"
                role="dialog"
                aria-modal="true"
                aria-label={tr("{0} 日程", dayModalDate)}
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
              >
                <div className="modal-heading schedule-day-modal-head">
                  <div className="schedule-day-modal-nav">
                    <button
                      type="button"
                      aria-label={tr("前一天")}
                      title={tr("前一天")}
                      onClick={() => {
                        const prev = addDaysIso(dayModalDate, -1);
                        setDayModalDate(prev);
                        selectDay(prev);
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <div className="schedule-day-modal-title">
                      <h2>{formatFullDate(dayModalDate, lang)}</h2>
                      {dayModalDate === todayIso && (
                        <span className="schedule-today-badge">
                          {tr("今日")}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={tr("后一天")}
                      title={tr("后一天")}
                      onClick={() => {
                        const next = addDaysIso(dayModalDate, 1);
                        setDayModalDate(next);
                        selectDay(next);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={tr("关闭")}
                    onClick={() => setDayModalDate(null)}
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="schedule-day-modal-list">
                  {dayModalItems.length === 0 &&
                  dayModalCreatedGroups.length === 0 ? (
                    <>
                      {dayModalDate === todayIso &&
                        renderNowLine(currentClock, "now-modal-empty")}
                      <p className="schedule-day-empty">{tr("当日暂无日程")}</p>
                    </>
                  ) : (
                    <>
                      {dayModalItems.length > 0
                        ? renderDayItemsStackView(
                            dayModalDate,
                            dayModalItems,
                            "modal",
                            modalStackCtx,
                          )
                        : dayModalDate === todayIso &&
                          renderNowLine(currentClock, "now-modal-empty")}
                      {dayModalCreatedGroups.length > 0 && (
                        <section
                          className="schedule-day-created"
                          aria-label={tr("当日创建内容")}
                        >
                          <div className="schedule-day-created-head">
                            <span>{tr("当日创建内容")}</span>
                            <span className="schedule-created-group-count">
                              {dayModalCreatedCount}
                            </span>
                          </div>
                          {dayModalCreatedGroups.map((group) => {
                            const GroupIcon = CONTENT_GROUP_ICONS[group.key];
                            return (
                              <div
                                key={group.key}
                                className="schedule-day-created-group"
                                data-content-group={group.key}
                              >
                                <div className="schedule-day-created-group-head">
                                  <GroupIcon size={13} aria-hidden="true" />
                                  <span>{group.label}</span>
                                  <span className="schedule-created-group-count">
                                    {group.items.length}
                                  </span>
                                </div>
                                <div className="schedule-day-created-list">
                                  {group.items.map((entry) => (
                                    <a
                                      key={entry.cardId}
                                      className="schedule-day-created-link"
                                      href={entry.href}
                                      data-card-link-id={entry.cardId}
                                      data-content-group={group.key}
                                      onPointerDown={() => onBeforeOpenLink?.()}
                                      onClick={(e) =>
                                        handleCardLinkClick(
                                          e,
                                          entry.path,
                                          entry.cardId,
                                          onNavigateToCard,
                                          onBeforeOpenLink,
                                        )
                                      }
                                      onDoubleClick={(e) => e.stopPropagation()}
                                    >
                                      <span className="schedule-day-created-time">
                                        {entry.timeLabel}
                                      </span>
                                      <span className="schedule-day-created-label">
                                        {entry.label}
                                      </span>
                                      {entry.canvasBreadcrumb && (
                                        <span className="schedule-day-created-crumb">
                                          {entry.canvasBreadcrumb}
                                        </span>
                                      )}
                                      <ArrowUpRight
                                        size={13}
                                        className="schedule-created-link-icon"
                                        aria-hidden="true"
                                      />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </section>
                      )}
                    </>
                  )}
                </div>

                <div className="modal-bottom schedule-day-modal-actions">
                  {editable && (
                    <button
                      type="button"
                      className="schedule-primary"
                      onClick={() => openNewDraft(dayModalDate)}
                    >
                      <Plus size={14} />
                      {tr("添加日程")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDayModalDate(null)}
                  >
                    {tr("关闭")}
                  </button>
                </div>
              </div>
            </ModalBackdrop>,
            document.body,
          )}

        {editable && editorDraft && (
          <ScheduleItemEditor
            key={editorDraft.key}
            mode="schedule"
            preset={editorDraft.preset}
            defaultKind={editorDraft.defaultKind}
            initial={editorDraft.initial}
            defaultDate={editorDraft.defaultDate}
            defaultEndDate={editorDraft.defaultEndDate}
            tripItems={tripItems}
            now={now}
            onSave={saveDraft}
            onDelete={
              editorDraft.initial?.id ? deleteDraftItem : undefined
            }
            onClose={closeDraft}
          />
        )}

        {editable &&
          cellMenu &&
          createPortal(
            <div
              ref={cellMenuRef}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              <ScheduleCellContextMenu
                key={`${cellMenu.dateIso}:${cellMenu.x}:${cellMenu.y}`}
                dateIso={cellMenu.dateIso}
                x={cellMenu.x}
                y={cellMenu.y}
                lang={lang}
                onAddKind={(kind) => {
                  const dateIso = cellMenu.dateIso;
                  setCellMenu(null);
                  selectDay(dateIso);
                  openNewDraft(dateIso, undefined, kind);
                }}
                onNewSchedule={() => {
                  const dateIso = cellMenu.dateIso;
                  setCellMenu(null);
                  selectDay(dateIso);
                  openNewDraft(dateIso);
                }}
                onOpenDayModal={() => {
                  const dateIso = cellMenu.dateIso;
                  setCellMenu(null);
                  selectDay(dateIso);
                  setDayModalDate(dateIso);
                }}
              />
            </div>,
            document.body,
          )}
        {editable &&
          itemDrag?.active &&
          createPortal(
            <div
              ref={dragGhostRef}
              className="schedule-drag-ghost"
              aria-hidden="true"
              data-kind={itemDrag.kind}
              data-tone={itemDrag.tone}
              style={{
                width: itemDrag.sourceWidth,
                transform: computeGhostTransform(
                  dragGhostPosRef.current.clientX,
                  dragGhostPosRef.current.clientY,
                  itemDrag,
                ),
              }}
            >
              {itemDrag.timeLabel && (
                <span className="schedule-item-time">{itemDrag.timeLabel}</span>
              )}
              <ScheduleKindBadge kind={itemDrag.kind} showTitle />
              <span className="schedule-item-title">{itemDrag.itemTitle}</span>
              {itemDrag.spanDays > 0 && (
                <span className="schedule-drag-ghost-span">
                  {tr("{0} 天", String(itemDrag.spanDays + 1))}
                </span>
              )}
            </div>,
            document.body,
          )}
        {detailsBubble &&
          activeDetailsItem?.details &&
          (() => {
            const { style, placement } = computeBubbleLayout(
              detailsBubble.rect,
              320,
            );
            const detailsText = activeDetailsItem.details;
            return createPortal(
              <div
                ref={detailsBubbleRef}
                className="schedule-details-bubble"
                role="dialog"
                aria-label={tr("详情内容")}
                data-placement={placement}
                style={style}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDetailsBubble(null);
                  }
                }}
              >
                <div className="schedule-details-bubble-head">
                  <span className="schedule-details-bubble-title">
                    {activeDetailsItem.title}
                  </span>
                  <div className="schedule-details-bubble-actions">
                    <button
                      type="button"
                      className="schedule-details-icon-btn"
                      aria-label={tr("复制详情")}
                      title={tr("复制详情")}
                      onClick={() => {
                        void copyScheduleText(detailsText).then((ok) =>
                          onNotify?.(
                            ok ? tr("已复制详情") : tr("复制失败"),
                            ok ? "default" : "error",
                          ),
                        );
                      }}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="schedule-details-icon-btn"
                      aria-label={tr("关闭")}
                      title={tr("关闭")}
                      onClick={() => setDetailsBubble(null)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
                <div className="schedule-details-text">
                  {renderScheduleDetailsBody(detailsText, {
                    onNotify,
                    onBeforeOpenLink,
                  })}
                </div>
              </div>,
              document.body,
            );
          })()}
        {summaryModalTab &&
          createPortal(
            <ModalBackdrop
              onClick={(e) => {
                if (e.target === e.currentTarget) setSummaryModalTab(null);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSummaryModalTab(null);
                }
              }}
            >
              <div
                className="modal schedule-summary-modal"
                role="dialog"
                aria-modal="true"
                aria-label={
                  summaryModalTab === "overdue"
                    ? tr("未完成事项")
                    : tr("本日重要事项")
                }
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
              >
                <div className="modal-heading">
                  <h2>
                    {summaryModalTab === "overdue"
                      ? tr("未完成事项")
                      : tr("本日重要事项")}
                  </h2>
                  <button
                    type="button"
                    aria-label={tr("关闭")}
                    onClick={() => setSummaryModalTab(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="schedule-summary-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className="schedule-summary-tab"
                    aria-selected={summaryModalTab === "overdue"}
                    onClick={() => setSummaryModalTab("overdue")}
                  >
                    {tr(
                      "未完成事项 ({0})",
                      String(headerSummary.overduePending.length),
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    className="schedule-summary-tab"
                    aria-selected={summaryModalTab === "important"}
                    onClick={() => setSummaryModalTab("important")}
                  >
                    {tr(
                      "本日重要事项 ({0})",
                      String(headerSummary.todayImportant.length),
                    )}
                  </button>
                </div>
                <div className="schedule-summary-list">
                  {(() => {
                    const entries =
                      summaryModalTab === "overdue"
                        ? headerSummary.overduePending
                        : headerSummary.todayImportant;
                    if (entries.length === 0) {
                      return (
                        <p className="schedule-summary-empty">
                          {summaryModalTab === "overdue"
                            ? tr("暂无未完成事项")
                            : tr("本日暂无重要事项")}
                        </p>
                      );
                    }
                    return entries.map((entry) => {
                      const linkedMatter =
                        workspaceEntries.mattersByItemId.get(entry.item.id);
                      const confirmDisabled =
                        !editable ||
                        (!!linkedMatter &&
                          (!onToggleMatterCompleted || !entry.item.checkable));
                      const tone = entry.item.tone || "normal";
                      const toneLabel =
                        SCHEDULE_TONE_LABELS[tone] ||
                        SCHEDULE_TONE_LABELS.normal;
                      return (
                        <div
                          key={entry.key}
                          className="schedule-summary-row"
                          data-completed={entry.completed ? "true" : undefined}
                        >
                          <div className="schedule-summary-row-main">
                            <div className="schedule-summary-row-top">
                              <span
                                className="schedule-popover-tone"
                                data-tone={tone}
                              >
                                {tr(toneLabel)}
                              </span>
                              <ScheduleKindBadge
                                kind={resolveScheduleItemKind(entry.item)}
                                showTitle
                              />
                              <span className="schedule-summary-row-title">
                                {entry.item.title}
                              </span>
                            </div>
                            <div className="schedule-summary-row-meta">
                              <span>
                                {formatFullDate(entry.displayDate, lang)}
                              </span>
                              <span>
                                {formatDisplayTime(entry.timeLabel) ||
                                  tr("全天")}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="schedule-summary-confirm-btn"
                            data-completed={
                              entry.completed ? "true" : undefined
                            }
                            disabled={confirmDisabled}
                            onClick={() => quickConfirmSummaryEntry(entry)}
                          >
                            <Check size={13} />
                            {entry.completed ? tr("已确认") : tr("确认完成")}
                          </button>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            </ModalBackdrop>,
            document.body,
          )}
      </>
    ) : null;

  return (
    <>
      <section
        ref={pageRef}
        className="schedule-page"
        aria-label={tr("日程")}
        data-save-state={saveStatus}
        data-dragging-range={dragSelection ? "true" : undefined}
        data-dragging-item={itemDrag?.active ? "true" : undefined}
        data-panning={panSession?.phase === "dragging" ? "true" : undefined}
        data-revealing={revealing ? "true" : undefined}
        data-closing={closingOrigin ? "true" : undefined}
        onPointerDownCapture={(e) => {
          if (
            e.button === 0 &&
            !itemDragRef.current &&
            !dragRangeRef.current
          ) {
            suppressNextClickRef.current = false;
          }
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <header className="schedule-header schedule-page-header">
          <div className="schedule-header-left">
            <div className="schedule-title-wrap">
              <CalendarDays size={17} aria-hidden="true" />
              <h1>{tr("日程")}</h1>
            </div>
            <div
              className="schedule-header-summary"
              aria-label={tr("日程摘要")}
            >
              <button
                type="button"
                className="schedule-summary-pill"
                data-testid="schedule-summary-overdue"
                data-has-items={
                  headerSummary.overduePending.length > 0 ? "true" : undefined
                }
                onClick={() => setSummaryModalTab("overdue")}
              >
                {tr(
                  "{0} 条未完成事项",
                  String(headerSummary.overduePending.length),
                )}
              </button>
              <button
                type="button"
                className="schedule-summary-pill is-important"
                data-testid="schedule-summary-important"
                data-has-items={
                  headerSummary.todayImportant.length > 0 ? "true" : undefined
                }
                onClick={() => setSummaryModalTab("important")}
              >
                {tr(
                  "本日 {0} 条重要事项",
                  String(headerSummary.todayImportant.length),
                )}
              </button>
            </div>
          </div>
          <div className="schedule-header-center">
            <div
              className="schedule-week-nav"
              role="group"
              aria-label={tr("月份切换")}
            >
              <button
                type="button"
                aria-label={tr("上一年")}
                title={tr("上一年")}
                data-drag-nav="prev-year"
                data-drag-hover={
                  dragHoverNav === "prev-year" ? "true" : undefined
                }
                onClick={() => shiftMonth(-1, 0)}
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                aria-label={tr("上个月")}
                title={tr("上个月")}
                data-drag-nav="prev-month"
                data-drag-hover={
                  dragHoverNav === "prev-month" ? "true" : undefined
                }
                onClick={() => shiftMonth(0, -1)}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="schedule-week-range" aria-live="polite">
                {displayedMonthHeading}
              </span>
              <button
                type="button"
                aria-label={tr("下个月")}
                title={tr("下个月")}
                data-drag-nav="next-month"
                data-drag-hover={
                  dragHoverNav === "next-month" ? "true" : undefined
                }
                onClick={() => shiftMonth(0, 1)}
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                aria-label={tr("下一年")}
                title={tr("下一年")}
                data-drag-nav="next-year"
                data-drag-hover={
                  dragHoverNav === "next-year" ? "true" : undefined
                }
                onClick={() => shiftMonth(1, 0)}
              >
                <ChevronsRight size={14} />
              </button>
            </div>
            {displayedMonth !== todayMonth && (
              <button
                type="button"
                className="schedule-nav-side-btn schedule-return-today-btn"
                aria-label={tr("回到当前月份")}
                title={tr("回到当前月份")}
                onClick={jumpToday}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span className="schedule-nav-side-label">
                  {tr("回到当前月份")}
                </span>
              </button>
            )}
          </div>
          <div className="schedule-header-right">
            {editable && permissionMissing && (
              <button
                type="button"
                className="schedule-permission-btn"
                onClick={() => void onRequestReminderPermission?.(true)}
              >
                <BellOff size={13} />
                <span>{tr("开启提醒权限")}</span>
              </button>
            )}
            <button
              type="button"
              className="schedule-back-btn"
              aria-label={tr("关闭日程")}
              title={tr("关闭日程")}
              onClick={requestClose}
            >
              <X size={14} aria-hidden="true" />
              <span className="schedule-nav-side-label">{tr("关闭日程")}</span>
            </button>
          </div>
        </header>

        <div
          ref={viewportRef}
          className="schedule-pan-viewport"
          data-pan-phase={panSession?.phase}
          data-pan-target-month={panSession?.targetMonth}
          onPointerDown={handleViewportPointerDown}
          onContextMenu={(e) => {
            e.preventDefault();
            if (
              !editable ||
              panSession ||
              panGestureRef.current ||
              dragRangeRef.current?.active ||
              itemDragRef.current?.active
            )
              return;
            const targetEl = e.target as Element | null;
            if (targetEl?.closest(".schedule-month-weekdays")) return;
            const directCell = targetEl?.closest<HTMLElement>(
              ".schedule-month-cell[data-date]",
            );
            const cellDate =
              directCell?.dataset.date ||
              (e.clientX > 0 || e.clientY > 0
                ? dateAtPoint(e.clientX, e.clientY)
                : null);
            if (!cellDate) return;
            let menuX = e.clientX;
            let menuY = e.clientY;
            if (menuX === 0 && menuY === 0 && directCell) {
              const r = directCell.getBoundingClientRect();
              menuX = Math.round(r.left + r.width / 2);
              menuY = Math.round(r.top + r.height / 2);
            }
            setDetailPopover(null);
            setCollapsedPopover(null);
            setCellMenu({ dateIso: cellDate, x: menuX, y: menuY });
          }}
        >
          <div ref={stageRef} className="schedule-pan-stage">
            <div
              ref={gridWrapRef}
              className="schedule-grid-wrap"
              data-pan-target={
                panSession &&
                panSession.targetCol === 0 &&
                panSession.targetRow === 0
                  ? "true"
                  : undefined
              }
            >
              <ScheduleMonthGrid
                interactive={true}
                gridRef={gridRef}
                weekdayHeaders={weekdayHeaders}
                monthWeeks={monthWeeks}
                itemsByDate={itemsByDate}
                mattersByItemId={workspaceEntries.mattersByItemId}
                createdGroupsByDate={workspaceEntries.createdGroupsByDate}
                todayIso={todayIso}
                selectedDate={selectedDate}
                currentClock={currentClock}
                currentMinutes={currentMinutes}
                lang={lang}
                editable={editable}
                hasToggleMatterCompleted={!!onToggleMatterCompleted}
                dragSelection={dragSelection}
                itemDropPreview={itemDropPreview}
                draggingItemId={itemDrag?.active ? itemDrag.itemId : null}
                reorderTarget={itemDrag?.active ? itemDrag.reorderTarget : null}
                detailPopover={detailPopover}
                detailsBubble={detailsBubble}
                collapsedPopover={collapsedPopover}
                contextMenuDate={cellMenu?.dateIso}
                suppressNextClickRef={suppressNextClickRef}
                onStartCellDrag={startCellDrag}
                onStartItemDrag={startItemDrag}
                onSelectDay={selectDay}
                onOpenDayModal={(dateIso) => {
                  setCellMenu(null);
                  setDayModalDate(dateIso);
                }}
                onOpenNewDraft={openNewDraft}
                onTogglePopover={toggleDetailPopover}
                onSetReimbursementStatus={updateReimbursementStatus}
                onToggleDetailsBubble={toggleDetailsBubble}
                onToggleCollapsed={toggleCollapsed}
                onToggleItemCompleted={toggleItemCompleted}
                onOpenEditDraft={openEditDraft}
                onBeforeOpenLink={onBeforeOpenLink}
                onNavigateToCard={onNavigateToCard}
              />
            </div>
            {panSession && (
              <>
                <div className="schedule-pan-active-overlay" aria-hidden="true">
                  <span
                    className="schedule-pan-badge"
                    data-pan-target={
                      panSession.targetCol === 0 && panSession.targetRow === 0
                        ? "true"
                        : undefined
                    }
                  >
                    {monthHeading}
                  </span>
                </div>
                {neighborPanes.map((pane) => (
                  <ScheduleNeighborPane
                    key={pane.monthIso}
                    monthIso={pane.monthIso}
                    col={pane.col}
                    row={pane.row}
                    isTarget={pane.isTarget}
                    weekdayHeaders={weekdayHeaders}
                    combinedItems={combinedItems}
                    mattersByItemId={workspaceEntries.mattersByItemId}
                    createdGroupsByDate={workspaceEntries.createdGroupsByDate}
                    todayIso={todayIso}
                    selectedDate={selectedDate}
                    currentClock={currentClock}
                    currentMinutes={currentMinutes}
                    lang={lang}
                    editable={editable}
                  />
                ))}
              </>
            )}
          </div>
        </div>
        {nowRail && (
          <div
            className="schedule-now-rail"
            role="img"
            aria-label={tr("当前时间 {0}", currentClock)}
            style={
              {
                top: nowRail.top,
                "--now-rail-start": `${nowRail.todayLeft}px`,
                "--now-rail-end": `${nowRail.todayRight}px`,
              } as CSSProperties
            }
          >
            <span className="schedule-now-lead" aria-hidden="true" />
            <span className="schedule-now-bar" aria-hidden="true" />
            <span className="schedule-now-dot" aria-hidden="true" />
            <span
              className="schedule-now-pill"
              style={{
                top: Math.min(
                  Math.max(-22, nowRail.rowTop - nowRail.top),
                  nowRail.rowBottom - nowRail.top - 44,
                ),
              }}
            >
              {currentClock}
            </span>
          </div>
        )}
        {(revealing || closingOrigin) && (
          <div
            ref={revealMaskRef}
            className="schedule-reveal-veil"
            aria-hidden="true"
            style={(() => {
              const veilBg =
                closingOrigin?.background || revealFrom?.background;
              if (!closingOrigin && !veilBg) return undefined;
              return {
                ...(closingOrigin ? { opacity: 0 } : {}),
                ...(veilBg ? { background: veilBg } : {}),
              };
            })()}
          />
        )}
      </section>
      {portals}
    </>
  );
}

