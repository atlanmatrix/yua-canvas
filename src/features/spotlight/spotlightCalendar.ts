import { t as tr } from "../../shared/i18n";
import {
  addDaysIso,
  classifySchedulePreset,
  daysInIsoMonth,
  diffDaysIso,
  formatIsoDate,
  formatMonthHeading,
  isScheduleItemCompleted,
  isValidIsoDate,
  isValidIsoMonth,
  occursOnDate,
  parseEndMinutes,
  parseStartMinutes,
  SCHEDULE_HALF_DAY_TIMES,
  SCHEDULE_PRESET_LABELS,
  shiftIsoMonth,
  startOfWeekMonday,
  type ReimbursementStatus,
  type ScheduleItem,
  type SchedulePresetKind,
  type ScheduleTone,
} from "../schedule/scheduleData";
import { collectWorkspaceScheduleEntries } from "../schedule/scheduleWorkspace";
import type { Board } from "../../data";

export type SpotlightScheduleEntry = {
  key: string;
  source: "schedule" | "matter";
  item: ScheduleItem;
  occurrenceDate: string;
  deltaDays: number;
  importanceRank: number;
  completed: boolean;
  cardId?: string;
  parentPath?: string[];
  displayPath: string;
};

export type CalendarQueryRange = {
  label: string;
  startIso: string;
  endIso: string;
};

export type CalendarPresetQuery = {
  kind: SchedulePresetKind;
  monthIso: string; // YYYY-MM
  monthLabel: string;
};

export type CalendarDurationDateRow = {
  key: string;
  dateIso: string;
  itemId: string;
  title: string;
  durationDays: number; // 0.5 or 1
  slotLabel: string;
};

export type CalendarReimbursementRow = {
  key: string;
  createdDate: string;
  itemId: string;
  title: string;
  status: ReimbursementStatus;
  amount?: number;
  paidDate?: string;
};

export type CalendarPresetSummary =
  | {
      mode: "duration";
      kind: Exclude<SchedulePresetKind, "reimbursement">;
      presetLabel: string;
      monthIso: string;
      monthLabel: string;
      totalDays: number;
      rows: CalendarDurationDateRow[];
      entries: SpotlightScheduleEntry[];
    }
  | {
      mode: "reimbursement";
      kind: "reimbursement";
      presetLabel: string;
      monthIso: string;
      monthLabel: string;
      totalAmount: number;
      hasAnyAmount: boolean;
      statusCounts: Record<ReimbursementStatus, number>;
      rows: CalendarReimbursementRow[];
      entries: SpotlightScheduleEntry[];
    };

export type ParsedCalendarQuery = {
  mode: "calendar-command" | "range-shortcut";
  range?: CalendarQueryRange;
  presetQuery?: CalendarPresetQuery;
  keyword: string;
};

