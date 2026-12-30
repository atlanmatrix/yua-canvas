import { parseFlowchart } from "./flowchartData";
import { parseMindMap } from "./mindMapData";
import { locateBoard, migrateGroups } from "./canvasHierarchy";
import { sealBoard, protectedNavigation, hasProtected } from "./encryption";
import { protectPreviewCaches } from "./previewDisk";
import {
  validEnvelope,
  validLockProfile,
  type Envelope,
  type LockProfile,
} from "./encryptionSchema";
import {
  validPresentation,
  validStrokes,
  validCardStrokes,
  validImageAnchors,
  type DisplayMode,
  type TextStyle,
  type TextRun,
  type Stroke,
  type CardStroke,
  type ImageAnchor,
} from "./presentation";
export type { ImageAnchor };
import { pruneConnections, validEndpoint, type Connection } from "./connections";
import { cardRect } from "./geometry";
import { isApplicationKind, validApplicationText } from "./appAssociations";
import { TOOL_KINDS, isToolKind, validToolText, type ToolKind } from "./tools";
import {
  normalizeContacts,
  validContacts,
  type ContactEntry,
} from "./contactsData";
import {
  validMeetingMeta,
  validMeetingTodoLink,
  type MeetingMeta,
  type MeetingTodoLink,
} from "./meetingMinutes";
import {
  isCalendarKind,
  mergeScheduleStates,
  normalizeScheduleState,
  parseScheduleState,
  validMatterText,
  validScheduleState,
  validScheduleText,
  type ScheduleState,
} from "./scheduleData";
export type PinColor = "info" | "warn" | "danger" | "normal";
export type GalleryImage = {
  id: string;
  title: string;
  mime?: string;
  blob: Blob;
  width?: number;
  height?: number;
  createdAt?: number;
};
export type Card = {
  inheritedLock?: Envelope;
  lock?: Envelope;
  locked?: boolean;
  id: string;
  pin?: string;
  pinColor?: PinColor;
  kind:
    | "image"
    | "gallery"
    | "file"
    | "todo"
    | "canvas"
    | "mindmap"
    | "mermaid"
    | "flowchart"
    | "vscode"
    | "iterm2"
    | "matter"
    | ToolKind;
  title: string;
  text: string;
  x: number;
  y: number;
  color: string;
  width?: number;
  height?: number;
  displayMode?: DisplayMode;
  customSize?: { width: number; height: number; base?: "large" };
  previewWidth?: number;
  previewHeight?: number;
  contentAspectRatio?: number;
  masked?: boolean;
  remark?: string;
  textStyle?: TextStyle;
  textRuns?: TextRun[];
  textMode?: "wrap" | "scroll";
  markdownMode?: "source" | "wysiwyg";
  linkDisabled?: boolean;
  textAutoHeight?: boolean;
  blob?: Blob;
  mime?: string;
  group?: string;
  tasks?: Task[];
  gallery?: GalleryImage[];
  galleryViewMode?: "stack" | "icon";
  canvas?: Board;
  pdfPage?: number;
  slidePage?: number;
  editableFile?: boolean;
  autoTitle?: boolean;
  strokes?: CardStroke[];
  strokesHidden?: boolean;
  anchors?: ImageAnchor[];
  meeting?: MeetingMeta;
  meetingTodo?: MeetingTodoLink;
  createdAt?: number;
  updatedAt?: number;
};
export const VALID_CARD_KINDS: readonly Card["kind"][] = [
  "image",
  "gallery",
  "file",
  "todo",
  "canvas",
  "mindmap",
  "mermaid",
  "flowchart",
  "vscode",
  "iterm2",
  "matter",
  ...TOOL_KINDS,
];
const VALID_CARD_KIND_SET = new Set<string>(VALID_CARD_KINDS);
export function isValidCardKind(kind: unknown): kind is Card["kind"] {
  return typeof kind === "string" && VALID_CARD_KIND_SET.has(kind);
}
export type Task = { id: string; text: string; done: boolean };
export type Rect = { x: number; y: number; width: number; height: number };
export type Group = {
  id: string;
  pin?: string;
  pinColor?: PinColor;
  name: string;
  color?: string;
  bounds?: Rect;
  parent?: string;
  displayMode?: "flat" | "list";
  activeCard?: string;
  masked?: boolean;
  remark?: string;
  updatedAt?: number;
};
export function groupBounds(cards: Card[], frames: Rect[] = []): Rect {
  const rects = [...cards.map(cardRect), ...frames];
  if (!rects.length) return { x: 0, y: 0, width: 300, height: 300 };
  const x = Math.min(...rects.map((r) => r.x)) - 20,
    y = Math.min(...rects.map((r) => r.y)) - 45;
  return {
    x,
    y,
    width: Math.max(160, Math.max(...rects.map((r) => r.x + r.width)) + 20 - x),
    height: Math.max(
      120,
      Math.max(...rects.map((r) => r.y + r.height)) + 20 - y,
    ),
  };
}
// Strictly larger enclosing frames keep parent links acyclic, including equal frames.
export function attachParents(groups: Group[]): Group[] {
  return groups.map((group) => {
    const b = group.bounds;
    const parent = b
      ? groups
          .filter((g) => {
            const p = g.bounds;
            return (
              g.id !== group.id &&
              p &&
              p.width * p.height > b.width * b.height &&
              b.x >= p.x &&
              b.y >= p.y &&
              b.x + b.width <= p.x + p.width &&
              b.y + b.height <= p.y + p.height
            );
          })
          .sort(
            (a, b) =>
              a.bounds!.width * a.bounds!.height -
                b.bounds!.width * b.bounds!.height ||
              Number(b.id === group.parent) - Number(a.id === group.parent) ||
              a.id.localeCompare(b.id),
          )[0]?.id
      : undefined;
    return { ...group, parent };
  });
}
export function groupTreeIds(groups: Group[], root: string): Set<string> {
  const ids = new Set([root]);
  for (let changed = true; changed;) {
    changed = false;
    for (const g of groups)
      if (g.parent && ids.has(g.parent) && !ids.has(g.id)) {
        ids.add(g.id);
        changed = true;
      }
  }
  return ids;
}
export function groupDepth(groups: Group[], id: string): number {
  const seen = new Set<string>();
  let group = groups.find((g) => g.id === id);
  while (group?.parent && !seen.has(group.parent)) {
    seen.add(group.parent);
    group = groups.find((g) => g.id === group!.parent);
  }
  return seen.size;
}
// A card belongs to the smallest frame that fully contains its bounds.
export function containingGroup(
  card: Pick<Card, "x" | "y" | "width" | "height"> &
    Partial<
      Pick<Card, "kind" | "displayMode" | "previewWidth" | "previewHeight">
    >,
  groups: Group[],
): string | undefined {
  return groups
    .filter(
      (g) =>
        g.bounds &&
        card.x >= g.bounds.x &&
        card.y >= g.bounds.y &&
        card.x + cardRect(card).width <= g.bounds.x + g.bounds.width &&
        card.y + cardRect(card).height <= g.bounds.y + g.bounds.height,
    )
    .sort(
      (a, b) =>
        a.bounds!.width * a.bounds!.height - b.bounds!.width * b.bounds!.height,
    )[0]?.id;
}
export type View = { x: number; y: number; z: number };
export type Navigation = { path: string[]; views: Record<string, View> };
export type BoardSyncMeta = {
  schema: 2;
  clientId?: string;
  updatedAt?: number;
  tombstones?: Record<string, number>;
};
export type Board = {
  protection?: Envelope;
  lockProfile?: LockProfile;
  version: 1;
  parentCreated?: boolean;
  id?: string;
  schedule?: ScheduleState;
  contacts?: ContactEntry[];
  cards: Card[];
  groups: Group[];
  strokes?: Stroke[];
  strokesHidden?: boolean;
  connections?: Connection[];
  view?: View;
  activePath?: string[];
  sync?: BoardSyncMeta;
};
export const emptyBoard: Board = { version: 1, cards: [], groups: [] };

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

