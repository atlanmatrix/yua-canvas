import { t as tr } from "./i18n";
import {
  addDaysIso,
  formatIsoDate,
  hasActiveReminderRules,
  isCalendarKind,
  parseScheduleState,
  sortScheduleItems,
} from "./scheduleData";
import type { Board, PinColor } from "./storage";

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
  const activeSchedules = board.cards
    .filter((card) => isCalendarKind(card.kind) && !card.locked)
    .map((card) => ({ card, state: parseScheduleState(card.text, now) }))
    .filter(({ state }) => hasActiveReminderRules(state.reminderRules));

  if (!activeSchedules.length) return [];

  if (permission !== "granted") {
    return [
      {
        id: "schedule-permission-missing",
        cardId: activeSchedules[0].card.id,
        path,
        kind: "schedule-permission",
        label: tr("日程提醒未开启权限，点击重新申请"),
        color: "warn",
      },
    ];
  }

  const today = formatIsoDate(now);
  const tomorrow = addDaysIso(today, 1);
  const pins: ScheduleReminderPin[] = [];

  for (const { card, state } of activeSchedules) {
    const { sameDay, nextDay } = state.reminderRules;
    if (sameDay) {
      const todayItems = sortScheduleItems(
        state.items.filter((item) => item.date === today),
      );
      for (const item of todayItems) {
        const firstLine = item.title.split("\n")[0].trim();
        const detail = item.time ? `${item.time} ${firstLine}` : firstLine;
        pins.push({
          id: `${card.id}:sameDay:${item.id}`,
          cardId: card.id,
          path,
          kind: "schedule-reminder",
          label: `${tr("当日提醒")} · ${detail}`,
          color: item.tone === "danger" ? "danger" : "info",
          date: item.date,
          itemId: item.id,
        });
      }
    }
    if (nextDay) {
      const tomorrowItems = sortScheduleItems(
        state.items.filter((item) => item.date === tomorrow),
      );
      for (const item of tomorrowItems) {
        const firstLine = item.title.split("\n")[0].trim();
        const detail = item.time ? `${item.time} ${firstLine}` : firstLine;
        pins.push({
          id: `${card.id}:nextDay:${item.id}`,
          cardId: card.id,
          path,
          kind: "schedule-reminder",
          label: `${tr("次日提醒")} · ${detail}`,
          color: item.tone === "danger" ? "danger" : "warn",
          date: item.date,
          itemId: item.id,
        });
      }
    }
  }

  return pins;
}