export function formatDaysCount(days: number): string {
  const rounded = Math.round(days * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function importanceRank(tone?: ScheduleTone): number {
  switch (tone) {
    case "danger":
      return 3;
    case "info":
      return 2;
    case "normal":
      return 1;
    case "note":
    case "muted":
      return 0;
    default:
      return 1;
  }
}

export function scheduleToneLabel(tone?: ScheduleTone): string {
  switch (tone) {
    case "danger":
      return tr("紧急");
    case "info":
      return tr("重要");
    case "note":
    case "muted":
      return tr("备注");
    default:
      return tr("一般");
  }
}

function monthRange(monthIso: string, label: string): CalendarQueryRange {
  const days = daysInIsoMonth(monthIso);
  return {
    label,
    startIso: `${monthIso}-01`,
    endIso: `${monthIso}-${String(days).padStart(2, "0")}`,
  };
}

function parseMonthToken(
  text: string,
  todayIso: string,
): { monthIso: string; label: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const currentMonth = todayIso.slice(0, 7);
  const currentYear = Number(todayIso.slice(0, 4));

  if (/^(?:this\s+month|本月|当月|这个月)$/i.test(trimmed)) {
    return { monthIso: currentMonth, label: formatMonthHeading(currentMonth, "zh-CN") };
  }
  if (/^(?:last\s+month|上月|上个月)$/i.test(trimmed)) {
    const m = shiftIsoMonth(currentMonth, -1);
    return { monthIso: m, label: formatMonthHeading(m, "zh-CN") };
  }
  if (/^(?:next\s+month|下月|下个月)$/i.test(trimmed)) {
    const m = shiftIsoMonth(currentMonth, 1);
    return { monthIso: m, label: formatMonthHeading(m, "zh-CN") };
  }

  const ym = trimmed.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (ym) {
    const candidate = `${ym[1]}-${String(Number(ym[2])).padStart(2, "0")}`;
    if (isValidIsoMonth(candidate)) {
      return { monthIso: candidate, label: formatMonthHeading(candidate, "zh-CN") };
    }
  }

  const ymZh = trimmed.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月$/);
  if (ymZh) {
    const candidate = `${ymZh[1]}-${String(Number(ymZh[2])).padStart(2, "0")}`;
    if (isValidIsoMonth(candidate)) {
      return { monthIso: candidate, label: formatMonthHeading(candidate, "zh-CN") };
    }
  }

  const mOnly = trimmed.match(/^(\d{1,2})\s*月$/);
  if (mOnly) {
    const monthNum = Number(mOnly[1]);
    if (monthNum >= 1 && monthNum <= 12) {
      const candidate = `${currentYear}-${String(monthNum).padStart(2, "0")}`;
      if (isValidIsoMonth(candidate)) {
        return { monthIso: candidate, label: formatMonthHeading(candidate, "zh-CN") };
      }
    }
  }

  return null;
}

const PRESET_ALIASES: Array<{ kind: SchedulePresetKind; re: RegExp }> = [
  { kind: "trip", re: /^(?:出差|差旅|trip|business\s+trip|travel)$/i },
  {
    kind: "comp-leave",
    re: /^(?:调休|补休|comp[-\s]?leave|comp)$/i,
  },
  { kind: "leave", re: /^(?:请假|休假|leave|pto|vacation)$/i },
  { kind: "overtime", re: /^(?:加班|overtime|ot)$/i },
  {
    kind: "reimbursement",
    re: /^(?:报销|reimbursement|reimb|expense)$/i,
  },
];

function parsePresetKindToken(text: string): SchedulePresetKind | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  for (const entry of PRESET_ALIASES) {
    if (entry.re.test(trimmed)) return entry.kind;
  }
  return null;
}

