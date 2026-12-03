import {
  addDaysIso,
  daysInIsoMonth,
  formatIsoDate,
  isValidIsoDate,
  startOfWeekMonday,
} from "./scheduleData";

export type ParsedDateTimeCandidate = {
  key: string;
  date?: string;
  endDate?: string;
  time?: string;
  matchedText: string;
};

type SpanToken =
  | {
      kind: "date";
      start: number;
      end: number;
      date: string;
      endDate?: string;
      raw: string;
    }
  | {
      kind: "time";
      start: number;
      end: number;
      time: string;
      raw: string;
    };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function makeIso(y: number, m: number, d: number): string | undefined {
  if (y < 1900 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31)
    return undefined;
  const iso = `${y}-${pad2(m)}-${pad2(d)}`;
  return isValidIsoDate(iso) ? iso : undefined;
}

function applyMeridiem(
  hour: number,
  meridiem?: string,
  ampm?: string,
): number | undefined {
  if (!Number.isInteger(hour) || hour < 0 || hour > 24) return undefined;
  const m = meridiem?.trim();
  const ap = ampm?.trim().toLowerCase();
  let h = hour;
  if (ap === "pm" || m === "下午" || m === "晚上" || m === "傍晚") {
    if (h >= 1 && h <= 11) h += 12;
  } else if (m === "中午") {
    if (h >= 1 && h <= 5) h += 12;
  } else if (ap === "am" || m === "凌晨") {
    if (h === 12) h = 0;
  }
  if (h === 24) h = 23;
  if (h < 0 || h > 23) return undefined;
  return h;
}

function formatRangeFromStart(startH: number, startM: number): string {
  const startTotal = startH * 60 + startM;
  const endTotal = Math.min(23 * 60 + 59, startTotal + 60);
  const eh = Math.floor(endTotal / 60);
  const em = endTotal % 60;
  return `${pad2(startH)}:${pad2(startM)}-${pad2(eh)}:${pad2(em)}`;
}

function parseCnMinute(raw?: string): number | undefined {
  if (!raw) return 0;
  if (raw === "半") return 30;
  const num = Number(raw.replace(/分$/, ""));
  if (!Number.isInteger(num) || num < 0 || num > 59) return undefined;
  return num;
}

const WEEKDAY_CHAR_TO_OFFSET: Record<string, number> = {
  一: 0,
  二: 1,
  三: 2,
  四: 3,
  五: 4,
  六: 5,
  日: 6,
  天: 6,
};

function overlapsAny(
  start: number,
  end: number,
  taken: { start: number; end: number }[],
): boolean {
  return taken.some((t) => start < t.end && end > t.start);
}

function parseSingleDateParts(
  yStr: string | undefined,
  mStr: string,
  dStr: string,
  refYear: number,
): string | undefined {
  const y = yStr ? Number(yStr) : refYear;
  const m = Number(mStr);
  const d = Number(dStr);
  return makeIso(y, m, d);
}

