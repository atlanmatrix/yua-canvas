import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { Repeat } from "../../shared/icons";
import {
  ArrowUpRight,
  Copy,
  Info,
  Plus,
} from "../../shared/icons";
import { t as tr } from "../../shared/i18n";
import type { CanvasToastTone } from "../../shared/CanvasToast";
import {
  addDaysIso,
  buildMonthWeekLayouts,
  diffDaysIso,
  formatDateRange,
  formatMonthDay,
  formatMonthHeading,
  formatReimbursementAmount,
  formatRepeatSummary,
  getReimbursementStatusOnDate,
  getScheduleItemsForDate,
  isRecurringItem,
  isScheduleItemCompleted,
  itemSpanDays,
  monthGridDays,
  occurrenceStartOnDate,
  parseEndMinutes,
  parseStartMinutes,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUSES,
  resolveScheduleItemKind,
  type ReimbursementStatus,
  type ScheduleItem,
  type ScheduleTone,
  type WeekRowLayout,
  type WeekSpanBar,
} from "./scheduleData";
import { ScheduleKindBadge } from "./ScheduleKindBadge";
import {
  CONTENT_GROUP_ICONS,
  type CreatedContentGroup,
  type LinkedMatterItem,
} from "./scheduleWorkspace";
import {
  toAnchorRect,
  type AnchorRect,
} from "./scheduleReveal";

const CELL_CREATED_GROUP_LIMIT = 4;
const SPAN_BAR_HEIGHT = 24;
const SPAN_BAR_GAP = 4;
export const PAN_PANE_GAP = 20;
// Fit-to-screen collapse model for month cells. Components (created content)
// collapse first through these per-group link limits, then into one bar;
// only after that are schedule entries folded behind a "+N" bar.
const COMPONENT_LINK_LIMITS = [CELL_CREATED_GROUP_LIMIT, 2, 1, 0] as const;
const COMPONENT_BAR_LEVEL = COMPONENT_LINK_LIMITS.length;
const SPAN_LAYER_TOP = 31;
const CELL_BOTTOM_PAD = 8;
const COLLAPSED_BAR_RESERVE = 24;
const CELL_STACK_GAP = 4;

export type DetailPopoverState = {
  itemId: string;
  dateIso: string;
  clickedDate?: string;
  rect: AnchorRect;
};

export function reimbursementBgVar(status: ReimbursementStatus): string {
  return `var(--sch-reimb-${status}-bg)`;
}

export function buildReimbursementBarBackground(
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

export type DetailsBubbleState = {
  itemId: string;
  dateIso: string;
  rect: AnchorRect;
};

export type ReorderTargetState = {
  date: string;
  targetItemId: string;
  position: "before" | "after";
};

export function tokenizeDetailsUrls(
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

export async function copyScheduleText(text: string): Promise<boolean> {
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

export function renderScheduleDetailsBody(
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

export function computeSameDayReorderTarget(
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

export type CellContextMenuState = {
  dateIso: string;
  x: number;
  y: number;
};

export type CollapsedEntry = { itemId: string; dateIso: string; clickedDate?: string };

export type CollapsedPayload =
  | { kind: "items"; dateIso: string; entries: CollapsedEntry[] }
  | { kind: "components"; dateIso: string; groupKey?: string };

export type CollapsedPopoverState = CollapsedPayload & { rect: AnchorRect };

export type CellFit = { comp: number; hide: number };

export type GridFitState = {
  sig: object;
  cells: Record<string, CellFit>;
  lanes: Record<string, number>;
};


export type ItemDropPreview = {
  start: string;
  end: string;
  tone: ScheduleTone;
  title: string;
  timeLabel: string;
};


export function formatDisplayTime(time: string): string {
  const trimmed = time.trim();
  if (!trimmed) return "";
  if (/^全天$|^all[\s-]*day$/i.test(trimmed)) return tr("全天");
  return trimmed;
}


export function renderNowLine(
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

export type DayItemsStackContext = {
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

export function handleCardLinkClick(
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

export function renderDayItemsStackView(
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

export function renderWeekSpanBarView(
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

export type ScheduleMonthGridProps = {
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

export function isSameCollapsed(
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
export function useMonthGridFit(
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

export function ScheduleMonthGrid({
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

export const ScheduleNeighborPane = memo(function ScheduleNeighborPane({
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
