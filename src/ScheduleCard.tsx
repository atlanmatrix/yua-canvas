import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Repeat } from "lucide-react";
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Pencil,
  Plus,
  Trash2,
  X,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import { DatePickerField, TimeRangePickerField } from "./DateTimePickers";
import { ModalBackdrop } from "./ModalBackdrop";
import { SelectField } from "./SelectField";
import {
  addDaysIso,
  formatClockTime,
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
  isValidIsoDate,
  MONDAY_FIRST_WEEKDAY_INDICES,
  MONTH_WEEKDAYS_EN,
  MONTH_WEEKDAYS_ZH,
  monthDaysOffset,
  monthGridDays,
  normalizeAdvanceValue,
  normalizeRepeatWeekdays,
  occursOnDate,
  parseEndMinutes,
  parseScheduleState,
  parseStartMinutes,
  SCHEDULE_REMINDER_UNIT_LABELS,
  SCHEDULE_REMINDER_UNITS,
  SCHEDULE_REPEAT_LABELS,
  SCHEDULE_REPEAT_MODES,
  SCHEDULE_TONES,
  SCHEDULE_TONE_LABELS,
  shiftIsoMonth,
  toggleScheduleItemCompleted,
  WEEKDAY_NAMES_EN,
  WEEKDAY_NAMES_ZH,
  weekdayIndexIso,
  type ScheduleItem,
  type ScheduleReminderRules,
  type ScheduleReminderUnit,
  type ScheduleRepeat,
  type ScheduleState,
  type ScheduleTone,
} from "./scheduleData";
import { importScheduleFromExcel } from "./scheduleExcel";
import {
  getNotificationPermission,
  type ReminderPermission,
} from "./scheduleReminders";
import type { Card } from "./storage";
import "./styles/features/schedule.css";

type ItemDraft = {
  id?: string;
  date: string;
  time: string;
  title: string;
  tone: ScheduleTone;
  repeat: ScheduleRepeat;
  repeatWeekdays: number[];
  repeatUntil: string;
  checkable: boolean;
  reminderRules: ScheduleReminderRules;
};

