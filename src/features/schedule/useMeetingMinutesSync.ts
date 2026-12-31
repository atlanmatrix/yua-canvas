import { useRef, type MutableRefObject } from "react";
import type { Board, Card, Navigation, Task, View } from "../../data";
import { locateBoard, replaceBoard } from "../../data/workspace";
import { t as tr } from "../../shared/i18n";
import { isMarkdownFile } from "../canvas/clipboard";
import { cardRect, containingGroup } from "../canvas/geometry";
import { splitFileName, withFileExtension } from "../canvas/textFormats";
import { decodeTextFile } from "../editors/textFileCodec";
import {
  matchContact,
  normalizeContacts,
  type ContactEntry,
} from "./contactsData";
import {
  applyTasksToMarkdownGroup,
  buildDefaultMeetingMarkdown,
  extractMarkdownTaskGroups,
  extractMeetingAttendeesFromMarkdown,
  extractMeetingTopicFromMarkdown,
  formatMeetingScheduleDetails,
  MEETING_DEFAULT_HEIGHT,
  MEETING_DEFAULT_WIDTH,
  syncTasksPreserveIds,
  type MeetingMeta,
} from "./meetingMinutes";
import {
  formatClockTime,
  formatIsoDate,
  normalizeScheduleState,
  type ScheduleItem,
} from "./scheduleData";

export type ActiveEditSession = {
  id: string;
  kind: "file" | "todo";
  value?: string;
  original?: string;
  tasks?: Task[];
  changed?: boolean;
  converted?: boolean;
  hasContent: boolean;
  fresh: boolean;
  keepEmpty?: boolean;
};

export type UseMeetingMinutesSyncParams = {
  path: string[];
  latestWorkspace: MutableRefObject<{
    root: Board;
    view: View;
    navigation: Navigation;
  }>;
  setBoard: (
    action: Board | ((b: Board) => Board),
    options?: {
      preserveLayout?: boolean;
      recordHistory?: boolean;
      attachMeta?: boolean;
    },
  ) => void;
  updateCards: (fn: (cards: Card[]) => Card[]) => void;
  updateRoot: (
    action: Board | ((b: Board) => Board),
    options?: {
      preserveLayout?: boolean;
      recordHistory?: boolean;
      attachMeta?: boolean;
    },
  ) => void;
  editSession: MutableRefObject<ActiveEditSession | null>;
  flushActiveEditor: MutableRefObject<(() => void) | null>;
  center: () => { x: number; y: number };
  editCard: (card: Card, fresh?: boolean) => void;
  notify: (message: string) => void;
  uid: () => string;
  defaultColor: string;
};

