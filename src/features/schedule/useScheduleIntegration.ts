import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Board, Card } from "../../data";
import { locateBoard, replaceBoard } from "../../data/workspace";
import type { CanvasToastTone } from "../../shared/CanvasToast";
import { locale } from "../../shared/i18n";
import { containingGroup } from "../canvas/geometry";
import type { PinnedItem } from "../canvas/pins";
import type {
  ScheduleItemDraftInput,
  ScheduleItemSavePayload,
} from "./ScheduleItemEditor";
import {
  effectiveItemReminder,
  formatIsoDate,
  hasActiveReminderRules,
  isRecurringItem,
  matterCardTitle,
  moveMatterStateByDays,
  normalizeScheduleState,
  occursOnDate,
  parseMatterState,
  parseStartMinutes,
  summarizeTodaySchedule,
  toggleMatterCompleted as toggleMatterItemCompleted,
  type MatterState,
} from "./scheduleData";
import {
  collectScheduleReminderPins,
  dispatchScheduleNotification,
  evaluateScheduleNotifications,
  getNotificationPermission,
  requestNotificationPermission,
  type ReminderPermission,
  type ScheduleReminderPin,
} from "./scheduleReminders";
import { collectWorkspaceScheduleEntries } from "./scheduleWorkspace";

export type MatterDraftState = {
  id?: string;
  path: string[];
  x: number;
  y: number;
  initial?: ScheduleItemDraftInput;
};