function migrateBoard(board: Board): Board {
  return migrateGroups(
    pruneInvalidCardKinds(migrateLegacySchedule(migrateLegacyText(board))),
  );
}

export type LocalBoardMeta = {
  localVersion: number;
  updatedAt: number;
  lastWriterTabId?: string;
};

export type ServerSyncState = {
  serverId: string;
  owner: string;
  revision: number;
  fingerprint: string;
  manifestHash?: string;
  syncedAt?: string;
  baseBoard?: Board;
  baseManifest?: Record<string, unknown>;
  lastError?: string;
};

export type CachedSyncObject = {
  hash: string;
  entityType: string;
  payload: string;
  updatedAt: number;
};

export type RecoveryEntry = {
  id: string;
  createdAt: number;
  reason: string;
  serverId?: string;
  board: Board;
};

export type RecoverySummary = {
  id: string;
  createdAt: number;
  reason: string;
  serverId?: string;
  cardCount: number;
};

const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("yua-canvas", 2);
  request.onupgradeneeded = () => {
    const db = request.result;
    for (const store of [
      "boards",
      "sync_state",
      "sync_objects",
      "recovery_history",
    ]) {
      if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
    }
  };
  request.onsuccess = () => {
    const db = request.result;
    db.onversionchange = () => db.close();
    resolve(db);
  };
  request.onerror = () => reject(request.error);
});

