import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles } from "lucide-react";
import { Trash2, X } from "./icons";
import { t as tr, usePreferences } from "./i18n";
import { DatePickerField, TimeRangePickerField } from "./DateTimePickers";
import { ModalBackdrop } from "./ModalBackdrop";
import { SelectField } from "./SelectField";
import {
  addDaysIso,
  DEFAULT_SCHEDULE_REMINDER_RULES,
  defaultTimeRange,
  formatIsoDate,
  isValidIsoDate,
  normalizeAdvanceValue,
  normalizeReimbursement,
  normalizeReimbursementAmount,
  normalizeRepeatWeekdays,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUSES,
  SCHEDULE_IMPORTANCE_OPTIONS,
  SCHEDULE_REMINDER_UNIT_LABELS,
  SCHEDULE_REMINDER_UNITS,
  SCHEDULE_REPEAT_LABELS,
  SCHEDULE_REPEAT_MODES,
  SCHEDULE_TONE_LABELS,
  setReimbursementStatusOnDate,
  SUNDAY_FIRST_WEEKDAY_INDICES,
  WEEKDAY_NAMES_EN,
  WEEKDAY_NAMES_ZH,
  weekdayIndexIso,
  type ReimbursementStatus,
  type ScheduleItem,
  type SchedulePresetKind,
  type ScheduleReimbursement,
  type ScheduleReminderRules,
  type ScheduleReminderUnit,
  type ScheduleRepeat,
  type ScheduleTone,
} from "./scheduleData";
import {
  formatParsedCandidateLabel,
  parseDateTimeCandidates,
  type ParsedDateTimeCandidate,
} from "./scheduleTextParser";
import { locale } from "./i18n";

export type ScheduleItemDraftInput = {
  id?: string;
  date: string;
  endDate?: string;
  time: string;
  title: string;
  details?: string;
  tone?: ScheduleTone;
  repeat?: ScheduleRepeat;
  repeatWeekdays?: number[];
  repeatUntil?: string;
  checkable?: boolean;
  reminder?: ScheduleReminderRules;
  presetKind?: SchedulePresetKind;
  reimbursement?: ScheduleReimbursement;
};

export type ScheduleItemSavePayload = {
  id?: string;
  date: string;
  endDate?: string;
  time: string;
  title: string;
  details?: string;
  tone: ScheduleTone;
  repeat?: ScheduleRepeat;
  repeatWeekdays?: number[];
  repeatUntil?: string;
  checkable: boolean;
  reminder: ScheduleReminderRules;
  presetKind?: SchedulePresetKind;
  reimbursement?: ScheduleReimbursement;
};

type ItemDraftState = {
  id?: string;
  date: string;
  crossDay: boolean;
  endDate: string;
  time: string;
  title: string;
  details: string;
  tone: ScheduleTone;
  repeat: ScheduleRepeat;
  repeatWeekdays: number[];
  repeatUntil: string;
  checkable: boolean;
  reminder: ScheduleReminderRules;
  isReimbursement: boolean;
  reimbursementAmount: string;
  reimbursementStatus: ReimbursementStatus;
  existingReimbursement?: ScheduleReimbursement;
  presetKind?: SchedulePresetKind;
  appliedCandidateKey?: string;
  autoAppliedLabel?: string;
};

function normalizeDraftTone(tone?: ScheduleTone): ScheduleTone {
  if (!tone || tone === "muted") return tone === "muted" ? "note" : "normal";
  return tone;
}

