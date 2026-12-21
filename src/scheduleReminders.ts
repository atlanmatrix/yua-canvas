import { locale, t as tr } from "./i18n";
import {
  addDaysIso,
  effectiveItemReminder,
  formatIsoDate,
  formatMonthDay,
  hasActiveReminderRules,
  isScheduleItemCompleted,
  itemSpanDays,
  matterToScheduleItem,
  normalizeAdvanceValue,
  normalizeScheduleState,
  occurrenceStartOnDate,
  occursOnDate,
  parseEndMinutes,
  parseMatterState,
  parseStartMinutes,
  reminderLeadMs,
  sortScheduleItems,
  type ScheduleItem,
  type ScheduleReminderRules,
} from "./scheduleData";
import type { Board, Card, PinColor } from "./storage";

export type ReminderPermission =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export type ScheduleReminderPin = {
  id: string;
  source: "schedule" | "matter";
  cardId: string;
  path: string[];
  kind: "schedule-reminder" | "schedule-permission";
  label: string;
  color: PinColor;
  date?: string;
  itemId?: string;
};

export type TimedScheduleEvent = {
  key: string;
  source: "schedule" | "matter";
  cardId: string;
  path: string[];
  itemId: string;
  date: string;
  startMinutes: number;
  startMs: number;
  windowEndMs?: number;
  time: string;
  title: string;
  body: string;
};

function formatReminderDatePrefix(
  dateIso: string,
  todayIso: string,
  lang: "zh-CN" | "en-US",
): string {
  if (dateIso === todayIso) return lang === "en-US" ? "Today" : "今日";
  if (dateIso === addDaysIso(todayIso, 1))
    return lang === "en-US" ? "Tomorrow" : "明日";
  return formatMonthDay(dateIso, lang);
}

const NOTIFIED_STORAGE_KEY = "yua-schedule-notified-v1";
export const SCHEDULE_NOTIFICATION_GRACE_MS = 2 * 60_000;
const memoryNotifiedKeys = new Set<string>();

export function getNotificationPermission(): ReminderPermission {
  if (typeof Notification === "undefined") return "unsupported";
  const perm = Notification.permission;
  if (perm === "granted" || perm === "denied" || perm === "default") {
    return perm;
  }
  return "default";
}

