import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Plus,
  Trash2,
  X,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import { ModalBackdrop } from "./ModalBackdrop";
import {
  addDaysIso,
  formatClockTime,
  formatFullDate,
  formatIsoDate,
  formatIsoMonth,
  formatMonthDay,
  formatMonthHeading,
  hasActiveReminderRules,
  MONTH_WEEKDAYS_EN,
  MONTH_WEEKDAYS_ZH,
  monthDaysOffset,
  monthGridDays,
  parseEndMinutes,
  parseScheduleState,
  parseStartMinutes,
  SCHEDULE_TONES,
  SCHEDULE_TONE_LABELS,
  shiftIsoMonth,
  sortScheduleItems,
  type ScheduleItem,
  type ScheduleReminderRules,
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

const QUICK_TIME_RANGES = [
  "全天",
  "09:00-10:00",
  "14:00-15:00",
  "19:00-20:00",
] as const;

type ItemDraft = {
  id?: string;
  date: string;
  time: string;
  title: string;
  tone: ScheduleTone;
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
  notificationPermission,
  onRequestReminderPermission,
  now: externalNow,
}: {
  card: Card;
  onChange?: (text: string) => void;
  onTitleChange?: (title: string) => void;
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
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const permission = notificationPermission ?? getNotificationPermission();
  const rulesEnabled = hasActiveReminderRules(state.reminderRules);
  const permissionMissing = rulesEnabled && permission !== "granted";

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
    };
    commit({ ...state, reminderRules: nextRules });
    if (hasActiveReminderRules(nextRules) && onRequestReminderPermission) {
      await onRequestReminderPermission();
    }
  };

  const openNewDraft = (date?: string) => {
    if (!editable) return;
    setNotice(null);
    setDraft({
      date: date || selectedDate || todayIso,
      time: "",
      title: "",
      tone: "normal",
      reminderRules: { ...state.reminderRules },
    });
  };

  const openEditDraft = (item: ScheduleItem) => {
    if (!editable) return;
    setNotice(null);
    setDraft({
      id: item.id,
      date: item.date,
      time: item.time,
      title: item.title,
      tone: item.tone || "normal",
      reminderRules: { ...state.reminderRules },
    });
  };

  const saveDraft = async () => {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) {
      setNotice({ kind: "error", text: tr("请输入日程内容") });
      return;
    }
    const time = draft.time.trim();
    const entry: ScheduleItem = {
      id: draft.id || makeItemId(),
      date: draft.date,
      time,
      title,
      tone: draft.tone,
    };
    const exists = state.items.some((i) => i.id === entry.id);
    const nextItems = exists
      ? state.items.map((i) => (i.id === entry.id ? entry : i))
      : [...state.items, entry];
    const nextRules = draft.reminderRules;
    const nextState: ScheduleState = {
      ...state,
      month: entry.date.slice(0, 7),
      selectedDate: entry.date,
      items: nextItems,
      reminderRules: nextRules,
    };
    commit(nextState);
    if (dayModalDate && dayModalDate !== entry.date) {
      setDayModalDate(entry.date);
    }
    setDraft(null);
    setNotice(null);
    const entryStart = parseStartMinutes(entry.time);
    const shouldRequestPermission =
      hasActiveReminderRules(nextRules) ||
      (permission === "default" &&
        entry.date >= todayIso &&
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

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const item of state.items) {
      const list = map.get(item.date);
      if (list) list.push(item);
      else map.set(item.date, [item]);
    }
    for (const [key, list] of map.entries()) {
      map.set(key, sortScheduleItems(list));
    }
    return map;
  }, [state.items]);

  const monthHeading = useMemo(
    () => formatMonthHeading(activeMonth, lang),
    [activeMonth, lang],
  );
  const monthCells = useMemo(() => monthGridDays(activeMonth), [activeMonth]);
  const { offset: mediumOffset, days: mediumDays } = useMemo(
    () => monthDaysOffset(activeMonth),
    [activeMonth],
  );

  const ruleSummary =
    state.reminderRules.sameDay && state.reminderRules.nextDay
      ? tr("当日·次日")
      : state.reminderRules.sameDay
        ? tr("当日")
        : state.reminderRules.nextDay
          ? tr("次日")
          : "";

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
                role={editable ? "button" : undefined}
                tabIndex={editable ? 0 : undefined}
                onPointerDown={(e) => {
                  if (editable && e.button === 0) e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  openEditDraft(item);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (editable && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    e.stopPropagation();
                    openEditDraft(item);
                  }
                }}
              >
                {timeLabel && (
                  <span className="schedule-item-time">{timeLabel}</span>
                )}
                <span className="schedule-item-title">{item.title}</span>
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

  const dayModalItems = dayModalDate
    ? itemsByDate.get(dayModalDate) || []
    : [];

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
                if (e.target === e.currentTarget) setDraft(null);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setDraft(null);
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
                    onClick={() => setDraft(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="schedule-editor-row">
                  <label>
                    {tr("日期")}
                    <input
                      type="date"
                      aria-label={tr("日程日期")}
                      required
                      value={draft.date}
                      onChange={(e) =>
                        setDraft({ ...draft, date: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    {tr("样式")}
                    <select
                      aria-label={tr("日程样式")}
                      value={draft.tone}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tone: e.target.value as ScheduleTone,
                        })
                      }
                    >
                      {SCHEDULE_TONES.map((tone) => (
                        <option key={tone} value={tone}>
                          {tr(SCHEDULE_TONE_LABELS[tone])}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  {tr("时间段")}
                  <input
                    type="text"
                    aria-label={tr("时间段")}
                    maxLength={80}
                    placeholder={tr("例如 08:30-12:00 或 全天")}
                    value={draft.time}
                    onChange={(e) =>
                      setDraft({ ...draft, time: e.target.value })
                    }
                  />
                </label>
                <div
                  className="schedule-time-presets"
                  role="group"
                  aria-label={tr("常用时间段")}
                >
                  {QUICK_TIME_RANGES.map((preset) => {
                    const label = preset === "全天" ? tr("全天") : preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        className="schedule-time-chip"
                        data-active={draft.time === label ? "true" : undefined}
                        onClick={() => setDraft({ ...draft, time: label })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <label>
                  {tr("日程内容")}
                  <textarea
                    aria-label={tr("日程内容")}
                    required
                    autoFocus
                    maxLength={2000}
                    placeholder={tr("输入日程事项")}
                    value={draft.title}
                    onChange={(e) =>
                      setDraft({ ...draft, title: e.target.value })
                    }
                  />
                </label>
                <div className="schedule-editor-rules">
                  <span>{tr("提醒生成规则")}</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.reminderRules.sameDay}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminderRules: {
                            ...draft.reminderRules,
                            sameDay: e.target.checked,
                          },
                        })
                      }
                    />
                    {tr("当日提醒")}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.reminderRules.nextDay}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          reminderRules: {
                            ...draft.reminderRules,
                            nextDay: e.target.checked,
                          },
                        })
                      }
                    />
                    {tr("次日提醒")}
                  </label>
                </div>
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
                  <button type="button" onClick={() => setDraft(null)}>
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
            aria-label={tr("提醒生成规则")}
            onPointerDown={(e) => {
              if (e.button === 0) e.stopPropagation();
            }}
          >
            <div className="schedule-rule-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={state.reminderRules.sameDay}
                  onChange={(e) =>
                    void updateReminderRules({ sameDay: e.target.checked })
                  }
                />
                {tr("当日提醒")}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={state.reminderRules.nextDay}
                  onChange={(e) =>
                    void updateReminderRules({ nextDay: e.target.checked })
                  }
                />
                {tr("次日提醒")}
              </label>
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

        <div
          className="schedule-grid-wrap"
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
          }}
        >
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
