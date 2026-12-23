import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock, Plus, Sparkles } from "lucide-react";
import { Trash2, X } from "./icons";
import { locale, t as tr, usePreferences } from "./i18n";
import { DatePickerField, TimeRangePickerField } from "./DateTimePickers";
import { ModalBackdrop } from "./ModalBackdrop";
import { SelectField } from "./SelectField";
import {
  addDaysIso,
  DEFAULT_MEETING_REMINDER_RULES,
  DEFAULT_SCHEDULE_REMINDER_RULES,
  defaultTimeRange,
  deriveTimeFromHalfDayRange,
  formatClockTime,
  formatFullDate,
  formatIsoDate,
  formatReimbursementAmount,
  hasUrlFeature,
  inferHalfDaySlotsFromItem,
  isHalfDayScheduleKind,
  isSwitchableScheduleKind,
  isValidIsoDate,
  normalizeAdvanceValue,
  normalizeReimbursement,
  normalizeReimbursementAmount,
  normalizeRepeatWeekdays,
  parseStartMinutes,
  REIMBURSEMENT_STATUS_LABELS,
  REIMBURSEMENT_STATUSES,
  REIMBURSEMENT_TYPE_LABELS,
  REIMBURSEMENT_TYPES,
  resolveScheduleItemKind,
  SCHEDULE_HALF_DAY_SLOT_LABELS,
  SCHEDULE_HALF_DAY_SLOTS,
  SCHEDULE_IMPORTANCE_OPTIONS,
  SCHEDULE_ITEM_KINDS,
  SCHEDULE_KIND_LABELS,
  SCHEDULE_PRESET_KINDS,
  SCHEDULE_REMINDER_UNIT_LABELS,
  SCHEDULE_REMINDER_UNITS,
  SCHEDULE_REPEAT_LABELS,
  SCHEDULE_REPEAT_MODES,
  SCHEDULE_TONE_LABELS,
  scheduleKindBadgeChar,
  setReimbursementStatusOnDate,
  sumReimbursementAmounts,
  SUNDAY_FIRST_WEEKDAY_INDICES,
  SWITCHABLE_SCHEDULE_KINDS,
  WEEKDAY_NAMES_EN,
  WEEKDAY_NAMES_ZH,
  weekdayIndexIso,
  type ReimbursementAmountEntry,
  type ReimbursementStatus,
  type ReimbursementType,
  type ScheduleHalfDaySlot,
  type ScheduleItem,
  type ScheduleItemKind,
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

export type ScheduleItemDraftInput = {
  id?: string;
  kind?: ScheduleItemKind;
  date: string;
  endDate?: string;
  startHalf?: ScheduleHalfDaySlot;
  endHalf?: ScheduleHalfDaySlot;
  location?: string;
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
  meetingCardId?: string;
};

export type ScheduleItemSavePayload = {
  id?: string;
  kind?: ScheduleItemKind;
  date: string;
  endDate?: string;
  startHalf?: ScheduleHalfDaySlot;
  endHalf?: ScheduleHalfDaySlot;
  location?: string;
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

type ReimbursementAmountDraftRow = {
  id: string;
  label: string;
  amount: string;
};

let amountRowSeq = 0;
function makeAmountRowId(): string {
  amountRowSeq += 1;
  return `amt-${Date.now().toString(36)}-${amountRowSeq}`;
}

function formatStartOnlyFromTime(time: string): string {
  const mins = parseStartMinutes(time);
  if (mins === undefined || mins < 0) return "";
  const h = String(Math.floor(mins / 60) % 24).padStart(2, "0");
  const m = String(mins % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function defaultToneForKind(kind: ScheduleItemKind): ScheduleTone {
  switch (kind) {
    case "overtime":
      return "danger";
    case "trip":
      return "info";
    case "leave":
    case "comp-leave":
      return "muted";
    default:
      return "normal";
  }
}

type ItemDraftState = {
  id?: string;
  kind: ScheduleItemKind;
  initialKind?: ScheduleItemKind;
  date: string;
  crossDay: boolean;
  endDate: string;
  startHalf: ScheduleHalfDaySlot;
  endHalf: ScheduleHalfDaySlot;
  location: string;
  time: string;
  title: string;
  details: string;
  tone: ScheduleTone;
  repeat: ScheduleRepeat;
  repeatWeekdays: number[];
  repeatUntil: string;
  checkable: boolean;
  reminder: ScheduleReminderRules;
  reimbursementType: ReimbursementType;
  linkedTripId: string;
  reimbursementAmounts: ReimbursementAmountDraftRow[];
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

function initialAmountRowsFromReimbursement(
  reimb?: ScheduleReimbursement,
): ReimbursementAmountDraftRow[] {
  if (reimb?.amounts && reimb.amounts.length > 0) {
    return reimb.amounts.map((entry) => ({
      id: entry.id || makeAmountRowId(),
      label: entry.label || "",
      amount: String(entry.amount),
    }));
  }
  if (reimb?.amount !== undefined) {
    return [{ id: makeAmountRowId(), label: "", amount: String(reimb.amount) }];
  }
  return [{ id: makeAmountRowId(), label: "", amount: "" }];
}

function createInitialDraft(
  mode: "schedule" | "matter",
  preset: "meeting" | undefined,
  initial: ScheduleItemDraftInput | undefined,
  defaultDate: string | undefined,
  defaultEndDate: string | undefined,
  defaultKindProp: ScheduleItemKind | undefined,
  now: Date,
): ItemDraftState {
  if (initial) {
    const parseSource = [initial.title, initial.details].filter(Boolean).join("\n");
    const existingCandidates = parseDateTimeCandidates(parseSource, now);
    const resolvedKind: ScheduleItemKind =
      mode === "matter"
        ? "reminder"
        : preset === "meeting" && !initial.id && !initial.kind
          ? "meeting"
          : resolveScheduleItemKind(initial);
    const isReimb = mode !== "matter" && resolvedKind === "reimbursement";
    const isHalfDay = mode !== "matter" && isHalfDayScheduleKind(resolvedKind);
    const hasCrossDay =
      !isReimb && !!(initial.endDate && initial.endDate > initial.date);
    const halfSlots = inferHalfDaySlotsFromItem(initial);
    const initialEndDate = isHalfDay
      ? hasCrossDay
        ? initial.endDate!
        : initial.date
      : hasCrossDay
        ? initial.endDate!
        : "";
    return {
      id: initial.id,
      kind: resolvedKind,
      initialKind: initial.id ? resolvedKind : undefined,
      date: initial.date,
      crossDay: hasCrossDay,
      endDate: initialEndDate,
      startHalf: halfSlots.startHalf,
      endHalf: halfSlots.endHalf,
      location: initial.location || "",
      time:
        resolvedKind === "meeting" && mode !== "matter"
          ? formatStartOnlyFromTime(initial.time) || initial.time
          : initial.time,
      title: initial.title,
      details: initial.details || "",
      tone: normalizeDraftTone(initial.tone),
      repeat: isReimb ? "none" : initial.repeat || "none",
      repeatWeekdays: initial.repeatWeekdays?.length
        ? [...initial.repeatWeekdays]
        : [weekdayIndexIso(initial.date)],
      repeatUntil: isReimb ? "" : initial.repeatUntil || "",
      checkable: isReimb
        ? false
        : resolvedKind === "todo"
          ? true
          : resolvedKind === "record"
            ? false
            : initial.checkable !== undefined
              ? initial.checkable
              : true,
      reminder: initial.reminder
        ? { ...initial.reminder }
        : resolvedKind === "meeting" && mode !== "matter"
          ? { ...DEFAULT_MEETING_REMINDER_RULES }
          : { ...DEFAULT_SCHEDULE_REMINDER_RULES },
      reimbursementType: initial.reimbursement?.reimbursementType ?? "general",
      linkedTripId: initial.reimbursement?.linkedTripId ?? "",
      reimbursementAmounts: initialAmountRowsFromReimbursement(
        initial.reimbursement,
      ),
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
  const defaultKind: ScheduleItemKind =
    mode === "matter"
      ? "reminder"
      : preset === "meeting"
        ? "meeting"
        : defaultKindProp || "reminder";
  const initialTone: ScheduleTone =
    defaultKind === "overtime"
      ? "danger"
      : defaultKind === "trip"
        ? "info"
        : "normal";
  return {
    kind: defaultKind,
    date: initialDate,
    crossDay:
      hasDraggedRange &&
      (defaultKind === "reminder" || isHalfDayScheduleKind(defaultKind)),
    endDate: hasDraggedRange
      ? defaultEndDate!
      : isHalfDayScheduleKind(defaultKind)
        ? initialDate
        : "",
    startHalf: "am",
    endHalf: "pm",
    location: "",
    time:
      defaultKind === "meeting"
        ? formatClockTime(openedAt)
        : defaultKind === "reminder"
          ? hasDraggedRange
            ? tr("全天")
            : defaultTimeRange(openedAt)
          : "",
    title: "",
    details: "",
    tone: initialTone,
    repeat: "none",
    repeatWeekdays: [weekdayIndexIso(initialDate)],
    repeatUntil: "",
    checkable: defaultKind === "reminder" || defaultKind === "todo",
    reminder:
      defaultKind === "meeting"
        ? { ...DEFAULT_MEETING_REMINDER_RULES }
        : { ...DEFAULT_SCHEDULE_REMINDER_RULES },
    reimbursementType: "general",
    linkedTripId: "",
    reimbursementAmounts: [{ id: makeAmountRowId(), label: "", amount: "" }],
    reimbursementStatus: "unsubmitted",
  };
}

export function ScheduleItemEditor({
  mode,
  preset,
  initial,
  defaultDate,
  defaultEndDate,
  defaultKind,
  tripItems = [],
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
  defaultKind?: ScheduleItemKind;
  tripItems?: ScheduleItem[];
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
    createInitialDraft(
      mode,
      preset,
      initial,
      defaultDate,
      defaultEndDate,
      defaultKind,
      now,
    ),
  );
  const [draftError, setDraftError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (preset === "meeting" && !initial?.id) {
      titleInputRef.current?.select();
    }
  }, [preset, initial?.id]);

  const isEdit = !!draft.id;
  const effectiveKind: ScheduleItemKind = isMatter ? "reminder" : draft.kind;
  const isReimb = !isMatter && effectiveKind === "reimbursement";
  const isHalfDay = !isMatter && isHalfDayScheduleKind(effectiveKind);
  const isMeeting = !isMatter && effectiveKind === "meeting";
  const isRecordOrTodo =
    !isMatter && (effectiveKind === "record" || effectiveKind === "todo");
  const isReminderOrMatter = isMatter || effectiveKind === "reminder";
  const showSmartDetection = isReminderOrMatter || isMeeting;

  const allowAllKindSwitch = !isMatter && hasUrlFeature("calendar");
  const baseInitialKind = draft.initialKind ?? draft.kind;
  const lockedKind =
    !isMatter &&
    isEdit &&
    !allowAllKindSwitch &&
    !isSwitchableScheduleKind(baseInitialKind);
  const allowedKinds: readonly ScheduleItemKind[] = isMatter
    ? []
    : !isEdit || allowAllKindSwitch
      ? SCHEDULE_ITEM_KINDS
      : isSwitchableScheduleKind(baseInitialKind)
        ? SWITCHABLE_SCHEDULE_KINDS
        : [];

  const isDraggedCrossDayNew =
    !isMatter &&
    !isEdit &&
    effectiveKind === "reminder" &&
    Boolean(defaultEndDate && defaultEndDate > (defaultDate || ""));
  const headingLabel = tr(
    isMatter
      ? isEdit
        ? "编辑事项"
        : "新建事项"
      : isEdit
        ? "编辑日程"
        : preset === "meeting" && effectiveKind === "meeting"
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
      : isReimb
        ? "报销事项（可选，默认使用报销类型）"
        : showSmartDetection
          ? "输入日程标题（支持自动识别日期和时间）"
          : "输入日程标题",
  );
  const detailsPlaceholder = tr(
    "可选详情描述或链接（点击详情气泡复制或 ⌘/Ctrl + 点击打开）",
  );
  const emptyTitleError = tr(isMatter ? "请输入事项标题" : "请输入日程标题");
  const deleteLabel = tr(isMatter ? "删除事项" : "删除日程");
  const saveLabel = tr(isMatter ? "保存事项" : "保存日程");

  const handleKindChange = (nextKind: ScheduleItemKind) => {
    if (isMatter || lockedKind || !allowedKinds.includes(nextKind)) return;
    setDraftError(null);
    setDraft((prev) => {
      if (prev.kind === nextKind) return prev;
      const next: ItemDraftState = {
        ...prev,
        kind: nextKind,
      };
      if (nextKind === "todo") {
        next.checkable = true;
      } else if (nextKind === "record") {
        next.checkable = false;
      } else if (nextKind === "reminder") {
        if (!prev.time) {
          next.time = prev.crossDay ? tr("全天") : defaultTimeRange(new Date());
        }
        next.checkable = true;
      } else if (isHalfDayScheduleKind(nextKind)) {
        next.endDate =
          prev.endDate && prev.endDate >= prev.date ? prev.endDate : prev.date;
        next.checkable = false;
      } else if (nextKind === "meeting") {
        const startOnly = formatStartOnlyFromTime(prev.time);
        next.time = startOnly || formatClockTime(new Date());
        if (!prev.id) {
          next.reminder = { ...DEFAULT_MEETING_REMINDER_RULES };
        }
        next.checkable = false;
      } else if (nextKind === "reimbursement") {
        if (prev.reimbursementAmounts.length === 0) {
          next.reimbursementAmounts = [
            { id: makeAmountRowId(), label: "", amount: "" },
          ];
        }
        next.checkable = false;
      }
      return next;
    });
  };

  const applyCandidateToDraft = (
    current: ItemDraftState,
    candidate: ParsedDateTimeCandidate,
    auto = false,
  ): ItemDraftState => {
    const nextDate = candidate.date || current.date;
    const isMeetingMode = !isMatter && current.kind === "meeting";
    const nextCrossDay = isMeetingMode
      ? false
      : candidate.endDate
        ? true
        : candidate.date
          ? false
          : current.crossDay;
    const nextEndDate = isMeetingMode
      ? ""
      : candidate.endDate
        ? candidate.endDate
        : candidate.date
          ? ""
          : current.endDate;
    const nextTime =
      candidate.time !== undefined
        ? isMeetingMode
          ? formatStartOnlyFromTime(candidate.time) || current.time
          : candidate.time
        : current.time;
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
    if (!showSmartDetection) return updated;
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
      showSmartDetection
        ? parseDateTimeCandidates(
            [draft.title, draft.details].filter(Boolean).join("\n"),
            now,
          )
        : [],
    [showSmartDetection, draft.title, draft.details, now],
  );

  const liveReimbTotal = useMemo(() => {
    let total = 0;
    let hasAny = false;
    for (const row of draft.reimbursementAmounts) {
      const trimmed = row.amount.trim();
      if (!trimmed) continue;
      const n = Number(trimmed);
      if (Number.isFinite(n) && n >= 0 && n <= 1e12) {
        total += n;
        hasAny = true;
      }
    }
    return hasAny ? Math.round(total * 100) / 100 : undefined;
  }, [draft.reimbursementAmounts]);

  const tripSelectOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [
      { value: "", label: tr("不关联出差日程") },
    ];
    for (const trip of tripItems) {
      const dateLabel =
        trip.endDate && trip.endDate > trip.date
          ? `${trip.date} ~ ${trip.endDate}`
          : trip.date;
      const locSuffix = trip.location ? ` · ${trip.location}` : "";
      options.push({
        value: trip.id,
        label: `${trip.title}${locSuffix} (${dateLabel})`,
      });
    }
    return options;
  }, [tripItems]);

  const handleSubmit = async () => {
    const detailsTrimmed = draft.details.trim();

    if (isRecordOrTodo) {
      const title = draft.title.trim();
      if (!title) {
        setDraftError(emptyTitleError);
        return;
      }
      const isTodo = effectiveKind === "todo";
      const payload: ScheduleItemSavePayload = {
        ...(draft.id ? { id: draft.id } : {}),
        kind: effectiveKind,
        date: draft.date,
        time: "",
        title,
        ...(detailsTrimmed ? { details: detailsTrimmed } : {}),
        tone: draft.tone,
        checkable: isTodo,
        reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES, enabled: false },
      };
      await onSave(payload);
      return;
    }

    if (isHalfDay) {
      const title = draft.title.trim();
      if (!title) {
        setDraftError(emptyTitleError);
        return;
      }
      const endDateTrimmed = (draft.endDate || draft.date).trim();
      if (!isValidIsoDate(endDateTrimmed) || endDateTrimmed < draft.date) {
        setDraftError(tr("结束日期不能早于开始日期"));
        return;
      }
      if (
        endDateTrimmed === draft.date &&
        draft.startHalf === "pm" &&
        draft.endHalf === "am"
      ) {
        setDraftError(tr("结束时间不能早于开始时间"));
        return;
      }
      const hasDetails =
        effectiveKind === "overtime" || effectiveKind === "trip";
      const locationTrimmed =
        effectiveKind === "trip" ? draft.location.trim() : "";
      const presetKind = (SCHEDULE_PRESET_KINDS as readonly string[]).includes(
        effectiveKind,
      )
        ? (effectiveKind as SchedulePresetKind)
        : undefined;
      const payload: ScheduleItemSavePayload = {
        ...(draft.id ? { id: draft.id } : {}),
        kind: effectiveKind,
        ...(presetKind ? { presetKind } : {}),
        date: draft.date,
        ...(endDateTrimmed > draft.date ? { endDate: endDateTrimmed } : {}),
        startHalf: draft.startHalf,
        endHalf: draft.endHalf,
        ...(locationTrimmed ? { location: locationTrimmed } : {}),
        time: deriveTimeFromHalfDayRange(
          draft.date,
          draft.startHalf,
          endDateTrimmed,
          draft.endHalf,
        ),
        title,
        ...(hasDetails && detailsTrimmed ? { details: detailsTrimmed } : {}),
        tone: defaultToneForKind(effectiveKind),
        checkable: false,
        reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES, enabled: false },
      };
      await onSave(payload);
      return;
    }

    if (isMeeting) {
      const title = draft.title.trim();
      if (!title) {
        setDraftError(emptyTitleError);
        return;
      }
      const itemReminder: ScheduleReminderRules = {
        enabled: draft.reminder.enabled,
        advanceValue: normalizeAdvanceValue(draft.reminder.advanceValue),
        advanceUnit: draft.reminder.advanceUnit,
        ...(draft.reminder.once ? { once: true } : {}),
      };
      const payload: ScheduleItemSavePayload = {
        ...(draft.id ? { id: draft.id } : {}),
        kind: "meeting",
        date: draft.date,
        time: draft.time.trim(),
        title,
        ...(detailsTrimmed ? { details: detailsTrimmed } : {}),
        tone: "normal",
        checkable: false,
        reminder: itemReminder,
      };
      await onSave(payload);
      return;
    }

    if (isReimb) {
      const parsedAmounts: ReimbursementAmountEntry[] = [];
      for (const row of draft.reimbursementAmounts) {
        const amtTrim = row.amount.trim();
        const labelTrim = row.label.trim();
        if (!amtTrim && !labelTrim) continue;
        if (!amtTrim) {
          setDraftError(tr("请输入有效的报销金额"));
          return;
        }
        const n = Number(amtTrim);
        if (!Number.isFinite(n) || n < 0 || n > 1e12) {
          setDraftError(tr("请输入有效的报销金额"));
          return;
        }
        const normalizedAmt = normalizeReimbursementAmount(n);
        if (normalizedAmt === undefined) {
          setDraftError(tr("请输入有效的报销金额"));
          return;
        }
        parsedAmounts.push({
          id: row.id || makeAmountRowId(),
          ...(labelTrim ? { label: labelTrim.slice(0, 100) } : {}),
          amount: normalizedAmt,
        });
      }
      const parsedAmount = sumReimbursementAmounts(parsedAmounts);
      const linkedTripId =
        draft.reimbursementType === "trip" && draft.linkedTripId
          ? draft.linkedTripId
          : undefined;
      const linkedTrip = linkedTripId
        ? tripItems.find((t) => t.id === linkedTripId)
        : undefined;
      const fallbackTitle = linkedTrip
        ? linkedTrip.title
        : draft.reimbursementType === "trip"
          ? tr("出差报销")
          : tr("报销");
      const title = draft.title.trim() || fallbackTitle;
      const todayIso = formatIsoDate(now);
      const baseHistory = draft.existingReimbursement?.history?.length
        ? draft.existingReimbursement.history.map((e) => ({
            date: e.date < draft.date ? draft.date : e.date,
            status: e.status,
          }))
        : [{ date: draft.date, status: draft.reimbursementStatus }];
      const baseReimb: ScheduleReimbursement =
        normalizeReimbursement(
          {
            reimbursementType: draft.reimbursementType,
            ...(linkedTripId ? { linkedTripId } : {}),
            ...(parsedAmounts.length > 0 ? { amounts: parsedAmounts } : {}),
            ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
            status:
              draft.existingReimbursement?.status ?? draft.reimbursementStatus,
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
          reimbursementType: draft.reimbursementType,
          ...(linkedTripId ? { linkedTripId } : {}),
          ...(parsedAmounts.length > 0 ? { amounts: parsedAmounts } : {}),
          ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
          status: draft.reimbursementStatus,
          history: [{ date: draft.date, status: draft.reimbursementStatus }],
        };
      const existingStatus = draft.existingReimbursement?.status;
      let reimbursementPayload: ScheduleReimbursement;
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
          kind: "reimbursement",
          date: draft.date,
          time: "",
          title,
          tone: "normal",
          presetKind: "reimbursement",
          reimbursement: baseReimb,
        };
        reimbursementPayload =
          setReimbursementStatusOnDate(
            tempItem,
            targetDate,
            draft.reimbursementStatus,
            todayIso,
          ).reimbursement || baseReimb;
      } else {
        reimbursementPayload = baseReimb;
      }
      const payload: ScheduleItemSavePayload = {
        ...(draft.id ? { id: draft.id } : {}),
        kind: "reimbursement",
        presetKind: "reimbursement",
        date: draft.date,
        time: "",
        title,
        ...(detailsTrimmed ? { details: detailsTrimmed } : {}),
        tone: "normal",
        checkable: false,
        reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES, enabled: false },
        reimbursement: reimbursementPayload,
      };
      await onSave(payload);
      return;
    }

    // Standard reminder or standalone matter
    const title = draft.title.trim();
    if (!title) {
      setDraftError(emptyTitleError);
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
    const itemReminder: ScheduleReminderRules = {
      enabled: draft.reminder.enabled,
      advanceValue: normalizeAdvanceValue(draft.reminder.advanceValue),
      advanceUnit: draft.reminder.advanceUnit,
      ...(draft.reminder.once ? { once: true } : {}),
    };
    const payload: ScheduleItemSavePayload = {
      ...(draft.id ? { id: draft.id } : {}),
      ...(!isMatter ? { kind: "reminder" as const } : {}),
      date: draft.date,
      ...(draft.crossDay && endDateTrimmed > draft.date
        ? { endDate: endDateTrimmed }
        : {}),
      time: draft.time.trim(),
      title,
      ...(detailsTrimmed ? { details: detailsTrimmed } : {}),
      tone: draft.tone,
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
      checkable: draft.checkable,
      reminder: itemReminder,
    };
    await onSave(payload);
  };

  const renderHalfDayPickerRow = ({
    label,
    dateAria,
    slotAria,
    dateValue,
    slotValue,
    onDateChange,
    onSlotChange,
  }: {
    label: string;
    dateAria: string;
    slotAria: string;
    dateValue: string;
    slotValue: ScheduleHalfDaySlot;
    onDateChange: (nextDate: string) => void;
    onSlotChange: (nextSlot: ScheduleHalfDaySlot) => void;
  }) => (
    <div className="schedule-halfday-field">
      <span className="schedule-halfday-label">{label}</span>
      <div className="schedule-halfday-row">
        <DatePickerField
          ariaLabel={dateAria}
          compact
          required
          placement="popover"
          value={dateValue}
          onChange={onDateChange}
        />
        <div
          className="schedule-halfday-toggle"
          role="group"
          aria-label={slotAria}
        >
          {SCHEDULE_HALF_DAY_SLOTS.map((slot) => {
            const active = slotValue === slot;
            return (
              <button
                key={slot}
                type="button"
                className="schedule-halfday-btn"
                aria-pressed={active}
                data-active={active ? "true" : undefined}
                onClick={() => {
                  setDraftError(null);
                  onSlotChange(slot);
                }}
              >
                {tr(SCHEDULE_HALF_DAY_SLOT_LABELS[slot])}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const renderReminderSection = () => (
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
  );

  const renderSmartParseHints = () => (
    <>
      {parsedCandidates.length === 1 && draft.autoAppliedLabel && (
        <div
          className="schedule-parse-hint"
          role="status"
          aria-live="polite"
        >
          <Sparkles size={12} aria-hidden="true" />
          <span>{tr("已自动识别并填入：{0}", draft.autoAppliedLabel)}</span>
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
                    setDraft((prev) => applyCandidateToDraft(prev, cand, false))
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );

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
        data-kind={isMatter ? undefined : effectiveKind}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <div className="modal-heading schedule-editor-head">
          <div className="schedule-editor-heading-group">
            <h2>{headingLabel}</h2>
            {isRecordOrTodo && (
              <span className="schedule-editor-date-chip">
                {formatFullDate(draft.date, lang)}
              </span>
            )}
          </div>
          <button type="button" aria-label={tr("关闭")} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!isMatter && (
          <div className="schedule-kind-selector-wrap">
            {lockedKind ? (
              <div
                className="schedule-kind-locked-bar"
                data-kind={effectiveKind}
                data-kind-locked="true"
              >
                <span
                  className="schedule-kind-badge"
                  data-kind={effectiveKind}
                  aria-hidden="true"
                >
                  {scheduleKindBadgeChar(effectiveKind, lang)}
                </span>
                <span className="schedule-kind-locked-label">
                  {tr(SCHEDULE_KIND_LABELS[effectiveKind])}
                </span>
                <span className="schedule-kind-locked-hint">
                  <Lock size={11} aria-hidden="true" />
                  {tr("类型已锁定")}
                </span>
              </div>
            ) : (
              <SelectField
                label={tr("日程类型")}
                ariaLabel={tr("日程类型")}
                compact
                placement="popover"
                className="schedule-kind-select"
                value={effectiveKind}
                options={allowedKinds.map((k) => ({
                  value: k,
                  label: tr(SCHEDULE_KIND_LABELS[k]),
                  leading: (
                    <span
                      className="schedule-kind-badge"
                      data-kind={k}
                      aria-hidden="true"
                    >
                      {scheduleKindBadgeChar(k, lang)}
                    </span>
                  ),
                }))}
                onChange={(value) =>
                  handleKindChange(value as ScheduleItemKind)
                }
              />
            )}
          </div>
        )}

        <label>
          {titleLabel}
          <input
            ref={titleInputRef}
            type="text"
            aria-label={titleLabel}
            required={!isReimb}
            autoFocus
            maxLength={2000}
            placeholder={titlePlaceholder}
            value={draft.title}
            onChange={(e) => handleTitleChange(e.target.value)}
          />
        </label>

        {(isRecordOrTodo ||
          isReminderOrMatter ||
          isMeeting ||
          effectiveKind === "overtime" ||
          effectiveKind === "trip") && (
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
        )}

        {showSmartDetection && renderSmartParseHints()}

        {isRecordOrTodo && (
          <div className="schedule-editor-single-col">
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
          </div>
        )}

        {isHalfDay && (
          <>
            {renderHalfDayPickerRow({
              label:
                effectiveKind === "overtime"
                  ? tr("加班开始时间")
                  : tr("开始时间"),
              dateAria:
                effectiveKind === "overtime"
                  ? tr("加班开始日期")
                  : tr("开始日期"),
              slotAria:
                effectiveKind === "overtime"
                  ? tr("加班开始时段")
                  : tr("开始时段"),
              dateValue: draft.date,
              slotValue: draft.startHalf,
              onDateChange: (date) => {
                setDraftError(null);
                const nextEnd =
                  !draft.endDate || draft.endDate < date ? date : draft.endDate;
                setDraft({ ...draft, date, endDate: nextEnd });
              },
              onSlotChange: (startHalf) => setDraft({ ...draft, startHalf }),
            })}
            {renderHalfDayPickerRow({
              label: tr("结束时间"),
              dateAria:
                effectiveKind === "overtime"
                  ? tr("加班结束日期")
                  : tr("结束日期"),
              slotAria:
                effectiveKind === "overtime"
                  ? tr("加班结束时段")
                  : tr("结束时段"),
              dateValue: draft.endDate || draft.date,
              slotValue: draft.endHalf,
              onDateChange: (endDate) => {
                setDraftError(null);
                setDraft({ ...draft, endDate });
              },
              onSlotChange: (endHalf) => setDraft({ ...draft, endHalf }),
            })}
            {effectiveKind === "trip" && (
              <label>
                {tr("地点")}
                <input
                  type="text"
                  aria-label={tr("地点")}
                  maxLength={200}
                  placeholder={tr("输入出差地点（可选）")}
                  value={draft.location}
                  onChange={(e) => {
                    setDraftError(null);
                    setDraft({ ...draft, location: e.target.value });
                  }}
                />
              </label>
            )}
          </>
        )}

        {isMeeting && (
          <>
            <div className="schedule-editor-row">
              <DatePickerField
                label={tr("日期")}
                ariaLabel={dateAriaLabel}
                compact
                required
                placement="popover"
                value={draft.date}
                onChange={(date) => {
                  setDraftError(null);
                  setDraft({ ...draft, date });
                }}
              />
              <TimeRangePickerField
                label={tr("开始时间")}
                ariaLabel={tr("开始时间")}
                compact
                singleTime
                placement="popover"
                value={draft.time}
                onChange={(time) => setDraft({ ...draft, time })}
              />
            </div>
            {renderReminderSection()}
          </>
        )}

        {isReimb && (
          <>
            <div className="schedule-editor-reimbursement-box">
              <div className="schedule-halfday-field">
                <span className="schedule-halfday-label">{tr("报销类型")}</span>
                <div
                  className="schedule-reimb-type-toggle"
                  role="group"
                  aria-label={tr("报销类型")}
                >
                  {REIMBURSEMENT_TYPES.map((typeOption) => {
                    const active = draft.reimbursementType === typeOption;
                    return (
                      <button
                        key={typeOption}
                        type="button"
                        className="schedule-halfday-btn"
                        aria-pressed={active}
                        data-active={active ? "true" : undefined}
                        onClick={() => {
                          setDraftError(null);
                          setDraft((prev) => ({
                            ...prev,
                            reimbursementType: typeOption,
                            linkedTripId:
                              typeOption === "trip" ? prev.linkedTripId : "",
                          }));
                        }}
                      >
                        {tr(REIMBURSEMENT_TYPE_LABELS[typeOption])}
                      </button>
                    );
                  })}
                </div>
              </div>

              {draft.reimbursementType === "trip" && (
                <SelectField
                  label={tr("关联出差日程")}
                  ariaLabel={tr("关联出差日程")}
                  compact
                  placement="popover"
                  value={draft.linkedTripId}
                  options={tripSelectOptions}
                  onChange={(linkedTripId) =>
                    setDraft({ ...draft, linkedTripId })
                  }
                />
              )}

              <div className="schedule-halfday-field">
                <span className="schedule-halfday-label">{tr("报销金额")}</span>
                <div className="schedule-reimb-amounts-list">
                  {draft.reimbursementAmounts.map((row, idx) => (
                    <div key={row.id} className="schedule-reimb-amount-row">
                      <input
                        type="text"
                        className="schedule-reimb-label-input"
                        aria-label={
                          idx === 0
                            ? tr("金额说明")
                            : tr("金额说明 {0}", String(idx + 1))
                        }
                        maxLength={100}
                        placeholder={tr("说明（可选，如交通/住宿）")}
                        value={row.label}
                        onChange={(e) => {
                          const nextLabel = e.target.value;
                          setDraftError(null);
                          setDraft((prev) => ({
                            ...prev,
                            reimbursementAmounts: prev.reimbursementAmounts.map(
                              (r) =>
                                r.id === row.id ? { ...r, label: nextLabel } : r,
                            ),
                          }));
                        }}
                      />
                      <div className="schedule-reimb-num-wrap">
                        <span
                          className="schedule-reimb-num-prefix"
                          aria-hidden="true"
                        >
                          ¥
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className="schedule-reimb-num-input"
                          aria-label={
                            idx === 0
                              ? tr("报销金额")
                              : tr("报销金额 {0}", String(idx + 1))
                          }
                          placeholder={tr("金额")}
                          value={row.amount}
                          onChange={(e) => {
                            const nextAmt = e.target.value;
                            setDraftError(null);
                            setDraft((prev) => ({
                              ...prev,
                              reimbursementAmounts:
                                prev.reimbursementAmounts.map((r) =>
                                  r.id === row.id
                                    ? { ...r, amount: nextAmt }
                                    : r,
                                ),
                            }));
                          }}
                        />
                      </div>
                      {draft.reimbursementAmounts.length > 1 && (
                        <button
                          type="button"
                          className="schedule-reimb-remove-btn"
                          aria-label={tr("删除金额 {0}", String(idx + 1))}
                          onClick={() => {
                            setDraftError(null);
                            setDraft((prev) => ({
                              ...prev,
                              reimbursementAmounts:
                                prev.reimbursementAmounts.filter(
                                  (r) => r.id !== row.id,
                                ),
                            }));
                          }}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="schedule-reimb-amount-footer">
                  <button
                    type="button"
                    className="schedule-reimb-add-btn"
                    onClick={() => {
                      setDraftError(null);
                      setDraft((prev) => ({
                        ...prev,
                        reimbursementAmounts: [
                          ...prev.reimbursementAmounts,
                          { id: makeAmountRowId(), label: "", amount: "" },
                        ],
                      }));
                    }}
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>{tr("新增金额")}</span>
                  </button>
                  {liveReimbTotal !== undefined && (
                    <span className="schedule-reimb-total-preview">
                      {tr(
                        "合计：{0}",
                        formatReimbursementAmount(liveReimbTotal, lang),
                      )}
                    </span>
                  )}
                </div>
              </div>

              <div className="schedule-editor-row">
                <DatePickerField
                  label={tr("日期")}
                  ariaLabel={dateAriaLabel}
                  compact
                  required
                  placement="popover"
                  value={draft.date}
                  onChange={(date) => {
                    setDraftError(null);
                    setDraft({ ...draft, date });
                  }}
                />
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
          </>
        )}

        {isReminderOrMatter && (
          <>
            <div className="schedule-editor-row">
              <DatePickerField
                label={tr(
                  draft.crossDay || draft.repeat !== "none"
                    ? "开始日期"
                    : "日期",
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
            {draft.crossDay && (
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
                              if (has && draft.repeatWeekdays.length === 1)
                                return;
                              const next = has
                                ? draft.repeatWeekdays.filter((d) => d !== dow)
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
            <div className="schedule-editor-option">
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
            </div>
            {renderReminderSection()}
          </>
        )}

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
