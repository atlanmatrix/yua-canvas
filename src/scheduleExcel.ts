import {
  addDaysIso,
  isValidIsoDate,
  startOfWeekMonday,
  weekdayIndexIso,
  type ScheduleItem,
  type ScheduleRepeat,
  type ScheduleTone,
} from "./scheduleData";

type CellValue = unknown;
type SheetRows = readonly (readonly CellValue[])[];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function makeIso(year: number, month: number, day: number): string | undefined {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isValidIsoDate(iso) ? iso : undefined;
}

function excelSerialToIso(serial: number): string | undefined {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 90000) return;
  const whole = Math.floor(serial);
  // Excel epoch: 1899-12-30 (accounts for 1900 leap year bug)
  const utc = Date.UTC(1899, 11, 30) + whole * 86_400_000;
  const dt = new Date(utc);
  return makeIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function parseExcelDate(
  value: CellValue,
  referenceYear: number,
): string | undefined {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return makeIso(
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
    );
  }
  if (typeof value === "number") return excelSerialToIso(value);
  if (typeof value !== "string") return;
  const text = value.trim();
  if (!text) return;

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const ymd = text.match(
    /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?/,
  );
  if (ymd) return makeIso(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]));

  // M月D日 (e.g. "周四 第 1 周 12月3日")
  const cnMd = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (cnMd) return makeIso(referenceYear, Number(cnMd[1]), Number(cnMd[2]));

  // M/D or M-D (standalone or at end of header)
  const md = text.match(/(?:^|\s)(\d{1,2})[/-](\d{1,2})(?:\s|$)/);
  if (md) return makeIso(referenceYear, Number(md[1]), Number(md[2]));
  return;
}

function formatExcelTime(value: CellValue): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return `${pad2(value.getUTCHours())}:${pad2(value.getUTCMinutes())}`;
  }
  if (typeof value === "number" && value >= 0 && value < 1) {
    const totalMinutes = Math.round(value * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }
  return String(value ?? "").trim();
}

const TIME_RANGE_ONLY_RE =
  /^(全天|all[\s-]*day|\d{1,2}\s*[:：]\s*\d{2}(?:\s*[-–—~至]\s*\d{1,2}\s*[:：]\s*\d{2})?)$/i;

function parseRowTimeRange(value: CellValue): string | undefined {
  const text = formatExcelTime(value);
  if (!text || !TIME_RANGE_ONLY_RE.test(text)) return;
  return text.replace(/：/g, ":").replace(/\s+/g, "");
}

function isLegacyPeriodLabel(value: CellValue): boolean {
  const text = String(value ?? "").trim().toLowerCase();
  if (!text) return false;
  return /^(上午|早上|早晨|清晨|早间|morning|am|午餐|午饭|中餐|中午|lunch|下午|晚间|晚上|晚餐|晚宴|下午与晚间|evening|afternoon|pm|night)$/.test(
    text,
  );
}

function parseToneCell(value: CellValue, title = ""): ScheduleTone {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw) {
    if (/danger|urgent|red|高|紧急|截止|红|警告|warn/.test(raw))
      return "danger";
    if (/info|highlight|blue|重要|重点|会议|蓝|key/.test(raw)) return "info";
    if (/muted|rest|gray|grey|休息|活动|灰/.test(raw)) return "muted";
    if (/note|remark|备注|注/.test(raw)) return "note";
    if (/normal|普通|默认/.test(raw)) return "normal";
  }
  return inferToneFromText(title);
}

function inferToneFromText(text: string): ScheduleTone {
  const trimmed = text.trim();
  if (/^(?:注|备注)\s*[:：]/.test(trimmed)) return "note";
  if (/休息日|自由活动|团队交流活动/.test(trimmed)) return "muted";
  if (/紧急|截止|前提交|核验|白卡|White Cards|ARP/i.test(trimmed))
    return "danger";
  if (/会议|培训|启动会|会谈|例会|Kick-off|简报/i.test(trimmed))
    return "info";
  return "normal";
}

const TIME_PREFIX_RE =
  /^(全天|all[\s-]*day|\d{1,2}\s*[:：]\s*\d{2}(?:\s*[-–—~至]\s*\d{1,2}\s*[:：]\s*\d{2})?)(?:\s+|[:：]\s*)?(.*)$/i;

