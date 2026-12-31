import type { Board, Card } from "./boardModel";

function sameEntity(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (typeof Blob !== "undefined" && (a instanceof Blob || b instanceof Blob)) {
    return a === b;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!sameEntity(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!sameEntity(objA[key], objB[key])) return false;
  }
  return true;
}

function rebaseIdList<T extends { id: string }>(
  snapList: T[] | undefined,
  prevList: T[] | undefined,
  nextList: T[] | undefined,
  mergeNested?: (snapItem: T, prevItem: T, nextItem: T) => T,
): T[] | undefined {
  if (snapList === undefined && nextList === undefined) return undefined;
  const prevItems = prevList ?? [];
  const nextItems = nextList ?? [];
  if (sameEntity(prevItems, nextItems)) return snapList;

  const prevMap = new Map<string, T>();
  for (const item of prevItems) prevMap.set(item.id, item);
  const nextMap = new Map<string, T>();
  for (const item of nextItems) nextMap.set(item.id, item);

  const out: T[] = [];
  const seen = new Set<string>();
  let changed = false;

  for (const snapItem of snapList ?? []) {
    const prevItem = prevMap.get(snapItem.id);
    const nextItem = nextMap.get(snapItem.id);
    seen.add(snapItem.id);

    if (prevItem && !nextItem) {
      // Remote deleted this item: apply deletion only if the user's snapshot matches prevCurrent.
      if (sameEntity(snapItem, prevItem)) {
        changed = true;
        continue;
      }
      out.push(snapItem);
      continue;
    }

    if (prevItem && nextItem) {
      if (sameEntity(prevItem, nextItem)) {
        out.push(snapItem);
      } else if (sameEntity(snapItem, prevItem)) {
        out.push(nextItem);
        changed = true;
      } else if (mergeNested) {
        const merged = mergeNested(snapItem, prevItem, nextItem);
        out.push(merged);
        if (merged !== snapItem) changed = true;
      } else {
        out.push(snapItem);
      }
      continue;
    }

    out.push(snapItem);
  }

  for (const nextItem of nextItems) {
    if (!prevMap.has(nextItem.id) && !seen.has(nextItem.id)) {
      out.push(nextItem);
      changed = true;
    }
  }

  if (!changed && snapList !== undefined) return snapList;
  return out;
}

function rebaseCard(snapCard: Card, prevCard: Card, nextCard: Card): Card {
  if (
    snapCard.kind !== "canvas" ||
    prevCard.kind !== "canvas" ||
    nextCard.kind !== "canvas" ||
    !snapCard.canvas ||
    !prevCard.canvas ||
    !nextCard.canvas
  ) {
    return snapCard;
  }
  const rebasedCanvas = rebaseBoardSnapshot(
    snapCard.canvas,
    prevCard.canvas,
    nextCard.canvas,
  );
  if (rebasedCanvas === snapCard.canvas) return snapCard;
  return { ...snapCard, canvas: rebasedCanvas };
}

function rebaseSchedule(
  snapSchedule: Board["schedule"],
  prevSchedule: Board["schedule"],
  nextSchedule: Board["schedule"],
): Board["schedule"] {
  if (sameEntity(prevSchedule, nextSchedule)) return snapSchedule;
  if (!nextSchedule) {
    return sameEntity(snapSchedule, prevSchedule) ? undefined : snapSchedule;
  }
  if (!prevSchedule || !snapSchedule) {
    return snapSchedule ?? nextSchedule;
  }
  const rebasedItems = rebaseIdList(
    snapSchedule.items,
    prevSchedule.items,
    nextSchedule.items,
  );
  let next: NonNullable<Board["schedule"]> =
    rebasedItems === snapSchedule.items
      ? snapSchedule
      : { ...snapSchedule, items: rebasedItems ?? [] };

  const scalarKeys: Array<keyof Omit<NonNullable<Board["schedule"]>, "items">> = [
    "version",
    "month",
    "selectedDate",
    "baseDate",
    "reminderRules",
  ];
  for (const key of scalarKeys) {
    const prevVal = prevSchedule[key];
    const nextVal = nextSchedule[key];
    const snapVal = snapSchedule[key];
    if (!sameEntity(prevVal, nextVal) && sameEntity(snapVal, prevVal)) {
      next = { ...next, [key]: nextVal } as NonNullable<Board["schedule"]>;
    }
  }
  return next;
}

export function rebaseBoardSnapshot(
  snapshot: Board,
  prevCurrent: Board,
  nextCurrent: Board,
): Board {
  if (prevCurrent === nextCurrent) return snapshot;

  let nextBoard: Board = snapshot;
  const rebasedCards = rebaseIdList(
    snapshot.cards,
    prevCurrent.cards,
    nextCurrent.cards,
    rebaseCard,
  );
  if (rebasedCards !== snapshot.cards) {
    nextBoard = { ...nextBoard, cards: rebasedCards ?? [] };
  }

  const rebasedGroups = rebaseIdList(
    snapshot.groups,
    prevCurrent.groups,
    nextCurrent.groups,
  );
  if (rebasedGroups !== snapshot.groups) {
    nextBoard = { ...nextBoard, groups: rebasedGroups ?? [] };
  }

  const rebasedConnections = rebaseIdList(
    snapshot.connections,
    prevCurrent.connections,
    nextCurrent.connections,
  );
  if (rebasedConnections !== snapshot.connections) {
    nextBoard = { ...nextBoard, connections: rebasedConnections };
  }

  const rebasedStrokes = rebaseIdList(
    snapshot.strokes,
    prevCurrent.strokes,
    nextCurrent.strokes,
  );
  if (rebasedStrokes !== snapshot.strokes) {
    nextBoard = { ...nextBoard, strokes: rebasedStrokes };
  }

  const rebasedContacts = rebaseIdList(
    snapshot.contacts,
    prevCurrent.contacts,
    nextCurrent.contacts,
  );
  if (rebasedContacts !== snapshot.contacts) {
    nextBoard = { ...nextBoard, contacts: rebasedContacts };
  }

  const rebasedSchedule = rebaseSchedule(
    snapshot.schedule,
    prevCurrent.schedule,
    nextCurrent.schedule,
  );
  if (rebasedSchedule !== snapshot.schedule) {
    nextBoard = { ...nextBoard, schedule: rebasedSchedule };
  }

  return nextBoard;
}
