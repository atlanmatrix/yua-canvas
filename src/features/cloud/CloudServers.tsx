import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Pencil, Plus, Trash2 } from "../../shared/icons";
import { CloudPanel } from "./CloudPanel";
import { OFFICIAL_ORIGIN, serverOrigin } from "./cloud";
import {
  OFFICIAL_SERVER_ID,
  pendingCallbackServerId,
  serverTokenKey,
  serverUserCacheKey,
  type OfficialUser,
} from "./officialAuth";
import { t as tr } from "../../shared/i18n";
import { LOCAL_STORE_KEYS, readLocalJson, removeLocalKey, writeLocalJson } from "../../data/localStore";
import { clearSyncState, type Board, type Navigation, type View } from "../../data";
import {
  isActiveSyncPhase,
  syncPhaseLabel,
  type CloudLiveSummary,
  type SyncProgress,
} from "./syncEngine";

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

type ServerFormState =
  | null
  | { mode: "add" }
  | { mode: "edit"; server: CloudServer };

type CloudSyncContextValue = {
  servers: CloudServer[];
  progressMap: Record<string, SyncProgress>;
  cloudAlert: boolean;
  cloudSummary: CloudLiveSummary | null;
  activeAccount: CloudAccountSummary | null;
  activeServerId: string;
  setActiveServerId: (id: string) => void;
  toggleSelected: (id: string) => void;
  saveServer: (
    mode: "add" | "edit",
    name: string,
    address: string,
    target?: CloudServer,
  ) => void;
  deleteServer: (target: CloudServer) => Promise<void>;
  serverForm: ServerFormState;
  setServerForm: (form: ServerFormState) => void;
  confirmDelete: CloudServer | null;
  setConfirmDelete: (server: CloudServer | null) => void;
  registerSyncSlot: (node: HTMLElement | null) => void;
  openServerPanel: (serverId: string) => void;
};

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

const KEY = LOCAL_STORE_KEYS.cloudServers;
const LEGACY_WORKER_ORIGIN = "https://yua-worker.atlanmatrix.workers.dev";
const OFFICIAL_SERVER: CloudServer = {
  id: OFFICIAL_SERVER_ID,
  name: "Official",
  origin: OFFICIAL_ORIGIN,
  selected: false,
};

