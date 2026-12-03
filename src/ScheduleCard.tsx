import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { Clock, Repeat, Sparkles } from "lucide-react";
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
  buildMonthWeekLayouts,
  DEFAULT_SCHEDULE_REMINDER_RULES,
  defaultTimeRange,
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
  isValidIsoDate,
  itemSpanDays,
  MONDAY_FIRST_WEEKDAY_INDICES,
  MONTH_WEEKDAYS_EN,
  MONTH_WEEKDAYS_ZH,
  monthDaysOffset,
  monthGridDays,
  normalizeAdvanceValue,
  normalizeRepeatWeekdays,
  occurrenceStartOnDate,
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
  type WeekSpanBar,
} from "./scheduleData";
import { importScheduleFromExcel } from "./scheduleExcel";
import {
  getNotificationPermission,
  type ReminderPermission,
} from "./scheduleReminders";
import {
  formatParsedCandidateLabel,
  parseDateTimeCandidates,
  type ParsedDateTimeCandidate,
} from "./scheduleTextParser";
import type { Card } from "./storage";
import "./styles/features/schedule.css";

type ItemDraft = {
  id?: string;
  date: string;
  crossDay: boolean;
  endDate: string;
  time: string;
  title: string;
  tone: ScheduleTone;
  repeat: ScheduleRepeat;
  repeatWeekdays: number[];
  repeatUntil: string;
  checkable: boolean;
  reminder: ScheduleReminderRules;
  appliedCandidateKey?: string;
  autoAppliedLabel?: string;
};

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

