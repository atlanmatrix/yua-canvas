import { migrateGroups } from "./canvasHierarchy";
import { pruneConnections } from "../features/canvas/connections";
import type { Envelope } from "./encryptionSchema";
import type { CardStroke } from "../features/canvas/presentation";
import {
  isCalendarKind,
  mergeScheduleStates,
  normalizeScheduleState,
  parseScheduleState,
  type ScheduleState,
} from "../features/schedule/scheduleData";
import {
  isValidCardKind,
  type Board,
  type Card,
  type PinColor,
} from "./boardModel";

export function legacyTextFilename(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "未命名.txt";
  return /\.txt$/i.test(trimmed) ? trimmed : `${trimmed}.txt`;
}

export function convertLegacyTextCard(
  c: Record<string, unknown>,
  blob?: Blob,
): Card {
  if (c.locked === true) {
    return {
      id: String(c.id),
      kind: "file",
      title: String(c.title || "已锁定组件"),
      text: "",
      x: Number(c.x),
      y: Number(c.y),
      ...(typeof c.width === "number" ? { width: c.width } : {}),
      ...(typeof c.height === "number" ? { height: c.height } : {}),
      color:
        typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color)
          ? c.color
          : "#fffdf5",
      ...(typeof c.group === "string" ? { group: c.group } : {}),
      ...(c.displayMode !== undefined
        ? { displayMode: c.displayMode as Card["displayMode"] }
        : {}),
      ...(c.customSize !== undefined
        ? { customSize: c.customSize as Card["customSize"] }
        : {}),
      ...(typeof c.previewWidth === "number"
        ? { previewWidth: c.previewWidth }
        : {}),
      ...(typeof c.previewHeight === "number"
        ? { previewHeight: c.previewHeight }
        : {}),
      ...(c.masked !== undefined ? { masked: c.masked as boolean } : {}),
      lock: c.lock as Envelope,
      locked: true,
      blob: blob ?? (c.blob as Blob | undefined),
    };
  }
  const preserveExplicitSize =
    c.displayMode === undefined &&
    typeof c.width === "number" &&
    typeof c.height === "number";
  const next: Card = {
    id: String(c.id),
    kind: "file",
    title: legacyTextFilename(String(c.title || "")),
    text: "",
    x: Number(c.x),
    y: Number(c.y),
    color:
      typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color)
        ? c.color
        : "#fffdf5",
    mime: "text/plain",
    blob: new Blob([String(c.text || "")], { type: "text/plain" }),
    editableFile: true,
    ...(!String(c.title || "").trim() ? { autoTitle: true } : {}),
    ...(typeof c.width === "number" ? { width: c.width } : {}),
    ...(typeof c.height === "number" ? { height: c.height } : {}),
    ...(preserveExplicitSize
      ? {
          displayMode: "custom" as const,
          customSize: {
            width: c.width as number,
            height: c.height as number,
          },
        }
      : {
          ...(c.displayMode !== undefined
            ? { displayMode: c.displayMode as Card["displayMode"] }
            : {}),
          ...(c.customSize !== undefined
            ? { customSize: c.customSize as Card["customSize"] }
            : {}),
        }),
    ...(typeof c.previewWidth === "number"
      ? { previewWidth: c.previewWidth }
      : {}),
    ...(typeof c.previewHeight === "number"
      ? { previewHeight: c.previewHeight }
      : {}),
    ...(c.masked !== undefined ? { masked: c.masked as boolean } : {}),
    ...(c.remark !== undefined ? { remark: c.remark as string } : {}),
    ...(c.pin !== undefined ? { pin: c.pin as string } : {}),
    ...(c.pinColor !== undefined
      ? { pinColor: c.pinColor as PinColor }
      : {}),
    ...(typeof c.group === "string" ? { group: c.group } : {}),
    ...(c.strokes !== undefined ? { strokes: c.strokes as CardStroke[] } : {}),
    ...(c.strokesHidden !== undefined
      ? { strokesHidden: c.strokesHidden as boolean }
      : {}),
    ...(typeof c.createdAt === "number" ? { createdAt: c.createdAt } : {}),
    ...(typeof c.updatedAt === "number" ? { updatedAt: c.updatedAt } : {}),
    ...(c.textMode === "wrap" || c.textMode === "scroll"
      ? { textMode: c.textMode }
      : {}),
    ...(c.markdownMode === "source" || c.markdownMode === "wysiwyg"
      ? { markdownMode: c.markdownMode }
      : {}),
    ...(c.inheritedLock !== undefined
      ? { inheritedLock: c.inheritedLock as Envelope }
      : {}),
  };
  return next;
}