function createInitialDraft(
  mode: "schedule" | "matter",
  initial: ScheduleItemDraftInput | undefined,
  defaultDate: string | undefined,
  defaultEndDate: string | undefined,
  now: Date,
): ItemDraftState {
  if (initial) {
    const parseSource = [initial.title, initial.details].filter(Boolean).join("\n");
    const existingCandidates = parseDateTimeCandidates(parseSource, now);
    const hasReimbursement = Boolean(initial.reimbursement);
    const hasCrossDay =
      !hasReimbursement && !!(initial.endDate && initial.endDate > initial.date);
    return {
      id: initial.id,
      date: initial.date,
      crossDay: hasCrossDay,
      endDate: hasCrossDay ? initial.endDate! : "",
      time: initial.time,
      title: initial.title,
      details: initial.details || "",
      tone: normalizeDraftTone(initial.tone),
      repeat: hasReimbursement ? "none" : initial.repeat || "none",
      repeatWeekdays: initial.repeatWeekdays?.length
        ? [...initial.repeatWeekdays]
        : [weekdayIndexIso(initial.date)],
      repeatUntil: hasReimbursement ? "" : initial.repeatUntil || "",
      checkable: hasReimbursement
        ? false
        : initial.checkable !== undefined
          ? initial.checkable
          : true,
      reminder: initial.reminder
        ? { ...initial.reminder }
        : { ...DEFAULT_SCHEDULE_REMINDER_RULES },
      isReimbursement: hasReimbursement,
      reimbursementAmount:
        initial.reimbursement?.amount !== undefined
          ? String(initial.reimbursement.amount)
          : "",
      reimbursementStatus: initial.reimbursement?.status ?? "unsubmitted",
      existingReimbursement: initial.reimbursement,
      presetKind: initial.presetKind,
      appliedCandidateKey:
        existingCandidates.length === 1 ? existingCandidates[0].key : undefined,
    };
  }
  const openedAt = new Date();
  const initialDate = defaultDate || formatIsoDate(openedAt);
  const hasDraggedRange = Boolean(
    defaultEndDate && defaultEndDate > initialDate,
  );
  return {
    date: initialDate,
    crossDay: hasDraggedRange,
    endDate: hasDraggedRange ? defaultEndDate! : "",
    time: hasDraggedRange ? tr("全天") : defaultTimeRange(openedAt),
    title: "",
    details: "",
    tone: "normal",
    repeat: "none",
    repeatWeekdays: [weekdayIndexIso(initialDate)],
    repeatUntil: "",
    checkable: true,
    reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES },
    isReimbursement: false,
    reimbursementAmount: "",
    reimbursementStatus: "unsubmitted",
  };
}

