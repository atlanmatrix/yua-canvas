import { TASK_LINE_RE } from "./markdownTasks";

type Task = {
  id: string;
  text: string;
  done: boolean;
};

export type MeetingMeta = {
  scheduleItemId?: string;
  topic: string;
  attendees: string[];
  attendeeIds?: string[];
  date: string;
  time: string;
};

export type MeetingTodoLink = {
  meetingCardId: string;
  groupIndex: number;
  offsetX?: number;
  offsetY?: number;
};

export type ExtractedTaskItem = {
  lineNumber: number; // 1-based line number in markdown
  text: string;
  done: boolean;
};

export type ExtractedTaskGroup = {
  groupIndex: number;
  title: string;
  startLine: number; // 1-based inclusive
  endLine: number; // 1-based inclusive
  items: ExtractedTaskItem[];
};

const MEETING_META_KEYS = new Set([
  "scheduleItemId",
  "topic",
  "attendees",
  "attendeeIds",
  "date",
  "time",
]);

const MEETING_TODO_KEYS = new Set([
  "meetingCardId",
  "groupIndex",
  "offsetX",
  "offsetY",
]);

const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function validMeetingMeta(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const m = raw as Record<string, unknown>;
  if (Object.keys(m).some((k) => !MEETING_META_KEYS.has(k))) return false;
  if (
    m.scheduleItemId !== undefined &&
    (typeof m.scheduleItemId !== "string" ||
      !m.scheduleItemId ||
      m.scheduleItemId.length > 128)
  ) {
    return false;
  }
  if (typeof m.topic !== "string" || m.topic.length > 500) return false;
  if (
    !Array.isArray(m.attendees) ||
    m.attendees.length > 500 ||
    m.attendees.some((a) => typeof a !== "string" || a.length > 200)
  ) {
    return false;
  }
  if (
    m.attendeeIds !== undefined &&
    (!Array.isArray(m.attendeeIds) ||
      m.attendeeIds.length > 500 ||
      m.attendeeIds.some((id) => typeof id !== "string" || id.length > 128))
  ) {
    return false;
  }
  if (typeof m.date !== "string" || !ISO_DATE_RE.test(m.date)) return false;
  if (typeof m.time !== "string" || m.time.length > 80) return false;
  return true;
}

export function validMeetingTodoLink(raw: unknown): boolean {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const link = raw as Record<string, unknown>;
  if (Object.keys(link).some((k) => !MEETING_TODO_KEYS.has(k))) return false;
  if (
    typeof link.meetingCardId !== "string" ||
    !link.meetingCardId ||
    link.meetingCardId.length > 128
  ) {
    return false;
  }
  if (
    !Number.isInteger(link.groupIndex) ||
    (link.groupIndex as number) < 0 ||
    (link.groupIndex as number) > 500
  ) {
    return false;
  }
  if (
    link.offsetX !== undefined &&
    (typeof link.offsetX !== "number" || !Number.isFinite(link.offsetX))
  ) {
    return false;
  }
  if (
    link.offsetY !== undefined &&
    (typeof link.offsetY !== "number" || !Number.isFinite(link.offsetY))
  ) {
    return false;
  }
  return true;
}

export function buildDefaultMeetingMarkdown(
  topic = "会议纪要",
  attendees: readonly string[] = [],
): string {
  const safeTopic = topic.trim() || "会议纪要";
  const attendeeLine = attendees.length ? attendees.join("、") : "";
  return [
    `# ${safeTopic}`,
    "",
    `> 参会人员：${attendeeLine}`,
    "",
    "## 会议纪要",
    "",
    "- ",
    "",
    "## 总结",
    "",
    "- ",
    "",
    "## 后续计划",
    "",
    "- [ ] ",
    "",
  ].join("\n");
}

export function formatMeetingScheduleDetails(
  attendees: readonly string[],
): string {
  return attendees.length ? `参会人员：${attendees.join("、")}` : "";
}