function splitMatrixCellItems(
  rawText: string,
  date: string,
  defaultTime: string,
  nextId: () => string,
): ScheduleItem[] {
  const cleaned = rawText.replace(/\r\n?/g, "\n").trim();
  if (!cleaned || /^[-—–]+$/.test(cleaned)) return [];

  const lines = cleaned.split("\n").map((l) => l.trim());
  const chunks: { time: string; lines: string[]; tone?: ScheduleTone }[] = [];
  let current: { time: string; lines: string[]; tone?: ScheduleTone } | null =
    null;

  for (const line of lines) {
    if (!line) {
      if (current) {
        chunks.push(current);
        current = null;
      }
      continue;
    }
    if (/^(?:注|备注)\s*[:：]/.test(line)) {
      if (current) chunks.push(current);
      current = { time: "", lines: [line], tone: "note" };
      continue;
    }
    const timeMatch = line.match(TIME_PREFIX_RE);
    if (timeMatch) {
      if (current) chunks.push(current);
      const time = timeMatch[1].replace(/：/g, ":").replace(/\s+/g, "");
      const rest = timeMatch[2].trim();
      current = { time, lines: rest ? [rest] : [] };
      continue;
    }
    if (!current) current = { time: "", lines: [line] };
    else current.lines.push(line);
  }
  if (current) chunks.push(current);

  const items: ScheduleItem[] = [];
  for (const chunk of chunks) {
    const title = chunk.lines.join("\n").trim();
    if (!title && !chunk.time) continue;
    const finalTitle = title || chunk.time;
    const tone = chunk.tone || inferToneFromText(finalTitle);
    const finalTime = title
      ? chunk.time || (tone === "note" ? "" : defaultTime)
      : "";
    items.push({
      id: nextId(),
      date,
      time: finalTime,
      title: finalTitle,
      tone,
    });
  }
  return items;
}

function parseMatrixSheet(
  rows: SheetRows,
  referenceYear: number,
  nextId: () => string,
): ScheduleItem[] | undefined {
  // Search first 4 rows for a header row containing 2+ date columns.
  let headerIndex = -1;
  let dateCols: { col: number; date: string }[] = [];
  for (let r = 0; r < Math.min(rows.length, 4); r++) {
    const row = rows[r] || [];
    const found: { col: number; date: string }[] = [];
    for (let c = 1; c < row.length; c++) {
      const iso = parseExcelDate(row[c], referenceYear);
      if (iso) found.push({ col: c, date: iso });
    }
    if (found.length >= 2) {
      headerIndex = r;
      dateCols = found;
      break;
    }
  }
  if (headerIndex < 0) return;

  // Handle year wraparound across Dec -> Jan within a single schedule header row.
  for (let i = 1; i < dateCols.length; i++) {
    if (dateCols[i].date < dateCols[i - 1].date) {
      const [y, m, d] = dateCols[i].date.split("-").map(Number);
      const wrapped = makeIso(y + 1, m, d);
      if (wrapped) dateCols[i].date = wrapped;
    }
  }

  let activeRowTime = "";
  const items: ScheduleItem[] = [];
  for (let r = headerIndex + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rowTime = parseRowTimeRange(row[0]);
    if (rowTime) activeRowTime = rowTime;
    else if (isLegacyPeriodLabel(row[0])) activeRowTime = "";
    for (const { col, date } of dateCols) {
      const cell = row[col];
      if (cell == null || String(cell).trim() === "") continue;
      items.push(
        ...splitMatrixCellItems(String(cell), date, activeRowTime, nextId),
      );
    }
  }
  return items.length > 0 ? items : undefined;
}

