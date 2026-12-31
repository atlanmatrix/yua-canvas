import {
  diffAndMergeBoards,
  hashBoardBlobs,
  type CanvasConflict,
} from "../features/cloud/canvasMerge";
import { semanticMergeEqual } from "../features/cloud/canvasMergeHelpers";
import {
  readBoardWithMeta,
  saveRecoverySnapshot,
  saveViewState,
  writeBoardAtomic,
  type Board,
  type Navigation,
  type View,
} from ".";

export const TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

const SYNC_CHANNEL_NAME = "yua-canvas:sync";
import { LOCAL_STORE_KEYS, writeLocalJson } from "./localStore";
const SYNC_SIGNAL_KEY = LOCAL_STORE_KEYS.syncSignal;
const LOCAL_LOCK_NAME = "yua-canvas:local-write";

export type LocalConflictSession = {
  status: "conflict";
  localBoard: Board;
  remoteBoard: Board;
  baseMerged: Board;
  conflicts: CanvasConflict[];
  autoMergedCount: number;
  targetVersion: number;
};

export type SaveLocalResult =
  | { status: "saved"; board: Board; localVersion: number }
  | { status: "merged"; board: Board; localVersion: number; autoMergedCount: number }
  | LocalConflictSession;

type SyncSignalMessage =
  | {
      type: "board-committed";
      tabId: string;
      localVersion: number;
      ts: number;
      nonce?: string;
    }
  | {
      type: "cloud-progress";
      tabId: string;
      payload: unknown;
      ts: number;
      nonce?: string;
    }
  | {
      type: "cloud-remote-head";
      tabId: string;
      serverId: string;
      head: {
        protocol_version?: number;
        revision: number;
        manifest_hash: string | null;
        updated_at: string | null;
        changed?: boolean;
      };
      ts: number;
      nonce?: string;
    }
  | {
      type: "cloud-ws-status";
      tabId: string;
      serverId: string;
      connected: boolean;
      ts: number;
      nonce?: string;
    };

let localQueue: Promise<unknown> = Promise.resolve();

async function withLocalWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  if (
    typeof navigator !== "undefined" &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    return navigator.locks.request(LOCAL_LOCK_NAME, fn);
  }
  const prev = localQueue;
  let release!: () => void;
  localQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

class LocalSyncCoordinator {
  private knownVersion = 0;
  private knownBoard: Board | undefined;
  private savedSourceBoard: Board | undefined;
  private lastAdoptedBoard: Board | undefined;
  private channel: BroadcastChannel | null = null;

  constructor() {
    if (typeof BroadcastChannel !== "undefined") {
      try {
        this.channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      } catch {
        this.channel = null;
      }
    }
  }

