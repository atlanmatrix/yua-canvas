import { locateBoard } from "./canvasHierarchy";
import { protectedNavigation, sealBoard } from "./encryption";
import { hasProtected } from "./encryptionSchema";
import { protectPreviewCaches } from "./previewDisk";
import { migrateBoard, needsBoardMigration } from "./boardMigrations";
import {
  validView,
  type Board,
  type CachedSyncObject,
  type CanvasClipboard,
  type LocalBoardMeta,
  type Navigation,
  type RecoveryEntry,
  type RecoverySummary,
  type ServerSyncState,
  type View,
} from "./boardModel";
import { serializeBoardRaw } from "./boardSerialization";
import {
  idbClear,
  idbDelete,
  idbGet,
  idbGetAll,
  idbPut,
  openDatabase,
} from "./idbClient";
import {
  LOCAL_STORE_KEYS,
  readLocalJson,
  removeLocalKey,
  writeLocalJson,
} from "./localStore";

const MAX_RECOVERY_SNAPSHOTS = 10;
const MAX_CACHED_SYNC_OBJECTS = 5000;

async function runBoardMigrations(
  db: IDBDatabase,
  initial: Board | undefined,
): Promise<Board | undefined> {
  let result = initial;
  if (result && needsBoardMigration(result)) {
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
  }
  if (result && (result.lockProfile || hasProtected(result))) {
    await protectPreviewCaches();
  }
  return result;
}

export async function readBoard(): Promise<Board | undefined> {
  const db = await openDatabase();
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
  const db = await openDatabase();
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
  const view = await idbGet<unknown>("boards", "view");
  return validView(view) ? { x: view.x, y: view.y, z: view.z } : undefined;
}

export async function readNavigation(): Promise<Navigation | undefined> {
  const n = await idbGet<Record<string, unknown>>("boards", "navigation");
  if (
    !n ||
    !Array.isArray(n.path) ||
    !n.path.every((id: unknown) => typeof id === "string") ||
    !n.views ||
    typeof n.views !== "object"
  ) {
    return undefined;
  }
  const views: Record<string, View> = Object.create(null);
  for (const [key, view] of Object.entries(n.views)) {
    if (validView(view)) views[key] = { x: view.x, y: view.y, z: view.z };
  }
  return { path: n.path as string[], views };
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
  const db = await openDatabase();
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
): Promise<void> {
  const navInfo = protectedNavigation(board, view, navigation);
  if (!navInfo.view && !navInfo.navigation) return;
  const db = await openDatabase();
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
): Promise<void> {
  const revision = ++saveRevision;
  const sealed = await sealBoard(board);
  if (revision !== saveRevision) return;
  await writeBoardAtomic({ board: sealed, view, navigation, force: true });
}

export async function serializeBoard(board: Board): Promise<object> {
  return serializeBoardRaw(board, sealBoard);
}

export async function exportBoard(board: Board): Promise<string> {
  return JSON.stringify(await serializeBoard(board), null, 2);
}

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
  const db = await openDatabase();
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
  const entries = (await idbGetAll<RecoveryEntry>("recovery_history"))
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt);
  return entries.map((e) => ({
    id: e.id,
    createdAt: e.createdAt,
    reason: e.reason,
    ...(e.serverId ? { serverId: e.serverId } : {}),
    cardCount: e.board?.cards?.length || 0,
  }));
}

export async function readRecoverySnapshot(
  id: string,
): Promise<RecoveryEntry | undefined> {
  const entry = await idbGet<RecoveryEntry>("recovery_history", id);
  return entry ? { ...entry, board: migrateBoard(entry.board) } : undefined;
}

export async function deleteRecoverySnapshot(id: string): Promise<void> {
  await idbDelete("recovery_history", id);
}

// Kept separately from the active workspace so adopting cloud content is recoverable.
export async function saveRecovery(board: Board): Promise<void> {
  await saveRecoverySnapshot(board, "cloud-sync");
}

export async function readRecovery(): Promise<Board | undefined> {
  const board = await idbGet<Board>("boards", "cloud-recovery");
  return board ? migrateBoard(board) : undefined;
}

export async function saveSyncBase(
  serverId: string,
  board: Board,
): Promise<void> {
  await idbPut("boards", await sealBoard(board), "cloud-base:" + serverId);
}

