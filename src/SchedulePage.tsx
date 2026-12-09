import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ChevronsLeft, ChevronsRight, Clock, Repeat } from "lucide-react";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import { ModalBackdrop } from "./ModalBackdrop";
import {
  ScheduleItemEditor,
  type ScheduleItemDraftInput,
  type ScheduleItemSavePayload,
} from "./ScheduleItemEditor";
import {
  addDaysIso,
  buildMonthWeekLayouts,
  diffDaysIso,
  effectiveItemReminder,
  formatClockTime,
  formatDateRange,
  formatFullDate,
  formatIsoDate,
  formatIsoMonth,
  formatMonthDay,
  formatMonthHeading,
  formatReminderLead,
  formatRepeatSummary,
  getScheduleItemsForDate,
  hasActiveReminderRules,
  isRecurringItem,
  isScheduleItemCompleted,
  itemSpanDays,
  MONTH_WEEKDAYS_EN,
  MONTH_WEEKDAYS_ZH,
  monthGridDays,
  occurrenceStartOnDate,
  occursOnDate,
  parseEndMinutes,
  parseStartMinutes,
  resolveSchedulePanAxis,
  SCHEDULE_TONE_LABELS,
  schedulePanDeltaMonths,
  shiftIsoMonthChecked,
  toggleScheduleItemCompleted,
  visiblePanAxisRange,
  type ScheduleItem,
  type ScheduleState,
  type WeekRowLayout,
  type WeekSpanBar,
} from "./scheduleData";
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
import { easeOutNonlinear } from "./useAnimatedView";
import "./styles/features/schedule.css";

const CELL_CREATED_GROUP_LIMIT = 4;
const SPAN_BAR_HEIGHT = 24;
const SPAN_BAR_GAP = 4;
const PAN_PANE_GAP = 20;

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
  rect: AnchorRect;
};

type ScheduleEditorState = {
  key: string;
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
  detailPopover?: DetailPopoverState | null;
  onTogglePopover?: (itemId: string, dateIso: string, rect: AnchorRect) => void;
  onToggleItemCompleted?: (itemId: string, dateIso: string) => void;
  onOpenEditDraft?: (item: ScheduleItem) => void;
  onBeforeOpenLink?: () => void;
};

function renderDayItemsStackView(
  dateIso: string,
  dayItems: ScheduleItem[],
  variant: "cell" | "modal",
  ctx: DayItemsStackContext,
) {
  const isToday = dateIso === ctx.todayIso;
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
        const spanDays = itemSpanDays(item);
        const occStart = occurrenceStartOnDate(item, dateIso) || item.date;
        const occEnd =
          spanDays > 0 ? addDaysIso(occStart, spanDays) : undefined;
        const isPopoverOpen =
          ctx.interactive &&
          variant === "cell" &&
          ctx.detailPopover?.itemId === item.id &&
          ctx.detailPopover?.dateIso === dateIso;
        const linkedMatter = ctx.mattersByItemId.get(item.id);
        const checkboxDisabled =
          !ctx.editable || (!!linkedMatter && !ctx.hasToggleMatterCompleted);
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
          ctx.onTogglePopover?.(item.id, dateIso, {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          });
        };
        return (
          <div key={item.id} className="schedule-item-entry">
            {insertBefore &&
              renderNowLine(ctx.currentClock, `now-before-${item.id}`)}
            <div
              className={
                variant === "modal"
                  ? "schedule-item schedule-modal-item"
                  : "schedule-item schedule-cell-item"
              }
              data-tone={item.tone || "normal"}
              data-source={linkedMatter ? "matter" : undefined}
              data-matter-card-id={linkedMatter?.cardId}
              data-editable={ctx.editable ? "true" : undefined}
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
                ctx.interactive && (variant === "cell" || ctx.editable)
                  ? "button"
                  : undefined
              }
              tabIndex={
                ctx.interactive && (variant === "cell" || ctx.editable)
                  ? 0
                  : undefined
              }
              onClick={
                ctx.interactive
                  ? (e) => {
                      e.stopPropagation();
                      if (variant === "cell") {
                        openPopoverFromEl(e.currentTarget);
                      } else {
                        ctx.onOpenEditDraft?.(item);
                      }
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
                        if (variant === "cell") {
                          openPopoverFromEl(e.currentTarget);
                        } else if (ctx.editable) {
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
                  {timeLabel && (
                    <span className="schedule-item-time">{timeLabel}</span>
                  )}
                  <div className="schedule-modal-item-main">
                    <div className="schedule-modal-item-title-row">
                      <span className="schedule-item-title">{item.title}</span>
                      {linkedMatter && (
                        <a
                          className="schedule-item-jump-link"
                          href={linkedMatter.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={tr("在新窗口打开事项 {0}", item.title)}
                          title={tr("在新窗口打开")}
                          onPointerDown={() => ctx.onBeforeOpenLink?.()}
                          onClick={(e) => {
                            e.stopPropagation();
                            ctx.onBeforeOpenLink?.();
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </a>
                      )}
                    </div>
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
                  <span className="schedule-item-title">{item.title}</span>
                </>
              )}
              {overlayTopPct !== undefined &&
                renderNowLine(
                  ctx.currentClock,
                  `now-in-${item.id}`,
                  overlayTopPct,
                )}
            </div>
          </div>
        );
      })}
      {isToday && !nowInserted && renderNowLine(ctx.currentClock, "now-end")}
    </>
  );
}