function makeItemId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? `sch-${crypto.randomUUID().slice(0, 8)}`
    : `sch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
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

  const [detailPopover, setDetailPopover] = useState<DetailPopoverState | null>(
    null,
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
  const popoverRef = useRef<HTMLDivElement>(null);
  const measureCallbackRef = useRef(onMeasureHeight);
  measureCallbackRef.current = onMeasureHeight;

  const permission = notificationPermission ?? getNotificationPermission();
  const anyItemReminderEnabled = useMemo(
    () =>
      state.items.some((item) =>
        hasActiveReminderRules(
          effectiveItemReminder(item, state.reminderRules),
        ),
      ),
    [state.items, state.reminderRules],
  );
  const permissionMissing =
    anyItemReminderEnabled && permission !== "granted";

  const isDefaultTitle =
    !card.title ||
    card.title === "日历" ||
    card.title === "Calendar" ||
    card.title === "日程" ||
    card.title === "Schedule";
  const displayTitle = isDefaultTitle ? tr("日历") : card.title;

  const commit = (next: ScheduleState) => {
    const clean: ScheduleState = {
      version: 1,
      month: next.month,
      selectedDate: next.selectedDate,
      ...(next.baseDate ? { baseDate: next.baseDate } : {}),
      items: next.items,
    };
    onChange?.(JSON.stringify(clean));
  };

  // Dismiss item detail popover on outside click or Escape
  useEffect(() => {
    if (!detailPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest(".schedule-item")
      )
        return;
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

  const shiftMonth = (deltaMonths: number) => {
    setDetailPopover(null);
    const nextMonth = shiftIsoMonth(activeMonth, deltaMonths);
    if (editable) {
      commit({ ...state, month: nextMonth });
    } else {
      setReadonlyMonth(nextMonth);
    }
  };

  const jumpToday = () => {
    setDetailPopover(null);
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

  const openNewDraft = (date?: string) => {
    if (!editable) return;
    const openedAt = new Date();
    const initialDate = date || formatIsoDate(openedAt);
    setDetailPopover(null);
    setNotice(null);
    setDraftError(null);
    setDraft({
      date: initialDate,
      crossDay: false,
      endDate: "",
      time: defaultTimeRange(openedAt),
      title: "",
      tone: "normal",
      repeat: "none",
      repeatWeekdays: [weekdayIndexIso(initialDate)],
      repeatUntil: "",
      checkable: false,
      reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES },
    });
  };

  const openEditDraft = (item: ScheduleItem) => {
    if (!editable) return;
    const existingCandidates = parseDateTimeCandidates(item.title, now);
    setDetailPopover(null);
    setNotice(null);
    setDraftError(null);
    setDraft({
      id: item.id,
      date: item.date,
      crossDay: !!(item.endDate && item.endDate > item.date),
      endDate: item.endDate && item.endDate > item.date ? item.endDate : "",
      time: item.time,
      title: item.title,
      tone: item.tone || "normal",
      repeat: item.repeat || "none",
      repeatWeekdays: item.repeatWeekdays?.length
        ? [...item.repeatWeekdays]
        : [weekdayIndexIso(item.date)],
      repeatUntil: item.repeatUntil || "",
      checkable: !!item.checkable,
      reminder: { ...effectiveItemReminder(item, state.reminderRules) },
      appliedCandidateKey:
        existingCandidates.length === 1 ? existingCandidates[0].key : undefined,
    });
  };

  const toggleItemCompleted = (itemId: string, dateIso: string) => {
    if (!editable) return;
    const nextItems = state.items.map((item) =>
      item.id === itemId ? toggleScheduleItemCompleted(item, dateIso) : item,
    );
    commit({ ...state, items: nextItems });
  };

  const deleteItemById = (itemId: string) => {
    if (!editable) return;
    commit({
      ...state,
      items: state.items.filter((i) => i.id !== itemId),
    });
    setDetailPopover((prev) => (prev?.itemId === itemId ? null : prev));
    if (draft?.id === itemId) {
      setDraft(null);
      setDraftError(null);
    }
  };

  const applyCandidateToDraft = (
    current: ItemDraft,
    candidate: ParsedDateTimeCandidate,
    auto = false,
  ): ItemDraft => {
    const nextDate = candidate.date || current.date;
    const nextCrossDay = candidate.endDate
      ? true
      : candidate.date
        ? false
        : current.crossDay;
    const nextEndDate = candidate.endDate
      ? candidate.endDate
      : candidate.date
        ? ""
        : current.endDate;
    const nextTime = candidate.time !== undefined ? candidate.time : current.time;
    const oldDow = weekdayIndexIso(current.date);
    const newDow = weekdayIndexIso(nextDate);
    const nextWeekdays =
      current.repeatWeekdays.length === 1 &&
      current.repeatWeekdays[0] === oldDow
        ? [newDow]
        : current.repeatWeekdays;
    return {
      ...current,
      date: nextDate,
      crossDay: nextCrossDay,
      endDate: nextEndDate,
      time: nextTime,
      repeatWeekdays: nextWeekdays,
      appliedCandidateKey: candidate.key,
      autoAppliedLabel: auto
        ? formatParsedCandidateLabel(candidate)
        : undefined,
    };
  };

  const handleDraftTitleChange = (nextTitle: string) => {
    setDraftError(null);
    setDraft((prev) => {
      if (!prev) return prev;
      const updated: ItemDraft = { ...prev, title: nextTitle };
      const candidates = parseDateTimeCandidates(nextTitle, now);
      if (candidates.length === 1) {
        const only = candidates[0];
        if (only.key !== prev.appliedCandidateKey) {
          return applyCandidateToDraft(updated, only, true);
        }
        return updated;
      }
      if (candidates.length === 0) {
        return {
          ...updated,
          appliedCandidateKey: undefined,
          autoAppliedLabel: undefined,
        };
      }
      return { ...updated, autoAppliedLabel: undefined };
    });
  };

  const parsedCandidates = useMemo(
    () => (draft ? parseDateTimeCandidates(draft.title, now) : []),
    [draft?.title, now],
  );

  const saveDraft = async () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) {
      setDraftError(tr("请输入日程内容"));
      return;
    }
    const endDateTrimmed = draft.crossDay ? draft.endDate.trim() : "";
    if (draft.crossDay) {
      if (!isValidIsoDate(endDateTrimmed) || endDateTrimmed < draft.date) {
        setDraftError(tr("结束日期不能早于开始日期"));
        return;
      }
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
    const itemReminder: ScheduleReminderRules = {
      enabled: draft.reminder.enabled,
      advanceValue: normalizeAdvanceValue(draft.reminder.advanceValue),
      advanceUnit: draft.reminder.advanceUnit,
    };
    const entry: ScheduleItem = {
      id: draft.id || makeItemId(),
      date: draft.date,
      time,
      title,
      tone: draft.tone,
      reminder: itemReminder,
    };
    if (draft.crossDay && endDateTrimmed > draft.date) {
      entry.endDate = endDateTrimmed;
    }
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
    setDraft(null);
    setDraftError(null);
    setNotice(null);
    const entryStart = parseStartMinutes(entry.time);
    const hasUpcomingOccurrence =
      (entry.endDate || entry.date) >= todayIso ||
      (isRecurringItem(entry) &&
        (!entry.repeatUntil || entry.repeatUntil >= todayIso));
    const shouldRequestPermission =
      hasActiveReminderRules(itemReminder) ||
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
    deleteItemById(draft.id);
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
      const importedHasReminder = imported.items.some((item) =>
        hasActiveReminderRules(effectiveItemReminder(item)),
      );
      if (importedHasReminder && onRequestReminderPermission) {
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

  const SPAN_BAR_HEIGHT = 24;
  const SPAN_BAR_GAP = 4;

  const monthHeading = useMemo(
    () => formatMonthHeading(activeMonth, lang),
    [activeMonth, lang],
  );
  const monthCells = useMemo(() => monthGridDays(activeMonth), [activeMonth]);
  const monthWeeks = useMemo(
    () => buildMonthWeekLayouts(monthCells, state.items),
    [monthCells, state.items],
  );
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

  useLayoutEffect(() => {
    if (!isLarge || !measureCallbackRef.current) return;
    const root = largeRootRef.current;
    if (!root) return;
    const measure = () => {
      const header = root.querySelector<HTMLElement>(".schedule-header");
      const noticeEl = root.querySelector<HTMLElement>(".schedule-notice");
      const weekdays = root.querySelector<HTMLElement>(
        ".schedule-month-weekdays",
      );
      const grid = root.querySelector<HTMLElement>(".schedule-month-grid");
      if (!grid) return;
      const weekRows = Array.from(
        grid.querySelectorAll<HTMLElement>(":scope > .schedule-month-week"),
      );
      let gridHeight = 0;
      for (const weekEl of weekRows) {
        const cells = Array.from(
          weekEl.querySelectorAll<HTMLElement>(
            ":scope > .schedule-month-week-cells > .schedule-month-cell",
          ),
        );
        let rowHeight = 106;
        for (const cell of cells) {
          const head = cell.querySelector<HTMLElement>(
            ":scope > .schedule-month-cell-head",
          );
          const spacer = cell.querySelector<HTMLElement>(
            ":scope > .schedule-cell-span-spacer",
          );
          const stack = cell.querySelector<HTMLElement>(
            ":scope > .schedule-cell-stack",
          );
          const style = getComputedStyle(cell);
          const padTop = parseFloat(style.paddingTop) || 0;
          const padBottom = parseFloat(style.paddingBottom) || 0;
          const gap = parseFloat(style.rowGap || style.gap) || 0;
          const borderBottom = parseFloat(style.borderBottomWidth) || 0;
          const spacerH = spacer ? spacer.offsetHeight : 0;
          const stackH = stack ? stack.offsetHeight : 0;
          const contentH =
            padTop +
            padBottom +
            borderBottom +
            (head?.offsetHeight || 0) +
            (spacerH > 0 ? gap + spacerH : 0) +
            (stackH > 0 ? gap + stackH : 0);
          if (contentH > rowHeight) rowHeight = contentH;
        }
        gridHeight += rowHeight;
      }
      const total =
        (header?.offsetHeight || 0) +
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
    notice,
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
          const spanDays = itemSpanDays(item);
          const occStart = occurrenceStartOnDate(item, dateIso) || item.date;
          const occEnd =
            spanDays > 0 ? addDaysIso(occStart, spanDays) : undefined;
          const isPopoverOpen =
            variant === "cell" &&
            detailPopover?.itemId === item.id &&
            detailPopover?.dateIso === dateIso;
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
          const openPopoverFromEl = (el: HTMLElement) => {
            const r = el.getBoundingClientRect();
            const rect: AnchorRect = {
              left: r.left,
              top: r.top,
              right: r.right,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            };
            setDetailPopover((prev) =>
              prev && prev.itemId === item.id && prev.dateIso === dateIso
                ? null
                : { itemId: item.id, dateIso, rect },
            );
          };
          return (
            <div key={item.id} className="schedule-item-entry">
              {insertBefore && renderNowLine(`now-before-${item.id}`)}
              <div
                className={
                  variant === "modal"
                    ? "schedule-item schedule-modal-item"
                    : "schedule-item schedule-cell-item"
                }
                data-tone={item.tone || "normal"}
                data-editable={editable ? "true" : undefined}
                data-in-progress={inProgress ? "true" : undefined}
                data-checkable={item.checkable ? "true" : undefined}
                data-completed={completed ? "true" : undefined}
                data-recurring={recurring ? "true" : undefined}
                data-popover-open={isPopoverOpen ? "true" : undefined}
                aria-expanded={variant === "cell" ? isPopoverOpen : undefined}
                aria-haspopup={variant === "cell" ? "dialog" : undefined}
                role={variant === "cell" || editable ? "button" : undefined}
                tabIndex={variant === "cell" || editable ? 0 : undefined}
                onPointerDown={(e) => {
                  if (e.button === 0) e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (variant === "cell") {
                    openPopoverFromEl(e.currentTarget);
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
                      openPopoverFromEl(e.currentTarget);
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
                      {(occEnd || recurring) && (
                        <div className="schedule-modal-item-badges">
                          {occEnd && (
                            <span className="schedule-item-span-badge">
                              {formatDateRange(occStart, occEnd, lang)}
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
                  renderNowLine(`now-in-${item.id}`, overlayTopPct)}
              </div>
            </div>
          );
        })}
        {isToday && !nowInserted && renderNowLine("now-end")}
      </>
    );
  };

  const renderWeekSpanBar = (bar: WeekSpanBar) => {
    const { item, occStart, occEnd } = bar;
    const completed = isScheduleItemCompleted(item, occStart);
    const recurring = isRecurringItem(item);
    const isPopoverOpen =
      detailPopover?.itemId === item.id && detailPopover?.dateIso === occStart;
    const openBarPopover = (el: HTMLElement, clickX?: number) => {
      const r = el.getBoundingClientRect();
      const anchorLeft =
        clickX !== undefined
          ? Math.max(r.left, Math.min(clickX - 48, r.right - 48))
          : r.left;
      const rect: AnchorRect = {
        left: anchorLeft,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
      setDetailPopover((prev) =>
        prev && prev.itemId === item.id && prev.dateIso === occStart
          ? null
          : { itemId: item.id, dateIso: occStart, rect },
      );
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
        data-editable={editable ? "true" : undefined}
        data-checkable={item.checkable ? "true" : undefined}
        data-completed={completed ? "true" : undefined}
        data-recurring={recurring ? "true" : undefined}
        data-popover-open={isPopoverOpen ? "true" : undefined}
        aria-label={`${item.title} (${formatDateRange(occStart, occEnd, lang)})`}
        aria-expanded={isPopoverOpen}
        aria-haspopup="dialog"
        role="button"
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button === 0) e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          openBarPopover(e.currentTarget, e.clientX);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (editable) openEditDraft(item);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            openBarPopover(e.currentTarget);
          }
        }}
      >
        {item.checkable && !bar.startsBeforeWeek && (
          <input
            type="checkbox"
            className="schedule-item-check"
            checked={completed}
            disabled={!editable}
            aria-label={tr("完成日程 {0}", item.title)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={() => toggleItemCompleted(item.id, occStart)}
          />
        )}
        <span className="schedule-item-title">{item.title}</span>
      </div>
    );
  };

  const weekdayHeaders =
    lang === "en-US" ? MONTH_WEEKDAYS_EN : MONTH_WEEKDAYS_ZH;

  const dayModalItems = useMemo(
    () =>
      dayModalDate ? getScheduleItemsForDate(state.items, dayModalDate) : [],
    [dayModalDate, state.items],
  );

  const weekdayLabels = lang === "en-US" ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_ZH;

  const activePopoverItem = detailPopover
    ? state.items.find((i) => i.id === detailPopover.itemId)
    : undefined;

  const portals =
    typeof document !== "undefined" ? (
      <>
        {detailPopover &&
          activePopoverItem &&
          (() => {
            const item = activePopoverItem;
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
                        disabled={!editable}
                        aria-label={tr("完成日程 {0}", item.title)}
                        onChange={() => toggleItemCompleted(item.id, dateIso)}
                      />
                    )}
                    <span
                      className="schedule-popover-tone"
                      data-tone={item.tone || "normal"}
                    >
                      {tr(SCHEDULE_TONE_LABELS[item.tone || "normal"])}
                    </span>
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
                    <span>{item.time || tr("未指定时间")}</span>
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

                {editable && (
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
                onWheel={(e) => e.stopPropagation()}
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
                    label={tr(
                      draft.crossDay || draft.repeat !== "none"
                        ? "开始日期"
                        : "日期",
                    )}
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
                      const nextEndDate =
                        draft.crossDay && draft.endDate && draft.endDate < date
                          ? date
                          : draft.endDate;
                      setDraft({
                        ...draft,
                        date,
                        endDate: nextEndDate,
                        repeatWeekdays: nextWeekdays,
                      });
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
                {draft.crossDay && (
                  <div className="schedule-editor-crossday-box">
                    <DatePickerField
                      label={tr("结束日期")}
                      ariaLabel={tr("日程结束日期")}
                      compact
                      required
                      placement="popover"
                      value={draft.endDate}
                      onChange={(endDate) => {
                        setDraftError(null);
                        setDraft({ ...draft, endDate });
                      }}
                    />
                  </div>
                )}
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
                      label={tr("重复截止")}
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
                    placeholder={tr("输入或粘贴日程事项（支持自动识别日期和时间）")}
                    value={draft.title}
                    onChange={(e) => handleDraftTitleChange(e.target.value)}
                  />
                </label>
                {parsedCandidates.length === 1 && draft.autoAppliedLabel && (
                  <div
                    className="schedule-parse-hint"
                    role="status"
                    aria-live="polite"
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span>
                      {tr("已自动识别并填入：{0}", draft.autoAppliedLabel)}
                    </span>
                  </div>
                )}
                {parsedCandidates.length > 1 && (
                  <div
                    className="schedule-parse-suggestions"
                    role="group"
                    aria-label={tr("识别到的日期与时间")}
                  >
                    <span className="schedule-parse-suggestions-label">
                      <Sparkles size={12} aria-hidden="true" />
                      {tr("检测到多组日期/时间，点击选择填入：")}
                    </span>
                    <div className="schedule-parse-chips">
                      {parsedCandidates.map((cand) => {
                        const label = formatParsedCandidateLabel(cand);
                        const selected = draft.appliedCandidateKey === cand.key;
                        return (
                          <button
                            key={cand.key}
                            type="button"
                            className="schedule-parse-chip"
                            aria-pressed={selected}
                            data-selected={selected ? "true" : undefined}
                            onClick={() =>
                              setDraft((prev) =>
                                prev
                                  ? applyCandidateToDraft(prev, cand, false)
                                  : prev,
                              )
                            }
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="schedule-editor-option">
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.crossDay}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setDraftError(null);
                        setDraft({
                          ...draft,
                          crossDay: checked,
                          endDate: checked
                            ? draft.endDate && draft.endDate >= draft.date
                              ? draft.endDate
                              : addDaysIso(draft.date, 1)
                            : "",
                        });
                      }}
                    />
                    {tr("跨日期")}
                  </label>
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
                      checked={draft.reminder.enabled}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminder: {
                            ...draft.reminder,
                            enabled: e.target.checked,
                          },
                        })
                      }
                    />
                    {tr("开启提醒")}
                  </label>
                  <div
                    className="schedule-rule-advance"
                    data-disabled={!draft.reminder.enabled ? "true" : undefined}
                    inert={!draft.reminder.enabled}
                  >
                    <span>{tr("提前")}</span>
                    <input
                      type="number"
                      className="schedule-rule-value"
                      min={1}
                      max={999}
                      step={1}
                      aria-label={tr("提前提醒数值")}
                      value={draft.reminder.advanceValue}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminder: {
                            ...draft.reminder,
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
                      value={draft.reminder.advanceUnit}
                      options={SCHEDULE_REMINDER_UNITS.map((unit) => ({
                        value: unit,
                        label: tr(SCHEDULE_REMINDER_UNIT_LABELS[unit]),
                      }))}
                      onChange={(unit) =>
                        setDraft({
                          ...draft,
                          reminder: {
                            ...draft.reminder,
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
            {anyItemReminderEnabled && (
              <span
                className="calendar-reminder-badge"
                data-permission-missing={permissionMissing ? "true" : undefined}
                title={
                  permissionMissing
                    ? tr("未开启提醒权限，已在顶部 Pin 提示")
                    : tr("已配置日程提醒")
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
            </div>
          )}
        </header>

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
            {monthWeeks.map((week) => (
              <div
                key={week.weekStart}
                className="schedule-month-week"
                role="row"
                data-week-start={week.weekStart}
              >
                <div className="schedule-month-week-cells">
                  {week.days.map((cell, colIdx) => {
                    const isToday = cell.date === todayIso;
                    const isSelected = selectedDate === cell.date;
                    const isWeekend =
                      cell.weekdayIndex === 0 || cell.weekdayIndex === 6;
                    const singleDayItems = (
                      itemsByDate.get(cell.date) || []
                    ).filter((item) => itemSpanDays(item) === 0);
                    const reservedLanes = week.colLanes[colIdx] || 0;
                    const spacerHeight =
                      reservedLanes > 0
                        ? reservedLanes * SPAN_BAR_HEIGHT +
                          (reservedLanes - 1) * SPAN_BAR_GAP
                        : 0;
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
                        {spacerHeight > 0 && (
                          <div
                            className="schedule-cell-span-spacer"
                            aria-hidden="true"
                            style={{ height: spacerHeight }}
                          />
                        )}
                        {(singleDayItems.length > 0 || isToday) && (
                          <div className="schedule-cell-stack">
                            {renderDayItemsStack(
                              cell.date,
                              singleDayItems,
                              "cell",
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {week.bars.length > 0 && (
                  <div className="schedule-week-spans">
                    {week.bars.map((bar) => renderWeekSpanBar(bar))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
      {portals}
    </>
  );
}