async function runBoardMigrations(
  db: IDBDatabase,
  initial: Board | undefined,
): Promise<Board | undefined> {
  const needsMigration = (b: Board): boolean =>
    !!b.groups.length ||
    hasLegacySchedule(b) ||
    hasLegacyText(b) ||
    hasInvalidCardKinds(b) ||
    b.cards.some((c) => c.canvas && needsMigration(c.canvas));
  let result = initial;
  if (result && needsMigration(result))
    result = await new Promise<Board | undefined>((resolve, reject) => {
      // Re-read under the write lock so another tab's newer save cannot be overwritten.
      const tx = db.transaction("boards", "readwrite");
      const store = tx.objectStore("boards");
      const r = store.get("main");
      let board: Board | undefined;
      r.onsuccess = () => {
        try {
          if (!r.result) return;
          board = migrateBoard(r.result);
          if (board === r.result) return;
          store.put(board, "main");
          const nav = store.get("navigation");
          nav.onsuccess = () => {
            if (Array.isArray(nav.result?.path)) {
              store.put(
                {
                  ...nav.result,
                  path: locateBoard(board!, nav.result.path).path,
                },
                "navigation",
              );
            }
          };
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
      tx.oncomplete = () => resolve(board);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  if (result && (result.lockProfile || hasProtected(result)))
    await protectPreviewCaches();
  return result;
}

export async function readBoard(): Promise<Board | undefined> {
  const db = await database;
  const result = await new Promise<Board | undefined>((resolve, reject) => {
    const request = db.transaction("boards").objectStore("boards").get("main");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return runBoardMigrations(db, result);
}

export async function readBoardWithMeta(): Promise<{
  board: Board | undefined;
  meta: LocalBoardMeta;
}> {
  const db = await database;
  const raw = await new Promise<{
    board: Board | undefined;
    meta: LocalBoardMeta;
  }>((resolve, reject) => {
    const tx = db.transaction("boards");
    const store = tx.objectStore("boards");
    const boardReq = store.get("main");
    const metaReq = store.get("main_meta");
    let loaded = 0;
    const done = () => {
      if (++loaded < 2) return;
      const m = metaReq.result as LocalBoardMeta | undefined;
      resolve({
        board: boardReq.result as Board | undefined,
        meta:
          m && typeof m.localVersion === "number"
            ? m
            : { localVersion: 0, updatedAt: 0 },
      });
    };
    boardReq.onsuccess = done;
    metaReq.onsuccess = done;
    boardReq.onerror = metaReq.onerror = () =>
      reject(boardReq.error || metaReq.error);
  });
  const migrated = await runBoardMigrations(db, raw.board);
  return { board: migrated, meta: raw.meta };
}

export async function readView(): Promise<View | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db.transaction("boards").objectStore("boards").get("view");
    request.onsuccess = () => {
      const view = request.result;
      resolve(
        validView(view)
          ? { x: view.x, y: view.y, z: view.z }
          : undefined,
      );
    };
    request.onerror = () => reject(request.error);
  });
}

export async function writeBoardAtomic(params: {
  board: Board;
  view?: View;
  navigation?: Navigation;
  expectedLocalVersion?: number;
  tabId?: string;
  force?: boolean;
}): Promise<
  | { ok: true; localVersion: number; board: Board }
  | { ok: false; currentBoard: Board | undefined; currentMeta: LocalBoardMeta }
> {
  const sealed = await sealBoard(params.board);
  const navInfo = protectedNavigation(sealed, params.view, params.navigation);
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    const store = tx.objectStore("boards");
    const metaReq = store.get("main_meta");
    let result:
      | { ok: true; localVersion: number; board: Board }
      | {
          ok: false;
          currentBoard: Board | undefined;
          currentMeta: LocalBoardMeta;
        }
      | undefined;
    metaReq.onsuccess = () => {
      try {
        const rawMeta = metaReq.result as LocalBoardMeta | undefined;
        const currentMeta: LocalBoardMeta =
          rawMeta && typeof rawMeta.localVersion === "number"
            ? rawMeta
            : { localVersion: 0, updatedAt: 0 };
        if (
          !params.force &&
          params.expectedLocalVersion !== undefined &&
          currentMeta.localVersion !== params.expectedLocalVersion
        ) {
          const boardReq = store.get("main");
          boardReq.onsuccess = () => {
            try {
              const currentBoard = boardReq.result as Board | undefined;
              result = {
                ok: false,
                currentBoard: currentBoard
                  ? migrateBoard(currentBoard)
                  : undefined,
                currentMeta,
              };
            } catch (err) {
              tx.abort();
              reject(err);
            }
          };
          boardReq.onerror = () => {
            tx.abort();
            reject(boardReq.error);
          };
          return;
        }
        const nextVersion = currentMeta.localVersion + 1;
        const nextMeta: LocalBoardMeta = {
          localVersion: nextVersion,
          updatedAt: Date.now(),
          ...(params.tabId ? { lastWriterTabId: params.tabId } : {}),
        };
        store.put(sealed, "main");
        store.put(nextMeta, "main_meta");
        if (navInfo.view) store.put(navInfo.view, "view");
        if (navInfo.navigation) store.put(navInfo.navigation, "navigation");
        result = { ok: true, localVersion: nextVersion, board: sealed };
      } catch (err) {
        tx.abort();
        reject(err);
      }
    };
    metaReq.onerror = () => {
      tx.abort();
      reject(metaReq.error);
    };
    tx.oncomplete = () => resolve(result!);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => {
      if (result) resolve(result);
      else reject(tx.error);
    };
  });
}

export async function saveViewState(
  board: Board,
  view?: View,
  navigation?: Navigation,
) {
  const navInfo = protectedNavigation(board, view, navigation);
  if (!navInfo.view && !navInfo.navigation) return;
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    const store = tx.objectStore("boards");
    if (navInfo.view) store.put(navInfo.view, "view");
    if (navInfo.navigation) store.put(navInfo.navigation, "navigation");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

let saveRevision = 0;
export async function saveBoard(
  board: Board,
  view?: View,
  navigation?: Navigation,
) {
  const revision = ++saveRevision;
  const sealed = await sealBoard(board);
  if (revision !== saveRevision) return;
  await writeBoardAtomic({ board: sealed, view, navigation, force: true });
}
export const MIN_CANVAS_ZOOM = 0.1, MAX_CANVAS_ZOOM = 4;
export function validView(view: any): view is View {
  return (
    !!view &&
    [view.x, view.y, view.z].every(Number.isFinite) &&
    Math.abs(view.x) <= 1e9 &&
    Math.abs(view.y) <= 1e9 &&
    view.z >= MIN_CANVAS_ZOOM &&
    view.z <= MAX_CANVAS_ZOOM
  );
}
export async function readNavigation(): Promise<Navigation | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const r = db.transaction("boards").objectStore("boards").get("navigation");
    r.onsuccess = () => {
      const n = r.result;
      if (
        !n ||
        !Array.isArray(n.path) ||
        !n.path.every((id: unknown) => typeof id === "string") ||
        !n.views ||
        typeof n.views !== "object"
      )
        return resolve(undefined);
      const views: Record<string, View> = Object.create(null);
      for (const [key, view] of Object.entries(n.views))
        if (validView(view)) views[key] = { x: view.x, y: view.y, z: view.z };
      resolve({ path: n.path, views });
    };
    r.onerror = () => reject(r.error);
  });
}
async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
export async function serializeBoard(board: Board): Promise<object> {
  board = await sealBoard(board);
  return {
    ...board,
    cards: await Promise.all(
      board.cards.map(async (card) => ({
        ...card,
        blobType: card.blob?.type,
        blobName: card.blob instanceof File ? card.blob.name : undefined,
        blobLastModified:
          card.blob instanceof File ? card.blob.lastModified : undefined,
        canvas:
          card.kind === "canvas" && card.canvas
            ? await serializeBoard(card.canvas)
            : undefined,
        gallery:
          card.kind === "gallery" && card.gallery
            ? await Promise.all(
                card.gallery.map(async (item) => ({
                  id: item.id,
                  title: item.title,
                  mime: item.mime,
                  ...(item.width !== undefined ? { width: item.width } : {}),
                  ...(item.height !== undefined ? { height: item.height } : {}),
                  ...(item.createdAt !== undefined
                    ? { createdAt: item.createdAt }
                    : {}),
                  blobType: item.blob.type,
                  blobName:
                    item.blob instanceof File ? item.blob.name : undefined,
                  blobLastModified:
                    item.blob instanceof File
                      ? item.blob.lastModified
                      : undefined,
                  blob: await blobToDataUrl(item.blob),
                })),
              )
            : undefined,
        blob: card.blob ? await blobToDataUrl(card.blob) : undefined,
      })),
    ),
  };
}
export async function exportBoard(board: Board) {
  return JSON.stringify(await serializeBoard(board), null, 2);
}
export async function importBoard(
  raw: string,
  attachment?: (path: string, mime: string) => Blob | undefined,
  depth = 0,
  boardIds = new Set<string>(),
): Promise<Board> {
  if (depth > 128) throw Error("画布嵌套过深");
  const data = JSON.parse(raw);
  if (data.lockProfile !== undefined && !validLockProfile(data.lockProfile))
    throw Error("加密主密码配置无效");
  if (
    data.version !== 1 ||
    !Array.isArray(data.cards) ||
    !Array.isArray(data.groups)
  )
    throw new Error("不是有效的 Yua 画布文件");
  if (
    data.id !== undefined &&
    (typeof data.id !== "string" ||
      !data.id ||
      data.id.length > 200 ||
      boardIds.has(data.id))
  )
    throw Error("画布标识无效");
  if (
    data.parentCreated !== undefined &&
    typeof data.parentCreated !== "boolean"
  )
    throw Error("父画布状态无效");
  if (data.schedule !== undefined && !validScheduleState(data.schedule))
    throw Error("日程数据无效");
  if (
    data.contacts !== undefined &&
    (depth > 0 || !validContacts(data.contacts))
  )
    throw Error("通讯录数据无效");
  const normalizedContacts =
    depth === 0 && data.contacts !== undefined
      ? normalizeContacts(data.contacts)
      : undefined;
  const normalizedSchedule =
    data.schedule !== undefined
      ? normalizeScheduleState(data.schedule)
      : undefined;
  const legacySchedules: ScheduleState[] = [];
  const droppedLegacyIds = new Set<string>();
  const rawView = validView(data.view)
    ? { x: data.view.x, y: data.view.y, z: data.view.z }
    : undefined;
  const rawActivePath =
    depth === 0 &&
    Array.isArray(data.activePath) &&
    data.activePath.length > 0 &&
    data.activePath.length <= 128 &&
    data.activePath.every(
      (id: unknown) =>
        typeof id === "string" && id.length > 0 && id.length <= 200,
    )
      ? (data.activePath as string[])
      : undefined;
  const boardId: string | undefined =
    data.id || (depth ? crypto.randomUUID() : undefined);
  if (boardId) boardIds.add(boardId);
  const ids = new Set<string>();
  const groups: Group[] = data.groups.map((g: Group) => {
    if (!validPresentation(g, true)) throw Error("分组显示设置无效");
    if (typeof g.id !== "string" || typeof g.name !== "string" || ids.has(g.id))
      throw new Error("分组数据无效");
    ids.add(g.id);
    if (
      g.color !== undefined &&
      (typeof g.color !== "string" || !/^#[0-9a-f]{6}$/i.test(g.color))
    )
      throw Error("分组颜色无效");
    if (
      g.bounds &&
      (!g.bounds ||
        ![g.bounds.x, g.bounds.y, g.bounds.width, g.bounds.height].every(
          (v) => Number.isFinite(v) && Math.abs(v) <= 1e7,
        ) ||
        g.bounds.width < 160 ||
        g.bounds.height < 120)
    )
      throw new Error("分组尺寸无效");
    return {
      id: g.id,
      ...(validPin(g.pin) !== undefined ? { pin: validPin(g.pin) } : {}),
      pinColor: validPinColor(g.pinColor),
      displayMode: g.displayMode,
      activeCard: g.activeCard,
      masked: g.masked,
      remark: g.remark,
      name: g.name,
      color: g.color,
      parent: typeof g.parent === "string" ? g.parent : undefined,
      bounds: g.bounds
        ? {
            x: g.bounds.x,
            y: g.bounds.y,
            width: g.bounds.width,
            height: g.bounds.height,
          }
        : undefined,
      ...(typeof g.updatedAt === "number" &&
      Number.isFinite(g.updatedAt) &&
      g.updatedAt >= 0
        ? { updatedAt: g.updatedAt }
        : {}),
    };
  });
  ids.clear();
  const cards: Card[] = (
    await Promise.all(
      data.cards.map(
        async (c: Record<string, unknown>): Promise<Card | null> => {
          if (!c || typeof c !== "object") throw new Error("卡片数据无效");
          const isLegacyCal = isCalendarKind(c.kind as string);
          const isLegacyText = c.kind === "text";
          const isObsoleteKind =
            !isLegacyCal &&
            !isLegacyText &&
            typeof c.kind === "string" &&
            c.kind.length > 0 &&
            !isValidCardKind(c.kind);
          if (
            typeof c.id !== "string" ||
            !c.id ||
            ids.has(c.id) ||
            (!isLegacyCal &&
              !isLegacyText &&
              !isObsoleteKind &&
              !isValidCardKind(c.kind))
          )
            throw new Error("卡片数据无效");
          if (isObsoleteKind) {
            ids.add(c.id);
            droppedLegacyIds.add(c.id);
            return null;
          }
          if (
            typeof c.title !== "string" ||
            typeof c.text !== "string" ||
            !Number.isFinite(c.x) ||
            !Number.isFinite(c.y) ||
            Math.abs(c.x as number) > 1e7 ||
            Math.abs(c.y as number) > 1e7
          )
            throw new Error("卡片数据无效");
          if (
            c.createdAt !== undefined &&
            (typeof c.createdAt !== "number" ||
              !Number.isFinite(c.createdAt) ||
              c.createdAt <= 0)
          )
            throw Error("卡片创建时间无效");
          if (c.kind === "mindmap") parseMindMap(c.text);
          if (c.kind === "flowchart") parseFlowchart(c.text);
          if (!validPresentation(c)) throw Error("组件显示设置无效");
          if (isLegacyCal) {
            if (!validScheduleText(c.text)) throw Error("日程数据无效");
            ids.add(c.id);
            droppedLegacyIds.add(c.id);
            legacySchedules.push(parseScheduleState(c.text));
            return null;
          }
          if (c.lock !== undefined || c.locked !== undefined) {
            if (
              !validEnvelope(c.lock) ||
              c.locked !== true ||
              (c.kind !== "file" && c.kind !== "text") ||
              c.text !== "" ||
              c.title !== "已锁定组件" ||
              c.canvas !== undefined ||
              c.tasks !== undefined ||
              c.gallery !== undefined ||
              c.galleryViewMode !== undefined ||
              c.anchors !== undefined ||
              c.remark !== undefined ||
              c.pin !== undefined ||
              c.mime !== undefined ||
              c.textStyle !== undefined ||
              c.linkDisabled !== undefined ||
              c.meeting !== undefined ||
              c.meetingTodo !== undefined ||
              c.createdAt !== undefined
            )
              throw Error("加密组件数据无效");
          }
          if (
            isToolKind(c.kind as string) &&
            !validToolText(c.kind as ToolKind, c.text)
          )
            throw Error("工具配置无效");
          if (c.kind === "matter" && !validMatterText(c.text))
            throw Error("事项数据无效");
          if (
            c.meeting !== undefined &&
            (c.kind !== "file" || !validMeetingMeta(c.meeting))
          )
            throw Error("会议纪要元数据无效");
          if (
            c.meetingTodo !== undefined &&
            (c.kind !== "todo" || !validMeetingTodoLink(c.meetingTodo))
          )
            throw Error("会议待办关联数据无效");
          ids.add(c.id);
      if (
        isApplicationKind(c.kind as string) &&
        !validApplicationText(c.kind as "vscode" | "iterm2", c.text)
      )
        throw Error("应用关联配置无效");
      if (
        c.pdfPage !== undefined &&
        (c.kind !== "file" ||
          !Number.isSafeInteger(c.pdfPage) ||
          (c.pdfPage as number) < 1)
      )
        throw Error("PDF 页码无效");
      if (
        c.slidePage !== undefined &&
        (c.kind !== "file" ||
          !Number.isSafeInteger(c.slidePage) ||
          (c.slidePage as number) < 1)
      )
        throw Error("幻灯片页码无效");
      if (
        c.editableFile !== undefined &&
        (c.kind !== "file" || typeof c.editableFile !== "boolean")
      )
        throw Error("文件编辑设置无效");
      if (
        c.autoTitle !== undefined &&
        (c.kind !== "file" || typeof c.autoTitle !== "boolean")
      )
        throw Error("文件标题设置无效");
      if (
        c.strokesHidden !== undefined &&
        typeof c.strokesHidden !== "boolean"
      )
        throw Error("画笔显示设置无效");
      if (!validCardStrokes(c.strokes)) throw Error("画笔数据无效");
      if (!validImageAnchors(c.anchors, c.kind)) throw Error("锚点数据无效");
      if (c.mime !== undefined && typeof c.mime !== "string")
        throw Error("附件 MIME 类型无效");
      if (c.blobType !== undefined && typeof c.blobType !== "string")
        throw Error("附件类型无效");
      if (
        (c.width !== undefined &&
          (!Number.isFinite(c.width) ||
            (c.width as number) <= 0 ||
            (c.width as number) > 1e7)) ||
        (c.height !== undefined &&
          (!Number.isFinite(c.height) ||
            (c.height as number) <= 0 ||
            (c.height as number) > 1e7))
      )
        throw new Error("元素尺寸无效");
      if (
        (c.textMode !== undefined &&
          !["wrap", "scroll"].includes(c.textMode as string)) ||
        (c.markdownMode !== undefined &&
          !["source", "wysiwyg"].includes(c.markdownMode as string)) ||
        (c.linkDisabled !== undefined &&
          (!isLegacyText || typeof c.linkDisabled !== "boolean")) ||
        (c.textAutoHeight !== undefined &&
          typeof c.textAutoHeight !== "boolean")
      )
        throw Error("文本显示设置无效");
      if (
        c.galleryViewMode !== undefined &&
        (c.kind !== "gallery" ||
          !["stack", "icon"].includes(c.galleryViewMode as string))
      )
        throw Error("图库显示模式无效");
      const decodeAttachmentBlob = (item: Record<string, unknown>): Blob | undefined => {
        if (item.mime !== undefined && typeof item.mime !== "string")
          throw Error("附件 MIME 类型无效");
        if (item.blobType !== undefined && typeof item.blobType !== "string")
          throw Error("附件类型无效");
        let resolved: Blob | undefined =
          attachment && typeof item.archiveFile === "string"
            ? attachment(
                item.archiveFile,
                typeof item.mime === "string"
                  ? item.mime
                  : "application/octet-stream",
              )
            : undefined;
        if (item.blob !== undefined) {
          if (
            typeof item.blob !== "string" ||
            !/^data:[^,]*;base64,/.test(item.blob)
          )
            throw new Error("附件数据无效");
          const [header, body] = item.blob.split(",");
          const bytes = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
          resolved = new Blob([bytes], {
            type:
              typeof item.blobType === "string"
                ? item.blobType
                : header.slice(5, -7),
          });
        }
        if (
          resolved &&
          typeof item.blobType === "string" &&
          resolved.type !== item.blobType
        )
          resolved = resolved.slice(0, resolved.size, item.blobType);
        if (item.blobName !== undefined || item.blobLastModified !== undefined) {
          if (
            !resolved ||
            typeof item.blobName !== "string" ||
            typeof item.blobLastModified !== "number" ||
            !Number.isFinite(item.blobLastModified)
          )
            throw Error("附件文件元数据无效");
          resolved = new File([resolved], item.blobName, {
            type: resolved.type,
            lastModified: item.blobLastModified,
          });
        }
        return resolved;
      };
      let blob: Blob | undefined =
        attachment &&
        (c.kind === "file" ||
          c.kind === "image" ||
          c.locked === true) &&
        typeof c.archiveFile === "string"
          ? attachment(
              c.archiveFile,
              typeof c.mime === "string" ? c.mime : "application/octet-stream",
            )
          : undefined;
      if (c.blob !== undefined) {
        if (typeof c.blob !== "string" || !/^data:[^,]*;base64,/.test(c.blob))
          throw new Error("附件数据无效");
        const [header, body] = c.blob.split(",");
        const bytes = Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0));
        blob = new Blob([bytes], {
          type:
            typeof c.blobType === "string" ? c.blobType : header.slice(5, -7),
        });
      }
      if (blob && typeof c.blobType === "string" && blob.type !== c.blobType)
        blob = blob.slice(0, blob.size, c.blobType);
      if (c.blobName !== undefined || c.blobLastModified !== undefined) {
        if (
          !blob ||
          typeof c.blobName !== "string" ||
          typeof c.blobLastModified !== "number" ||
          !Number.isFinite(c.blobLastModified)
        )
          throw Error("附件文件元数据无效");
        blob = new File([blob], c.blobName, {
          type: blob.type,
          lastModified: c.blobLastModified,
        });
      }
      if ((c.kind === "image" || c.kind === "file") && !blob)
        throw new Error("缺少附件");
      if (c.locked && (!blob || blob.size < 16)) throw Error("缺少加密内容");
      let gallery: GalleryImage[] | undefined;
      if (c.kind === "gallery") {
        if (c.gallery !== undefined && !Array.isArray(c.gallery))
          throw new Error("图库数据无效");
        const galleryIds = new Set<string>();
        gallery = ((c.gallery as Record<string, unknown>[]) || []).map(
          (item) => {
            if (
              !item ||
              typeof item !== "object" ||
              typeof item.id !== "string" ||
              !item.id ||
              galleryIds.has(item.id) ||
              typeof item.title !== "string"
            )
              throw new Error("图库图片数据无效");
            if (
              (item.width !== undefined &&
                (typeof item.width !== "number" ||
                  !Number.isFinite(item.width) ||
                  item.width <= 0 ||
                  item.width > 1e7)) ||
              (item.height !== undefined &&
                (typeof item.height !== "number" ||
                  !Number.isFinite(item.height) ||
                  item.height <= 0 ||
                  item.height > 1e7))
            )
              throw new Error("图库图片数据无效");
            if (
              item.createdAt !== undefined &&
              (typeof item.createdAt !== "number" ||
                !Number.isFinite(item.createdAt) ||
                item.createdAt <= 0)
            )
              throw new Error("图库图片数据无效");
            galleryIds.add(item.id);
            const itemBlob = decodeAttachmentBlob(item);
            if (!itemBlob) throw new Error("图库缺少图片附件");
            return {
              id: item.id,
              title: item.title,
              mime:
                typeof item.mime === "string"
                  ? item.mime
                  : item.blobType === undefined
                    ? itemBlob.type
                    : undefined,
              blob: itemBlob,
              ...(item.width !== undefined
                ? { width: item.width as number }
                : {}),
              ...(item.height !== undefined
                ? { height: item.height as number }
                : {}),
              ...(item.createdAt !== undefined
                ? { createdAt: item.createdAt as number }
                : {}),
            };
          },
        );
      }
      let tasks: Task[] | undefined;
      if (c.kind === "todo") {
        if (!Array.isArray(c.tasks)) throw new Error("任务数据无效");
        const taskIds = new Set<string>();
        tasks = c.tasks.map((t) => {
          if (
            !t ||
            typeof t.id !== "string" ||
            taskIds.has(t.id) ||
            typeof t.text !== "string" ||
            typeof t.done !== "boolean"
          )
            throw new Error("任务数据无效");
          taskIds.add(t.id);
          return { id: t.id, text: t.text, done: t.done };
        });
      }
      const anchors: ImageAnchor[] | undefined =
        c.kind === "image" && Array.isArray(c.anchors) && c.anchors.length
          ? (c.anchors as ImageAnchor[]).map((a) => ({
              id: a.id,
              x: a.x,
              y: a.y,
            }))
          : undefined;
      if (c.kind === "canvas" && (!c.canvas || typeof c.canvas !== "object"))
        throw Error("子画布数据无效");
      const canvas =
        c.kind === "canvas"
          ? await importBoard(
              JSON.stringify(c.canvas),
              attachment,
              depth + 1,
              boardIds,
            )
          : undefined;
      const sanitizedGroup =
        typeof c.group === "string" && groups.some((g) => g.id === c.group)
          ? c.group
          : undefined;
      const sanitizedColor =
        typeof c.color === "string" && /^#[0-9a-f]{6}$/i.test(c.color)
          ? c.color
          : "#fffdf5";
      const sanitizedPin = validPin(c.pin);
      const sanitizedPinColor = validPinColor(c.pinColor);
      const sanitizedUpdatedAt =
        !c.locked &&
        typeof c.updatedAt === "number" &&
        Number.isFinite(c.updatedAt) &&
        c.updatedAt >= 0
          ? c.updatedAt
          : undefined;
      if (isLegacyText || c.locked === true) {
        return convertLegacyTextCard(
          {
            ...c,
            color: sanitizedColor,
            group: sanitizedGroup,
            pin: sanitizedPin,
            pinColor: sanitizedPinColor,
            updatedAt: sanitizedUpdatedAt,
          },
          blob,
        );
      }
      return {
        displayMode: c.displayMode as Card["displayMode"],
        customSize: c.customSize as Card["customSize"],
        previewWidth: c.previewWidth as number | undefined,
        previewHeight: c.previewHeight as number | undefined,
        contentAspectRatio: c.contentAspectRatio as number | undefined,
        masked: c.masked as boolean | undefined,
        remark: c.remark as string | undefined,
        textStyle: c.textStyle as Card["textStyle"],
        textRuns: c.textRuns as Card["textRuns"],
        canvas,
        tasks,
        ...(gallery ? { gallery } : {}),
        ...(c.galleryViewMode
          ? { galleryViewMode: c.galleryViewMode as Card["galleryViewMode"] }
          : {}),
        ...(anchors ? { anchors } : {}),
        textMode: c.textMode as Card["textMode"],
        markdownMode: c.markdownMode as Card["markdownMode"],
        width: c.width as number | undefined,
        height: c.height as number | undefined,
        id: c.id,
        ...(typeof c.createdAt === "number" ? { createdAt: c.createdAt } : {}),
        ...(sanitizedUpdatedAt !== undefined
          ? { updatedAt: sanitizedUpdatedAt }
          : {}),
        ...(sanitizedPin !== undefined ? { pin: sanitizedPin } : {}),
        pinColor: sanitizedPinColor,
        kind: c.kind as Card["kind"],
        pdfPage: c.pdfPage as number | undefined,
        slidePage: c.slidePage as number | undefined,
        editableFile: c.editableFile as boolean | undefined,
        ...(c.autoTitle !== undefined
          ? { autoTitle: c.autoTitle as boolean }
          : {}),
        ...(c.strokes !== undefined ? { strokes: c.strokes as CardStroke[] } : {}),
        ...(c.strokesHidden !== undefined
          ? { strokesHidden: c.strokesHidden as boolean }
          : {}),
        ...(c.meeting !== undefined ? { meeting: c.meeting as MeetingMeta } : {}),
        ...(c.meetingTodo !== undefined
          ? { meetingTodo: c.meetingTodo as MeetingTodoLink }
          : {}),
        title: c.title,
        text: c.text,
        x: c.x as number,
        y: c.y as number,
        color: sanitizedColor,
        group: sanitizedGroup,
        mime:
          typeof c.mime === "string"
            ? c.mime
            : c.blobType === undefined
              ? blob?.type
              : undefined,
          blob,
        };
      }),
    )
  ).filter((c): c is Card => c !== null);
  if (data.connections !== undefined && !Array.isArray(data.connections))
    throw new Error("连线数据无效");
  const connectionIds = new Set<string>();
  const connections: Connection[] = (data.connections || [])
    .filter(
      (c: Connection) =>
        !c ||
        !c.from ||
        !c.to ||
        (!droppedLegacyIds.has(c.from.card) &&
          !droppedLegacyIds.has(c.to.card)),
    )
    .map((c: Connection) => {
      if (
        !c ||
        typeof c.id !== "string" ||
        connectionIds.has(c.id) ||
        !validEndpoint(c.from, cards) ||
        !validEndpoint(c.to, cards) ||
        c.from.card === c.to.card ||
        (c.routing !== undefined &&
          c.routing !== "curve" &&
          c.routing !== "elbow") ||
        (c.arrowheads !== undefined &&
          c.arrowheads !== "none" &&
          c.arrowheads !== "end" &&
          c.arrowheads !== "both") ||
        (c.selectionEffect !== undefined &&
          c.selectionEffect !== "highlight" &&
          c.selectionEffect !== "flow") ||
        (c.alwaysFlow !== undefined && typeof c.alwaysFlow !== "boolean") ||
        (c.label !== undefined &&
          (typeof c.label !== "string" || c.label.length > 1000)) ||
        (c.labelPosition !== undefined &&
          (typeof c.labelPosition !== "number" ||
            !Number.isFinite(c.labelPosition) ||
            c.labelPosition < 0 ||
            c.labelPosition > 1))
      )
        throw new Error("连线数据无效");
      connectionIds.add(c.id);
      return {
        id: c.id,
        label: c.label,
        ...(c.labelPosition !== undefined
          ? { labelPosition: c.labelPosition }
          : {}),
        routing: c.routing,
        arrowheads: c.arrowheads,
        ...(c.selectionEffect !== undefined
          ? { selectionEffect: c.selectionEffect }
          : {}),
        ...(c.alwaysFlow ? { alwaysFlow: true } : {}),
        from: {
          card: c.from.card,
          side: c.from.side,
          ...(c.from.task !== undefined ? { task: c.from.task } : {}),
          ...(c.from.anchor !== undefined ? { anchor: c.from.anchor } : {}),
        },
        to: {
          card: c.to.card,
          side: c.to.side,
          ...(c.to.task !== undefined ? { task: c.to.task } : {}),
          ...(c.to.anchor !== undefined ? { anchor: c.to.anchor } : {}),
        },
        ...(typeof c.updatedAt === "number" &&
        Number.isFinite(c.updatedAt) &&
        c.updatedAt >= 0
          ? { updatedAt: c.updatedAt }
          : {}),
      };
    });
  if (
    data.strokesHidden !== undefined &&
    typeof data.strokesHidden !== "boolean"
  )
    throw Error("画笔显示设置无效");
  if (!validStrokes(data.strokes)) throw Error("画笔数据无效");
  const sync = validSyncMeta(data.sync);
  if (data.lockProfile || hasProtected({ cards })) await protectPreviewCaches();
  const mergedSchedule = mergeScheduleStates([
    ...(normalizedSchedule ? [normalizedSchedule] : []),
    ...legacySchedules,
  ]);
  const sanitizedGroups = droppedLegacyIds.size
    ? groups.map((g) =>
        g.activeCard && droppedLegacyIds.has(g.activeCard)
          ? { ...g, activeCard: undefined }
          : g,
      )
    : groups;
  const result = migrateGroups({
    ...(data.lockProfile
      ? { lockProfile: data.lockProfile as LockProfile }
      : {}),
    ...(data.strokes !== undefined ? { strokes: data.strokes } : {}),
    ...(data.strokesHidden !== undefined
      ? { strokesHidden: data.strokesHidden }
      : {}),
    version: 1,
    id: boardId,
    ...(data.parentCreated !== undefined
      ? { parentCreated: data.parentCreated }
      : {}),
    ...(mergedSchedule ? { schedule: mergedSchedule } : {}),
    ...(normalizedContacts && normalizedContacts.length > 0
      ? { contacts: normalizedContacts }
      : {}),
    cards,
    groups: sanitizedGroups,
    ...(data.connections !== undefined ? { connections } : {}),
    ...(rawView ? { view: rawView } : {}),
    ...(sync ? { sync } : {}),
  });
  if (rawActivePath) {
    const resolvedPath = locateBoard(result, rawActivePath).path;
    if (resolvedPath.length > 0) result.activePath = resolvedPath;
  }
  return depth === 0 ? migrateLegacySchedule(result) : result;
}

