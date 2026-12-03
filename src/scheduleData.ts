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
  period: SchedulePeriod;
  time: string;
  title: string;
  tone?: ScheduleTone;
};

export type ScheduleReminderRules = {
  sameDay: boolean;
  nextDay: boolean;
};

export type ScheduleState = {
  version: 1;
  weekStart?: string;
  baseDate?: string;
  selectedDate?: string;
  items: ScheduleItem[];
  reminderRules: ScheduleReminderRules;
};

export const SCHEDULE_PERIOD_LABELS: Record<SchedulePeriod, string> = {
  morning: "上午",
  lunch: "午餐",
  afternoon: "下午与晚间",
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

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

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

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const nd = String(dt.getUTCDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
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

export function isoWeekNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/**
 * Compute display week number matching the screenshot style:
 * When a baseDate (or earliest item date) exists, Monday of that first week is Week 1,
 * so a preceding Sunday shows Week 0 and Monday-Saturday shows Week 1.
 */
export function scheduleWeekNumber(
  dateIso: string,
  baseDateIso?: string,
  items?: ScheduleItem[],
): number {
  let anchor = baseDateIso && isValidIsoDate(baseDateIso) ? baseDateIso : undefined;
  if (!anchor && items && items.length > 0) {
    let earliest = items[0].date;
    for (const item of items) {
      if (item.date < earliest) earliest = item.date;
    }
    const earliestDow = weekdayIndexIso(earliest);
    // If schedule starts on Sunday, anchor Week 1 to the very next Monday (so Sunday is Week 0).
    anchor =
      earliestDow === 0
        ? addDaysIso(earliest, 1)
        : startOfWeekMonday(earliest);
  }
  if (!anchor) return isoWeekNumber(dateIso);
  const anchorMonday = startOfWeekMonday(anchor);
  const days = diffDaysIso(anchorMonday, dateIso);
  return Math.floor(days / 7) + 1;
}

export function weekDays(weekStartIso: string) {
  const start = startOfWeekSunday(weekStartIso);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysIso(start, i);
    const [, m, d] = date.split("-").map(Number);
    return {
      date,
      weekdayIndex: i,
      month: m,
      day: d,
    };
  });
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

export function formatClockTime(now: Date): string {
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function currentPeriodForTime(now: Date): SchedulePeriod {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < 12 * 60) return "morning";
  if (minutes < 13 * 60 + 30) return "lunch";
  return "afternoon";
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

export function inferPeriodFromTime(
  time: string,
  title = "",
): SchedulePeriod {
  const combined = `${time} ${title}`;
  if (/午餐|午饭|中餐|lunch/i.test(combined)) return "lunch";
  const start = parseStartMinutes(time);
  if (start === undefined || start < 0) {
    if (/下午|晚间|晚上|晚餐|晚宴|evening|afternoon|dinner/i.test(title)) {
      return "afternoon";
    }
    return "morning";
  }
  if (start < 12 * 60) return "morning";
  if (start < 13 * 60 + 30) {
    const rangeMatch = time.match(
      /\d{1,2}\s*[:：]\s*\d{2}\s*[-–—~至]\s*(\d{1,2})\s*[:：]\s*(\d{2})/,
    );
    if (rangeMatch) {
      const end = Number(rangeMatch[1]) * 60 + Number(rangeMatch[2]);
      if (end >= 14 * 60 + 30) return "afternoon";
    }
    return "lunch";
  }
  return "afternoon";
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
    return a.id.localeCompare(b.id);
  });
}

export function defaultScheduleState(now = new Date()): ScheduleState {
  const today = formatIsoDate(now);
  return {
    version: 1,
    weekStart: startOfWeekSunday(today),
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
          const period = SCHEDULE_PERIODS.includes(
            item.period as SchedulePeriod,
          )
            ? (item.period as SchedulePeriod)
            : inferPeriodFromTime(
                typeof item.time === "string" ? item.time : "",
                item.title,
              );
          const tone = SCHEDULE_TONES.includes(item.tone as ScheduleTone)
            ? (item.tone as ScheduleTone)
            : "normal";
          return [
            {
              id: item.id,
              date: item.date,
              period,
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
    return {
      version: 1,
      weekStart: isValidIsoDate(raw.weekStart)
        ? startOfWeekSunday(raw.weekStart)
        : fallback.weekStart,
      baseDate: isValidIsoDate(raw.baseDate) ? raw.baseDate : undefined,
      selectedDate: isValidIsoDate(raw.selectedDate)
        ? raw.selectedDate
        : fallback.selectedDate,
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
    "weekStart",
    "baseDate",
    "selectedDate",
    "items",
    "reminderRules",
  ]);
  if (Object.keys(obj).some((k) => !allowedKeys.has(k))) return false;
  if (obj.version !== undefined && obj.version !== 1) return false;
  if (obj.weekStart !== undefined && !isValidIsoDate(obj.weekStart))
    return false;
  if (obj.baseDate !== undefined && !isValidIsoDate(obj.baseDate)) return false;
  if (obj.selectedDate !== undefined && !isValidIsoDate(obj.selectedDate))
    return false;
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
    if (!SCHEDULE_PERIODS.includes(item.period as SchedulePeriod)) return false;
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
  return true;
}

export function hasActiveReminderRules(rules: ScheduleReminderRules): boolean {
  return rules.sameDay || rules.nextDay;
}