export function parseDateTimeCandidates(
  text: string,
  referenceDate = new Date(),
): ParsedDateTimeCandidate[] {
  if (!text || !text.trim()) return [];
  const refYear = referenceDate.getFullYear();
  const todayIso = formatIsoDate(referenceDate);
  const thisMonday = startOfWeekMonday(todayIso);
  const tokens: SpanToken[] = [];
  const taken: { start: number; end: number }[] = [];

  const claim = (token: SpanToken) => {
    if (overlapsAny(token.start, token.end, taken)) return;
    taken.push({ start: token.start, end: token.end });
    tokens.push(token);
  };

  // 1. Cross-date ranges first (highest priority, longest spans)
  // 1a. Full numeric date range: 2026-12-15 至 2026-12-18 / 2026/12/15-2026/12/18
  for (const m of text.matchAll(
    /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\s*(?:[-–—~～至到])\s*(?:(\d{4})[-/.])?(\d{1,2})[-/.](\d{1,2})(?!\d)/g,
  )) {
    const startIso = makeIso(Number(m[1]), Number(m[2]), Number(m[3]));
    const endYear = m[4] ? Number(m[4]) : Number(m[1]);
    const endIso = makeIso(endYear, Number(m[5]), Number(m[6]));
    if (startIso && endIso && endIso >= startIso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: startIso,
        endDate: endIso > startIso ? endIso : undefined,
        raw: m[0],
      });
    }
  }

  // 1b. Chinese date range: 2026年12月15日-12月18日 / 12月15日到18日 / 12月15-18日
  for (const m of text.matchAll(
    /(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?\s*(?:[-–—~～至到])\s*(?:(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*)?(\d{1,2})\s*[日号](?!\d)/g,
  )) {
    const startYear = m[1] ? Number(m[1]) : refYear;
    const startMonth = Number(m[2]);
    const startDay = Number(m[3]);
    const endYear = m[4] ? Number(m[4]) : startYear;
    const endMonth = m[5] ? Number(m[5]) : startMonth;
    const endDay = Number(m[6]);
    const startIso = makeIso(startYear, startMonth, startDay);
    const endIso = makeIso(endYear, endMonth, endDay);
    if (startIso && endIso && endIso >= startIso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: startIso,
        endDate: endIso > startIso ? endIso : undefined,
        raw: m[0],
      });
    }
  }

  // 1c. Short numeric date range: 12/15-12/18 or 12/15~12/18
  for (const m of text.matchAll(
    /(?<![\d:])(\d{1,2})\/(\d{1,2})\s*(?:[-–—~～至到])\s*(\d{1,2})\/(\d{1,2})(?![\d:])/g,
  )) {
    const startIso = parseSingleDateParts(undefined, m[1], m[2], refYear);
    const endIso = parseSingleDateParts(undefined, m[3], m[4], refYear);
    if (startIso && endIso && endIso >= startIso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: startIso,
        endDate: endIso > startIso ? endIso : undefined,
        raw: m[0],
      });
    }
  }

  // 2. Single dates
  // 2a. Full numeric date: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD
  for (const m of text.matchAll(
    /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g,
  )) {
    const iso = makeIso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: iso,
        raw: m[0],
      });
    }
  }

  // 2b. Chinese date: (YYYY年)?M月D[日号]
  for (const m of text.matchAll(
    /(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g,
  )) {
    const iso = parseSingleDateParts(m[1], m[2], m[3], refYear);
    if (iso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: iso,
        raw: m[0],
      });
    }
  }

  // 2c. Short numeric MM/DD (avoid matching inside timestamps/years)
  for (const m of text.matchAll(/(?<![\d/:.-])(\d{1,2})\/(\d{1,2})(?![\d/:.-])/g)) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= daysInIsoMonth(`${refYear}-${pad2(month)}`)) {
      const iso = makeIso(refYear, month, day);
      if (iso) {
        claim({
          kind: "date",
          start: m.index!,
          end: m.index! + m[0].length,
          date: iso,
          raw: m[0],
        });
      }
    }
  }

  // 2d. Relative Chinese & English dates
  for (const m of text.matchAll(
    /(大后天|后天|明天|明日|今天|今日|昨天|(?:下周|本周|这周)[一二三四五六日天]|\btomorrow\b|\btoday\b)/gi,
  )) {
    const kw = m[1].toLowerCase();
    let iso: string | undefined;
    if (kw === "今天" || kw === "今日" || kw === "today") iso = todayIso;
    else if (kw === "明天" || kw === "明日" || kw === "tomorrow")
      iso = addDaysIso(todayIso, 1);
    else if (kw === "后天") iso = addDaysIso(todayIso, 2);
    else if (kw === "大后天") iso = addDaysIso(todayIso, 3);
    else if (kw === "昨天") iso = addDaysIso(todayIso, -1);
    else if (kw.startsWith("本周") || kw.startsWith("这周")) {
      const offset = WEEKDAY_CHAR_TO_OFFSET[kw[2]];
      if (offset !== undefined) iso = addDaysIso(thisMonday, offset);
    } else if (kw.startsWith("下周")) {
      const offset = WEEKDAY_CHAR_TO_OFFSET[kw[2]];
      if (offset !== undefined) iso = addDaysIso(thisMonday, 7 + offset);
    }
    if (iso) {
      claim({
        kind: "date",
        start: m.index!,
        end: m.index! + m[0].length,
        date: iso,
        raw: m[0],
      });
    }
  }

  // 3. Time ranges first
  // 3a. HH:MM - HH:MM
  for (const m of text.matchAll(
    /(上午|下午|晚上|傍晚|中午|凌晨)?\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*(am|pm)?\s*[-–—~～至到]\s*(上午|下午|晚上|傍晚|中午|凌晨)?\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*(am|pm)?/gi,
  )) {
    const sh = applyMeridiem(Number(m[2]), m[1], m[4]);
    const sm = Number(m[3]);
    const eh = applyMeridiem(Number(m[6]), m[5] || m[1], m[8] || m[4]);
    const em = Number(m[7]);
    if (
      sh !== undefined &&
      eh !== undefined &&
      sm >= 0 &&
      sm <= 59 &&
      em >= 0 &&
      em <= 59
    ) {
      claim({
        kind: "time",
        start: m.index!,
        end: m.index! + m[0].length,
        time: `${pad2(sh)}:${pad2(sm)}-${pad2(eh)}:${pad2(em)}`,
        raw: m[0],
      });
    }
  }

  // 3b. Chinese hour range: 下午2点半-4点 / 9点到11点30分
  for (const m of text.matchAll(
    /(上午|下午|晚上|傍晚|中午|凌晨)?\s*(\d{1,2})\s*点\s*(半|\d{1,2}分?)?\s*[-–—~～至到]\s*(上午|下午|晚上|傍晚|中午|凌晨)?\s*(\d{1,2})\s*点\s*(半|\d{1,2}分?)?/g,
  )) {
    const sh = applyMeridiem(Number(m[2]), m[1]);
    const sm = parseCnMinute(m[3]);
    const eh = applyMeridiem(Number(m[5]), m[4] || m[1]);
    const em = parseCnMinute(m[6]);
    if (sh !== undefined && sm !== undefined && eh !== undefined && em !== undefined) {
      claim({
        kind: "time",
        start: m.index!,
        end: m.index! + m[0].length,
        time: `${pad2(sh)}:${pad2(sm)}-${pad2(eh)}:${pad2(em)}`,
        raw: m[0],
      });
    }
  }

  // 4. Single times
  // 4a. HH:MM
  for (const m of text.matchAll(
    /(上午|下午|晚上|傍晚|中午|凌晨)?\s*(?<!\d)(\d{1,2})\s*[:：]\s*(\d{2})(?!\d)\s*(am|pm)?/gi,
  )) {
    const sh = applyMeridiem(Number(m[2]), m[1], m[4]);
    const sm = Number(m[3]);
    if (sh !== undefined && sm >= 0 && sm <= 59) {
      claim({
        kind: "time",
        start: m.index!,
        end: m.index! + m[0].length,
        time: formatRangeFromStart(sh, sm),
        raw: m[0],
      });
    }
  }

  // 4b. Chinese single hour: 下午3点 / 晚上8点半 / 14点30分
  for (const m of text.matchAll(
    /(上午|下午|晚上|傍晚|中午|凌晨)?\s*(?<!\d)(\d{1,2})\s*点\s*(半|\d{1,2}分?)?/g,
  )) {
    const sh = applyMeridiem(Number(m[2]), m[1]);
    const sm = parseCnMinute(m[3]);
    if (sh !== undefined && sm !== undefined) {
      claim({
        kind: "time",
        start: m.index!,
        end: m.index! + m[0].length,
        time: formatRangeFromStart(sh, sm),
        raw: m[0],
      });
    }
  }

  // 4c. All day
  for (const m of text.matchAll(/(全天|\ball[\s-]*day\b)/gi)) {
    claim({
      kind: "time",
      start: m.index!,
      end: m.index! + m[0].length,
      time: "全天",
      raw: m[0],
    });
  }

  tokens.sort((a, b) => a.start - b.start);

  // Pair adjacent date + time tokens separated only by short inline connectors
  const candidates: ParsedDateTimeCandidate[] = [];
  const seen = new Set<string>();
  const push = (
    date: string | undefined,
    endDate: string | undefined,
    time: string | undefined,
    matchedText: string,
  ) => {
    const key = `${date || ""}|${endDate || ""}|${time || ""}`;
    if (!key.replace(/\|/g, "") || seen.has(key)) return;
    seen.add(key);
    candidates.push({ key, date, endDate, time, matchedText: matchedText.trim() });
  };

  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    if (next && cur.kind !== next.kind) {
      const between = text.slice(cur.end, next.start);
      if (
        !between.includes("\n") &&
        between.length <= 8 &&
        /^[\s,，、的()（）【】[\]:：]*$/.test(between)
      ) {
        const dateTok = cur.kind === "date" ? cur : next.kind === "date" ? next : undefined;
        const timeTok = cur.kind === "time" ? cur : next.kind === "time" ? next : undefined;
        if (dateTok && timeTok) {
          push(
            dateTok.date,
            dateTok.endDate,
            timeTok.time,
            text.slice(cur.start, next.end),
          );
          i++;
          continue;
        }
      }
    }
    if (cur.kind === "date") {
      push(cur.date, cur.endDate, undefined, cur.raw);
    } else {
      push(undefined, undefined, cur.time, cur.raw);
    }
  }

  return candidates;
}

export function formatParsedCandidateLabel(
  candidate: ParsedDateTimeCandidate,
): string {
  const parts: string[] = [];
  if (candidate.date) {
    parts.push(
      candidate.endDate
        ? `${candidate.date} ~ ${candidate.endDate}`
        : candidate.date,
    );
  }
  if (candidate.time) {
    parts.push(candidate.time);
  }
  return parts.join(" ");
}