function parsePresetCalendarArg(
  after: string,
  todayIso: string,
): { presetQuery: CalendarPresetQuery; range: CalendarQueryRange } | null {
  const trimmed = after.trim();
  if (!trimmed) return null;
  const currentMonth = todayIso.slice(0, 7);

  // 1. Standalone preset (defaults to current month)
  const directKind = parsePresetKindToken(trimmed);
  if (directKind) {
    const monthLabel = formatMonthHeading(currentMonth, "zh-CN");
    return {
      presetQuery: { kind: directKind, monthIso: currentMonth, monthLabel },
      range: monthRange(currentMonth, monthLabel),
    };
  }

  // 2. Spaced `<month> <preset>` or `<preset> <month>` (including multi-word months like "this month")
  const tokens = trimmed.split(/\s+/);
  if (tokens.length >= 2) {
    for (let split = 1; split < tokens.length; split++) {
      const left = tokens.slice(0, split).join(" ");
      const right = tokens.slice(split).join(" ");
      const mLeft = parseMonthToken(left, todayIso);
      const kRight = parsePresetKindToken(right);
      if (mLeft && kRight) {
        return {
          presetQuery: {
            kind: kRight,
            monthIso: mLeft.monthIso,
            monthLabel: mLeft.label,
          },
          range: monthRange(mLeft.monthIso, mLeft.label),
        };
      }
      const kLeft = parsePresetKindToken(left);
      const mRight = parseMonthToken(right, todayIso);
      if (kLeft && mRight) {
        return {
          presetQuery: {
            kind: kLeft,
            monthIso: mRight.monthIso,
            monthLabel: mRight.label,
          },
          range: monthRange(mRight.monthIso, mRight.label),
        };
      }
    }
  }

  // 3. Compact Chinese forms without space, e.g. "11月出差", "2026年11月报销", "本月请假", "上月加班"
  const compactPrefix = trimmed.match(
    /^(\d{4}[-/.年]\d{1,2}月?|\d{1,2}月|本月|当月|这个月|上月|上个月|下月|下个月)(.+)$/,
  );
  if (compactPrefix) {
    const m = parseMonthToken(compactPrefix[1], todayIso);
    const k = parsePresetKindToken(compactPrefix[2]);
    if (m && k) {
      return {
        presetQuery: { kind: k, monthIso: m.monthIso, monthLabel: m.label },
        range: monthRange(m.monthIso, m.label),
      };
    }
  }
  const compactSuffix = trimmed.match(
    /^(.+?)(\d{4}[-/.年]\d{1,2}月?|\d{1,2}月|本月|当月|这个月|上月|上个月|下月|下个月)$/,
  );
  if (compactSuffix) {
    const k = parsePresetKindToken(compactSuffix[1]);
    const m = parseMonthToken(compactSuffix[2], todayIso);
    if (m && k) {
      return {
        presetQuery: { kind: k, monthIso: m.monthIso, monthLabel: m.label },
        range: monthRange(m.monthIso, m.label),
      };
    }
  }

  return null;
}

function resolveRangeFromText(
  text: string,
  todayIso: string,
): { range: CalendarQueryRange; rest: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(.*))?$/);
  if (isoMatch && isValidIsoDate(isoMatch[1])) {
    const iso = isoMatch[1];
    return {
      range: { label: iso, startIso: iso, endIso: iso },
      rest: (isoMatch[2] || "").trim(),
    };
  }

  const ymMatch = trimmed.match(
    /^(\d{4}[-/.]\d{1,2}|\d{4}\s*年\s*\d{1,2}\s*月|\d{1,2}\s*月)(?:\s+(.*))?$/,
  );
  if (ymMatch) {
    const parsedMonth = parseMonthToken(ymMatch[1], todayIso);
    if (parsedMonth) {
      return {
        range: monthRange(parsedMonth.monthIso, parsedMonth.label),
        rest: (ymMatch[2] || "").trim(),
      };
    }
  }

  const patterns: { re: RegExp; make: () => CalendarQueryRange }[] = [
    {
      re: /^(?:today|今天|今日)(?:\s+(.*))?$/i,
      make: () => ({
        label: tr("今天"),
        startIso: todayIso,
        endIso: todayIso,
      }),
    },
    {
      re: /^(?:tomorrow|明天|明日)(?:\s+(.*))?$/i,
      make: () => {
        const iso = addDaysIso(todayIso, 1);
        return { label: tr("明天"), startIso: iso, endIso: iso };
      },
    },
    {
      re: /^(?:yesterday|昨天|昨日)(?:\s+(.*))?$/i,
      make: () => {
        const iso = addDaysIso(todayIso, -1);
        return { label: tr("昨天"), startIso: iso, endIso: iso };
      },
    },
    {
      re: /^(?:this\s+week|本周|这周)(?:\s+(.*))?$/i,
      make: () => {
        const start = startOfWeekMonday(todayIso);
        return {
          label: tr("本周"),
          startIso: start,
          endIso: addDaysIso(start, 6),
        };
      },
    },
    {
      re: /^(?:next\s+week|下周)(?:\s+(.*))?$/i,
      make: () => {
        const start = addDaysIso(startOfWeekMonday(todayIso), 7);
        return {
          label: tr("下周"),
          startIso: start,
          endIso: addDaysIso(start, 6),
        };
      },
    },
    {
      re: /^(?:last\s+month|上月|上个月)(?:\s+(.*))?$/i,
      make: () => {
        const month = shiftIsoMonth(todayIso.slice(0, 7), -1);
        return monthRange(month, tr("上月"));
      },
    },
    {
      re: /^(?:this\s+month|本月|当月|这个月)(?:\s+(.*))?$/i,
      make: () => {
        const month = todayIso.slice(0, 7);
        return monthRange(month, tr("本月"));
      },
    },
    {
      re: /^(?:next\s+month|下月|下个月)(?:\s+(.*))?$/i,
      make: () => {
        const month = shiftIsoMonth(todayIso.slice(0, 7), 1);
        return monthRange(month, tr("下月"));
      },
    },
  ];

  for (const p of patterns) {
    const m = trimmed.match(p.re);
    if (m) {
      return {
        range: p.make(),
        rest: (m[1] || "").trim(),
      };
    }
  }
  return null;
}

