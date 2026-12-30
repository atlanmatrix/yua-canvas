import { getCloudRetryDelayMs, getCloudSyncDebounceMs } from "../../shared/runtimeConfig";
import { ModalBackdrop } from "../../shared/ModalBackdrop";
import { readLocalJson, readLocalString, removeLocalKey, writeLocalJson } from "../../data/localStore";
import { locale, t as tr } from "../../shared/i18n";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  Download,
  LogOut,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "../../shared/icons";
const ConflictResolver = lazy(() =>
  import("./ConflictResolver").then((m) => ({ default: m.ConflictResolver })),
);
import { cloudClient, CloudError } from "./cloud";
import { localSyncCoordinator } from "../../data/localSyncCoordinator";
import {
  beginServerLogin,
  completeServerLogin,
  OFFICIAL_SERVER_ID,
  pendingCallbackServerId,
  readCachedServerUser,
  serverApiBase,
  serverUserCacheKey,
  writeCachedServerUser,
  type OfficialUser,
} from "./officialAuth";
import { resolveOriginUrl, UserAvatar } from "./UserAvatar";
import {
  clearSyncState,
  exportBoard,
  listRecoverySnapshots,
  readRecoverySnapshot,
  saveRecoverySnapshot,
  type Board,
  type Navigation,
  type RecoverySummary,
  type View,
} from "../../data";
import {
  embedBoardViews,
  resolveAdoptedNavigation,
} from "../../data/workspaceViewport";
import {
  isActiveSyncPhase,
  syncPhaseLabel,
  SyncEngine,
  withCloudSyncLock,
  type HeadResponse,
  type ResolverSessionData,
  type SyncBaseline,
  type SyncProgress,
} from "./syncEngine";
import { CanvasSyncRealtimeClient, type RemoteHeadEvent } from "./syncRealtime";

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function linkedTimeoutSignal(parent: AbortSignal, ms: number) {
  if (
    typeof AbortSignal.any === "function" &&
    typeof AbortSignal.timeout === "function"
  )
    return {
      signal: AbortSignal.any([parent, AbortSignal.timeout(ms)]),
      cleanup: () => {},
    };
  const ctrl = new AbortController();
  const onParent = () => ctrl.abort(parent.reason);
  if (parent.aborted) ctrl.abort(parent.reason);
  else parent.addEventListener("abort", onParent, { once: true });
  const timer = setTimeout(
    () => ctrl.abort(new DOMException("Timeout", "TimeoutError")),
    ms,
  );
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      parent.removeEventListener("abort", onParent);
    },
  };
}