export async function requestNotificationPermission(): Promise<ReminderPermission> {
  if (
    typeof Notification === "undefined" ||
    typeof Notification.requestPermission !== "function"
  ) {
    return "unsupported";
  }
  try {
    const result = await new Promise<NotificationPermission>((resolve) => {
      const maybePromise = Notification.requestPermission((perm) => {
        resolve(perm);
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(resolve, () => resolve(Notification.permission));
      }
    });
    if (result === "granted" || result === "denied" || result === "default") {
      return result;
    }
    return getNotificationPermission();
  } catch {
    return getNotificationPermission();
  }
}

function collectMatterCardsRecursive(
  board: Board,
  path: string[] = [],
  out: { card: Card; path: string[] }[] = [],
): { card: Card; path: string[] }[] {
  for (const card of board.cards) {
    if (card.locked) continue;
    if (card.kind === "matter") {
      out.push({ card, path });
    } else if (card.kind === "canvas" && card.canvas) {
      collectMatterCardsRecursive(card.canvas, [...path, card.id], out);
    }
  }
  return out;
}

export function collectScheduleReminderPins(
  root: Board,
  permission: ReminderPermission,
  now = new Date(),
): ScheduleReminderPin[] {
  const scheduleState = root.schedule
    ? normalizeScheduleState(root.schedule, now)
    : undefined;
  const matters = collectMatterCardsRecursive(root).map((entry) => {
    const matter = parseMatterState(entry.card.text, now);
    return {
      card: entry.card,
      path: entry.path,
      item: matterToScheduleItem(entry.card.id, matter),
    };
  });

  const hasActiveSchedule =
    scheduleState?.items.some((item) =>
      hasActiveReminderRules(
        effectiveItemReminder(item, scheduleState.reminderRules),
      ),
    ) ?? false;
  const firstActiveMatter = matters.find(({ item }) =>
    hasActiveReminderRules(effectiveItemReminder(item)),
  );
  if (!hasActiveSchedule && !firstActiveMatter) return [];

  if (permission !== "granted") {
    const source: "schedule" | "matter" = hasActiveSchedule
      ? "schedule"
      : "matter";
    return [
      {
        id: "schedule-permission-missing",
        source,
        cardId: source === "matter" ? firstActiveMatter!.card.id : "",
        path: source === "matter" ? firstActiveMatter!.path : [],
        kind: "schedule-permission",
        label: tr("日程提醒未开启权限，点击重新申请"),
        color: "warn",
      },
    ];
  }

  const today = formatIsoDate(now);
  const nowMs = now.getTime();
  const lang = locale();
  const pins: ScheduleReminderPin[] = [];
  const seenOccurrences = new Set<string>();

  const appendPinsForItem = (
    source: "schedule" | "matter",
    cardId: string,
    cardPath: string[],
    item: ScheduleItem,
    legacyRules: ScheduleReminderRules | undefined,
  ) => {
    const isMatter = source === "matter";
    const rules = effectiveItemReminder(item, legacyRules);
    if (!hasActiveReminderRules(rules)) return;
    const leadMs = reminderLeadMs(rules);
    const maxDays =
      rules.advanceUnit === "day"
        ? normalizeAdvanceValue(rules.advanceValue)
        : Math.ceil(leadMs / 86_400_000) + 1;
    const span = itemSpanDays(item);

    for (let offset = 0; offset <= maxDays; offset++) {
      const dateIso = offset === 0 ? today : addDaysIso(today, offset);
      const startIso = occurrenceStartOnDate(item, dateIso);
      if (!startIso) continue;
      if (isScheduleItemCompleted(item, dateIso)) continue;
      const occKey = isMatter
        ? `matter:${cardId}:${startIso}`
        : `schedule:${item.id}:${startIso}`;
      if (seenOccurrences.has(occKey)) continue;

      if (rules.advanceUnit !== "day") {
        const endIso = span > 0 ? addDaysIso(startIso, span) : startIso;
        const startMinutes = parseStartMinutes(item.time);
        const rawEnd = parseEndMinutes(item.time);
        const hasTimedStart =
          startMinutes !== undefined && startMinutes >= 0;
        const eventStartMs = hasTimedStart
          ? localStartTimestampMs(startIso, startMinutes)
          : localStartTimestampMs(startIso, 0);
        const eventEndMs =
          span > 0
            ? localStartTimestampMs(addDaysIso(endIso, 1), 0)
            : hasTimedStart
              ? rawEnd !== undefined && rawEnd > startMinutes
                ? localStartTimestampMs(startIso, rawEnd)
                : eventStartMs + 60_000
              : localStartTimestampMs(addDaysIso(startIso, 1), 0);
        if (nowMs < eventStartMs - leadMs || nowMs >= eventEndMs) continue;
      }

      seenOccurrences.add(occKey);
      const firstLine = item.title.split("\n")[0].trim();
      const detail = item.time ? `${item.time} ${firstLine}` : firstLine;
      const dayPrefix = formatReminderDatePrefix(dateIso, today, lang);
      pins.push({
        id: isMatter
          ? `matter:${cardId}:reminder:${startIso}`
          : `schedule:reminder:${startIso}:${item.id}`,
        source,
        cardId,
        path: cardPath,
        kind: "schedule-reminder",
        label: `${dayPrefix} ${detail}`,
        color:
          item.tone === "danger"
            ? "danger"
            : dateIso === today
              ? "info"
              : "warn",
        date: dateIso,
        itemId: item.id,
      });
    }
  };

  if (scheduleState) {
    const sorted = sortScheduleItems(scheduleState.items);
    for (const item of sorted) {
      appendPinsForItem(
        "schedule",
        "",
        [],
        item,
        scheduleState.reminderRules,
      );
    }
  }
  for (const entry of matters) {
    appendPinsForItem("matter", entry.card.id, entry.path, entry.item, undefined);
  }

  return pins;
}

function localStartTimestampMs(dateIso: string, startMinutes: number): number {
  const [y, m, d] = dateIso.split("-").map(Number);
  const hours = Math.floor(startMinutes / 60);
  const minutes = startMinutes % 60;
  return new Date(y, m - 1, d, hours, minutes, 0, 0).getTime();
}

function appendTimedEventsForItems(
  source: "schedule" | "matter",
  scopeKey: string,
  path: string[],
  items: ScheduleItem[],
  legacyRules: ScheduleReminderRules | undefined,
  today: string,
  lang: "zh-CN" | "en-US",
  events: TimedScheduleEvent[],
) {
  const cardId = source === "matter" ? scopeKey : "";
  const todayItems = sortScheduleItems(
    items.filter(
      (item) =>
        occursOnDate(item, today) &&
        item.tone !== "note" &&
        !isScheduleItemCompleted(item, today),
    ),
  );
  for (const item of todayItems) {
    const itemRules = effectiveItemReminder(item, legacyRules);
    if (hasActiveReminderRules(itemRules) && itemRules.once) continue;
    const startMinutes = parseStartMinutes(item.time);
    if (startMinutes === undefined || startMinutes < 0) continue;
    if (itemSpanDays(item) > 0 && occurrenceStartOnDate(item, today) !== today)
      continue;
    const lines = item.title
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const firstLine = lines[0] || tr("日程提醒");
    const rest = lines.slice(1).join("\n");
    const body = rest ? `${item.time}\n${rest}` : item.time;
    events.push({
      key: `${scopeKey}:${item.id}:${today}:${startMinutes}`,
      source,
      cardId,
      path,
      itemId: item.id,
      date: today,
      startMinutes,
      startMs: localStartTimestampMs(today, startMinutes),
      time: item.time,
      title: firstLine,
      body,
    });
  }

  for (const item of items) {
    if (item.tone === "note") continue;
    const rules = effectiveItemReminder(item, legacyRules);
    if (!hasActiveReminderRules(rules)) continue;
    const startMinutes = parseStartMinutes(item.time);
    if (startMinutes === undefined || startMinutes < 0) continue;
    const leadMs = reminderLeadMs(rules);
    const maxDays =
      rules.advanceUnit === "day"
        ? normalizeAdvanceValue(rules.advanceValue)
        : Math.ceil(leadMs / 86_400_000) + 1;
    const seenStarts = new Set<string>();

    for (let offset = 0; offset <= maxDays; offset++) {
      const dateIso = offset === 0 ? today : addDaysIso(today, offset);
      const startIso = occurrenceStartOnDate(item, dateIso);
      if (!startIso || seenStarts.has(startIso)) continue;
      if (isScheduleItemCompleted(item, startIso)) continue;
      seenStarts.add(startIso);
      const eventStartMs = localStartTimestampMs(startIso, startMinutes);
      const remindAtMs = eventStartMs - leadMs;
      const remindDateIso = formatIsoDate(new Date(remindAtMs));
      if (rules.once) {
        if (remindDateIso !== today && startIso !== today) continue;
      } else {
        if (remindDateIso !== today) continue;
      }
      const lines = item.title
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const firstLine = lines[0] || tr("日程提醒");
      const rest = lines.slice(1).join("\n");
      const dayPrefix = formatReminderDatePrefix(startIso, today, lang);
      const detail = `${dayPrefix} ${item.time}`;
      const key = rules.once
        ? `${scopeKey}:${item.id}:${startIso}:once:${startMinutes}`
        : `${scopeKey}:${item.id}:${today}:adv:${startIso}:${startMinutes}:${rules.advanceValue}${rules.advanceUnit}`;
      events.push({
        key,
        source,
        cardId,
        path,
        itemId: item.id,
        date: startIso,
        startMinutes,
        startMs: remindAtMs,
        ...(rules.once
          ? { windowEndMs: eventStartMs + SCHEDULE_NOTIFICATION_GRACE_MS }
          : {}),
        time: item.time,
        title: firstLine,
        body: rest ? `${detail}\n${rest}` : detail,
      });
    }
  }
}

export function collectTodayTimedScheduleEvents(
  root: Board,
  now = new Date(),
): TimedScheduleEvent[] {
  const today = formatIsoDate(now);
  const lang = locale();
  const scheduleState = root.schedule
    ? normalizeScheduleState(root.schedule, now)
    : undefined;
  const matterCards = collectMatterCardsRecursive(root);
  const events: TimedScheduleEvent[] = [];

  if (scheduleState) {
    appendTimedEventsForItems(
      "schedule",
      "schedule",
      [],
      scheduleState.items,
      scheduleState.reminderRules,
      today,
      lang,
      events,
    );
  }

  for (const { card, path } of matterCards) {
    const matter = parseMatterState(card.text, now);
    const item = matterToScheduleItem(card.id, matter);
    appendTimedEventsForItems(
      "matter",
      card.id,
      path,
      [item],
      undefined,
      today,
      lang,
      events,
    );
  }

  return events.sort((a, b) => a.startMs - b.startMs);
}

const NOTIFIED_DATE_RE = /:(\d{4}-\d{2}-\d{2}):/;

function shouldKeepNotifiedKey(key: string, today: string): boolean {
  const match = NOTIFIED_DATE_RE.exec(key);
  return match ? match[1] >= today : false;
}

function readNotifiedKeys(today: string): Set<string> {
  const result = new Set<string>();
  for (const key of memoryNotifiedKeys) {
    if (shouldKeepNotifiedKey(key, today)) result.add(key);
  }
  if (typeof localStorage === "undefined") return result;
  try {
    const raw = localStorage.getItem(NOTIFIED_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === "string" && shouldKeepNotifiedKey(entry, today)) {
          result.add(entry);
          memoryNotifiedKeys.add(entry);
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return result;
}

function saveNotifiedKeys(keys: Set<string>, today: string) {
  const list = [...keys].filter((k) => shouldKeepNotifiedKey(k, today));
  memoryNotifiedKeys.clear();
  for (const k of list) memoryNotifiedKeys.add(k);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(NOTIFIED_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage write errors
  }
}

export function evaluateScheduleNotifications(
  root: Board,
  now = new Date(),
): { due: TimedScheduleEvent[]; nextDelayMs: number | null } {
  const today = formatIsoDate(now);
  const nowMs = now.getTime();
  const sent = readNotifiedKeys(today);
  const events = collectTodayTimedScheduleEvents(root, now);
  const due: TimedScheduleEvent[] = [];
  let nextDelayMs: number | null = null;

  for (const event of events) {
    if (sent.has(event.key)) continue;
    const dueUntilMs =
      event.windowEndMs ?? event.startMs + SCHEDULE_NOTIFICATION_GRACE_MS;
    if (nowMs >= event.startMs && nowMs < dueUntilMs) {
      due.push(event);
    } else if (nowMs < event.startMs) {
      const delay = event.startMs - nowMs;
      if (nextDelayMs === null || delay < nextDelayMs) {
        nextDelayMs = delay;
      }
    }
  }

  return { due, nextDelayMs };
}

export function dispatchScheduleNotification(
  event: TimedScheduleEvent,
  now = new Date(),
  onClick?: () => void,
): boolean {
  if (
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  ) {
    return false;
  }
  const today = formatIsoDate(now);
  const sent = readNotifiedKeys(today);
  if (sent.has(event.key)) return false;

  const markSent = () => {
    sent.add(event.key);
    saveNotifiedKeys(sent, today);
  };

  try {
    const notification = new Notification(event.title, {
      body: event.body,
      tag: event.key,
    });
    markSent();
    if (onClick) {
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // Ignore focus restrictions
        }
        onClick();
        notification.close?.();
      };
    }
    return true;
  } catch {
    if (typeof navigator !== "undefined" && navigator.serviceWorker?.ready) {
      markSent();
      void navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(event.title, {
            body: event.body,
            tag: event.key,
          }),
        )
        .catch(() => {});
      return true;
    }
    return false;
  }
}