export function parseCalendarQuery(
  rawQuery: string,
  now = new Date(),
): ParsedCalendarQuery | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;
  const todayIso = formatIsoDate(now);

  const prefixMatch = trimmed.match(
    /^(?:calendar|cal|schedule|日程|日历)(?:\s+(.*))?$/i,
  );
  if (prefixMatch) {
    const after = (prefixMatch[1] || "").trim();
    if (!after) {
      return { mode: "calendar-command", keyword: "" };
    }
    const presetHit = parsePresetCalendarArg(after, todayIso);
    if (presetHit) {
      return {
        mode: "calendar-command",
        range: presetHit.range,
        presetQuery: presetHit.presetQuery,
        keyword: "",
      };
    }
    const rangeHit = resolveRangeFromText(after, todayIso);
    if (rangeHit) {
      return {
        mode: "calendar-command",
        range: rangeHit.range,
        keyword: rangeHit.rest,
      };
    }
    return {
      mode: "calendar-command",
      keyword: after,
    };
  }

  // Standalone time-range shortcut (must have no trailing unrelated words to avoid hijacking searches)
  const directRange = resolveRangeFromText(trimmed, todayIso);
  if (directRange && !directRange.rest) {
    return {
      mode: "range-shortcut",
      range: directRange.range,
      keyword: "",
    };
  }

  return null;
}

