export const SCHEDULE_PERIODS = ["morning", "lunch", "afternoon"] as const;
export type SchedulePeriod = (typeof SCHEDULE_PERIODS)[number];

export const SCHEDULE_TONES = [
  "normal",
  "info",
  "danger",
  "muted",
  "note",
] as const;
export type ScheduleTone = (typeof SCHEDULE_TONES)[number];

export const SCHEDULE_IMPORTANCE_OPTIONS = [
  "note",
  "normal",
  "info",
  "danger",
] as const satisfies readonly ScheduleTone[];

export const SCHEDULE_REPEAT_MODES = [
  "none",
  "daily",
  "weekdays",
  "weekly",
  "monthly",
  "yearly",
] as const;
export type ScheduleRepeat = (typeof SCHEDULE_REPEAT_MODES)[number];

export const SCHEDULE_REMINDER_UNITS = ["minute", "hour", "day"] as const;
export type ScheduleReminderUnit = (typeof SCHEDULE_REMINDER_UNITS)[number];

export type ScheduleReminderRules = {
  enabled: boolean;
  advanceValue: number;
  advanceUnit: ScheduleReminderUnit;
  once?: boolean;
};

export const DEFAULT_SCHEDULE_REMINDER_RULES: ScheduleReminderRules = {
  enabled: true,
  advanceValue: 1,
  advanceUnit: "day",
};

export const DEFAULT_MEETING_REMINDER_RULES: ScheduleReminderRules = {
  enabled: true,
  advanceValue: 15,
  advanceUnit: "minute",
  once: true,
};

export const SCHEDULE_REMINDER_UNIT_LABELS: Record<
  ScheduleReminderUnit,
  string
> = {
  minute: "分钟",
  hour: "小时",
  day: "天",
};

export const SCHEDULE_PRESET_KINDS = [
  "trip",
  "comp-leave",
  "leave",
  "overtime",
  "reimbursement",
] as const;
export type SchedulePresetKind = (typeof SCHEDULE_PRESET_KINDS)[number];

export const SCHEDULE_ITEM_KINDS = [
  "reminder",
  "record",
  "todo",
  "overtime",
  "leave",
  "comp-leave",
  "meeting",
  "reimbursement",
  "trip",
] as const;
export type ScheduleItemKind = (typeof SCHEDULE_ITEM_KINDS)[number];

export const SWITCHABLE_SCHEDULE_KINDS = [
  "reminder",
  "record",
  "todo",
] as const satisfies readonly ScheduleItemKind[];

export function hasUrlFeature(
  feature: string,
  loc?: { search?: string; hash?: string },
): boolean {
  const target = feature.trim().toLowerCase();
  if (!target) return false;
  const source =
    loc ??
    (globalThis as { location?: { search?: string; hash?: string } }).location;
  if (!source) return false;
  const searchSources: string[] = [];
  if (source.search) searchSources.push(source.search);
  if (source.hash) {
    const hashQueryIndex = source.hash.indexOf("?");
    if (hashQueryIndex >= 0) {
      searchSources.push(source.hash.slice(hashQueryIndex));
    }
  }
  for (const raw of searchSources) {
    const params = new URLSearchParams(raw.startsWith("?") ? raw : `?${raw}`);
    for (const value of params.getAll("feature")) {
      const tokens = value
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (tokens.includes(target)) return true;
    }
  }
  return false;
}

export function isSwitchableScheduleKind(kind: ScheduleItemKind): boolean {
  return (SWITCHABLE_SCHEDULE_KINDS as readonly string[]).includes(kind);
}

export const SCHEDULE_KIND_LABELS: Record<ScheduleItemKind, string> = {
  reminder: "提醒事项",
  record: "记录",
  todo: "待办",
  overtime: "加班",
  leave: "请假",
  "comp-leave": "调休",
  meeting: "会议",
  reimbursement: "报销",
  trip: "出差",
};

export const SCHEDULE_KIND_BADGES_ZH: Record<ScheduleItemKind, string> = {
  reminder: "提",
  record: "记",
  todo: "待",
  overtime: "加",
  leave: "请",
  "comp-leave": "调",
  meeting: "会",
  reimbursement: "报",
  trip: "出",
};

export const SCHEDULE_KIND_BADGES_EN: Record<ScheduleItemKind, string> = {
  reminder: "R",
  record: "N",
  todo: "T",
  overtime: "O",
  leave: "L",
  "comp-leave": "C",
  meeting: "M",
  reimbursement: "E",
  trip: "B",
};

export function scheduleKindBadgeChar(
  kind: ScheduleItemKind,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  return lang === "en-US"
    ? SCHEDULE_KIND_BADGES_EN[kind]
    : SCHEDULE_KIND_BADGES_ZH[kind];
}

export const SCHEDULE_HALF_DAY_SLOTS = ["am", "pm"] as const;
export type ScheduleHalfDaySlot = (typeof SCHEDULE_HALF_DAY_SLOTS)[number];

export const SCHEDULE_HALF_DAY_SLOT_LABELS: Record<
  ScheduleHalfDaySlot,
  string
> = {
  am: "上午",
  pm: "下午",
};

export const HALF_DAY_SCHEDULE_KINDS = [
  "overtime",
  "leave",
  "comp-leave",
  "trip",
] as const satisfies readonly ScheduleItemKind[];

export function isHalfDayScheduleKind(kind: ScheduleItemKind): boolean {
  return (HALF_DAY_SCHEDULE_KINDS as readonly string[]).includes(kind);
}

export const REIMBURSEMENT_TYPES = ["general", "trip"] as const;
export type ReimbursementType = (typeof REIMBURSEMENT_TYPES)[number];

export const REIMBURSEMENT_TYPE_LABELS: Record<ReimbursementType, string> = {
  general: "一般",
  trip: "出差",
};

export type ReimbursementAmountEntry = {
  id: string;
  label?: string;
  amount: number;
};

export const REIMBURSEMENT_STATUSES = [
  "unsubmitted",
  "submitted",
  "revision",
  "paid",
] as const;
export type ReimbursementStatus = (typeof REIMBURSEMENT_STATUSES)[number];

export const REIMBURSEMENT_STATUS_LABELS: Record<ReimbursementStatus, string> = {
  unsubmitted: "未提交",
  submitted: "已提交",
  revision: "待整改",
  paid: "已发放",
};

export type ReimbursementStatusChange = {
  date: string; // YYYY-MM-DD
  status: ReimbursementStatus;
};

export type ScheduleReimbursement = {
  reimbursementType?: ReimbursementType;
  linkedTripId?: string;
  amounts?: ReimbursementAmountEntry[];
  amount?: number;
  status: ReimbursementStatus;
  history: ReimbursementStatusChange[];
  paidDate?: string; // YYYY-MM-DD when marked paid
};

export function resolveScheduleItemKind(
  item: Pick<
    ScheduleItem,
    "kind" | "presetKind" | "reimbursement" | "meetingCardId"
  >,
): ScheduleItemKind {
  if (
    item.kind &&
    (SCHEDULE_ITEM_KINDS as readonly string[]).includes(item.kind)
  ) {
    return item.kind;
  }
  if (item.reimbursement) return "reimbursement";
  if (
    item.presetKind &&
    (SCHEDULE_PRESET_KINDS as readonly string[]).includes(item.presetKind)
  ) {
    return item.presetKind;
  }
  if (item.meetingCardId) return "meeting";
  return "reminder";
}

export type ScheduleItem = {
  id: string;
  kind?: ScheduleItemKind; // Typed schedule item category
  date: string; // YYYY-MM-DD (start date)
  endDate?: string; // Optional inclusive YYYY-MM-DD end date for multi-day items (> date)
  startHalf?: ScheduleHalfDaySlot; // Optional AM/PM start slot for half-day kinds
  endHalf?: ScheduleHalfDaySlot; // Optional AM/PM end slot for half-day kinds
  location?: string; // Optional location (used by trip)
  time: string; // Time range, e.g. "08:30-12:00", "全天", ""
  title: string;
  details?: string;
  tone?: ScheduleTone;
  period?: SchedulePeriod; // Optional legacy field kept for backwards compatibility
  repeat?: ScheduleRepeat;
  repeatWeekdays?: number[]; // 0 = Sun .. 6 = Sat, optional custom weekdays when repeat === "weekly"
  repeatUntil?: string; // Optional inclusive YYYY-MM-DD end date for recurring items
  checkable?: boolean; // Whether the schedule item can be checked off as completed
  completedDates?: string[]; // YYYY-MM-DD occurrence start dates marked completed
  reminder?: ScheduleReminderRules; // Per-item advance reminder policy
  sortOrder?: number; // Manual intra-day ordering index
  meetingCardId?: string; // Linked meeting minutes file card ID
  presetKind?: SchedulePresetKind; // Quick-add preset category
  reimbursement?: ScheduleReimbursement; // Reimbursement workflow state & history
  updatedAt?: number;
};

export type ScheduleState = {
  version: 1;
  month: string; // YYYY-MM
  selectedDate: string; // YYYY-MM-DD
  baseDate?: string;
  items: ScheduleItem[];
  reminderRules?: ScheduleReminderRules; // Legacy board-level fallback only
};

export const SCHEDULE_TONE_LABELS: Record<ScheduleTone, string> = {
  normal: "一般",
  info: "重要",
  danger: "紧急",
  muted: "备注",
  note: "备注",
};

export const SCHEDULE_REPEAT_LABELS: Record<ScheduleRepeat, string> = {
  none: "不重复",
  daily: "每天",
  weekdays: "每个工作日",
  weekly: "每周",
  monthly: "每月",
  yearly: "每年",
};

// Weekday indices (0 = Sun, 1 = Mon, ..., 6 = Sat)
export const SUNDAY_FIRST_WEEKDAY_INDICES = [0, 1, 2, 3, 4, 5, 6] as const;
export const MONDAY_FIRST_WEEKDAY_INDICES = [1, 2, 3, 4, 5, 6, 0] as const;

export const WEEKDAY_NAMES_ZH = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
] as const;

export const WEEKDAY_NAMES_EN = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

// Sunday-first headers for monthly calendar & schedule views
export const MONTH_WEEKDAYS_ZH = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
] as const;

