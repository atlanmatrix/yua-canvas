import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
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
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import type { CanvasToastTone } from "./CanvasToast";
import { ModalBackdrop } from "./ModalBackdrop";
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
  formatMonthDay,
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
  parseEndMinutes,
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
  type WeekRowLayout,
  type WeekSpanBar,
} from "./scheduleData";
import { ScheduleKindBadge } from "./ScheduleKindBadge";
import {
  getNotificationPermission,
  type ReminderPermission,
} from "./scheduleReminders";
import {
  collectWorkspaceScheduleEntries,
  CONTENT_GROUP_ICONS,
  type CreatedContentGroup,
  type LinkedMatterItem,
} from "./scheduleWorkspace";
import type { Board } from "./storage";
import "./styles/features/schedule.css";

const CELL_CREATED_GROUP_LIMIT = 4;
const SPAN_BAR_HEIGHT = 24;
const SPAN_BAR_GAP = 4;
const PAN_PANE_GAP = 20;
// Fit-to-screen collapse model for month cells. Components (created content)
// collapse first through these per-group link limits, then into one bar;
// only after that are schedule entries folded behind a "+N" bar.
const COMPONENT_LINK_LIMITS = [CELL_CREATED_GROUP_LIMIT, 2, 1, 0] as const;
const COMPONENT_BAR_LEVEL = COMPONENT_LINK_LIMITS.length;
const SPAN_LAYER_TOP = 31;
const CELL_BOTTOM_PAD = 8;
const COLLAPSED_BAR_RESERVE = 24;
const CELL_STACK_GAP = 4;
// Year/month nav: gentle, smoothly overlapped zoom-out -> glide -> settle-in.
const NAV_ZOOM_SCALE = 0.74;
const NAV_ZOOM_GAP = 32;
const NAV_SHRINK_MS = 540;
const NAV_TRAVEL_MS = 810;
const NAV_GROW_MS = 660;
const NAV_TRAVEL_LEAD_RATIO = 0.42;
const NAV_GROW_OVERLAP_RATIO = 0.44;

type AnchorRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

type DetailPopoverState = {
  itemId: string;
  dateIso: string;
  clickedDate?: string;
  rect: AnchorRect;
};

function reimbursementBgVar(status: ReimbursementStatus): string {
  return `var(--sch-reimb-${status}-bg)`;
}

function buildReimbursementBarBackground(
  item: ScheduleItem,
  segStartIso: string,
  colSpan: number,
  startsBeforeWeek: boolean,
  endsAfterWeek: boolean,
): {
  background: string;
  hasGradient: boolean;
  dayStatuses: ReimbursementStatus[];
} {
  const dayStatuses = Array.from({ length: colSpan }, (_, k) =>
    getReimbursementStatusOnDate(item, addDaysIso(segStartIso, k)),
  );
  const prevStatus = startsBeforeWeek
    ? getReimbursementStatusOnDate(item, addDaysIso(segStartIso, -1))
    : dayStatuses[0];
  const nextStatus = endsAfterWeek
    ? getReimbursementStatusOnDate(item, addDaysIso(segStartIso, colSpan))
    : dayStatuses[colSpan - 1];

  let hasTransition = prevStatus !== dayStatuses[0] || dayStatuses[colSpan - 1] !== nextStatus;
  if (!hasTransition) {
    for (let k = 1; k < colSpan; k++) {
      if (dayStatuses[k] !== dayStatuses[k - 1]) {
        hasTransition = true;
        break;
      }
    }
  }
  if (!hasTransition) {
    return {
      background: reimbursementBgVar(dayStatuses[0]),
      hasGradient: false,
      dayStatuses,
    };
  }

  const stops: string[] = [];
  if (prevStatus !== dayStatuses[0]) {
    stops.push(
      `color-mix(in srgb, ${reimbursementBgVar(prevStatus)} 50%, ${reimbursementBgVar(dayStatuses[0])}) 0%`,
    );
    stops.push(`${reimbursementBgVar(dayStatuses[0])} 8px`);
  } else {
    stops.push(`${reimbursementBgVar(dayStatuses[0])} 0%`);
  }

  for (let k = 1; k < colSpan; k++) {
    if (dayStatuses[k] !== dayStatuses[k - 1]) {
      const pct = ((k / colSpan) * 100).toFixed(4);
      stops.push(`${reimbursementBgVar(dayStatuses[k - 1])} calc(${pct}% - 8px)`);
      stops.push(`${reimbursementBgVar(dayStatuses[k])} calc(${pct}% + 8px)`);
    }
  }

  if (dayStatuses[colSpan - 1] !== nextStatus) {
    stops.push(`${reimbursementBgVar(dayStatuses[colSpan - 1])} calc(100% - 8px)`);
    stops.push(
      `color-mix(in srgb, ${reimbursementBgVar(dayStatuses[colSpan - 1])} 50%, ${reimbursementBgVar(nextStatus)}) 100%`,
    );
  } else {
    stops.push(`${reimbursementBgVar(dayStatuses[colSpan - 1])} 100%`);
  }

  return {
    background: `linear-gradient(90deg, ${stops.join(", ")})`,
    hasGradient: true,
    dayStatuses,
  };
}

type DetailsBubbleState = {
  itemId: string;
  dateIso: string;
  rect: AnchorRect;
};

type ReorderTargetState = {
  date: string;
  targetItemId: string;
  position: "before" | "after";
};

function tokenizeDetailsUrls(
  text: string,
): Array<
  { kind: "text"; value: string } | { kind: "url"; label: string; href: string }
> {
  const re = /((?:https?:\/\/|www\.)[^\s<>()]+)/gi;
  const segments: Array<
    { kind: "text"; value: string } | { kind: "url"; label: string; href: string }
  > = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: "text",
        value: text.slice(lastIndex, match.index),
      });
    }
    let rawUrl = match[0];
    let trailing = "";
    while (/[.,;:!?'"\])}，。；：！？）】」』]$/.test(rawUrl)) {
      trailing = rawUrl.slice(-1) + trailing;
      rawUrl = rawUrl.slice(0, -1);
    }
    const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    segments.push({ kind: "url", label: rawUrl, href });
    if (trailing) {
      segments.push({ kind: "text", value: trailing });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ kind: "text", value: text.slice(lastIndex) });
  }
  return segments;
}

async function copyScheduleText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function renderScheduleDetailsBody(
  details: string,
  options: {
    onNotify?: (msg: string, tone?: CanvasToastTone) => void;
    onBeforeOpenLink?: () => void;
  },
) {
  const segments = tokenizeDetailsUrls(details);
  return segments.map((seg, idx) =>
    seg.kind === "text" ? (
      <span key={idx}>{seg.value}</span>
    ) : (
      <span key={idx} className="schedule-details-link-wrap">
        <a
          className="schedule-details-link"
          href={seg.href}
          target="_blank"
          rel="noopener noreferrer"
          title={tr("按住 ⌘/Ctrl 点击跳转")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (e.metaKey || e.ctrlKey) {
              options.onBeforeOpenLink?.();
              window.open(seg.href, "_blank", "noopener,noreferrer");
              e.preventDefault();
              return;
            }
            e.preventDefault();
            options.onNotify?.(tr("按住 ⌘/Ctrl 点击即可打开链接"));
          }}
        >
          {seg.label}
        </a>
        <button
          type="button"
          className="schedule-details-link-copy"
          aria-label={tr("复制链接")}
          title={tr("复制链接")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            void copyScheduleText(seg.href).then((ok) =>
              options.onNotify?.(
                ok ? tr("已复制链接") : tr("复制失败"),
                ok ? "default" : "error",
              ),
            );
          }}
        >
          <Copy size={12} aria-hidden="true" />
        </button>
      </span>
    ),
  );
}

