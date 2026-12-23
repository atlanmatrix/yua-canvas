import { useState, type KeyboardEvent } from "react";
import { Briefcase, CalendarOff, Clock, MapPin, Receipt, Users } from "lucide-react";
import { CanvasContextMenu, MenuSection } from "./CanvasContextMenu";
import { t as tr } from "./i18n";
import { CalendarDays, Plus, RotateCcw } from "./icons";
import { isImeEvent } from "./menuKeyboard";
import {
  formatFullDate,
  SCHEDULE_HALF_DAY_TIMES,
  type ScheduleHalfDay,
  type SchedulePresetKind,
} from "./scheduleData";

function onSegmentKeyDown(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault();
  e.stopPropagation();
  const buttons = [
    ...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"),
  ];
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0 || !buttons.length) return;
  const next =
    (index + (e.key === "ArrowLeft" ? -1 : 1) + buttons.length) %
    buttons.length;
  buttons[next]?.focus();
}

export function ScheduleCellContextMenu({
  dateIso,
  x,
  y,
  lang,
  onAddPreset,
  onNewMeeting,
  onNewSchedule,
  onOpenDayModal,
}: {
  dateIso: string;
  x: number;
  y: number;
  lang: "zh-CN" | "en-US";
  onAddPreset: (
    kind: SchedulePresetKind,
    halfDay?: ScheduleHalfDay,
    location?: string,
    extra?: { amount?: number; note?: string },
  ) => void;
  onNewMeeting: () => void;
  onNewSchedule: () => void;
  onOpenDayModal: () => void;
}) {
  const [tripLocation, setTripLocation] = useState("");
  const [reimbNote, setReimbNote] = useState("");
  const [reimbAmount, setReimbAmount] = useState("");

  const submitReimbursement = () => {
    const trimmedAmt = reimbAmount.trim();
    const parsedAmt = trimmedAmt ? Number(trimmedAmt) : undefined;
    const validAmt =
      parsedAmt !== undefined && Number.isFinite(parsedAmt) && parsedAmt >= 0
        ? parsedAmt
        : undefined;
    onAddPreset("reimbursement", undefined, undefined, {
      amount: validAmt,
      note: reimbNote,
    });
  };

  const renderHalfDaySegments = (
    kind: Exclude<SchedulePresetKind, "overtime" | "reimbursement">,
    labels: Record<ScheduleHalfDay, string>,
    withLocation = false,
  ) => (
    <div className="schedule-preset-segments" onKeyDown={onSegmentKeyDown}>
      <button
        type="button"
        className="schedule-preset-seg-btn"
        role="menuitem"
        aria-label={tr(labels.am)}
        title={SCHEDULE_HALF_DAY_TIMES.am}
        onClick={() =>
          onAddPreset(kind, "am", withLocation ? tripLocation : undefined)
        }
      >
        {tr("上半天")}
      </button>
      <button
        type="button"
        className="schedule-preset-seg-btn"
        role="menuitem"
        aria-label={tr(labels.pm)}
        title={SCHEDULE_HALF_DAY_TIMES.pm}
        onClick={() =>
          onAddPreset(kind, "pm", withLocation ? tripLocation : undefined)
        }
      >
        {tr("下半天")}
      </button>
      <button
        type="button"
        className="schedule-preset-seg-btn"
        role="menuitem"
        aria-label={tr(labels.allDay)}
        title={tr("全天")}
        onClick={() =>
          onAddPreset(kind, "allDay", withLocation ? tripLocation : undefined)
        }
      >
        {tr("全天")}
      </button>
    </div>
  );

  return (
    <CanvasContextMenu x={x} y={y}>
      <div className="schedule-cell-menu" data-date={dateIso}>
        <div className="schedule-cell-menu-header">
          <CalendarDays size={13} aria-hidden="true" />
          <span>{formatFullDate(dateIso, lang)}</span>
        </div>
        <MenuSection label={tr("快捷添加")}>
          <div className="schedule-cell-menu-heading" aria-hidden="true">
            {tr("快捷添加")}
          </div>

          <div
            className="schedule-preset-card"
            data-preset="trip"
            role="group"
            aria-label={tr("出差")}
          >
            <div className="schedule-preset-card-head">
              <span className="schedule-preset-title">
                <Briefcase size={13} aria-hidden="true" />
                <span>{tr("出差")}</span>
              </span>
            </div>
            <div className="schedule-preset-location-wrap">
              <MapPin
                size={12}
                className="schedule-preset-location-icon"
                aria-hidden="true"
              />
              <input
                type="text"
                className="schedule-preset-location-input"
                aria-label={tr("出差地点")}
                placeholder={tr("输入出差地点（可选）")}
                maxLength={60}
                value={tripLocation}
                onChange={(e) => setTripLocation(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !isImeEvent(e)) {
                    e.preventDefault();
                    e.stopPropagation();
                    onAddPreset("trip", "allDay", tripLocation);
                  }
                }}
              />
            </div>
            {renderHalfDaySegments(
              "trip",
              {
                am: "出差（上半天）",
                pm: "出差（下半天）",
                allDay: "出差（全天）",
              },
              true,
            )}
          </div>

          <div
            className="schedule-preset-row"
            data-preset="comp-leave"
            role="group"
            aria-label={tr("调休")}
          >
            <span className="schedule-preset-title">
              <RotateCcw size={13} aria-hidden="true" />
              <span>{tr("调休")}</span>
            </span>
            {renderHalfDaySegments("comp-leave", {
              am: "调休（上半天）",
              pm: "调休（下半天）",
              allDay: "调休（全天）",
            })}
          </div>

          <div
            className="schedule-preset-row"
            data-preset="leave"
            role="group"
            aria-label={tr("请假")}
          >
            <span className="schedule-preset-title">
              <CalendarOff size={13} aria-hidden="true" />
              <span>{tr("请假")}</span>
            </span>
            {renderHalfDaySegments("leave", {
              am: "请假（上半天）",
              pm: "请假（下半天）",
              allDay: "请假（全天）",
            })}
          </div>

          <div
            className="schedule-preset-card"
            data-preset="reimbursement"
            role="group"
            aria-label={tr("报销")}
          >
            <div className="schedule-preset-card-head">
              <span className="schedule-preset-title">
                <Receipt size={13} aria-hidden="true" />
                <span>{tr("报销")}</span>
              </span>
              <span className="schedule-preset-hint" aria-hidden="true">
                {tr("自动跨日至当天")}
              </span>
            </div>
            <input
              type="text"
              className="schedule-preset-reimb-input"
              aria-label={tr("报销事项")}
              placeholder={tr("报销事项（可选）")}
              maxLength={60}
              value={reimbNote}
              onChange={(e) => setReimbNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isImeEvent(e)) {
                  e.preventDefault();
                  e.stopPropagation();
                  submitReimbursement();
                }
              }}
            />
            <div className="schedule-preset-reimb-row">
              <div className="schedule-preset-amount-wrap">
                <span className="schedule-preset-amount-prefix" aria-hidden="true">
                  ¥
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="schedule-preset-location-input schedule-preset-amount-input"
                  aria-label={tr("报销金额")}
                  placeholder={tr("金额（可选）")}
                  value={reimbAmount}
                  onChange={(e) => setReimbAmount(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isImeEvent(e)) {
                      e.preventDefault();
                      e.stopPropagation();
                      submitReimbursement();
                    }
                  }}
                />
              </div>
              <button
                type="button"
                className="schedule-preset-reimb-add-btn"
                role="menuitem"
                aria-label={tr("添加报销")}
                onClick={submitReimbursement}
              >
                {tr("添加")}
              </button>
            </div>
          </div>

          <button
            type="button"
            className="schedule-preset-direct-btn"
            data-preset="meeting"
            role="menuitem"
            aria-label={tr("会议")}
            onClick={onNewMeeting}
          >
            <Users size={14} aria-hidden="true" />
            <span>{tr("会议")}</span>
            <span className="schedule-preset-hint" aria-hidden="true">
              {tr("提前 15 分钟")}
            </span>
          </button>

          <button
            type="button"
            className="schedule-preset-direct-btn"
            data-preset="overtime"
            role="menuitem"
            onClick={() => onAddPreset("overtime")}
          >
            <Clock size={14} aria-hidden="true" />
            <span>{tr("加班")}</span>
          </button>
        </MenuSection>

        <MenuSection label={tr("日程操作")}>
          <button type="button" role="menuitem" onClick={onNewSchedule}>
            <Plus size={14} aria-hidden="true" />
            <span>{tr("新建日程")}</span>
          </button>
          <button type="button" role="menuitem" onClick={onOpenDayModal}>
            <CalendarDays size={14} aria-hidden="true" />
            <span>{tr("查看当日日程")}</span>
          </button>
        </MenuSection>
      </div>
    </CanvasContextMenu>
  );
}
