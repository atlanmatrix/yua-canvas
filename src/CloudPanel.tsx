import { ModalBackdrop } from "./ModalBackdrop";
import { locale, t as tr } from "./i18n";
import { useEffect, useMemo, useRef, useState } from "react";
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
} from "./icons";
import { ConflictResolver } from "./ConflictResolver";
import {
  diffAndMergeBoards,
  normalizeServerConflicts,
  type CanvasConflict,
} from "./canvasMerge";
import { cloudClient, CloudError, packCloud } from "./cloud";
import { localSyncCoordinator } from "./localSyncCoordinator";
import {
  beginServerLogin,
  completeServerLogin,
  OFFICIAL_SERVER_ID,
  pendingCallbackServerId,
  serverApiBase,
  type OfficialUser,
} from "./officialAuth";
import {
  type Board,
  type RecoverySummary,
  clearSyncState,
  exportBoard,
  listRecoverySnapshots,
  readRecoverySnapshot,
  readSyncBase,
  saveRecoverySnapshot,
  saveSyncState,
} from "./storage";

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

let syncQueue: Promise<void> = Promise.resolve();
type Baseline = {
  owner: string;
  revision: number;
  fingerprint: string;
  syncedAt?: string;
};
function baseline(META: string): Baseline | null {
  try {
    return JSON.parse(localStorage.getItem(META) || "null");
  } catch {
    return null;
  }
}
function resolveOriginUrl(origin: string, path?: string | null): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = origin.replace(/\/+$/, "");
  return base ? `${base}${path.startsWith("/") ? "" : "/"}${path}` : path;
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
  server,
  selected,
  onSelected,
  visible,
  onClose,
  onAttention,
  onEdit,
  onDelete,
}: {
  board: Board;
  ready: boolean;
  restore: (b: Board) => void;
  server: { id: string; name: string; origin: string };
  selected: boolean;
  onSelected: (value: boolean) => void;
  visible: boolean;
  onClose: () => void;
  onAttention?: (alert: boolean) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const controller = useRef(new AbortController());
  const logoutButton = useRef<HTMLButtonElement>(null);
  const selection = useRef(selected);
  selection.current = selected;
  const official = server.id === OFFICIAL_SERVER_ID;
  const { api, uploadCloud, unpackCloud, authKey } = useMemo(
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
  const [user, setUser] = useState<OfficialUser | null>(null),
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
    [avatarBroken, setAvatarBroken] = useState(false),
    [recoveries, setRecoveries] = useState<RecoverySummary[]>([]),
    [showRecoveries, setShowRecoveries] = useState(false),
    [conflictInfo, setConflictInfo] = useState<Record<string, any> | null>(null),
    [resolverSession, setResolverSession] = useState<{
      localBoard: Board;
      remoteBoard: Board;
      baseMerged: Board;
      conflicts: CanvasConflict[];
      autoMergedCount: number;
      remoteRevision: number;
      remoteUpdatedAt: string | null;
    } | null>(null);
  const refreshRecoveries = () => {
    void listRecoverySnapshots()
      .then(setRecoveries)
      .catch(() => {});
  };
  useEffect(() => {
    if (open) refreshRecoveries();
  }, [open]);
  useEffect(() => {
    setAvatarBroken(false);
  }, [user?.avatar_url]);
  useEffect(() => {
    setLastSyncedAt(baseline(META)?.syncedAt || null);
  }, [META]);
  useEffect(() => {
    onAttention?.(selected && (conflict || syncError));
  }, [selected, conflict, syncError, onAttention]);
  useEffect(() => {
    if (pendingCallbackServerId() !== server.id) return;
    let active = true;
    setLoggingIn(true);
    completeServerLogin(server.id)
      .then((res) => {
        if (!active || !res?.user) return;
        setUser(res.user);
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
    if (!open || confirmLogout || resolverSession) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, confirmLogout, resolverSession, onClose]);
  const current = useRef(board),
    apply = useRef(restore),
    state = useRef<{ base: Baseline | null; busy: boolean; conflict: boolean }>(
      { base: null, busy: false, conflict: false },
    );
  current.current = board;
  apply.current = restore;
  function remember(b: Baseline, baseBoard?: Board) {
    localStorage.setItem(META, JSON.stringify(b));
    state.current.base = b;
    setLastSyncedAt(b.syncedAt || null);
    void saveSyncState({
      serverId: server.id,
      owner: b.owner,
      revision: b.revision,
      fingerprint: b.fingerprint,
      syncedAt: b.syncedAt,
      ...(baseBoard ? { baseBoard } : {}),
    }).catch(() => {});
  }
  function error(e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") return;
    setSyncError(true);
    setStatus(
      e instanceof DOMException && e.name === "TimeoutError"
        ? "云端请求超时，请稍后重试"
        : e instanceof Error
          ? e.message
          : "同步失败",
    );
    if (e instanceof CloudError && e.status === 409) {
      state.current.conflict = true;
      setConflict(true);
      const details =
        e.details && typeof e.details === "object"
          ? (e.details as Record<string, any>)
          : null;
      setConflictInfo(details);
      if (typeof details?.remote_revision === "number") {
        setRemoteRevision(details.remote_revision);
      }
      if (typeof details?.remote_updated_at === "string") {
        setRemoteUpdatedAt(details.remote_updated_at);
      }
    }
  }
  async function lock(fn: () => Promise<void>) {
    if (state.current.busy) return;
    const previous = syncQueue;
    let release!: () => void;
    syncQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    state.current.busy = true;
    setBusy(true);
    try {
      await previous;
      await fn();
    } catch (e) {
      error(e);
    } finally {
      release();
      state.current.busy = false;
      setBusy(false);
    }
  }
  async function accept(remote: any, owner: string, manual = false) {
    const signal = controller.current.signal;
    const allowed = () => !signal.aborted && (manual || selection.current);
    if (!allowed()) return false;
    const before = current.current,
      next = await unpackCloud(remote.snapshot);
    const packed = await packCloud(next);
    if (!allowed() || current.current !== before)
      throw Error("读取期间发生编辑，请重试");
    await saveRecoverySnapshot(
      before,
      manual ? "manual-pull" : "cloud-adopt",
      server.id,
    );
    if (!allowed() || current.current !== before)
      throw Error("读取期间发生编辑，请重试");
    const adopted = await localSyncCoordinator.writeAdoptedBoard(next);
    const syncedAt = remote.updated_at || new Date().toISOString();
    if (remote.data_url) setDataUrl(remote.data_url);
    setRemoteRevision(remote.revision);
    setRemoteUpdatedAt(syncedAt);
    setConflictInfo(null);
    remember(
      {
        owner,
        revision: remote.revision,
        fingerprint: packed.fingerprint,
        syncedAt,
      },
      adopted.board,
    );
    apply.current(adopted.board);
    refreshRecoveries();
    setStatus(manual ? "已从云端拉取，本地原内容已备份" : "已与云端同步");
    return true;
  }
  async function push(
    owner: string,
    revision: number,
    manual = false,
    sourceOverride?: Board,
  ) {
    const signal = controller.current.signal;
    const allowed = () => !signal.aborted && (manual || selection.current);
    if (!allowed()) return false;
    const source = sourceOverride ?? current.current;
    setStatus("正在同步…");
    const result = await uploadCloud(source, revision);
    if (!allowed()) return false;
    const syncedAt = result.updated_at || new Date().toISOString();
    let baseBoard = source;
    let finalFingerprint = result.fingerprint;
    if (result.snapshot) {
      const unpacked = await unpackCloud(result.snapshot);
      const packedNext = await packCloud(unpacked);
      baseBoard = unpacked;
      finalFingerprint = packedNext.fingerprint;
      if (sourceOverride || (result.merged && current.current === source)) {
        if (!sourceOverride)
          await saveRecoverySnapshot(source, "before-merge", server.id);
        const adopted = await localSyncCoordinator.writeAdoptedBoard(unpacked);
        baseBoard = adopted.board;
        apply.current(adopted.board);
        refreshRecoveries();
      }
    } else if (sourceOverride) {
      const adopted = await localSyncCoordinator.writeAdoptedBoard(sourceOverride);
      baseBoard = adopted.board;
      apply.current(adopted.board);
    }
    if (result.data_url) setDataUrl(result.data_url);
    setRemoteRevision(result.revision);
    setRemoteUpdatedAt(syncedAt);
    setConflictInfo(null);
    remember(
      {
        owner,
        revision: result.revision,
        fingerprint: finalFingerprint,
        syncedAt,
      },
      baseBoard,
    );
    setStatus(
      result.merged
        ? tr("已自动合并云端更改 (r{0})", result.revision)
        : manual
          ? "已上传至云端"
          : "已与云端同步",
    );
    return true;
  }
  async function reconcile(owner: string, initial = false) {
    if (!selection.current || state.current.conflict) return;
    const source = current.current,
      packed = await packCloud(source),
      remote = await api("/canvas");
    if (!selection.current || current.current !== source) return;
    if (typeof remote.revision === "number") {
      setRemoteRevision(remote.revision > 0 ? remote.revision : null);
    }
    if ("updated_at" in remote) setRemoteUpdatedAt(remote.updated_at ?? null);
    if (typeof remote.data_url === "string" && remote.data_url)
      setDataUrl(remote.data_url);
    const base = state.current.base || baseline(META);
    const valid = base?.owner === owner ? base : null;
    if (!remote.snapshot) {
      await push(owner, 0);
      return;
    }
    if (!valid) {
      if (source.cards.length || source.groups.length) {
        state.current.conflict = true;
        setConflict(true);
        setStatus("本地和云端均有内容，请选择保留方式");
        return;
      }
      await accept(remote, owner);
      return;
    }
    state.current.base = valid;
    if (remote.revision !== valid.revision) {
      if (packed.fingerprint !== valid.fingerprint) {
        await push(owner, valid.revision);
        return;
      }
      await accept(remote, owner);
    } else if (packed.fingerprint !== valid.fingerprint)
      await push(owner, valid.revision);
    else if (initial) setStatus("已与云端同步");
  }
  function clearConflict() {
    state.current.conflict = false;
    setConflict(false);
    setConflictInfo(null);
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
    if (rev !== null && rev > 0) setRemoteRevision(rev);
    else if (d && "workspace" in d && d.workspace === null)
      setRemoteRevision(null);
    if (ws || (d && "updated_at" in d)) setRemoteUpdatedAt(updated);
    else if (d && "workspace" in d && d.workspace === null)
      setRemoteUpdatedAt(null);
    if (typeof d?.data_url === "string" && d.data_url) setDataUrl(d.data_url);
  }
  async function openConflictResolver() {
    if (state.current.busy || !user) return;
    state.current.busy = true;
    setBusy(true);
    try {
      const localBoard = current.current;
      const details = conflictInfo;
      let rev =
        typeof details?.remote_revision === "number"
          ? details.remote_revision
          : remoteRevision;
      let updated =
        typeof details?.remote_updated_at === "string"
          ? details.remote_updated_at
          : remoteUpdatedAt;

      let remoteSnapshot = details?.remote_snapshot;
      const baseSnapshot = details?.base_snapshot;

      if (!remoteSnapshot) {
        const remote = await api("/canvas");
        if (!remote.snapshot) {
          clearConflict();
          setStatus("云端暂无画布，可直接上传本地版本");
          return;
        }
        remoteSnapshot = remote.snapshot;
        rev = remote.revision;
        updated = remote.updated_at ?? null;
        if (typeof remote.revision === "number" && remote.revision > 0)
          setRemoteRevision(remote.revision);
        else setRemoteRevision(null);
        setRemoteUpdatedAt(updated);
      }

      const remoteBoard = await unpackCloud(remoteSnapshot);
      const baseBoard = baseSnapshot
        ? await unpackCloud(baseSnapshot).catch(() =>
            readSyncBase(server.id).catch(() => undefined),
          )
        : await readSyncBase(server.id).catch(() => undefined);

      const diffed = await diffAndMergeBoards(
        baseBoard,
        remoteBoard,
        localBoard,
      );
      const serverConflicts = normalizeServerConflicts(details?.conflicts);
      const serverMerged = details?.merged_snapshot
        ? await unpackCloud(details.merged_snapshot).catch(() => null)
        : null;

      const conflicts = serverConflicts.length
        ? serverConflicts
        : diffed.conflicts;
      const baseMerged = serverMerged || diffed.merged;
      const autoMergedCount =
        typeof details?.auto_merged_count === "number"
          ? details.auto_merged_count
          : diffed.autoMergedCount;

      if (!conflicts.length) {
        const synced = await push(
          user.owner_id,
          rev ?? 0,
          true,
          baseMerged,
        );
        if (synced) clearConflict();
        return;
      }

      setResolverSession({
        localBoard,
        remoteBoard,
        baseMerged,
        conflicts,
        autoMergedCount,
        remoteRevision: rev ?? 0,
        remoteUpdatedAt: updated ?? null,
      });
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
      const ok = await push(
        user.owner_id,
        resolverSession.remoteRevision,
        true,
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
      let remote: any;
      try {
        remote = await api("/canvas");
      } catch (e) {
        error(e);
        state.current.busy = false;
        setBusy(false);
        return;
      }
      state.current.busy = false;
      setBusy(false);
      if (
        remote.snapshot &&
        !confirm(
          tr("将以当前本地内容创建云端新版本，其他设备需要重新同步。继续？"),
        )
      )
        return;
      await lock(async () => {
        if (await push(user.owner_id, remote.revision, true)) {
          clearConflict();
          setSyncError(false);
        }
      });
      return;
    }
    await lock(async () => {
      const before = current.current;
      const remote = await api("/canvas");
      if (!remote.snapshot) {
        setStatus("云端暂无画布，本地内容未改变");
        return;
      }
      if (current.current !== before) throw Error("读取期间发生编辑，请重试");
      if (await accept(remote, user.owner_id, true)) {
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
    if (!selected && !open) return;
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
            5000,
          );
          let d: any;
          try {
            d = await api("/session", { signal });
          } finally {
            cleanup();
          }
          if (!active) return;
          setAvailable(true);
          setConnection("connected");
          setSyncError(false);
          setUser(d.user);
          applySessionMeta(d);
          return;
        } catch (e) {
          if (!active || (e instanceof DOMException && e.name === "AbortError"))
            return;
          if (attempt === 2) setConnection("failed");
        }
      }
    }
    void connect().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [selected, open, refreshVersion, online, server.id]);
  useEffect(() => {
    if (!selected || !user || !ready) return;
    const run = () => void lock(() => reconcile(user.owner_id, true));
    run();
    const timer = setInterval(run, 15000);
    window.addEventListener("focus", run);
    window.addEventListener("online", run);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", run);
      window.removeEventListener("online", run);
    };
  }, [selected, user, ready]);
  useEffect(() => {
    if (!selected || !user || !ready) return;
    const timer = setTimeout(
      () => void lock(() => reconcile(user.owner_id)),
      1500,
    );
    return () => clearTimeout(timer);
  }, [board, selected, user, ready]);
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
      const adopted = await localSyncCoordinator.writeAdoptedBoard(entry.board);
      apply.current(adopted.board);
      refreshRecoveries();
      setStatus("已恢复本地副本");
    });
  }
  function login() {
    if (loggingIn) return;
    setLoggingIn(true);
    void beginServerLogin(server, () =>
      localSyncCoordinator.saveLocalBoardSafe(current.current),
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
      setUser(null);
      localStorage.removeItem(authKey);
      state.current.base = null;
      localStorage.removeItem(META);
      await clearSyncState(server.id).catch(() => {});
      setLastSyncedAt(null);
      setRemoteRevision(null);
      setRemoteUpdatedAt(null);
      setDataUrl(null);
      setConflictInfo(null);
      setResolverSession(null);
      clearConflict();
      setStatus("已退出，画布保留在本地");
    });
  }
  const avatarSrc = !avatarBroken
    ? resolveOriginUrl(server.origin, user?.avatar_url)
    : null;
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
  return (
    <>
      {open &&
        createPortal(
          <ModalBackdrop className="modal-backdrop">
            <section
              className="modal compact cloud-panel"
              inert={confirmLogout}
              role="dialog"
              aria-modal="true"
              aria-label={tr("云同步与分享")}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !confirmLogout) {
                  e.preventDefault();
                  e.stopPropagation();
                  onClose();
                }
              }}
            >
              <div className="modal-heading">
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
              </div>
              {status && (
                <p role="status" className="cloud-operation-status">
                  {tr(status)}
                </p>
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
                      {avatarSrc ? (
                        <img
                          className="cloud-avatar"
                          src={avatarSrc}
                          alt=""
                          onError={() => setAvatarBroken(true)}
                        />
                      ) : (
                        <span
                          className="cloud-avatar cloud-avatar-fallback"
                          aria-hidden="true"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            width="18"
                            height="18"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          >
                            <circle cx="12" cy="8.5" r="3.5" />
                            <path
                              d="M5.5 19.5c1.4-3.2 4-4.5 6.5-4.5s5.1 1.3 6.5 4.5"
                              strokeLinecap="round"
                            />
                          </svg>
                        </span>
                      )}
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
                              const remote = await api("/canvas");
                              if (await accept(remote, user.owner_id, true))
                                clearConflict();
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
                              const remote = await api("/canvas");
                              if (
                                await push(user.owner_id, remote.revision, true)
                              )
                                clearConflict();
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
          </ModalBackdrop>,
          document.body,
        )}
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
      )}
    </>
  );
}