function renderWeekSpanBarView(
  bar: WeekSpanBar,
  ctx: DayItemsStackContext,
) {
  const { item, occStart, occEnd } = bar;
  const linkedMatter = ctx.mattersByItemId.get(item.id);
  const checkboxDisabled =
    !ctx.editable || (!!linkedMatter && !ctx.hasToggleMatterCompleted);
  const completed = isScheduleItemCompleted(item, occStart);
  const recurring = isRecurringItem(item);
  const isPopoverOpen =
    ctx.interactive &&
    ctx.detailPopover?.itemId === item.id &&
    ctx.detailPopover?.dateIso === occStart;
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
      onClick={
        ctx.interactive
          ? (e) => {
              e.stopPropagation();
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
      <span className="schedule-item-title">{item.title}</span>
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
  detailPopover?: DetailPopoverState | null;
  suppressNextClickRef?: RefObject<boolean>;
  onStartCellDrag?: (
    e: ReactPointerEvent<HTMLDivElement>,
    cellDate: string,
  ) => void;
  onSelectDay?: (dateIso: string) => void;
  onOpenDayModal?: (dateIso: string) => void;
  onOpenNewDraft?: (date?: string, endDate?: string) => void;
  onTogglePopover?: (itemId: string, dateIso: string, rect: AnchorRect) => void;
  onToggleItemCompleted?: (itemId: string, dateIso: string) => void;
  onOpenEditDraft?: (item: ScheduleItem) => void;
  onBeforeOpenLink?: () => void;
};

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
  detailPopover,
  suppressNextClickRef,
  onStartCellDrag,
  onSelectDay,
  onOpenDayModal,
  onOpenNewDraft,
  onTogglePopover,
  onToggleItemCompleted,
  onOpenEditDraft,
  onBeforeOpenLink,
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
    detailPopover,
    onTogglePopover,
    onToggleItemCompleted,
    onOpenEditDraft,
    onBeforeOpenLink,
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
        ref={gridRef}
        className="schedule-month-grid"
        role={interactive ? "grid" : undefined}
        aria-label={interactive ? tr("月度日程") : undefined}
      >
        {monthWeeks.map((week) => {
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
          return (
            <div
              key={week.weekStart}
              className="schedule-month-week"
              role={interactive ? "row" : undefined}
              data-week-start={week.weekStart}
            >
              <div className="schedule-month-week-cells">
                {week.days.map((cell, colIdx) => {
                  const isToday = cell.date === todayIso;
                  const isSelected = selectedDate === cell.date;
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
                  ).filter((item) => itemSpanDays(item) === 0);
                  const cellCreatedGroups =
                    createdGroupsByDate.get(cell.date) || [];
                  const reservedLanes = week.colLanes[colIdx] || 0;
                  const spacerHeight =
                    reservedLanes > 0
                      ? reservedLanes * SPAN_BAR_HEIGHT +
                        (reservedLanes - 1) * SPAN_BAR_GAP
                      : 0;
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
                        isToday) && (
                        <div className="schedule-cell-stack">
                          {(singleDayItems.length > 0 || isToday) &&
                            renderDayItemsStackView(
                              cell.date,
                              singleDayItems,
                              "cell",
                              stackCtx,
                            )}
                          {cellCreatedGroups.length > 0 && (
                            <div
                              className="schedule-created-section"
                              aria-label={
                                interactive ? tr("当日创建内容") : undefined
                              }
                              data-has-schedule={
                                singleDayItems.length > 0 ? "true" : undefined
                              }
                            >
                              {cellCreatedGroups.map((group) => {
                                const GroupIcon =
                                  CONTENT_GROUP_ICONS[group.key];
                                const visibleItems = group.items.slice(
                                  0,
                                  CELL_CREATED_GROUP_LIMIT,
                                );
                                const overflow =
                                  group.items.length - visibleItems.length;
                                return (
                                  <div
                                    key={group.key}
                                    className="schedule-created-group"
                                    data-content-group={group.key}
                                  >
                                    <div className="schedule-created-group-head">
                                      <GroupIcon
                                        size={11}
                                        aria-hidden="true"
                                      />
                                      <span>{group.label}</span>
                                      <span className="schedule-created-group-count">
                                        {group.items.length}
                                      </span>
                                    </div>
                                    <div className="schedule-created-group-links">
                                      {visibleItems.map((entry) =>
                                        interactive ? (
                                          <a
                                            key={entry.cardId}
                                            className="schedule-created-link"
                                            href={entry.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            data-card-link-id={entry.cardId}
                                            data-content-group={group.key}
                                            title={
                                              entry.canvasBreadcrumb
                                                ? `${entry.canvasBreadcrumb} / ${entry.label}`
                                                : entry.label
                                            }
                                            onPointerDown={() =>
                                              onBeforeOpenLink?.()
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onBeforeOpenLink?.();
                                            }}
                                            onDoubleClick={(e) =>
                                              e.stopPropagation()
                                            }
                                          >
                                            <span className="schedule-created-link-label">
                                              {entry.label}
                                            </span>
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
                                            <span className="schedule-created-link-label">
                                              {entry.label}
                                            </span>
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
                                            className="schedule-created-more"
                                            onDoubleClick={(e) =>
                                              e.stopPropagation()
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              onOpenDayModal?.(cell.date);
                                            }}
                                          >
                                            +{overflow}
                                          </button>
                                        ) : (
                                          <span className="schedule-created-more">
                                            +{overflow}
                                          </span>
                                        ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {week.bars.length > 0 && (
                <div className="schedule-week-spans">
                  {week.bars.map((bar) => renderWeekSpanBarView(bar, stackCtx))}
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
    () => buildMonthWeekLayouts(monthCells, combinedItems),
    [monthCells, combinedItems],
  );
  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    if (!combinedItems.length) return map;
    for (const cell of monthCells) {
      const matched = getScheduleItemsForDate(combinedItems, cell.date);
      if (matched.length > 0) map.set(cell.date, matched);
    }
    return map;
  }, [combinedItems, monthCells]);

  return (
    <div
      className="schedule-pan-neighbor"
      data-pan-col={col}
      data-pan-row={row}
      data-pan-month={monthIso}
      data-pan-target={isTarget ? "true" : undefined}
      aria-hidden="true"
      style={{
        transform: `translate3d(calc(${col * 100}% + ${col * PAN_PANE_GAP}px), calc(${row * 100}% + ${row * PAN_PANE_GAP}px), 0)`,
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

export function SchedulePage({
  state,
  onChange,
  onClose,
  saveStatus,
  notificationPermission,
  onRequestReminderPermission,
  now: externalNow,
  workspaceRoot,
  onEditMatter,
  onDeleteMatter,
  onToggleMatterCompleted,
  onBeforeOpenLink,
}: {
  state: ScheduleState;
  onChange?: (
    next: ScheduleState,
    options?: { navigationOnly?: boolean },
  ) => void;
  onClose: () => void;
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
  onBeforeOpenLink?: () => void;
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

  // Local navigation overrides when viewing a read-only shared board.
  const [readonlyMonth, setReadonlyMonth] = useState<string | null>(null);
  const [readonlySelected, setReadonlySelected] = useState<string | null>(null);
  const activeMonth = (!editable && readonlyMonth) || state.month || todayMonth;
  const selectedDate =
    (!editable && readonlySelected) || state.selectedDate || todayIso;

  const [detailPopover, setDetailPopover] = useState<DetailPopoverState | null>(
    null,
  );
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState<ScheduleEditorState | null>(
    null,
  );
  const [dragRange, setDragRange] = useState<DragRangeState | null>(null);
  const dragRangeRef = useRef<DragRangeState | null>(null);
  dragRangeRef.current = dragRange;
  const gridRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gridWrapRef = useRef<HTMLDivElement>(null);
  const suppressNextClickRef = useRef(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [panSession, setPanSession] = useState<PanSessionState | null>(null);
  const panGestureRef = useRef<PanGestureState | null>(null);
  const settleRafRef = useRef<number | null>(null);
  const pendingSettleRef = useRef<PendingSettleState | null>(null);
  const stageOffsetRef = useRef<{ x: number; y: number } | null>(null);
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

  const commitNavMonth = (nextMonth: string) => {
    const nav = latestNavRef.current;
    latestNavRef.current = {
      ...nav,
      activeMonth: nextMonth,
      state: { ...nav.state, month: nextMonth },
    };
    if (nav.editable) {
      nav.commit(
        { ...nav.state, month: nextMonth },
        { navigationOnly: true },
      );
    } else {
      setReadonlyMonth(nextMonth);
    }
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
    if (!changed && stageRef.current) {
      stageRef.current.style.transform = "";
    }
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
    if (stageRef.current) {
      stageRef.current.style.transform = "";
    }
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
      if (stageRef.current) {
        stageRef.current.style.transform = "";
      }
      return;
    }
    if (stageRef.current && stageOffsetRef.current) {
      stageRef.current.style.transform = `translate3d(${stageOffsetRef.current.x}px, ${stageOffsetRef.current.y}px, 0)`;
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
    if (dragRangeRef.current?.active) return;
    const viewport = viewportRef.current;
    if (!viewport) return;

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
      if (stageRef.current) {
        stageRef.current.style.transform = "";
      }
      resetScrollAfterCommitRef.current = false;
      setPanSession(null);
    }

    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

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
      const suppressOnce = (ce: MouseEvent) => {
        ce.preventDefault();
        ce.stopPropagation();
      };
      window.addEventListener("contextmenu", suppressOnce, true);
      const rafId = window.requestAnimationFrame(() => {
        window.removeEventListener("contextmenu", suppressOnce, true);
        if (contextSuppressCleanupRef.current === removeSuppress) {
          contextSuppressCleanupRef.current = null;
        }
      });
      const removeSuppress = () => {
        window.cancelAnimationFrame(rafId);
        window.removeEventListener("contextmenu", suppressOnce, true);
      };
      contextSuppressCleanupRef.current = removeSuppress;
    };

    const finishPointerGesture = (cancelled: boolean, instant: boolean) => {
      const cur = panGestureRef.current;
      cleanupListeners();
      if (!cur) return;
      if (!cur.moved) {
        panGestureRef.current = null;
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
        finishPointerGesture(false, false);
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
      finishPointerGesture(false, false);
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

  // Escape closes standalone schedule page when no drag, pan, inner modal/popover, or external dialog is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Escape") return;
      if (
        dragRange?.active ||
        panSession ||
        panGestureRef.current?.moved ||
        detailPopover ||
        dayModalDate ||
        editorDraft
      )
        return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    dragRange?.active,
    panSession,
    detailPopover,
    dayModalDate,
    editorDraft,
    onClose,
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

  const shiftMonth = (deltaCol: number, deltaRow: number) => {
    const deltaMonths = schedulePanDeltaMonths(deltaCol, deltaRow);
    if (deltaMonths === 0) return;
    const pending = pendingSettleRef.current;
    const fromMonth = pending
      ? pending.targetMonth
      : latestNavRef.current.activeMonth;
    const nextMonth = shiftIsoMonthChecked(fromMonth, deltaMonths);
    if (!nextMonth || nextMonth === fromMonth) return;

    if (panGestureRef.current) {
      panCleanupRef.current?.();
      panCleanupRef.current = null;
      panGestureRef.current = null;
    }
    setDetailPopover(null);
    if (settleRafRef.current !== null) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }

    const rect = viewportRef.current?.getBoundingClientRect();
    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!rect || rect.width <= 0 || rect.height <= 0 || reduceMotion) {
      pendingSettleRef.current = null;
      stageOffsetRef.current = null;
      resetScrollAfterCommitRef.current = true;
      if (stageRef.current) {
        stageRef.current.style.transform = "";
      }
      setPanSession(null);
      commitNavMonth(nextMonth);
      return;
    }

    const stepX = rect.width + PAN_PANE_GAP;
    const stepY = rect.height + PAN_PANE_GAP;
    const prevNormX =
      pending && pending.stepX > 0 ? pending.currentX / pending.stepX : 0;
    const prevNormY =
      pending && pending.stepY > 0 ? pending.currentY / pending.stepY : 0;
    const startX =
      (prevNormX + (pending ? pending.targetCol : 0) + deltaCol) * stepX;
    const startY =
      (prevNormY + (pending ? pending.targetRow : 0) + deltaRow) * stepY;

    if (Math.hypot(startX, startY) < 0.5) {
      pendingSettleRef.current = null;
      stageOffsetRef.current = null;
      resetScrollAfterCommitRef.current = true;
      if (stageRef.current) {
        stageRef.current.style.transform = "";
      }
      setPanSession(null);
      commitNavMonth(nextMonth);
      return;
    }

    const [colMin, colMax] = visiblePanAxisRange(startX, stepX);
    const [rowMin, rowMax] = visiblePanAxisRange(startY, stepY);

    const settleState: PendingSettleState = {
      mode: "nav",
      baseMonth: nextMonth,
      targetCol: 0,
      targetRow: 0,
      targetMonth: nextMonth,
      changed: false,
      stepX,
      stepY,
      currentX: startX,
      currentY: startY,
    };
    pendingSettleRef.current = settleState;
    stageOffsetRef.current = { x: startX, y: startY };
    resetScrollAfterCommitRef.current = true;
    commitNavMonth(nextMonth);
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
    });

    const steps = Math.hypot(startX / stepX, startY / stepY);
    const duration = Math.round(280 + Math.min(1.5, steps) * 100);
    let started: number | null = null;

    const step = (ts: number) => {
      if (pendingSettleRef.current !== settleState) return;
      if (started === null) started = ts;
      const elapsed = Math.max(0, ts - started);
      const t = Math.min(1, elapsed / duration);
      const eased = easeOutNonlinear(t);
      const remain = 1 - eased;
      const x = startX * remain;
      const y = startY * remain;
      settleState.currentX = x;
      settleState.currentY = y;
      stageOffsetRef.current = { x, y };
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
      if (t < 1) {
        const [nextColMin, nextColMax] = visiblePanAxisRange(x, stepX);
        const [nextRowMin, nextRowMax] = visiblePanAxisRange(y, stepY);
        setPanSession((prev) => {
          if (
            !prev ||
            prev.baseMonth !== nextMonth ||
            (prev.colMin === nextColMin &&
              prev.colMax === nextColMax &&
              prev.rowMin === nextRowMin &&
              prev.rowMax === nextRowMax)
          ) {
            return prev;
          }
          return {
            ...prev,
            colMin: nextColMin,
            colMax: nextColMax,
            rowMin: nextRowMin,
            rowMax: nextRowMax,
          };
        });
        settleRafRef.current = requestAnimationFrame(step);
      } else {
        finishSettle(nextMonth, false);
      }
    };
    settleRafRef.current = requestAnimationFrame(step);
  };

  const jumpToday = () => {
    cancelActivePan();
    setDetailPopover(null);
    if (gridWrapRef.current) {
      gridWrapRef.current.scrollTop = 0;
      gridWrapRef.current.scrollLeft = 0;
    }
    if (editable) {
      commit(
        {
          ...state,
          month: todayMonth,
          selectedDate: todayIso,
        },
        { navigationOnly: true },
      );
    } else {
      setReadonlyMonth(todayMonth);
      setReadonlySelected(todayIso);
    }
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

  const openNewDraft = (date?: string, endDate?: string) => {
    if (!editable) return;
    setDetailPopover(null);
    setEditorDraft({
      key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      defaultDate: date,
      defaultEndDate: endDate,
    });
  };

  const dateAtPoint = (clientX: number, clientY: number): string | null => {
    const grid = gridRef.current;
    if (!grid) return null;
    if (typeof document.elementsFromPoint === "function") {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const cell = el.closest<HTMLElement>(".schedule-month-cell[data-date]");
        if (cell && grid.contains(cell) && cell.dataset.date) {
          return cell.dataset.date;
        }
      }
    }
    const gridRect = grid.getBoundingClientRect();
    if (
      clientY < gridRect.top ||
      clientY > gridRect.bottom ||
      gridRect.width <= 0
    ) {
      return null;
    }
    const clampedX = Math.max(
      gridRect.left + 1,
      Math.min(gridRect.right - 1, clientX),
    );
    const cells = grid.querySelectorAll<HTMLElement>(
      ".schedule-month-cell[data-date]",
    );
    for (const cell of cells) {
      const r = cell.getBoundingClientRect();
      if (
        clampedX >= r.left &&
        clampedX <= r.right &&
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
    if (panGestureRef.current?.moved || settleRafRef.current !== null) return;
    if (
      (e.target as Element | null)?.closest(
        "button, a, input, textarea, select, .schedule-item",
      )
    )
      return;
    if (detailPopover) setDetailPopover(null);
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

  const openEditDraft = (item: ScheduleItem) => {
    if (!editable) return;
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
        date: item.date,
        endDate: item.endDate,
        time: item.time,
        title: item.title,
        tone: item.tone || "normal",
        repeat: item.repeat || "none",
        repeatWeekdays: item.repeatWeekdays,
        repeatUntil: item.repeatUntil,
        checkable: !!item.checkable,
        reminder: effectiveItemReminder(item, state.reminderRules),
      },
    });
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

  const deleteItemById = (itemId: string) => {
    if (!editable) return;
    const linkedMatter = workspaceEntries.mattersByItemId.get(itemId);
    if (linkedMatter) {
      onDeleteMatter?.(linkedMatter.cardId, linkedMatter.path);
      setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
      return;
    }
    commit({
      ...state,
      items: state.items.filter((i) => i.id !== itemId),
    });
    setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
    if (editorDraft?.initial?.id === itemId) {
      setEditorDraft(null);
    }
  };

  const saveDraft = async (payload: ScheduleItemSavePayload) => {
    const existing = payload.id
      ? state.items.find((i) => i.id === payload.id)
      : undefined;
    const entry: ScheduleItem = {
      id: payload.id || makeItemId(),
      date: payload.date,
      time: payload.time,
      title: payload.title,
      tone: payload.tone,
      reminder: payload.reminder,
    };
    if (payload.endDate && payload.endDate > payload.date) {
      entry.endDate = payload.endDate;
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
      completedDates = completedDates.filter((d) => occursOnDate(entry, d));
      if (completedDates.length > 0) {
        entry.completedDates = completedDates;
      }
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
    if (dayModalDate && !occursOnDate(entry, dayModalDate)) {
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
    () => buildMonthWeekLayouts(monthCells, combinedItems),
    [monthCells, combinedItems],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    if (!combinedItems.length) return map;
    const dates = new Set<string>(monthCells.map((cell) => cell.date));
    if (selectedDate) dates.add(selectedDate);
    for (const dateIso of dates) {
      const matched = getScheduleItemsForDate(combinedItems, dateIso);
      if (matched.length > 0) map.set(dateIso, matched);
    }
    return map;
  }, [combinedItems, monthCells, selectedDate]);

  const neighborPanes = useMemo(() => {
    if (!panSession) return [];
    const panes: {
      col: number;
      row: number;
      monthIso: string;
      isTarget: boolean;
    }[] = [];
    for (let col = panSession.colMin; col <= panSession.colMax; col++) {
      for (let row = panSession.rowMin; row <= panSession.rowMax; row++) {
        if (col === 0 && row === 0) continue;
        const monthIso = shiftIsoMonthChecked(
          panSession.baseMonth,
          schedulePanDeltaMonths(col, row),
        );
        if (!monthIso) continue;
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
  ) => {
    setDetailPopover((prev) =>
      prev && prev.itemId === itemId && prev.dateIso === dateIso
        ? null
        : { itemId, dateIso, rect },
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
    onTogglePopover: toggleDetailPopover,
    onToggleItemCompleted: toggleItemCompleted,
    onOpenEditDraft: openEditDraft,
    onBeforeOpenLink,
  };

  const weekdayHeaders =
    lang === "en-US" ? MONTH_WEEKDAYS_EN : MONTH_WEEKDAYS_ZH;

  const dayModalItems = useMemo(
    () =>
      dayModalDate ? getScheduleItemsForDate(combinedItems, dayModalDate) : [],
    [dayModalDate, combinedItems],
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

  const activePopoverItem = detailPopover
    ? combinedItems.find((i) => i.id === detailPopover.itemId)
    : undefined;

  const portals =
    typeof document !== "undefined" ? (
      <>
        {detailPopover &&
          activePopoverItem &&
          (() => {
            const item = activePopoverItem;
            const linkedMatter = workspaceEntries.mattersByItemId.get(item.id);
            const checkboxDisabled =
              !editable || (!!linkedMatter && !onToggleMatterCompleted);
            const dateIso = detailPopover.dateIso;
            const spanDays = itemSpanDays(item);
            const occStart = occurrenceStartOnDate(item, dateIso) || item.date;
            const occEnd =
              spanDays > 0 ? addDaysIso(occStart, spanDays) : undefined;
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
                      className="schedule-popover-tone"
                      data-tone={item.tone || "normal"}
                    >
                      {tr(SCHEDULE_TONE_LABELS[item.tone || "normal"])}
                    </span>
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

                <div className="schedule-popover-meta">
                  <div className="schedule-popover-meta-row">
                    <CalendarDays size={13} aria-hidden="true" />
                    <span>{formatDateRange(occStart, occEnd, lang)}</span>
                  </div>
                  <div className="schedule-popover-meta-row">
                    <Clock size={13} aria-hidden="true" />
                    <span>
                      {formatDisplayTime(item.time) || tr("未指定时间")}
                    </span>
                  </div>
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
                        target="_blank"
                        rel="noopener noreferrer"
                        onPointerDown={() => onBeforeOpenLink?.()}
                        onClick={() => onBeforeOpenLink?.()}
                      >
                        <ArrowUpRight size={13} aria-hidden="true" />
                        {tr("在新窗口查看")}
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
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      data-card-link-id={entry.cardId}
                                      data-content-group={group.key}
                                      onPointerDown={() => onBeforeOpenLink?.()}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onBeforeOpenLink?.();
                                      }}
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
            initial={editorDraft.initial}
            defaultDate={editorDraft.defaultDate}
            defaultEndDate={editorDraft.defaultEndDate}
            now={now}
            onSave={saveDraft}
            onDelete={
              editorDraft.initial?.id ? deleteDraftItem : undefined
            }
            onClose={closeDraft}
          />
        )}
      </>
    ) : null;

  return (
    <>
      <section
        className="schedule-page"
        aria-label={tr("日程")}
        data-save-state={saveStatus}
        data-dragging-range={dragSelection ? "true" : undefined}
        data-panning={panSession?.phase === "dragging" ? "true" : undefined}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <header className="schedule-header schedule-page-header">
          <div className="schedule-header-left">
            <button
              type="button"
              className="schedule-back-btn"
              aria-label={tr("返回画布")}
              onClick={onClose}
            >
              <ArrowLeft size={16} />
              <span>{tr("返回画布")}</span>
            </button>
            <div className="schedule-title-wrap">
              <CalendarDays size={17} aria-hidden="true" />
              <h1>{tr("日程")}</h1>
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
                onClick={() => shiftMonth(-1, 0)}
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                aria-label={tr("上个月")}
                title={tr("上个月")}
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
                onClick={() => shiftMonth(0, 1)}
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                aria-label={tr("下一年")}
                title={tr("下一年")}
                onClick={() => shiftMonth(1, 0)}
              >
                <ChevronsRight size={14} />
              </button>
            </div>
            {displayedMonth !== todayMonth && (
              <button
                type="button"
                className="schedule-return-today-btn"
                onClick={jumpToday}
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>{tr("回到当前月份")}</span>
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
          </div>
        </header>

        <div
          ref={viewportRef}
          className="schedule-pan-viewport"
          data-pan-phase={panSession?.phase}
          data-pan-target-month={panSession?.targetMonth}
          onPointerDown={handleViewportPointerDown}
          onContextMenu={(e) => e.preventDefault()}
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
                detailPopover={detailPopover}
                suppressNextClickRef={suppressNextClickRef}
                onStartCellDrag={startCellDrag}
                onSelectDay={selectDay}
                onOpenDayModal={(dateIso) => setDayModalDate(dateIso)}
                onOpenNewDraft={openNewDraft}
                onTogglePopover={toggleDetailPopover}
                onToggleItemCompleted={toggleItemCompleted}
                onOpenEditDraft={openEditDraft}
                onBeforeOpenLink={onBeforeOpenLink}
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
      </section>
      {portals}
    </>
  );
}