export function useMeetingMinutesSync({
  path,
  latestWorkspace,
  setBoard,
  updateCards,
  updateRoot,
  editSession,
  flushActiveEditor,
  center,
  editCard,
  notify,
  uid,
  defaultColor,
}: UseMeetingMinutesSyncParams) {
  const meetingMarkdownCacheRef = useRef(new Map<string, string>());

  const deleteCachedMeetingMarkdown = (cardId: string) => {
    meetingMarkdownCacheRef.current.delete(cardId);
  };

  const syncAttachedTodosFromMarkdown = (
    meetingCardId: string,
    markdownText: string,
  ) => {
    meetingMarkdownCacheRef.current.set(meetingCardId, markdownText);
    const extractedTopic = extractMeetingTopicFromMarkdown(markdownText);
    const rawGroups = extractMarkdownTaskGroups(markdownText);
    const itemsByGroup = new Map(
      rawGroups.map((g) => [
        g.groupIndex,
        g.items.filter((it) => it.text.trim()),
      ]),
    );
    const snapshot = latestWorkspace.current;
    const currentBoardNow = locateBoard(snapshot.root, path).board;
    const meetingCard = currentBoardNow.cards.find(
      (c) => c.id === meetingCardId,
    );
    const attachedTodos = currentBoardNow.cards.filter(
      (c) => c.kind === "todo" && c.meetingTodo?.meetingCardId === meetingCardId,
    );

    const todosNeedUpdate = attachedTodos.some((todoCard) => {
      const groupItems =
        itemsByGroup.get(todoCard.meetingTodo!.groupIndex) ?? [];
      const nextTasks = syncTasksPreserveIds(todoCard.tasks, groupItems, uid);
      return JSON.stringify(nextTasks) !== JSON.stringify(todoCard.tasks || []);
    });

    const topicChanged =
      !!extractedTopic &&
      !!meetingCard?.meeting &&
      extractedTopic !== meetingCard.meeting.topic;

    if (todosNeedUpdate) {
      updateCards((cards) =>
        cards.map((card) => {
          if (
            card.kind === "todo" &&
            card.meetingTodo?.meetingCardId === meetingCardId
          ) {
            const groupItems =
              itemsByGroup.get(card.meetingTodo.groupIndex) ?? [];
            const nextTasks = syncTasksPreserveIds(
              card.tasks,
              groupItems,
              uid,
            );
            return JSON.stringify(nextTasks) !==
              JSON.stringify(card.tasks || [])
              ? { ...card, tasks: nextTasks }
              : card;
          }
          if (card.id === meetingCardId && topicChanged && card.meeting) {
            return {
              ...card,
              meeting: { ...card.meeting, topic: extractedTopic },
            };
          }
          return card;
        }),
      );
    } else if (topicChanged && meetingCard?.meeting) {
      updateCards((cards) =>
        cards.map((card) =>
          card.id === meetingCardId && card.meeting
            ? { ...card, meeting: { ...card.meeting, topic: extractedTopic } }
            : card,
        ),
      );
    }

    if (topicChanged && meetingCard?.meeting) {
      const targetSchId = meetingCard.meeting.scheduleItemId;
      updateRoot(
        (r) => {
          if (!r.schedule?.items?.length) return r;
          let hit = false;
          const nextItems = r.schedule.items.map((it) => {
            if (
              (targetSchId && it.id === targetSchId) ||
              it.meetingCardId === meetingCardId
            ) {
              hit = true;
              return { ...it, title: extractedTopic };
            }
            return it;
          });
          return hit
            ? { ...r, schedule: { ...r.schedule, items: nextItems } }
            : r;
        },
        { preserveLayout: true, recordHistory: false },
      );
    }
  };

  const syncMeetingMarkdownFromTodo = async (
    todoCardId: string,
    nextTasks: Task[],
  ) => {
    const cardsNow = locateBoard(latestWorkspace.current.root, path).board.cards;
    const todoCard = cardsNow.find((c) => c.id === todoCardId);
    const link = todoCard?.meetingTodo;
    if (!link) return;
    const parentCard = cardsNow.find((c) => c.id === link.meetingCardId);
    if (!parentCard) return;

    let currentMd = meetingMarkdownCacheRef.current.get(parentCard.id);
    if (currentMd === undefined && parentCard.blob) {
      try {
        currentMd = (await decodeTextFile(parentCard.blob)).text;
      } catch {
        return;
      }
    }
    if (currentMd === undefined) return;

    const cleanTasks = nextTasks
      .filter((t) => t.text.trim())
      .map((t) => ({ text: t.text, done: t.done }));
    const nextMd = applyTasksToMarkdownGroup(
      currentMd,
      link.groupIndex,
      cleanTasks,
    );
    if (nextMd === currentMd) return;

    meetingMarkdownCacheRef.current.set(parentCard.id, nextMd);
    const mime = parentCard.mime || "text/markdown";
    const nextBlob = new Blob([nextMd], { type: mime });
    updateCards((cards) =>
      cards.map((card) =>
        card.id === parentCard.id ? { ...card, blob: nextBlob } : card,
      ),
    );
  };

  const updateMeetingMeta = (
    cardId: string,
    patch: {
      topic?: string;
      attendees?: string[];
      attendeeIds?: string[];
      newContacts?: ContactEntry[];
    },
  ) => {
    const curPath = [...path];
    updateRoot(
      (r) => {
        const { board: targetBoard, path: resolvedPath } = locateBoard(
          r,
          curPath,
        );
        const targetCard = targetBoard.cards.find((c) => c.id === cardId);
        if (!targetCard?.meeting) return r;
        const curMeeting = targetCard.meeting;
        const nextTopic =
          patch.topic !== undefined
            ? patch.topic.trim() || tr("会议纪要")
            : curMeeting.topic;
        const nextAttendees =
          patch.attendees !== undefined
            ? patch.attendees
            : curMeeting.attendees;
        const nextAttendeeIds =
          patch.attendeeIds !== undefined
            ? patch.attendeeIds
            : curMeeting.attendeeIds;
        const nextMeeting = {
          ...curMeeting,
          topic: nextTopic,
          attendees: nextAttendees,
          ...(nextAttendeeIds !== undefined
            ? { attendeeIds: nextAttendeeIds }
            : {}),
        };
        const nextBoard: Board = {
          ...targetBoard,
          cards: targetBoard.cards.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  ...(patch.topic !== undefined
                    ? { title: `${nextTopic}.md` }
                    : {}),
                  meeting: nextMeeting,
                }
              : c,
          ),
        };
        let nextRoot = replaceBoard(r, resolvedPath, () => nextBoard);

        if (patch.newContacts?.length) {
          const existing = [...(nextRoot.contacts || [])];
          for (const candidate of patch.newContacts) {
            if (!matchContact(existing, candidate.name)) {
              existing.push(candidate);
            }
          }
          nextRoot = {
            ...nextRoot,
            contacts: normalizeContacts(existing),
          };
        }

        if (nextRoot.schedule?.items?.length) {
          const nextDetails = formatMeetingScheduleDetails(nextAttendees);
          const nextItems = nextRoot.schedule.items.map((it) => {
            if (
              (curMeeting.scheduleItemId &&
                it.id === curMeeting.scheduleItemId) ||
              it.meetingCardId === cardId
            ) {
              const updated: ScheduleItem = {
                ...it,
                title: nextTopic,
              };
              if (nextDetails) updated.details = nextDetails;
              else delete updated.details;
              return updated;
            }
            return it;
          });
          nextRoot = {
            ...nextRoot,
            schedule: { ...nextRoot.schedule, items: nextItems },
          };
        }
        return nextRoot;
      },
      { preserveLayout: true },
    );
  };

  const generateMeetingTodos = (cardId: string, markdownText: string) => {
    meetingMarkdownCacheRef.current.set(cardId, markdownText);
    const rawGroups = extractMarkdownTaskGroups(markdownText);
    const groups = rawGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((it) => it.text.trim()),
      }))
      .filter((g) => g.items.length > 0);
    if (groups.length === 0) {
      notify(tr("文档中未找到待办事项"));
      return;
    }
    setBoard((b) => {
      const meetingCard = b.cards.find((c) => c.id === cardId);
      if (!meetingCard) return b;
      const mRect = cardRect(meetingCard);
      const validGroupIndices = new Set(groups.map((g) => g.groupIndex));
      const existingByGroup = new Map<number, Card>();
      const removedIds = new Set<string>();
      for (const c of b.cards) {
        if (c.kind === "todo" && c.meetingTodo?.meetingCardId === cardId) {
          if (validGroupIndices.has(c.meetingTodo.groupIndex)) {
            existingByGroup.set(c.meetingTodo.groupIndex, c);
          } else {
            removedIds.add(c.id);
          }
        }
      }
      const topicLabel = meetingCard.meeting?.topic || tr("会议纪要");
      const updatedExisting = new Map<string, Card>();
      const createdCards: Card[] = [];
      const newConnections = [...(b.connections || [])].filter(
        (conn) => !removedIds.has(conn.from.card) && !removedIds.has(conn.to.card),
      );

      groups.forEach((group, slot) => {
        const existing = existingByGroup.get(group.groupIndex);
        const nextTitle =
          group.title ||
          (groups.length > 1
            ? `${topicLabel} · TODO ${slot + 1}`
            : `${topicLabel} · TODO`);
        const nextTasks = syncTasksPreserveIds(
          existing?.tasks,
          group.items,
          uid,
        );
        if (existing) {
          updatedExisting.set(existing.id, {
            ...existing,
            title: nextTitle,
            tasks: nextTasks,
          });
        } else {
          const offsetX = mRect.width + 24;
          const offsetY = slot * 196;
          const todoId = uid();
          const newCard: Card = {
            id: todoId,
            kind: "todo",
            createdAt: Date.now(),
            displayMode: "medium",
            title: nextTitle,
            text: "",
            tasks: nextTasks,
            color: defaultColor,
            width: 280,
            x: meetingCard.x + offsetX,
            y: meetingCard.y + offsetY,
            group: meetingCard.group,
            meetingTodo: {
              meetingCardId: cardId,
              groupIndex: group.groupIndex,
              offsetX,
              offsetY,
            },
          };
          createdCards.push(newCard);
          newConnections.push({
            id: uid(),
            from: { card: cardId, side: "e" },
            to: { card: todoId, side: "w" },
          });
        }
      });

      const nextCards = [
        ...b.cards
          .filter((c) => !removedIds.has(c.id))
          .map((c) => updatedExisting.get(c.id) ?? c),
        ...createdCards,
      ];
      return {
        ...b,
        cards: nextCards,
        connections: newConnections,
      };
    });
    notify(tr("已生成 {0} 组待办事项", String(groups.length)));
  };

  const generateMeetingTodosFromCard = async (card: Card) => {
    let md = meetingMarkdownCacheRef.current.get(card.id);
    if (md === undefined && card.blob) {
      try {
        md = (await decodeTextFile(card.blob)).text;
      } catch {
        md = "";
      }
    }
    generateMeetingTodos(card.id, md || "");
  };

  const toggleTodoTask = (cardId: string, taskId: string) => {
    const curCard = locateBoard(
      latestWorkspace.current.root,
      path,
    ).board.cards.find((c) => c.id === cardId);
    if (!curCard?.tasks) return;
    const nextTasks = curCard.tasks.map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t,
    );
    updateCards((cards) =>
      cards.map((card) =>
        card.id === cardId ? { ...card, tasks: nextTasks } : card,
      ),
    );
    void syncMeetingMarkdownFromTodo(cardId, nextTasks);
  };

  const addMeetingMinutes = (point = center()) => {
    const nowDate = new Date();
    const date = formatIsoDate(nowDate);
    const time = formatClockTime(nowDate);
    const topic = tr("会议纪要");
    const cardId = uid();
    const scheduleItemId = `sch-${uid()}`;
    const md = buildDefaultMeetingMarkdown(topic, []);
    meetingMarkdownCacheRef.current.set(cardId, md);
    const card: Card = {
      id: cardId,
      kind: "file",
      createdAt: Date.now(),
      displayMode: "large",
      title: `${topic}.md`,
      text: "",
      color: defaultColor,
      width: MEETING_DEFAULT_WIDTH,
      height: MEETING_DEFAULT_HEIGHT,
      mime: "text/markdown",
      blob: new Blob([md], { type: "text/markdown" }),
      editableFile: true,
      textMode: "wrap",
      markdownMode: "wysiwyg",
      meeting: {
        scheduleItemId,
        topic,
        attendees: [],
        date,
        time,
      },
      ...point,
    };
    const scheduleItem: ScheduleItem = {
      id: scheduleItemId,
      date,
      time,
      title: topic,
      tone: "normal",
      reminder: { enabled: false, advanceValue: 1, advanceUnit: "day" },
      meetingCardId: cardId,
    };
    const curPath = [...path];
    let createdCard = card;
    updateRoot((r) => {
      const { board: targetBoard, path: resolvedPath } = locateBoard(
        r,
        curPath,
      );
      createdCard = {
        ...card,
        group: containingGroup(card, targetBoard.groups),
      };
      const curSchedule = normalizeScheduleState(
        r.schedule || {
          version: 1,
          month: date.slice(0, 7),
          selectedDate: date,
          items: [],
        },
      );
      const nextBoard: Board = {
        ...targetBoard,
        cards: [...targetBoard.cards, createdCard],
      };
      const withBoard = replaceBoard(r, resolvedPath, () => nextBoard);
      return {
        ...withBoard,
        schedule: {
          ...curSchedule,
          items: [...curSchedule.items, scheduleItem],
        },
      };
    });
    editCard(createdCard, false);
  };

  const convertMarkdownToMeeting = async (
    cardId: string,
    overrideMarkdown?: string,
  ) => {
    if (editSession.current?.id === cardId && overrideMarkdown === undefined) {
      flushActiveEditor.current?.();
    }
    const curPath = [...path];
    const snapshotRoot = latestWorkspace.current.root;
    const card = locateBoard(snapshotRoot, curPath).board.cards.find(
      (c) => c.id === cardId,
    );
    if (
      !card ||
      !isMarkdownFile(card) ||
      card.meeting ||
      card.locked ||
      card.masked
    ) {
      return;
    }

    let md = overrideMarkdown;
    if (md === undefined) {
      if (card.blob) {
        try {
          md = (await decodeTextFile(card.blob)).text;
        } catch {
          md = "";
        }
      } else {
        md = "";
      }
    }

    const stem = splitFileName(card.title || "").stem.trim();
    const defaultTopic = tr("会议纪要");
    const unnamedLabel = tr("未命名");
    const topic =
      extractMeetingTopicFromMarkdown(md) ||
      (stem && stem !== unnamedLabel ? stem : "") ||
      defaultTopic;
    const attendees = extractMeetingAttendeesFromMarkdown(md);
    const contactsList = latestWorkspace.current.root.contacts || [];
    const attendeeIds: string[] = [];
    for (const att of attendees) {
      const matched = matchContact(contactsList, att);
      if (matched && !attendeeIds.includes(matched.id)) {
        attendeeIds.push(matched.id);
      }
    }

    const finalMd = md.trim() ? md : buildDefaultMeetingMarkdown(topic, attendees);
    const nextTitle = withFileExtension(card.title || `${topic}.md`, "md");
    const nextBlob =
      !md.trim() || !card.blob
        ? new Blob([finalMd], { type: "text/markdown" })
        : card.blob.type !== "text/markdown"
          ? card.blob.slice(0, card.blob.size, "text/markdown")
          : card.blob;

    const nowDate = new Date();
    const date = formatIsoDate(nowDate);
    const time = formatClockTime(nowDate);
    const scheduleItemId = `sch-${uid()}`;
    const meeting: MeetingMeta = {
      scheduleItemId,
      topic,
      attendees,
      ...(attendeeIds.length ? { attendeeIds } : {}),
      date,
      time,
    };
    const scheduleDetails = formatMeetingScheduleDetails(attendees);
    const scheduleItem: ScheduleItem = {
      id: scheduleItemId,
      date,
      time,
      title: topic,
      ...(scheduleDetails ? { details: scheduleDetails } : {}),
      tone: "normal",
      reminder: { enabled: false, advanceValue: 1, advanceUnit: "day" },
      meetingCardId: cardId,
    };

    meetingMarkdownCacheRef.current.set(cardId, finalMd);
    updateRoot((r) => {
      const { board: targetBoard, path: resolvedPath } = locateBoard(
        r,
        curPath,
      );
      const targetCard = targetBoard.cards.find((c) => c.id === cardId);
      if (
        !targetCard ||
        !isMarkdownFile(targetCard) ||
        targetCard.meeting ||
        targetCard.locked ||
        targetCard.masked
      ) {
        return r;
      }
      const upgradeToLarge =
        (!targetCard.displayMode || targetCard.displayMode === "medium") &&
        !targetCard.previewWidth &&
        !targetCard.previewHeight;
      const nextBoard: Board = {
        ...targetBoard,
        cards: targetBoard.cards.map((c) =>
          c.id === cardId
            ? {
                ...c,
                ...(upgradeToLarge
                  ? {
                      displayMode: "large" as const,
                      width: MEETING_DEFAULT_WIDTH,
                      height: MEETING_DEFAULT_HEIGHT,
                    }
                  : {}),
                title: nextTitle,
                mime: "text/markdown",
                blob: nextBlob,
                editableFile: true,
                markdownMode: c.markdownMode || "wysiwyg",
                meeting,
              }
            : c,
        ),
      };
      const curSchedule = normalizeScheduleState(
        r.schedule || {
          version: 1,
          month: date.slice(0, 7),
          selectedDate: date,
          items: [],
        },
      );
      const withBoard = replaceBoard(r, resolvedPath, () => nextBoard);
      return {
        ...withBoard,
        schedule: {
          ...curSchedule,
          items: [...curSchedule.items, scheduleItem],
        },
      };
    });

    if (editSession.current?.id === cardId) {
      editSession.current.converted = true;
      editSession.current.changed = true;
      editSession.current.hasContent = true;
    }
    notify(tr("已转为会议纪要"));
  };

  const convertMeetingToMarkdown = (cardId: string) => {
    if (editSession.current?.id === cardId) {
      flushActiveEditor.current?.();
    }
    const curPath = [...path];
    meetingMarkdownCacheRef.current.delete(cardId);
    let didConvert = false;

    updateRoot(
      (r) => {
        const { board: targetBoard, path: resolvedPath } = locateBoard(
          r,
          curPath,
        );
        const targetCard = targetBoard.cards.find((c) => c.id === cardId);
        if (
          !targetCard ||
          targetCard.kind !== "file" ||
          !targetCard.meeting ||
          targetCard.locked ||
          targetCard.masked
        ) {
          return r;
        }
        didConvert = true;
        const oldMeeting = targetCard.meeting;
        const nextBoard: Board = {
          ...targetBoard,
          cards: targetBoard.cards.map((c) => {
            if (c.id === cardId) {
              const { meeting: _removed, ...plainCard } = c;
              return plainCard;
            }
            if (c.meetingTodo?.meetingCardId === cardId) {
              const { meetingTodo: _detached, ...standalone } = c;
              return standalone;
            }
            return c;
          }),
        };
        let nextRoot = replaceBoard(r, resolvedPath, () => nextBoard);
        if (nextRoot.schedule?.items?.length) {
          const nextItems = nextRoot.schedule.items.filter(
            (it) =>
              !(
                (oldMeeting.scheduleItemId &&
                  it.id === oldMeeting.scheduleItemId) ||
                it.meetingCardId === cardId
              ),
          );
          if (nextItems.length !== nextRoot.schedule.items.length) {
            nextRoot = {
              ...nextRoot,
              schedule: { ...nextRoot.schedule, items: nextItems },
            };
          }
        }
        return nextRoot;
      },
      { preserveLayout: true },
    );

    if (!didConvert) return;
    if (editSession.current?.id === cardId) {
      editSession.current.converted = true;
      editSession.current.changed = true;
      editSession.current.hasContent = true;
    }
    notify(tr("已转为 Markdown 文档"));
  };

  return {
    deleteCachedMeetingMarkdown,
    syncAttachedTodosFromMarkdown,
    syncMeetingMarkdownFromTodo,
    updateMeetingMeta,
    generateMeetingTodos,
    generateMeetingTodosFromCard,
    toggleTodoTask,
    addMeetingMinutes,
    convertMarkdownToMeeting,
    convertMeetingToMarkdown,
  };
}