export async function readSyncBase(
  serverId: string,
): Promise<Board | undefined> {
  const board = await idbGet<Board>("boards", "cloud-base:" + serverId);
  return board ? migrateBoard(board) : undefined;
}

export async function clearSyncBase(serverId: string): Promise<void> {
  await idbDelete("boards", "cloud-base:" + serverId);
}

export async function readSyncState(
  serverId: string,
): Promise<ServerSyncState | undefined> {
  const fromDb = await idbGet<ServerSyncState>("sync_state", serverId);
  if (fromDb) {
    return {
      ...fromDb,
      ...(fromDb.baseBoard ? { baseBoard: migrateBoard(fromDb.baseBoard) } : {}),
    };
  }
  const legacy = readLocalJson<{
    owner?: string;
    revision?: number;
    fingerprint?: string;
    manifestHash?: string;
    syncedAt?: string;
  }>(LOCAL_STORE_KEYS.syncBaselinePrefix + serverId);
  if (
    !legacy ||
    typeof legacy.owner !== "string" ||
    typeof legacy.revision !== "number"
  ) {
    return undefined;
  }
  const legacyBase = await readSyncBase(serverId).catch(() => undefined);
  return {
    serverId,
    owner: legacy.owner,
    revision: legacy.revision,
    fingerprint: legacy.fingerprint || "",
    ...(legacy.manifestHash ? { manifestHash: legacy.manifestHash } : {}),
    ...(legacy.syncedAt ? { syncedAt: legacy.syncedAt } : {}),
    ...(legacyBase ? { baseBoard: legacyBase } : {}),
  };
}

export async function saveSyncState(state: ServerSyncState): Promise<void> {
  const baseBoard = state.baseBoard
    ? await sealBoard(state.baseBoard)
    : undefined;
  const stored: ServerSyncState = {
    ...state,
    ...(baseBoard ? { baseBoard } : {}),
  };
  const db = await openDatabase();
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
  writeLocalJson(LOCAL_STORE_KEYS.syncBaselinePrefix + state.serverId, {
    owner: state.owner,
    revision: state.revision,
    fingerprint: state.fingerprint,
    ...(state.manifestHash ? { manifestHash: state.manifestHash } : {}),
    ...(state.syncedAt ? { syncedAt: state.syncedAt } : {}),
  });
}

export async function clearSyncState(serverId: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["sync_state", "boards"], "readwrite");
    tx.objectStore("sync_state").delete(serverId);
    tx.objectStore("boards").delete("cloud-base:" + serverId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  removeLocalKey(LOCAL_STORE_KEYS.syncBaselinePrefix + serverId);
}

export async function getCachedObjects(
  hashes: string[],
): Promise<Map<string, CachedSyncObject>> {
  const out = new Map<string, CachedSyncObject>();
  const unique = [...new Set(hashes.filter((h) => /^[a-f0-9]{64}$/.test(h)))];
  if (!unique.length) return out;
  const db = await openDatabase();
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
  const db = await openDatabase();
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
  await idbClear("sync_objects");
}

export async function saveCanvasClipboard(value: CanvasClipboard): Promise<void> {
  const sealed: CanvasClipboard = {
    ...value,
    fragment: await sealBoard(value.fragment),
  };
  await idbPut("boards", sealed, "cut-clipboard");
}

export async function clearCanvasClipboard(): Promise<void> {
  await idbDelete("boards", "cut-clipboard");
}

export async function readCanvasClipboard(): Promise<
  CanvasClipboard | undefined
> {
  const copy = await idbGet<CanvasClipboard>("boards", "cut-clipboard");
  return copy
    ? {
        ...copy,
        fragment: migrateBoard({ version: 1, ...copy.fragment }),
      }
    : undefined;
}

export const boardRepository = {
  readBoard,
  readBoardWithMeta,
  readView,
  readNavigation,
  writeBoardAtomic,
  saveViewState,
  saveBoard,
  serializeBoard,
  exportBoard,
  saveRecoverySnapshot,
  listRecoverySnapshots,
  readRecoverySnapshot,
  deleteRecoverySnapshot,
  saveRecovery,
  readRecovery,
  saveSyncBase,
  readSyncBase,
  clearSyncBase,
  readSyncState,
  saveSyncState,
  clearSyncState,
  getCachedObjects,
  putCachedObjects,
  clearCachedObjects,
  saveCanvasClipboard,
  clearCanvasClipboard,
  readCanvasClipboard,
};