export function useScheduleIntegration({
  root,
  path,
  latestRootRef,
  scheduleOpen,
  updateRoot,
  openSchedulePage,
  closeSchedulePage,
  jumpToPin,
  onMatterCreated,
  onMatterDeletedOnCurrentBoard,
  notify,
}: {
  root: Board;
  path: string[];
  latestRootRef: RefObject<{ root: Board }>;
  scheduleOpen: boolean;
  updateRoot: (
    action: Board | ((board: Board) => Board),
    options?: { preserveLayout?: boolean; recordHistory?: boolean },
  ) => void;
  openSchedulePage: () => void;
  closeSchedulePage: () => void;
  jumpToPin: (pin: PinnedItem) => void;
  onMatterCreated: (cardId: string) => void;
  onMatterDeletedOnCurrentBoard: (cardId: string) => void;
  notify: (message: string, tone?: CanvasToastTone) => void;
}) {
  const [matterDraft, setMatterDraft] = useState<MatterDraftState>();
  const [notificationPermission, setNotificationPermission] =
    useState<ReminderPermission>(() => getNotificationPermission());
  const [scheduleNow, setScheduleNow] = useState(() => new Date());

  useEffect(() => {
    const syncPermission = () =>
      setNotificationPermission(getNotificationPermission());
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        syncPermission();
        setScheduleNow(new Date());
      }
    };
    window.addEventListener("focus", syncPermission);
    document.addEventListener("visibilitychange", onVisibility);
    let timer = 0;
    const scheduleTick = () => {
      const current = new Date();
      const delay =
        (60 - current.getSeconds()) * 1000 - current.getMilliseconds() + 50;
      timer = window.setTimeout(() => {
        setScheduleNow(new Date());
        scheduleTick();
      }, Math.max(250, delay));
    };
    scheduleTick();
    return () => {
      window.removeEventListener("focus", syncPermission);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(timer);
    };
  }, []);

  const requestSchedulePermission = async (showDeniedToast = true) => {
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    if (perm === "granted") {
      if (showDeniedToast) notify("已开启浏览器提醒通知");
    } else if (showDeniedToast) {
      notify(
        perm === "unsupported"
          ? "当前浏览器不支持系统通知"
          : "未开启提醒权限，请在浏览器设置中允许通知后重试",
      );
    }
    return perm;
  };

  const openMatterEditor = (cardId: string, targetPath: string[]) => {
    const targetBoard = locateBoard(
      latestRootRef.current.root,
      targetPath,
    ).board;
    const card = targetBoard.cards.find(
      (c) => c.id === cardId && c.kind === "matter" && !c.locked,
    );
    if (!card) return;
    const parsed = parseMatterState(card.text, scheduleNow);
    setMatterDraft({
      id: card.id,
      path: targetPath,
      x: card.x,
      y: card.y,
      initial: {
        id: card.id,
        date: parsed.date,
        endDate: parsed.endDate,
        time: parsed.time,
        title: parsed.title,
        details: parsed.details,
        tone: parsed.tone,
        repeat: parsed.repeat,
        repeatWeekdays: parsed.repeatWeekdays,
        repeatUntil: parsed.repeatUntil,
        checkable: parsed.checkable !== false,
        reminder: parsed.reminder,
      },
    });
  };

  const saveMatterDraft = async (payload: ScheduleItemSavePayload) => {
    if (!matterDraft) return;
    const targetPath = matterDraft.path;
    const targetId = matterDraft.id;
    const buildState = (prev?: MatterState): MatterState => {
      const next: MatterState = {
        version: 1,
        date: payload.date,
        time: payload.time,
        title: payload.title,
        tone: payload.tone,
        checkable: payload.checkable,
        reminder: payload.reminder,
      };
      if (payload.details && payload.details.trim()) {
        next.details = payload.details.trim();
      }
      if (payload.endDate && payload.endDate > payload.date) {
        next.endDate = payload.endDate;
      }
      if (payload.repeat && payload.repeat !== "none") {
        next.repeat = payload.repeat;
        if (payload.repeat === "weekly" && payload.repeatWeekdays?.length) {
          next.repeatWeekdays = payload.repeatWeekdays;
        }
        if (payload.repeatUntil && payload.repeatUntil >= payload.date) {
          next.repeatUntil = payload.repeatUntil;
        }
      }
      if (next.checkable) {
        let completedDates = prev?.completedDates
          ? [...prev.completedDates]
          : [];
        if (
          prev &&
          !isRecurringItem(prev) &&
          !isRecurringItem(next) &&
          prev.date !== next.date &&
          completedDates.includes(prev.date)
        ) {
          completedDates = [next.date];
        }
        completedDates = completedDates.filter((d) => occursOnDate(next, d));
        if (completedDates.length > 0) {
          next.completedDates = completedDates;
        }
      }
      if (
        prev &&
        prev.date === payload.date &&
        typeof prev.sortOrder === "number" &&
        Number.isFinite(prev.sortOrder)
      ) {
        next.sortOrder = prev.sortOrder;
      }
      return next;
    };
    if (targetId) {
      updateRoot((r) =>
        replaceBoard(r, targetPath, (b) => ({
          ...b,
          cards: b.cards.map((c) => {
            if (c.id !== targetId || c.kind !== "matter") return c;
            const prev = parseMatterState(c.text, scheduleNow);
            const next = buildState(prev);
            return {
              ...c,
              title: matterCardTitle(payload.title),
              text: JSON.stringify(next),
            };
          }),
        })),
      );
    } else {
      const id = crypto.randomUUID();
      const next = buildState();
      const card: Card = {
        id,
        kind: "matter",
        createdAt: Date.now(),
        displayMode: "medium",
        title: matterCardTitle(payload.title),
        text: JSON.stringify(next),
        color: "#ffffff",
        x: matterDraft.x,
        y: matterDraft.y,
        width: 300,
        height: 184,
      };
      updateRoot((r) =>
        replaceBoard(r, targetPath, (b) => ({
          ...b,
          cards: [
            ...b.cards,
            { ...card, group: containingGroup(card, b.groups) },
          ],
        })),
      );
      if (JSON.stringify(targetPath) === JSON.stringify(path)) {
        onMatterCreated(id);
      }
    }
    setMatterDraft(undefined);
    const todayIso = formatIsoDate(scheduleNow);
    const entryStart = parseStartMinutes(payload.time);
    const hasUpcomingOccurrence =
      (payload.endDate || payload.date) >= todayIso ||
      (isRecurringItem(payload) &&
        (!payload.repeatUntil || payload.repeatUntil >= todayIso));
    const shouldRequestPermission =
      hasActiveReminderRules(payload.reminder) ||
      (notificationPermission === "default" &&
        hasUpcomingOccurrence &&
        entryStart !== undefined &&
        entryStart >= 0);
    if (shouldRequestPermission) {
      await requestSchedulePermission(false);
    }
  };

  const deleteMatter = (cardId: string, targetPath: string[]) => {
    updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.filter(
          (c) => !(c.id === cardId && c.kind === "matter"),
        ),
      })),
    );
    if (JSON.stringify(targetPath) === JSON.stringify(path)) {
      onMatterDeletedOnCurrentBoard(cardId);
    }
    if (matterDraft?.id === cardId) setMatterDraft(undefined);
  };

  const toggleMatterCompleted = (
    cardId: string,
    targetPath: string[],
    dateIso: string,
  ) => {
    updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.map((c) => {
          if (c.id !== cardId || c.kind !== "matter" || c.locked) return c;
          const prev = parseMatterState(c.text, scheduleNow);
          const next = toggleMatterItemCompleted(prev, dateIso);
          return { ...c, text: JSON.stringify(next) };
        }),
      })),
    );
  };

  const moveMatter = (
    cardId: string,
    targetPath: string[],
    deltaDays: number,
  ) => {
    if (!deltaDays) return;
    updateRoot((r) =>
      replaceBoard(r, targetPath, (b) => ({
        ...b,
        cards: b.cards.map((c) => {
          if (c.id !== cardId || c.kind !== "matter" || c.locked) return c;
          const prev = parseMatterState(c.text, scheduleNow);
          const next = moveMatterStateByDays(prev, deltaDays);
          return { ...c, text: JSON.stringify(next) };
        }),
      })),
    );
  };

  const reorderMatters = (
    updates: Array<{ cardId: string; path: string[]; sortOrder: number }>,
  ) => {
    if (!updates.length) return;
    updateRoot((r) => {
      let nextRoot = r;
      for (const u of updates) {
        nextRoot = replaceBoard(nextRoot, u.path, (b) => ({
          ...b,
          cards: b.cards.map((c) => {
            if (c.id !== u.cardId || c.kind !== "matter" || c.locked) return c;
            const prev = parseMatterState(c.text, scheduleNow);
            return {
              ...c,
              text: JSON.stringify({ ...prev, sortOrder: u.sortOrder }),
            };
          }),
        }));
      }
      return nextRoot;
    });
  };

  const lang = locale();
  const scheduleTodayIso = formatIsoDate(scheduleNow);
  const scheduleState = useMemo(
    () => normalizeScheduleState(root.schedule, scheduleNow),
    [root.schedule, scheduleTodayIso],
  );
  const workspaceScheduleEntries = useMemo(
    () => collectWorkspaceScheduleEntries(root, scheduleNow),
    [root, scheduleTodayIso, lang],
  );
  const combinedScheduleItems = useMemo(
    () => [
      ...scheduleState.items,
      ...workspaceScheduleEntries.matters.map((m) => m.item),
    ],
    [scheduleState.items, workspaceScheduleEntries.matters],
  );
  const todayScheduleSummary = useMemo(
    () => summarizeTodaySchedule(combinedScheduleItems, scheduleNow, lang),
    [combinedScheduleItems, scheduleNow, lang],
  );
  const schedulePermissionMissing = useMemo(
    () =>
      notificationPermission !== "granted" &&
      combinedScheduleItems.some((item) =>
        hasActiveReminderRules(
          effectiveItemReminder(item, scheduleState.reminderRules),
        ),
      ),
    [
      combinedScheduleItems,
      notificationPermission,
      scheduleState.reminderRules,
    ],
  );
  const schedulePins = useMemo(
    () =>
      collectScheduleReminderPins(root, notificationPermission, scheduleNow),
    [root, notificationPermission, scheduleNow],
  );

  const jumpToScheduleReminder = (pin: ScheduleReminderPin) => {
    if (pin.source === "matter" && pin.cardId) {
      if (scheduleOpen) closeSchedulePage();
      jumpToPin({
        path: pin.path,
        id: pin.cardId,
        kind: "card",
        name: pin.label,
        color: pin.color,
      });
      return;
    }
    if (pin.date) {
      const targetDate = pin.date;
      const nextMonth = targetDate.slice(0, 7);
      updateRoot(
        (r) => {
          const current = normalizeScheduleState(r.schedule, scheduleNow);
          if (
            current.month === nextMonth &&
            current.selectedDate === targetDate
          )
            return r;
          return {
            ...r,
            schedule: {
              ...current,
              month: nextMonth,
              selectedDate: targetDate,
            },
          };
        },
        { preserveLayout: true, recordHistory: false },
      );
    }
    openSchedulePage();
  };

  const jumpToScheduleReminderRef = useRef(jumpToScheduleReminder);
  jumpToScheduleReminderRef.current = jumpToScheduleReminder;

  useEffect(() => {
    if (notificationPermission !== "granted") return;
    let timer = 0;
    const run = () => {
      const now = new Date();
      const { due, nextDelayMs } = evaluateScheduleNotifications(root, now);
      for (const event of due) {
        dispatchScheduleNotification(event, now, () => {
          jumpToScheduleReminderRef.current({
            id: event.key,
            source: event.source,
            cardId: event.cardId,
            path: event.path,
            kind: "schedule-reminder",
            label: `${event.time} ${event.title}`,
            color: "info",
            date: event.date,
            itemId: event.itemId,
          });
        });
      }
      if (nextDelayMs !== null) {
        timer = window.setTimeout(
          run,
          Math.max(250, Math.min(nextDelayMs + 50, 60_000)),
        );
      }
    };
    run();
    const onWake = () => {
      if (document.visibilityState === "visible") run();
    };
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", onWake);
    };
  }, [root, notificationPermission, scheduleNow]);

  return {
    matterDraft,
    setMatterDraft,
    notificationPermission,
    scheduleNow,
    scheduleState,
    todayScheduleSummary,
    schedulePermissionMissing,
    schedulePins,
    requestSchedulePermission,
    openMatterEditor,
    saveMatterDraft,
    deleteMatter,
    toggleMatterCompleted,
    moveMatter,
    reorderMatters,
    jumpToScheduleReminder,
  };
}