function read(): CloudServer[] {
  let servers: CloudServer[] = [];
  try {
    const stored = readLocalJson<unknown>(KEY);
    if (Array.isArray(stored))
      servers = stored.filter((s): s is CloudServer => {
        if (
          !s ||
          typeof s.id !== "string" ||
          typeof s.name !== "string" ||
          typeof s.selected !== "boolean" ||
          typeof s.origin !== "string"
        )
          return false;
        if (
          !s.origin ||
          s.id === "local" ||
          s.origin === LEGACY_WORKER_ORIGIN
        )
          return false;
        try {
          return serverOrigin(s.origin) === s.origin;
        } catch {
          return false;
        }
      });
  } catch {}
  // The Official server is built in and always listed first.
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

function summarizeCloudProgress(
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

export function CloudSyncProvider({
  board,
  ready,
  restore,
  getWorkspaceNav,
  syncTabOpen,
  onOpenSyncSettings,
  children,
}: {
  board: Board;
  ready: boolean;
  restore: (b: Board, view?: View, navigation?: Navigation) => void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation };
  syncTabOpen: boolean;
  onOpenSyncSettings: (serverId: string) => void;
  children: ReactNode;
}) {
  const [servers, setServers] = useState(read);
  const [alerts, setAlerts] = useState<Record<string, boolean>>({});
  const [users, setUsers] = useState<Record<string, OfficialUser | null>>({});
  const [progressMap, setProgressMap] = useState<Record<string, SyncProgress>>(
    {},
  );
  const [activeServerId, setActiveServerId] = useState<string>(
    () => pendingCallbackServerId() ?? OFFICIAL_SERVER_ID,
  );
  const [serverForm, setServerForm] = useState<ServerFormState>(null);
  const [confirmDelete, setConfirmDelete] = useState<CloudServer | null>(null);
  const [syncSlot, setSyncSlot] = useState<HTMLElement | null>(null);
  const openSyncSettingsRef = useRef(onOpenSyncSettings);
  openSyncSettingsRef.current = onOpenSyncSettings;

  useEffect(() => {
    const deepLink =
      pendingCallbackServerId() ??
      (location.hash === "#cloud" ? OFFICIAL_SERVER_ID : null);
    if (deepLink) {
      setActiveServerId(deepLink);
      openSyncSettingsRef.current(deepLink);
    }
  }, []);

  useEffect(() => {
    if (!syncTabOpen) {
      setServerForm(null);
      setConfirmDelete(null);
    }
  }, [syncTabOpen]);

  const persistServers = useCallback((next: CloudServer[]) => {
    writeLocalJson(KEY, next);
    setServers(next);
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setServers((current) => {
      const next = current.map((v) =>
        v.id === id ? { ...v, selected: !v.selected } : v,
      );
      writeLocalJson(KEY, next);
      return next;
    });
  }, []);

  const reportAttention = useCallback((id: string, alert: boolean) => {
    setAlerts((current) => {
      if (!!current[id] === alert) return current;
      return { ...current, [id]: alert };
    });
  }, []);

  const reportUser = useCallback((id: string, nextUser: OfficialUser | null) => {
    setUsers((current) => {
      if (sameUser(current[id] ?? null, nextUser)) return current;
      return { ...current, [id]: nextUser };
    });
  }, []);

  const reportServerProgress = useCallback(
    (id: string, nextProgress: SyncProgress) => {
      setProgressMap((current) => {
        const prev = current[id];
        if (
          prev &&
          prev.phase === nextProgress.phase &&
          prev.completed === nextProgress.completed &&
          prev.total === nextProgress.total &&
          prev.serverName === nextProgress.serverName
        ) {
          return current;
        }
        return { ...current, [id]: nextProgress };
      });
    },
    [],
  );

  const saveServer = useCallback(
    (
      mode: "add" | "edit",
      rawName: string,
      rawAddress: string,
      target?: CloudServer,
    ) => {
      const origin = serverOrigin(rawAddress);
      const trimmed = rawName.trim();
      if (!trimmed) throw Error("请输入服务器名称");
      if (mode === "add") {
        if (servers.some((s) => s.origin === origin))
          throw Error("服务器已存在");
        const server: CloudServer = {
          id: crypto.randomUUID(),
          name: trimmed,
          origin,
          selected: false,
        };
        persistServers([...servers, server]);
        setServerForm(null);
        setActiveServerId(server.id);
      } else if (target) {
        if (servers.some((s) => s.id !== target.id && s.origin === origin))
          throw Error("服务器已存在");
        const originChanged = target.origin !== origin;
        const next = servers.map((s) =>
          s.id === target.id ? { ...s, name: trimmed, origin } : s,
        );
        persistServers(next);
        if (originChanged) {
          if (!next.some((v) => v.origin === target.origin)) {
            try {
              removeLocalKey(serverTokenKey(target.origin));
              removeLocalKey(serverUserCacheKey(target.origin));
            } catch {}
          }
          void clearSyncState(target.id).catch(() => {});
        }
        setServerForm(null);
      }
    },
    [persistServers, servers],
  );

  const deleteServer = useCallback(
    async (target: CloudServer) => {
      const next = servers.filter((v) => v.id !== target.id);
      persistServers(next);
      if (!next.some((v) => v.origin === target.origin)) {
        try {
          removeLocalKey(serverTokenKey(target.origin));
          removeLocalKey(serverUserCacheKey(target.origin));
        } catch {}
      }
      await clearSyncState(target.id).catch(() => {});
      setAlerts((current) => {
        if (!(target.id in current)) return current;
        const updated = { ...current };
        delete updated[target.id];
        return updated;
      });
      setUsers((current) => {
        if (!(target.id in current)) return current;
        const updated = { ...current };
        delete updated[target.id];
        return updated;
      });
      setProgressMap((current) => {
        if (!(target.id in current)) return current;
        const updated = { ...current };
        delete updated[target.id];
        return updated;
      });
      setActiveServerId((cur) =>
        cur === target.id ? OFFICIAL_SERVER_ID : cur,
      );
      setConfirmDelete(null);
    },
    [persistServers, servers],
  );

  const openServerPanel = useCallback((serverId: string) => {
    setServerForm(null);
    setConfirmDelete(null);
    setActiveServerId(serverId);
    openSyncSettingsRef.current(serverId);
  }, []);

  const registerSyncSlot = useCallback((node: HTMLElement | null) => {
    setSyncSlot(node);
  }, []);

  const cloudAlert = useMemo(
    () => Object.values(alerts).some(Boolean),
    [alerts],
  );
  const cloudSummary = useMemo(
    () => summarizeCloudProgress(servers, progressMap),
    [servers, progressMap],
  );
  const activeAccount = useMemo<CloudAccountSummary | null>(() => {
    const picked =
      servers.find((s) => s.selected && users[s.id]) ||
      servers.find((s) => users[s.id]);
    const pickedUser = picked ? users[picked.id] : null;
    return picked && pickedUser
      ? {
          serverId: picked.id,
          serverName: picked.name,
          origin: picked.origin,
          selected: picked.selected,
          user: pickedUser,
        }
      : null;
  }, [servers, users]);

  const effectiveActiveId = servers.some((s) => s.id === activeServerId)
    ? activeServerId
    : OFFICIAL_SERVER_ID;

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      servers,
      progressMap,
      cloudAlert,
      cloudSummary,
      activeAccount,
      activeServerId: effectiveActiveId,
      setActiveServerId,
      toggleSelected,
      saveServer,
      deleteServer,
      serverForm,
      setServerForm,
      confirmDelete,
      setConfirmDelete,
      registerSyncSlot,
      openServerPanel,
    }),
    [
      servers,
      progressMap,
      cloudAlert,
      cloudSummary,
      activeAccount,
      effectiveActiveId,
      toggleSelected,
      saveServer,
      deleteServer,
      serverForm,
      confirmDelete,
      registerSyncSlot,
      openServerPanel,
    ],
  );

  return (
    <CloudSyncContext.Provider value={value}>
      {children}
      {servers.map((s) => (
        <CloudPanel
          key={s.id}
          board={board}
          ready={ready}
          restore={restore}
          getWorkspaceNav={getWorkspaceNav}
          server={s}
          selected={s.selected}
          onSelected={(selected) =>
            setServers((current) => {
              const next = current.map((v) =>
                v.id === s.id ? { ...v, selected } : v,
              );
              writeLocalJson(KEY, next);
              return next;
            })
          }
          visible={syncTabOpen && effectiveActiveId === s.id && !serverForm && !confirmDelete}
          embedded
          portalTarget={syncSlot}
          onClose={() => {}}
          onAttention={(alert) => reportAttention(s.id, alert)}
          onProgress={(p) => reportServerProgress(s.id, p)}
          onUserChange={(u) => reportUser(s.id, u)}
        />
      ))}
    </CloudSyncContext.Provider>
  );
}

