import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Plus,
  Trash2,
  X,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import {
  addDaysIso,
  currentPeriodForTime,
  formatClockTime,
  formatIsoDate,
  formatMonthDay,
  hasActiveReminderRules,
  inferPeriodFromTime,
  parseScheduleState,
  parseStartMinutes,
  SCHEDULE_PERIODS,
  SCHEDULE_PERIOD_LABELS,
  SCHEDULE_TONES,
  SCHEDULE_TONE_LABELS,
  scheduleWeekNumber,
  sortScheduleItems,
  startOfWeekSunday,
  WEEKDAY_NAMES_ZH,
  weekDays,
  type ScheduleItem,
  type SchedulePeriod,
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

const WEEKDAY_NAMES_EN = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

type ItemDraft = {
  id?: string;
  date: string;
  period: SchedulePeriod;
  periodTouched: boolean;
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
  const [localNow, setLocalNow] = useState(() => externalNow || new Date());
  useEffect(() => {
    if (externalNow) {
      setLocalNow(externalNow);
      return;
    }
    const timer = window.setInterval(() => setLocalNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [externalNow]);
  const now = externalNow || localNow;

  const state = useMemo(
    () => parseScheduleState(card.text, now),
    [card.text, now],
  );
  const todayIso = formatIsoDate(now);
  const activeWeekStart = state.weekStart || startOfWeekSunday(todayIso);
  const days = useMemo(() => weekDays(activeWeekStart), [activeWeekStart]);
  const currentPeriod = currentPeriodForTime(now);
  const currentClock = formatClockTime(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const [rulesOpen, setRulesOpen] = useState(false);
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

  const commit = (next: ScheduleState) => {
    onChange?.(JSON.stringify(next));
  };

  const shiftWeek = (deltaWeeks: number) => {
    const nextStart = addDaysIso(activeWeekStart, deltaWeeks * 7);
    commit({ ...state, weekStart: nextStart });
  };

  const jumpToday = () => {
    commit({
      ...state,
      weekStart: startOfWeekSunday(todayIso),
      selectedDate: todayIso,
    });
  };

  const selectDay = (dateIso: string) => {
    if (!editable) return;
    commit({ ...state, selectedDate: dateIso });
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

  const openNewDraft = (date?: string, period: SchedulePeriod = "morning") => {
    setNotice(null);
    setDraft({
      date: date || state.selectedDate || todayIso,
      period,
      periodTouched: !!date,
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
      period: item.period,
      periodTouched: true,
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
    const period = draft.periodTouched
      ? draft.period
      : inferPeriodFromTime(time, title);
    const entry: ScheduleItem = {
      id: draft.id || makeItemId(),
      date: draft.date,
      period,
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
      weekStart: startOfWeekSunday(entry.date),
      selectedDate: entry.date,
      items: nextItems,
      reminderRules: nextRules,
    };
    commit(nextState);
    setDraft(null);
    setNotice(null);
    if (hasActiveReminderRules(nextRules) && onRequestReminderPermission) {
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
        weekStart: imported.weekStart,
        baseDate: imported.baseDate,
        selectedDate:
          todayIso >= imported.weekStart &&
          todayIso <= addDaysIso(imported.weekStart, 6)
            ? todayIso
            : imported.items[0]?.date || imported.weekStart,
        items: imported.items,
      };
      commit(nextState);
      const cleanName = file.name.replace(/\.xlsx$/i, "").trim();
      if (
        cleanName &&
        onTitleChange &&
        (!card.title || card.title === "日程" || card.title === "Schedule")
      ) {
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

  const itemsByCell = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const item of state.items) {
      const key = `${item.date}:${item.period}`;
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    for (const [key, list] of map.entries()) {
      map.set(key, sortScheduleItems(list));
    }
    return map;
  }, [state.items]);

  const ruleSummary =
    state.reminderRules.sameDay && state.reminderRules.nextDay
      ? tr("当日·次日")
      : state.reminderRules.sameDay
        ? tr("当日")
        : state.reminderRules.nextDay
          ? tr("次日")
          : "";

  const weekRangeLabel = `${formatMonthDay(days[0].date, lang)} - ${formatMonthDay(days[6].date, lang)}`;

  return (
    <section
      className="schedule-card"
      aria-label={tr("日程表")}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="schedule-header">
        <div className="schedule-header-left">
          <div className="schedule-title-wrap">
            <CalendarRange size={16} aria-hidden="true" />
            <span title={card.title || tr("日程")}>
              {card.title || tr("日程")}
            </span>
          </div>
          <div className="schedule-week-nav" role="group" aria-label={tr("周切换")}>
            {editable && (
              <button
                type="button"
                aria-label={tr("上一周")}
                title={tr("上一周")}
                onClick={() => shiftWeek(-1)}
              >
                <ChevronLeft size={14} />
              </button>
            )}
            <span className="schedule-week-range">{weekRangeLabel}</span>
            {editable && (
              <>
                <button
                  type="button"
                  aria-label={tr("下一周")}
                  title={tr("下一周")}
                  onClick={() => shiftWeek(1)}
                >
                  <ChevronRight size={14} />
                </button>
                <button type="button" onClick={jumpToday}>
                  {tr("今天")}
                </button>
              </>
            )}
          </div>
        </div>
        {editable && (
          <div className="schedule-header-right">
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
              <span>{tr("开启后将在创建日程时申请权限并生成 Pin 提醒")}</span>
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
        <table className="schedule-table">
          <thead>
            <tr>
              <th scope="col" className="schedule-corner">
                {tr("时段")}
              </th>
              {days.map((day) => {
                const isToday = day.date === todayIso;
                const isSelected = state.selectedDate === day.date;
                const weekNo = scheduleWeekNumber(
                  day.date,
                  state.baseDate,
                  state.items,
                );
                const weekdayText =
                  lang === "en-US"
                    ? WEEKDAY_NAMES_EN[day.weekdayIndex]
                    : WEEKDAY_NAMES_ZH[day.weekdayIndex];
                return (
                  <th
                    key={day.date}
                    scope="col"
                    className="schedule-day-head"
                    data-date={day.date}
                    data-today={isToday ? "true" : undefined}
                    data-selected={isSelected ? "true" : undefined}
                    onPointerDown={(e) => {
                      if (editable && e.button === 0) e.stopPropagation();
                    }}
                    onClick={() => selectDay(day.date)}
                  >
                    <div className="schedule-day-top">
                      <span className="schedule-weekday">{weekdayText}</span>
                      <span className="schedule-week-tag">
                        {tr("第 {0} 周", String(weekNo))}
                      </span>
                      {isToday && (
                        <span className="schedule-today-badge">
                          {tr("今日")}
                        </span>
                      )}
                    </div>
                    <div className="schedule-date-sub">
                      {formatMonthDay(day.date, lang)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {SCHEDULE_PERIODS.map((period) => (
              <tr key={period}>
                <th scope="row" className="schedule-period-cell">
                  {tr(SCHEDULE_PERIOD_LABELS[period])}
                </th>
                {days.map((day) => {
                  const isToday = day.date === todayIso;
                  const cellItems =
                    itemsByCell.get(`${day.date}:${period}`) || [];
                  const showNowLine = isToday && period === currentPeriod;
                  let nowInserted = false;
                  const renderNowLine = () => (
                    <div
                      key="now-indicator"
                      className="schedule-now-line"
                      aria-label={tr("当前时间 {0}", currentClock)}
                    >
                      <span className="schedule-now-dot" aria-hidden="true" />
                      <span className="schedule-now-bar" aria-hidden="true" />
                      <span className="schedule-now-pill">{currentClock}</span>
                    </div>
                  );
                  return (
                    <td
                      key={day.date}
                      className="schedule-cell"
                      data-date={day.date}
                      data-period={period}
                      data-today={isToday ? "true" : undefined}
                    >
                      {editable && (
                        <button
                          type="button"
                          className="schedule-cell-add"
                          aria-label={tr(
                            "在 {0} {1} 添加日程",
                            day.date,
                            tr(SCHEDULE_PERIOD_LABELS[period]),
                          )}
                          title={tr("添加日程")}
                          onClick={() => openNewDraft(day.date, period)}
                        >
                          <Plus size={12} />
                        </button>
                      )}
                      <div className="schedule-cell-stack">
                        {cellItems.length === 0 ? (
                          <>
                            {showNowLine && renderNowLine()}
                            <span className="schedule-empty-dash">—</span>
                          </>
                        ) : (
                          <>
                            {cellItems.map((item) => {
                              const start = parseStartMinutes(item.time);
                              const insertBefore =
                                showNowLine &&
                                !nowInserted &&
                                (start === undefined ||
                                  (start >= 0 && currentMinutes <= start));
                              if (insertBefore) nowInserted = true;
                              return (
                                <div key={item.id}>
                                  {insertBefore && renderNowLine()}
                                  <div
                                    className="schedule-item"
                                    data-tone={item.tone || "normal"}
                                    data-editable={
                                      editable ? "true" : undefined
                                    }
                                    role={editable ? "button" : undefined}
                                    tabIndex={editable ? 0 : undefined}
                                    onPointerDown={(e) => {
                                      if (editable && e.button === 0)
                                        e.stopPropagation();
                                    }}
                                    onClick={() => openEditDraft(item)}
                                    onKeyDown={(e) => {
                                      if (
                                        editable &&
                                        (e.key === "Enter" || e.key === " ")
                                      ) {
                                        e.preventDefault();
                                        openEditDraft(item);
                                      }
                                    }}
                                  >
                                    {item.time && (
                                      <span className="schedule-item-time">
                                        {item.time}
                                      </span>
                                    )}
                                    <span className="schedule-item-title">
                                      {item.title}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                            {showNowLine && !nowInserted && renderNowLine()}
                          </>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editable && draft && (
        <div
          className="schedule-editor-backdrop"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDraft(null);
          }}
        >
          <form
            className="schedule-editor-form"
            aria-label={tr(draft.id ? "编辑日程" : "新建日程")}
            onSubmit={(e) => {
              e.preventDefault();
              void saveDraft();
            }}
          >
            <h4>{tr(draft.id ? "编辑日程" : "新建日程")}</h4>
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
                {tr("时段")}
                <select
                  aria-label={tr("时段")}
                  value={draft.period}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      period: e.target.value as SchedulePeriod,
                      periodTouched: true,
                    })
                  }
                >
                  {SCHEDULE_PERIODS.map((p) => (
                    <option key={p} value={p}>
                      {tr(SCHEDULE_PERIOD_LABELS[p])}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="schedule-editor-row">
              <label>
                {tr("时间")}
                <input
                  type="text"
                  aria-label={tr("时间")}
                  maxLength={80}
                  placeholder={tr("例如 08:30-12:00 或 全天")}
                  value={draft.time}
                  onChange={(e) => {
                    const nextTime = e.target.value;
                    setDraft((prev) =>
                      prev
                        ? {
                            ...prev,
                            time: nextTime,
                            period: prev.periodTouched
                              ? prev.period
                              : inferPeriodFromTime(nextTime, prev.title),
                          }
                        : prev,
                    );
                  }}
                />
              </label>
              <label>
                {tr("样式")}
                <select
                  aria-label={tr("日程样式")}
                  value={draft.tone}
                  onChange={(e) =>
                    setDraft({ ...draft, tone: e.target.value as ScheduleTone })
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
        </div>
      )}
    </section>
  );
}
