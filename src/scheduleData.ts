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

export type ScheduleItem = {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // Time range, e.g. "08:30-12:00", "全天", ""
  title: string;
  tone?: ScheduleTone;
  period?: SchedulePeriod; // Optional legacy field kept for backwards compatibility
};

export type ScheduleReminderRules = {
  sameDay: boolean;
  nextDay: boolean;
};

export type ScheduleState = {
  version: 1;
  month: string; // YYYY-MM
  selectedDate: string; // YYYY-MM-DD
  baseDate?: string;
  items: ScheduleItem[];
  reminderRules: ScheduleReminderRules;
};

export const SCHEDULE_TONE_LABELS: Record<ScheduleTone, string> = {
  normal: "普通",
  info: "重点",
  danger: "紧急提醒",
  muted: "休息 / 活动",
  note: "备注",
};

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

// Monday-first headers for monthly calendar & schedule views
export const MONTH_WEEKDAYS_ZH = [
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
  "周日",
] as const;

export const MONTH_WEEKDAYS_EN = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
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

export function shiftIsoMonth(monthIso: string, deltaMonths: number): string {
  const [y, m] = monthIso.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const ny = next.getUTCFullYear();
  if (ny < 1900 || ny > 9999) return monthIso;
  const nm = String(next.getUTCMonth() + 1).padStart(2, "0");
  return `${ny}-${nm}`;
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
 * Full-month Monday-first calendar grid (complete weeks covering every day of the month).
 */
export function monthGridDays(monthIso: string): MonthGridCell[] {
  const firstIso = `${monthIso}-01`;
  const leading = (weekdayIndexIso(firstIso) + 6) % 7;
  const totalDays = daysInIsoMonth(monthIso);
  const cellCount = Math.ceil((leading + totalDays) / 7) * 7;
  const startIso = addDaysIso(firstIso, -leading);
  return Array.from({ length: cellCount }, (_, i) => {
    const date = addDaysIso(startIso, i);
    const [, m, d] = date.split("-").map(Number);
    return {
      date,
      inMonth: date.startsWith(monthIso),
      weekdayIndex: (i + 1) % 7,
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
    offset: (weekdayIndexIso(firstIso) + 6) % 7,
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

export function sortScheduleItems(items: ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((a, b) => {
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

export function defaultScheduleState(now = new Date()): ScheduleState {
  const today = formatIsoDate(now);
  return {
    version: 1,
    month: formatIsoMonth(now),
    selectedDate: today,
    items: [],
    reminderRules: {
      sameDay: false,
      nextDay: false,
    },
  };
}

export function parseScheduleState(
  text: string,
  now = new Date(),
): ScheduleState {
  const fallback = defaultScheduleState(now);
  try {
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
    const items: ScheduleItem[] = Array.isArray(raw.items)
      ? raw.items.flatMap((entry: unknown) => {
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
          const tone = SCHEDULE_TONES.includes(item.tone as ScheduleTone)
            ? (item.tone as ScheduleTone)
            : "normal";
          return [
            {
              id: item.id,
              date: item.date,
              time: typeof item.time === "string" ? item.time : "",
              title: item.title,
              tone,
            },
          ];
        })
      : [];
    const rulesRaw =
      raw.reminderRules &&
      typeof raw.reminderRules === "object" &&
      !Array.isArray(raw.reminderRules)
        ? (raw.reminderRules as Record<string, unknown>)
        : {};
    const selectedDate = isValidIsoDate(raw.selectedDate)
      ? raw.selectedDate
      : isValidIsoDate(raw.selected)
        ? raw.selected
        : fallback.selectedDate;
    const month = isValidIsoMonth(raw.month)
      ? raw.month
      : isValidIsoDate(raw.selectedDate)
        ? raw.selectedDate.slice(0, 7)
        : isValidIsoDate(raw.selected)
          ? raw.selected.slice(0, 7)
          : isValidIsoDate(raw.weekStart)
            ? raw.weekStart.slice(0, 7)
            : fallback.month;
    return {
      version: 1,
      month,
      selectedDate,
      baseDate: isValidIsoDate(raw.baseDate) ? raw.baseDate : undefined,
      items,
      reminderRules: {
        sameDay: rulesRaw.sameDay === true,
        nextDay: rulesRaw.nextDay === true,
      },
    };
  } catch {
    return fallback;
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
  if (obj.reminderRules !== undefined) {
    if (
      !obj.reminderRules ||
      typeof obj.reminderRules !== "object" ||
      Array.isArray(obj.reminderRules)
    )
      return false;
    const r = obj.reminderRules as Record<string, unknown>;
    if (
      Object.keys(r).some((k) => k !== "sameDay" && k !== "nextDay") ||
      (r.sameDay !== undefined && typeof r.sameDay !== "boolean") ||
      (r.nextDay !== undefined && typeof r.nextDay !== "boolean")
    )
      return false;
  }
  if (obj.items !== undefined) {
    if (!Array.isArray(obj.items) || obj.items.length > 2000) return false;
    const seen = new Set<string>();
    for (const raw of obj.items) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const item = raw as Record<string, unknown>;
      const itemKeys = new Set(["id", "date", "period", "time", "title", "tone"]);
      if (Object.keys(item).some((k) => !itemKeys.has(k))) return false;
      if (
        typeof item.id !== "string" ||
        !item.id ||
        item.id.length > 120 ||
        seen.has(item.id)
      )
        return false;
      seen.add(item.id);
      if (!isValidIsoDate(item.date)) return false;
      if (
        item.period !== undefined &&
        !SCHEDULE_PERIODS.includes(item.period as SchedulePeriod)
      )
        return false;
      if (typeof item.time !== "string" || item.time.length > 80) return false;
      if (
        typeof item.title !== "string" ||
        !item.title.trim() ||
        item.title.length > 2000
      )
        return false;
      if (
        item.tone !== undefined &&
        !SCHEDULE_TONES.includes(item.tone as ScheduleTone)
      )
        return false;
    }
  }
  return true;
}

export function hasActiveReminderRules(rules: ScheduleReminderRules): boolean {
  return rules.sameDay || rules.nextDay;
}