function matchColumn(header: string): string | undefined {
  const h = header.trim().toLowerCase().replace(/\s+/g, "");
  if (!h) return;
  if (/^(日期|date|day|日程日期|时间日期)$/.test(h)) return "date";
  if (/^(时间|时间段|时间范围|time|timerange|时刻)$/.test(h)) return "time";
  if (/^(时段|period|上下午|午别)$/.test(h)) return "period";
  if (/^(开始时间|开始|starttime|start|from)$/.test(h)) return "start";
  if (/^(结束时间|结束|endtime|end|to)$/.test(h)) return "end";
  if (
    /^(内容|日程|日程内容|事项|标题|活动|安排|工作内容|主题|title|event|content|summary|activity|description|schedule)$/.test(
      h,
    )
  )
    return "title";
  if (
    /^(类型|样式|级别|重要程度|标记|分类|tone|type|level|priority|tag|style)$/.test(
      h,
    )
  )
    return "tone";
  if (/^(备注|说明|note|remark|notes)$/.test(h)) return "note";
  if (/^(频率|重复|重复频率|周期|repeat|frequency)$/.test(h)) return "repeat";
  if (/^(可勾选|勾选完成|允许勾选|需确认完成|可完成|checkable)$/.test(h))
    return "checkable";
  return;
}

function parseRepeatCell(value: CellValue): ScheduleRepeat | undefined {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!raw || /^(无|否|不重复|单次|none|once|no)$/.test(raw)) return undefined;
  if (/^(每天|每日|daily|everyday)$/.test(raw)) return "daily";
  if (/^(工作日|每个工作日|weekdays?)$/.test(raw)) return "weekdays";
  if (/^(每周|每周一次|weekly)$/.test(raw)) return "weekly";
  if (/^(每月|每月一次|monthly)$/.test(raw)) return "monthly";
  if (/^(每年|每年一次|yearly|annually)$/.test(raw)) return "yearly";
  return undefined;
}

function parseCheckableCell(value: CellValue): boolean {
  if (typeof value === "boolean") return value;
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  return /^(是|对|可|可勾选|允许|支持|true|yes|y|1|✓|√)$/.test(raw);
}

function parseTabularSheet(
  rows: SheetRows,
  referenceYear: number,
  nextId: () => string,
): ScheduleItem[] | undefined {
  let headerRow = -1;
  let cols: Record<string, number> = {};
  for (let r = 0; r < Math.min(rows.length, 5); r++) {
    const row = rows[r] || [];
    const mapped: Record<string, number> = {};
    for (let c = 0; c < row.length; c++) {
      const key = matchColumn(String(row[c] ?? ""));
      if (key && mapped[key] === undefined) mapped[key] = c;
    }
    if (mapped.date !== undefined && mapped.title !== undefined) {
      headerRow = r;
      cols = mapped;
      break;
    }
  }

  // Fallback heuristic: no header row, but rows start with a recognizable date and have text.
  if (headerRow < 0) {
    const dataRows = rows.filter(
      (row) => row && row.length >= 2 && parseExcelDate(row[0], referenceYear),
    );
    if (!dataRows.length) return;
    const items: ScheduleItem[] = [];
    for (const row of dataRows) {
      const date = parseExcelDate(row[0], referenceYear);
      if (!date) continue;
      let time = "";
      let title = "";
      let tone: ScheduleTone | undefined;
      if (row.length === 2) {
        title = String(row[1] ?? "").trim();
      } else if (row.length === 3) {
        if (isLegacyPeriodLabel(row[1])) {
          title = String(row[2] ?? "").trim();
        } else {
          time = formatExcelTime(row[1]);
          title = String(row[2] ?? "").trim();
        }
      } else {
        if (isLegacyPeriodLabel(row[1])) {
          time = formatExcelTime(row[2]);
          title = String(row[3] ?? "").trim();
          tone = row[4] != null ? parseToneCell(row[4], title) : undefined;
        } else {
          time = formatExcelTime(row[1]);
          title = String(row[2] ?? "").trim();
          tone = row[3] != null ? parseToneCell(row[3], title) : undefined;
        }
      }
      if (!title) continue;
      items.push({
        id: nextId(),
        date,
        time,
        title,
        tone: tone || inferToneFromText(title),
      });
    }
    return items.length > 0 ? items : undefined;
  }

  const items: ScheduleItem[] = [];
  let lastDate: string | undefined;
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const dateCell = row[cols.date];
    const parsedDate = parseExcelDate(dateCell, referenceYear);
    // Support merged/blank date cells inheriting the previous row's date when title is present.
    const date =
      parsedDate ||
      (dateCell == null || String(dateCell).trim() === ""
        ? lastDate
        : undefined);
    const titleRaw = String(row[cols.title] ?? "").trim();
    const noteRaw =
      cols.note !== undefined ? String(row[cols.note] ?? "").trim() : "";
    const title = titleRaw || noteRaw;
    if (!date || !title) continue;
    lastDate = date;

    let time = "";
    if (cols.time !== undefined) {
      time = formatExcelTime(row[cols.time]);
    } else if (cols.start !== undefined || cols.end !== undefined) {
      const start =
        cols.start !== undefined ? formatExcelTime(row[cols.start]) : "";
      const end = cols.end !== undefined ? formatExcelTime(row[cols.end]) : "";
      time = start && end ? `${start}-${end}` : start || end;
    }
    if (!time && cols.period !== undefined) {
      const maybeRange = parseRowTimeRange(row[cols.period]);
      if (maybeRange) time = maybeRange;
    }

    const tone =
      cols.tone !== undefined
        ? parseToneCell(row[cols.tone], title)
        : !titleRaw && noteRaw
          ? "note"
          : inferToneFromText(title);

    const finalTitle =
      titleRaw && noteRaw && cols.note !== undefined
        ? `${titleRaw}（${noteRaw}）`
        : title;

    const repeat =
      cols.repeat !== undefined ? parseRepeatCell(row[cols.repeat]) : undefined;
    const checkable =
      cols.checkable !== undefined
        ? parseCheckableCell(row[cols.checkable])
        : false;

    const entry: ScheduleItem = {
      id: nextId(),
      date,
      time,
      title: finalTitle,
      tone,
    };
    if (repeat) entry.repeat = repeat;
    if (checkable) entry.checkable = true;
    items.push(entry);
  }
  return items.length > 0 ? items : undefined;
}

