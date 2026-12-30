import type { Board, BoardSyncMeta, Card } from "../../data";

import { LOCAL_STORE_KEYS, readLocalString, writeLocalString } from "../../data/localStore";
const SYNC_CLIENT_ID_KEY = LOCAL_STORE_KEYS.syncClientId;
const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TOMBSTONE_MAX_COUNT = 2000;
const IGNORED_KEYS = new Set(["updatedAt", "sync"]);

export function getSyncClientId(): string {
  try {
    const existing = readLocalString(SYNC_CLIENT_ID_KEY);
    if (existing) return existing;
    const generated = crypto.randomUUID();
    writeLocalString(SYNC_CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return "local-client";
  }
}

export function semanticValueEqual(
  a: unknown,
  b: unknown,
  ignoreKeys: ReadonlySet<string> = IGNORED_KEYS,
): boolean {
  if (Object.is(a, b)) return true;
  if (typeof Blob !== "undefined" && (a instanceof Blob || b instanceof Blob)) {
    return a === b;
  }
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++) {
      if (!semanticValueEqual(a[i], b[i], ignoreKeys)) return false;
    }
    return true;
  }
  if (typeof a === "object" && typeof b === "object") {
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA).filter(
      (k) => !ignoreKeys.has(k) && recA[k] !== undefined,
    );
    const keysB = Object.keys(recB).filter(
      (k) => !ignoreKeys.has(k) && recB[k] !== undefined,
    );
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(recB, k)) return false;
      if (!semanticValueEqual(recA[k], recB[k], ignoreKeys)) return false;
    }
    return true;
  }
  return false;
}

function cardWrapperEqual(a: Card, b: Card): boolean {
  const ignore = new Set(["updatedAt", "sync", "canvas"]);
  return semanticValueEqual(a, b, ignore);
}

function collectDeletedIds<T extends { id: string }>(
  prevList: readonly T[] | undefined,
  nextList: readonly T[] | undefined,
  prefix: string,
  tombstones: Record<string, number>,
  now: number,
): boolean {
  const nextIds = new Set((nextList || []).map((item) => item.id));
  let mutated = false;
  for (const prev of prevList || []) {
    if (!nextIds.has(prev.id)) {
      tombstones[`${prefix}:${prev.id}`] = now;
      mutated = true;
    }
  }
  for (const id of nextIds) {
    const key = `${prefix}:${id}`;
    if (Object.prototype.hasOwnProperty.call(tombstones, key)) {
      delete tombstones[key];
      mutated = true;
    }
  }
  return mutated;
}

function normalizeTombstones(
  tombstones: Record<string, number>,
  now: number,
): Record<string, number> | undefined {
  const cutoff = now - TOMBSTONE_MAX_AGE_MS;
  const fresh = Object.entries(tombstones)
    .filter(([, ts]) => Number.isFinite(ts) && ts >= cutoff)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOMBSTONE_MAX_COUNT)
    .sort(([a], [b]) => a.localeCompare(b));
  if (!fresh.length) return undefined;
  return Object.fromEntries(fresh);
}

/**
 * Diff `previous -> next` and stamp `updatedAt` only on semantically changed entities,
 * recording deletions in `sync.tombstones` for reliable 3-way merge.
 */