export function ScheduleItemEditor({
  mode,
  preset,
  initial,
  defaultDate,
  defaultEndDate,
  now,
  onSave,
  onDelete,
  onClose,
}: {
  mode: "schedule" | "matter";
  preset?: "meeting";
  initial?: ScheduleItemDraftInput;
  defaultDate?: string;
  defaultEndDate?: string;
  now: Date;
  onSave: (payload: ScheduleItemSavePayload) => void | Promise<void>;
  onDelete?: () => void;
  onClose: () => void;
}) {
  usePreferences();
  const lang = locale();
  const weekdayLabels = lang === "en-US" ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_ZH;
  const isMatter = mode === "matter";

  const [draft, setDraft] = useState<ItemDraftState>(() =>
    createInitialDraft(mode, initial, defaultDate, defaultEndDate, now),
  );
  const [draftError, setDraftError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (preset === "meeting" && !initial?.id) {
      titleInputRef.current?.select();
    }
  }, [preset, initial?.id]);

  const isEdit = !!draft.id;
  const isDraggedCrossDayNew =
    !isMatter &&
    !isEdit &&
    Boolean(defaultEndDate && defaultEndDate > (defaultDate || ""));
  const headingLabel = tr(
    isMatter
      ? isEdit
        ? "编辑事项"
        : "新建事项"
      : isEdit
        ? "编辑日程"
        : preset === "meeting"
          ? "新建会议"
          : isDraggedCrossDayNew
            ? "新建跨日期任务"
            : "新建日程",
  );
  const dateAriaLabel = tr(isMatter ? "事项日期" : "日程日期");
  const endDateAriaLabel = tr(isMatter ? "事项结束日期" : "日程结束日期");
  const toneAriaLabel = tr(isMatter ? "事项重要性" : "日程重要性");
  const titleLabel = tr("标题");
  const detailsLabel = tr("详情");
  const titlePlaceholder = tr(
    isMatter
      ? "输入事项标题（支持自动识别日期和时间）"
      : "输入日程标题（支持自动识别日期和时间）",
  );
  const detailsPlaceholder = tr("可选详情描述或链接（点击详情气泡复制或 ⌘/Ctrl + 点击打开）");
  const emptyTitleError = tr(isMatter ? "请输入事项标题" : "请输入日程标题");
  const deleteLabel = tr(isMatter ? "删除事项" : "删除日程");
  const saveLabel = tr(isMatter ? "保存事项" : "保存日程");

  const applyCandidateToDraft = (
    current: ItemDraftState,
    candidate: ParsedDateTimeCandidate,
    auto = false,
  ): ItemDraftState => {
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
    const nextTime =
      candidate.time !== undefined ? candidate.time : current.time;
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

  const applySmartDetection = (
    prev: ItemDraftState,
    nextTitle: string,
    nextDetails: string,
  ): ItemDraftState => {
    const updated: ItemDraftState = {
      ...prev,
      title: nextTitle,
      details: nextDetails,
    };
    const combined = [nextTitle, nextDetails].filter(Boolean).join("\n");
    const candidates = parseDateTimeCandidates(combined, now);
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
  };

  const handleTitleChange = (nextTitle: string) => {
    setDraftError(null);
    setDraft((prev) => applySmartDetection(prev, nextTitle, prev.details));
  };

  const handleDetailsChange = (nextDetails: string) => {
    setDraftError(null);
    setDraft((prev) => applySmartDetection(prev, prev.title, nextDetails));
  };

  const parsedCandidates = useMemo(
    () =>
      parseDateTimeCandidates(
        [draft.title, draft.details].filter(Boolean).join("\n"),
        now,
      ),
    [draft.title, draft.details, now],
  );

  const handleSubmit = async () => {
    const title = draft.title.trim();
    if (!title) {
      setDraftError(emptyTitleError);
      return;
    }
    const isReimb = !isMatter && draft.isReimbursement;
    let reimbursementPayload: ScheduleReimbursement | undefined;
    if (isReimb) {
      const trimmedAmt = draft.reimbursementAmount.trim();
      let parsedAmount: number | undefined;
      if (trimmedAmt !== "") {
        const n = Number(trimmedAmt);
        if (!Number.isFinite(n) || n < 0 || n > 1e12) {
          setDraftError(tr("请输入有效的报销金额"));
          return;
        }
        parsedAmount = normalizeReimbursementAmount(n);
      }
      const todayIso = formatIsoDate(now);
      const baseHistory = draft.existingReimbursement?.history?.length
        ? draft.existingReimbursement.history.map((e) => ({
            date: e.date < draft.date ? draft.date : e.date,
            status: e.status,
          }))
        : [{ date: draft.date, status: draft.reimbursementStatus }];
      const baseReimb =
        normalizeReimbursement(
          {
            ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
            status: draft.existingReimbursement?.status ?? draft.reimbursementStatus,
            history: baseHistory,
            ...(draft.existingReimbursement?.paidDate
              ? {
                  paidDate:
                    draft.existingReimbursement.paidDate < draft.date
                      ? draft.date
                      : draft.existingReimbursement.paidDate,
                }
              : {}),
          },
          draft.date,
        ) || {
          ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
          status: draft.reimbursementStatus,
          history: [{ date: draft.date, status: draft.reimbursementStatus }],
        };
      const existingStatus = draft.existingReimbursement?.status;
      if (
        !draft.existingReimbursement ||
        existingStatus !== draft.reimbursementStatus
      ) {
        const targetDate =
          draft.reimbursementStatus === "paid"
            ? draft.existingReimbursement
              ? todayIso >= draft.date
                ? todayIso
                : draft.date
              : draft.date
            : draft.date;
        const tempItem: ScheduleItem = {
          id: draft.id || "tmp",
          date: draft.date,
          time: draft.time.trim(),
          title,
          tone: draft.tone,
          presetKind: "reimbursement",
          reimbursement: baseReimb,
        };
        reimbursementPayload = setReimbursementStatusOnDate(
          tempItem,
          targetDate,
          draft.reimbursementStatus,
          todayIso,
        ).reimbursement;
      } else {
        reimbursementPayload = baseReimb;
      }
    }

    const endDateTrimmed = !isReimb && draft.crossDay ? draft.endDate.trim() : "";
    if (!isReimb && draft.crossDay) {
      if (!isValidIsoDate(endDateTrimmed) || endDateTrimmed < draft.date) {
        setDraftError(tr("结束日期不能早于开始日期"));
        return;
      }
    }
    const repeat = !isReimb && draft.repeat !== "none" ? draft.repeat : undefined;
    const untilTrimmed = draft.repeatUntil.trim();
    if (repeat && untilTrimmed) {
      if (!isValidIsoDate(untilTrimmed) || untilTrimmed < draft.date) {
        setDraftError(tr("结束日期不能早于开始日期"));
        return;
      }
    }
    const detailsTrimmed = draft.details.trim();
    const itemReminder: ScheduleReminderRules = {
      enabled: draft.reminder.enabled,
      advanceValue: normalizeAdvanceValue(draft.reminder.advanceValue),
      advanceUnit: draft.reminder.advanceUnit,
      ...(draft.reminder.once ? { once: true } : {}),
    };
    const payload: ScheduleItemSavePayload = {
      ...(draft.id ? { id: draft.id } : {}),
      date: draft.date,
      ...(!isReimb && draft.crossDay && endDateTrimmed > draft.date
        ? { endDate: endDateTrimmed }
        : {}),
      time: draft.time.trim(),
      title,
      ...(detailsTrimmed ? { details: detailsTrimmed } : {}),
      tone: isReimb ? "normal" : draft.tone,
      ...(repeat
        ? {
            repeat,
            ...(repeat === "weekly"
              ? {
                  repeatWeekdays: normalizeRepeatWeekdays(
                    draft.repeatWeekdays,
                  ) || [weekdayIndexIso(draft.date)],
                }
              : {}),
            ...(untilTrimmed ? { repeatUntil: untilTrimmed } : {}),
          }
        : {}),
      checkable: isReimb ? false : draft.checkable,
      reminder: itemReminder,
      ...(isReimb && reimbursementPayload
        ? { presetKind: "reimbursement", reimbursement: reimbursementPayload }
        : draft.presetKind && draft.presetKind !== "reimbursement"
          ? { presetKind: draft.presetKind }
          : {}),
    };
    await onSave(payload);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <ModalBackdrop
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <form
        className="modal schedule-editor-form"
        role="form"
        aria-label={headingLabel}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <div className="modal-heading schedule-editor-head">
          <h2>{headingLabel}</h2>
          <button
            type="button"
            aria-label={tr("关闭")}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <label>
          {titleLabel}
          <input
            ref={titleInputRef}
            type="text"
            aria-label={titleLabel}
            required
            autoFocus
            maxLength={2000}
            placeholder={titlePlaceholder}
            value={draft.title}
            onChange={(e) => handleTitleChange(e.target.value)}
          />
        </label>
        <label>
          {detailsLabel}
          <textarea
            aria-label={detailsLabel}
            maxLength={4000}
            placeholder={detailsPlaceholder}
            value={draft.details}
            onChange={(e) => handleDetailsChange(e.target.value)}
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
                        applyCandidateToDraft(prev, cand, false),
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
        <div className="schedule-editor-row">
          <DatePickerField
            label={tr(
              draft.crossDay || draft.repeat !== "none" ? "开始日期" : "日期",
            )}
            ariaLabel={dateAriaLabel}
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
          <TimeRangePickerField
            label={tr("时间")}
            ariaLabel={tr("时间")}
            compact
            placement="popover"
            value={draft.time}
            onChange={(time) => setDraft({ ...draft, time })}
          />
        </div>
        {!draft.isReimbursement && draft.crossDay && (
          <div className="schedule-editor-crossday-box">
            <DatePickerField
              label={tr("结束日期")}
              ariaLabel={endDateAriaLabel}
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
        {!isMatter && draft.isReimbursement ? (
          <div className="schedule-editor-reimbursement-box">
            <div className="schedule-editor-row">
              <label className="schedule-editor-field">
                {tr("报销金额")}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label={tr("报销金额")}
                  placeholder={tr("可选，如 328.50")}
                  value={draft.reimbursementAmount}
                  onChange={(e) => {
                    setDraftError(null);
                    setDraft({
                      ...draft,
                      reimbursementAmount: e.target.value,
                    });
                  }}
                />
              </label>
              <SelectField
                label={tr("报销状态")}
                ariaLabel={tr("报销状态")}
                compact
                placement="popover"
                value={draft.reimbursementStatus}
                options={REIMBURSEMENT_STATUSES.map((st) => ({
                  value: st,
                  label: tr(REIMBURSEMENT_STATUS_LABELS[st]),
                }))}
                onChange={(st) =>
                  setDraft({
                    ...draft,
                    reimbursementStatus: st as ReimbursementStatus,
                  })
                }
              />
            </div>
            <p className="schedule-editor-reimbursement-hint">
              {tr("未设置为“已发放”前，将自动从开始日期跨日延伸至当天")}
            </p>
          </div>
        ) : (
          <>
            <div className="schedule-editor-row">
              <SelectField
                label={tr("重要性")}
                ariaLabel={toneAriaLabel}
                compact
                placement="popover"
                value={draft.tone}
                options={SCHEDULE_IMPORTANCE_OPTIONS.map((tone) => ({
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
              <SelectField
                label={tr("重复")}
                ariaLabel={tr("重复频率")}
                compact
                placement="popover"
                value={draft.repeat}
                options={SCHEDULE_REPEAT_MODES.map((modeOption) => ({
                  value: modeOption,
                  label: tr(SCHEDULE_REPEAT_LABELS[modeOption]),
                }))}
                onChange={(value) => {
                  setDraftError(null);
                  const nextRepeat = value as ScheduleRepeat;
                  setDraft({
                    ...draft,
                    repeat: nextRepeat,
                    repeatWeekdays:
                      nextRepeat === "weekly" && draft.repeatWeekdays.length === 0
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
                      {SUNDAY_FIRST_WEEKDAY_INDICES.map((dow) => {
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
                              if (has && draft.repeatWeekdays.length === 1) return;
                              const next = has
                                ? draft.repeatWeekdays.filter((d) => d !== dow)
                                : [...draft.repeatWeekdays, dow];
                              setDraft({
                                ...draft,
                                repeatWeekdays: normalizeRepeatWeekdays(next) || [
                                  dow,
                                ],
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
          </>
        )}
        <div className="schedule-editor-option">
          {!isMatter && (
            <label>
              <input
                type="checkbox"
                checked={draft.isReimbursement}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDraftError(null);
                  setDraft((prev) => ({
                    ...prev,
                    isReimbursement: checked,
                    ...(checked
                      ? {
                          title: prev.title.trim() ? prev.title : tr("报销"),
                          crossDay: false,
                          endDate: "",
                          repeat: "none",
                          repeatUntil: "",
                          checkable: false,
                          time: prev.id ? prev.time : "",
                          reminder: prev.id
                            ? prev.reminder
                            : { ...prev.reminder, enabled: false },
                          presetKind: "reimbursement",
                        }
                      : {
                          checkable: true,
                          presetKind:
                            prev.presetKind === "reimbursement"
                              ? undefined
                              : prev.presetKind,
                        }),
                  }));
                }}
              />
              {tr("报销")}
            </label>
          )}
          {isMatter && (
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
          )}
          {!draft.isReimbursement && (
            <label>
              <input
                type="checkbox"
                checked={draft.checkable}
                onChange={(e) =>
                  setDraft({ ...draft, checkable: e.target.checked })
                }
              />
              {tr("需确认完成")}
            </label>
          )}
        </div>
        <div className="schedule-editor-rules">
          <span>{tr("提醒")}</span>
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
          <label
            className="schedule-rule-once"
            data-disabled={!draft.reminder.enabled ? "true" : undefined}
            inert={!draft.reminder.enabled}
          >
            <input
              type="checkbox"
              checked={!!draft.reminder.once}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  reminder: {
                    ...draft.reminder,
                    once: e.target.checked ? true : undefined,
                  },
                })
              }
            />
            {tr("仅提醒一次")}
          </label>
        </div>
        {draftError && (
          <p className="schedule-editor-error" role="alert">
            {draftError}
          </p>
        )}
        <div className="schedule-editor-actions">
          {draft.id && onDelete && (
            <button
              type="button"
              className="schedule-danger-btn"
              onClick={onDelete}
            >
              <Trash2 size={13} />
              {deleteLabel}
            </button>
          )}
          <button type="button" onClick={onClose}>
            {tr("取消")}
          </button>
          <button type="submit" className="schedule-primary">
            {saveLabel}
          </button>
        </div>
      </form>
    </ModalBackdrop>,
    document.body,
  );
}