export function useCloudSync() {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) {
    throw new Error("useCloudSync must be used inside CloudSyncProvider");
  }
  return ctx;
}

export function SyncSettingsPanel() {
  const {
    servers,
    progressMap,
    activeServerId,
    setActiveServerId,
    toggleSelected,
    saveServer,
    deleteServer,
    serverForm,
    setServerForm,
    confirmDelete,
    setConfirmDelete,
    registerSyncSlot,
  } = useCloudSync();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");

  const openAdd = () => {
    setConfirmDelete(null);
    setName("");
    setAddress("");
    setError("");
    setServerForm({ mode: "add" });
  };

  const openEdit = (server: CloudServer) => {
    setConfirmDelete(null);
    setName(server.name);
    setAddress(server.origin);
    setError("");
    setServerForm({ mode: "edit", server });
  };

  return (
    <div className="settings-sync-panel">
      <div className="settings-sync-servers">
        <div className="settings-sync-servers-head">
          <span>{tr("同步服务器")}</span>
          <button
            type="button"
            className="settings-sync-add-btn"
            onClick={openAdd}
          >
            <Plus size={14} aria-hidden="true" />
            <span>{tr("新增服务器")}</span>
          </button>
        </div>
        <div className="settings-sync-server-list">
          {servers.map((s) => {
            const isCustom = s.id !== OFFICIAL_SERVER_ID;
            const sProgress = progressMap[s.id];
            const isActive = activeServerId === s.id && !serverForm && !confirmDelete;
            return (
              <div
                key={s.id}
                className={
                  "cloud-server-row settings-sync-server-row" +
                  (isActive ? " is-active" : "")
                }
              >
                <button
                  type="button"
                  className="settings-sync-server-btn"
                  aria-pressed={activeServerId === s.id}
                  aria-label={s.name}
                  onClick={() => {
                    setServerForm(null);
                    setConfirmDelete(null);
                    setActiveServerId(s.id);
                  }}
                >
                  <span className="settings-sync-server-name">{s.name}</span>
                  {sProgress && sProgress.phase !== "idle" && (
                    <span
                      className="cloud-server-phase"
                      data-phase={sProgress.phase}
                    >
                      {tr(syncPhaseLabel(sProgress.phase))}
                    </span>
                  )}
                </button>
                {isCustom && (
                  <>
                    <button
                      type="button"
                      className="cloud-row-icon"
                      aria-label={tr("编辑服务器：{0}", s.name)}
                      title={tr("编辑服务器")}
                      onClick={() => openEdit(s)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="cloud-row-icon"
                      aria-label={tr("删除服务器：{0}", s.name)}
                      title={tr("删除服务器")}
                      onClick={() => {
                        setServerForm(null);
                        setConfirmDelete(s);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  role="switch"
                  className="cloud-switch"
                  aria-label={tr("自动同步：{0}", s.name)}
                  aria-checked={s.selected}
                  onClick={() => toggleSelected(s.id)}
                >
                  <span aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {serverForm && (
        <form
          className="cloud-panel cloud-panel-embedded settings-sync-form"
          aria-label={
            serverForm.mode === "edit" ? tr("编辑服务器") : tr("新增服务器")
          }
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setServerForm(null);
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            try {
              saveServer(
                serverForm.mode,
                name,
                address,
                serverForm.mode === "edit" ? serverForm.server : undefined,
              );
              setName("");
              setAddress("");
              setError("");
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <h3>
            {serverForm.mode === "edit" ? tr("编辑服务器") : tr("新增服务器")}
          </h3>
          <label>
            {tr("服务器地址")}
            <input
              required
              autoFocus
              type="url"
              autoComplete="url"
              placeholder="https://yua.example.com"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>
          <label>
            {tr("服务器名称")}
            <input
              required
              maxLength={80}
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {error && <p role="alert">{tr(error)}</p>}
          <div className="settings-form-actions">
            <button type="button" onClick={() => setServerForm(null)}>
              {tr("取消")}
            </button>
            <button
              type="submit"
              className="cloud-primary"
              disabled={!name.trim() || !address.trim()}
            >
              {tr("确认")}
            </button>
          </div>
        </form>
      )}

      {confirmDelete && (
        <section
          className="cloud-panel cloud-panel-embedded settings-sync-confirm"
          role="alertdialog"
          aria-label={tr("确认删除服务器？")}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setConfirmDelete(null);
            }
          }}
        >
          <h3>{tr("确认删除服务器？")}</h3>
          <p>
            {tr(
              "将移除服务器「{0}」，本地画布内容保留不受影响。",
              confirmDelete.name,
            )}
          </p>
          <div className="cloud-actions">
            <button type="button" autoFocus onClick={() => setConfirmDelete(null)}>
              {tr("取消")}
            </button>
            <button
              type="button"
              className="cloud-primary"
              onClick={() => void deleteServer(confirmDelete)}
            >
              {tr("确认删除")}
            </button>
          </div>
        </section>
      )}

      <div
        ref={registerSyncSlot}
        className="settings-sync-panel-slot"
        hidden={Boolean(serverForm || confirmDelete)}
      />
    </div>
  );
}