function chooseFocusMonth(items: ScheduleItem[], today: string): string {
  const dates = items.map((item) => item.date).sort();
  const earliest = dates[0];
  const latest = dates[dates.length - 1];
  if (today >= earliest && today <= latest) return today.slice(0, 7);
  // Otherwise prefer the month with the largest number of imported items.
  const counts = new Map<string, number>();
  for (const item of items) {
    const m = item.date.slice(0, 7);
    counts.set(m, (counts.get(m) || 0) + 1);
  }
  let bestMonth = earliest.slice(0, 7);
  let bestCount = -1;
  for (const [m, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && m < bestMonth)) {
      bestMonth = m;
      bestCount = count;
    }
  }
  return bestMonth;
}

export function parseScheduleRows(
  rows: SheetRows,
  now = new Date(),
): {
  items: ScheduleItem[];
  month: string;
  focusDate: string;
  baseDate: string;
} {
  const referenceYear = now.getFullYear();
  let seq = 0;
  const prefix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : String(Date.now());
  const nextId = () => `sch-${prefix}-${++seq}`;

  const items =
    parseMatrixSheet(rows, referenceYear, nextId) ||
    parseTabularSheet(rows, referenceYear, nextId);
  if (!items || !items.length) {
    throw new Error(
      "无法识别工作表中的日程数据，请确保包含日期和日程内容列或日程表格",
    );
  }

  const trimmed = items.slice(0, 2000);
  const dates = trimmed.map((item) => item.date).sort();
  const earliest = dates[0];
  const latest = dates[dates.length - 1];
  const today = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const month = chooseFocusMonth(trimmed, today);
  const focusDate =
    today >= earliest && today <= latest
      ? today
      : dates.find((d) => d.startsWith(month)) || earliest;
  const earliestDow = weekdayIndexIso(earliest);
  const baseDate =
    earliestDow === 0 ? addDaysIso(earliest, 1) : startOfWeekMonday(earliest);
  return {
    items: trimmed,
    month,
    focusDate,
    baseDate,
  };
}

export async function importScheduleFromExcel(
  file: Blob,
  now = new Date(),
): Promise<{
  items: ScheduleItem[];
  month: string;
  focusDate: string;
  baseDate: string;
}> {
  const { readSheet } = await import("read-excel-file/browser");
  const rows = await readSheet(file, 1, { trim: false });
  return parseScheduleRows(rows, now);
}
