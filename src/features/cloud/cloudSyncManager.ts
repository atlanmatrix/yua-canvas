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
  LOCAL_STORE_KEYS,
  readLocalJson,
  readLocalString,
  removeLocalKey,
  writeLocalJson,
} from "../../data/localStore";
import { localSyncCoordinator } from "../../data/localSyncCoordinator";
import {
  embedBoardViews,
  resolveAdoptedNavigation,
} from "../../data/workspaceViewport";
import { t as tr } from "../../shared/i18n";
import {
  getCloudRetryDelayMs,
  getCloudSyncDebounceMs,
} from "../../shared/runtimeConfig";
import { cloudClient, CloudError, OFFICIAL_ORIGIN, serverOrigin } from "./cloud";
import {
  beginServerLogin,
  completeServerLogin,
  OFFICIAL_SERVER_ID,
  pendingCallbackServerId,
  readCachedServerUser,
  serverApiBase,
  serverTokenKey,
  serverUserCacheKey,
  writeCachedServerUser,
  type OfficialUser,
} from "./officialAuth";
import {
  isActiveSyncPhase,
  syncPhaseLabel,
  SyncEngine,
  withCloudSyncLock,
  type CloudLiveSummary,
  type HeadResponse,
  type ResolverSessionData,
  type SyncBaseline,
  type SyncProgress,
} from "./syncEngine";
import {
  CanvasSyncRealtimeClient,
  type RemoteHeadEvent,
} from "./syncRealtime";

export type CloudServer = {
  id: string;
  name: string;
  origin: string;
  selected: boolean;
};

export type CloudAccountSummary = {
  serverId: string;
  serverName: string;
  origin: string;
  selected: boolean;
  user: OfficialUser;
};

export type ServerFormState =
  | null
  | { mode: "add" }
  | { mode: "edit"; server: CloudServer };

export type ServerSessionSnapshot = {
  server: CloudServer;
  selected: boolean;
  user: OfficialUser | null;
  available: boolean;
  checking: boolean;
  connection: "checking" | "connected" | "failed";
  online: boolean;
  ready: boolean;
  status: string;
  conflict: boolean;
  busy: boolean;
  loggingIn: boolean;
  syncError: boolean;
  lastSyncedAt: string | null;
  remoteRevision: number | null;
  remoteUpdatedAt: string | null;
  dataUrl: string | null;
  recoveries: RecoverySummary[];
  conflictInfo: Record<string, any> | null;
  resolverSession: ResolverSessionData | null;
  progress: SyncProgress;
  protocol: "unknown" | "v1" | "v2";
};

export type CloudManagerSnapshot = {
  servers: CloudServer[];
  progressMap: Record<string, SyncProgress>;
  cloudAlert: boolean;
  cloudSummary: CloudLiveSummary | null;
  activeAccount: CloudAccountSummary | null;
  activeServerId: string;
  serverForm: ServerFormState;
  confirmDelete: CloudServer | null;
  resolverEntry: {
    serverId: string;
    session: ResolverSessionData;
    busy: boolean;
  } | null;
};

export type CloudWorkspaceHost = {
  getBoard: () => Board;
  isReady: () => boolean;
  restore: (b: Board, view?: View, navigation?: Navigation) => Board | void;
  adoptSynced?: (
    b: Board,
    view?: View,
    navigation?: Navigation,
  ) => Board | void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation } | undefined;
  onOpenSyncSettings?: (serverId: string) => void;
};

const SERVERS_KEY = LOCAL_STORE_KEYS.cloudServers;
const LEGACY_WORKER_ORIGIN = "https://yua-worker.atlanmatrix.workers.dev";
const OFFICIAL_SERVER: CloudServer = {
  id: OFFICIAL_SERVER_ID,
  name: "Official",
  origin: OFFICIAL_ORIGIN,
  selected: false,
};

function readStoredServers(): CloudServer[] {
  let servers: CloudServer[] = [];
  try {
    const stored = readLocalJson<unknown>(SERVERS_KEY);
    if (Array.isArray(stored)) {
      servers = stored.filter((s): s is CloudServer => {
        if (
          !s ||
          typeof s.id !== "string" ||
          typeof s.name !== "string" ||
          typeof s.selected !== "boolean" ||
          typeof s.origin !== "string"
        ) {
          return false;
        }
        if (
          !s.origin ||
          s.id === "local" ||
          s.origin === LEGACY_WORKER_ORIGIN
        ) {
          return false;
        }
        try {
          return serverOrigin(s.origin) === s.origin;
        } catch {
          return false;
        }
      });
    }
  } catch {}
  const official = servers.find(
    (s) => s.id === OFFICIAL_SERVER_ID || s.origin === OFFICIAL_ORIGIN,
  );
  return [
    { ...OFFICIAL_SERVER, selected: official?.selected ?? false },
    ...servers.filter(
      (s) => s.id !== OFFICIAL_SERVER_ID && s.origin !== OFFICIAL_ORIGIN,
    ),
  ];
}

