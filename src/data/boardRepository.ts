import { locateBoard } from "./canvasHierarchy";
import { protectedNavigation, sealBoard } from "./encryption";
import { hasProtected } from "./encryptionSchema";
import { protectPreviewCaches } from "./previewDisk";
import { migrateBoard, needsBoardMigration } from "./boardMigrations";
import {
  collectBoardBlobHashes,
  dehydrateBoardBlobs,
  putBlobsInTx,
  rehydrateBoardBlobs,
  type StoredBlobRecord,
} from "./blobStore";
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
const DEFAULT_BLOB_GC_GRACE_MS = 60_000;

async function runBoardMigrations(
  db: IDBDatabase,
  initial: Board | undefined,
  expectedVersion?: number,
): Promise<Board | undefined> {
  let result = initial;
  if (result && needsBoardMigration(result)) {
    const migrated = migrateBoard(result);
    if (migrated !== result) {
      const { board: dehydrated, blobs } = await dehydrateBoardBlobs(migrated);
      const committed = await new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction(["boards", "blobs"], "readwrite");
        const store = tx.objectStore("boards");
        const blobStore = tx.objectStore("blobs");
        let applied = false;
        const metaReq = store.get("main_meta");
        metaReq.onsuccess = () => {
          try {
            const rawMeta = metaReq.result as LocalBoardMeta | undefined;
            const currentVersion =
              rawMeta && typeof rawMeta.localVersion === "number"
                ? rawMeta.localVersion
                : 0;
            // Never overwrite a newer save written concurrently by another tab.
            if (
              expectedVersion !== undefined &&
              currentVersion !== expectedVersion
            ) {
              return;
            }
            if (blobs.size > 0) putBlobsInTx(blobStore, blobs);
            store.put(dehydrated, "main");
            applied = true;
            const nav = store.get("navigation");
            nav.onsuccess = () => {
              if (Array.isArray(nav.result?.path)) {
                store.put(
                  {
                    ...nav.result,
                    path: locateBoard(migrated, nav.result.path).path,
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
        metaReq.onerror = () => {
          tx.abort();
          reject(metaReq.error);
        };
        tx.oncomplete = () => resolve(applied);
        tx.onabort = tx.onerror = () => reject(tx.error);
      });
      if (committed) {
        result = migrated;
      } else {
        const freshRaw = await idbGet<Board>("boards", "main");
        result = freshRaw
          ? migrateBoard(await rehydrateBoardBlobs(db, freshRaw))
          : undefined;
      }
    }
  }
  if (result && (result.lockProfile || hasProtected(result))) {
    await protectPreviewCaches();
  }
  return result;
}

export async function readBoard(): Promise<Board | undefined> {
  const { board } = await readBoardWithMeta();
  return board;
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
  const liveBoard = raw.board
    ? await rehydrateBoardBlobs(db, raw.board)
    : undefined;
  const migrated = await runBoardMigrations(
    db,
    liveBoard,
    raw.meta.localVersion,
  );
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
  const { board: dehydrated, blobs } = await dehydrateBoardBlobs(sealed);
  const navInfo = protectedNavigation(sealed, params.view, params.navigation);
  const db = await openDatabase();
  let rawConflictBoard: Board | undefined;
  const txResult = await new Promise<
    | { ok: true; localVersion: number; board: Board }
    | {
        ok: false;
        currentBoard: Board | undefined;
        currentMeta: LocalBoardMeta;
      }
  >((resolve, reject) => {
    const tx = db.transaction(["boards", "blobs"], "readwrite");
    const store = tx.objectStore("boards");
    const blobStore = tx.objectStore("blobs");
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
              rawConflictBoard = boardReq.result as Board | undefined;
              result = {
                ok: false,
                currentBoard: undefined,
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
        if (blobs.size > 0) putBlobsInTx(blobStore, blobs);
        store.put(dehydrated, "main");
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
  if (!txResult.ok && rawConflictBoard) {
    const liveConflict = await rehydrateBoardBlobs(db, rawConflictBoard);
    return {
      ok: false,
      currentBoard: migrateBoard(liveConflict),
      currentMeta: txResult.currentMeta,
    };
  }
  return txResult;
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
  const { board: dehydrated, blobs } = await dehydrateBoardBlobs(sealed);
  const createdAt = Date.now();
  const id = `${createdAt}-${crypto.randomUUID().slice(0, 8)}`;
  const storedEntry: RecoveryEntry = {
    id,
    createdAt,
    reason,
    ...(serverId ? { serverId } : {}),
    cardCount: sealed.cards?.length || 0,
    board: dehydrated,
  };
  const db = await openDatabase();
  let pruned = false;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      ["boards", "recovery_history", "blobs"],
      "readwrite",
    );
    if (blobs.size > 0) putBlobsInTx(tx.objectStore("blobs"), blobs, createdAt);
    tx.objectStore("boards").put(dehydrated, "cloud-recovery");
    const recStore = tx.objectStore("recovery_history");
    recStore.put(storedEntry, storedEntry.id);
    let kept = 0;
    const cursorReq = recStore.index("createdAt").openCursor(null, "prev");
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      kept++;
      if (kept > MAX_RECOVERY_SNAPSHOTS) {
        pruned = true;
        cursor.delete();
      }
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  if (pruned) {
    void gcUnreferencedBlobs().catch(() => {});
  }
  return { ...storedEntry, board: sealed };
}

export async function listRecoverySnapshots(): Promise<RecoverySummary[]> {
  const db = await openDatabase();
  return new Promise<RecoverySummary[]>((resolve, reject) => {
    const out: RecoverySummary[] = [];
    const tx = db.transaction("recovery_history", "readonly");
    const cursorReq = tx
      .objectStore("recovery_history")
      .index("createdAt")
      .openCursor(null, "prev");
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return;
      const e = cursor.value as RecoveryEntry;
      out.push({
        id: e.id,
        createdAt: e.createdAt,
        reason: e.reason,
        ...(e.serverId ? { serverId: e.serverId } : {}),
        cardCount: e.cardCount ?? e.board?.cards?.length ?? 0,
      });
      cursor.continue();
    };
    cursorReq.onerror = () => reject(cursorReq.error);
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
}

export async function readRecoverySnapshot(
  id: string,
): Promise<RecoveryEntry | undefined> {
  const db = await openDatabase();
  const entry = await idbGet<RecoveryEntry>("recovery_history", id);
  if (!entry) return undefined;
  const liveBoard = await rehydrateBoardBlobs(db, entry.board);
  return { ...entry, board: migrateBoard(liveBoard) };
}

export async function deleteRecoverySnapshot(id: string): Promise<void> {
  await idbDelete("recovery_history", id);
  void gcUnreferencedBlobs().catch(() => {});
}

// Kept separately from the active workspace so adopting cloud content is recoverable.
export async function saveRecovery(board: Board): Promise<void> {
  await saveRecoverySnapshot(board, "cloud-sync");
}

export async function readRecovery(): Promise<Board | undefined> {
  const db = await openDatabase();
  const board = await idbGet<Board>("boards", "cloud-recovery");
  if (!board) return undefined;
  return migrateBoard(await rehydrateBoardBlobs(db, board));
}

export async function saveSyncBase(
  serverId: string,
  board: Board,
): Promise<void> {
  const sealed = await sealBoard(board);
  const { board: dehydrated, blobs } = await dehydrateBoardBlobs(sealed);
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["boards", "blobs"], "readwrite");
    if (blobs.size > 0) putBlobsInTx(tx.objectStore("blobs"), blobs);
    tx.objectStore("boards").put(dehydrated, "cloud-base:" + serverId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function readSyncBase(
  serverId: string,
): Promise<Board | undefined> {
  const db = await openDatabase();
  const board = await idbGet<Board>("boards", "cloud-base:" + serverId);
  if (!board) return undefined;
  return migrateBoard(await rehydrateBoardBlobs(db, board));
}

export async function clearSyncBase(serverId: string): Promise<void> {
  await idbDelete("boards", "cloud-base:" + serverId);
  void gcUnreferencedBlobs().catch(() => {});
}

export async function readSyncState(
  serverId: string,
): Promise<ServerSyncState | undefined> {
  const db = await openDatabase();
  const fromDb = await idbGet<ServerSyncState>("sync_state", serverId);
  if (fromDb) {
    if (fromDb.baseBoard) {
      const liveBase = await rehydrateBoardBlobs(db, fromDb.baseBoard);
      return {
        ...fromDb,
        baseBoard: migrateBoard(liveBase),
      };
    }
    const legacyBase = await readSyncBase(serverId).catch(() => undefined);
    return {
      ...fromDb,
      ...(legacyBase ? { baseBoard: legacyBase } : {}),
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
  const sealedBase = state.baseBoard
    ? await sealBoard(state.baseBoard)
    : undefined;
  const dehydratedResult = sealedBase
    ? await dehydrateBoardBlobs(sealedBase)
    : undefined;
  const stored: ServerSyncState = {
    ...state,
    ...(dehydratedResult ? { baseBoard: dehydratedResult.board } : {}),
  };
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["sync_state", "boards", "blobs"], "readwrite");
    if (dehydratedResult && dehydratedResult.blobs.size > 0) {
      putBlobsInTx(tx.objectStore("blobs"), dehydratedResult.blobs);
    }
    tx.objectStore("sync_state").put(stored, state.serverId);
    // Drop legacy duplicate boards["cloud-base:<serverId>"] now that sync_state stores the CAS baseBoard.
    tx.objectStore("boards").delete("cloud-base:" + state.serverId);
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
  void gcUnreferencedBlobs().catch(() => {});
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
      let excess = countReq.result - MAX_CACHED_SYNC_OBJECTS;
      if (excess <= 0) return;
      const cursorReq = store.index("updatedAt").openCursor(null, "next");
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || excess <= 0) return;
        cursor.delete();
        excess--;
        if (excess > 0) cursor.continue();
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
  const sealedFragment = await sealBoard(value.fragment);
  const { board: dehydratedFragment, blobs } =
    await dehydrateBoardBlobs(sealedFragment);
  const stored: CanvasClipboard = {
    ...value,
    fragment: dehydratedFragment,
  };
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["boards", "blobs"], "readwrite");
    if (blobs.size > 0) putBlobsInTx(tx.objectStore("blobs"), blobs);
    tx.objectStore("boards").put(stored, "cut-clipboard");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function clearCanvasClipboard(): Promise<void> {
  await idbDelete("boards", "cut-clipboard");
  void gcUnreferencedBlobs().catch(() => {});
}

export async function readCanvasClipboard(): Promise<
  CanvasClipboard | undefined
> {
  const db = await openDatabase();
  const copy = await idbGet<CanvasClipboard>("boards", "cut-clipboard");
  if (!copy) return undefined;
  const liveFragment = await rehydrateBoardBlobs(db, {
    version: 1 as const,
    ...copy.fragment,
  });
  return {
    ...copy,
    fragment: migrateBoard(liveFragment),
  };
}

export async function gcUnreferencedBlobs(
  graceMs = DEFAULT_BLOB_GC_GRACE_MS,
): Promise<number> {
  const db = await openDatabase();
  const referenced = new Set<string>();
  let deleted = 0;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(
      ["boards", "sync_state", "recovery_history", "blobs"],
      "readwrite",
    );
    let pendingScans = 3;
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      try {
        tx.abort();
      } catch {}
      reject(err);
    };
    const onScanDone = () => {
      if (--pendingScans > 0 || settled) return;
      const cutoff = Date.now() - graceMs;
      const blobCursorReq = tx.objectStore("blobs").openCursor();
      blobCursorReq.onsuccess = () => {
        const cursor = blobCursorReq.result;
        if (!cursor) return;
        const record = cursor.value as StoredBlobRecord | undefined;
        const hash = String(cursor.key);
        if (!referenced.has(hash) && (record?.updatedAt || 0) <= cutoff) {
          cursor.delete();
          deleted++;
        }
        cursor.continue();
      };
      blobCursorReq.onerror = () => fail(blobCursorReq.error);
    };

    const boardsCursor = tx.objectStore("boards").openCursor();
    boardsCursor.onsuccess = () => {
      const cursor = boardsCursor.result;
      if (!cursor) {
        onScanDone();
        return;
      }
      const key = String(cursor.key);
      if (
        key === "main" ||
        key === "cloud-recovery" ||
        key.startsWith("cloud-base:")
      ) {
        collectBoardBlobHashes(cursor.value, referenced);
      } else if (key === "cut-clipboard") {
        collectBoardBlobHashes(
          (cursor.value as CanvasClipboard | undefined)?.fragment,
          referenced,
        );
      }
      cursor.continue();
    };
    boardsCursor.onerror = () => fail(boardsCursor.error);

    const syncCursor = tx.objectStore("sync_state").openCursor();
    syncCursor.onsuccess = () => {
      const cursor = syncCursor.result;
      if (!cursor) {
        onScanDone();
        return;
      }
      collectBoardBlobHashes(
        (cursor.value as ServerSyncState | undefined)?.baseBoard,
        referenced,
      );
      cursor.continue();
    };
    syncCursor.onerror = () => fail(syncCursor.error);

    const recCursor = tx.objectStore("recovery_history").openCursor();
    recCursor.onsuccess = () => {
      const cursor = recCursor.result;
      if (!cursor) {
        onScanDone();
        return;
      }
      collectBoardBlobHashes(
        (cursor.value as RecoveryEntry | undefined)?.board,
        referenced,
      );
      cursor.continue();
    };
    recCursor.onerror = () => fail(recCursor.error);

    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      if (!settled) reject(tx.error);
    };
    tx.onabort = () => {
      if (!settled) reject(tx.error);
    };
  });
  return deleted;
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
  gcUnreferencedBlobs,
};
