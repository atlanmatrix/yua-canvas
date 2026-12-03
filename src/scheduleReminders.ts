import { locale, t as tr } from "./i18n";
import {
  addDaysIso,
  effectiveItemReminder,
  formatIsoDate,
  formatReminderLead,
  hasActiveReminderRules,
  isCalendarKind,
  isScheduleItemCompleted,
  itemSpanDays,
  normalizeAdvanceValue,
  occurrenceStartOnDate,
  occursOnDate,
  parseEndMinutes,
  parseScheduleState,
  parseStartMinutes,
  reminderLeadMs,
  sortScheduleItems,
} from "./scheduleData";
import type { Board, Card, PinColor } from "./storage";

export type ReminderPermission =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export type ScheduleReminderPin = {
  id: string;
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
  cardId: string;
  path: string[];
  itemId: string;
  date: string;
  startMinutes: number;
  startMs: number;
  time: string;
  title: string;
  body: string;
};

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

export function collectScheduleReminderPins(
  board: Board,
  path: string[],
  permission: ReminderPermission,
  now = new Date(),
): ScheduleReminderPin[] {
  const schedules = board.cards
    .filter((card) => isCalendarKind(card.kind) && !card.locked)
    .map((card) => ({ card, state: parseScheduleState(card.text, now) }));

  const firstActiveCard = schedules.find(({ state }) =>
    state.items.some((item) =>
      hasActiveReminderRules(effectiveItemReminder(item, state.reminderRules)),
    ),
  );
  if (!firstActiveCard) return [];

  if (permission !== "granted") {
    return [
      {
        id: "schedule-permission-missing",
        cardId: firstActiveCard.card.id,
        path,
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

  for (const { card, state } of schedules) {
    const sorted = sortScheduleItems(state.items);
    for (const item of sorted) {
      const rules = effectiveItemReminder(item, state.reminderRules);
      if (!hasActiveReminderRules(rules)) continue;
      const leadMs = reminderLeadMs(rules);
      const leadLabel = formatReminderLead(rules, lang);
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
        const occKey = `${card.id}:${item.id}:${startIso}`;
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
        pins.push({
          id: `${card.id}:reminder:${startIso}:${item.id}`,
          cardId: card.id,
          path,
          kind: "schedule-reminder",
          label: `${leadLabel} · ${detail}`,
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
    }
  }

  return pins;
}

function collectCalendarCardsRecursive(
  board: Board,
  path: string[] = [],
  out: { card: Card; path: string[] }[] = [],
): { card: Card; path: string[] }[] {
  for (const card of board.cards) {
    if (card.locked) continue;
    if (isCalendarKind(card.kind)) {
      out.push({ card, path });
    } else if (card.kind === "canvas" && card.canvas) {
      collectCalendarCardsRecursive(card.canvas, [...path, card.id], out);
    }
  }
  return out;
}

function localStartTimestampMs(dateIso: string, startMinutes: number): number {
  const [y, m, d] = dateIso.split("-").map(Number);
  const hours = Math.floor(startMinutes / 60);
  const minutes = startMinutes % 60;
  return new Date(y, m - 1, d, hours, minutes, 0, 0).getTime();
}

export function collectTodayTimedScheduleEvents(
  root: Board,
  now = new Date(),
): TimedScheduleEvent[] {
  const today = formatIsoDate(now);
  const lang = locale();
  const cards = collectCalendarCardsRecursive(root);
  const events: TimedScheduleEvent[] = [];

  for (const { card, path } of cards) {
    const state = parseScheduleState(card.text, now);
    const todayItems = sortScheduleItems(
      state.items.filter(
        (item) =>
          occursOnDate(item, today) &&
          item.tone !== "note" &&
          !isScheduleItemCompleted(item, today),
      ),
    );
    for (const item of todayItems) {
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
        key: `${card.id}:${item.id}:${today}:${startMinutes}`,
        cardId: card.id,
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

    for (const item of state.items) {
      if (item.tone === "note") continue;
      const rules = effectiveItemReminder(item, state.reminderRules);
      if (!hasActiveReminderRules(rules)) continue;
      const startMinutes = parseStartMinutes(item.time);
      if (startMinutes === undefined || startMinutes < 0) continue;
      const leadMs = reminderLeadMs(rules);
      const leadLabel = formatReminderLead(rules, lang);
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
        if (formatIsoDate(new Date(remindAtMs)) !== today) continue;
        const lines = item.title
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        const firstLine = lines[0] || tr("日程提醒");
        const rest = lines.slice(1).join("\n");
        const detail = `${leadLabel} · ${item.time}`;
        events.push({
          key: `${card.id}:${item.id}:${today}:adv:${startIso}:${startMinutes}:${rules.advanceValue}${rules.advanceUnit}`,
          cardId: card.id,
          path,
          itemId: item.id,
          date: startIso,
          startMinutes,
          startMs: remindAtMs,
          time: item.time,
          title: firstLine,
          body: rest ? `${detail}\n${rest}` : detail,
        });
      }
    }
  }

  return events.sort((a, b) => a.startMs - b.startMs);
}

function readNotifiedKeys(today: string): Set<string> {
  const result = new Set<string>();
  const marker = `:${today}:`;
  for (const key of memoryNotifiedKeys) {
    if (key.includes(marker)) result.add(key);
  }
  if (typeof localStorage === "undefined") return result;
  try {
    const raw = localStorage.getItem(NOTIFIED_STORAGE_KEY);
    if (!raw) return result;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (typeof entry === "string" && entry.includes(marker)) {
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
  const marker = `:${today}:`;
  const list = [...keys].filter((k) => k.includes(marker));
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
    const elapsed = nowMs - event.startMs;
    if (elapsed >= 0 && elapsed < SCHEDULE_NOTIFICATION_GRACE_MS) {
      due.push(event);
    } else if (elapsed < 0) {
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