export function summarizeCloudProgress(
  servers: CloudServer[],
  progressMap: Record<string, SyncProgress>,
): CloudLiveSummary | null {
  const entries = servers
    .map((s) => ({ server: s, progress: progressMap[s.id] }))
    .filter(
      (item): item is { server: CloudServer; progress: SyncProgress } =>
        Boolean(item.progress),
    );
  const activeCount = entries.filter((e) =>
    isActiveSyncPhase(e.progress.phase),
  ).length;
  const pick =
    entries.find((e) => e.progress.phase === "conflict") ||
    entries.find(
      (e) => e.progress.phase === "error" || e.progress.phase === "offline",
    ) ||
    entries.find(
      (e) =>
        isActiveSyncPhase(e.progress.phase) &&
        e.progress.phase !== "waiting-client",
    ) ||
    entries.find((e) => e.progress.phase === "waiting-client");
  if (!pick) return null;
  return {
    serverId: pick.server.id,
    serverName: pick.server.name,
    phase: pick.progress.phase,
    label: tr(syncPhaseLabel(pick.progress.phase)),
    ...(pick.progress.completed !== undefined
      ? { completed: pick.progress.completed }
      : {}),
    ...(pick.progress.total !== undefined
      ? { total: pick.progress.total }
      : {}),
    activeCount,
  };
}

function sameUser(a?: OfficialUser | null, b?: OfficialUser | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.owner_id === b.owner_id &&
    a.name === b.name &&
    (a.email || "") === (b.email || "") &&
    (a.avatar_url || "") === (b.avatar_url || "") &&
    (a.role || "") === (b.role || "")
  );
}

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
  ) {
    return {
      signal: AbortSignal.any([parent, AbortSignal.timeout(ms)]),
      cleanup: () => {},
    };
  }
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

function readBaseline(metaKey: string): SyncBaseline | null {
  try {
    return readLocalJson<SyncBaseline>(metaKey);
  } catch {
    return null;
  }
}

function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

class ServerSyncSession {
  private server: CloudServer;
  private readonly host: CloudWorkspaceHost;
  private readonly onSummaryChange: () => void;
  private readonly listeners = new Set<() => void>();
  private readonly metaKey: string;
  private readonly authKey: string;
  private readonly api: ReturnType<typeof cloudClient>["api"];
  private readonly engine: SyncEngine;

  private controller = new AbortController();
  private disposed = false;
  private open = false;
  private ready = false;
  private online = isBrowserOnline();
  private user: OfficialUser | null;
  private available = false;
  private checking = true;
  private connection: "checking" | "connected" | "failed" = "checking";
  private status = "";
  private conflict = false;
  private busy = false;
  private loggingIn = false;
  private syncError = false;
  private lastSyncedAt: string | null;
  private remoteRevision: number | null = null;
  private remoteUpdatedAt: string | null = null;
  private dataUrl: string | null = null;
  private recoveries: RecoverySummary[] = [];
  private conflictInfo: Record<string, any> | null = null;
  private resolverSession: ResolverSessionData | null = null;
  private progress: SyncProgress;
  private protocol: "unknown" | "v1" | "v2" = "unknown";

  private probedToken: string | null = null;
  private precomputedSession: ResolverSessionData | null = null;
  private pendingHead: HeadResponse | null = null;
  private wsConnected = false;
  private pollFailureStreak = 0;
  private remoteWaitingTimer: ReturnType<typeof setTimeout> | null = null;
  private probeSeq = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollActive = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private realtimeClient: CanvasSyncRealtimeClient | null = null;
  private started = false;
  private oauthChecked = false;
  private snapshot: ServerSessionSnapshot;

  constructor(
    server: CloudServer,
    host: CloudWorkspaceHost,
    onSummaryChange: () => void,
  ) {
    this.server = server;
    this.host = host;
    this.onSummaryChange = onSummaryChange;
    this.ready = host.isReady();
    this.metaKey = LOCAL_STORE_KEYS.syncBaselinePrefix + server.id;
    const client = cloudClient(server.origin, () => this.controller.signal, {
      apiBase: serverApiBase(server.origin),
      envelope: true,
    });
    this.api = client.api;
    this.authKey = client.authKey;
    this.user = readCachedServerUser(server.origin);
    this.lastSyncedAt = readBaseline(this.metaKey)?.syncedAt || null;
    this.progress = {
      serverId: server.id,
      serverName: server.name,
      phase: "idle",
      updatedAt: Date.now(),
    };
    this.engine = new SyncEngine({
      server: { id: server.id, name: server.name, origin: server.origin },
      signal: () => this.controller.signal,
      getBoard: () => this.host.getBoard(),
      isAllowed: (manual) =>
        !this.disposed &&
        !this.controller.signal.aborted &&
        (manual || this.server.selected),
      adoptBoard: async (next, mode = "merge") => {
        const currentNav = this.host.getWorkspaceNav?.();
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
        const applyFn =
          mode === "replace"
            ? this.host.restore
            : this.host.adoptSynced || this.host.restore;
        const applied = applyFn(adopted.board, resolved.view, resolved.navigation);
        if (applied) {
          localSyncCoordinator.syncNormalizedBoard(applied, adopted.board);
        }
        return adopted.board;
      },
      getLegacyBaseline: () => readBaseline(this.metaKey),
      writeLegacyBaseline: (b) => {
        writeLocalJson(this.metaKey, b);
      },
      setRemoteMeta: (rev, updated, nextDataUrl) => {
        this.remoteRevision = rev;
        this.remoteUpdatedAt = updated;
        if (nextDataUrl) this.dataUrl = nextDataUrl;
        this.emit();
      },
      setLastSyncedAt: (syncedAt) => {
        this.lastSyncedAt = syncedAt;
        this.emit();
      },
      setStatus: (msg) => {
        this.status = msg;
        this.emit();
      },
      setProgress: (next) => this.reportProgress(next, true),
      setConflictState: (details, session) => {
        this.conflict = true;
        this.conflictInfo = details;
        if (session) this.precomputedSession = session;
        this.emit(true);
      },
      clearConflictState: () => this.clearConflict(),
      clearErrorState: () => {
        if (this.syncError) {
          this.syncError = false;
          this.emit(true);
        }
      },
      refreshRecoveries: () => this.refreshRecoveries(),
      onProtocolDetected: (next) => {
        if (this.protocol === next) return;
        this.protocol = next;
        this.syncRealtime();
        this.emit();
      },
    });
    this.snapshot = this.buildSnapshot();
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.disposed = false;
    if (this.controller.signal.aborted) {
      this.controller = new AbortController();
    }

    // Complete returning OAuth login redirect even before Settings opens.
    if (
      !this.oauthChecked &&
      typeof window !== "undefined" &&
      pendingCallbackServerId() === this.server.id
    ) {
      this.oauthChecked = true;
      this.loggingIn = true;
      void completeServerLogin(this.server.id)
        .then((res) => {
          if (this.disposed || !res?.user) return;
          this.applyUser(res.user);
          this.available = true;
          this.connection = "connected";
          this.syncError = false;
          this.status = "登录成功，可开启自动同步或手动上传";
          this.emit(true);
        })
        .catch((e) => {
          if (!this.disposed) this.handleError(e);
        })
        .finally(() => {
          if (!this.disposed) {
            this.loggingIn = false;
            this.emit();
          }
        });
    } else {
      this.oauthChecked = true;
    }

    this.ensureSessionProbeIfNeeded();
    this.syncPolling();
    this.syncRealtime();
  }