function baseline(META: string): SyncBaseline | null {
  try {
    return readLocalJson<SyncBaseline>(META);
  } catch {
    return null;
  }
}
function formatSyncTime(iso?: string | null): string {
  if (!iso) return tr("尚未同步");
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString(locale(), {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function CloudPanel({
  board,
  ready,
  restore,
  getWorkspaceNav,
  server,
  selected,
  onSelected,
  visible,
  onClose,
  onAttention,
  onProgress,
  onUserChange,
  onEdit,
  onDelete,
  portalTarget,
  embedded = false,
}: {
  board: Board;
  ready: boolean;
  restore: (b: Board, view?: View, navigation?: Navigation) => void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation };
  server: { id: string; name: string; origin: string };
  selected: boolean;
  onSelected: (value: boolean) => void;
  visible: boolean;
  onClose: () => void;
  onAttention?: (alert: boolean) => void;
  onProgress?: (progress: SyncProgress) => void;
  onUserChange?: (user: OfficialUser | null) => void;
  onEdit?: () => void;
  onDelete?: () => void;
  portalTarget?: HTMLElement | null;
  embedded?: boolean;
}) {
  const controller = useRef(new AbortController());
  const logoutButton = useRef<HTMLButtonElement>(null);
  const selection = useRef(selected);
  selection.current = selected;
  const official = server.id === OFFICIAL_SERVER_ID;
  void official;
  const { api, authKey } = useMemo(
    () =>
      cloudClient(server.origin, () => controller.current.signal, {
        apiBase: serverApiBase(server.origin),
        envelope: true,
      }),
    [server.origin],
  );
  useEffect(() => {
    controller.current.abort();
    controller.current = new AbortController();
    return () => controller.current.abort();
  }, [selected]);
  const META = "yua-cloud-baseline:" + server.id;
  const open = visible;
  const [user, setUser] = useState<OfficialUser | null>(() =>
    readCachedServerUser(server.origin),
  ),
    [available, setAvailable] = useState(false),
    [checking, setChecking] = useState(true),
    [connection, setConnection] = useState<"checking" | "connected" | "failed">(
      "checking",
    ),
    [confirmLogout, setConfirmLogout] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [refreshVersion, setRefreshVersion] = useState(0),
    [status, setStatus] = useState(""),
    [conflict, setConflict] = useState(false),
    [busy, setBusy] = useState(false),
    [loggingIn, setLoggingIn] = useState(false),
    [syncError, setSyncError] = useState(false),
    [lastSyncedAt, setLastSyncedAt] = useState<string | null>(
      () => baseline(META)?.syncedAt || null,
    ),
    [remoteRevision, setRemoteRevision] = useState<number | null>(null),
    [remoteUpdatedAt, setRemoteUpdatedAt] = useState<string | null>(null),
    [dataUrl, setDataUrl] = useState<string | null>(null),
    [recoveries, setRecoveries] = useState<RecoverySummary[]>([]),
    [showRecoveries, setShowRecoveries] = useState(false),
    [conflictInfo, setConflictInfo] = useState<Record<string, any> | null>(null),
    [resolverSession, setResolverSession] = useState<ResolverSessionData | null>(
      null,
    ),
    [progress, setProgress] = useState<SyncProgress>(() => ({
      serverId: server.id,
      serverName: server.name,
      phase: "idle",
      updatedAt: Date.now(),
    }));
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onUserChangeRef = useRef(onUserChange);
  onUserChangeRef.current = onUserChange;
  const probedTokenRef = useRef<string | null>(null);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const precomputedSession = useRef<ResolverSessionData | null>(null);
  const remoteWaitingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [protocol, setProtocol] = useState<"unknown" | "v1" | "v2">("unknown");
  const remoteRevisionRef = useRef<number | null>(remoteRevision);
  remoteRevisionRef.current = remoteRevision;
  const wsConnectedRef = useRef(false);
  const pollFailureStreakRef = useRef(0);
  const userRef = useRef<OfficialUser | null>(user);
  userRef.current = user;
  const pendingHeadRef = useRef<HeadResponse | null>(null);
  const reschedulePollRef = useRef<(() => void) | null>(null);
  const applyUser = (next: OfficialUser | null) => {
    setUser(next);
    writeCachedServerUser(server.origin, next);
  };
  useEffect(() => {
    onUserChangeRef.current?.(user);
  }, [user]);
  const prevServerRef = useRef({ id: server.id, origin: server.origin });
  useEffect(() => {
    if (
      prevServerRef.current.id !== server.id ||
      prevServerRef.current.origin !== server.origin
    ) {
      prevServerRef.current = { id: server.id, origin: server.origin };
      probedTokenRef.current = null;
      setUser(readCachedServerUser(server.origin));
    }
  }, [server.id, server.origin]);
  useEffect(() => {
    const userKey = serverUserCacheKey(server.origin);
    const onStorage = (e: StorageEvent) => {
      if (e.key !== authKey && e.key !== userKey && e.key !== null) return;
      let token: string | null = null;
      try {
        token = readLocalString(authKey);
      } catch {}
      if (!token) {
        probedTokenRef.current = null;
        setUser(null);
        return;
      }
      setUser(readCachedServerUser(server.origin));
      const tokenSig = `${server.id}:${token}`;
      if (probedTokenRef.current !== tokenSig) {
        probedTokenRef.current = null;
        setRefreshVersion((v) => v + 1);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [authKey, server.id, server.origin]);

  function reportProgress(next: SyncProgress, broadcast = true) {
    progressRef.current = next;
    setProgress(next);
    onProgressRef.current?.(next);
    if (broadcast) {
      localSyncCoordinator.broadcastCloudProgress(next);
    }
  }

  useEffect(() => {
    reportProgress(
      {
        serverId: server.id,
        serverName: server.name,
        phase: "idle",
        updatedAt: Date.now(),
      },
      false,
    );
  }, [server.id, server.name]);

  const refreshRecoveries = () => {
    void listRecoverySnapshots()
      .then(setRecoveries)
      .catch(() => {});
  };
  useEffect(() => {
    if (open) refreshRecoveries();
  }, [open]);
  useEffect(() => {
    setLastSyncedAt(baseline(META)?.syncedAt || null);
  }, [META]);
  useEffect(() => {
    onAttention?.(selected && (conflict || syncError));
  }, [selected, conflict, syncError, onAttention]);
  useEffect(() => {
    if (!selected && !state.current.busy && !conflict && !syncError) {
      if (progressRef.current.phase !== "idle") {
        reportProgress(
          {
            serverId: server.id,
            serverName: server.name,
            phase: "idle",
            updatedAt: Date.now(),
          },
          false,
        );
      }
    }
  }, [selected, conflict, syncError, server.id, server.name]);
  useEffect(() => {
    return localSyncCoordinator.subscribeCloudProgress((_tabId, payload) => {
      if (!payload || typeof payload !== "object") return;
      const remote = payload as Partial<SyncProgress>;
      if (remote.serverId !== server.id || !remote.phase) return;
      if (state.current.busy) return;
      if (isActiveSyncPhase(remote.phase)) {
        if (remoteWaitingTimer.current) {
          clearTimeout(remoteWaitingTimer.current);
        }
        reportProgress(
          {
            serverId: server.id,
            serverName: server.name,
            phase: "waiting-client",
            updatedAt: Date.now(),
          },
          false,
        );
        remoteWaitingTimer.current = setTimeout(() => {
          remoteWaitingTimer.current = null;
          if (!state.current.busy && progressRef.current.phase === "waiting-client") {
            reportProgress(
              {
                serverId: server.id,
                serverName: server.name,
                phase: selection.current ? "synced" : "idle",
                updatedAt: Date.now(),
              },
              false,
            );
          }
        }, 15000);
      } else if (progressRef.current.phase === "waiting-client") {
        if (remoteWaitingTimer.current) {
          clearTimeout(remoteWaitingTimer.current);
          remoteWaitingTimer.current = null;
        }
        reportProgress(
          {
            serverId: server.id,
            serverName: server.name,
            phase: remote.phase === "synced" && selection.current ? "synced" : "idle",
            updatedAt: Date.now(),
          },
          false,
        );
      }
    });
  }, [server.id, server.name]);
  useEffect(() => {
    if (pendingCallbackServerId() !== server.id) return;
    let active = true;
    setLoggingIn(true);
    completeServerLogin(server.id)
      .then((res) => {
        if (!active || !res?.user) return;
        applyUser(res.user);
        setAvailable(true);
        setConnection("connected");
        setSyncError(false);
        setStatus("登录成功，可开启自动同步或手动上传");
      })
      .catch((e) => active && error(e))
      .finally(() => active && setLoggingIn(false));
    return () => {
      active = false;
    };
  }, [server.id]);
  useEffect(() => {
    if (embedded || !open || confirmLogout || resolverSession) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [embedded, open, confirmLogout, resolverSession, onClose]);
  const current = useRef(board),
    apply = useRef(restore),
    getWorkspaceNavRef = useRef(getWorkspaceNav),
    state = useRef<{ busy: boolean; conflict: boolean }>({
      busy: false,
      conflict: false,
    });
  current.current = board;
  apply.current = restore;
  getWorkspaceNavRef.current = getWorkspaceNav;

  function clearConflict() {
    state.current.conflict = false;
    setConflict(false);
    setConflictInfo(null);
    precomputedSession.current = null;
  }

  const engine = useMemo(
    () =>
      new SyncEngine({
        server,
        signal: () => controller.current.signal,
        getBoard: () => current.current,
        isAllowed: (manual) =>
          !controller.current.signal.aborted && (manual || selection.current),
        adoptBoard: async (next) => {
          const currentNav = getWorkspaceNavRef.current?.();
          const resolved = resolveAdoptedNavigation(
            next,
            currentNav?.view,
            currentNav?.navigation,
          );
          const adopted = await localSyncCoordinator.writeAdoptedBoard(
            next,
            resolved.view,
            resolved.navigation,
          );
          apply.current(adopted.board, resolved.view, resolved.navigation);
          return adopted.board;
        },
        getLegacyBaseline: () => baseline(META),
        writeLegacyBaseline: (b) => {
          writeLocalJson(META, b);
        },
        setRemoteMeta: (rev, updated, nextDataUrl) => {
          remoteRevisionRef.current = rev;
          setRemoteRevision(rev);
          setRemoteUpdatedAt(updated);
          if (nextDataUrl) setDataUrl(nextDataUrl);
        },
        setLastSyncedAt: (syncedAt) => setLastSyncedAt(syncedAt),
        setStatus: (msg) => setStatus(msg),
        setProgress: (next) => reportProgress(next, true),
        setConflictState: (details, session) => {
          state.current.conflict = true;
          setConflict(true);
          setConflictInfo(details);
          if (session) precomputedSession.current = session;
        },
        clearConflictState: () => clearConflict(),
        clearErrorState: () => setSyncError(false),
        refreshRecoveries,
        onProtocolDetected: (next) => setProtocol(next),
      }),
    [server.id, server.name, server.origin],
  );
  useEffect(() => {
    setProtocol("unknown");
  }, [engine]);

  function error(e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") {
      if (isActiveSyncPhase(progressRef.current.phase)) {
        reportProgress(
          {
            serverId: server.id,
            serverName: server.name,
            phase: state.current.conflict
              ? "conflict"
              : syncError
                ? "error"
                : selection.current
                  ? "synced"
                  : "idle",
            updatedAt: Date.now(),
          },
          true,
        );
      }
      return;
    }
    const message =
      e instanceof DOMException && e.name === "TimeoutError"
        ? "云端请求超时，请稍后重试"
        : e instanceof Error
          ? e.message
          : "同步失败";
    setSyncError(true);
    setStatus(message);
    if (e instanceof CloudError && e.status === 409) {
      state.current.conflict = true;
      setConflict(true);
      const details =
        e.details && typeof e.details === "object"
          ? (e.details as Record<string, any>)
          : null;
      setConflictInfo(details);
      precomputedSession.current = null;
      if (typeof details?.remote_revision === "number") {
        setRemoteRevision(details.remote_revision);
      }
      if (typeof details?.remote_updated_at === "string") {
        setRemoteUpdatedAt(details.remote_updated_at);
      }
      reportProgress(
        {
          serverId: server.id,
          serverName: server.name,
          phase: "conflict",
          detail: message,
          updatedAt: Date.now(),
        },
        true,
      );
      return;
    }
    reportProgress(
      {
        serverId: server.id,
        serverName: server.name,
        phase: !navigator.onLine ? "offline" : "error",
        detail: message,
        updatedAt: Date.now(),
      },
      true,
    );
  }

  async function lock(fn: () => Promise<void>): Promise<boolean> {
    if (state.current.busy) return true;
    state.current.busy = true;
    setBusy(true);
    if (remoteWaitingTimer.current) {
      clearTimeout(remoteWaitingTimer.current);
      remoteWaitingTimer.current = null;
    }
    let succeeded = false;
    try {
      await withCloudSyncLock(
        controller.current.signal,
        () => {
          setStatus("等待其它客户端中");
          reportProgress(
            {
              serverId: server.id,
              serverName: server.name,
              phase: "waiting-client",
              updatedAt: Date.now(),
            },
            false,
          );
        },
        fn,
      );
      succeeded = true;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        succeeded = true;
      }
      error(e);
    } finally {
      state.current.busy = false;
      setBusy(false);
    }
    const queued = pendingHeadRef.current;
    const queuedUser = userRef.current;
    if (queued) {
      pendingHeadRef.current = null;
      const knownRev = remoteRevisionRef.current ?? 0;
      const stale =
        queued.revision <= 0 ||
        queued.revision < knownRev ||
        (queued.changed === false && queued.revision <= knownRev);
      if (
        !stale &&
        queuedUser &&
        selection.current &&
        !state.current.conflict &&
        !controller.current.signal.aborted
      ) {
        queueMicrotask(() => {
          const latestKnown = remoteRevisionRef.current ?? 0;
          if (
            !selection.current ||
            state.current.conflict ||
            state.current.busy ||
            queued.revision <= 0 ||
            queued.revision < latestKnown ||
            (queued.changed === false && queued.revision <= latestKnown)
          ) {
            return;
          }
          void lock(() =>
            engine.reconcileWithHead(
              queuedUser.owner_id,
              true,
              state.current.conflict,
              queued,
            ),
          );
        });
      }
    }
    return succeeded;
  }

  function applySessionMeta(d: any) {
    const ws =
      d?.workspace && typeof d.workspace === "object" ? d.workspace : null;
    const rev =
      typeof ws?.revision === "number"
        ? ws.revision
        : typeof d?.revision === "number"
          ? d.revision
          : null;
    const updated =
      ws && "updated_at" in ws
        ? (ws.updated_at ?? null)
        : d && "updated_at" in d
          ? (d.updated_at ?? null)
          : null;
    if (rev !== null && rev > 0) {
      remoteRevisionRef.current = rev;
      setRemoteRevision(rev);
    } else if (d && "workspace" in d && d.workspace === null) {
      remoteRevisionRef.current = null;
      setRemoteRevision(null);
    }
    if (ws || (d && "updated_at" in d)) setRemoteUpdatedAt(updated);
    else if (d && "workspace" in d && d.workspace === null)
      setRemoteUpdatedAt(null);
    if (typeof d?.data_url === "string" && d.data_url) setDataUrl(d.data_url);
  }

  async function openConflictResolver() {
    if (state.current.busy || !user) return;
    const cached = precomputedSession.current;
    if (cached && cached.localBoard === current.current) {
      setResolverSession(cached);
      return;
    }
    state.current.busy = true;
    setBusy(true);
    try {
      reportProgress(
        {
          serverId: server.id,
          serverName: server.name,
          phase: "preparing",
          updatedAt: Date.now(),
        },
        false,
      );
      const result = await engine.resolveConflictDetails(
        conflictInfo,
        user.owner_id,
        remoteRevision,
        remoteUpdatedAt,
      );
      if (result.kind === "empty") {
        clearConflict();
        setSyncError(false);
        setStatus("云端暂无画布，可直接上传本地版本");
        reportProgress(
          {
            serverId: server.id,
            serverName: server.name,
            phase: selection.current ? "synced" : "idle",
            updatedAt: Date.now(),
          },
          true,
        );
        return;
      }
      if (result.kind === "auto-resolved") {
        clearConflict();
        setSyncError(false);
        return;
      }
      setResolverSession(result.session);
      reportProgress(
        {
          serverId: server.id,
          serverName: server.name,
          phase: "conflict",
          updatedAt: Date.now(),
        },
        false,
      );
    } catch (e) {
      error(e);
    } finally {
      state.current.busy = false;
      setBusy(false);
    }
  }

  async function applyResolvedBoard(resolvedBoard: Board) {
    if (!user || !resolverSession || state.current.busy) return;
    state.current.busy = true;
    setBusy(true);
    try {
      await saveRecoverySnapshot(current.current, "before-resolve", server.id);
      const ok = await engine.pushResolved(
        user.owner_id,
        resolverSession.remoteRevision,
        resolvedBoard,
      );
      if (ok) {
        clearConflict();
        setSyncError(false);
        setResolverSession(null);
      }
    } catch (e) {
      error(e);
      throw e;
    } finally {
      state.current.busy = false;
      setBusy(false);
    }
  }

  async function transfer(direction: "pull" | "upload") {
    if (!user) return;
    if (direction === "upload") {
      if (state.current.busy) return;
      state.current.busy = true;
      setBusy(true);
      let info: { hasRemote: boolean; revision: number };
      try {
        info = await engine.checkRemoteForManualUpload();
      } catch (e) {
        error(e);
        state.current.busy = false;
        setBusy(false);
        return;
      }
      state.current.busy = false;
      setBusy(false);
      if (
        info.hasRemote &&
        !confirm(
          tr("将以当前本地内容创建云端新版本，其他设备需要重新同步。继续？"),
        )
      )
        return;
      await lock(async () => {
        const currentNav = getWorkspaceNavRef.current?.();
        const prepared = currentNav
          ? embedBoardViews(current.current, currentNav.navigation)
          : current.current;
        if (
          await engine.manualUpload(
            user.owner_id,
            info.revision,
            prepared !== current.current ? prepared : undefined,
          )
        ) {
          clearConflict();
          setSyncError(false);
        }
      });
      return;
    }
    await lock(async () => {
      if (await engine.manualPull(user.owner_id)) {
        clearConflict();
        setSyncError(false);
      }
    });
  }

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    let storedToken: string | null = null;
    try {
      storedToken = readLocalString(authKey);
    } catch {}
    const tokenSig = storedToken ? `${server.id}:${storedToken}` : null;
    const needsBackgroundProbe = Boolean(
      tokenSig && online && probedTokenRef.current !== tokenSig,
    );
    if (!selected && !open && !needsBackgroundProbe) return;
    let active = true;
    setChecking(true);
    setAvailable(false);
    setConnection("checking");
    async function connect() {
      // Let a returning redirect store its token before the session probe.
      if (pendingCallbackServerId() === server.id) {
        await completeServerLogin(server.id).catch(() => null);
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (!online) throw Error("网络不可用，请联网后刷新连接状态");
          const { signal, cleanup } = linkedTimeoutSignal(
            controller.current.signal,
            10000,
          );
          let d: any;
          try {
            d = await api("/session", { signal });
          } finally {
            cleanup();
          }
          if (!active) return;
          if (tokenSig) probedTokenRef.current = tokenSig;
          setAvailable(true);
          setConnection("connected");
          setSyncError(false);
          applyUser(d.user);
          applySessionMeta(d);
          return;
        } catch (e) {
          if (!active || (e instanceof DOMException && e.name === "AbortError"))
            return;
          if (attempt === 2) {
            if (tokenSig && online) probedTokenRef.current = tokenSig;
            setConnection("failed");
            return;
          }
          const ok = await sleepAbortable(
            getCloudRetryDelayMs(attempt),
            controller.current.signal,
          );
          if (!active || !ok) return;
        }
      }
    }
    void connect().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [selected, open, refreshVersion, online, server.id, authKey]);
  useEffect(() => {
    if (!selected || !user || !ready) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const nextDelayMs = () => {
      if (wsConnectedRef.current) return 120_000;
      if (pollFailureStreakRef.current > 0) {
        return Math.min(120_000, 15_000 * 2 ** pollFailureStreakRef.current);
      }
      return 15_000;
    };
    const scheduleNext = () => {
      clearTimer();
      if (!active) return;
      timer = setTimeout(() => {
        void run(false);
      }, nextDelayMs());
    };
    reschedulePollRef.current = scheduleNext;
    const run = async (resetStreak: boolean) => {
      if (!active) return;
      clearTimer();
      if (resetStreak) {
        pollFailureStreakRef.current = 0;
      }
      const ok = await lock(() =>
        engine.reconcile(user.owner_id, true, state.current.conflict),
      );
      if (!active) return;
      pollFailureStreakRef.current = ok
        ? 0
        : Math.min(pollFailureStreakRef.current + 1, 4);
      scheduleNext();
    };
    const onWake = () => {
      void run(true);
    };
    void run(true);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);
    return () => {
      active = false;
      reschedulePollRef.current = null;
      clearTimer();
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
    };
  }, [selected, user, ready, engine]);
  useEffect(() => {
    wsConnectedRef.current = false;
    reschedulePollRef.current?.();
    if (!selected || !user || !ready || !online || protocol !== "v2") {
      return;
    }
    const client = new CanvasSyncRealtimeClient({
      serverId: server.id,
      origin: server.origin,
      getToken: () => readLocalString(authKey),
      getKnownHead: () => ({
        revision: remoteRevisionRef.current ?? undefined,
      }),
      onHead: (head: RemoteHeadEvent) => {
        const incoming: HeadResponse = {
          protocol_version: head.protocol_version ?? 2,
          revision: head.revision,
          manifest_hash: head.manifest_hash ?? null,
          updated_at: head.updated_at ?? null,
          changed: head.changed,
        };
        if (!selection.current || state.current.conflict) return;
        const knownRev = remoteRevisionRef.current ?? 0;
        if (
          incoming.revision <= 0 ||
          incoming.revision < knownRev ||
          (incoming.changed === false && incoming.revision <= knownRev)
        ) {
          return;
        }
        if (state.current.busy) {
          if (
            !pendingHeadRef.current ||
            incoming.revision >= pendingHeadRef.current.revision
          ) {
            pendingHeadRef.current = incoming;
          }
          return;
        }
        void lock(() =>
          engine.reconcileWithHead(
            user.owner_id,
            true,
            state.current.conflict,
            incoming,
          ),
        );
      },
      onStatusChange: (connected) => {
        wsConnectedRef.current = connected;
        if (connected) {
          pollFailureStreakRef.current = 0;
        }
        reschedulePollRef.current?.();
      },
    });
    const onOnline = () => {
      client.notifyOnline();
    };
    window.addEventListener("online", onOnline);
    client.start();
    return () => {
      window.removeEventListener("online", onOnline);
      client.stop();
      wsConnectedRef.current = false;
      pendingHeadRef.current = null;
      reschedulePollRef.current?.();
    };
  }, [
    selected,
    user,
    ready,
    online,
    protocol,
    server.id,
    server.origin,
    authKey,
    engine,
  ]);
  useEffect(() => {
    if (!selected || !user || !ready) return;
    const timer = setTimeout(() => {
      pollFailureStreakRef.current = 0;
      void lock(() =>
        engine.reconcile(user.owner_id, false, state.current.conflict),
      );
    }, getCloudSyncDebounceMs());
    return () => clearTimeout(timer);
  }, [board, selected, user, ready, engine]);
  const download = async (b: Board, name: string) => {
    const url = URL.createObjectURL(
      new Blob([await exportBoard(b)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  async function downloadRecoveryEntry(id: string) {
    const entry = await readRecoverySnapshot(id);
    if (!entry) return;
    await download(entry.board, tr("本地恢复副本-{0}.json", id.slice(0, 10)));
  }
  async function restoreRecoveryEntry(id: string) {
    await lock(async () => {
      const entry = await readRecoverySnapshot(id);
      if (!entry) return;
      await saveRecoverySnapshot(current.current, "before-restore", server.id);
      const currentNav = getWorkspaceNavRef.current?.();
      const resolved = resolveAdoptedNavigation(
        entry.board,
        currentNav?.view,
        currentNav?.navigation,
      );
      const adopted = await localSyncCoordinator.writeAdoptedBoard(
        entry.board,
        resolved.view,
        resolved.navigation,
      );
      apply.current(adopted.board, resolved.view, resolved.navigation);
      refreshRecoveries();
      setStatus("已恢复本地副本");
    });
  }
  function login() {
    if (loggingIn) return;
    setLoggingIn(true);
    const currentNav = getWorkspaceNavRef.current?.();
    void beginServerLogin(server, () =>
      localSyncCoordinator.saveLocalBoardSafe(
        current.current,
        currentNav?.view,
        currentNav?.navigation,
      ),
    ).catch((e) => {
      setLoggingIn(false);
      error(e);
    });
  }
  function cancelLogout() {
    setConfirmLogout(false);
    requestAnimationFrame(() => logoutButton.current?.focus());
  }
  async function logout() {
    setConfirmLogout(false);
    await lock(async () => {
      await api("/logout", {
        method: "POST",
        body: "{}",
      });
      onSelected(false);
      removeLocalKey(authKey);
      removeLocalKey(META);
      probedTokenRef.current = null;
      applyUser(null);
      await clearSyncState(server.id).catch(() => {});
      setLastSyncedAt(null);
      setRemoteRevision(null);
      setRemoteUpdatedAt(null);
      setDataUrl(null);
      setConflictInfo(null);
      setResolverSession(null);
      clearConflict();
      setSyncError(false);
      setStatus("已退出，画布保留在本地");
      reportProgress(
        {
          serverId: server.id,
          serverName: server.name,
          phase: "idle",
          updatedAt: Date.now(),
        },
        true,
      );
    });
  }
  const dataPageHref = resolveOriginUrl(
    server.origin,
    dataUrl || "/connected-services/canvas",
  );
  const connectionLabel = tr(
    connection === "checking"
      ? "正在连接"
      : connection === "connected"
        ? "连接成功"
        : "三次连接失败",
  );
  const hasDeterminateProgress =
    typeof progress.completed === "number" &&
    typeof progress.total === "number" &&
    progress.total > 0;
  const renderPanelContent = (embedded: boolean) => (
    <section
      className={
        embedded
          ? "cloud-panel cloud-panel-embedded"
          : "modal compact cloud-panel"
      }
      inert={confirmLogout}
      role={embedded ? undefined : "dialog"}
      aria-modal={embedded ? undefined : "true"}
      aria-label={embedded ? tr("同步设置") : tr("云同步与分享")}
      onKeyDown={
        embedded
          ? undefined
          : (e) => {
              if (e.key === "Escape" && !confirmLogout) {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }
      }
    >
      <div className={embedded ? "cloud-embedded-heading" : "modal-heading"}>
        <h2 className="cloud-server-heading" aria-live="polite">
          <span
            className="cloud-status-dot"
            data-state={connection}
            role="img"
            aria-label={connectionLabel}
            title={connectionLabel}
          />
          <span>{server.name}</span>
        </h2>
        {!embedded && (
          <div className="cloud-heading-actions">
            {onEdit && (
              <button
                type="button"
                className="cloud-icon-button"
                disabled={busy}
                aria-label={tr("编辑服务器")}
                title={tr("编辑服务器")}
                onClick={onEdit}
              >
                <Pencil size={16} />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                className="cloud-icon-button"
                disabled={busy}
                aria-label={tr("删除服务器")}
                title={tr("删除服务器")}
                onClick={onDelete}
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              className="cloud-icon-button"
              aria-label={tr("关闭云同步")}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        )}
      </div>
              {status && (
                <p role="status" className="cloud-operation-status">
                  {tr(status)}
                </p>
              )}
              {isActiveSyncPhase(progress.phase) && (
                <div className="cloud-sync-progress">
                  <div className="cloud-progress-head">
                    <span>{tr(syncPhaseLabel(progress.phase))}</span>
                    {hasDeterminateProgress && (
                      <span>
                        {progress.completed}/{progress.total}
                      </span>
                    )}
                  </div>
                  <div
                    className="cloud-progress-bar"
                    role="progressbar"
                    aria-label={tr("同步进度")}
                    aria-valuemin={0}
                    aria-valuemax={hasDeterminateProgress ? progress.total : 100}
                    aria-valuenow={
                      hasDeterminateProgress
                        ? Math.min(progress.completed!, progress.total!)
                        : undefined
                    }
                    data-indeterminate={hasDeterminateProgress ? undefined : "true"}
                  >
                    <span
                      style={
                        hasDeterminateProgress
                          ? {
                              width: `${Math.min(100, Math.round((progress.completed! / progress.total!) * 100))}%`,
                            }
                          : undefined
                      }
                    />
                  </div>
                </div>
              )}
              {!user ? (
                <div className="cloud-auth-actions">
                  <button
                    className="cloud-login"
                    disabled={!available || checking || !online || loggingIn}
                    onClick={login}
                    aria-label={tr("使用 Yua 账号登录")}
                  >
                    <span>{tr("使用 Yua 账号登录")}</span>
                  </button>
                  <button
                    className="cloud-icon-button"
                    disabled={checking}
                    aria-label={tr("刷新连接状态")}
                    title={tr("刷新连接状态")}
                    onClick={() => {
                      setStatus("");
                      setRefreshVersion((v) => v + 1);
                    }}
                  >
                    <RefreshCw size={18} />
                  </button>
                </div>
              ) : (
                <>
                  <div className="cloud-account">
                    <div className="cloud-account-main">
                      <UserAvatar
                        origin={server.origin}
                        user={user}
                        className="cloud-avatar"
                        iconSize={18}
                      />
                      <div className="cloud-account-info">
                        <span className="cloud-account-name">{user.name}</span>
                        {user.email && (
                          <span className="cloud-account-email">
                            {user.email}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      className="cloud-icon-button"
                      disabled={busy}
                      ref={logoutButton}
                      aria-label={tr("退出登录")}
                      title={tr("退出登录")}
                      onClick={() => setConfirmLogout(true)}
                    >
                      <LogOut size={18} />
                    </button>
                  </div>
                  <div className="cloud-sync-meta">
                    <div className="cloud-sync-row">
                      <span>{tr("最近同步")}</span>
                      <strong>{formatSyncTime(lastSyncedAt)}</strong>
                    </div>
                    {(remoteRevision !== null || remoteUpdatedAt) && (
                      <div className="cloud-sync-row">
                        <span>{tr("云端版本")}</span>
                        <strong>
                          {remoteRevision !== null ? `r${remoteRevision}` : "—"}
                          {remoteUpdatedAt
                            ? ` · ${formatSyncTime(remoteUpdatedAt)}`
                            : ""}
                        </strong>
                      </div>
                    )}
                  </div>
                  {dataPageHref && (
                    <a
                      className="cloud-data-link"
                      href={dataPageHref}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>{tr("在 Yua 查看画布数据")}</span>
                      <ArrowUpRight size={16} />
                    </a>
                  )}
                  <div className="cloud-auto-row">
                    <span>{tr("自动同步")}</span>
                    <button
                      role="switch"
                      className="cloud-switch"
                      aria-label={tr("自动同步")}
                      aria-checked={selected}
                      disabled={busy || !ready}
                      onClick={() => {
                        onSelected(!selected);
                        if (selected) setStatus("自动同步已暂停");
                      }}
                    >
                      <span aria-hidden="true" />
                    </button>
                  </div>
                  <div className="cloud-actions cloud-transfer-actions">
                    <button
                      disabled={busy || !ready || !online || !available}
                      onClick={() => void transfer("pull")}
                    >
                      {tr("手动拉取")}
                    </button>
                    <button
                      className="cloud-primary"
                      disabled={busy || !ready || !online || !available}
                      onClick={() => void transfer("upload")}
                    >
                      {tr("手动上传")}
                    </button>
                  </div>
                  {conflict && (
                    <div className="cloud-conflict">
                      <p>
                        {conflictInfo &&
                        Array.isArray(conflictInfo.conflicts) &&
                        conflictInfo.conflicts.length > 0
                          ? tr(
                              "检测到 {0} 处无法自动合并的冲突，同步已暂停。请打开分屏对比逐项处理，或选择单端保留。",
                              conflictInfo.conflicts.length,
                            )
                          : tr(
                              "同步已暂停，不会覆盖任何一端。采用云端前会在本机保留一份恢复副本。",
                            )}
                      </p>
                      <div className="cloud-actions">
                        <button
                          className="cloud-primary"
                          disabled={busy}
                          onClick={() => void openConflictResolver()}
                        >
                          {tr("分屏对比处理冲突")}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void download(
                              current.current,
                              tr("本地画布备份.json"),
                            ).catch(error)
                          }
                        >
                          {tr("下载本地副本")}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() =>
                            void lock(async () => {
                              if (await engine.forceAdoptRemote(user.owner_id)) {
                                clearConflict();
                                setSyncError(false);
                              }
                            })
                          }
                        >
                          {tr("备份本地并采用云端")}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (
                              !confirm(
                                tr(
                                  "将以当前本地内容创建云端新版本，其他设备需要重新同步。继续？",
                                ),
                              )
                            )
                              return;
                            void lock(async () => {
                              const currentNav = getWorkspaceNavRef.current?.();
                              const prepared = currentNav
                                ? embedBoardViews(
                                    current.current,
                                    currentNav.navigation,
                                  )
                                : current.current;
                              if (
                                await engine.forcePublishLocal(
                                  user.owner_id,
                                  prepared !== current.current
                                    ? prepared
                                    : undefined,
                                )
                              ) {
                                clearConflict();
                                setSyncError(false);
                              }
                            });
                          }}
                        >
                          {tr("以本地内容发布新版本")}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {recoveries.length > 0 && (
                <div className="cloud-recovery-section">
                  <button
                    type="button"
                    className="cloud-recovery-toggle"
                    aria-expanded={showRecoveries}
                    onClick={() => setShowRecoveries((v) => !v)}
                  >
                    <span>{tr("本地恢复副本 ({0})", recoveries.length)}</span>
                  </button>
                  {showRecoveries && (
                    <div className="cloud-recovery-list">
                      {recoveries.map((item) => (
                        <div key={item.id} className="cloud-recovery-row">
                          <div className="cloud-recovery-meta">
                            <strong>
                              {new Date(item.createdAt).toLocaleString(locale(), {
                                month: "2-digit",
                                day: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </strong>
                            <span>
                              {item.cardCount} · {tr(item.reason)}
                            </span>
                          </div>
                          <div className="cloud-recovery-actions">
                            <button
                              type="button"
                              className="cloud-icon-button"
                              disabled={busy}
                              aria-label={tr("下载副本")}
                              title={tr("下载副本")}
                              onClick={() =>
                                void downloadRecoveryEntry(item.id).catch(error)
                              }
                            >
                              <Download size={15} />
                            </button>
                            <button
                              type="button"
                              className="cloud-icon-button"
                              disabled={busy || !ready}
                              aria-label={tr("恢复此副本")}
                              title={tr("恢复此副本")}
                              onClick={() =>
                                void restoreRecoveryEntry(item.id).catch(error)
                              }
                            >
                              <RotateCcw size={15} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
    </section>
  );
  return (
    <>
      {open &&
        (embedded
          ? portalTarget
            ? createPortal(renderPanelContent(true), portalTarget)
            : null
          : createPortal(
              <ModalBackdrop className="modal-backdrop">
                {renderPanelContent(false)}
              </ModalBackdrop>,
              document.body,
            ))}
      {open &&
        confirmLogout &&
        createPortal(
          <ModalBackdrop className="modal-backdrop cloud-confirm-backdrop">
            <section
              className="modal compact cloud-panel"
              role="alertdialog"
              aria-modal="true"
              aria-label={tr("确认退出登录？")}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelLogout();
                }
              }}
            >
              <h2>{tr("确认退出登录？")}</h2>
              <div className="cloud-actions">
                <button autoFocus onClick={cancelLogout}>
                  {tr("取消")}
                </button>
                <button className="cloud-primary" onClick={() => void logout()}>
                  {tr("退出登录")}
                </button>
              </div>
            </section>
          </ModalBackdrop>,
          document.body,
        )}
      {open && resolverSession && (
        <Suspense fallback={null}>
          <ConflictResolver
            localBoard={resolverSession.localBoard}
            remoteBoard={resolverSession.remoteBoard}
            baseMerged={resolverSession.baseMerged}
            conflicts={resolverSession.conflicts}
            autoMergedCount={resolverSession.autoMergedCount}
            remoteRevision={resolverSession.remoteRevision}
            remoteUpdatedAt={resolverSession.remoteUpdatedAt}
            busy={busy}
            onCancel={() => setResolverSession(null)}
            onApply={applyResolvedBoard}
          />
        </Suspense>
      )}
    </>
  );
}