export const MONTH_WEEKDAYS_EN = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export const isCalendarKind = (kind: string): kind is "calendar" | "schedule" =>
  kind === "calendar" || kind === "schedule";

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidIsoMonth(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_MONTH_RE.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 1900 && year <= 9999;
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatIsoMonth(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function shiftIsoMonthChecked(
  monthIso: string,
  deltaMonths: number,
): string | null {
  const [y, m] = monthIso.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const ny = next.getUTCFullYear();
  if (ny < 1900 || ny > 9999) return null;
  const nm = String(next.getUTCMonth() + 1).padStart(2, "0");
  return `${ny}-${nm}`;
}

export function shiftIsoMonth(monthIso: string, deltaMonths: number): string {
  return shiftIsoMonthChecked(monthIso, deltaMonths) ?? monthIso;
}

export function schedulePanDeltaMonths(col: number, row: number): number {
  return col * 12 + row;
}

export function resolveSchedulePanAxis(
  offsetPx: number,
  viewportSize: number,
): number {
  if (viewportSize <= 0 || offsetPx === 0) return 0;
  const coord = -offsetPx / viewportSize;
  const snapped =
    coord > 0 ? Math.ceil(coord - 0.5) : Math.floor(coord + 0.5);
  return snapped === 0 ? 0 : snapped;
}

export function visiblePanAxisRange(
  offsetPx: number,
  stepPx: number,
): [number, number] {
  if (stepPx <= 0 || offsetPx === 0) return [0, 0];
  const coord = -offsetPx / stepPx;
  if (coord < 0) {
    const min = Math.floor(coord);
    return [min, Math.min(0, min + 1)];
  }
  const max = Math.ceil(coord);
  return [Math.max(0, max - 1), max];
}

export function daysInIsoMonth(monthIso: string): number {
  const [y, m] = monthIso.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const nd = String(dt.getUTCDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export function weekdayIndexIso(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeekSunday(iso: string): string {
  const dow = weekdayIndexIso(iso);
  return addDaysIso(iso, -dow);
}

export function startOfWeekMonday(iso: string): string {
  const dow = weekdayIndexIso(iso);
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(iso, offset);
}

export type MonthGridCell = {
  date: string;
  inMonth: boolean;
  weekdayIndex: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  month: number;
  day: number;
};

/**
 * Full-month Sunday-first calendar grid (complete weeks covering every day of the month).
 */
export function monthGridDays(monthIso: string): MonthGridCell[] {
  const firstIso = `${monthIso}-01`;
  const leading = weekdayIndexIso(firstIso);
  const totalDays = daysInIsoMonth(monthIso);
  const cellCount = Math.ceil((leading + totalDays) / 7) * 7;
  const startIso = addDaysIso(firstIso, -leading);
  return Array.from({ length: cellCount }, (_, i) => {
    const date = addDaysIso(startIso, i);
    const [, m, d] = date.split("-").map(Number);
    return {
      date,
      inMonth: date.startsWith(monthIso),
      weekdayIndex: i % 7,
      month: m,
      day: d,
    };
  });
}

export function monthDaysOffset(monthIso: string): {
  offset: number;
  days: number;
} {
  const firstIso = `${monthIso}-01`;
  return {
    offset: weekdayIndexIso(firstIso),
    days: daysInIsoMonth(monthIso),
  };
}

export function formatMonthHeading(
  monthIso: string,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const [y, m] = monthIso.split("-").map(Number);
  return new Intl.DateTimeFormat(lang, {
    year: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatMonthDay(
  iso: string,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const [, m, d] = iso.split("-").map(Number);
  if (lang === "en-US") {
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    return `${months[m - 1] || m} ${d}`;
  }
  return `${m}月${d}日`;
}

export function formatFullDate(
  iso: string,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = weekdayIndexIso(iso);
  if (lang === "en-US") {
    const weekday = WEEKDAY_NAMES_EN[dow];
    return `${weekday}, ${formatMonthDay(iso, lang)}, ${y}`;
  }
  const weekday = WEEKDAY_NAMES_ZH[dow];
  return `${y}年${m}月${d}日 ${weekday}`;
}

export function formatClockTime(now: Date): string {
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function defaultTimeRange(now = new Date()): string {
  const startTotal = now.getHours() * 60 + now.getMinutes();
  const endTotal = Math.min(23 * 60 + 59, startTotal + 60);
  const sh = String(Math.floor(startTotal / 60)).padStart(2, "0");
  const sm = String(startTotal % 60).padStart(2, "0");
  const eh = String(Math.floor(endTotal / 60)).padStart(2, "0");
  const em = String(endTotal % 60).padStart(2, "0");
  return `${sh}:${sm}-${eh}:${em}`;
}

export function diffDaysIso(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.round((e - s) / 86_400_000);
}

export function normalizeReimbursementAmount(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return undefined;
  return Math.round(n * 100) / 100;
}

export function formatReimbursementAmount(
  amount?: number,
  _lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  if (amount === undefined || !Number.isFinite(amount)) return "";
  return Number.isInteger(amount)
    ? `¥${amount.toLocaleString("en-US")}`
    : `¥${amount.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
}

function compactReimbursementHistory(
  entries: ReimbursementStatusChange[],
  startDate: string,
): ReimbursementStatusChange[] {
  const byDate = new Map<string, ReimbursementStatus>();
  for (const entry of entries) {
    if (
      isValidIsoDate(entry.date) &&
      entry.date >= startDate &&
      REIMBURSEMENT_STATUSES.includes(entry.status)
    ) {
      byDate.set(entry.date, entry.status);
    }
  }
  const sortedDates = [...byDate.keys()].sort();
  if (!byDate.has(startDate)) {
    const firstStatus =
      sortedDates.length > 0 ? byDate.get(sortedDates[0])! : "unsubmitted";
    byDate.set(startDate, firstStatus);
    sortedDates.unshift(startDate);
  }
  const result: ReimbursementStatusChange[] = [];
  for (const date of sortedDates) {
    const status = byDate.get(date)!;
    if (
      result.length === 0 ||
      result[result.length - 1].status !== status
    ) {
      result.push({ date, status });
    }
  }
  return result;
}

export function sumReimbursementAmounts(
  amounts?: ReimbursementAmountEntry[],
): number | undefined {
  if (!amounts || amounts.length === 0) return undefined;
  let sum = 0;
  let hasValid = false;
  for (const entry of amounts) {
    if (Number.isFinite(entry.amount) && entry.amount >= 0) {
      sum += entry.amount;
      hasValid = true;
    }
  }
  return hasValid ? Math.round(sum * 100) / 100 : undefined;
}

export function normalizeReimbursement(
  raw: unknown,
  startDate: string,
): ScheduleReimbursement | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const reimbursementType = REIMBURSEMENT_TYPES.includes(
    obj.reimbursementType as ReimbursementType,
  )
    ? (obj.reimbursementType as ReimbursementType)
    : undefined;
  const linkedTripId =
    reimbursementType === "trip" &&
    typeof obj.linkedTripId === "string" &&
    obj.linkedTripId.trim()
      ? obj.linkedTripId.trim().slice(0, 128)
      : undefined;
  let amounts: ReimbursementAmountEntry[] | undefined;
  if (Array.isArray(obj.amounts)) {
    const parsed: ReimbursementAmountEntry[] = [];
    for (let i = 0; i < obj.amounts.length && parsed.length < 100; i++) {
      const entry = obj.amounts[i];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      const amt = normalizeReimbursementAmount(e.amount);
      if (amt === undefined) continue;
      const id =
        typeof e.id === "string" && e.id.trim()
          ? e.id.trim().slice(0, 64)
          : `amt-${i + 1}`;
      const label =
        typeof e.label === "string" && e.label.trim()
          ? e.label.trim().slice(0, 100)
          : undefined;
      parsed.push({ id, ...(label ? { label } : {}), amount: amt });
    }
    if (parsed.length > 0) amounts = parsed;
  }
  const amount =
    amounts && amounts.length > 0
      ? sumReimbursementAmounts(amounts)
      : normalizeReimbursementAmount(obj.amount);
  const rawStatus = REIMBURSEMENT_STATUSES.includes(
    obj.status as ReimbursementStatus,
  )
    ? (obj.status as ReimbursementStatus)
    : undefined;
  const rawHistory: ReimbursementStatusChange[] = [];
  if (Array.isArray(obj.history)) {
    for (const entry of obj.history) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const e = entry as Record<string, unknown>;
      if (
        isValidIsoDate(e.date) &&
        e.date >= startDate &&
        REIMBURSEMENT_STATUSES.includes(e.status as ReimbursementStatus)
      ) {
        rawHistory.push({
          date: e.date,
          status: e.status as ReimbursementStatus,
        });
      }
    }
  }
  if (rawHistory.length === 0) {
    rawHistory.push({
      date: startDate,
      status: rawStatus || "unsubmitted",
    });
  } else if (!rawHistory.some((e) => e.date === startDate)) {
    const earliest = [...rawHistory].sort((a, b) =>
      a.date.localeCompare(b.date),
    )[0];
    rawHistory.unshift({
      date: startDate,
      status: earliest?.status || rawStatus || "unsubmitted",
    });
  }

  let history = compactReimbursementHistory(rawHistory, startDate);
  const firstPaidInHistory = history.find((e) => e.status === "paid");
  const isPaid = rawStatus === "paid" || !!firstPaidInHistory;

  const extraFields = {
    ...(reimbursementType ? { reimbursementType } : {}),
    ...(linkedTripId ? { linkedTripId } : {}),
    ...(amounts ? { amounts } : {}),
    ...(amount !== undefined ? { amount } : {}),
  };

  if (isPaid) {
    const paidDate = firstPaidInHistory
      ? firstPaidInHistory.date
      : isValidIsoDate(obj.paidDate) && obj.paidDate >= startDate
        ? obj.paidDate
        : startDate;
    const truncated = history.filter((e) => e.date < paidDate);
    truncated.push({ date: paidDate, status: "paid" });
    history = compactReimbursementHistory(truncated, startDate);
    return {
      ...extraFields,
      status: "paid",
      history,
      paidDate,
    };
  }

  const latestStatus = history[history.length - 1]?.status || "unsubmitted";
  return {
    ...extraFields,
    status: latestStatus,
    history,
  };
}

export function isReimbursementItem(
  item: Pick<ScheduleItem, "reimbursement">,
): boolean {
  return !!item.reimbursement;
}

export function isReimbursementPaid(
  item: Pick<ScheduleItem, "reimbursement">,
): boolean {
  return item.reimbursement?.status === "paid";
}

export function getReimbursementStatusOnDate(
  item: Pick<ScheduleItem, "date" | "reimbursement">,
  dateIso: string,
): ReimbursementStatus {
  const reimb = item.reimbursement;
  if (!reimb) return "unsubmitted";
  let status: ReimbursementStatus =
    reimb.history[0]?.status ?? reimb.status ?? "unsubmitted";
  for (const entry of reimb.history) {
    if (entry.date <= dateIso) {
      status = entry.status;
    } else {
      break;
    }
  }
  return status;
}

export function setReimbursementStatusOnDate(
  item: ScheduleItem,
  targetDate: string,
  nextStatus: ReimbursementStatus,
  todayIso?: string,
): ScheduleItem {
  const reimb = item.reimbursement;
  if (!reimb) return item;
  const effectiveDate = targetDate < item.date ? item.date : targetDate;
  const map = new Map<string, ReimbursementStatus>();
  for (const entry of reimb.history) {
    if (isValidIsoDate(entry.date) && entry.date >= item.date) {
      map.set(entry.date, entry.status);
    }
  }
  if (!map.has(item.date)) {
    map.set(item.date, reimb.status === "paid" ? "unsubmitted" : reimb.status);
  }
  map.set(effectiveDate, nextStatus);

  const preservedFields = {
    ...(reimb.reimbursementType
      ? { reimbursementType: reimb.reimbursementType }
      : {}),
    ...(reimb.linkedTripId ? { linkedTripId: reimb.linkedTripId } : {}),
    ...(reimb.amounts?.length ? { amounts: reimb.amounts } : {}),
    ...(reimb.amount !== undefined ? { amount: reimb.amount } : {}),
  };

  let nextReimb: ScheduleReimbursement;
  if (nextStatus === "paid") {
    for (const d of [...map.keys()]) {
      if (d > effectiveDate) map.delete(d);
    }
    const entries = [...map.entries()].map(([date, status]) => ({
      date,
      status,
    }));
    const history = compactReimbursementHistory(entries, item.date);
    nextReimb = {
      ...preservedFields,
      status: "paid",
      history,
      paidDate: effectiveDate,
    };
  } else {
    for (const [d, st] of [...map.entries()]) {
      if (st === "paid" && d !== effectiveDate) map.delete(d);
    }
    const entries = [...map.entries()].map(([date, status]) => ({
      date,
      status,
    }));
    const history = compactReimbursementHistory(entries, item.date);
    const refToday = todayIso || formatIsoDate(new Date());
    let latestStatus: ReimbursementStatus =
      history[history.length - 1]?.status || "unsubmitted";
    for (const entry of history) {
      if (entry.date <= refToday) latestStatus = entry.status;
    }
    nextReimb = {
      ...preservedFields,
      status: latestStatus,
      history,
    };
  }

  const next: ScheduleItem = {
    ...item,
    kind: "reimbursement",
    presetKind: "reimbursement",
    reimbursement: nextReimb,
  };
  delete next.endDate;
  return next;
}

export function effectiveItemEndDate(
  item: Pick<ScheduleItem, "date" | "endDate" | "reimbursement">,
  todayIso?: string,
): string | undefined {
  if (item.reimbursement) {
    if (item.reimbursement.status === "paid") {
      const end =
        item.reimbursement.paidDate && item.reimbursement.paidDate >= item.date
          ? item.reimbursement.paidDate
          : item.date;
      return end > item.date ? end : undefined;
    }
    const today = todayIso ?? formatIsoDate(new Date());
    return today > item.date ? today : undefined;
  }
  return item.endDate && item.endDate > item.date ? item.endDate : undefined;
}

export function itemSpanDays(
  item: Pick<ScheduleItem, "date" | "endDate" | "reimbursement">,
  todayIso?: string,
): number {
  const effectiveEnd = effectiveItemEndDate(item, todayIso);
  if (!effectiveEnd || effectiveEnd <= item.date) return 0;
  return Math.max(0, diffDaysIso(item.date, effectiveEnd));
}

export function formatDateRange(
  startIso: string,
  endIso: string | undefined,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  if (!endIso || endIso <= startIso) {
    return formatFullDate(startIso, lang);
  }
  const sameYear = startIso.slice(0, 4) === endIso.slice(0, 4);
  if (lang === "en-US") {
    return sameYear
      ? `${formatMonthDay(startIso, lang)} – ${formatMonthDay(endIso, lang)}, ${startIso.slice(0, 4)}`
      : `${startIso} – ${endIso}`;
  }
  return sameYear
    ? `${startIso.slice(0, 4)}年${formatMonthDay(startIso, lang)} – ${formatMonthDay(endIso, lang)}`
    : `${startIso} – ${endIso}`;
}

export function parseStartMinutes(time: string): number | undefined {
  const trimmed = time.trim();
  if (!trimmed) return undefined;
  if (/^全天|all[\s-]*day/i.test(trimmed)) return -1;
  const match = trimmed.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return undefined;
  return h * 60 + m;
}

export function parseEndMinutes(time: string): number | undefined {
  const trimmed = time.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(
    /\d{1,2}\s*[:：]\s*\d{2}\s*[-–—~至]\s*(\d{1,2})\s*[:：]\s*(\d{2})/,
  );
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return undefined;
  return h * 60 + m;
}

export function sortScheduleItems(
  items: ScheduleItem[],
  todayIso?: string,
): ScheduleItem[] {
  return [...items].sort((a, b) => {
    const aSpan = itemSpanDays(a, todayIso);
    const bSpan = itemSpanDays(b, todayIso);
    if (aSpan > 0 && bSpan === 0) return -1;
    if (bSpan > 0 && aSpan === 0) return 1;
    const aOrder =
      typeof a.sortOrder === "number" && Number.isFinite(a.sortOrder)
        ? a.sortOrder
        : undefined;
    const bOrder =
      typeof b.sortOrder === "number" && Number.isFinite(b.sortOrder)
        ? b.sortOrder
        : undefined;
    if (aOrder !== undefined && bOrder !== undefined) {
      if (aOrder !== bOrder) return aOrder - bOrder;
    } else if (aOrder !== undefined) {
      return -1;
    } else if (bOrder !== undefined) {
      return 1;
    }
    if (a.tone === "note" && b.tone !== "note") return 1;
    if (b.tone === "note" && a.tone !== "note") return -1;
    const am = parseStartMinutes(a.time);
    const bm = parseStartMinutes(b.time);
    if (am !== undefined && bm !== undefined && am !== bm) return am - bm;
    if (am !== undefined && bm === undefined) return -1;
    if (bm !== undefined && am === undefined) return 1;
    const ae = parseEndMinutes(a.time);
    const be = parseEndMinutes(b.time);
    if (ae !== undefined && be !== undefined && ae !== be) return ae - be;
    return a.id.localeCompare(b.id);
  });
}

const WEEKDAY_ORDER = new Map<number, number>(
  SUNDAY_FIRST_WEEKDAY_INDICES.map((d, idx) => [d, idx]),
);

export function normalizeRepeatWeekdays(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const set = new Set<number>();
  for (const entry of raw) {
    if (Number.isInteger(entry) && (entry as number) >= 0 && (entry as number) <= 6) {
      set.add(entry as number);
    }
  }
  if (!set.size) return undefined;
  return [...set].sort(
    (a, b) => (WEEKDAY_ORDER.get(a) ?? a) - (WEEKDAY_ORDER.get(b) ?? b),
  );
}

export function isRecurringItem(
  item: Pick<ScheduleItem, "repeat">,
): boolean {
  return !!item.repeat && item.repeat !== "none";
}

function startsOnDate(
  item: Pick<ScheduleItem, "date" | "repeat" | "repeatWeekdays" | "repeatUntil">,
  dateIso: string,
): boolean {
  if (dateIso < item.date) return false;
  const repeat = item.repeat || "none";
  if (repeat === "none") return dateIso === item.date;
  if (item.repeatUntil && dateIso > item.repeatUntil) return false;

  switch (repeat) {
    case "daily":
      return true;
    case "weekdays": {
      const dow = weekdayIndexIso(dateIso);
      return dow >= 1 && dow <= 5;
    }
    case "weekly": {
      const dow = weekdayIndexIso(dateIso);
      const days = item.repeatWeekdays?.length
        ? item.repeatWeekdays
        : [weekdayIndexIso(item.date)];
      return days.includes(dow);
    }
    case "monthly": {
      const startDay = Number(item.date.slice(8, 10));
      const targetDay = Number(dateIso.slice(8, 10));
      const expectedDay = Math.min(
        startDay,
        daysInIsoMonth(dateIso.slice(0, 7)),
      );
      return targetDay === expectedDay;
    }
    case "yearly": {
      if (dateIso.slice(5, 7) !== item.date.slice(5, 7)) return false;
      const startDay = Number(item.date.slice(8, 10));
      const targetDay = Number(dateIso.slice(8, 10));
      const expectedDay = Math.min(
        startDay,
        daysInIsoMonth(dateIso.slice(0, 7)),
      );
      return targetDay === expectedDay;
    }
  }
}

export function occurrenceStartOnDate(
  item: Pick<
    ScheduleItem,
    "date" | "endDate" | "repeat" | "repeatWeekdays" | "repeatUntil" | "reimbursement"
  >,
  dateIso: string,
  todayIso?: string,
): string | undefined {
  if (dateIso < item.date) return undefined;
  const span = itemSpanDays(item, todayIso);
  if (span === 0) {
    return startsOnDate(item, dateIso) ? dateIso : undefined;
  }
  const repeat = item.repeat || "none";
  if (repeat === "none") {
    const effectiveEnd = effectiveItemEndDate(item, todayIso);
    return effectiveEnd && dateIso <= effectiveEnd ? item.date : undefined;
  }
  const maxCheck = Math.min(span, 366);
  for (let offset = 0; offset <= maxCheck; offset++) {
    const startCandidate = offset === 0 ? dateIso : addDaysIso(dateIso, -offset);
    if (startCandidate < item.date) break;
    if (startsOnDate(item, startCandidate)) return startCandidate;
  }
  return undefined;
}

export function occursOnDate(
  item: Pick<
    ScheduleItem,
    "date" | "endDate" | "repeat" | "repeatWeekdays" | "repeatUntil" | "reimbursement"
  >,
  dateIso: string,
  todayIso?: string,
): boolean {
  return occurrenceStartOnDate(item, dateIso, todayIso) !== undefined;
}

export type ScheduleSpanRole = "single" | "start" | "middle" | "end";

export function itemSpanRole(
  item: Pick<
    ScheduleItem,
    "date" | "endDate" | "repeat" | "repeatWeekdays" | "repeatUntil" | "reimbursement"
  >,
  dateIso: string,
  todayIso?: string,
): ScheduleSpanRole {
  const span = itemSpanDays(item, todayIso);
  if (span === 0) return "single";
  const start = occurrenceStartOnDate(item, dateIso, todayIso);
  if (!start) return "single";
  if (dateIso === start) return "start";
  const end = addDaysIso(start, span);
  if (dateIso === end) return "end";
  return "middle";
}

export function getScheduleItemsForDate(
  items: ScheduleItem[],
  dateIso: string,
  todayIso?: string,
): ScheduleItem[] {
  return sortScheduleItems(
    items.filter((item) => occursOnDate(item, dateIso, todayIso)),
    todayIso,
  );
}

export type WeekSpanBar = {
  item: ScheduleItem;
  occStart: string;
  occEnd: string;
  segStartIso: string;
  segEndIso: string;
  startCol: number;
  colSpan: number;
  lane: number;
  startsBeforeWeek: boolean;
  endsAfterWeek: boolean;
  allOutsideMonth: boolean;
};

export type WeekRowLayout = {
  weekStart: string;
  weekEnd: string;
  days: MonthGridCell[];
  bars: WeekSpanBar[];
  colLanes: number[];
  laneCount: number;
};

/**
 * Splits a flat month grid into 7-day week rows and lays out multi-day items
 * (`itemSpanDays(item) > 0`) as continuous horizontal spanning bars packed into
 * non-overlapping vertical lanes.
 */
export function buildMonthWeekLayouts(
  cells: MonthGridCell[],
  items: ScheduleItem[],
  todayIso?: string,
): WeekRowLayout[] {
  const multiDayItems = sortScheduleItems(
    items.filter((item) => itemSpanDays(item, todayIso) > 0),
    todayIso,
  );
  const orderIndex = new Map<string, number>();
  multiDayItems.forEach((item, idx) => orderIndex.set(item.id, idx));

  const weeks: WeekRowLayout[] = [];
  for (let w = 0; w < cells.length; w += 7) {
    const days = cells.slice(w, w + 7);
    if (days.length === 0) continue;
    const weekStart = days[0].date;
    const weekEnd = days[days.length - 1].date;
    const rawBars: WeekSpanBar[] = [];

    for (const item of multiDayItems) {
      const spanDays = itemSpanDays(item, todayIso);
      if (spanDays <= 0) continue;
      const seenStarts = new Set<string>();
      for (let col = 0; col < days.length; col++) {
        const occStart = occurrenceStartOnDate(item, days[col].date, todayIso);
        if (!occStart || seenStarts.has(occStart)) continue;
        seenStarts.add(occStart);
        const occEnd = addDaysIso(occStart, spanDays);
        const segStartIso = occStart < weekStart ? weekStart : occStart;
        const segEndIso = occEnd > weekEnd ? weekEnd : occEnd;
        const startCol = Math.max(
          0,
          Math.min(days.length - 1, diffDaysIso(weekStart, segStartIso)),
        );
        const endCol = Math.max(
          startCol,
          Math.min(days.length - 1, diffDaysIso(weekStart, segEndIso)),
        );
        const colSpan = endCol - startCol + 1;
        let allOutsideMonth = true;
        for (let c = startCol; c <= endCol; c++) {
          if (days[c]?.inMonth) {
            allOutsideMonth = false;
            break;
          }
        }
        rawBars.push({
          item,
          occStart,
          occEnd,
          segStartIso,
          segEndIso,
          startCol,
          colSpan,
          lane: 0,
          startsBeforeWeek: occStart < weekStart,
          endsAfterWeek: occEnd > weekEnd,
          allOutsideMonth,
        });
      }
    }

    rawBars.sort((a, b) => {
      if (a.startCol !== b.startCol) return a.startCol - b.startCol;
      if (a.colSpan !== b.colSpan) return b.colSpan - a.colSpan;
      if (a.occStart !== b.occStart) return a.occStart.localeCompare(b.occStart);
      return (
        (orderIndex.get(a.item.id) ?? 0) - (orderIndex.get(b.item.id) ?? 0)
      );
    });

    const lanes: boolean[][] = [];
    const colLanes = new Array<number>(days.length).fill(0);
    for (const bar of rawBars) {
      let assigned = -1;
      for (let l = 0; l < lanes.length; l++) {
        let free = true;
        for (let c = bar.startCol; c < bar.startCol + bar.colSpan; c++) {
          if (lanes[l][c]) {
            free = false;
            break;
          }
        }
        if (free) {
          assigned = l;
          break;
        }
      }
      if (assigned === -1) {
        assigned = lanes.length;
        lanes.push(new Array<boolean>(days.length).fill(false));
      }
      for (let c = bar.startCol; c < bar.startCol + bar.colSpan; c++) {
        lanes[assigned][c] = true;
        if (assigned + 1 > colLanes[c]) colLanes[c] = assigned + 1;
      }
      bar.lane = assigned;
    }

    weeks.push({
      weekStart,
      weekEnd,
      days,
      bars: rawBars,
      colLanes,
      laneCount: lanes.length,
    });
  }

  return weeks;
}

export function isScheduleItemCompleted(
  item: Pick<
    ScheduleItem,
    | "date"
    | "endDate"
    | "repeat"
    | "repeatWeekdays"
    | "repeatUntil"
    | "checkable"
    | "completedDates"
    | "reimbursement"
  >,
  dateIso: string,
): boolean {
  if (item.reimbursement) {
    return item.reimbursement.status === "paid";
  }
  if (!item.checkable || !item.completedDates?.length) return false;
  const key = occurrenceStartOnDate(item, dateIso) || dateIso;
  return item.completedDates.includes(key) || item.completedDates.includes(dateIso);
}

export function toggleScheduleItemCompleted(
  item: ScheduleItem,
  dateIso: string,
): ScheduleItem {
  if (!item.checkable) return item;
  const key = occurrenceStartOnDate(item, dateIso) || dateIso;
  const set = new Set(item.completedDates || []);
  if (set.has(key)) set.delete(key);
  else set.add(key);
  const nextDates = [...set].sort();
  if (nextDates.length === 0) {
    const { completedDates: _, ...rest } = item;
    return rest;
  }
  return { ...item, completedDates: nextDates };
}

export function formatRepeatSummary(
  item: Pick<ScheduleItem, "date" | "repeat" | "repeatWeekdays" | "repeatUntil">,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const repeat = item.repeat || "none";
  if (repeat === "none") return "";
  const names = lang === "en-US" ? WEEKDAY_NAMES_EN : WEEKDAY_NAMES_ZH;
  if (repeat === "weekly" && item.repeatWeekdays && item.repeatWeekdays.length > 0) {
    const defaultDow = weekdayIndexIso(item.date);
    if (
      item.repeatWeekdays.length > 1 ||
      item.repeatWeekdays[0] !== defaultDow
    ) {
      const daysText = item.repeatWeekdays.map((d) => names[d]).join("、");
      return lang === "en-US"
        ? `Weekly (${item.repeatWeekdays.map((d) => names[d]).join(", ")})`
        : `每周 ${daysText}`;
    }
  }
  if (lang === "en-US") {
    const labels: Record<Exclude<ScheduleRepeat, "none">, string> = {
      daily: "Daily",
      weekdays: "Weekdays",
      weekly: "Weekly",
      monthly: "Monthly",
      yearly: "Yearly",
    };
    return labels[repeat];
  }
  return SCHEDULE_REPEAT_LABELS[repeat];
}

export function normalizeAdvanceValue(raw: unknown): number {
  const n = typeof raw === "number" ? Math.round(raw) : Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_SCHEDULE_REMINDER_RULES.advanceValue;
  return Math.min(999, Math.max(1, Math.round(n)));
}

export function normalizeReminderRules(raw: unknown): ScheduleReminderRules {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_SCHEDULE_REMINDER_RULES };
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.advanceValue !== undefined ||
    obj.advanceUnit !== undefined ||
    obj.enabled !== undefined ||
    obj.once !== undefined
  ) {
    const advanceUnit = SCHEDULE_REMINDER_UNITS.includes(
      obj.advanceUnit as ScheduleReminderUnit,
    )
      ? (obj.advanceUnit as ScheduleReminderUnit)
      : DEFAULT_SCHEDULE_REMINDER_RULES.advanceUnit;
    const advanceValue =
      obj.advanceValue !== undefined
        ? normalizeAdvanceValue(obj.advanceValue)
        : DEFAULT_SCHEDULE_REMINDER_RULES.advanceValue;
    return {
      enabled: obj.enabled !== false,
      advanceValue,
      advanceUnit,
      ...(obj.once === true ? { once: true } : {}),
    };
  }
  if (typeof obj.sameDay === "boolean" || typeof obj.nextDay === "boolean") {
    return {
      enabled: obj.sameDay === true || obj.nextDay === true,
      advanceValue: 1,
      advanceUnit: "day",
    };
  }
  return { ...DEFAULT_SCHEDULE_REMINDER_RULES };
}

export function reminderLeadMs(rules: ScheduleReminderRules): number {
  const value = normalizeAdvanceValue(rules.advanceValue);
  switch (rules.advanceUnit) {
    case "minute":
      return value * 60_000;
    case "hour":
      return value * 3_600_000;
    case "day":
      return value * 86_400_000;
  }
}

export function formatReminderLead(
  rules: ScheduleReminderRules,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const value = normalizeAdvanceValue(rules.advanceValue);
  if (lang === "en-US") {
    const unit =
      rules.advanceUnit === "minute"
        ? value === 1
          ? "min"
          : "mins"
        : rules.advanceUnit === "hour"
          ? value === 1
            ? "hr"
            : "hrs"
          : value === 1
            ? "day"
            : "days";
    return `${value} ${unit} before${rules.once ? " (once)" : ""}`;
  }
  return `提前 ${value} ${SCHEDULE_REMINDER_UNIT_LABELS[rules.advanceUnit]}${rules.once ? "（仅一次）" : ""}`;
}

export function effectiveItemReminder(
  item: Pick<ScheduleItem, "reminder">,
  legacyGlobal?: ScheduleReminderRules,
): ScheduleReminderRules {
  if (item.reminder) return normalizeReminderRules(item.reminder);
  if (legacyGlobal) return normalizeReminderRules(legacyGlobal);
  return { ...DEFAULT_SCHEDULE_REMINDER_RULES };
}

function validReminderObject(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  const allowedRuleKeys = new Set([
    "enabled",
    "advanceValue",
    "advanceUnit",
    "once",
    "sameDay",
    "nextDay",
  ]);
  return !(
    Object.keys(r).some((k) => !allowedRuleKeys.has(k)) ||
    (r.enabled !== undefined && typeof r.enabled !== "boolean") ||
    (r.once !== undefined && typeof r.once !== "boolean") ||
    (r.advanceValue !== undefined &&
      (!Number.isInteger(r.advanceValue) ||
        (r.advanceValue as number) < 1 ||
        (r.advanceValue as number) > 999)) ||
    (r.advanceUnit !== undefined &&
      !SCHEDULE_REMINDER_UNITS.includes(
        r.advanceUnit as ScheduleReminderUnit,
      )) ||
    (r.sameDay !== undefined && typeof r.sameDay !== "boolean") ||
    (r.nextDay !== undefined && typeof r.nextDay !== "boolean")
  );
}

export function defaultScheduleState(now = new Date()): ScheduleState {
  const today = formatIsoDate(now);
  return {
    version: 1,
    month: formatIsoMonth(now),
    selectedDate: today,
    items: [],
  };
}

export function normalizeScheduleState(
  raw: unknown,
  now = new Date(),
): ScheduleState {
  const fallback = defaultScheduleState(now);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const legacyGlobal =
    obj.reminderRules !== undefined
      ? normalizeReminderRules(obj.reminderRules)
      : undefined;
  const items: ScheduleItem[] = Array.isArray(obj.items)
    ? obj.items.flatMap((entry: unknown) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry))
          return [];
        const item = entry as Record<string, unknown>;
        if (
          typeof item.id !== "string" ||
          !item.id ||
          !isValidIsoDate(item.date) ||
          typeof item.title !== "string"
        )
          return [];
        const endDate =
          isValidIsoDate(item.endDate) && item.endDate > item.date
            ? item.endDate
            : undefined;
        const tone = SCHEDULE_TONES.includes(item.tone as ScheduleTone)
          ? (item.tone as ScheduleTone)
          : "normal";
        const repeat =
          SCHEDULE_REPEAT_MODES.includes(item.repeat as ScheduleRepeat) &&
          item.repeat !== "none"
            ? (item.repeat as ScheduleRepeat)
            : undefined;
        const repeatWeekdays =
          repeat === "weekly"
            ? normalizeRepeatWeekdays(item.repeatWeekdays)
            : undefined;
        const repeatUntil =
          repeat &&
          isValidIsoDate(item.repeatUntil) &&
          item.repeatUntil >= item.date
            ? item.repeatUntil
            : undefined;
        const checkable = item.checkable === true ? true : undefined;
        const completedDates =
          checkable && Array.isArray(item.completedDates)
            ? [
                ...new Set(
                  item.completedDates.filter((d): d is string =>
                    isValidIsoDate(d),
                  ),
                ),
              ].sort()
            : undefined;
        const reminder =
          item.reminder !== undefined
            ? normalizeReminderRules(item.reminder)
            : legacyGlobal
              ? { ...legacyGlobal }
              : undefined;
        const reimbursement = normalizeReimbursement(
          item.reimbursement,
          item.date,
        );
        const rawKind = SCHEDULE_ITEM_KINDS.includes(
          item.kind as ScheduleItemKind,
        )
          ? (item.kind as ScheduleItemKind)
          : undefined;
        const presetKind = reimbursement
          ? "reimbursement"
          : SCHEDULE_PRESET_KINDS.includes(
                item.presetKind as SchedulePresetKind,
              )
            ? (item.presetKind as SchedulePresetKind)
            : rawKind &&
                (SCHEDULE_PRESET_KINDS as readonly string[]).includes(rawKind)
              ? (rawKind as SchedulePresetKind)
              : undefined;
        const kind: ScheduleItemKind | undefined = reimbursement
          ? "reimbursement"
          : rawKind;
        const startHalf = SCHEDULE_HALF_DAY_SLOTS.includes(
          item.startHalf as ScheduleHalfDaySlot,
        )
          ? (item.startHalf as ScheduleHalfDaySlot)
          : undefined;
        const endHalf = SCHEDULE_HALF_DAY_SLOTS.includes(
          item.endHalf as ScheduleHalfDaySlot,
        )
          ? (item.endHalf as ScheduleHalfDaySlot)
          : undefined;
        const location =
          typeof item.location === "string" && item.location.trim()
            ? item.location.trim().slice(0, 200)
            : undefined;
        const parsed: ScheduleItem = {
          id: item.id,
          date: item.date,
          time: typeof item.time === "string" ? item.time : "",
          title: item.title,
          tone,
        };
        if (kind) parsed.kind = kind;
        if (typeof item.details === "string" && item.details.trim()) {
          parsed.details = item.details.trim().slice(0, 4000);
        }
        if (reimbursement) {
          parsed.presetKind = "reimbursement";
          parsed.reimbursement = reimbursement;
        } else {
          if (presetKind) parsed.presetKind = presetKind;
          if (endDate) parsed.endDate = endDate;
          if (startHalf) parsed.startHalf = startHalf;
          if (endHalf) parsed.endHalf = endHalf;
          if (location) parsed.location = location;
          if (repeat) parsed.repeat = repeat;
          if (repeatWeekdays) parsed.repeatWeekdays = repeatWeekdays;
          if (repeatUntil) parsed.repeatUntil = repeatUntil;
          if (checkable) parsed.checkable = true;
          if (completedDates && completedDates.length > 0) {
            parsed.completedDates = completedDates;
          }
        }
        if (reminder) parsed.reminder = reminder;
        if (
          typeof item.sortOrder === "number" &&
          Number.isFinite(item.sortOrder)
        ) {
          parsed.sortOrder = item.sortOrder;
        }
        if (
          typeof item.meetingCardId === "string" &&
          item.meetingCardId.trim()
        ) {
          parsed.meetingCardId = item.meetingCardId.trim().slice(0, 128);
        }
        if (
          typeof item.updatedAt === "number" &&
          Number.isFinite(item.updatedAt) &&
          item.updatedAt > 0
        ) {
          parsed.updatedAt = item.updatedAt;
        }
        return [parsed];
      })
    : [];
  const selectedDate = isValidIsoDate(obj.selectedDate)
    ? obj.selectedDate
    : isValidIsoDate(obj.selected)
      ? obj.selected
      : fallback.selectedDate;
  const month = isValidIsoMonth(obj.month)
    ? obj.month
    : isValidIsoDate(obj.selectedDate)
      ? obj.selectedDate.slice(0, 7)
      : isValidIsoDate(obj.selected)
        ? obj.selected.slice(0, 7)
        : isValidIsoDate(obj.weekStart)
          ? obj.weekStart.slice(0, 7)
          : fallback.month;
  return {
    version: 1,
    month,
    selectedDate,
    ...(isValidIsoDate(obj.baseDate) ? { baseDate: obj.baseDate } : {}),
    items,
    ...(legacyGlobal ? { reminderRules: legacyGlobal } : {}),
  };
}

export function parseScheduleState(
  text: string,
  now = new Date(),
): ScheduleState {
  try {
    return normalizeScheduleState(JSON.parse(text), now);
  } catch {
    return defaultScheduleState(now);
  }
}

function validReimbursementObject(
  raw: unknown,
  startDate: string,
): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  const allowedKeys = new Set([
    "reimbursementType",
    "linkedTripId",
    "amounts",
    "amount",
    "status",
    "history",
    "paidDate",
  ]);
  if (Object.keys(r).some((k) => !allowedKeys.has(k))) return false;
  if (
    r.reimbursementType !== undefined &&
    !REIMBURSEMENT_TYPES.includes(r.reimbursementType as ReimbursementType)
  ) {
    return false;
  }
  if (
    r.linkedTripId !== undefined &&
    (typeof r.linkedTripId !== "string" || r.linkedTripId.length > 128)
  ) {
    return false;
  }
  if (r.amounts !== undefined) {
    if (!Array.isArray(r.amounts) || r.amounts.length > 100) return false;
    for (const entry of r.amounts) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return false;
      }
      const e = entry as Record<string, unknown>;
      const eKeys = Object.keys(e);
      if (eKeys.some((k) => k !== "id" && k !== "label" && k !== "amount")) {
        return false;
      }
      if (typeof e.id !== "string" || !e.id || e.id.length > 64) return false;
      if (
        e.label !== undefined &&
        (typeof e.label !== "string" || e.label.length > 100)
      ) {
        return false;
      }
      if (
        typeof e.amount !== "number" ||
        !Number.isFinite(e.amount) ||
        e.amount < 0 ||
        e.amount > 1e12
      ) {
        return false;
      }
    }
  }
  if (!REIMBURSEMENT_STATUSES.includes(r.status as ReimbursementStatus)) {
    return false;
  }
  if (
    r.amount !== undefined &&
    (typeof r.amount !== "number" ||
      !Number.isFinite(r.amount) ||
      r.amount < 0 ||
      r.amount > 1e12)
  ) {
    return false;
  }
  if (!Array.isArray(r.history) || r.history.length > 500) return false;
  for (const entry of r.history) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return false;
    }
    const e = entry as Record<string, unknown>;
    const eKeys = Object.keys(e);
    if (eKeys.some((k) => k !== "date" && k !== "status")) return false;
    if (!isValidIsoDate(e.date)) return false;
    if (!REIMBURSEMENT_STATUSES.includes(e.status as ReimbursementStatus)) {
      return false;
    }
  }
  if (r.paidDate !== undefined) {
    if (!isValidIsoDate(r.paidDate) || r.paidDate < startDate) return false;
  }
  return true;
}

export function validScheduleState(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const obj = data as Record<string, unknown>;
  const allowedKeys = new Set([
    "version",
    "month",
    "selected",
    "selectedDate",
    "weekStart",
    "baseDate",
    "items",
    "reminderRules",
  ]);
  if (Object.keys(obj).some((k) => !allowedKeys.has(k))) return false;
  if (obj.version !== undefined && obj.version !== 1) return false;
  if (obj.month !== undefined && !isValidIsoMonth(obj.month)) return false;
  if (obj.selected !== undefined && !isValidIsoDate(obj.selected)) return false;
  if (obj.selectedDate !== undefined && !isValidIsoDate(obj.selectedDate))
    return false;
  if (obj.weekStart !== undefined && !isValidIsoDate(obj.weekStart))
    return false;
  if (obj.baseDate !== undefined && !isValidIsoDate(obj.baseDate)) return false;
  if (obj.reminderRules !== undefined && !validReminderObject(obj.reminderRules))
    return false;
  if (obj.items !== undefined) {
    if (!Array.isArray(obj.items) || obj.items.length > 2000) return false;
    const seen = new Set<string>();
    for (const raw of obj.items) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const item = raw as Record<string, unknown>;
      const itemKeys = new Set([
        "id",
        "kind",
        "date",
        "endDate",
        "startHalf",
        "endHalf",
        "location",
        "period",
        "time",
        "title",
        "details",
        "tone",
        "repeat",
        "repeatWeekdays",
        "repeatUntil",
        "checkable",
        "completedDates",
        "reminder",
        "sortOrder",
        "meetingCardId",
        "presetKind",
        "reimbursement",
        "updatedAt",
      ]);
      if (Object.keys(item).some((k) => !itemKeys.has(k))) return false;
      if (
        typeof item.id !== "string" ||
        !item.id ||
        item.id.length > 128 ||
        seen.has(item.id)
      )
        return false;
      seen.add(item.id);
      if (
        item.kind !== undefined &&
        !SCHEDULE_ITEM_KINDS.includes(item.kind as ScheduleItemKind)
      )
        return false;
      if (!isValidIsoDate(item.date)) return false;
      if (item.endDate !== undefined) {
        if (!isValidIsoDate(item.endDate) || item.endDate < item.date)
          return false;
      }
      if (
        item.startHalf !== undefined &&
        !SCHEDULE_HALF_DAY_SLOTS.includes(item.startHalf as ScheduleHalfDaySlot)
      )
        return false;
      if (
        item.endHalf !== undefined &&
        !SCHEDULE_HALF_DAY_SLOTS.includes(item.endHalf as ScheduleHalfDaySlot)
      )
        return false;
      if (
        item.location !== undefined &&
        (typeof item.location !== "string" || item.location.length > 200)
      )
        return false;
      if (
        item.period !== undefined &&
        !SCHEDULE_PERIODS.includes(item.period as SchedulePeriod)
      )
        return false;
      if (
        item.time !== undefined &&
        (typeof item.time !== "string" || item.time.length > 80)
      )
        return false;
      if (
        typeof item.title !== "string" ||
        !item.title.trim() ||
        item.title.length > 2000
      )
        return false;
      if (
        item.details !== undefined &&
        (typeof item.details !== "string" || item.details.length > 4000)
      )
        return false;
      if (
        item.tone !== undefined &&
        !SCHEDULE_TONES.includes(item.tone as ScheduleTone)
      )
        return false;
      if (
        item.repeat !== undefined &&
        !SCHEDULE_REPEAT_MODES.includes(item.repeat as ScheduleRepeat)
      )
        return false;
      if (item.repeatWeekdays !== undefined) {
        if (
          !Array.isArray(item.repeatWeekdays) ||
          item.repeatWeekdays.length === 0 ||
          item.repeatWeekdays.length > 7
        )
          return false;
        const seenDays = new Set<number>();
        for (const d of item.repeatWeekdays) {
          if (
            !Number.isInteger(d) ||
            (d as number) < 0 ||
            (d as number) > 6 ||
            seenDays.has(d as number)
          )
            return false;
          seenDays.add(d as number);
        }
      }
      if (item.repeatUntil !== undefined) {
        if (!isValidIsoDate(item.repeatUntil) || item.repeatUntil < item.date)
          return false;
      }
      if (item.checkable !== undefined && typeof item.checkable !== "boolean")
        return false;
      if (item.completedDates !== undefined) {
        if (
          !Array.isArray(item.completedDates) ||
          item.completedDates.length > 2000
        )
          return false;
        for (const d of item.completedDates) {
          if (!isValidIsoDate(d)) return false;
        }
      }
      if (item.reminder !== undefined && !validReminderObject(item.reminder))
        return false;
      if (
        item.sortOrder !== undefined &&
        (typeof item.sortOrder !== "number" || !Number.isFinite(item.sortOrder))
      )
        return false;
      if (
        item.meetingCardId !== undefined &&
        (typeof item.meetingCardId !== "string" ||
          item.meetingCardId.length > 128)
      )
        return false;
      if (
        item.presetKind !== undefined &&
        !SCHEDULE_PRESET_KINDS.includes(item.presetKind as SchedulePresetKind)
      )
        return false;
      if (
        item.reimbursement !== undefined &&
        !validReimbursementObject(item.reimbursement, item.date)
      )
        return false;
      if (
        item.updatedAt !== undefined &&
        (typeof item.updatedAt !== "number" ||
          !Number.isFinite(item.updatedAt) ||
          item.updatedAt < 0)
      )
        return false;
    }
  }
  try {
    return JSON.stringify(obj).length <= 500_000;
  } catch {
    return false;
  }
}

export function validScheduleText(text: unknown): boolean {
  if (typeof text !== "string" || text.length > 500_000) return false;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return false;
  }
  return validScheduleState(data);
}

export function hasActiveReminderRules(rules: ScheduleReminderRules): boolean {
  return rules.enabled && normalizeAdvanceValue(rules.advanceValue) >= 1;
}

export const MATTER_ID_PREFIX = "matter:";

export const matterScheduleItemId = (cardId: string) =>
  `${MATTER_ID_PREFIX}${cardId}`;

export function matterCardIdFromItemId(id: string): string | undefined {
  return id.startsWith(MATTER_ID_PREFIX)
    ? id.slice(MATTER_ID_PREFIX.length)
    : undefined;
}

export type MatterState = {
  version: 1;
  date: string; // YYYY-MM-DD (start date)
  endDate?: string; // Optional inclusive YYYY-MM-DD end date (> date)
  time: string; // Time range, e.g. "08:30-12:00", "全天", ""
  title: string;
  details?: string;
  tone?: ScheduleTone;
  repeat?: ScheduleRepeat;
  repeatWeekdays?: number[];
  repeatUntil?: string;
  checkable?: boolean;
  completedDates?: string[];
  reminder?: ScheduleReminderRules;
  sortOrder?: number;
};

export function defaultMatterState(now = new Date()): MatterState {
  return {
    version: 1,
    date: formatIsoDate(now),
    time: defaultTimeRange(now),
    title: "",
    tone: "normal",
    checkable: true,
    reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES },
  };
}

export function matterCardTitle(title: string): string {
  const first = title
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  if (!first) return "事项";
  return first.length > 60 ? `${first.slice(0, 60)}…` : first;
}

export function parseMatterState(
  text: string,
  now = new Date(),
): MatterState {
  const fallback = defaultMatterState(now);
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
    const obj = raw as Record<string, unknown>;
    const date = isValidIsoDate(obj.date) ? obj.date : fallback.date;
    const endDate =
      isValidIsoDate(obj.endDate) && obj.endDate > date
        ? obj.endDate
        : undefined;
    const tone = SCHEDULE_TONES.includes(obj.tone as ScheduleTone)
      ? (obj.tone as ScheduleTone)
      : "normal";
    const repeat =
      SCHEDULE_REPEAT_MODES.includes(obj.repeat as ScheduleRepeat) &&
      obj.repeat !== "none"
        ? (obj.repeat as ScheduleRepeat)
        : undefined;
    const repeatWeekdays =
      repeat === "weekly"
        ? normalizeRepeatWeekdays(obj.repeatWeekdays)
        : undefined;
    const repeatUntil =
      repeat && isValidIsoDate(obj.repeatUntil) && obj.repeatUntil >= date
        ? obj.repeatUntil
        : undefined;
    const checkable = obj.checkable !== false;
    const completedDates =
      checkable && Array.isArray(obj.completedDates)
        ? [
            ...new Set(
              obj.completedDates.filter((d): d is string => isValidIsoDate(d)),
            ),
          ].sort()
        : undefined;
    const reminder =
      obj.reminder !== undefined
        ? normalizeReminderRules(obj.reminder)
        : { ...DEFAULT_SCHEDULE_REMINDER_RULES };
    const details =
      typeof obj.details === "string" && obj.details.trim()
        ? obj.details.trim().slice(0, 4000)
        : undefined;
    const parsed: MatterState = {
      version: 1,
      date,
      time: typeof obj.time === "string" ? obj.time : "",
      title: typeof obj.title === "string" ? obj.title : "",
      tone,
      checkable,
      reminder,
    };
    if (details) parsed.details = details;
    if (endDate) parsed.endDate = endDate;
    if (repeat) parsed.repeat = repeat;
    if (repeatWeekdays) parsed.repeatWeekdays = repeatWeekdays;
    if (repeatUntil) parsed.repeatUntil = repeatUntil;
    if (completedDates && completedDates.length > 0) {
      parsed.completedDates = completedDates;
    }
    if (
      typeof obj.sortOrder === "number" &&
      Number.isFinite(obj.sortOrder)
    ) {
      parsed.sortOrder = obj.sortOrder;
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function validMatterText(text: unknown): boolean {
  if (typeof text !== "string" || text.length > 16_000) return false;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return false;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const item = data as Record<string, unknown>;
  const allowedKeys = new Set([
    "version",
    "date",
    "endDate",
    "time",
    "title",
    "details",
    "tone",
    "repeat",
    "repeatWeekdays",
    "repeatUntil",
    "checkable",
    "completedDates",
    "reminder",
    "sortOrder",
  ]);
  if (Object.keys(item).some((k) => !allowedKeys.has(k))) return false;
  if (item.version !== undefined && item.version !== 1) return false;
  if (!isValidIsoDate(item.date)) return false;
  if (item.endDate !== undefined) {
    if (!isValidIsoDate(item.endDate) || item.endDate < item.date) return false;
  }
  if (
    item.time !== undefined &&
    (typeof item.time !== "string" || item.time.length > 80)
  )
    return false;
  if (
    typeof item.title !== "string" ||
    !item.title.trim() ||
    item.title.length > 2000
  )
    return false;
  if (
    item.details !== undefined &&
    (typeof item.details !== "string" || item.details.length > 4000)
  )
    return false;
  if (
    item.tone !== undefined &&
    !SCHEDULE_TONES.includes(item.tone as ScheduleTone)
  )
    return false;
  if (
    item.repeat !== undefined &&
    !SCHEDULE_REPEAT_MODES.includes(item.repeat as ScheduleRepeat)
  )
    return false;
  if (item.repeatWeekdays !== undefined) {
    if (
      !Array.isArray(item.repeatWeekdays) ||
      item.repeatWeekdays.length === 0 ||
      item.repeatWeekdays.length > 7
    )
      return false;
    const seenDays = new Set<number>();
    for (const d of item.repeatWeekdays) {
      if (
        !Number.isInteger(d) ||
        (d as number) < 0 ||
        (d as number) > 6 ||
        seenDays.has(d as number)
      )
        return false;
      seenDays.add(d as number);
    }
  }
  if (item.repeatUntil !== undefined) {
    if (!isValidIsoDate(item.repeatUntil) || item.repeatUntil < item.date)
      return false;
  }
  if (item.checkable !== undefined && typeof item.checkable !== "boolean")
    return false;
  if (item.completedDates !== undefined) {
    if (
      !Array.isArray(item.completedDates) ||
      item.completedDates.length > 2000
    )
      return false;
    for (const d of item.completedDates) {
      if (!isValidIsoDate(d)) return false;
    }
  }
  if (item.reminder !== undefined && !validReminderObject(item.reminder))
    return false;
  if (
    item.sortOrder !== undefined &&
    (typeof item.sortOrder !== "number" || !Number.isFinite(item.sortOrder))
  )
    return false;
  return true;
}

export function matterToScheduleItem(
  cardId: string,
  matter: MatterState,
): ScheduleItem {
  const item: ScheduleItem = {
    id: matterScheduleItemId(cardId),
    date: matter.date,
    time: matter.time,
    title: matter.title,
    tone: matter.tone || "normal",
  };
  if (matter.details && matter.details.trim()) {
    item.details = matter.details.trim().slice(0, 4000);
  }
  if (matter.endDate && matter.endDate > matter.date) {
    item.endDate = matter.endDate;
  }
  if (matter.repeat && matter.repeat !== "none") {
    item.repeat = matter.repeat;
    if (matter.repeat === "weekly" && matter.repeatWeekdays?.length) {
      item.repeatWeekdays = [...matter.repeatWeekdays];
    }
    if (matter.repeatUntil) item.repeatUntil = matter.repeatUntil;
  }
  if (matter.checkable !== false) {
    item.checkable = true;
    if (matter.completedDates?.length) {
      item.completedDates = [...matter.completedDates];
    }
  }
  if (matter.reminder) {
    item.reminder = { ...matter.reminder };
  }
  if (
    typeof matter.sortOrder === "number" &&
    Number.isFinite(matter.sortOrder)
  ) {
    item.sortOrder = matter.sortOrder;
  }
  return item;
}

export function toggleMatterCompleted(
  matter: MatterState,
  dateIso: string,
): MatterState {
  if (matter.checkable === false) return matter;
  const toggled = toggleScheduleItemCompleted(
    matterToScheduleItem("tmp", matter),
    dateIso,
  );
  const next: MatterState = { ...matter };
  if (toggled.completedDates?.length) {
    next.completedDates = toggled.completedDates;
  } else {
    delete next.completedDates;
  }
  return next;
}

export function matterTargetDate(
  matter: Pick<
    MatterState,
    "date" | "endDate" | "repeat" | "repeatWeekdays" | "repeatUntil"
  >,
  todayIso: string,
): string {
  return occurrenceStartOnDate(matter, todayIso) || matter.date;
}

export function mergeScheduleStates(
  states: ScheduleState[],
  fallbackNow = new Date(),
): ScheduleState | undefined {
  if (states.length === 0) return undefined;
  const fallback = defaultScheduleState(fallbackNow);
  const seenIds = new Set<string>();
  const items: ScheduleItem[] = [];
  let month: string | undefined;
  let selectedDate: string | undefined;
  let baseDate: string | undefined;

  for (const state of states) {
    if (!month && isValidIsoMonth(state.month)) month = state.month;
    if (!selectedDate && isValidIsoDate(state.selectedDate))
      selectedDate = state.selectedDate;
    if (!baseDate && isValidIsoDate(state.baseDate)) baseDate = state.baseDate;
    for (const item of state.items) {
      let id = item.id;
      if (seenIds.has(id)) {
        let suffix = 2;
        while (seenIds.has(`${id}-${suffix}`)) suffix++;
        id = `${id}-${suffix}`;
      }
      seenIds.add(id);
      items.push(id === item.id ? item : { ...item, id });
    }
  }

  return {
    version: 1,
    month: month || fallback.month,
    selectedDate: selectedDate || fallback.selectedDate,
    ...(baseDate ? { baseDate } : {}),
    items,
  };
}

export type TodayScheduleSummaryKind =
  | "empty"
  | "danger"
  | "important"
  | "active"
  | "upcoming"
  | "normal"
  | "done";

export type TodayScheduleSummary = {
  kind: TodayScheduleSummaryKind;
  label: string;
  tooltip: string;
  totalToday: number;
  importantCount: number;
  urgentCount: number;
  inProgressCount: number;
  upcomingCount: number;
  pendingCount: number;
};

export function summarizeTodaySchedule(
  items: ScheduleItem[],
  now = new Date(),
  lang: "zh-CN" | "en-US" = "zh-CN",
): TodayScheduleSummary {
  const todayIso = formatIsoDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayItems = getScheduleItemsForDate(items, todayIso, todayIso);
  const prefix = lang === "en-US" ? "Schedule" : "日程";

  if (todayItems.length === 0) {
    const label = lang === "en-US" ? "No events today" : "本日无日程";
    return {
      kind: "empty",
      label,
      tooltip: `${prefix} · ${label}`,
      totalToday: 0,
      importantCount: 0,
      urgentCount: 0,
      inProgressCount: 0,
      upcomingCount: 0,
      pendingCount: 0,
    };
  }

  let importantCount = 0;
  let urgentCount = 0;
  let inProgressCount = 0;
  let upcomingCount = 0;
  let pendingCount = 0;

  for (const item of todayItems) {
    const completed = isScheduleItemCompleted(item, todayIso);
    const spanDays = itemSpanDays(item, todayIso);
    const start = parseStartMinutes(item.time);
    const rawEnd = parseEndMinutes(item.time);
    const effectiveEnd =
      rawEnd !== undefined && start !== undefined && start >= 0
        ? rawEnd > start
          ? rawEnd
          : 24 * 60
        : undefined;
    const isSingleDayTimed =
      spanDays === 0 && start !== undefined && start >= 0;
    const isEnded =
      isSingleDayTimed &&
      (effectiveEnd !== undefined
        ? nowMinutes >= effectiveEnd
        : nowMinutes > start);
    const isActive = !completed && !isEnded;
    if (!isActive) continue;

    pendingCount++;
    if (item.tone === "danger" || item.tone === "info") importantCount++;
    if (item.tone === "danger") urgentCount++;
    if (
      item.tone !== "note" &&
      isSingleDayTimed &&
      effectiveEnd !== undefined &&
      nowMinutes >= start &&
      nowMinutes < effectiveEnd
    ) {
      inProgressCount++;
    }
    if (
      item.tone !== "note" &&
      isSingleDayTimed &&
      (effectiveEnd !== undefined ? nowMinutes < start : nowMinutes <= start)
    ) {
      upcomingCount++;
    }
  }

  let kind: TodayScheduleSummaryKind;
  let label: string;
  if (importantCount > 0) {
    kind = urgentCount > 0 ? "danger" : "important";
    label =
      lang === "en-US"
        ? `${importantCount} important ${importantCount === 1 ? "event" : "events"}`
        : `${importantCount}个重要日程`;
  } else if (inProgressCount > 0) {
    kind = "active";
    label =
      lang === "en-US"
        ? `${inProgressCount} in progress`
        : `${inProgressCount}个日程进行中`;
  } else if (upcomingCount > 0) {
    kind = "upcoming";
    label =
      lang === "en-US"
        ? `${upcomingCount} upcoming ${upcomingCount === 1 ? "event" : "events"}`
        : `${upcomingCount}个即将到来的日程`;
  } else if (pendingCount > 0) {
    kind = "normal";
    label =
      lang === "en-US"
        ? `${pendingCount} ${pendingCount === 1 ? "event" : "events"} today`
        : `今日${pendingCount}个日程`;
  } else {
    kind = "done";
    label =
      lang === "en-US" ? "Today's schedule done" : "今日日程已完成";
  }

  const tooltipParts = [prefix, label];
  if (importantCount > 0 && inProgressCount > 0) {
    tooltipParts.push(
      lang === "en-US"
        ? `${inProgressCount} in progress`
        : `${inProgressCount}个日程进行中`,
    );
  }
  if ((importantCount > 0 || inProgressCount > 0) && upcomingCount > 0) {
    tooltipParts.push(
      lang === "en-US"
        ? `${upcomingCount} upcoming ${upcomingCount === 1 ? "event" : "events"}`
        : `${upcomingCount}个即将到来的日程`,
    );
  }

  return {
    kind,
    label,
    tooltip: tooltipParts.join(" · "),
    totalToday: todayItems.length,
    importantCount,
    urgentCount,
    inProgressCount,
    upcomingCount,
    pendingCount,
  };
}

export type ScheduleHalfDay = "am" | "pm" | "allDay";

export const SCHEDULE_HALF_DAY_TIMES: Record<ScheduleHalfDay, string> = {
  am: "09:00-12:00",
  pm: "13:30-18:00",
  allDay: "全天",
};

export function deriveTimeFromHalfDayRange(
  startDate: string,
  startHalf: ScheduleHalfDaySlot,
  endDate: string | undefined,
  endHalf: ScheduleHalfDaySlot,
): string {
  if (!endDate || endDate <= startDate) {
    if (startHalf === "am" && endHalf === "am") {
      return SCHEDULE_HALF_DAY_TIMES.am;
    }
    if (startHalf === "pm" && endHalf === "pm") {
      return SCHEDULE_HALF_DAY_TIMES.pm;
    }
    return "全天";
  }
  return "全天";
}

export function inferHalfDaySlotsFromItem(
  item: Pick<ScheduleItem, "date" | "endDate" | "time" | "startHalf" | "endHalf">,
): { startHalf: ScheduleHalfDaySlot; endHalf: ScheduleHalfDaySlot } {
  if (item.startHalf && item.endHalf) {
    return { startHalf: item.startHalf, endHalf: item.endHalf };
  }
  const isSingleDay = !item.endDate || item.endDate <= item.date;
  if (isSingleDay) {
    const trimmed = item.time.trim();
    if (trimmed === SCHEDULE_HALF_DAY_TIMES.am) {
      return { startHalf: "am", endHalf: "am" };
    }
    if (trimmed === SCHEDULE_HALF_DAY_TIMES.pm) {
      return { startHalf: "pm", endHalf: "pm" };
    }
  }
  return {
    startHalf: item.startHalf ?? "am",
    endHalf: item.endHalf ?? "pm",
  };
}

export function formatHalfDayRange(
  startIso: string,
  startHalf: ScheduleHalfDaySlot | undefined,
  endIso: string | undefined,
  endHalf: ScheduleHalfDaySlot | undefined,
  lang: "zh-CN" | "en-US" = "zh-CN",
): string {
  const sHalf: ScheduleHalfDaySlot = startHalf ?? "am";
  const eHalf: ScheduleHalfDaySlot = endHalf ?? "pm";
  const slotLabel = (slot: ScheduleHalfDaySlot) =>
    lang === "en-US" ? (slot === "am" ? "AM" : "PM") : SCHEDULE_HALF_DAY_SLOT_LABELS[slot];

  if (!endIso || endIso <= startIso) {
    if (sHalf === eHalf) {
      return `${formatFullDate(startIso, lang)} ${slotLabel(sHalf)}`;
    }
    return `${formatFullDate(startIso, lang)} ${lang === "en-US" ? "All day" : "全天"}`;
  }

  const sameYear = startIso.slice(0, 4) === endIso.slice(0, 4);
  if (lang === "en-US") {
    return sameYear
      ? `${formatMonthDay(startIso, lang)} ${slotLabel(sHalf)} – ${formatMonthDay(endIso, lang)} ${slotLabel(eHalf)}, ${startIso.slice(0, 4)}`
      : `${startIso} ${slotLabel(sHalf)} – ${endIso} ${slotLabel(eHalf)}`;
  }
  return sameYear
    ? `${startIso.slice(0, 4)}年${formatMonthDay(startIso, lang)} ${slotLabel(sHalf)} – ${formatMonthDay(endIso, lang)} ${slotLabel(eHalf)}`
    : `${startIso} ${slotLabel(sHalf)} – ${endIso} ${slotLabel(eHalf)}`;
}

export const SCHEDULE_PRESET_LABELS: Record<SchedulePresetKind, string> = {
  trip: "出差",
  "comp-leave": "调休",
  leave: "请假",
  overtime: "加班",
  reimbursement: "报销",
};

export function classifySchedulePreset(
  item: Pick<ScheduleItem, "title" | "kind" | "presetKind" | "reimbursement">,
): SchedulePresetKind | undefined {
  if (item.reimbursement) return "reimbursement";
  if (item.kind) {
    return (SCHEDULE_PRESET_KINDS as readonly string[]).includes(item.kind)
      ? (item.kind as SchedulePresetKind)
      : undefined;
  }
  if (item.presetKind) return item.presetKind;
  const title = item.title.trim();
  if (/^(?:报销|reimbursement)(?:\s|[（(·:：\-]|$)/i.test(title)) {
    return "reimbursement";
  }
  if (/^(?:出差|business\s+trip)(?:\s|[（(·:：\-]|$)/i.test(title)) {
    return "trip";
  }
  if (/^(?:调休|comp\s+leave)(?:\s|[（(·:：\-]|$)/i.test(title)) {
    return "comp-leave";
  }
  if (/^(?:请假|leave)(?:\s|[（(·:：\-]|$)/i.test(title)) {
    return "leave";
  }
  if (/^(?:加班|overtime)(?:\s|[（(·:：\-]|$)/i.test(title)) {
    return "overtime";
  }
  return undefined;
}

export function buildPresetScheduleItem(params: {
  id: string;
  date: string;
  kind: SchedulePresetKind;
  halfDay?: ScheduleHalfDay;
  location?: string;
  amount?: number;
  note?: string;
  lang?: "zh-CN" | "en-US";
}): ScheduleItem {
  const lang = params.lang ?? "zh-CN";
  const location = (params.location ?? "").replace(/\s+/g, " ").trim();
  const note = (params.note ?? "").replace(/\s+/g, " ").trim();
  const halfDay = params.halfDay ?? "allDay";
  const isEn = lang === "en-US";

  let title: string;
  let time: string;
  let tone: ScheduleTone;
  let startHalf: ScheduleHalfDaySlot | undefined;
  let endHalf: ScheduleHalfDaySlot | undefined;
  let itemLocation: string | undefined;
  let reimbursement: ScheduleReimbursement | undefined;

  switch (params.kind) {
    case "trip": {
      time = SCHEDULE_HALF_DAY_TIMES[halfDay];
      tone = "info";
      startHalf = halfDay === "pm" ? "pm" : "am";
      endHalf = halfDay === "am" ? "am" : "pm";
      if (location) itemLocation = location.slice(0, 200);
      const baseTitle = isEn
        ? halfDay === "am"
          ? "Business trip (AM)"
          : halfDay === "pm"
            ? "Business trip (PM)"
            : "Business trip"
        : halfDay === "am"
          ? "出差（上半天）"
          : halfDay === "pm"
            ? "出差（下半天）"
            : "出差";
      title = location || baseTitle;
      break;
    }
    case "comp-leave": {
      time = SCHEDULE_HALF_DAY_TIMES[halfDay];
      tone = "muted";
      startHalf = halfDay === "pm" ? "pm" : "am";
      endHalf = halfDay === "am" ? "am" : "pm";
      title = isEn
        ? halfDay === "am"
          ? "Comp leave (AM)"
          : halfDay === "pm"
            ? "Comp leave (PM)"
            : "Comp leave"
        : halfDay === "am"
          ? "调休（上半天）"
          : halfDay === "pm"
            ? "调休（下半天）"
            : "调休";
      break;
    }
    case "leave": {
      time = SCHEDULE_HALF_DAY_TIMES[halfDay];
      tone = "muted";
      startHalf = halfDay === "pm" ? "pm" : "am";
      endHalf = halfDay === "am" ? "am" : "pm";
      title = isEn
        ? halfDay === "am"
          ? "Leave (AM)"
          : halfDay === "pm"
            ? "Leave (PM)"
            : "Leave"
        : halfDay === "am"
          ? "请假（上半天）"
          : halfDay === "pm"
            ? "请假（下半天）"
            : "请假";
      break;
    }
    case "overtime": {
      time = "";
      tone = "danger";
      startHalf = "am";
      endHalf = "pm";
      title = isEn ? "Overtime" : "加班";
      break;
    }
    case "reimbursement": {
      time = "";
      tone = "normal";
      const baseTitle = isEn ? "Reimbursement" : "报销";
      title = note || baseTitle;
      const amount = normalizeReimbursementAmount(params.amount);
      reimbursement = {
        reimbursementType: "general",
        ...(amount !== undefined
          ? { amount, amounts: [{ id: "amt-1", amount }] }
          : {}),
        status: "unsubmitted",
        history: [{ date: params.date, status: "unsubmitted" }],
      };
      break;
    }
  }

  return {
    id: params.id,
    kind: params.kind,
    date: params.date,
    time,
    title,
    tone,
    presetKind: params.kind,
    ...(startHalf ? { startHalf } : {}),
    ...(endHalf ? { endHalf } : {}),
    ...(itemLocation ? { location: itemLocation } : {}),
    ...(reimbursement ? { reimbursement } : {}),
    reminder: { ...DEFAULT_SCHEDULE_REMINDER_RULES, enabled: false },
  };
}

export function moveScheduleItemByDays(
  item: ScheduleItem,
  deltaDays: number,
): ScheduleItem {
  if (!deltaDays || !Number.isInteger(deltaDays)) return item;
  const nextDate = addDaysIso(item.date, deltaDays);
  if (!isValidIsoDate(nextDate)) return item;
  const next: ScheduleItem = { ...item, date: nextDate };
  delete next.sortOrder;

  if (item.reimbursement) {
    const shiftedHistory: ReimbursementStatusChange[] = [];
    for (const entry of item.reimbursement.history) {
      const shiftedDate = addDaysIso(entry.date, deltaDays);
      if (!isValidIsoDate(shiftedDate)) return item;
      shiftedHistory.push({ date: shiftedDate, status: entry.status });
    }
    let shiftedPaidDate: string | undefined;
    if (item.reimbursement.paidDate) {
      shiftedPaidDate = addDaysIso(item.reimbursement.paidDate, deltaDays);
      if (!isValidIsoDate(shiftedPaidDate)) return item;
    }
    next.reimbursement = {
      ...item.reimbursement,
      history: compactReimbursementHistory(shiftedHistory, nextDate),
      ...(shiftedPaidDate ? { paidDate: shiftedPaidDate } : {}),
    };
    delete next.endDate;
    return next;
  }

  if (item.endDate && item.endDate > item.date) {
    const nextEnd = addDaysIso(item.endDate, deltaDays);
    if (!isValidIsoDate(nextEnd)) return item;
    next.endDate = nextEnd;
  }

  if (isRecurringItem(item)) {
    if (item.repeatUntil) {
      const nextUntil = addDaysIso(item.repeatUntil, deltaDays);
      if (!isValidIsoDate(nextUntil)) return item;
      next.repeatUntil = nextUntil;
    }
    if (item.repeat === "weekly" && item.repeatWeekdays?.length) {
      const shifted = normalizeRepeatWeekdays(
        item.repeatWeekdays.map((d) => (((d + deltaDays) % 7) + 7) % 7),
      );
      if (shifted && (shifted.length > 1 || shifted[0] !== weekdayIndexIso(nextDate))) {
        next.repeatWeekdays = shifted;
      } else {
        delete next.repeatWeekdays;
      }
    }
  }

  if (item.checkable && item.completedDates?.length) {
    const shiftedDates = [
      ...new Set(
        item.completedDates
          .map((d) => addDaysIso(d, deltaDays))
          .filter((d) => isValidIsoDate(d) && occursOnDate(next, d)),
      ),
    ].sort();
    if (shiftedDates.length > 0) {
      next.completedDates = shiftedDates;
    } else {
      delete next.completedDates;
    }
  }

  return next;
}

export function moveMatterStateByDays(
  matter: MatterState,
  deltaDays: number,
): MatterState {
  if (!deltaDays || !Number.isInteger(deltaDays)) return matter;
  const moved = moveScheduleItemByDays(
    matterToScheduleItem("tmp", matter),
    deltaDays,
  );
  if (moved.date === matter.date) return matter;

  const next: MatterState = {
    ...matter,
    date: moved.date,
  };
  delete next.sortOrder;
  if (moved.endDate) next.endDate = moved.endDate;
  else delete next.endDate;

  if (moved.repeatWeekdays) next.repeatWeekdays = moved.repeatWeekdays;
  else delete next.repeatWeekdays;

  if (moved.repeatUntil) next.repeatUntil = moved.repeatUntil;
  else delete next.repeatUntil;

  if (moved.completedDates?.length) next.completedDates = moved.completedDates;
  else delete next.completedDates;

  return next;
}

export type ScheduleSummaryEntry = {
  key: string;
  item: ScheduleItem;
  occurrenceDate: string;
  displayDate: string;
  timeLabel: string;
  completed: boolean;
};

export type ScheduleHeaderSummary = {
  overduePending: ScheduleSummaryEntry[];
  todayImportant: ScheduleSummaryEntry[];
};

function isOccurrenceEndedBeforeNow(
  item: ScheduleItem,
  occStart: string,
  todayIso: string,
  nowMinutes: number,
): boolean {
  const span = itemSpanDays(item, todayIso);
  const occEndDate = span > 0 ? addDaysIso(occStart, span) : occStart;
  if (occEndDate < todayIso) return true;
  if (occEndDate > todayIso) return false;
  if (span > 0) {
    const start = parseStartMinutes(item.time);
    const rawEnd = parseEndMinutes(item.time);
    if (
      rawEnd !== undefined &&
      start !== undefined &&
      start >= 0 &&
      rawEnd > start
    ) {
      return nowMinutes >= rawEnd;
    }
    return false;
  }
  const start = parseStartMinutes(item.time);
  const rawEnd = parseEndMinutes(item.time);
  const effectiveEnd =
    rawEnd !== undefined && start !== undefined && start >= 0
      ? rawEnd > start
        ? rawEnd
        : 24 * 60
      : undefined;
  if (start === undefined || start < 0) return false;
  return effectiveEnd !== undefined
    ? nowMinutes >= effectiveEnd
    : nowMinutes > start;
}

export function collectScheduleHeaderSummary(
  items: ScheduleItem[],
  now = new Date(),
): ScheduleHeaderSummary {
  const todayIso = formatIsoDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const recurringLookbackStart = addDaysIso(todayIso, -60);

  const overduePending: ScheduleSummaryEntry[] = [];
  const todayImportant: ScheduleSummaryEntry[] = [];

  for (const item of items) {
    if (item.checkable) {
      if (!isRecurringItem(item)) {
        if (
          item.date <= todayIso &&
          isOccurrenceEndedBeforeNow(item, item.date, todayIso, nowMinutes) &&
          !isScheduleItemCompleted(item, item.date)
        ) {
          overduePending.push({
            key: `${item.id}@${item.date}`,
            item,
            occurrenceDate: item.date,
            displayDate: item.date,
            timeLabel: item.time,
            completed: false,
          });
        }
      } else {
        const scanStart =
          item.date > recurringLookbackStart
            ? item.date
            : recurringLookbackStart;
        const maxDays = Math.min(
          90,
          Math.max(0, diffDaysIso(scanStart, todayIso)),
        );
        for (let offset = 0; offset <= maxDays; offset++) {
          const occStart =
            offset === 0 ? scanStart : addDaysIso(scanStart, offset);
          if (occStart > todayIso) break;
          if (!startsOnDate(item, occStart)) continue;
          if (
            isOccurrenceEndedBeforeNow(item, occStart, todayIso, nowMinutes) &&
            !isScheduleItemCompleted(item, occStart)
          ) {
            overduePending.push({
              key: `${item.id}@${occStart}`,
              item,
              occurrenceDate: occStart,
              displayDate: occStart,
              timeLabel: item.time,
              completed: false,
            });
          }
        }
      }
    }

    if (item.tone === "info" || item.tone === "danger") {
      const occStart = occurrenceStartOnDate(item, todayIso, todayIso);
      if (occStart) {
        todayImportant.push({
          key: `${item.id}@${occStart}`,
          item,
          occurrenceDate: occStart,
          displayDate: occStart,
          timeLabel: item.time,
          completed: isScheduleItemCompleted(item, occStart),
        });
      }
    }
  }

  overduePending.sort((a, b) => {
    if (a.occurrenceDate !== b.occurrenceDate) {
      return a.occurrenceDate.localeCompare(b.occurrenceDate);
    }
    const am = parseStartMinutes(a.timeLabel) ?? 9999;
    const bm = parseStartMinutes(b.timeLabel) ?? 9999;
    if (am !== bm) return am - bm;
    return a.item.title.localeCompare(b.item.title);
  });

  todayImportant.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (a.item.tone !== b.item.tone) {
      return a.item.tone === "danger" ? -1 : 1;
    }
    const am = parseStartMinutes(a.timeLabel) ?? 9999;
    const bm = parseStartMinutes(b.timeLabel) ?? 9999;
    if (am !== bm) return am - bm;
    return a.item.title.localeCompare(b.item.title);
  });

  return { overduePending, todayImportant };
}