function computeSameDayReorderTarget(
  grid: HTMLElement | null,
  dateIso: string,
  draggedItemId: string,
  clientY: number,
): ReorderTargetState | null {
  if (!grid) return null;
  const cell = grid.querySelector<HTMLElement>(
    `.schedule-month-cell[data-date="${dateIso}"]`,
  );
  if (!cell) return null;
  const siblings = Array.from(
    cell.querySelectorAll<HTMLElement>(".schedule-cell-item[data-item-id]"),
  ).filter((el) => el.dataset.itemId && el.dataset.itemId !== draggedItemId);
  if (siblings.length === 0) return null;
  for (const el of siblings) {
    const r = el.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    if (clientY < mid) {
      return {
        date: dateIso,
        targetItemId: el.dataset.itemId!,
        position: "before",
      };
    }
  }
  const last = siblings[siblings.length - 1];
  return {
    date: dateIso,
    targetItemId: last.dataset.itemId!,
    position: "after",
  };
}

type CellContextMenuState = {
  dateIso: string;
  x: number;
  y: number;
};

type CollapsedEntry = { itemId: string; dateIso: string; clickedDate?: string };

type CollapsedPayload =
  | { kind: "items"; dateIso: string; entries: CollapsedEntry[] }
  | { kind: "components"; dateIso: string; groupKey?: string };

type CollapsedPopoverState = CollapsedPayload & { rect: AnchorRect };

type CellFit = { comp: number; hide: number };

type GridFitState = {
  sig: object;
  cells: Record<string, CellFit>;
  lanes: Record<string, number>;
};