function validSyncMeta(value: unknown): BoardSyncMeta | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("画布同步元数据无效");
  const raw = value as Record<string, unknown>;
  const meta: BoardSyncMeta = { schema: 2 };
  if (typeof raw.clientId === "string" && raw.clientId.length <= 128) {
    meta.clientId = raw.clientId;
  }
  if (
    typeof raw.updatedAt === "number" &&
    Number.isFinite(raw.updatedAt) &&
    raw.updatedAt >= 0
  ) {
    meta.updatedAt = raw.updatedAt;
  }
  if (raw.tombstones !== undefined) {
    if (
      !raw.tombstones ||
      typeof raw.tombstones !== "object" ||
      Array.isArray(raw.tombstones)
    )
      throw Error("画布同步删除记录无效");
    const tombstones: Record<string, number> = Object.create(null);
    const entries = Object.entries(raw.tombstones as Record<string, unknown>);
    if (entries.length > 5000) throw Error("画布同步删除记录过多");
    for (const [k, v] of entries) {
      if (
        typeof k === "string" &&
        k.length > 0 &&
        k.length <= 256 &&
        typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 0
      ) {
        tombstones[k] = v;
      }
    }
    if (Object.keys(tombstones).length) meta.tombstones = tombstones;
  }
  return meta;
}