function makeItemId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `sch-${crypto.randomUUID().slice(0, 8)}`
    : `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ScheduleCard({
  card,
  onChange,
  onTitleChange,
  onMeasureHeight,
  notificationPermission,
  onRequestReminderPermission,
  now: externalNow,
}: {
  card: Card;
  onChange?: (text: string) => void;
  onTitleChange?: (title: string) => void;
  onMeasureHeight?: (height: number) => void;
  notificationPermission?: ReminderPermission;
  onRequestReminderPermission?: () => Promise<ReminderPermission>;
  now?: Date;
}) {
  usePreferences();
  const lang = locale();
  const editable = !!onChange;
  const isLarge =
    card.displayMode === "large" ||
    (card.displayMode === "custom" && card.customSize?.base === "large");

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

  const state = useMemo(
    () => parseScheduleState(card.text, now),
    [card.text, now],
  );
  const todayIso = formatIsoDate(now);
  const todayMonth = formatIsoMonth(now);
  const currentClock = formatClockTime(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  // Local navigation overrides when viewing a read-only shared/3D board.
  const [readonlyMonth, setReadonlyMonth] = useState<string | null>(null);
  const [readonlySelected, setReadonlySelected] = useState<string | null>(null);
  const activeMonth = (!editable && readonlyMonth) || state.month || todayMonth;
  const selectedDate =
    (!editable && readonlySelected) || state.selectedDate || todayIso;

  const [rulesOpen, setRulesOpen] = useState(false);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(
    {},
  );
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const largeRootRef = useRef<HTMLElement>(null);
  const measureCallbackRef = useRef(onMeasureHeight);
  measureCallbackRef.current = onMeasureHeight;

  const permission = notificationPermission ?? getNotificationPermission();
  const rulesEnabled = hasActiveReminderRules(state.reminderRules);
  const permissionMissing =
    rulesEnabled && state.items.length > 0 && permission !== "granted";

  const isDefaultTitle =
    !card.title ||
    card.title === "日历" ||
    card.title === "Calendar" ||
    card.title === "日程" ||
    card.title === "Schedule";
  const displayTitle = isDefaultTitle ? tr("日历") : card.title;

  const commit = (next: ScheduleState) => {
    onChange?.(JSON.stringify(next));
  };

  const shiftMonth = (deltaMonths: number) => {
    const nextMonth = shiftIsoMonth(activeMonth, deltaMonths);
    if (editable) {
      commit({ ...state, month: nextMonth });
    } else {
      setReadonlyMonth(nextMonth);
    }
  };

  const jumpToday = () => {
    if (editable) {
      commit({
        ...state,
        month: todayMonth,
        selectedDate: todayIso,
      });
    } else {
      setReadonlyMonth(todayMonth);
      setReadonlySelected(todayIso);
    }
  };

  const selectDay = (dateIso: string) => {
    const nextMonth = dateIso.slice(0, 7);
    if (editable) {
      if (state.selectedDate === dateIso && state.month === nextMonth) return;
      commit({ ...state, month: nextMonth, selectedDate: dateIso });
    } else {
      setReadonlySelected(dateIso);
      setReadonlyMonth(nextMonth);
    }
  };

  const updateReminderRules = async (patch: Partial<ScheduleReminderRules>) => {
    const nextRules: ScheduleReminderRules = {
      ...state.reminderRules,
      ...patch,
      advanceValue: normalizeAdvanceValue(
        patch.advanceValue ?? state.reminderRules.advanceValue,
      ),
    };
    commit({ ...state, reminderRules: nextRules });
    if (hasActiveReminderRules(nextRules) && onRequestReminderPermission) {
      await onRequestReminderPermission();
    }
  };

  const openNewDraft = (date?: string) => {
    if (!editable) return;
    const initialDate = date || selectedDate || todayIso;
    setNotice(null);
    setDraftError(null);
    setDraft({
      date: initialDate,
      time: "",
      title: "",
      tone: "normal",
      repeat: "none",
      repeatWeekdays: [weekdayIndexIso(initialDate)],
      repeatUntil: "",
      checkable: false,
      reminderRules: { ...state.reminderRules },
    });
  };

  const openEditDraft = (item: ScheduleItem) => {
    if (!editable) return;
    setNotice(null);
    setDraftError(null);
    setDraft({
      id: item.id,
      date: item.date,
      time: item.time,
      title: item.title,
      tone: item.tone || "normal",
      repeat: item.repeat || "none",
      repeatWeekdays: item.repeatWeekdays?.length
        ? [...item.repeatWeekdays]
        : [weekdayIndexIso(item.date)],
      repeatUntil: item.repeatUntil || "",
      checkable: !!item.checkable,
      reminderRules: { ...state.reminderRules },
    });
  };

  const toggleItemCompleted = (itemId: string, dateIso: string) => {
    if (!editable) return;
    const nextItems = state.items.map((item) =>
      item.id === itemId ? toggleScheduleItemCompleted(item, dateIso) : item,
    );
    commit({ ...state, items: nextItems });
  };

  const saveDraft = async () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) {
      setDraftError(tr("请输入日程内容"));
      return;
    }
    const repeat = draft.repeat !== "none" ? draft.repeat : undefined;
    const untilTrimmed = draft.repeatUntil.trim();
    if (repeat && untilTrimmed) {
      if (!isValidIsoDate(untilTrimmed) || untilTrimmed < draft.date) {
        setDraftError(tr("结束日期不能早于开始日期"));
        return;
      }
    }
    const time = draft.time.trim();
    const existing = draft.id
      ? state.items.find((i) => i.id === draft.id)
      : undefined;
    const entry: ScheduleItem = {
      id: draft.id || makeItemId(),
      date: draft.date,
      time,
      title,
      tone: draft.tone,
    };
    if (repeat) {
      entry.repeat = repeat;
      if (repeat === "weekly") {
        const normalized = normalizeRepeatWeekdays(draft.repeatWeekdays);
        const defaultDow = weekdayIndexIso(draft.date);
        if (
          normalized &&
          (normalized.length > 1 || normalized[0] !== defaultDow)
        ) {
          entry.repeatWeekdays = normalized;
        }
      }
      if (untilTrimmed) {
        entry.repeatUntil = untilTrimmed;
      }
    }
    if (draft.checkable) {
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
    const nextRules = draft.reminderRules;
    const shouldFocusEntryDate = !existing || existing.date !== entry.date;
    const nextState: ScheduleState = {
      ...state,
      month: shouldFocusEntryDate ? entry.date.slice(0, 7) : state.month,
      selectedDate: shouldFocusEntryDate ? entry.date : state.selectedDate,
      items: nextItems,
      reminderRules: nextRules,
    };
    commit(nextState);
    if (dayModalDate && !occursOnDate(entry, dayModalDate)) {
      setDayModalDate(entry.date);
    }
    setDraft(null);
    setDraftError(null);
    setNotice(null);
    const entryStart = parseStartMinutes(entry.time);
    const hasUpcomingOccurrence =
      entry.date >= todayIso ||
      (isRecurringItem(entry) &&
        (!entry.repeatUntil || entry.repeatUntil >= todayIso));
    const shouldRequestPermission =
      hasActiveReminderRules(nextRules) ||
      (permission === "default" &&
        hasUpcomingOccurrence &&
        entryStart !== undefined &&
        entryStart >= 0);
    if (shouldRequestPermission && onRequestReminderPermission) {
      await onRequestReminderPermission();
    }
  };

  const deleteDraftItem = () => {
    if (!draft?.id) return;
    commit({
      ...state,
      items: state.items.filter((i) => i.id !== draft.id),
    });
    setDraft(null);
    setDraftError(null);
  };

  const handleExcelImport = async (file: File) => {
    setImporting(true);
    setNotice(null);
    try {
      const imported = await importScheduleFromExcel(file, now);
      const nextState: ScheduleState = {
        ...state,
        month: imported.month,
        baseDate: imported.baseDate,
        selectedDate: imported.focusDate,
        items: imported.items,
      };
      commit(nextState);
      const cleanName = file.name.replace(/\.xlsx$/i, "").trim();
      if (cleanName && onTitleChange && isDefaultTitle) {
        onTitleChange(cleanName);
      }
      setNotice({
        kind: "info",
        text: tr("已导入 {0} 条日程", String(imported.items.length)),
      });
      if (
        hasActiveReminderRules(nextState.reminderRules) &&
        onRequestReminderPermission
      ) {
        await onRequestReminderPermission();
      }
    } catch (err) {
      setNotice({
        kind: "error",
        text: tr(
          err instanceof Error && /[\u3400-\u9fff]/.test(err.message)
            ? err.message
            : "无法读取 Excel 日程文件",
        ),
      });
    } finally {
      setImporting(false);
    }
  };

  const monthHeading = useMemo(
    () => formatMonthHeading(activeMonth, lang),
    [activeMonth, lang],
  );
  const monthCells = useMemo(() => monthGridDays(activeMonth), [activeMonth]);
  const { offset: mediumOffset, days: mediumDays } = useMemo(
    () => monthDaysOffset(activeMonth),
    [activeMonth],
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    if (!state.items.length) return map;
    const dates = new Set<string>(monthCells.map((cell) => cell.date));
    if (selectedDate) dates.add(selectedDate);
    for (const dateIso of dates) {
      const matched = getScheduleItemsForDate(state.items, dateIso);
      if (matched.length > 0) map.set(dateIso, matched);
    }
    return map;
  }, [state.items, monthCells, selectedDate]);

  const ruleSummary = rulesEnabled
    ? formatReminderLead(state.reminderRules, lang)
    : "";

  const toggleExpanded = (key: string) => {
    setExpandedItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useLayoutEffect(() => {
    if (!isLarge || !measureCallbackRef.current) return;
    const root = largeRootRef.current;
    if (!root) return;
    const measure = () => {
      const header = root.querySelector<HTMLElement>(".schedule-header");
      const rulePanel = root.querySelector<HTMLElement>(".schedule-rule-panel");
      const noticeEl = root.querySelector<HTMLElement>(".schedule-notice");
      const weekdays = root.querySelector<HTMLElement>(
        ".schedule-month-weekdays",
      );
      const grid = root.querySelector<HTMLElement>(".schedule-month-grid");
      if (!grid) return;
      const cells = Array.from(
        grid.querySelectorAll<HTMLElement>(":scope > .schedule-month-cell"),
      );
      const weeks = Math.ceil(cells.length / 7);
      let gridHeight = 0;
      for (let w = 0; w < weeks; w++) {
        let rowHeight = 106;
        for (let d = 0; d < 7; d++) {
          const cell = cells[w * 7 + d];
          if (!cell) continue;
          const head = cell.querySelector<HTMLElement>(
            ":scope > .schedule-month-cell-head",
          );
          const stack = cell.querySelector<HTMLElement>(
            ":scope > .schedule-cell-stack",
          );
          const style = getComputedStyle(cell);
          const padTop = parseFloat(style.paddingTop) || 0;
          const padBottom = parseFloat(style.paddingBottom) || 0;
          const gap = parseFloat(style.rowGap || style.gap) || 0;
          const borderBottom = parseFloat(style.borderBottomWidth) || 0;
          const contentH =
            padTop +
            padBottom +
            borderBottom +
            (head?.offsetHeight || 0) +
            (stack ? gap + stack.offsetHeight : 0);
          if (contentH > rowHeight) rowHeight = contentH;
        }
        gridHeight += rowHeight;
      }
      const total =
        (header?.offsetHeight || 0) +
        (rulePanel?.offsetHeight || 0) +
        (noticeEl?.offsetHeight || 0) +
        (weekdays?.offsetHeight || 0) +
        gridHeight +
        2;
      const measured = Math.max(680, Math.ceil(total));
      measureCallbackRef.current?.(measured);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [
    isLarge,
    activeMonth,
    state.items,
    rulesOpen,
    notice,
    expandedItems,
    todayIso,
    currentMinutes,
  ]);

  const closeDraft = () => {
    setDraft(null);
    setDraftError(null);
  };

  const renderNowLine = (
    key = "now-indicator",
    overlayTopPct?: number,
  ) => (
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

  const renderDayItemsStack = (
    dateIso: string,
    dayItems: ScheduleItem[],
    variant: "cell" | "modal",
  ) => {
    const isToday = dateIso === todayIso;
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
            currentMinutes >= start &&
            currentMinutes < effectiveEnd;
          let overlayTopPct: number | undefined;
          if (inProgress && start !== undefined && effectiveEnd !== undefined) {
            const ratio = (currentMinutes - start) / (effectiveEnd - start);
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
                  ? currentMinutes <= start
                  : currentMinutes < start)));
          if (insertBefore) nowInserted = true;
          const timeLabel =
            item.time ||
            (variant === "modal"
              ? item.tone === "note"
                ? tr("备注")
                : tr("未指定时间")
              : "");
          const completed = isScheduleItemCompleted(item, dateIso);
          const recurring = isRecurringItem(item);
          const repeatLabel = recurring ? formatRepeatSummary(item, lang) : "";
          const repeatTitle = repeatLabel
            ? item.repeatUntil
              ? `${repeatLabel} · ${tr("至 {0}", item.repeatUntil)}`
              : repeatLabel
            : undefined;
          const expandKey = `${dateIso}:${item.id}`;
          const expanded = variant === "modal" || !!expandedItems[expandKey];
          const checkEl = item.checkable ? (
            <input
              type="checkbox"
              className="schedule-item-check"
              checked={completed}
              disabled={!editable}
              aria-label={tr("完成日程 {0}", item.title)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onChange={() => toggleItemCompleted(item.id, dateIso)}
            />
          ) : null;
          return (
            <div key={item.id} className="schedule-item-entry">
              {insertBefore && renderNowLine(`now-before-${item.id}`)}
              <div
                className={
                  variant === "modal"
                    ? "schedule-item schedule-modal-item"
                    : "schedule-item"
                }
                data-tone={item.tone || "normal"}
                data-editable={editable ? "true" : undefined}
                data-in-progress={inProgress ? "true" : undefined}
                data-checkable={item.checkable ? "true" : undefined}
                data-completed={completed ? "true" : undefined}
                data-recurring={recurring ? "true" : undefined}
                data-expanded={
                  variant === "cell"
                    ? expanded
                      ? "true"
                      : "false"
                    : undefined
                }
                aria-expanded={variant === "cell" ? expanded : undefined}
                role={variant === "cell" || editable ? "button" : undefined}
                tabIndex={variant === "cell" || editable ? 0 : undefined}
                onPointerDown={(e) => {
                  if (e.button === 0) e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (variant === "cell") {
                    toggleExpanded(expandKey);
                  } else {
                    openEditDraft(item);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (editable) openEditDraft(item);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    if (variant === "cell") {
                      toggleExpanded(expandKey);
                    } else if (editable) {
                      openEditDraft(item);
                    }
                  }
                }}
              >
                {variant === "modal" ? (
                  <>
                    {checkEl}
                    {timeLabel && (
                      <span className="schedule-item-time">{timeLabel}</span>
                    )}
                    <div className="schedule-modal-item-main">
                      <span className="schedule-item-title">{item.title}</span>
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
                  </>
                ) : !expanded ? (
                  <>
                    {checkEl}
                    <div className="schedule-item-row">
                      <span className="schedule-item-title">{item.title}</span>
                      {timeLabel && (
                        <span className="schedule-item-time">{timeLabel}</span>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {checkEl}
                    <div className="schedule-item-body">
                      <div className="schedule-item-meta">
                        {timeLabel && (
                          <span className="schedule-item-time">
                            {timeLabel}
                          </span>
                        )}
                        {recurring && (
                          <span
                            className="schedule-item-repeat"
                            title={repeatTitle}
                            aria-label={repeatTitle}
                          >
                            <Repeat size={10} aria-hidden="true" />
                            <span>{repeatLabel}</span>
                          </span>
                        )}
                        {editable && (
                          <button
                            type="button"
                            className="schedule-item-edit-btn"
                            aria-label={tr("编辑日程")}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDraft(item);
                            }}
                          >
                            <Pencil size={10} aria-hidden="true" />
                            <span>{tr("编辑")}</span>
                          </button>
                        )}
                      </div>
                      <span className="schedule-item-title">{item.title}</span>
                    </div>
                  </>
                )}
                {overlayTopPct !== undefined &&
                  renderNowLine(`now-in-${item.id}`, overlayTopPct)}
              </div>
            </div>
          );
        })}
        {isToday && !nowInserted && renderNowLine("now-end")}
      </>
    );
  };

  const weekdayHeaders =
    lang === "en-US" ? MONTH_WEEKDAYS_EN : MONTH_WEEKDAYS_ZH;

  const dayModalItems = useMemo(
    () => (dayModalDate ? getScheduleItemsForDate(state.items, dayModalDate) : []),
    [dayModalDate, state.items],
  );

  const weekdayLabels = lang === "en-US" ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_ZH;

  const portals =
    typeof document !== "undefined" ? (
      <>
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
                  {dayModalItems.length === 0 ? (
                    <>
                      {dayModalDate === todayIso &&
                        renderNowLine("now-modal-empty")}
                      <p className="schedule-day-empty">{tr("当日暂无日程")}</p>
                    </>
                  ) : (
                    renderDayItemsStack(dayModalDate, dayModalItems, "modal")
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

        {editable &&
          draft &&
          createPortal(
            <ModalBackdrop
              onClick={(e) => {
                if (e.target === e.currentTarget) closeDraft();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  closeDraft();
                }
              }}
            >
              <form
                className="modal schedule-editor-form"
                role="form"
                aria-label={tr(draft.id ? "编辑日程" : "新建日程")}
                onPointerDown={(e) => e.stopPropagation()}
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveDraft();
                }}
              >
                <div className="modal-heading schedule-editor-head">
                  <h2>{tr(draft.id ? "编辑日程" : "新建日程")}</h2>
                  <button
                    type="button"
                    aria-label={tr("关闭")}
                    onClick={closeDraft}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="schedule-editor-row">
                  <DatePickerField
                    label={tr(draft.repeat === "none" ? "日期" : "开始日期")}
                    ariaLabel={tr("日程日期")}
                    compact
                    required
                    placement="popover"
                    value={draft.date}
                    onChange={(date) => {
                      setDraftError(null);
                      const oldDow = weekdayIndexIso(draft.date);
                      const newDow = weekdayIndexIso(date);
                      const nextWeekdays =
                        draft.repeatWeekdays.length === 1 &&
                        draft.repeatWeekdays[0] === oldDow
                          ? [newDow]
                          : draft.repeatWeekdays;
                      setDraft({ ...draft, date, repeatWeekdays: nextWeekdays });
                    }}
                  />
                  <SelectField
                    label={tr("样式")}
                    ariaLabel={tr("日程样式")}
                    compact
                    placement="popover"
                    value={draft.tone}
                    options={SCHEDULE_TONES.map((tone) => ({
                      value: tone,
                      label: tr(SCHEDULE_TONE_LABELS[tone]),
                    }))}
                    onChange={(tone) =>
                      setDraft({
                        ...draft,
                        tone: tone as ScheduleTone,
                      })
                    }
                  />
                </div>
                <div className="schedule-editor-row">
                  <TimeRangePickerField
                    label={tr("时间段")}
                    ariaLabel={tr("时间段")}
                    compact
                    placement="popover"
                    value={draft.time}
                    onChange={(time) => setDraft({ ...draft, time })}
                  />
                  <SelectField
                    label={tr("频率")}
                    ariaLabel={tr("重复频率")}
                    compact
                    placement="popover"
                    value={draft.repeat}
                    options={SCHEDULE_REPEAT_MODES.map((mode) => ({
                      value: mode,
                      label: tr(SCHEDULE_REPEAT_LABELS[mode]),
                    }))}
                    onChange={(value) => {
                      setDraftError(null);
                      const nextRepeat = value as ScheduleRepeat;
                      setDraft({
                        ...draft,
                        repeat: nextRepeat,
                        repeatWeekdays:
                          nextRepeat === "weekly" &&
                          draft.repeatWeekdays.length === 0
                            ? [weekdayIndexIso(draft.date)]
                            : draft.repeatWeekdays,
                      });
                    }}
                  />
                </div>
                {draft.repeat !== "none" && (
                  <div className="schedule-editor-repeat-box">
                    {draft.repeat === "weekly" && (
                      <div
                        className="schedule-weekday-picker"
                        role="group"
                        aria-label={tr("重复星期")}
                      >
                        <span className="schedule-weekday-picker-label">
                          {tr("重复日")}
                        </span>
                        <div className="schedule-weekday-pills">
                          {MONDAY_FIRST_WEEKDAY_INDICES.map((dow) => {
                            const active = draft.repeatWeekdays.includes(dow);
                            return (
                              <button
                                key={dow}
                                type="button"
                                className="schedule-weekday-pill"
                                aria-pressed={active}
                                data-active={active ? "true" : undefined}
                                onClick={() => {
                                  setDraftError(null);
                                  const has = draft.repeatWeekdays.includes(dow);
                                  if (has && draft.repeatWeekdays.length === 1)
                                    return;
                                  const next = has
                                    ? draft.repeatWeekdays.filter(
                                        (d) => d !== dow,
                                      )
                                    : [...draft.repeatWeekdays, dow];
                                  setDraft({
                                    ...draft,
                                    repeatWeekdays: normalizeRepeatWeekdays(
                                      next,
                                    ) || [dow],
                                  });
                                }}
                              >
                                {weekdayLabels[dow]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <DatePickerField
                      label={tr("结束日期")}
                      ariaLabel={tr("重复结束日期")}
                      compact
                      allowEmpty
                      placeholder={tr("不限（持续重复）")}
                      placement="popover"
                      value={draft.repeatUntil}
                      onChange={(repeatUntil) => {
                        setDraftError(null);
                        setDraft({ ...draft, repeatUntil });
                      }}
                    />
                  </div>
                )}
                <label>
                  {tr("日程内容")}
                  <textarea
                    aria-label={tr("日程内容")}
                    required
                    autoFocus
                    maxLength={2000}
                    placeholder={tr("输入日程事项")}
                    value={draft.title}
                    onChange={(e) => {
                      setDraftError(null);
                      setDraft({ ...draft, title: e.target.value });
                    }}
                  />
                </label>
                <div className="schedule-editor-option">
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.checkable}
                      onChange={(e) =>
                        setDraft({ ...draft, checkable: e.target.checked })
                      }
                    />
                    {tr("允许勾选完成")}
                  </label>
                </div>
                <div className="schedule-editor-rules">
                  <span>{tr("提醒策略")}</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.reminderRules.enabled}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminderRules: {
                            ...draft.reminderRules,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    {tr("开启提醒")}
                  </label>
                  <div
                    className="schedule-rule-advance"
                    data-disabled={!draft.reminderRules.enabled ? "true" : undefined}
                    inert={!draft.reminderRules.enabled}
                  >
                    <span>{tr("提前")}</span>
                    <input
                      type="number"
                      className="schedule-rule-value"
                      min={1}
                      max={999}
                      step={1}
                      aria-label={tr("提前提醒数值")}
                      value={draft.reminderRules.advanceValue}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminderRules: {
                            ...draft.reminderRules,
                            advanceValue: normalizeAdvanceValue(e.target.value),
                          },
                        })
                      }
                    />
                    <SelectField
                      ariaLabel={tr("提前提醒单位")}
                      hideLabel
                      compact
                      placement="popover"
                      className="schedule-rule-unit-select"
                      value={draft.reminderRules.advanceUnit}
                      options={SCHEDULE_REMINDER_UNITS.map((unit) => ({
                        value: unit,
                        label: tr(SCHEDULE_REMINDER_UNIT_LABELS[unit]),
                      }))}
                      onChange={(unit) =>
                        setDraft({
                          ...draft,
                          reminderRules: {
                            ...draft.reminderRules,
                            advanceUnit: unit as ScheduleReminderUnit,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                {draftError && (
                  <p className="schedule-editor-error" role="alert">
                    {draftError}
                  </p>
                )}
                <div className="schedule-editor-actions">
                  {draft.id && (
                    <button
                      type="button"
                      className="schedule-danger-btn"
                      onClick={deleteDraftItem}
                    >
                      <Trash2 size={13} />
                      {tr("删除日程")}
                    </button>
                  )}
                  <button type="button" onClick={closeDraft}>
                    {tr("取消")}
                  </button>
                  <button type="submit" className="schedule-primary">
                    {tr("保存日程")}
                  </button>
                </div>
              </form>
            </ModalBackdrop>,
            document.body,
          )}
      </>
    ) : null;

  if (!isLarge) {
    const selectedDayItems = itemsByDate.get(selectedDate) || [];
    return (
      <>
        <section
          className="tool-component tool-calendar schedule-card schedule-card-medium"
          aria-label={displayTitle}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <header className="tool-heading">
            <CalendarDays size={17} />
            <strong title={displayTitle}>{displayTitle}</strong>
            {rulesEnabled && (
              <span
                className="calendar-reminder-badge"
                data-permission-missing={permissionMissing ? "true" : undefined}
                title={
                  permissionMissing
                    ? tr("未开启提醒权限，已在顶部 Pin 提示")
                    : tr("提醒：{0}", ruleSummary)
                }
              >
                {permissionMissing ? <BellOff size={13} /> : <Bell size={13} />}
              </span>
            )}
          </header>
          <div
            className="tool-body"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onWheel={(e) => {
              if (
                !e.ctrlKey &&
                !e.metaKey &&
                e.currentTarget.scrollHeight > e.currentTarget.clientHeight
              )
                e.stopPropagation();
            }}
          >
            <div className="calendar-heading">
              <button
                type="button"
                aria-label={tr("上个月")}
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              <strong aria-live="polite">{monthHeading}</strong>
              <button
                type="button"
                aria-label={tr("下个月")}
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <div className="calendar-grid" role="grid" aria-label={tr("月历")}>
              {Array.from({ length: 7 }, (_, i) => (
                <span
                  key={"day" + i}
                  className="calendar-weekday"
                  role="columnheader"
                >
                  {new Intl.DateTimeFormat(lang, { weekday: "narrow" }).format(
                    new Date(2024, 0, i + 1),
                  )}
                </span>
              ))}
              {Array.from({ length: mediumOffset }, (_, i) => (
                <span key={"empty" + i} />
              ))}
              {Array.from({ length: mediumDays }, (_, i) => {
                const key = `${activeMonth}-${String(i + 1).padStart(2, "0")}`;
                const dayItems = itemsByDate.get(key) || [];
                const dotTones = dayItems
                  .slice(0, 3)
                  .map((item) => item.tone || "normal");
                return (
                  <button
                    key={key}
                    type="button"
                    role="gridcell"
                    aria-label={key}
                    aria-selected={selectedDate === key}
                    aria-current={key === todayIso ? "date" : undefined}
                    data-has-items={dayItems.length > 0 ? "true" : undefined}
                    title={tr("双击查看当日日程")}
                    onClick={() => selectDay(key)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      selectDay(key);
                      setDayModalDate(key);
                    }}
                  >
                    <span className="calendar-day-num">{i + 1}</span>
                    {dotTones.length > 0 && (
                      <span className="calendar-day-dots" aria-hidden="true">
                        {dotTones.map((tone, idx) => (
                          <i key={idx} data-tone={tone} />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="calendar-footer">
              <span className="calendar-footer-date">
                <span>{selectedDate}</span>
                {selectedDayItems.length > 0 && (
                  <span className="calendar-footer-count">
                    {tr("{0} 项日程", String(selectedDayItems.length))}
                  </span>
                )}
              </span>
              <button type="button" onClick={jumpToday}>
                {tr("今天")}
              </button>
            </div>
          </div>
        </section>
        {portals}
      </>
    );
  }

  return (
    <>
      <section
        ref={largeRootRef}
        className="tool-component tool-calendar schedule-card schedule-card-large"
        aria-label={tr("日程表")}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <header className="schedule-header">
          <div className="schedule-header-left">
            <div className="tool-heading schedule-title-wrap">
              <CalendarDays size={16} aria-hidden="true" />
              <strong title={displayTitle}>{displayTitle}</strong>
            </div>
            <div
              className="schedule-week-nav"
              role="group"
              aria-label={tr("月份切换")}
              onPointerDown={(e) => {
                if (e.button === 0) e.stopPropagation();
              }}
            >
              <button
                type="button"
                aria-label={tr("上个月")}
                title={tr("上个月")}
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="schedule-week-range" aria-live="polite">
                {monthHeading}
              </span>
              <button
                type="button"
                aria-label={tr("下个月")}
                title={tr("下个月")}
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight size={14} />
              </button>
              <button type="button" onClick={jumpToday}>
                {tr("今天")}
              </button>
            </div>
          </div>
          {editable && (
            <div
              className="schedule-header-right"
              onPointerDown={(e) => {
                if (e.button === 0) e.stopPropagation();
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                hidden
                aria-label={tr("导入 Excel 日程文件")}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleExcelImport(file);
                }}
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={13} />
                {tr(importing ? "导入中…" : "导入 Excel")}
              </button>
              <button
                type="button"
                className="schedule-primary"
                onClick={() => openNewDraft()}
              >
                <Plus size={13} />
                {tr("添加日程")}
              </button>
              <button
                type="button"
                className="schedule-rule-btn"
                aria-expanded={rulesOpen}
                data-active={rulesEnabled ? "true" : undefined}
                data-permission-missing={permissionMissing ? "true" : undefined}
                onClick={() => setRulesOpen((open) => !open)}
              >
                {permissionMissing ? <BellOff size={13} /> : <Bell size={13} />}
                {ruleSummary
                  ? tr("提醒：{0}", ruleSummary)
                  : tr("提醒规则")}
              </button>
            </div>
          )}
        </header>

        {editable && rulesOpen && (
          <div
            className="schedule-rule-panel"
            role="region"
            aria-label={tr("提醒策略")}
            onPointerDown={(e) => {
              if (e.button === 0) e.stopPropagation();
            }}
          >
            <div className="schedule-rule-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={state.reminderRules.enabled}
                  onChange={(e) =>
                    void updateReminderRules({ enabled: e.target.checked })
                  }
                />
                {tr("开启提醒")}
              </label>
              <div
                className="schedule-rule-advance"
                data-disabled={!state.reminderRules.enabled ? "true" : undefined}
                inert={!state.reminderRules.enabled}
              >
                <span>{tr("提前")}</span>
                <input
                  type="number"
                  className="schedule-rule-value"
                  min={1}
                  max={999}
                  step={1}
                  aria-label={tr("提前提醒数值")}
                  value={state.reminderRules.advanceValue}
                  onChange={(e) =>
                    void updateReminderRules({
                      advanceValue: normalizeAdvanceValue(e.target.value),
                    })
                  }
                />
                <SelectField
                  ariaLabel={tr("提前提醒单位")}
                  hideLabel
                  compact
                  placement="portal"
                  className="schedule-rule-unit-select"
                  value={state.reminderRules.advanceUnit}
                  options={SCHEDULE_REMINDER_UNITS.map((unit) => ({
                    value: unit,
                    label: tr(SCHEDULE_REMINDER_UNIT_LABELS[unit]),
                  }))}
                  onChange={(unit) =>
                    void updateReminderRules({
                      advanceUnit: unit as ScheduleReminderUnit,
                    })
                  }
                />
              </div>
            </div>
            <div
              className="schedule-rule-status"
              data-state={
                permissionMissing ? "warn" : rulesEnabled ? "ok" : "idle"
              }
            >
              {permissionMissing ? (
                <>
                  <span>{tr("未开启提醒权限，已在顶部 Pin 提示")}</span>
                  <button
                    type="button"
                    onClick={() => void onRequestReminderPermission?.()}
                  >
                    {tr("重新申请权限")}
                  </button>
                </>
              ) : rulesEnabled ? (
                <span>{tr("提醒权限已开启，将自动生成 Pin 提醒")}</span>
              ) : (
                <span>
                  {tr("开启后将在创建日程时申请权限并生成 Pin 提醒")}
                </span>
              )}
            </div>
          </div>
        )}

        {notice && (
          <div
            className="schedule-notice"
            role={notice.kind === "error" ? "alert" : "status"}
            data-kind={notice.kind}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              aria-label={tr("关闭提示")}
              onClick={() => setNotice(null)}
            >
              <X size={13} />
            </button>
          </div>
        )}

        <div className="schedule-grid-wrap">
          <div className="schedule-month-weekdays" role="row">
            {weekdayHeaders.map((name, idx) => (
              <div
                key={name}
                role="columnheader"
                className="schedule-month-weekday"
                data-weekend={idx >= 5 ? "true" : undefined}
              >
                {name}
              </div>
            ))}
          </div>

          <div
            className="schedule-month-grid"
            role="grid"
            aria-label={tr("月度日程")}
          >
            {monthCells.map((cell) => {
              const isToday = cell.date === todayIso;
              const isSelected = selectedDate === cell.date;
              const isWeekend =
                cell.weekdayIndex === 0 || cell.weekdayIndex === 6;
              const dayItems = itemsByDate.get(cell.date) || [];
              return (
                <div
                  key={cell.date}
                  role="gridcell"
                  className="schedule-month-cell"
                  aria-label={cell.date}
                  aria-selected={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  data-date={cell.date}
                  data-today={isToday ? "true" : undefined}
                  data-selected={isSelected ? "true" : undefined}
                  data-outside-month={!cell.inMonth ? "true" : undefined}
                  data-weekend={isWeekend ? "true" : undefined}
                  onPointerDown={(e) => {
                    if (e.button === 0) e.stopPropagation();
                  }}
                  onClick={() => selectDay(cell.date)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    selectDay(cell.date);
                    setDayModalDate(cell.date);
                  }}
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
                    {editable && (
                      <button
                        type="button"
                        className="schedule-cell-add"
                        aria-label={tr("在 {0} 添加日程", cell.date)}
                        title={tr("添加日程")}
                        onClick={(e) => {
                          e.stopPropagation();
                          openNewDraft(cell.date);
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    )}
                  </div>
                  <div className="schedule-cell-stack">
                    {renderDayItemsStack(cell.date, dayItems, "cell")}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
      {portals}
    </>
  );
}