  private buildSnapshot(): ServerSessionSnapshot {
    return {
      server: this.server,
      selected: this.server.selected,
      user: this.user,
      available: this.available,
      checking: this.checking,
      connection: this.connection,
      online: this.online,
      ready: this.ready,
      status: this.status,
      conflict: this.conflict,
      busy: this.busy,
      loggingIn: this.loggingIn,
      syncError: this.syncError,
      lastSyncedAt: this.lastSyncedAt,
      remoteRevision: this.remoteRevision,
      remoteUpdatedAt: this.remoteUpdatedAt,
      dataUrl: this.dataUrl,
      recoveries: this.recoveries,
      conflictInfo: this.conflictInfo,
      resolverSession: this.resolverSession,
      progress: this.progress,
      protocol: this.protocol,
    };
  }

  private emit(summaryDirty = false) {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
    if (summaryDirty) this.onSummaryChange();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ServerSessionSnapshot => this.snapshot;

  getUser(): OfficialUser | null {
    return this.user;
  }

  getProgress(): SyncProgress {
    return this.progress;
  }

  getAttention(): boolean {
    return this.server.selected && (this.conflict || this.syncError);
  }

  getResolverEntry() {
    if (!this.resolverSession) return null;
    return {
      serverId: this.server.id,
      session: this.resolverSession,
      busy: this.busy,
    };
  }

  private resetController() {
    this.controller.abort();
    this.controller = new AbortController();
  }

  private applyUser(next: OfficialUser | null) {
    const changed = !sameUser(this.user, next);
    this.user = next;
    writeCachedServerUser(this.server.origin, next);
    if (changed) {
      this.syncPolling();
      this.syncRealtime();
    }
    this.emit(changed);
  }

  private clearConflict() {
    this.conflict = false;
    this.conflictInfo = null;
    this.precomputedSession = null;
    this.emit(true);
  }

  private reportProgress(next: SyncProgress, broadcast = true) {
    const prev = this.progress;
    const unchanged =
      prev &&
      prev.phase === next.phase &&
      prev.completed === next.completed &&
      prev.total === next.total &&
      prev.serverName === next.serverName &&
      prev.detail === next.detail;
    this.progress = next;
    if (!unchanged) {
      this.emit(true);
    }
    if (broadcast) {
      localSyncCoordinator.broadcastCloudProgress(next);
    }
  }

  private maybeResetIdleProgress() {
    if (!this.server.selected && !this.busy && !this.conflict && !this.syncError) {
      if (this.progress.phase !== "idle") {
        this.reportProgress(
          {
            serverId: this.server.id,
            serverName: this.server.name,
            phase: "idle",
            updatedAt: Date.now(),
          },
          false,
        );
      }
    }
  }

  updateServer(next: CloudServer) {
    const selectedChanged = next.selected !== this.server.selected;
    const nameChanged = next.name !== this.server.name;
    this.server = next;
    if (selectedChanged) {
      this.resetController();
      if (!next.selected) {
        this.status = "自动同步已暂停";
      }
      this.maybeResetIdleProgress();
      this.ensureSessionProbeIfNeeded();
      this.syncPolling();
      this.syncRealtime();
    }
    if (nameChanged) {
      this.reportProgress(
        { ...this.progress, serverName: next.name, updatedAt: Date.now() },
        false,
      );
    }
    this.emit(selectedChanged || nameChanged);
  }

  setReady(ready: boolean) {
    if (this.ready === ready) return;
    this.ready = ready;
    this.syncPolling();
    this.syncRealtime();
    this.emit();
  }

  setOnline(online: boolean) {
    if (this.online === online) return;
    this.online = online;
    if (online) {
      this.realtimeClient?.notifyOnline();
      this.ensureSessionProbeIfNeeded();
      if (this.pollActive) void this.runPoll(true);
    }
    this.syncRealtime();
    this.emit();
  }

  setOpen(open: boolean) {
    if (this.open === open) return;
    this.open = open;
    if (open) {
      this.refreshRecoveries();
      this.ensureSessionProbeIfNeeded();
    }
  }

  setStatus(status: string) {
    if (this.status === status) return;
    this.status = status;
    this.emit();
  }

  onBoardChanged() {
    if (!this.server.selected || !this.user || !this.ready) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.pollFailureStreak = 0;
      void this.lock(() =>
        this.engine.reconcile(this.user!.owner_id, false, this.conflict),
      );
    }, getCloudSyncDebounceMs());
  }

  handleFocusOrOnline() {
    if (this.pollActive) {
      void this.runPoll(true);
    }
    if (this.online) {
      this.realtimeClient?.notifyOnline();
    }
  }

  handleStorageEvent(e: StorageEvent) {
    const userKey = serverUserCacheKey(this.server.origin);
    if (e.key !== this.authKey && e.key !== userKey && e.key !== null) return;
    let token: string | null = null;
    try {
      token = readLocalString(this.authKey);
    } catch {}
    if (!token) {
      this.probedToken = null;
      this.applyUser(null);
      return;
    }
    this.user = readCachedServerUser(this.server.origin);
    const tokenSig = `${this.server.id}:${token}`;
    if (this.probedToken !== tokenSig) {
      this.probedToken = null;
      void this.probeSession(true);
    }
    this.emit(true);
  }

  handleRemoteProgress(payload: unknown) {
    if (!payload || typeof payload !== "object") return;
    const remote = payload as Partial<SyncProgress>;
    if (remote.serverId !== this.server.id || !remote.phase) return;
    if (this.busy) return;
    if (isActiveSyncPhase(remote.phase)) {
      if (this.remoteWaitingTimer) clearTimeout(this.remoteWaitingTimer);
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase: "waiting-client",
          updatedAt: Date.now(),
        },
        false,
      );
      this.remoteWaitingTimer = setTimeout(() => {
        this.remoteWaitingTimer = null;
        if (!this.busy && this.progress.phase === "waiting-client") {
          this.reportProgress(
            {
              serverId: this.server.id,
              serverName: this.server.name,
              phase: this.server.selected ? "synced" : "idle",
              updatedAt: Date.now(),
            },
            false,
          );
        }
      }, 15_000);
    } else if (this.progress.phase === "waiting-client") {
      if (this.remoteWaitingTimer) {
        clearTimeout(this.remoteWaitingTimer);
        this.remoteWaitingTimer = null;
      }
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase:
            remote.phase === "synced" && this.server.selected ? "synced" : "idle",
          updatedAt: Date.now(),
        },
        false,
      );
    }
  }

  refreshSession() {
    this.status = "";
    void this.probeSession(true);
  }

  private ensureSessionProbeIfNeeded() {
    let storedToken: string | null = null;
    try {
      storedToken = readLocalString(this.authKey);
    } catch {}
    const tokenSig = storedToken ? `${this.server.id}:${storedToken}` : null;
    const needsBackgroundProbe = Boolean(
      tokenSig && this.online && this.probedToken !== tokenSig,
    );
    if (!this.server.selected && !this.open && !needsBackgroundProbe) return;
    void this.probeSession(false);
  }

  private async probeSession(force: boolean) {
    if (this.disposed || typeof fetch === "undefined") return;
    let storedToken: string | null = null;
    try {
      storedToken = readLocalString(this.authKey);
    } catch {}
    const tokenSig = storedToken ? `${this.server.id}:${storedToken}` : null;
    if (!force && !this.server.selected && !this.open && this.probedToken === tokenSig) {
      return;
    }
    const seq = ++this.probeSeq;
    this.checking = true;
    this.available = false;
    this.connection = "checking";
    this.emit();
    try {
      if (
        typeof location !== "undefined" &&
        pendingCallbackServerId() === this.server.id
      ) {
        await completeServerLogin(this.server.id).catch(() => null);
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (!this.online) throw Error("网络不可用，请联网后刷新连接状态");
          const { signal, cleanup } = linkedTimeoutSignal(
            this.controller.signal,
            10_000,
          );
          let d: any;
          try {
            d = await this.api("/session", { signal });
          } finally {
            cleanup();
          }
          if (this.disposed || seq !== this.probeSeq) return;
          if (tokenSig) this.probedToken = tokenSig;
          this.available = true;
          this.connection = "connected";
          this.syncError = false;
          this.applyUser(d.user);
          this.applySessionMeta(d);
          this.emit(true);
          return;
        } catch (e) {
          if (
            this.disposed ||
            seq !== this.probeSeq ||
            (e instanceof DOMException && e.name === "AbortError")
          ) {
            return;
          }
          if (attempt === 2) {
            if (tokenSig && this.online) this.probedToken = tokenSig;
            this.connection = "failed";
            this.emit();
            return;
          }
          const ok = await sleepAbortable(
            getCloudRetryDelayMs(attempt),
            this.controller.signal,
          );
          if (this.disposed || seq !== this.probeSeq || !ok) return;
        }
      }
    } finally {
      if (!this.disposed && seq === this.probeSeq) {
        this.checking = false;
        this.emit();
      }
    }
  }

  private applySessionMeta(d: any) {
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
      this.remoteRevision = rev;
    } else if (d && "workspace" in d && d.workspace === null) {
      this.remoteRevision = null;
    }
    if (ws || (d && "updated_at" in d)) this.remoteUpdatedAt = updated;
    else if (d && "workspace" in d && d.workspace === null) {
      this.remoteUpdatedAt = null;
    }
    if (typeof d?.data_url === "string" && d.data_url) this.dataUrl = d.data_url;
  }

  private clearPollTimer() {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private nextPollDelayMs(): number {
    if (this.wsConnected) return 120_000;
    if (this.pollFailureStreak > 0) {
      return Math.min(120_000, 15_000 * 2 ** this.pollFailureStreak);
    }
    return 15_000;
  }

  private scheduleNextPoll() {
    this.clearPollTimer();
    if (!this.pollActive || this.disposed) return;
    this.pollTimer = setTimeout(() => {
      void this.runPoll(false);
    }, this.nextPollDelayMs());
  }

  private async runPoll(resetStreak: boolean) {
    if (!this.pollActive || this.disposed || !this.user) return;
    this.clearPollTimer();
    if (resetStreak) this.pollFailureStreak = 0;
    const ok = await this.lock(() =>
      this.engine.reconcile(this.user!.owner_id, true, this.conflict),
    );
    if (!this.pollActive || this.disposed) return;
    this.pollFailureStreak = ok
      ? 0
      : Math.min(this.pollFailureStreak + 1, 4);
    this.scheduleNextPoll();
  }

  private syncPolling() {
    const shouldPoll = Boolean(
      !this.disposed && this.server.selected && this.user && this.ready,
    );
    if (shouldPoll === this.pollActive) return;
    this.pollActive = shouldPoll;
    this.clearPollTimer();
    if (shouldPoll) {
      void this.runPoll(true);
    }
  }

  private syncRealtime() {
    const shouldConnect = Boolean(
      !this.disposed &&
        this.server.selected &&
        this.user &&
        this.ready &&
        this.online &&
        this.protocol === "v2",
    );
    if (!shouldConnect) {
      if (this.realtimeClient) {
        this.realtimeClient.stop();
        this.realtimeClient = null;
        this.wsConnected = false;
        this.pendingHead = null;
        this.scheduleNextPoll();
      }
      return;
    }
    if (this.realtimeClient) return;
    this.wsConnected = false;
    const client = new CanvasSyncRealtimeClient({
      serverId: this.server.id,
      origin: this.server.origin,
      getToken: () => readLocalString(this.authKey),
      getKnownHead: () => ({
        revision: this.remoteRevision ?? undefined,
      }),
      onHead: (head: RemoteHeadEvent) => {
        const incoming: HeadResponse = {
          protocol_version: head.protocol_version ?? 2,
          revision: head.revision,
          manifest_hash: head.manifest_hash ?? null,
          updated_at: head.updated_at ?? null,
          changed: head.changed,
        };
        if (!this.server.selected || this.conflict || !this.user) return;
        const knownRev = this.remoteRevision ?? 0;
        if (
          incoming.revision <= 0 ||
          incoming.revision < knownRev ||
          (incoming.changed === false && incoming.revision <= knownRev)
        ) {
          return;
        }
        if (this.busy) {
          if (
            !this.pendingHead ||
            incoming.revision >= this.pendingHead.revision
          ) {
            this.pendingHead = incoming;
          }
          return;
        }
        void this.lock(() =>
          this.engine.reconcileWithHead(
            this.user!.owner_id,
            true,
            this.conflict,
            incoming,
          ),
        );
      },
      onStatusChange: (connected) => {
        this.wsConnected = connected;
        if (connected) this.pollFailureStreak = 0;
        this.scheduleNextPoll();
      },
    });
    this.realtimeClient = client;
    client.start();
  }

  private handleError(e: unknown) {
    if (e instanceof DOMException && e.name === "AbortError") {
      if (isActiveSyncPhase(this.progress.phase)) {
        this.reportProgress(
          {
            serverId: this.server.id,
            serverName: this.server.name,
            phase: this.conflict
              ? "conflict"
              : this.syncError
                ? "error"
                : this.server.selected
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
    this.syncError = true;
    this.status = message;
    if (e instanceof CloudError && e.status === 409) {
      this.conflict = true;
      const details =
        e.details && typeof e.details === "object"
          ? (e.details as Record<string, any>)
          : null;
      this.conflictInfo = details;
      this.precomputedSession = null;
      if (typeof details?.remote_revision === "number") {
        this.remoteRevision = details.remote_revision;
      }
      if (typeof details?.remote_updated_at === "string") {
        this.remoteUpdatedAt = details.remote_updated_at;
      }
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase: "conflict",
          detail: message,
          updatedAt: Date.now(),
        },
        true,
      );
      this.emit(true);
      return;
    }
    this.reportProgress(
      {
        serverId: this.server.id,
        serverName: this.server.name,
        phase: !this.online ? "offline" : "error",
        detail: message,
        updatedAt: Date.now(),
      },
      true,
    );
    this.emit(true);
  }

  private async lock(fn: () => Promise<void>): Promise<boolean> {
    if (this.busy || this.disposed) return true;
    this.busy = true;
    if (this.remoteWaitingTimer) {
      clearTimeout(this.remoteWaitingTimer);
      this.remoteWaitingTimer = null;
    }
    this.emit(true);
    let succeeded = false;
    try {
      await withCloudSyncLock(
        this.controller.signal,
        () => {
          this.status = "等待其它客户端中";
          this.reportProgress(
            {
              serverId: this.server.id,
              serverName: this.server.name,
              phase: "waiting-client",
              updatedAt: Date.now(),
            },
            false,
          );
          this.emit();
        },
        fn,
      );
      succeeded = true;
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        succeeded = true;
      }
      this.handleError(e);
    } finally {
      this.busy = false;
      this.emit(true);
    }
    const queued = this.pendingHead;
    if (queued) {
      this.pendingHead = null;
      const knownRev = this.remoteRevision ?? 0;
      const stale =
        queued.revision <= 0 ||
        queued.revision < knownRev ||
        (queued.changed === false && queued.revision <= knownRev);
      if (
        !stale &&
        this.user &&
        this.server.selected &&
        !this.conflict &&
        !this.controller.signal.aborted
      ) {
        queueMicrotask(() => {
          const latestKnown = this.remoteRevision ?? 0;
          if (
            this.disposed ||
            !this.user ||
            !this.server.selected ||
            this.conflict ||
            this.busy ||
            queued.revision <= 0 ||
            queued.revision < latestKnown ||
            (queued.changed === false && queued.revision <= latestKnown)
          ) {
            return;
          }
          void this.lock(() =>
            this.engine.reconcileWithHead(
              this.user!.owner_id,
              true,
              this.conflict,
              queued,
            ),
          );
        });
      }
    }
    return succeeded;
  }

  refreshRecoveries() {
    if (typeof indexedDB === "undefined") return;
    void listRecoverySnapshots()
      .then((list) => {
        if (this.disposed) return;
        this.recoveries = list;
        this.emit();
      })
      .catch(() => {});
  }

  async openConflictResolver() {
    if (this.busy || !this.user) return;
    const cached = this.precomputedSession;
    if (cached && cached.localBoard === this.host.getBoard()) {
      this.resolverSession = cached;
      this.emit(true);
      return;
    }
    this.busy = true;
    this.emit(true);
    try {
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase: "preparing",
          updatedAt: Date.now(),
        },
        false,
      );
      const result = await this.engine.resolveConflictDetails(
        this.conflictInfo,
        this.user.owner_id,
        this.remoteRevision,
        this.remoteUpdatedAt,
      );
      if (result.kind === "empty") {
        this.clearConflict();
        this.syncError = false;
        this.status = "云端暂无画布，可直接上传本地版本";
        this.reportProgress(
          {
            serverId: this.server.id,
            serverName: this.server.name,
            phase: this.server.selected ? "synced" : "idle",
            updatedAt: Date.now(),
          },
          true,
        );
        return;
      }
      if (result.kind === "auto-resolved") {
        this.clearConflict();
        this.syncError = false;
        return;
      }
      this.resolverSession = result.session;
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase: "conflict",
          updatedAt: Date.now(),
        },
        false,
      );
      this.emit(true);
    } catch (e) {
      this.handleError(e);
    } finally {
      this.busy = false;
      this.emit(true);
    }
  }

  closeConflictResolver() {
    if (!this.resolverSession) return;
    this.resolverSession = null;
    this.emit(true);
  }

  async applyResolvedBoard(resolvedBoard: Board) {
    if (!this.user || !this.resolverSession || this.busy) return;
    this.busy = true;
    this.emit(true);
    try {
      await saveRecoverySnapshot(
        this.host.getBoard(),
        "before-resolve",
        this.server.id,
      );
      const ok = await this.engine.pushResolved(
        this.user.owner_id,
        this.resolverSession.remoteRevision,
        resolvedBoard,
      );
      if (ok) {
        this.clearConflict();
        this.syncError = false;
        this.resolverSession = null;
        this.emit(true);
      }
    } catch (e) {
      this.handleError(e);
      throw e;
    } finally {
      this.busy = false;
      this.emit(true);
    }
  }

  async transfer(direction: "pull" | "upload") {
    if (!this.user) return;
    if (direction === "upload") {
      if (this.busy) return;
      this.busy = true;
      this.emit();
      let info: { hasRemote: boolean; revision: number };
      try {
        info = await this.engine.checkRemoteForManualUpload();
      } catch (e) {
        this.handleError(e);
        this.busy = false;
        this.emit();
        return;
      }
      this.busy = false;
      this.emit();
      if (
        info.hasRemote &&
        !confirm(
          tr("将以当前本地内容创建云端新版本，其他设备需要重新同步。继续？"),
        )
      ) {
        return;
      }
      await this.lock(async () => {
        const board = this.host.getBoard();
        const currentNav = this.host.getWorkspaceNav?.();
        const prepared = currentNav
          ? embedBoardViews(board, currentNav.navigation)
          : board;
        if (
          await this.engine.manualUpload(
            this.user!.owner_id,
            info.revision,
            prepared !== board ? prepared : undefined,
          )
        ) {
          this.clearConflict();
          this.syncError = false;
        }
      });
      return;
    }
    await this.lock(async () => {
      if (await this.engine.manualPull(this.user!.owner_id)) {
        this.clearConflict();
        this.syncError = false;
      }
    });
  }

  async forceAdoptRemote() {
    if (!this.user) return;
    await this.lock(async () => {
      if (await this.engine.forceAdoptRemote(this.user!.owner_id)) {
        this.clearConflict();
        this.syncError = false;
      }
    });
  }

  async forcePublishLocal() {
    if (!this.user) return;
    if (
      !confirm(
        tr("将以当前本地内容创建云端新版本，其他设备需要重新同步。继续？"),
      )
    ) {
      return;
    }
    await this.lock(async () => {
      const board = this.host.getBoard();
      const currentNav = this.host.getWorkspaceNav?.();
      const prepared = currentNav
        ? embedBoardViews(board, currentNav.navigation)
        : board;
      if (
        await this.engine.forcePublishLocal(
          this.user!.owner_id,
          prepared !== board ? prepared : undefined,
        )
      ) {
        this.clearConflict();
        this.syncError = false;
      }
    });
  }

  private async triggerDownload(b: Board, name: string) {
    const url = URL.createObjectURL(
      new Blob([await exportBoard(b)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  downloadLocalBackup() {
    void this.triggerDownload(this.host.getBoard(), tr("本地画布备份.json")).catch(
      (e) => this.handleError(e),
    );
  }

  downloadRecoveryEntry(id: string) {
    void (async () => {
      const entry = await readRecoverySnapshot(id);
      if (!entry) return;
      await this.triggerDownload(
        entry.board,
        tr("本地恢复副本-{0}.json", id.slice(0, 10)),
      );
    })().catch((e) => this.handleError(e));
  }

  restoreRecoveryEntry(id: string) {
    void this.lock(async () => {
      const entry = await readRecoverySnapshot(id);
      if (!entry) return;
      await saveRecoverySnapshot(
        this.host.getBoard(),
        "before-restore",
        this.server.id,
      );
      const currentNav = this.host.getWorkspaceNav?.();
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
      this.host.restore(adopted.board, resolved.view, resolved.navigation);
      this.refreshRecoveries();
      this.status = "已恢复本地副本";
      this.emit();
    });
  }

  login() {
    if (this.loggingIn) return;
    this.loggingIn = true;
    this.emit();
    const currentNav = this.host.getWorkspaceNav?.();
    void beginServerLogin(this.server, () =>
      localSyncCoordinator.saveLocalBoardSafe(
        this.host.getBoard(),
        currentNav?.view,
        currentNav?.navigation,
      ),
    ).catch((e) => {
      this.loggingIn = false;
      this.handleError(e);
    });
  }

  async logout(onClearSelected: () => void) {
    await this.lock(async () => {
      await this.api("/logout", { method: "POST", body: "{}" });
      onClearSelected();
      removeLocalKey(this.authKey);
      removeLocalKey(this.metaKey);
      this.probedToken = null;
      this.applyUser(null);
      await clearSyncState(this.server.id).catch(() => {});
      this.lastSyncedAt = null;
      this.remoteRevision = null;
      this.remoteUpdatedAt = null;
      this.dataUrl = null;
      this.conflictInfo = null;
      this.resolverSession = null;
      this.clearConflict();
      this.syncError = false;
      this.status = "已退出，画布保留在本地";
      this.reportProgress(
        {
          serverId: this.server.id,
          serverName: this.server.name,
          phase: "idle",
          updatedAt: Date.now(),
        },
        true,
      );
      this.emit(true);
    });
  }

  stop() {
    this.started = false;
    this.disposed = true;
    this.clearPollTimer();
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.remoteWaitingTimer) {
      clearTimeout(this.remoteWaitingTimer);
      this.remoteWaitingTimer = null;
    }
    this.realtimeClient?.stop();
    this.realtimeClient = null;
    this.controller.abort();
  }

  dispose() {
    this.stop();
    this.listeners.clear();
  }
}

export class CloudSyncManager {
  private readonly host: CloudWorkspaceHost;
  private servers: CloudServer[];
  private activeServerId: string;
  private serverForm: ServerFormState = null;
  private confirmDelete: CloudServer | null = null;
  private readonly sessions = new Map<string, ServerSyncSession>();
  private readonly listeners = new Set<() => void>();
  private snapshot: CloudManagerSnapshot;
  private lastBoard: Board | undefined;
  private disposed = false;
  private started = false;
  private pendingDeepLink: string | null = null;
  private unsubProgress: (() => void) | null = null;
  private onOnline = () => {
    for (const s of this.sessions.values()) s.setOnline(true);
  };
  private onOffline = () => {
    for (const s of this.sessions.values()) s.setOnline(false);
  };
  private onFocus = () => {
    for (const s of this.sessions.values()) s.handleFocusOrOnline();
  };
  private onStorage = (e: StorageEvent) => {
    for (const s of this.sessions.values()) s.handleStorageEvent(e);
  };

  constructor(host: CloudWorkspaceHost) {
    this.host = host;
    this.servers = readStoredServers();
    this.activeServerId =
      typeof location !== "undefined"
        ? (pendingCallbackServerId() ?? OFFICIAL_SERVER_ID)
        : OFFICIAL_SERVER_ID;
    this.syncSessions();
    this.snapshot = this.buildSnapshot();
    this.lastBoard = host.getBoard();

    if (typeof window !== "undefined") {
      const deepLink =
        pendingCallbackServerId() ??
        (location.hash === "#cloud" ? OFFICIAL_SERVER_ID : null);
      if (deepLink) {
        this.activeServerId = deepLink;
        this.pendingDeepLink = deepLink;
        this.snapshot = this.buildSnapshot();
      }
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.disposed = false;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
      window.addEventListener("offline", this.onOffline);
      window.addEventListener("focus", this.onFocus);
      window.addEventListener("storage", this.onStorage);
      this.unsubProgress = localSyncCoordinator.subscribeCloudProgress(
        (_tabId, payload) => {
          for (const s of this.sessions.values()) s.handleRemoteProgress(payload);
        },
      );
    }
    for (const session of this.sessions.values()) {
      session.start();
    }
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    this.disposed = true;
    this.unsubProgress?.();
    this.unsubProgress = null;
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
      window.removeEventListener("offline", this.onOffline);
      window.removeEventListener("focus", this.onFocus);
      window.removeEventListener("storage", this.onStorage);
    }
    for (const session of this.sessions.values()) {
      session.stop();
    }
  }

  consumeInitialDeepLink(): string | null {
    const deepLink = this.pendingDeepLink;
    this.pendingDeepLink = null;
    return deepLink;
  }

  private syncSessions() {
    const alive = new Set(this.servers.map((s) => s.id));
    for (const [id, session] of this.sessions) {
      if (!alive.has(id)) {
        session.dispose();
        this.sessions.delete(id);
      }
    }
    for (const server of this.servers) {
      const existing = this.sessions.get(server.id);
      if (existing) existing.updateServer(server);
      else {
        const session = new ServerSyncSession(server, this.host, () =>
          this.emit(),
        );
        this.sessions.set(server.id, session);
        if (this.started) session.start();
      }
    }
  }

  private buildSnapshot(): CloudManagerSnapshot {
    const progressMap: Record<string, SyncProgress> = {};
    let cloudAlert = false;
    let resolverEntry: CloudManagerSnapshot["resolverEntry"] = null;
    for (const s of this.servers) {
      const session = this.sessions.get(s.id);
      if (!session) continue;
      progressMap[s.id] = session.getProgress();
      if (session.getAttention()) cloudAlert = true;
      if (!resolverEntry) resolverEntry = session.getResolverEntry();
    }
    const cloudSummary = summarizeCloudProgress(this.servers, progressMap);
    const picked =
      this.servers.find((s) => s.selected && this.sessions.get(s.id)?.getUser()) ||
      this.servers.find((s) => this.sessions.get(s.id)?.getUser());
    const pickedUser = picked ? this.sessions.get(picked.id)?.getUser() : null;
    const activeAccount: CloudAccountSummary | null =
      picked && pickedUser
        ? {
            serverId: picked.id,
            serverName: picked.name,
            origin: picked.origin,
            selected: picked.selected,
            user: pickedUser,
          }
        : null;
    const effectiveActiveId = this.servers.some(
      (s) => s.id === this.activeServerId,
    )
      ? this.activeServerId
      : OFFICIAL_SERVER_ID;

    return {
      servers: this.servers,
      progressMap,
      cloudAlert,
      cloudSummary,
      activeAccount,
      activeServerId: effectiveActiveId,
      serverForm: this.serverForm,
      confirmDelete: this.confirmDelete,
      resolverEntry,
    };
  }

  private emit() {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): CloudManagerSnapshot => this.snapshot;

  getSession(serverId: string): ServerSyncSession | undefined {
    return this.sessions.get(serverId);
  }

  syncWorkspace(board: Board, ready: boolean) {
    for (const session of this.sessions.values()) {
      session.setReady(ready);
    }
    if (this.lastBoard !== board) {
      this.lastBoard = board;
      for (const session of this.sessions.values()) {
        session.onBoardChanged();
      }
    }
  }

  setSyncTabOpen(open: boolean) {
    if (!open) {
      if (this.serverForm !== null || this.confirmDelete !== null) {
        this.serverForm = null;
        this.confirmDelete = null;
        this.emit();
      }
    }
  }

  setActiveServerId = (id: string) => {
    if (this.activeServerId === id) return;
    this.activeServerId = id;
    this.emit();
  };

  setServerForm = (form: ServerFormState) => {
    this.serverForm = form;
    this.emit();
  };

  setConfirmDelete = (server: CloudServer | null) => {
    this.confirmDelete = server;
    this.emit();
  };

  openServerPanel = (serverId: string) => {
    this.serverForm = null;
    this.confirmDelete = null;
    this.activeServerId = serverId;
    this.emit();
    this.host.onOpenSyncSettings?.(serverId);
  };

  private persistServers(next: CloudServer[]) {
    this.servers = next;
    writeLocalJson(SERVERS_KEY, next);
    this.syncSessions();
    this.emit();
  }

  toggleSelected = (id: string) => {
    const next = this.servers.map((v) =>
      v.id === id ? { ...v, selected: !v.selected } : v,
    );
    this.persistServers(next);
  };

  setServerSelected = (id: string, selected: boolean) => {
    const next = this.servers.map((v) =>
      v.id === id ? { ...v, selected } : v,
    );
    this.persistServers(next);
  };

  saveServer = (
    mode: "add" | "edit",
    rawName: string,
    rawAddress: string,
    target?: CloudServer,
  ) => {
    const origin = serverOrigin(rawAddress);
    const trimmed = rawName.trim();
    if (!trimmed) throw Error("请输入服务器名称");
    if (mode === "add") {
      if (this.servers.some((s) => s.origin === origin)) {
        throw Error("服务器已存在");
      }
      const server: CloudServer = {
        id: crypto.randomUUID(),
        name: trimmed,
        origin,
        selected: false,
      };
      this.serverForm = null;
      this.activeServerId = server.id;
      this.persistServers([...this.servers, server]);
    } else if (target) {
      if (this.servers.some((s) => s.id !== target.id && s.origin === origin)) {
        throw Error("服务器已存在");
      }
      const originChanged = target.origin !== origin;
      const next = this.servers.map((s) =>
        s.id === target.id ? { ...s, name: trimmed, origin } : s,
      );
      this.serverForm = null;
      this.persistServers(next);
      if (originChanged) {
        if (!next.some((v) => v.origin === target.origin)) {
          try {
            removeLocalKey(serverTokenKey(target.origin));
            removeLocalKey(serverUserCacheKey(target.origin));
          } catch {}
        }
        void clearSyncState(target.id).catch(() => {});
      }
    }
  };

  deleteServer = async (target: CloudServer) => {
    const next = this.servers.filter((v) => v.id !== target.id);
    if (this.activeServerId === target.id) {
      this.activeServerId = OFFICIAL_SERVER_ID;
    }
    this.confirmDelete = null;
    this.persistServers(next);
    if (!next.some((v) => v.origin === target.origin)) {
      try {
        removeLocalKey(serverTokenKey(target.origin));
        removeLocalKey(serverUserCacheKey(target.origin));
      } catch {}
    }
    await clearSyncState(target.id).catch(() => {});
  };

  dispose() {
    this.stop();
    this.disposed = true;
    for (const session of this.sessions.values()) {
      session.dispose();
    }
    this.sessions.clear();
    this.listeners.clear();
  }
}
