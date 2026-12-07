import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { Clock, Repeat } from "lucide-react";
import {
  ArrowLeft,
  ArrowUpRight,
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
  SCHEDULE_TONE_LABELS,
  shiftIsoMonth,
  toggleScheduleItemCompleted,
  type ScheduleItem,
  type ScheduleState,
  type WeekSpanBar,
} from "./scheduleData";
import { importScheduleFromExcel } from "./scheduleExcel";
import {
  getNotificationPermission,
  type ReminderPermission,
} from "./scheduleReminders";
import {
  collectWorkspaceScheduleEntries,
  CONTENT_GROUP_ICONS,
} from "./scheduleWorkspace";
import type { Board } from "./storage";
import "./styles/features/schedule.css";

const CELL_CREATED_GROUP_LIMIT = 4;
const SPAN_BAR_HEIGHT = 24;
const SPAN_BAR_GAP = 4;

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
  const suppressNextClickRef = useRef(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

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

  // Escape closes standalone schedule page when no drag, inner modal/popover, or external dialog is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Escape") return;
      if (dragRange?.active || detailPopover || dayModalDate || editorDraft)
        return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dragRange?.active, detailPopover, dayModalDate, editorDraft, onClose]);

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

  const shiftMonth = (deltaMonths: number) => {
    setDetailPopover(null);
    const nextMonth = shiftIsoMonth(activeMonth, deltaMonths);
    if (editable) {
      commit({ ...state, month: nextMonth }, { navigationOnly: true });
    } else {
      setReadonlyMonth(nextMonth);
    }
  };

  const jumpToday = () => {
    setDetailPopover(null);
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
    setNotice(null);
    setEditorDraft({
      key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      defaultDate: date,
      defaultEndDate: endDate,
    });
  };

  const formatDisplayTime = (time: string) => {
    const trimmed = time.trim();
    if (!trimmed) return "";
    if (/^全天$|^all[\s-]*day$/i.test(trimmed)) return tr("全天");
    return trimmed;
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
    setNotice(null);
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
    setNotice(null);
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
      setNotice({
        kind: "info",
        text: tr("已导入 {0} 条日程", String(imported.items.length)),
      });
      const importedHasReminder = imported.items.some((item) =>
        hasActiveReminderRules(effectiveItemReminder(item)),
      );
      if (importedHasReminder && onRequestReminderPermission) {
        await onRequestReminderPermission(false);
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

  const closeDraft = () => {
    setEditorDraft(null);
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
            formatDisplayTime(item.time) ||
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
          const linkedMatter = workspaceEntries.mattersByItemId.get(item.id);
          const checkboxDisabled =
            !editable || (!!linkedMatter && !onToggleMatterCompleted);
          const checkEl = item.checkable ? (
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
                data-source={linkedMatter ? "matter" : undefined}
                data-matter-card-id={linkedMatter?.cardId}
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
                            onPointerDown={() => onBeforeOpenLink?.()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onBeforeOpenLink?.();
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
    const linkedMatter = workspaceEntries.mattersByItemId.get(item.id);
    const checkboxDisabled =
      !editable || (!!linkedMatter && !onToggleMatterCompleted);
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
        data-source={linkedMatter ? "matter" : undefined}
        data-matter-card-id={linkedMatter?.cardId}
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
            disabled={checkboxDisabled}
            aria-label={tr(
              linkedMatter ? "完成事项 {0}" : "完成日程 {0}",
              item.title,
            )}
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
                        renderNowLine("now-modal-empty")}
                      <p className="schedule-day-empty">{tr("当日暂无日程")}</p>
                    </>
                  ) : (
                    <>
                      {dayModalItems.length > 0
                        ? renderDayItemsStack(
                            dayModalDate,
                            dayModalItems,
                            "modal",
                          )
                        : dayModalDate === todayIso &&
                          renderNowLine("now-modal-empty")}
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
            <div
              className="schedule-week-nav"
              role="group"
              aria-label={tr("月份切换")}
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
            <div className="schedule-header-right">
              {permissionMissing && (
                <button
                  type="button"
                  className="schedule-permission-btn"
                  onClick={() => void onRequestReminderPermission?.(true)}
                >
                  <BellOff size={13} />
                  <span>{tr("开启提醒权限")}</span>
                </button>
              )}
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
            ref={gridRef}
            className="schedule-month-grid"
            role="grid"
            aria-label={tr("月度日程")}
          >
            {monthWeeks.map((week) => {
              const weekDragSeg =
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
                      const continuesBefore =
                        dragSelection.start < week.weekStart;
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
                  role="row"
                  data-week-start={week.weekStart}
                >
                  <div className="schedule-month-week-cells">
                    {week.days.map((cell, colIdx) => {
                      const isToday = cell.date === todayIso;
                      const isSelected = selectedDate === cell.date;
                      const isWeekend =
                        cell.weekdayIndex === 0 || cell.weekdayIndex === 6;
                      const inDragRange = Boolean(
                        dragSelection &&
                          cell.date >= dragSelection.start &&
                          cell.date <= dragSelection.end,
                      );
                      const singleDayItems = (
                        itemsByDate.get(cell.date) || []
                      ).filter((item) => itemSpanDays(item) === 0);
                      const cellCreatedGroups =
                        workspaceEntries.createdGroupsByDate.get(cell.date) ||
                        [];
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
                          data-drag-selected={inDragRange ? "true" : undefined}
                          data-drag-start={
                            dragSelection?.start === cell.date
                              ? "true"
                              : undefined
                          }
                          data-drag-end={
                            dragSelection?.end === cell.date
                              ? "true"
                              : undefined
                          }
                          onPointerDown={(e) => startCellDrag(e, cell.date)}
                          onClick={() => {
                            if (suppressNextClickRef.current) {
                              suppressNextClickRef.current = false;
                              return;
                            }
                            selectDay(cell.date);
                          }}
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
                        {(singleDayItems.length > 0 ||
                          cellCreatedGroups.length > 0 ||
                          isToday) && (
                          <div className="schedule-cell-stack">
                            {(singleDayItems.length > 0 || isToday) &&
                              renderDayItemsStack(
                                cell.date,
                                singleDayItems,
                                "cell",
                              )}
                            {cellCreatedGroups.length > 0 && (
                              <div
                                className="schedule-created-section"
                                aria-label={tr("当日创建内容")}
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
                                        {visibleItems.map((entry) => (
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
                                        ))}
                                        {overflow > 0 && (
                                          <button
                                            type="button"
                                            className="schedule-created-more"
                                            onDoubleClick={(e) =>
                                              e.stopPropagation()
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDayModalDate(cell.date);
                                            }}
                                          >
                                            +{overflow}
                                          </button>
                                        )}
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
                      {week.bars.map((bar) => renderWeekSpanBar(bar))}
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
        </div>
      </section>
      {portals}
    </>
  );
}
