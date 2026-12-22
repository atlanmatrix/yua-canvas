import { t as tr } from "./i18n";
import {
  addDaysIso,
  daysInIsoMonth,
  diffDaysIso,
  formatIsoDate,
  isScheduleItemCompleted,
  isValidIsoDate,
  occursOnDate,
  parseStartMinutes,
  startOfWeekMonday,
  type ScheduleItem,
  type ScheduleTone,
} from "./scheduleData";
import { collectWorkspaceScheduleEntries } from "./scheduleWorkspace";
import type { Board } from "./storage";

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

export type ParsedCalendarQuery = {
  mode: "calendar-command" | "range-shortcut";
  range?: CalendarQueryRange;
  keyword: string;
};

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
      re: /^(?:this\s+month|本月|这个月)(?:\s+(.*))?$/i,
      make: () => {
        const month = todayIso.slice(0, 7);
        const days = daysInIsoMonth(month);
        return {
          label: tr("本月"),
          startIso: `${month}-01`,
          endIso: `${month}-${String(days).padStart(2, "0")}`,
        };
      },
    },
    {
      re: /^(?:next\s+month|下月|下个月)(?:\s+(.*))?$/i,
      make: () => {
        const [y, m] = todayIso.slice(0, 7).split("-").map(Number);
        const dt = new Date(Date.UTC(y, m, 1));
        const month = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
        const days = daysInIsoMonth(month);
        return {
          label: tr("下月"),
          startIso: `${month}-01`,
          endIso: `${month}-${String(days).padStart(2, "0")}`,
        };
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