function toAnchorRect(el: Element): AnchorRect {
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

type ItemDropPreview = {
  start: string;
  end: string;
  tone: ScheduleTone;
  title: string;
  timeLabel: string;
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

function formatDisplayTime(time: string): string {
  const trimmed = time.trim();
  if (!trimmed) return "";
  if (/^全天$|^all[\s-]*day$/i.test(trimmed)) return tr("全天");
  return trimmed;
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

function renderNowLine(
  currentClock: string,
  key = "now-indicator",
  overlayTopPct?: number,
) {
  return (
    <div
      key={key}
      className={
        overlayTopPct !== undefined
          ? "schedule-now-line schedule-now-line-overlay"
          : "schedule-now-line"
      }
      data-overlay={overlayTopPct !== undefined ? "true" : undefined}
      style={
        overlayTopPct !== undefined ? { top: `${overlayTopPct}%` } : undefined
      }
      aria-label={tr("当前时间 {0}", currentClock)}
    >
      <span className="schedule-now-dot" aria-hidden="true" />
      <span className="schedule-now-bar" aria-hidden="true" />
      <span className="schedule-now-pill">{currentClock}</span>
    </div>
  );
}

type DayItemsStackContext = {
  interactive: boolean;
  editable: boolean;
  todayIso: string;
  currentClock: string;
  currentMinutes: number;
  lang: "zh-CN" | "en-US";
  mattersByItemId: Map<string, LinkedMatterItem>;
  hasToggleMatterCompleted: boolean;
  draggingItemId?: string | null;
  reorderTarget?: ReorderTargetState | null;
  suppressNextClickRef?: RefObject<boolean>;
  detailPopover?: DetailPopoverState | null;
  detailsBubble?: DetailsBubbleState | null;
  onTogglePopover?: (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
    clickedDate?: string,
  ) => void;
  onSetReimbursementStatus?: (
    itemId: string,
    targetDate: string,
    status: ReimbursementStatus,
  ) => void;
  onToggleDetailsBubble?: (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
  ) => void;
  onToggleItemCompleted?: (itemId: string, dateIso: string) => void;
  onStartItemDrag?: (
    e: ReactPointerEvent<HTMLElement>,
    payload: {
      item: ScheduleItem;
      occStart: string;
      anchorDate: string;
      timeLabel: string;
    },
  ) => void;
  onOpenEditDraft?: (item: ScheduleItem) => void;
  onBeforeOpenLink?: () => void;
  onNavigateToCard?: (path: string[], cardId: string) => void;
};

function handleCardLinkClick(
  e: ReactMouseEvent<HTMLAnchorElement>,
  path: string[],
  cardId: string,
  onNavigateToCard?: (path: string[], cardId: string) => void,
  onBeforeOpenLink?: () => void,
) {
  e.stopPropagation();
  onBeforeOpenLink?.();
  if (
    onNavigateToCard &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey &&
    e.button === 0
  ) {
    e.preventDefault();
    onNavigateToCard(path, cardId);
  }
}

function renderDayItemsStackView(
  dateIso: string,
  dayItems: ScheduleItem[],
  variant: "cell" | "modal",
  ctx: DayItemsStackContext,
) {
  const isToday = dateIso === ctx.todayIso;
  // Month cells use the page-level left rail for the current time; only the
  // day modal keeps the inline now-line between entries.
  const showNowLine = isToday && variant === "modal";
  let nowInserted = false;
  return (
    <>
      {dayItems.map((item) => {
        const start = parseStartMinutes(item.time);
        const rawEnd = parseEndMinutes(item.time);
        const effectiveEnd =
          rawEnd !== undefined && start !== undefined && start >= 0
            ? rawEnd > start
              ? rawEnd
              : 24 * 60
            : undefined;
        const inProgress =
          isToday &&
          !nowInserted &&
          item.tone !== "note" &&
          start !== undefined &&
          start >= 0 &&
          effectiveEnd !== undefined &&
          ctx.currentMinutes >= start &&
          ctx.currentMinutes < effectiveEnd;
        let overlayTopPct: number | undefined;
        if (inProgress && start !== undefined && effectiveEnd !== undefined) {
          const ratio = (ctx.currentMinutes - start) / (effectiveEnd - start);
          overlayTopPct = Math.round(
            Math.min(88, Math.max(12, ratio * 100)),
          );
          nowInserted = true;
        }
        const insertBefore =
          isToday &&
          !nowInserted &&
          (item.tone === "note" ||
            (start !== undefined &&
              start >= 0 &&
              (effectiveEnd === undefined
                ? ctx.currentMinutes <= start
                : ctx.currentMinutes < start)));
        if (insertBefore) nowInserted = true;
        const timeLabel =
          formatDisplayTime(item.time) ||
          (variant === "modal"
            ? item.tone === "note"
              ? tr("备注")
              : tr("未指定时间")
            : "");
        const completed = isScheduleItemCompleted(item, dateIso);
        const recurring = isRecurringItem(item);
        const repeatLabel = recurring ? formatRepeatSummary(item, ctx.lang) : "";
        const repeatTitle = repeatLabel
          ? item.repeatUntil
            ? `${repeatLabel} · ${tr("至 {0}", item.repeatUntil)}`
            : repeatLabel
          : undefined;
        const spanDays = itemSpanDays(item, ctx.todayIso);
        const occStart =
          occurrenceStartOnDate(item, dateIso, ctx.todayIso) || item.date;
        const occEnd =
          spanDays > 0 ? addDaysIso(occStart, spanDays) : undefined;
        const reimb = item.reimbursement;
        const isReimb = !!reimb;
        const isReimbPaid = reimb?.status === "paid";
        const isReimbCreationDay = isReimb && dateIso === item.date;
        const reimbDayStatus = isReimb
          ? getReimbursementStatusOnDate(item, dateIso)
          : undefined;
        const itemKind = resolveScheduleItemKind(item);
        const reimbAmountText =
          isReimb && reimb.amount !== undefined
            ? formatReimbursementAmount(reimb.amount, ctx.lang)
            : "";
        const reimbCanFullEdit = !isReimb || isReimbCreationDay;
        const isPopoverOpen =
          ctx.interactive &&
          variant === "cell" &&
          ctx.detailPopover?.itemId === item.id &&
          ctx.detailPopover?.dateIso === dateIso;
        const isDetailsOpen =
          ctx.interactive &&
          ctx.detailsBubble?.itemId === item.id &&
          ctx.detailsBubble?.dateIso === occStart;
        const reorderPos =
          ctx.interactive &&
          variant === "cell" &&
          ctx.reorderTarget?.date === dateIso &&
          ctx.reorderTarget?.targetItemId === item.id
            ? ctx.reorderTarget.position
            : undefined;
        const linkedMatter = ctx.mattersByItemId.get(item.id);
        const checkboxDisabled =
          !ctx.editable || (!!linkedMatter && !ctx.hasToggleMatterCompleted);
        const hasDetails = Boolean(item.details?.trim());
        const detailsBtnEl =
          hasDetails && ctx.interactive ? (
            <button
              type="button"
              className="schedule-item-info-btn"
              data-details-trigger="true"
              aria-label={tr("查看详情")}
              title={tr("查看详情")}
              aria-expanded={isDetailsOpen}
              aria-haspopup="dialog"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                ctx.onToggleDetailsBubble?.(
                  item.id,
                  occStart,
                  toAnchorRect(e.currentTarget),
                );
              }}
            >
              <Info size={12} aria-hidden="true" />
            </button>
          ) : null;
        const checkEl = item.checkable ? (
          ctx.interactive ? (
            <input
              type="checkbox"
              className="schedule-item-check"
              checked={completed}
              disabled={checkboxDisabled}
              aria-label={tr(
                linkedMatter ? "完成事项 {0}" : "完成日程 {0}",
                item.title,
              )}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onChange={() => ctx.onToggleItemCompleted?.(item.id, dateIso)}
            />
          ) : (
            <input
              type="checkbox"
              className="schedule-item-check"
              checked={completed}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              onChange={() => {}}
            />
          )
        ) : null;
        const openPopoverFromEl = (el: HTMLElement) => {
          const r = el.getBoundingClientRect();
          ctx.onTogglePopover?.(
            item.id,
            dateIso,
            {
              left: r.left,
              top: r.top,
              right: r.right,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            },
            isReimb ? dateIso : undefined,
          );
        };
        return (
          <div key={item.id} className="schedule-item-entry">
            {insertBefore &&
              showNowLine &&
              renderNowLine(ctx.currentClock, `now-before-${item.id}`)}
            <div
              className={
                variant === "modal"
                  ? "schedule-item schedule-modal-item"
                  : "schedule-item schedule-cell-item"
              }
              data-item-id={item.id}
              data-kind={itemKind}
              data-tone={item.tone || "normal"}
              data-source={linkedMatter ? "matter" : undefined}
              data-matter-card-id={linkedMatter?.cardId}
              data-reimbursement={isReimb ? "true" : undefined}
              data-reimbursement-status={reimbDayStatus}
              data-reimbursement-day={isReimb ? dateIso : undefined}
              data-editable={ctx.editable && reimbCanFullEdit ? "true" : undefined}
              data-dragging-source={
                ctx.draggingItemId === item.id ? "true" : undefined
              }
              data-reorder-before={reorderPos === "before" ? "true" : undefined}
              data-reorder-after={reorderPos === "after" ? "true" : undefined}
              data-in-progress={inProgress ? "true" : undefined}
              data-checkable={item.checkable ? "true" : undefined}
              data-completed={completed ? "true" : undefined}
              data-recurring={recurring ? "true" : undefined}
              data-popover-open={isPopoverOpen ? "true" : undefined}
              aria-expanded={
                ctx.interactive && variant === "cell"
                  ? isPopoverOpen
                  : undefined
              }
              aria-haspopup={
                ctx.interactive && variant === "cell" ? "dialog" : undefined
              }
              role={
                ctx.interactive &&
                (variant === "cell" || (ctx.editable && reimbCanFullEdit))
                  ? "button"
                  : undefined
              }
              tabIndex={
                ctx.interactive &&
                (variant === "cell" || (ctx.editable && reimbCanFullEdit))
                  ? 0
                  : undefined
              }
              onPointerDown={
                ctx.interactive &&
                ctx.editable &&
                variant === "cell" &&
                reimbCanFullEdit
                  ? (e) => {
                      ctx.onStartItemDrag?.(e, {
                        item,
                        occStart: dateIso,
                        anchorDate: dateIso,
                        timeLabel: timeLabel || "",
                      });
                    }
                  : undefined
              }
              onClick={
                ctx.interactive
                  ? (e) => {
                      e.stopPropagation();
                      if (ctx.suppressNextClickRef?.current) {
                        ctx.suppressNextClickRef.current = false;
                        return;
                      }
                      if (variant === "cell") {
                        openPopoverFromEl(e.currentTarget);
                      } else if (reimbCanFullEdit) {
                        ctx.onOpenEditDraft?.(item);
                      }
                    }
                  : undefined
              }
              onDoubleClick={
                ctx.interactive
                  ? (e) => {
                      e.stopPropagation();
                      if (ctx.editable && reimbCanFullEdit) {
                        ctx.onOpenEditDraft?.(item);
                      }
                    }
                  : undefined
              }
              onKeyDown={
                ctx.interactive
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        if (variant === "cell") {
                          openPopoverFromEl(e.currentTarget);
                        } else if (ctx.editable && reimbCanFullEdit) {
                          ctx.onOpenEditDraft?.(item);
                        }
                      }
                    }
                  : undefined
              }
            >
              {variant === "modal" ? (
                <>
                  {checkEl}
                  {timeLabel && !isReimb && (
                    <span className="schedule-item-time">{timeLabel}</span>
                  )}
                  <div className="schedule-modal-item-main">
                    <div className="schedule-modal-item-title-row">
                      <ScheduleKindBadge kind={itemKind} showTitle />
                      <span className="schedule-item-title">{item.title}</span>
                      {reimbAmountText && (
                        <span className="schedule-reimb-amount">
                          {reimbAmountText}
                        </span>
                      )}
                      {isReimb && reimbDayStatus && (
                        <span
                          className="schedule-reimb-status-pill"
                          data-reimbursement-status={reimbDayStatus}
                        >
                          {tr(REIMBURSEMENT_STATUS_LABELS[reimbDayStatus])}
                        </span>
                      )}
                      {detailsBtnEl}
                      {linkedMatter && (
                        <a
                          className="schedule-item-jump-link"
                          href={linkedMatter.href}
                          aria-label={tr("在画布中定位事项 {0}", item.title)}
                          title={tr("在画布中定位")}
                          onPointerDown={() => ctx.onBeforeOpenLink?.()}
                          onClick={(e) =>
                            handleCardLinkClick(
                              e,
                              linkedMatter.path,
                              linkedMatter.cardId,
                              ctx.onNavigateToCard,
                              ctx.onBeforeOpenLink,
                            )
                          }
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    {isReimb && !isReimbCreationDay && (
                      <div
                        className="schedule-modal-reimb-controls"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isReimbPaid && ctx.editable ? (
                          <div
                            className="schedule-reimb-status-picker is-inline"
                            role="group"
                            aria-label={tr("报销状态")}
                          >
                            {REIMBURSEMENT_STATUSES.map((st) => (
                              <button
                                key={st}
                                type="button"
                                className="schedule-reimb-status-btn"
                                data-reimbursement-status={st}
                                data-active={
                                  reimbDayStatus === st ? "true" : undefined
                                }
                                aria-pressed={reimbDayStatus === st}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  ctx.onSetReimbursementStatus?.(
                                    item.id,
                                    dateIso,
                                    st,
                                  );
                                }}
                              >
                                {tr(REIMBURSEMENT_STATUS_LABELS[st])}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="schedule-reimb-readonly-hint">
                            {isReimbPaid
                              ? tr("已发放，不可再修改状态（如需调整请点击创建当天）")
                              : tr("创建于 {0}", item.date)}
                          </span>
                        )}
                      </div>
                    )}
                    {(occEnd || recurring || linkedMatter) && (
                      <div className="schedule-modal-item-badges">
                        {linkedMatter && (
                          <span className="schedule-item-matter-badge">
                            {tr("关联事项")}
                          </span>
                        )}
                        {occEnd && (
                          <span className="schedule-item-span-badge">
                            {formatDateRange(occStart, occEnd, ctx.lang)}
                          </span>
                        )}
                        {recurring && (
                          <span
                            className="schedule-item-repeat-badge"
                            title={repeatTitle}
                          >
                            <Repeat size={11} aria-hidden="true" />
                            <span>{repeatLabel}</span>
                            {item.repeatUntil && (
                              <span className="schedule-item-repeat-until">
                                {tr("至 {0}", item.repeatUntil)}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {checkEl}
                  <ScheduleKindBadge kind={itemKind} showTitle />
                  <span className="schedule-item-title">{item.title}</span>
                  {reimbAmountText && (
                    <span className="schedule-reimb-amount">
                      {reimbAmountText}
                    </span>
                  )}
                  {isReimb && reimbDayStatus && (
                    <span
                      className="schedule-reimb-status-pill"
                      data-reimbursement-status={reimbDayStatus}
                    >
                      {tr(REIMBURSEMENT_STATUS_LABELS[reimbDayStatus])}
                    </span>
                  )}
                  {detailsBtnEl}
                </>
              )}
              {overlayTopPct !== undefined &&
                showNowLine &&
                renderNowLine(
                  ctx.currentClock,
                  `now-in-${item.id}`,
                  overlayTopPct,
                )}
            </div>
          </div>
        );
      })}
      {showNowLine &&
        !nowInserted &&
        renderNowLine(ctx.currentClock, "now-end")}
    </>
  );
}

function renderWeekSpanBarView(
  bar: WeekSpanBar,
  ctx: DayItemsStackContext,
) {
  const { item, occStart, occEnd } = bar;
  const itemKind = resolveScheduleItemKind(item);
  const linkedMatter = ctx.mattersByItemId.get(item.id);
  const checkboxDisabled =
    !ctx.editable || (!!linkedMatter && !ctx.hasToggleMatterCompleted);
  const completed = isScheduleItemCompleted(item, occStart);
  const recurring = isRecurringItem(item);
  const isPopoverOpen =
    ctx.interactive &&
    ctx.detailPopover?.itemId === item.id &&
    ctx.detailPopover?.dateIso === occStart;
  const isDetailsOpen =
    ctx.interactive &&
    ctx.detailsBubble?.itemId === item.id &&
    ctx.detailsBubble?.dateIso === occStart;
  const hasDetails = Boolean(item.details?.trim());

  if (item.reimbursement) {
    const reimb = item.reimbursement;
    const { background, hasGradient, dayStatuses } =
      buildReimbursementBarBackground(
        item,
        bar.segStartIso,
        bar.colSpan,
        bar.startsBeforeWeek,
        bar.endsAfterWeek,
      );
    const amountText =
      reimb.amount !== undefined
        ? formatReimbursementAmount(reimb.amount, ctx.lang)
        : "";
    const barStyle: CSSProperties = {
      gridColumn: `${bar.startCol + 1} / span ${bar.colSpan}`,
      gridRow: bar.lane + 1,
      background,
      ...(!bar.startsBeforeWeek
        ? { borderLeftColor: `var(--sch-reimb-${dayStatuses[0]}-bar)` }
        : {}),
    };
    return (
      <div
        key={`${item.id}-${occStart}-${bar.segStartIso}`}
        className="schedule-item schedule-cell-item schedule-span-bar"
        style={barStyle}
        data-span-bar="true"
        data-kind="reimbursement"
        data-span-start={bar.segStartIso}
        data-span-end={bar.segEndIso}
        data-occurrence-start={occStart}
        data-occurrence-end={occEnd}
        data-col-start={bar.startCol}
        data-col-span={bar.colSpan}
        data-lane={bar.lane}
        data-continues-before={bar.startsBeforeWeek ? "true" : undefined}
        data-continues-after={bar.endsAfterWeek ? "true" : undefined}
        data-outside-month={bar.allOutsideMonth ? "true" : undefined}
        data-tone={item.tone || "normal"}
        data-reimbursement="true"
        data-reimbursement-status={reimb.status}
        data-reimbursement-gradient={hasGradient ? "true" : undefined}
        data-dragging-source={
          ctx.draggingItemId === item.id ? "true" : undefined
        }
        data-completed={completed ? "true" : undefined}
        data-popover-open={isPopoverOpen ? "true" : undefined}
      >
        <div
          className="schedule-reimb-day-grid"
          style={{
            gridTemplateColumns: `repeat(${bar.colSpan}, minmax(0, 1fr))`,
          }}
        >
          {dayStatuses.map((dayStatus, col) => {
            const dayIso = addDaysIso(bar.segStartIso, col);
            const isCreationDay = dayIso === item.date;
            return ctx.interactive ? (
              <button
                key={dayIso}
                type="button"
                className="schedule-reimb-day-hit"
                data-reimbursement-day={dayIso}
                data-reimbursement-status={dayStatus}
                data-creation-day={isCreationDay ? "true" : undefined}
                aria-label={`${item.title} ${dayIso} ${tr(REIMBURSEMENT_STATUS_LABELS[dayStatus])}`}
                aria-expanded={
                  isPopoverOpen && ctx.detailPopover?.clickedDate === dayIso
                }
                aria-haspopup="dialog"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (isCreationDay && ctx.editable) {
                    ctx.onStartItemDrag?.(e, {
                      item,
                      occStart,
                      anchorDate: dayIso,
                      timeLabel: formatDateRange(occStart, occEnd, ctx.lang),
                    });
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (ctx.suppressNextClickRef?.current) {
                    ctx.suppressNextClickRef.current = false;
                    return;
                  }
                  ctx.onTogglePopover?.(
                    item.id,
                    occStart,
                    toAnchorRect(e.currentTarget),
                    dayIso,
                  );
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (isCreationDay && ctx.editable) {
                    ctx.onOpenEditDraft?.(item);
                  }
                }}
              />
            ) : (
              <span
                key={dayIso}
                className="schedule-reimb-day-hit"
                data-reimbursement-day={dayIso}
                data-reimbursement-status={dayStatus}
              />
            );
          })}
        </div>
        <div className="schedule-reimb-bar-content">
          <ScheduleKindBadge kind="reimbursement" showTitle />
          <span className="schedule-item-title">{item.title}</span>
          {amountText && (
            <span className="schedule-reimb-amount">{amountText}</span>
          )}
          <span
            className="schedule-reimb-status-pill"
            data-reimbursement-status={reimb.status}
          >
            {tr(REIMBURSEMENT_STATUS_LABELS[reimb.status])}
          </span>
          {hasDetails && ctx.interactive && !bar.endsAfterWeek && (
            <button
              type="button"
              className="schedule-item-info-btn"
              data-details-trigger="true"
              aria-label={tr("查看详情")}
              title={tr("查看详情")}
              aria-expanded={isDetailsOpen}
              aria-haspopup="dialog"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                ctx.onToggleDetailsBubble?.(
                  item.id,
                  occStart,
                  toAnchorRect(e.currentTarget),
                );
              }}
            >
              <Info size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const openBarPopover = (el: HTMLElement, clickX?: number) => {
    const r = el.getBoundingClientRect();
    const anchorLeft =
      clickX !== undefined
        ? Math.max(r.left, Math.min(clickX - 48, r.right - 48))
        : r.left;
    ctx.onTogglePopover?.(item.id, occStart, {
      left: anchorLeft,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: r.width,
      height: r.height,
    });
  };
  return (
    <div
      key={`${item.id}-${occStart}-${bar.segStartIso}`}
      className="schedule-item schedule-cell-item schedule-span-bar"
      style={{
        gridColumn: `${bar.startCol + 1} / span ${bar.colSpan}`,
        gridRow: bar.lane + 1,
      }}
      data-span-bar="true"
      data-kind={itemKind}
      data-span-start={bar.segStartIso}
      data-span-end={bar.segEndIso}
      data-occurrence-start={occStart}
      data-occurrence-end={occEnd}
      data-col-start={bar.startCol}
      data-col-span={bar.colSpan}
      data-lane={bar.lane}
      data-continues-before={bar.startsBeforeWeek ? "true" : undefined}
      data-continues-after={bar.endsAfterWeek ? "true" : undefined}
      data-outside-month={bar.allOutsideMonth ? "true" : undefined}
      data-tone={item.tone || "normal"}
      data-source={linkedMatter ? "matter" : undefined}
      data-matter-card-id={linkedMatter?.cardId}
      data-editable={ctx.editable ? "true" : undefined}
      data-dragging-source={
        ctx.draggingItemId === item.id ? "true" : undefined
      }
      data-checkable={item.checkable ? "true" : undefined}
      data-completed={completed ? "true" : undefined}
      data-recurring={recurring ? "true" : undefined}
      data-popover-open={isPopoverOpen ? "true" : undefined}
      aria-label={
        ctx.interactive
          ? `${item.title} (${formatDateRange(occStart, occEnd, ctx.lang)})`
          : undefined
      }
      aria-expanded={ctx.interactive ? isPopoverOpen : undefined}
      aria-haspopup={ctx.interactive ? "dialog" : undefined}
      role={ctx.interactive ? "button" : undefined}
      tabIndex={ctx.interactive ? 0 : undefined}
      onPointerDown={
        ctx.interactive && ctx.editable
          ? (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const colOffset =
                r.width > 0 && bar.colSpan > 1
                  ? Math.max(
                      0,
                      Math.min(
                        bar.colSpan - 1,
                        Math.floor(
                          ((e.clientX - r.left) / r.width) * bar.colSpan,
                        ),
                      ),
                    )
                  : 0;
              const anchorDate = addDaysIso(bar.segStartIso, colOffset);
              ctx.onStartItemDrag?.(e, {
                item,
                occStart,
                anchorDate,
                timeLabel: formatDateRange(occStart, occEnd, ctx.lang),
              });
            }
          : undefined
      }
      onClick={
        ctx.interactive
          ? (e) => {
              e.stopPropagation();
              if (ctx.suppressNextClickRef?.current) {
                ctx.suppressNextClickRef.current = false;
                return;
              }
              openBarPopover(e.currentTarget, e.clientX);
            }
          : undefined
      }
      onDoubleClick={
        ctx.interactive
          ? (e) => {
              e.stopPropagation();
              if (ctx.editable) ctx.onOpenEditDraft?.(item);
            }
          : undefined
      }
      onKeyDown={
        ctx.interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                openBarPopover(e.currentTarget);
              }
            }
          : undefined
      }
    >
      {item.checkable &&
        !bar.startsBeforeWeek &&
        (ctx.interactive ? (
          <input
            type="checkbox"
            className="schedule-item-check"
            checked={completed}
            disabled={checkboxDisabled}
            aria-label={tr(
              linkedMatter ? "完成事项 {0}" : "完成日程 {0}",
              item.title,
            )}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={() => ctx.onToggleItemCompleted?.(item.id, occStart)}
          />
        ) : (
          <input
            type="checkbox"
            className="schedule-item-check"
            checked={completed}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            onChange={() => {}}
          />
        ))}
      <ScheduleKindBadge kind={itemKind} showTitle />
      <span className="schedule-item-title">{item.title}</span>
      {hasDetails && ctx.interactive && !bar.endsAfterWeek && (
        <button
          type="button"
          className="schedule-item-info-btn"
          data-details-trigger="true"
          aria-label={tr("查看详情")}
          title={tr("查看详情")}
          aria-expanded={isDetailsOpen}
          aria-haspopup="dialog"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            ctx.onToggleDetailsBubble?.(
              item.id,
              occStart,
              toAnchorRect(e.currentTarget),
            );
          }}
        >
          <Info size={12} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

type ScheduleMonthGridProps = {
  interactive: boolean;
  gridRef?: RefObject<HTMLDivElement | null>;
  weekdayHeaders: readonly string[];
  monthWeeks: WeekRowLayout[];
  itemsByDate: Map<string, ScheduleItem[]>;
  mattersByItemId: Map<string, LinkedMatterItem>;
  createdGroupsByDate: Map<string, CreatedContentGroup[]>;
  todayIso: string;
  selectedDate: string;
  currentClock: string;
  currentMinutes: number;
  lang: "zh-CN" | "en-US";
  editable: boolean;
  hasToggleMatterCompleted: boolean;
  dragSelection?: { start: string; end: string } | null;
  itemDropPreview?: ItemDropPreview | null;
  draggingItemId?: string | null;
  reorderTarget?: ReorderTargetState | null;
  detailPopover?: DetailPopoverState | null;
  detailsBubble?: DetailsBubbleState | null;
  collapsedPopover?: CollapsedPopoverState | null;
  contextMenuDate?: string;
  suppressNextClickRef?: RefObject<boolean>;
  onStartCellDrag?: (
    e: ReactPointerEvent<HTMLDivElement>,
    cellDate: string,
  ) => void;
  onStartItemDrag?: DayItemsStackContext["onStartItemDrag"];
  onSelectDay?: (dateIso: string) => void;
  onOpenDayModal?: (dateIso: string) => void;
  onOpenNewDraft?: (date?: string, endDate?: string) => void;
  onTogglePopover?: (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
    clickedDate?: string,
  ) => void;
  onSetReimbursementStatus?: (
    itemId: string,
    targetDate: string,
    status: ReimbursementStatus,
  ) => void;
  onToggleDetailsBubble?: (
    itemId: string,
    dateIso: string,
    rect: AnchorRect,
  ) => void;
  onToggleCollapsed?: (payload: CollapsedPayload, rect: AnchorRect) => void;
  onToggleItemCompleted?: (itemId: string, dateIso: string) => void;
  onOpenEditDraft?: (item: ScheduleItem) => void;
  onBeforeOpenLink?: () => void;
  onNavigateToCard?: (path: string[], cardId: string) => void;
};

function isSameCollapsed(
  a: CollapsedPopoverState | null | undefined,
  b: CollapsedPayload,
): boolean {
  if (!a || a.kind !== b.kind || a.dateIso !== b.dateIso) return false;
  if (a.kind === "components" && b.kind === "components") {
    return (a.groupKey || "") === (b.groupKey || "");
  }
  return true;
}

/**
 * Keeps every week row inside the viewport: measures each cell after layout
 * and progressively folds content (components first, then schedule entries,
 * plus multi-day lanes that no longer fit) until nothing overflows.
 */
function useMonthGridFit(
  gridEl: RefObject<HTMLDivElement | null>,
  monthWeeks: WeekRowLayout[],
  itemsByDate: Map<string, ScheduleItem[]>,
  createdGroupsByDate: Map<string, CreatedContentGroup[]>,
  todayIso: string,
  extraDeps: readonly unknown[],
): GridFitState {
  const [sizeTick, setSizeTick] = useState(0);
  useLayoutEffect(() => {
    const el = gridEl.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let last = `${el.clientWidth}x${el.clientHeight}`;
    const ro = new ResizeObserver(() => {
      const next = `${el.clientWidth}x${el.clientHeight}`;
      if (next === last) return;
      last = next;
      setSizeTick((t) => t + 1);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [gridEl]);

  const sig = useMemo(
    () => ({}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthWeeks, itemsByDate, createdGroupsByDate, sizeTick, ...extraDeps],
  );
  const [fit, setFit] = useState<GridFitState>(() => ({
    sig,
    cells: {},
    lanes: {},
  }));
  const active: GridFitState =
    fit.sig === sig ? fit : { sig, cells: {}, lanes: {} };

  useLayoutEffect(() => {
    const grid = gridEl.current;
    if (!grid) return;
    const stale = fit.sig !== sig;
    const base = active;

    let lanes = base.lanes;
    let lanesChanged = false;
    for (const week of monthWeeks) {
      if (!week.laneCount) continue;
      const weekEl = grid.querySelector<HTMLElement>(
        `.schedule-month-week[data-week-start="${week.weekStart}"]`,
      );
      if (!weekEl) continue;
      const h = weekEl.clientHeight;
      const needed =
        SPAN_LAYER_TOP +
        week.laneCount * SPAN_BAR_HEIGHT +
        (week.laneCount - 1) * SPAN_BAR_GAP +
        CELL_BOTTOM_PAD;
      let limit: number | undefined;
      if (needed > h) {
        const avail =
          h - SPAN_LAYER_TOP - CELL_BOTTOM_PAD - COLLAPSED_BAR_RESERVE;
        limit = Math.max(
          0,
          Math.floor((avail + SPAN_BAR_GAP) / (SPAN_BAR_HEIGHT + SPAN_BAR_GAP)),
        );
      }
      if (lanes[week.weekStart] !== limit) {
        lanes = { ...lanes };
        if (limit === undefined) delete lanes[week.weekStart];
        else lanes[week.weekStart] = limit;
        lanesChanged = true;
      }
    }
    if (lanesChanged) {
      // Re-measure cells on the next pass once spacer heights are updated.
      setFit({ sig, cells: base.cells, lanes });
      return;
    }

    let cells = base.cells;
    let changed = false;
    grid
      .querySelectorAll<HTMLElement>(".schedule-month-cell[data-date]")
      .forEach((cellEl) => {
        const stack = cellEl.querySelector<HTMLElement>(".schedule-cell-stack");
        if (!stack) return;
        const overflow = stack.scrollHeight - stack.clientHeight;
        if (overflow <= 1) return;
        const date = cellEl.dataset.date || "";
        const cur = cells[date] || { comp: 0, hide: 0 };
        const groupCount = createdGroupsByDate.get(date)?.length || 0;
        const singleCount = (itemsByDate.get(date) || []).filter(
          (item) => itemSpanDays(item, todayIso) === 0,
        ).length;
        let next: CellFit | null = null;
        if (groupCount > 0 && cur.comp < COMPONENT_BAR_LEVEL) {
          next = { ...cur, comp: cur.comp + 1 };
        } else if (cur.hide < singleCount) {
          const entries = Array.from(
            stack.querySelectorAll<HTMLElement>(":scope > .schedule-item-entry"),
          );
          let need = overflow + (cur.hide === 0 ? COLLAPSED_BAR_RESERVE : 0);
          let count = 0;
          for (let i = entries.length - 1; i >= 0 && need > 0; i--) {
            need -= entries[i].offsetHeight + CELL_STACK_GAP;
            count++;
          }
          next = {
            ...cur,
            hide: Math.min(singleCount, cur.hide + Math.max(1, count)),
          };
        }
        if (!next) return;
        if (!changed) {
          cells = { ...cells };
          changed = true;
        }
        cells[date] = next;
      });
    if (changed || stale) setFit({ sig, cells, lanes });
  });

  return active;
}

function ScheduleMonthGrid({
  interactive,
  gridRef,
  weekdayHeaders,
  monthWeeks,
  itemsByDate,
  mattersByItemId,
  createdGroupsByDate,
  todayIso,
  selectedDate,
  currentClock,
  currentMinutes,
  lang,
  editable,
  hasToggleMatterCompleted,
  dragSelection,
  itemDropPreview,
  draggingItemId,
  reorderTarget,
  detailPopover,
  detailsBubble,
  collapsedPopover,
  contextMenuDate,
  suppressNextClickRef,
  onStartCellDrag,
  onStartItemDrag,
  onSelectDay,
  onOpenDayModal,
  onOpenNewDraft,
  onTogglePopover,
  onSetReimbursementStatus,
  onToggleDetailsBubble,
  onToggleCollapsed,
  onToggleItemCompleted,
  onOpenEditDraft,
  onBeforeOpenLink,
  onNavigateToCard,
}: ScheduleMonthGridProps) {
  const stackCtx: DayItemsStackContext = {
    interactive,
    editable,
    todayIso,
    currentClock,
    currentMinutes,
    lang,
    mattersByItemId,
    hasToggleMatterCompleted,
    draggingItemId,
    reorderTarget,
    suppressNextClickRef,
    detailPopover,
    detailsBubble,
    onTogglePopover,
    onSetReimbursementStatus,
    onToggleDetailsBubble,
    onToggleItemCompleted,
    onStartItemDrag,
    onOpenEditDraft,
    onBeforeOpenLink,
    onNavigateToCard,
  };

  const innerGridRef = useRef<HTMLDivElement | null>(null);
  const setGridEl = (el: HTMLDivElement | null) => {
    innerGridRef.current = el;
    if (gridRef) {
      (gridRef as { current: HTMLDivElement | null }).current = el;
    }
  };
  const fit = useMonthGridFit(
    innerGridRef,
    monthWeeks,
    itemsByDate,
    createdGroupsByDate,
    todayIso,
    [editable, lang],
  );

  const collapsedTriggerProps = (payload: CollapsedPayload) => ({
    "aria-haspopup": "dialog" as const,
    "aria-expanded": isSameCollapsed(collapsedPopover, payload),
    onPointerDown: (e: ReactPointerEvent) => e.stopPropagation(),
    onDoubleClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onClick: (e: {
      stopPropagation: () => void;
      currentTarget: HTMLElement;
    }) => {
      e.stopPropagation();
      onToggleCollapsed?.(payload, toAnchorRect(e.currentTarget));
    },
  });

  const renderCreatedLinks = (
    group: CreatedContentGroup,
    limit: number,
    dateIso: string,
  ) => {
    const visibleItems = group.items.slice(0, limit);
    const overflow = group.items.length - visibleItems.length;
    if (visibleItems.length === 0) return null;
    return (
      <div className="schedule-created-group-links">
        {visibleItems.map((entry) =>
          interactive ? (
            <a
              key={entry.cardId}
              className="schedule-created-link"
              href={entry.href}
              data-card-link-id={entry.cardId}
              data-content-group={group.key}
              title={
                entry.canvasBreadcrumb
                  ? `${entry.canvasBreadcrumb} / ${entry.label}`
                  : entry.label
              }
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
              <span className="schedule-created-link-label">{entry.label}</span>
              <ArrowUpRight
                size={11}
                className="schedule-created-link-icon"
                aria-hidden="true"
              />
            </a>
          ) : (
            <span
              key={entry.cardId}
              className="schedule-created-link"
              data-card-link-id={entry.cardId}
              data-content-group={group.key}
            >
              <span className="schedule-created-link-label">{entry.label}</span>
              <ArrowUpRight
                size={11}
                className="schedule-created-link-icon"
                aria-hidden="true"
              />
            </span>
          ),
        )}
        {overflow > 0 &&
          (interactive ? (
            <button
              type="button"
              className="schedule-created-more schedule-collapsed-trigger"
              aria-label={tr("查看其余 {0} 个{1}", String(overflow), group.label)}
              {...collapsedTriggerProps({
                kind: "components",
                dateIso,
                groupKey: group.key,
              })}
            >
              +{overflow}
            </button>
          ) : (
            <span className="schedule-created-more">+{overflow}</span>
          ))}
      </div>
    );
  };

  const renderCreatedSection = (
    dateIso: string,
    groups: CreatedContentGroup[],
    comp: number,
    hasSchedule: boolean,
  ) => {
    const total = groups.reduce((sum, g) => sum + g.items.length, 0);
    if (comp >= COMPONENT_BAR_LEVEL) {
      const label = tr("查看组件 {0}", String(total));
      return interactive ? (
        <button
          type="button"
          className="schedule-collapsed-bar schedule-collapsed-trigger"
          data-collapsed-kind="components"
          data-has-schedule={hasSchedule ? "true" : undefined}
          {...collapsedTriggerProps({ kind: "components", dateIso })}
        >
          <span className="schedule-collapsed-bar-label">{label}</span>
        </button>
      ) : (
        <span
          className="schedule-collapsed-bar"
          data-collapsed-kind="components"
          data-has-schedule={hasSchedule ? "true" : undefined}
        >
          <span className="schedule-collapsed-bar-label">{label}</span>
        </span>
      );
    }
    const limit = COMPONENT_LINK_LIMITS[comp] ?? 0;
    return (
      <div
        className="schedule-created-section"
        aria-label={interactive ? tr("当日创建内容") : undefined}
        data-has-schedule={hasSchedule ? "true" : undefined}
        data-fit-level={comp || undefined}
      >
        {groups.map((group) => {
          const GroupIcon = CONTENT_GROUP_ICONS[group.key];
          const headInner = (
            <>
              <GroupIcon size={11} aria-hidden="true" />
              <span>{group.label}</span>
              <span className="schedule-created-group-count">
                {group.items.length}
              </span>
            </>
          );
          return (
            <div
              key={group.key}
              className="schedule-created-group"
              data-content-group={group.key}
            >
              {limit === 0 && interactive ? (
                <button
                  type="button"
                  className="schedule-created-group-head schedule-collapsed-trigger"
                  {...collapsedTriggerProps({
                    kind: "components",
                    dateIso,
                    groupKey: group.key,
                  })}
                >
                  {headInner}
                </button>
              ) : (
                <div className="schedule-created-group-head">{headInner}</div>
              )}
              {limit > 0 && renderCreatedLinks(group, limit, dateIso)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <div
        className="schedule-month-weekdays"
        role={interactive ? "row" : undefined}
      >
        {weekdayHeaders.map((name, idx) => (
          <div
            key={name}
            role={interactive ? "columnheader" : undefined}
            className="schedule-month-weekday"
            data-weekend={idx === 0 || idx === 6 ? "true" : undefined}
          >
            {name}
          </div>
        ))}
      </div>

      <div
        ref={setGridEl}
        className="schedule-month-grid"
        role={interactive ? "grid" : undefined}
        aria-label={interactive ? tr("月度日程") : undefined}
      >
        {monthWeeks.map((week) => {
          const laneLimit = fit.lanes[week.weekStart];
          const visibleBars =
            laneLimit === undefined
              ? week.bars
              : week.bars.filter((bar) => bar.lane < laneLimit);
          const weekDragSeg =
            interactive &&
            dragSelection &&
            dragSelection.end >= week.weekStart &&
            dragSelection.start <= week.weekEnd
              ? (() => {
                  const segStart =
                    dragSelection.start < week.weekStart
                      ? week.weekStart
                      : dragSelection.start;
                  const segEnd =
                    dragSelection.end > week.weekEnd
                      ? week.weekEnd
                      : dragSelection.end;
                  const startCol = diffDaysIso(week.weekStart, segStart);
                  const colSpan = diffDaysIso(segStart, segEnd) + 1;
                  const continuesBefore = dragSelection.start < week.weekStart;
                  const continuesAfter = dragSelection.end > week.weekEnd;
                  const totalDays =
                    diffDaysIso(dragSelection.start, dragSelection.end) + 1;
                  return {
                    segStart,
                    segEnd,
                    startCol,
                    colSpan,
                    continuesBefore,
                    continuesAfter,
                    totalDays,
                  };
                })()
              : null;
          const weekDropSeg =
            interactive &&
            itemDropPreview &&
            itemDropPreview.start < itemDropPreview.end &&
            itemDropPreview.end >= week.weekStart &&
            itemDropPreview.start <= week.weekEnd
              ? (() => {
                  const segStart =
                    itemDropPreview.start < week.weekStart
                      ? week.weekStart
                      : itemDropPreview.start;
                  const segEnd =
                    itemDropPreview.end > week.weekEnd
                      ? week.weekEnd
                      : itemDropPreview.end;
                  const startCol = diffDaysIso(week.weekStart, segStart);
                  const colSpan = diffDaysIso(segStart, segEnd) + 1;
                  return {
                    segStart,
                    segEnd,
                    startCol,
                    colSpan,
                    continuesBefore: itemDropPreview.start < week.weekStart,
                    continuesAfter: itemDropPreview.end > week.weekEnd,
                    tone: itemDropPreview.tone,
                    title: itemDropPreview.title,
                  };
                })()
              : null;
          return (
            <div
              key={week.weekStart}
              className="schedule-month-week"
              role={interactive ? "row" : undefined}
              data-week-start={week.weekStart}
              data-lane-limit={laneLimit}
            >
              <div className="schedule-month-week-cells">
                {week.days.map((cell, colIdx) => {
                  const isToday = cell.date === todayIso;
                  const isSelected = selectedDate === cell.date;
                  const isDropTarget =
                    interactive &&
                    !!itemDropPreview &&
                    cell.date >= itemDropPreview.start &&
                    cell.date <= itemDropPreview.end;
                  const isWeekend =
                    cell.weekdayIndex === 0 || cell.weekdayIndex === 6;
                  const inDragRange = Boolean(
                    interactive &&
                      dragSelection &&
                      cell.date >= dragSelection.start &&
                      cell.date <= dragSelection.end,
                  );
                  const singleDayItems = (
                    itemsByDate.get(cell.date) || []
                  ).filter((item) => itemSpanDays(item, todayIso) === 0);
                  const cellCreatedGroups =
                    createdGroupsByDate.get(cell.date) || [];
                  const cellFit = fit.cells[cell.date];
                  const comp = cellFit?.comp ?? 0;
                  const hide = Math.min(
                    cellFit?.hide ?? 0,
                    singleDayItems.length,
                  );
                  const visibleSingles = singleDayItems.slice(
                    0,
                    singleDayItems.length - hide,
                  );
                  const hiddenEntries: CollapsedEntry[] = [
                    ...(laneLimit === undefined
                      ? []
                      : week.bars
                          .filter(
                            (bar) =>
                              bar.lane >= laneLimit &&
                              colIdx >= bar.startCol &&
                              colIdx < bar.startCol + bar.colSpan,
                          )
                          .map((bar) => ({
                            itemId: bar.item.id,
                            dateIso: bar.occStart,
                            clickedDate: cell.date,
                          }))),
                    ...singleDayItems
                      .slice(singleDayItems.length - hide)
                      .map((item) => ({
                        itemId: item.id,
                        dateIso: cell.date,
                        clickedDate: cell.date,
                      })),
                  ];
                  const reservedLanes = Math.min(
                    week.colLanes[colIdx] || 0,
                    laneLimit ?? Number.POSITIVE_INFINITY,
                  );
                  const spacerHeight =
                    reservedLanes > 0
                      ? reservedLanes * SPAN_BAR_HEIGHT +
                        (reservedLanes - 1) * SPAN_BAR_GAP
                      : 0;
                  const itemsPayload: CollapsedPayload = {
                    kind: "items",
                    dateIso: cell.date,
                    entries: hiddenEntries,
                  };
                  const hiddenLabel = tr(
                    "还有 {0} 项日程",
                    String(hiddenEntries.length),
                  );
                  return (
                    <div
                      key={cell.date}
                      role={interactive ? "gridcell" : undefined}
                      className="schedule-month-cell"
                      aria-label={interactive ? cell.date : undefined}
                      aria-selected={interactive ? isSelected : undefined}
                      aria-current={
                        interactive && isToday ? "date" : undefined
                      }
                      data-date={cell.date}
                      data-today={isToday ? "true" : undefined}
                      data-selected={isSelected ? "true" : undefined}
                      data-outside-month={!cell.inMonth ? "true" : undefined}
                      data-weekend={isWeekend ? "true" : undefined}
                      data-drag-selected={inDragRange ? "true" : undefined}
                      data-drag-start={
                        interactive && dragSelection?.start === cell.date
                          ? "true"
                          : undefined
                      }
                      data-drag-end={
                        interactive && dragSelection?.end === cell.date
                          ? "true"
                          : undefined
                      }
                      data-drop-target={isDropTarget ? "true" : undefined}
                      data-context-target={
                        interactive && contextMenuDate === cell.date
                          ? "true"
                          : undefined
                      }
                      onPointerDown={
                        interactive
                          ? (e) => onStartCellDrag?.(e, cell.date)
                          : undefined
                      }
                      onClick={
                        interactive
                          ? () => {
                              if (suppressNextClickRef?.current) {
                                suppressNextClickRef.current = false;
                                return;
                              }
                              onSelectDay?.(cell.date);
                            }
                          : undefined
                      }
                      onDoubleClick={
                        interactive
                          ? (e) => {
                              e.stopPropagation();
                              onSelectDay?.(cell.date);
                              onOpenDayModal?.(cell.date);
                            }
                          : undefined
                      }
                    >
                      <div className="schedule-month-cell-head">
                        <span className="schedule-month-day-num">
                          {cell.day === 1 || !cell.inMonth
                            ? formatMonthDay(cell.date, lang)
                            : cell.day}
                        </span>
                        {isToday && (
                          <span className="schedule-today-badge">
                            {tr("今日")}
                          </span>
                        )}
                        {interactive && editable && (
                          <button
                            type="button"
                            className="schedule-cell-add"
                            aria-label={tr("在 {0} 添加日程", cell.date)}
                            title={tr("添加日程")}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenNewDraft?.(cell.date);
                            }}
                          >
                            <Plus size={12} />
                          </button>
                        )}
                      </div>
                      {spacerHeight > 0 && (
                        <div
                          className="schedule-cell-span-spacer"
                          aria-hidden="true"
                          style={{ height: spacerHeight }}
                        />
                      )}
                      {(singleDayItems.length > 0 ||
                        cellCreatedGroups.length > 0 ||
                        hiddenEntries.length > 0) && (
                        <div
                          className="schedule-cell-stack"
                          data-fit-comp={comp || undefined}
                          data-fit-hidden={hiddenEntries.length || undefined}
                        >
                          {visibleSingles.length > 0 &&
                            renderDayItemsStackView(
                              cell.date,
                              visibleSingles,
                              "cell",
                              stackCtx,
                            )}
                          {hiddenEntries.length > 0 &&
                            (interactive ? (
                              <button
                                type="button"
                                className="schedule-collapsed-bar schedule-collapsed-trigger"
                                data-collapsed-kind="items"
                                {...collapsedTriggerProps(itemsPayload)}
                              >
                                <span className="schedule-collapsed-bar-label">
                                  {hiddenLabel}
                                </span>
                              </button>
                            ) : (
                              <span
                                className="schedule-collapsed-bar"
                                data-collapsed-kind="items"
                              >
                                <span className="schedule-collapsed-bar-label">
                                  {hiddenLabel}
                                </span>
                              </span>
                            ))}
                          {cellCreatedGroups.length > 0 &&
                            renderCreatedSection(
                              cell.date,
                              cellCreatedGroups,
                              comp,
                              singleDayItems.length > 0,
                            )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {visibleBars.length > 0 && (
                <div className="schedule-week-spans">
                  {visibleBars.map((bar) => renderWeekSpanBarView(bar, stackCtx))}
                </div>
              )}
              {weekDragSeg && (
                <div
                  className="schedule-drag-preview-layer"
                  aria-hidden="true"
                >
                  <div
                    className="schedule-drag-preview-bar"
                    style={{
                      gridColumn: `${weekDragSeg.startCol + 1} / span ${weekDragSeg.colSpan}`,
                    }}
                    data-span-start={weekDragSeg.segStart}
                    data-span-end={weekDragSeg.segEnd}
                    data-col-span={weekDragSeg.colSpan}
                    data-continues-before={
                      weekDragSeg.continuesBefore ? "true" : undefined
                    }
                    data-continues-after={
                      weekDragSeg.continuesAfter ? "true" : undefined
                    }
                  >
                    {!weekDragSeg.continuesBefore && (
                      <span className="schedule-drag-preview-label">
                        {`${formatDateRange(dragSelection!.start, dragSelection!.end, lang)} · ${tr("{0} 天", String(weekDragSeg.totalDays))}`}
                      </span>
                    )}
                  </div>
                </div>
              )}
              {weekDropSeg && (
                <div
                  className="schedule-drag-preview-layer"
                  aria-hidden="true"
                >
                  <div
                    className="schedule-drag-preview-bar"
                    data-drop-preview="true"
                    data-tone={weekDropSeg.tone}
                    style={{
                      gridColumn: `${weekDropSeg.startCol + 1} / span ${weekDropSeg.colSpan}`,
                    }}
                    data-span-start={weekDropSeg.segStart}
                    data-span-end={weekDropSeg.segEnd}
                    data-col-span={weekDropSeg.colSpan}
                    data-continues-before={
                      weekDropSeg.continuesBefore ? "true" : undefined
                    }
                    data-continues-after={
                      weekDropSeg.continuesAfter ? "true" : undefined
                    }
                  >
                    {!weekDropSeg.continuesBefore && (
                      <span className="schedule-drag-preview-label">
                        {`${formatDateRange(itemDropPreview!.start, itemDropPreview!.end, lang)} · ${weekDropSeg.title}`}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

const ScheduleNeighborPane = memo(function ScheduleNeighborPane({
  monthIso,
  col,
  row,
  isTarget,
  weekdayHeaders,
  combinedItems,
  mattersByItemId,
  createdGroupsByDate,
  todayIso,
  selectedDate,
  currentClock,
  currentMinutes,
  lang,
  editable,
}: {
  monthIso: string;
  col: number;
  row: number;
  isTarget: boolean;
  weekdayHeaders: readonly string[];
  combinedItems: ScheduleItem[];
  mattersByItemId: Map<string, LinkedMatterItem>;
  createdGroupsByDate: Map<string, CreatedContentGroup[]>;
  todayIso: string;
  selectedDate: string;
  currentClock: string;
  currentMinutes: number;
  lang: "zh-CN" | "en-US";
  editable: boolean;
}) {
  const monthHeading = useMemo(
    () => formatMonthHeading(monthIso, lang),
    [monthIso, lang],
  );
  const monthCells = useMemo(() => monthGridDays(monthIso), [monthIso]);
  const monthWeeks = useMemo(
    () => buildMonthWeekLayouts(monthCells, combinedItems, todayIso),
    [monthCells, combinedItems, todayIso],
  );
  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    if (!combinedItems.length) return map;
    for (const cell of monthCells) {
      const matched = getScheduleItemsForDate(combinedItems, cell.date, todayIso);
      if (matched.length > 0) map.set(cell.date, matched);
    }
    return map;
  }, [combinedItems, monthCells, todayIso]);

  return (
    <div
      className="schedule-pan-neighbor"
      data-pan-col={col}
      data-pan-row={row}
      data-pan-month={monthIso}
      data-pan-target={isTarget ? "true" : undefined}
      aria-hidden="true"
      style={{
        transform: `translate3d(calc(${col * 100}% + ${col} * var(--schedule-pan-gap, ${PAN_PANE_GAP}px)), calc(${row * 100}% + ${row} * var(--schedule-pan-gap, ${PAN_PANE_GAP}px)), 0)`,
      }}
    >
      <div className="schedule-pan-neighbor-scroll">
        <ScheduleMonthGrid
          interactive={false}
          weekdayHeaders={weekdayHeaders}
          monthWeeks={monthWeeks}
          itemsByDate={itemsByDate}
          mattersByItemId={mattersByItemId}
          createdGroupsByDate={createdGroupsByDate}
          todayIso={todayIso}
          selectedDate={selectedDate}
          currentClock={currentClock}
          currentMinutes={currentMinutes}
          lang={lang}
          editable={editable}
          hasToggleMatterCompleted={false}
        />
      </div>
      <span
        className="schedule-pan-badge"
        data-pan-target={isTarget ? "true" : undefined}
      >
        {monthHeading}
      </span>
    </div>
  );
});

export type ScheduleRevealOrigin = {
  rect: AnchorRect;
  radius: number;
  background: string;
};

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