export function hasLegacyText(board: Board): boolean {
  return board.cards.some(
    (c) =>
      (c.kind as string) === "text" ||
      (c.canvas && hasLegacyText(c.canvas)),
  );
}

export function migrateLegacyText(board: Board): Board {
  if (!hasLegacyText(board)) return board;
  let changed = false;
  const cards = board.cards.map((card) => {
    if ((card.kind as string) === "text") {
      changed = true;
      return convertLegacyTextCard(card as unknown as Record<string, unknown>);
    }
    if (card.canvas) {
      const nextCanvas = migrateLegacyText(card.canvas);
      if (nextCanvas !== card.canvas) {
        changed = true;
        return { ...card, canvas: nextCanvas };
      }
    }
    return card;
  });
  return changed ? { ...board, cards } : board;
}

export function hasLegacySchedule(board: Board): boolean {
  return board.cards.some(
    (c) =>
      isCalendarKind(c.kind) ||
      (c.canvas &&
        (c.canvas.schedule !== undefined || hasLegacySchedule(c.canvas))),
  );
}

export function migrateLegacySchedule(
  board: Board,
  now = new Date(),
): Board {
  if (!hasLegacySchedule(board)) return board;
  const collected: ScheduleState[] = [];
  if (board.schedule) {
    collected.push(normalizeScheduleState(board.schedule, now));
  }
  const stripBoard = (b: Board, isRoot: boolean): Board => {
    if (!isRoot && b.schedule) {
      collected.push(normalizeScheduleState(b.schedule, now));
    }
    const cards: Card[] = [];
    for (const card of b.cards) {
      if (isCalendarKind(card.kind)) {
        if (!card.locked) {
          collected.push(parseScheduleState(card.text, now));
        }
        continue;
      }
      if (card.canvas) {
        const nextCanvas = stripBoard(card.canvas, false);
        cards.push(
          nextCanvas === card.canvas ? card : { ...card, canvas: nextCanvas },
        );
      } else {
        cards.push(card);
      }
    }
    const next: Board = {
      ...b,
      cards,
    };
    if (!isRoot) delete next.schedule;
    return pruneConnections(next);
  };
  const stripped = stripBoard(board, true);
  const merged = mergeScheduleStates(collected, now);
  if (merged) stripped.schedule = merged;
  else delete stripped.schedule;
  return stripped;
}

export function hasInvalidCardKinds(board: Board): boolean {
  return board.cards.some(
    (c) =>
      !c ||
      !isValidCardKind(c.kind) ||
      (c.canvas ? hasInvalidCardKinds(c.canvas) : false),
  );
}

export function pruneInvalidCardKinds(board: Board): Board {
  if (!hasInvalidCardKinds(board)) return board;
  const removedIds = new Set<string>();
  let changed = false;
  const cards: Card[] = [];
  for (const card of board.cards) {
    if (!card || !isValidCardKind(card.kind)) {
      changed = true;
      if (card && typeof card.id === "string") removedIds.add(card.id);
      continue;
    }
    if (card.canvas) {
      const nextCanvas = pruneInvalidCardKinds(card.canvas);
      if (nextCanvas !== card.canvas) {
        changed = true;
        cards.push({ ...card, canvas: nextCanvas });
        continue;
      }
    }
    cards.push(card);
  }
  if (!changed) return board;
  const groups = removedIds.size
    ? board.groups.map((g) =>
        g.activeCard && removedIds.has(g.activeCard)
          ? { ...g, activeCard: undefined }
          : g,
      )
    : board.groups;
  return pruneConnections({
    ...board,
    cards,
    groups,
  });
}

export function migrateBoard(board: Board): Board {
  return migrateGroups(
    pruneInvalidCardKinds(migrateLegacySchedule(migrateLegacyText(board))),
  );
}

export function needsBoardMigration(board: Board): boolean {
  return (
    !!board.groups.length ||
    hasLegacySchedule(board) ||
    hasLegacyText(board) ||
    hasInvalidCardKinds(board) ||
    board.cards.some((c) => c.canvas && needsBoardMigration(c.canvas))
  );
}