const SYNC_BASELINE_PREFIX = "yua-cloud-baseline:";
const MAX_RECOVERY_SNAPSHOTS = 10;
const MAX_CACHED_SYNC_OBJECTS = 5000;

export async function saveRecoverySnapshot(
  board: Board,
  reason = "cloud-sync",
  serverId?: string,
): Promise<RecoveryEntry> {
  const sealed = await sealBoard(board);
  const entry: RecoveryEntry = {
    id: `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: Date.now(),
    reason,
    ...(serverId ? { serverId } : {}),
    board: sealed,
  };
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["boards", "recovery_history"], "readwrite");
    tx.objectStore("boards").put(sealed, "cloud-recovery");
    const recStore = tx.objectStore("recovery_history");
    recStore.put(entry, entry.id);
    const allReq = recStore.getAll();
    allReq.onsuccess = () => {
      const all = (allReq.result as RecoveryEntry[])
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt);
      for (const stale of all.slice(MAX_RECOVERY_SNAPSHOTS)) {
        recStore.delete(stale.id);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return entry;
}

export async function listRecoverySnapshots(): Promise<RecoverySummary[]> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const req = db
      .transaction("recovery_history")
      .objectStore("recovery_history")
      .getAll();
    req.onsuccess = () => {
      const entries = (req.result as RecoveryEntry[])
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt);
      resolve(
        entries.map((e) => ({
          id: e.id,
          createdAt: e.createdAt,
          reason: e.reason,
          ...(e.serverId ? { serverId: e.serverId } : {}),
          cardCount: e.board?.cards?.length || 0,
        })),
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function readRecoverySnapshot(
  id: string,
): Promise<RecoveryEntry | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const req = db
      .transaction("recovery_history")
      .objectStore("recovery_history")
      .get(id);
    req.onsuccess = () => {
      const entry = req.result as RecoveryEntry | undefined;
      resolve(
        entry && {
          ...entry,
          board: migrateBoard(entry.board),
        },
      );
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteRecoverySnapshot(id: string): Promise<void> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recovery_history", "readwrite");
    tx.objectStore("recovery_history").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Kept separately from the active workspace so adopting cloud content is recoverable.
export async function saveRecovery(board: Board) {
  await saveRecoverySnapshot(board, "cloud-sync");
}
export async function readRecovery(): Promise<Board | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const r = db
      .transaction("boards")
      .objectStore("boards")
      .get("cloud-recovery");
    r.onsuccess = () => resolve(r.result && migrateBoard(r.result));
    r.onerror = () => reject(r.error);
  });
}

export async function saveSyncBase(serverId: string, board: Board) {
  board = await sealBoard(board);
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    tx.objectStore("boards").put(board, "cloud-base:" + serverId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export async function readSyncBase(
  serverId: string,
): Promise<Board | undefined> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const r = db
      .transaction("boards")
      .objectStore("boards")
      .get("cloud-base:" + serverId);
    r.onsuccess = () => resolve(r.result && migrateBoard(r.result));
    r.onerror = () => reject(r.error);
  });
}
export async function clearSyncBase(serverId: string) {
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    tx.objectStore("boards").delete("cloud-base:" + serverId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function readSyncState(
  serverId: string,
): Promise<ServerSyncState | undefined> {
  const db = await database;
  const fromDb = await new Promise<ServerSyncState | undefined>(
    (resolve, reject) => {
      const r = db
        .transaction("sync_state")
        .objectStore("sync_state")
        .get(serverId);
      r.onsuccess = () => resolve(r.result as ServerSyncState | undefined);
      r.onerror = () => reject(r.error);
    },
  );
  if (fromDb) {
    return {
      ...fromDb,
      ...(fromDb.baseBoard
        ? {
            baseBoard: migrateBoard(fromDb.baseBoard),
          }
        : {}),
    };
  }
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(SYNC_BASELINE_PREFIX + serverId)
        : null;
    if (!raw) return undefined;
    const legacy = JSON.parse(raw) as {
      owner?: string;
      revision?: number;
      fingerprint?: string;
      manifestHash?: string;
      syncedAt?: string;
    } | null;
    if (!legacy || typeof legacy.owner !== "string" || typeof legacy.revision !== "number")
      return undefined;
    const legacyBase = await readSyncBase(serverId).catch(() => undefined);
    const migrated: ServerSyncState = {
      serverId,
      owner: legacy.owner,
      revision: legacy.revision,
      fingerprint: legacy.fingerprint || "",
      ...(legacy.manifestHash ? { manifestHash: legacy.manifestHash } : {}),
      ...(legacy.syncedAt ? { syncedAt: legacy.syncedAt } : {}),
      ...(legacyBase ? { baseBoard: legacyBase } : {}),
    };
    return migrated;
  } catch {
    return undefined;
  }
}

export async function saveSyncState(state: ServerSyncState): Promise<void> {
  const baseBoard = state.baseBoard
    ? await sealBoard(state.baseBoard)
    : undefined;
  const stored: ServerSyncState = {
    ...state,
    ...(baseBoard ? { baseBoard } : {}),
  };
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["sync_state", "boards"], "readwrite");
    tx.objectStore("sync_state").put(stored, state.serverId);
    if (baseBoard) {
      tx.objectStore("boards").put(baseBoard, "cloud-base:" + state.serverId);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        SYNC_BASELINE_PREFIX + state.serverId,
        JSON.stringify({
          owner: state.owner,
          revision: state.revision,
          fingerprint: state.fingerprint,
          ...(state.manifestHash ? { manifestHash: state.manifestHash } : {}),
          ...(state.syncedAt ? { syncedAt: state.syncedAt } : {}),
        }),
      );
    }
  } catch {}
}

export async function clearSyncState(serverId: string): Promise<void> {
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["sync_state", "boards"], "readwrite");
    tx.objectStore("sync_state").delete(serverId);
    tx.objectStore("boards").delete("cloud-base:" + serverId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SYNC_BASELINE_PREFIX + serverId);
    }
  } catch {}
}

export async function getCachedObjects(
  hashes: string[],
): Promise<Map<string, CachedSyncObject>> {
  const out = new Map<string, CachedSyncObject>();
  const unique = [...new Set(hashes.filter((h) => /^[a-f0-9]{64}$/.test(h)))];
  if (!unique.length) return out;
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sync_objects");
    const store = tx.objectStore("sync_objects");
    let remaining = unique.length;
    for (const hash of unique) {
      const req = store.get(hash);
      req.onsuccess = () => {
        const val = req.result as CachedSyncObject | undefined;
        if (val && typeof val.payload === "string") out.set(hash, val);
        if (--remaining === 0) resolve();
      };
      req.onerror = () => reject(req.error);
    }
  });
  return out;
}

export async function putCachedObjects(
  entries: CachedSyncObject[],
): Promise<void> {
  if (!entries.length) return;
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sync_objects", "readwrite");
    const store = tx.objectStore("sync_objects");
    for (const entry of entries) {
      if (/^[a-f0-9]{64}$/.test(entry.hash)) store.put(entry, entry.hash);
    }
    const countReq = store.count();
    countReq.onsuccess = () => {
      if (countReq.result <= MAX_CACHED_SYNC_OBJECTS) return;
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const sorted = (allReq.result as CachedSyncObject[])
          .slice()
          .sort((a, b) => a.updatedAt - b.updatedAt);
        const excess = sorted.length - MAX_CACHED_SYNC_OBJECTS;
        for (let i = 0; i < excess; i++) {
          store.delete(sorted[i].hash);
        }
      };
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function clearCachedObjects(): Promise<void> {
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("sync_objects", "readwrite");
    tx.objectStore("sync_objects").clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export type CanvasClipboard = {
  token: string;
  fragment: { cards: Card[]; groups: Group[]; connections?: Connection[] };
  offset: number;
};
export async function saveCanvasClipboard(value: CanvasClipboard) {
  value = { ...value, fragment: await sealBoard(value.fragment) };
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    tx.objectStore("boards").put(value, "cut-clipboard");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function clearCanvasClipboard() {
  const db = await database;
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("boards", "readwrite");
    tx.objectStore("boards").delete("cut-clipboard");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function readCanvasClipboard(): Promise<
  CanvasClipboard | undefined
> {
  const db = await database;
  return new Promise((resolve, reject) => {
    const request = db
      .transaction("boards")
      .objectStore("boards")
      .get("cut-clipboard");
    request.onsuccess = () => {
      const copy = request.result as CanvasClipboard | undefined;
      resolve(
        copy && {
          ...copy,
          fragment: migrateBoard({ version: 1, ...copy.fragment }),
        },
      );
    };
    request.onerror = () => reject(request.error);
  });
}

function validPinColor(value: unknown): PinColor | undefined {
  return value === "info" ||
    value === "warn" ||
    value === "danger" ||
    value === "normal"
    ? value
    : undefined;
}
function validPin(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value !== "string" || !value.trim() || value.length > 100)
    throw Error("Pin 名称无效");
  return value.trim();
}