export function formatSchedulePath(
  itemTitle: string,
  matterCanvasBreadcrumb?: string,
): string {
  if (matterCanvasBreadcrumb) {
    const parts = matterCanvasBreadcrumb
      .split(/\s*\/\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    return `/${[...parts, itemTitle.trim() || tr("事项")].join("/")}`;
  }
  return `/${tr("日程")}/${itemTitle.trim() || tr("未命名日程")}`;
}

export function nearestOccurrenceDate(
  item: ScheduleItem,
  todayIso: string,
): string {
  if (occursOnDate(item, todayIso)) return todayIso;

  // Non-recurring: return start date (or end date if still ongoing already handled above)
  if (!item.repeat || item.repeat === "none") {
    return item.date;
  }

  // Recurring: scan forward up to 366 days for nearest upcoming occurrence
  for (let offset = 1; offset <= 366; offset++) {
    const iso = addDaysIso(todayIso, offset);
    if (item.repeatUntil && iso > item.repeatUntil) break;
    if (occursOnDate(item, iso)) return iso;
  }
  return item.date;
}

function firstOccurrenceInRange(
  item: ScheduleItem,
  range: CalendarQueryRange,
  todayIso: string,
): string | null {
  const days = Math.min(62, Math.max(0, diffDaysIso(range.startIso, range.endIso)));
  let firstAny: string | null = null;
  for (let i = 0; i <= days; i++) {
    const iso = addDaysIso(range.startIso, i);
    if (!occursOnDate(item, iso)) continue;
    if (!firstAny) firstAny = iso;
    if (iso >= todayIso) return iso;
  }
  return firstAny;
}

export function compareScheduleEntries(
  a: SpotlightScheduleEntry,
  b: SpotlightScheduleEntry,
): number {
  const aUpcoming = a.deltaDays >= 0 ? 0 : 1;
  const bUpcoming = b.deltaDays >= 0 ? 0 : 1;
  if (aUpcoming !== bUpcoming) return aUpcoming - bUpcoming;

  const distDiff = Math.abs(a.deltaDays) - Math.abs(b.deltaDays);
  if (distDiff !== 0) return distDiff;

  const impDiff = b.importanceRank - a.importanceRank;
  if (impDiff !== 0) return impDiff;

  const timeA = parseStartMinutes(a.item.time) ?? 9999;
  const timeB = parseStartMinutes(b.item.time) ?? 9999;
  if (timeA !== timeB) return timeA - timeB;

  return a.item.title.localeCompare(b.item.title, undefined, { numeric: true });
}

export function relativeDateBadge(deltaDays: number): string {
  if (deltaDays === 0) return tr("今天");
  if (deltaDays === 1) return tr("明天");
  if (deltaDays === -1) return tr("昨天");
  if (deltaDays > 1) return tr("{0} 天后", deltaDays);
  return tr("{0} 天前", Math.abs(deltaDays));
}

export function collectSpotlightScheduleEntries(
  root: Board,
  now = new Date(),
  options?: { includeMatters?: boolean },
): {
  item: ScheduleItem;
  source: "schedule" | "matter";
  cardId?: string;
  parentPath?: string[];
  canvasBreadcrumb?: string;
}[] {
  const out: {
    item: ScheduleItem;
    source: "schedule" | "matter";
    cardId?: string;
    parentPath?: string[];
    canvasBreadcrumb?: string;
  }[] = [];

  for (const item of root.schedule?.items || []) {
    out.push({ item, source: "schedule" });
  }

  if (options?.includeMatters !== false) {
    const { matters } = collectWorkspaceScheduleEntries(root, now);
    for (const linked of matters) {
      out.push({
        item: linked.item,
        source: "matter",
        cardId: linked.cardId,
        parentPath: linked.path,
        canvasBreadcrumb: linked.canvasBreadcrumb,
      });
    }
  }
  return out;
}

export function queryCalendarEntries(
  root: Board,
  parsed: ParsedCalendarQuery,
  now = new Date(),
): SpotlightScheduleEntry[] {
  const todayIso = formatIsoDate(now);
  const rawList = collectSpotlightScheduleEntries(root, now, {
    includeMatters: true,
  });
  const tokens = parsed.keyword
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const entries: SpotlightScheduleEntry[] = [];
  for (const rec of rawList) {
    const { item } = rec;
    const occurrenceDate = parsed.range
      ? firstOccurrenceInRange(item, parsed.range, todayIso)
      : nearestOccurrenceDate(item, todayIso);
    if (!occurrenceDate) continue;

    if (tokens.length > 0) {
      const haystack = [item.title, item.details || "", item.date, item.time]
        .join(" ")
        .toLowerCase();
      if (!tokens.every((t) => haystack.includes(t))) continue;
    }

    entries.push({
      key: `${rec.source}:${item.id}:${occurrenceDate}`,
      source: rec.source,
      item,
      occurrenceDate,
      deltaDays: diffDaysIso(todayIso, occurrenceDate),
      importanceRank: importanceRank(item.tone),
      completed: isScheduleItemCompleted(item, occurrenceDate),
      cardId: rec.cardId,
      parentPath: rec.parentPath,
      displayPath: formatSchedulePath(item.title, rec.canvasBreadcrumb),
    });
  }

  entries.sort(compareScheduleEntries);
  return entries;
}

function resolveItemDayDuration(
  item: ScheduleItem,
  dateIso: string,
  lang: "zh-CN" | "en-US",
): { durationDays: number; slotLabel: string } {
  if (item.startHalf || item.endHalf) {
    const startHalf = item.startHalf ?? "am";
    const endHalf = item.endHalf ?? "pm";
    const endDate =
      item.endDate && item.endDate > item.date ? item.endDate : item.date;
    if (endDate === item.date) {
      if (startHalf === "am" && endHalf === "am") {
        return {
          durationDays: 0.5,
          slotLabel: lang === "en-US" ? "AM (0.5d)" : "上午",
        };
      }
      if (startHalf === "pm" && endHalf === "pm") {
        return {
          durationDays: 0.5,
          slotLabel: lang === "en-US" ? "PM (0.5d)" : "下午",
        };
      }
      return {
        durationDays: 1,
        slotLabel: lang === "en-US" ? "All day" : "全天",
      };
    }
    if (dateIso === item.date && startHalf === "pm") {
      return {
        durationDays: 0.5,
        slotLabel: lang === "en-US" ? "PM (0.5d)" : "下午",
      };
    }
    if (dateIso === endDate && endHalf === "am") {
      return {
        durationDays: 0.5,
        slotLabel: lang === "en-US" ? "AM (0.5d)" : "上午",
      };
    }
    return {
      durationDays: 1,
      slotLabel: lang === "en-US" ? "All day" : "全天",
    };
  }
  const title = item.title;
  const time = item.time.trim();
  const isAmTitle = /上半天|\(AM\)/i.test(title);
  const isPmTitle = /下半天|\(PM\)/i.test(title);
  if (isAmTitle) {
    return {
      durationDays: 0.5,
      slotLabel: lang === "en-US" ? "AM (0.5d)" : "上半天",
    };
  }
  if (isPmTitle) {
    return {
      durationDays: 0.5,
      slotLabel: lang === "en-US" ? "PM (0.5d)" : "下半天",
    };
  }
  if (time === SCHEDULE_HALF_DAY_TIMES.am) {
    return {
      durationDays: 0.5,
      slotLabel: lang === "en-US" ? "AM (0.5d)" : "上半天",
    };
  }
  if (time === SCHEDULE_HALF_DAY_TIMES.pm) {
    return {
      durationDays: 0.5,
      slotLabel: lang === "en-US" ? "PM (0.5d)" : "下半天",
    };
  }
  const start = parseStartMinutes(time);
  const end = parseEndMinutes(time);
  if (
    start !== undefined &&
    start >= 0 &&
    end !== undefined &&
    end > start &&
    end - start <= 270
  ) {
    return { durationDays: 0.5, slotLabel: time };
  }
  if (/^全天|all[\s-]*day$/i.test(time)) {
    return {
      durationDays: 1,
      slotLabel: lang === "en-US" ? "All day" : "全天",
    };
  }
  return {
    durationDays: 1,
    slotLabel: time || (lang === "en-US" ? "All day" : "全天"),
  };
}

export function queryCalendarPresetSummary(
  root: Board,
  presetQuery: CalendarPresetQuery,
  now = new Date(),
  lang: "zh-CN" | "en-US" = "zh-CN",
): CalendarPresetSummary {
  const todayIso = formatIsoDate(now);
  const monthIso = presetQuery.monthIso;
  const monthLabel = formatMonthHeading(monthIso, lang);
  const presetLabel = tr(SCHEDULE_PRESET_LABELS[presetQuery.kind]);
  const rawList = collectSpotlightScheduleEntries(root, now, {
    includeMatters: true,
  });

  if (presetQuery.kind === "reimbursement") {
    const rows: CalendarReimbursementRow[] = [];
    const entries: SpotlightScheduleEntry[] = [];
    const statusCounts: Record<ReimbursementStatus, number> = {
      unsubmitted: 0,
      submitted: 0,
      revision: 0,
      paid: 0,
    };
    let totalAmount = 0;
    let hasAnyAmount = false;

    for (const rec of rawList) {
      const { item } = rec;
      if (classifySchedulePreset(item) !== "reimbursement") continue;
      if (item.date.slice(0, 7) !== monthIso) continue;
      const status: ReimbursementStatus =
        item.reimbursement?.status ?? "unsubmitted";
      const amount = item.reimbursement?.amount;
      statusCounts[status] += 1;
      if (amount !== undefined && Number.isFinite(amount)) {
        hasAnyAmount = true;
        totalAmount += amount;
      }
      rows.push({
        key: `${rec.source}:${item.id}:${item.date}`,
        createdDate: item.date,
        itemId: item.id,
        title: item.title,
        status,
        amount,
        paidDate: item.reimbursement?.paidDate,
      });
      entries.push({
        key: `${rec.source}:${item.id}:${item.date}`,
        source: rec.source,
        item,
        occurrenceDate: item.date,
        deltaDays: diffDaysIso(todayIso, item.date),
        importanceRank: importanceRank(item.tone),
        completed: status === "paid",
        cardId: rec.cardId,
        parentPath: rec.parentPath,
        displayPath: formatSchedulePath(item.title, rec.canvasBreadcrumb),
      });
    }

    rows.sort(
      (a, b) =>
        a.createdDate.localeCompare(b.createdDate) ||
        a.title.localeCompare(b.title, undefined, { numeric: true }),
    );
    entries.sort(
      (a, b) =>
        a.occurrenceDate.localeCompare(b.occurrenceDate) ||
        a.item.title.localeCompare(b.item.title, undefined, { numeric: true }),
    );

    return {
      mode: "reimbursement",
      kind: "reimbursement",
      presetLabel,
      monthIso,
      monthLabel,
      totalAmount: Math.round(totalAmount * 100) / 100,
      hasAnyAmount,
      statusCounts,
      rows,
      entries,
    };
  }

  const totalMonthDays = daysInIsoMonth(monthIso);
  const rows: CalendarDurationDateRow[] = [];
  const entries: SpotlightScheduleEntry[] = [];
  let totalDays = 0;

  for (const rec of rawList) {
    const { item } = rec;
    if (classifySchedulePreset(item) !== presetQuery.kind) continue;
    let firstHitDate: string | null = null;
    for (let day = 1; day <= totalMonthDays; day++) {
      const dateIso = `${monthIso}-${String(day).padStart(2, "0")}`;
      if (!occursOnDate(item, dateIso, todayIso)) continue;
      if (!firstHitDate) firstHitDate = dateIso;
      const { durationDays, slotLabel } = resolveItemDayDuration(
        item,
        dateIso,
        lang,
      );
      totalDays += durationDays;
      rows.push({
        key: `${rec.source}:${item.id}:${dateIso}`,
        dateIso,
        itemId: item.id,
        title: item.title,
        durationDays,
        slotLabel,
      });
    }
    if (firstHitDate) {
      entries.push({
        key: `${rec.source}:${item.id}:${firstHitDate}`,
        source: rec.source,
        item,
        occurrenceDate: firstHitDate,
        deltaDays: diffDaysIso(todayIso, firstHitDate),
        importanceRank: importanceRank(item.tone),
        completed: isScheduleItemCompleted(item, firstHitDate),
        cardId: rec.cardId,
        parentPath: rec.parentPath,
        displayPath: formatSchedulePath(item.title, rec.canvasBreadcrumb),
      });
    }
  }

  rows.sort(
    (a, b) =>
      a.dateIso.localeCompare(b.dateIso) ||
      a.title.localeCompare(b.title, undefined, { numeric: true }),
  );
  entries.sort(
    (a, b) =>
      a.occurrenceDate.localeCompare(b.occurrenceDate) ||
      (parseStartMinutes(a.item.time) ?? 9999) -
        (parseStartMinutes(b.item.time) ?? 9999) ||
      a.item.title.localeCompare(b.item.title, undefined, { numeric: true }),
  );

  return {
    mode: "duration",
    kind: presetQuery.kind,
    presetLabel,
    monthIso,
    monthLabel,
    totalDays: Math.round(totalDays * 10) / 10,
    rows,
    entries,
  };
}