export function stampBoardChanges(
  previous: Board | undefined,
  next: Board,
  now = Date.now(),
  clientId = getSyncClientId(),
): Board {
  if (!previous) return next;
  let boardChanged = false;
  for (const prop of [
    "parentCreated",
    "strokesHidden",
    "lockProfile",
    "protection",
    "view",
    "activePath",
  ] as const) {
    if (!semanticValueEqual(previous[prop], next[prop])) {
      boardChanged = true;
      break;
    }
  }

  const prevCards = new Map(previous.cards.map((c) => [c.id, c]));
  let cardsChanged = false;
  const nextCards = next.cards.map((card) => {
    const prev = prevCards.get(card.id);
    if (card.locked) {
      if (!prev || !semanticValueEqual(prev, card)) boardChanged = true;
      return card;
    }
    let updatedCard = card;
    if (card.kind === "canvas" && card.canvas) {
      const nextCanvas = stampBoardChanges(prev?.canvas, card.canvas, now, clientId);
      if (nextCanvas !== card.canvas) {
        updatedCard = { ...updatedCard, canvas: nextCanvas };
        cardsChanged = true;
        boardChanged = true;
      }
    }
    const wrapperChanged =
      !prev || !cardWrapperEqual(prev, updatedCard);
    if (wrapperChanged) {
      cardsChanged = true;
      boardChanged = true;
      if (updatedCard.updatedAt !== now) {
        updatedCard = { ...updatedCard, updatedAt: now };
      }
    }
    return updatedCard;
  });

  const prevGroups = new Map(previous.groups.map((g) => [g.id, g]));
  let groupsChanged = false;
  const nextGroups = next.groups.map((group) => {
    const prev = prevGroups.get(group.id);
    if (!prev || !semanticValueEqual(prev, group)) {
      groupsChanged = true;
      boardChanged = true;
      return group.updatedAt === now ? group : { ...group, updatedAt: now };
    }
    return group;
  });

  const prevConns = new Map((previous.connections || []).map((c) => [c.id, c]));
  let connsChanged = false;
  const nextConns = next.connections?.map((conn) => {
    const prev = prevConns.get(conn.id);
    if (!prev || !semanticValueEqual(prev, conn)) {
      connsChanged = true;
      boardChanged = true;
      return conn.updatedAt === now ? conn : { ...conn, updatedAt: now };
    }
    return conn;
  });

  let nextSchedule = next.schedule;
  if (next.schedule) {
    const prevItems = new Map(
      (previous.schedule?.items || []).map((it) => [it.id, it]),
    );
    let schedChanged = false;
    const stampedItems = next.schedule.items.map((item) => {
      const prev = prevItems.get(item.id);
      if (!prev || !semanticValueEqual(prev, item)) {
        schedChanged = true;
        boardChanged = true;
        return item.updatedAt === now ? item : { ...item, updatedAt: now };
      }
      return item;
    });
    if (schedChanged) {
      nextSchedule = { ...next.schedule, items: stampedItems };
    }
  } else if (previous.schedule) {
    boardChanged = true;
  }

  if (!semanticValueEqual(previous.strokes, next.strokes)) {
    boardChanged = true;
  }

  const tombstones: Record<string, number> = {
    ...(next.sync?.tombstones || previous.sync?.tombstones || {}),
  };
  let tombsChanged = false;
  if (collectDeletedIds(previous.cards, nextCards, "card", tombstones, now)) {
    tombsChanged = true;
    boardChanged = true;
  }
  if (collectDeletedIds(previous.groups, nextGroups, "group", tombstones, now)) {
    tombsChanged = true;
    boardChanged = true;
  }
  if (
    collectDeletedIds(
      previous.connections,
      nextConns,
      "connection",
      tombstones,
      now,
    )
  ) {
    tombsChanged = true;
    boardChanged = true;
  }
  if (
    collectDeletedIds(previous.strokes, next.strokes, "stroke", tombstones, now)
  ) {
    tombsChanged = true;
    boardChanged = true;
  }
  if (
    collectDeletedIds(
      previous.schedule?.items,
      nextSchedule?.items,
      "schedule",
      tombstones,
      now,
    )
  ) {
    tombsChanged = true;
    boardChanged = true;
  }

  if (!boardChanged && !tombsChanged) return next;
  const cleanedTombstones = normalizeTombstones(tombstones, now);
  const sync: BoardSyncMeta = {
    schema: 2,
    clientId,
    updatedAt: now,
    ...(cleanedTombstones ? { tombstones: cleanedTombstones } : {}),
  };
  return {
    ...next,
    ...(cardsChanged ? { cards: nextCards } : {}),
    ...(groupsChanged ? { groups: nextGroups } : {}),
    ...(connsChanged && nextConns ? { connections: nextConns } : {}),
    ...(nextSchedule !== next.schedule ? { schedule: nextSchedule } : {}),
    sync,
  };
}