export function extractMeetingTopicFromMarkdown(
  markdown: string,
): string | undefined {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  for (const line of lines) {
    const m = /^#\s+(.+)$/.exec(line.trim());
    if (m) {
      const heading = m[1].replace(/\s*#+\s*$/, "").trim();
      if (heading) return heading;
    }
  }
  return undefined;
}

const ATTENDEES_QUOTE_RE = /^>\s*(?:参会人员|Attendees)\s*[：:]/i;

export function applyMeetingHeaderToMarkdown(
  markdown: string,
  opts: { topic?: string; attendees?: readonly string[] },
): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized ? normalized.split("\n") : [];

  if (opts.topic !== undefined) {
    const headingText = opts.topic.trim() || "会议纪要";
    const h1Idx = lines.findIndex((line) => /^#\s+/.test(line) || /^#$/.test(line.trim()));
    if (h1Idx !== -1) {
      lines[h1Idx] = `# ${headingText}`;
    } else {
      lines.unshift(`# ${headingText}`, "");
    }
  }

  if (opts.attendees !== undefined) {
    const quoteLine = `> 参会人员：${opts.attendees.join("、")}`;
    const qIdx = lines.findIndex((line) => ATTENDEES_QUOTE_RE.test(line.trim()));
    if (qIdx !== -1) {
      lines[qIdx] = quoteLine;
    } else {
      const h1Idx = lines.findIndex((line) => /^#\s+/.test(line));
      if (h1Idx !== -1) {
        let insertAt = h1Idx + 1;
        while (insertAt < lines.length && lines[insertAt].trim() === "") {
          insertAt++;
        }
        lines.splice(h1Idx + 1, 0, "", quoteLine);
      } else {
        lines.unshift(quoteLine, "");
      }
    }
  }

  return lines.join("\n");
}

function parseTaskLineContent(rawLine: string): {
  indent: string;
  marker: string;
  done: boolean;
  text: string;
} | null {
  const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
  const match = TASK_LINE_RE.exec(line);
  if (!match) return null;
  return {
    indent: match[1] || "",
    marker: match[2] || "-",
    done: match[4].toLowerCase() === "x",
    text: (match[5] || "").trim(),
  };
}

export function extractMarkdownTaskGroups(
  markdown: string,
  fallbackTitle = "待办",
): ExtractedTaskGroup[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let currentHeading = "";

  type RawGroup = {
    heading: string;
    startLine: number;
    endLine: number;
    items: ExtractedTaskItem[];
  };

  const rawGroups: RawGroup[] = [];
  let activeGroup: RawGroup | null = null;

  const flushGroup = () => {
    if (activeGroup && activeGroup.items.length > 0) {
      rawGroups.push(activeGroup);
    }
    activeGroup = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceOpen = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!inFence && fenceOpen) {
      flushGroup();
      inFence = true;
      fenceChar = fenceOpen[1][0];
      fenceLen = fenceOpen[1].length;
      continue;
    }
    if (inFence) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line)) {
        inFence = false;
      }
      continue;
    }

    const headingMatch = /^ {0,3}#{1,6}[ \t]+(.+?)[ \t]*#*$/.exec(line);
    if (headingMatch) {
      flushGroup();
      currentHeading = headingMatch[1].trim();
      continue;
    }

    const parsedTask = parseTaskLineContent(line);
    if (parsedTask) {
      const lineNumber = i + 1;
      if (parsedTask.text.length > 0) {
        if (!activeGroup) {
          activeGroup = {
            heading: currentHeading,
            startLine: lineNumber,
            endLine: lineNumber,
            items: [],
          };
        }
        activeGroup.endLine = lineNumber;
        activeGroup.items.push({
          lineNumber,
          text: parsedTask.text,
          done: parsedTask.done,
        });
      }
      continue;
    }

    // Blank line or non-task line terminates the current task group
    flushGroup();
  }
  flushGroup();

  const titleCounts = new Map<string, number>();
  for (const g of rawGroups) {
    const base = g.heading || fallbackTitle;
    titleCounts.set(base, (titleCounts.get(base) || 0) + 1);
  }
  const seenCounts = new Map<string, number>();

  return rawGroups.map((g, idx) => {
    const base = g.heading || fallbackTitle;
    const totalForBase = titleCounts.get(base) || 1;
    let title = base;
    if (totalForBase > 1) {
      const n = (seenCounts.get(base) || 0) + 1;
      seenCounts.set(base, n);
      title = `${base} (${n})`;
    }
    return {
      groupIndex: idx,
      title,
      startLine: g.startLine,
      endLine: g.endLine,
      items: g.items,
    };
  });
}

export function applyTasksToMarkdownGroup(
  markdown: string,
  groupIndex: number,
  tasks: ReadonlyArray<{ text: string; done: boolean }>,
): string {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const groups = extractMarkdownTaskGroups(normalized);
  const target = groups[groupIndex];
  if (!target) return markdown;

  const lines = normalized.split("\n");
  const startIdx = target.startLine - 1;
  const endIdx = target.endLine - 1;
  const existingLines = lines.slice(startIdx, endIdx + 1);
  const firstMeta = parseTaskLineContent(existingLines[0] || "") || {
    indent: "",
    marker: "-",
  };

  const cleanedTasks = tasks.filter((t) => t.text.trim().length > 0);
  const replacementLines = cleanedTasks.map((task, i) => {
    const meta =
      i < existingLines.length
        ? parseTaskLineContent(existingLines[i]) || firstMeta
        : firstMeta;
    const mark = task.done ? "x" : " ";
    return `${meta.indent}${meta.marker} [${mark}] ${task.text.trim()}`;
  });

  lines.splice(startIdx, endIdx - startIdx + 1, ...replacementLines);
  const out = lines.join("\n");
  return markdown.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
}

export function syncTasksPreserveIds(
  prevTasks: readonly Task[] | undefined,
  nextItems: ReadonlyArray<{ text: string; done: boolean }>,
  makeId: () => string,
): Task[] {
  const prev = prevTasks || [];
  const usedIds = new Set<string>();
  return nextItems.map((item, index) => {
    const atIndex = prev[index];
    let id: string | undefined;
    if (atIndex && !usedIds.has(atIndex.id)) {
      id = atIndex.id;
    } else {
      const byText = prev.find(
        (t) => !usedIds.has(t.id) && t.text.trim() === item.text.trim(),
      );
      id = byText?.id;
    }
    const finalId = id || makeId();
    usedIds.add(finalId);
    return {
      id: finalId,
      text: item.text,
      done: item.done,
    };
  });
}