  private emitSignal(msg: SyncSignalMessage) {
    const tagged = { ...msg, nonce: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
    try {
      this.channel?.postMessage(tagged);
    } catch {}
    try {
      writeLocalJson(SYNC_SIGNAL_KEY, tagged);
    } catch {}
  }

  private subscribeSignals(handler: (msg: SyncSignalMessage) => void): () => void {
    const handleRaw = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const msg = raw as SyncSignalMessage;
      if (msg.tabId !== TAB_ID) {
        handler(msg);
      }
    };
    const onMessage = (e: MessageEvent) => handleRaw(e.data);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SYNC_SIGNAL_KEY || !e.newValue) return;
      try {
        handleRaw(JSON.parse(e.newValue));
      } catch {}
    };
    this.channel?.addEventListener("message", onMessage);
    if (typeof window !== "undefined") {
      window.addEventListener("storage", onStorage);
    }
    return () => {
      this.channel?.removeEventListener("message", onMessage);
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", onStorage);
      }
    };
  }

  broadcastCloudProgress(payload: unknown) {
    this.emitSignal({
      type: "cloud-progress",
      tabId: TAB_ID,
      payload,
      ts: Date.now(),
    });
  }

  subscribeCloudProgress(listener: (tabId: string, payload: unknown) => void): () => void {
    return this.subscribeSignals((msg) => {
      if (msg.type === "cloud-progress") {
        listener(msg.tabId, msg.payload);
      }
    });
  }

  broadcastRemoteHead(
    serverId: string,
    head: {
      protocol_version?: number;
      revision: number;
      manifest_hash: string | null;
      updated_at: string | null;
      changed?: boolean;
    },
  ) {
    this.emitSignal({
      type: "cloud-remote-head",
      tabId: TAB_ID,
      serverId,
      head,
      ts: Date.now(),
    });
  }

  subscribeRemoteHead(
    listener: (
      serverId: string,
      head: {
        protocol_version?: number;
        revision: number;
        manifest_hash: string | null;
        updated_at: string | null;
        changed?: boolean;
      },
    ) => void,
  ): () => void {
    return this.subscribeSignals((msg) => {
      if (msg.type === "cloud-remote-head" && msg.head) {
        listener(msg.serverId, msg.head);
      }
    });
  }

  broadcastWsStatus(serverId: string, connected: boolean) {
    this.emitSignal({
      type: "cloud-ws-status",
      tabId: TAB_ID,
      serverId,
      connected,
      ts: Date.now(),
    });
  }

  subscribeWsStatus(
    listener: (serverId: string, connected: boolean) => void,
  ): () => void {
    return this.subscribeSignals((msg) => {
      if (msg.type === "cloud-ws-status") {
        listener(msg.serverId, Boolean(msg.connected));
      }
    });
  }

  init(board: Board | undefined, localVersion: number) {
    this.knownBoard = board;
    this.savedSourceBoard = board;
    this.lastAdoptedBoard = board;
    this.knownVersion = localVersion;
  }

  getKnownVersion(): number {
    return this.knownVersion;
  }

  getKnownBoard(): Board | undefined {
    return this.knownBoard;
  }

  markBoardAdopted(board: Board, localVersion: number) {
    this.knownBoard = board;
    this.savedSourceBoard = board;
    this.lastAdoptedBoard = board;
    this.knownVersion = localVersion;
  }

  syncNormalizedBoard(normalized: Board, raw: Board) {
    if (normalized === raw) return;
    if (this.knownBoard === raw || this.savedSourceBoard === raw) {
      this.savedSourceBoard = normalized;
    }
  }

  isBoardAlreadySaved(board: Board): boolean {
    return board === this.knownBoard || board === this.savedSourceBoard;
  }

  async saveViewOnly(board: Board, view?: View, navigation?: Navigation): Promise<void> {
    await saveViewState(board, view, navigation);
  }

  async saveLocalBoardSafe(
    board: Board,
    view?: View,
    navigation?: Navigation,
  ): Promise<SaveLocalResult> {
    return withLocalWriteLock(async () => {
      const attempt = await writeBoardAtomic({
        board,
        view,
        navigation,
        expectedLocalVersion: this.knownVersion,
        tabId: TAB_ID,
      });
      if (attempt.ok) {
        this.knownVersion = attempt.localVersion;
        this.knownBoard = attempt.board;
        this.savedSourceBoard = board;
        this.emitSignal({
          type: "board-committed",
          tabId: TAB_ID,
          localVersion: attempt.localVersion,
          ts: Date.now(),
        });
        return {
          status: "saved",
          board: attempt.board,
          localVersion: attempt.localVersion,
        };
      }

      const diskBoard = attempt.currentBoard;
      const diskVersion = attempt.currentMeta.localVersion;
      if (!diskBoard) {
        const forced = await writeBoardAtomic({
          board,
          view,
          navigation,
          force: true,
          tabId: TAB_ID,
        });
        if (!forced.ok) throw Error("写入本地工作区失败");
        this.knownVersion = forced.localVersion;
        this.knownBoard = forced.board;
        this.savedSourceBoard = board;
        this.emitSignal({
          type: "board-committed",
          tabId: TAB_ID,
          localVersion: forced.localVersion,
          ts: Date.now(),
        });
        return {
          status: "saved",
          board: forced.board,
          localVersion: forced.localVersion,
        };
      }

      const base = this.knownBoard;
      const diffed = await diffAndMergeBoards(base, diskBoard, board, {
        autoMergeDisjoint: true,
      });
      if (diffed.conflicts.length > 0) {
        await saveRecoverySnapshot(board, "local-tab-conflict");
        return {
          status: "conflict",
          localBoard: board,
          remoteBoard: diskBoard,
          baseMerged: diffed.merged,
          conflicts: diffed.conflicts,
          autoMergedCount: diffed.autoMergedCount,
          targetVersion: diskVersion,
        };
      }

      const mergedWrite = await writeBoardAtomic({
        board: diffed.merged,
        view,
        navigation,
        expectedLocalVersion: diskVersion,
        tabId: TAB_ID,
      });
      if (!mergedWrite.ok) {
        await saveRecoverySnapshot(board, "local-tab-conflict");
        return {
          status: "conflict",
          localBoard: board,
          remoteBoard: mergedWrite.currentBoard || diskBoard,
          baseMerged: diffed.merged,
          conflicts: diffed.conflicts,
          autoMergedCount: diffed.autoMergedCount,
          targetVersion: mergedWrite.currentMeta.localVersion,
        };
      }

      this.knownVersion = mergedWrite.localVersion;
      this.knownBoard = mergedWrite.board;
      this.savedSourceBoard = mergedWrite.board;
      this.lastAdoptedBoard = mergedWrite.board;
      this.emitSignal({
        type: "board-committed",
        tabId: TAB_ID,
        localVersion: mergedWrite.localVersion,
        ts: Date.now(),
      });
      return {
        status: "merged",
        board: mergedWrite.board,
        localVersion: mergedWrite.localVersion,
        autoMergedCount: diffed.autoMergedCount,
      };
    });
  }

  async writeAdoptedBoard(
    board: Board,
    view?: View,
    navigation?: Navigation,
  ): Promise<{ localVersion: number; board: Board }> {
    return withLocalWriteLock(async () => {
      const res = await writeBoardAtomic({
        board,
        view,
        navigation,
        force: true,
        tabId: TAB_ID,
      });
      if (!res.ok) throw Error("保存同步画布失败");
      this.markBoardAdopted(res.board, res.localVersion);
      this.savedSourceBoard = board;
      this.emitSignal({
        type: "board-committed",
        tabId: TAB_ID,
        localVersion: res.localVersion,
        ts: Date.now(),
      });
      return { localVersion: res.localVersion, board: res.board };
    });
  }

  subscribeExternalUpdates(handlers: {
    getCurrentBoard: () => Board;
    getCurrentView: () => View | undefined;
    getCurrentNavigation: () => Navigation | undefined;
    onAdopt: (board: Board, localVersion: number) => void;
    onConflict: (session: LocalConflictSession) => void;
  }): () => void {
    let checking = false;
    let queued = false;

    const reconcileExternal = async () => {
      if (checking) {
        queued = true;
        return;
      }
      checking = true;
      try {
        await withLocalWriteLock(async () => {
          const { board: diskBoard, meta } = await readBoardWithMeta();
          if (!diskBoard || meta.localVersion <= this.knownVersion) return;

          const current = handlers.getCurrentBoard();
          const base = this.knownBoard;
          const blobs = await hashBoardBlobs(current);
          if (base) await hashBoardBlobs(base, blobs);
          await hashBoardBlobs(diskBoard, blobs);

          const unchangedLocally =
            !base ||
            current === base ||
            semanticMergeEqual(current, base, blobs);
          if (unchangedLocally) {
            if (handlers.getCurrentBoard() !== current) {
              queued = true;
              return;
            }
            this.markBoardAdopted(diskBoard, meta.localVersion);
            handlers.onAdopt(diskBoard, meta.localVersion);
            return;
          }

          if (semanticMergeEqual(current, diskBoard, blobs)) {
            if (handlers.getCurrentBoard() !== current) {
              queued = true;
              return;
            }
            this.markBoardAdopted(diskBoard, meta.localVersion);
            handlers.onAdopt(diskBoard, meta.localVersion);
            return;
          }

          const diffed = await diffAndMergeBoards(base, diskBoard, current, {
            autoMergeDisjoint: true,
          });
          if (handlers.getCurrentBoard() !== current) {
            queued = true;
            return;
          }
          if (diffed.conflicts.length > 0) {
            await saveRecoverySnapshot(current, "local-tab-conflict");
            this.knownVersion = meta.localVersion;
            this.knownBoard = diskBoard;
            this.savedSourceBoard = undefined;
            handlers.onConflict({
              status: "conflict",
              localBoard: current,
              remoteBoard: diskBoard,
              baseMerged: diffed.merged,
              conflicts: diffed.conflicts,
              autoMergedCount: diffed.autoMergedCount,
              targetVersion: meta.localVersion,
            });
            return;
          }

          const mergedWrite = await writeBoardAtomic({
            board: diffed.merged,
            view: handlers.getCurrentView(),
            navigation: handlers.getCurrentNavigation(),
            expectedLocalVersion: meta.localVersion,
            tabId: TAB_ID,
          });
          if (!mergedWrite.ok) {
            queued = true;
            return;
          }
          this.markBoardAdopted(mergedWrite.board, mergedWrite.localVersion);
          this.emitSignal({
            type: "board-committed",
            tabId: TAB_ID,
            localVersion: mergedWrite.localVersion,
            ts: Date.now(),
          });
          handlers.onAdopt(mergedWrite.board, mergedWrite.localVersion);
        });
      } finally {
        checking = false;
        if (queued) {
          queued = false;
          void reconcileExternal();
        }
      }
    };

    const handleSignal = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const msg = raw as SyncSignalMessage;
      if (
        msg.type === "board-committed" &&
        msg.tabId !== TAB_ID &&
        msg.localVersion > this.knownVersion
      ) {
        void reconcileExternal();
      }
    };

    const onMessage = (e: MessageEvent) => handleSignal(e.data);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SYNC_SIGNAL_KEY || !e.newValue) return;
      try {
        handleSignal(JSON.parse(e.newValue));
      } catch {}
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void reconcileExternal();
      }
    };

    this.channel?.addEventListener("message", onMessage);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      this.channel?.removeEventListener("message", onMessage);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }
}

export const localSyncCoordinator = new LocalSyncCoordinator();
