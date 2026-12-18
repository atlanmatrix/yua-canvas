import { Clock, Repeat } from "lucide-react";
import {
  Bell,
  BellOff,
  CalendarCheck,
  CalendarDays,
  Pencil,
} from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import {
  effectiveItemReminder,
  formatDateRange,
  formatIsoDate,
  formatReminderLead,
  formatRepeatSummary,
  hasActiveReminderRules,
  isRecurringItem,
  isScheduleItemCompleted,
  matterTargetDate,
  parseMatterState,
  SCHEDULE_TONE_LABELS,
  toggleMatterCompleted,
} from "./scheduleData";
import type { Card } from "./storage";
import "./styles/features/schedule.css";

export function MatterCard({
  card,
  onChange,
  onEdit,
  now,
}: {
  card: Card;
  onChange?: (text: string) => void;
  onEdit?: () => void;
  now?: Date;
}) {
  usePreferences();
  const lang = locale();
  const referenceNow = now || new Date();
  const todayIso = formatIsoDate(referenceNow);
  const matter = parseMatterState(card.text, referenceNow);
  const targetDate = matterTargetDate(matter, todayIso);
  const completed = isScheduleItemCompleted(matter, targetDate);
  const recurring = isRecurringItem(matter);
  const repeatLabel = recurring ? formatRepeatSummary(matter, lang) : "";
  const reminder = effectiveItemReminder(matter);
  const reminderEnabled = hasActiveReminderRules(reminder);
  const tone = matter.tone || "normal";

  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return (
    <section
      className="matter-card"
      data-tone={tone}
      data-completed={completed ? "true" : undefined}
      aria-label={matter.title || tr("事项")}
      onDoubleClick={(e) => {
        if (!onEdit) return;
        e.stopPropagation();
        onEdit();
      }}
    >
      <header className="matter-head">
        <CalendarCheck size={15} aria-hidden="true" />
        <span className="matter-kind-label">{tr("事项")}</span>
        <span className="matter-tone-pill" data-tone={tone}>
          {tr(SCHEDULE_TONE_LABELS[tone])}
        </span>
        {onEdit && (
          <button
            type="button"
            className="matter-edit-btn"
            aria-label={tr("编辑事项")}
            title={tr("编辑事项")}
            onPointerDown={stop}
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
            onDoubleClick={stop}
          >
            <Pencil size={13} />
          </button>
        )}
      </header>
      <div className="matter-body">
        {matter.checkable !== false && (
          <input
            type="checkbox"
            className="schedule-item-check matter-check"
            checked={completed}
            disabled={!onChange}
            aria-label={tr("完成事项 {0}", matter.title)}
            onPointerDown={stop}
            onClick={stop}
            onDoubleClick={stop}
            onKeyDown={stop}
            onChange={() => {
              if (!onChange) return;
              onChange(JSON.stringify(toggleMatterCompleted(matter, targetDate)));
            }}
          />
        )}
        <div className="matter-body-text">
          <div className="matter-title">{matter.title}</div>
          {matter.details && (
            <div className="matter-details">{matter.details}</div>
          )}
        </div>
      </div>
      <div className="matter-meta">
        <span className="matter-meta-pill">
          <CalendarDays size={12} aria-hidden="true" />
          <span>{formatDateRange(matter.date, matter.endDate, lang)}</span>
        </span>
        {matter.time && (
          <span className="matter-meta-pill">
            <Clock size={12} aria-hidden="true" />
            <span>{matter.time}</span>
          </span>
        )}
        {recurring && (
          <span className="matter-meta-pill">
            <Repeat size={12} aria-hidden="true" />
            <span>
              {repeatLabel}
              {matter.repeatUntil
                ? ` · ${tr("至 {0}", matter.repeatUntil)}`
                : ""}
            </span>
          </span>
        )}
        <span className="matter-meta-pill">
          {reminderEnabled ? (
            <Bell size={12} aria-hidden="true" />
          ) : (
            <BellOff size={12} aria-hidden="true" />
          )}
          <span>
            {reminderEnabled
              ? formatReminderLead(reminder, lang)
              : tr("提醒：已关闭")}
          </span>
        </span>
      </div>
    </section>
  );
}
