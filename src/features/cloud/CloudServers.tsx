import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Pencil, Plus, Trash2 } from "../../shared/icons";
import { t as tr } from "../../shared/i18n";
import type { Board, Navigation, View } from "../../data";
import { OFFICIAL_SERVER_ID } from "./officialAuth";
import { syncPhaseLabel, type CloudLiveSummary, type SyncProgress } from "./syncEngine";
import {
  CloudSyncManager,
  type CloudAccountSummary,
  type CloudServer,
  type ServerFormState,
} from "./cloudSyncManager";

export type { CloudServer, CloudAccountSummary };

const CloudPanel = lazy(() =>
  import("./CloudPanel").then((m) => ({ default: m.CloudPanel })),
);
const ConflictResolver = lazy(() =>
  import("./ConflictResolver").then((m) => ({ default: m.ConflictResolver })),
);

type CloudSyncContextValue = {
  manager: CloudSyncManager;
  servers: CloudServer[];
  progressMap: Record<string, SyncProgress>;
  cloudAlert: boolean;
  cloudSummary: CloudLiveSummary | null;
  activeAccount: CloudAccountSummary | null;
  activeServerId: string;
  setActiveServerId: (id: string) => void;
  toggleSelected: (id: string) => void;
  setServerSelected: (id: string, selected: boolean) => void;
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
  openServerPanel: (serverId: string) => void;
};

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export function CloudSyncProvider({
  board,
  ready,
  restore,
  adoptSynced,
  getWorkspaceNav,
  syncTabOpen,
  onOpenSyncSettings,
  children,
}: {
  board: Board;
  ready: boolean;
  restore: (b: Board, view?: View, navigation?: Navigation) => void;
  adoptSynced?: (b: Board, view?: View, navigation?: Navigation) => void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation };
  syncTabOpen: boolean;
  onOpenSyncSettings: (serverId: string) => void;
  children: ReactNode;
}) {
  const hostRefs = useRef({
    board,
    ready,
    restore,
    adoptSynced,
    getWorkspaceNav,
    onOpenSyncSettings,
  });
  hostRefs.current = {
    board,
    ready,
    restore,
    adoptSynced,
    getWorkspaceNav,
    onOpenSyncSettings,
  };

  const managerRef = useRef<CloudSyncManager | null>(null);
  if (!managerRef.current) {
    managerRef.current = new CloudSyncManager({
      getBoard: () => hostRefs.current.board,
      isReady: () => hostRefs.current.ready,
      restore: (b, view, navigation) =>
        hostRefs.current.restore(b, view, navigation),
      adoptSynced: (b, view, navigation) =>
        (hostRefs.current.adoptSynced || hostRefs.current.restore)(
          b,
          view,
          navigation,
        ),
      getWorkspaceNav: () => hostRefs.current.getWorkspaceNav?.(),
      onOpenSyncSettings: (serverId) =>
        hostRefs.current.onOpenSyncSettings(serverId),
    });
  }
  const manager = managerRef.current;

  useEffect(() => {
    manager.start();
    return () => manager.stop();
  }, [manager]);

  useEffect(() => {
    const deepLink = manager.consumeInitialDeepLink();
    if (deepLink) hostRefs.current.onOpenSyncSettings(deepLink);
  }, [manager]);

  useEffect(() => {
    manager.syncWorkspace(board, ready);
  }, [manager, board, ready]);

  useEffect(() => {
    manager.setSyncTabOpen(syncTabOpen);
  }, [manager, syncTabOpen]);

  const snap = useSyncExternalStore(
    manager.subscribe,
    manager.getSnapshot,
    manager.getSnapshot,
  );

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      manager,
      servers: snap.servers,
      progressMap: snap.progressMap,
      cloudAlert: snap.cloudAlert,
      cloudSummary: snap.cloudSummary,
      activeAccount: snap.activeAccount,
      activeServerId: snap.activeServerId,
      setActiveServerId: manager.setActiveServerId,
      toggleSelected: manager.toggleSelected,
      setServerSelected: manager.setServerSelected,
      saveServer: manager.saveServer,
      deleteServer: manager.deleteServer,
      serverForm: snap.serverForm,
      setServerForm: manager.setServerForm,
      confirmDelete: snap.confirmDelete,
      setConfirmDelete: manager.setConfirmDelete,
      openServerPanel: manager.openServerPanel,
    }),
    [manager, snap],
  );

  const resolverEntry = snap.resolverEntry;
  const resolverSessionHandle = resolverEntry
    ? manager.getSession(resolverEntry.serverId)
    : undefined;

  return (
    <CloudSyncContext.Provider value={value}>
      {children}
      {resolverEntry && resolverSessionHandle && (
        <Suspense fallback={null}>
          <ConflictResolver
            localBoard={resolverEntry.session.localBoard}
            remoteBoard={resolverEntry.session.remoteBoard}
            baseMerged={resolverEntry.session.baseMerged}
            conflicts={resolverEntry.session.conflicts}
            autoMergedCount={resolverEntry.session.autoMergedCount}
            remoteRevision={resolverEntry.session.remoteRevision}
            remoteUpdatedAt={resolverEntry.session.remoteUpdatedAt}
            busy={resolverEntry.busy}
            onCancel={() => resolverSessionHandle.closeConflictResolver()}
            onApply={(resolvedBoard) =>
              resolverSessionHandle.applyResolvedBoard(resolvedBoard)
            }
          />
        </Suspense>
      )}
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
    manager,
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
            const isActive =
              activeServerId === s.id && !serverForm && !confirmDelete;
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
            <button
              type="button"
              autoFocus
              onClick={() => setConfirmDelete(null)}
            >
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

      {!serverForm && !confirmDelete && (
        <div className="settings-sync-panel-slot">
          <Suspense fallback={null}>
            <CloudPanel serverId={activeServerId} manager={manager} />
          </Suspense>
        </div>
      )}
    </div>
  );
}
