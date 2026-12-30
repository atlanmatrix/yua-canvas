import { ModalBackdrop } from "./ModalBackdrop";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ContextSubmenu } from "./CanvasContextMenu";
import { Cloud, Pencil, Plus, Trash2, X } from "./icons";
import { CloudPanel } from "./CloudPanel";
import { OFFICIAL_ORIGIN, serverOrigin } from "./cloud";
import {
  OFFICIAL_SERVER_ID,
  pendingCallbackServerId,
  serverTokenKey,
  serverUserCacheKey,
  type OfficialUser,
} from "./officialAuth";
import { t as tr } from "./i18n";
import { clearSyncState, type Board, type Navigation, type View } from "./storage";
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

const KEY = "yua-cloud-servers";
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
    const stored = JSON.parse(localStorage.getItem(KEY) || "null");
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

export function CloudServers(props: {
  board: Board;
  ready: boolean;
  restore: (b: Board, view?: View, navigation?: Navigation) => void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation };
  onOpen: () => void;
  onAttentionChange?: (alert: boolean) => void;
  onSummaryChange?: (summary: CloudLiveSummary | null) => void;
  onAccountChange?: (account: CloudAccountSummary | null) => void;
  openServerRequest?: { serverId: string; seq: number } | null;
}) {
  const [servers, setServers] = useState(read);
  const [alerts, setAlerts] = useState<Record<string, boolean>>({});
  const [users, setUsers] = useState<Record<string, OfficialUser | null>>({});
  const [progressMap, setProgressMap] = useState<Record<string, SyncProgress>>(
    {},
  );
  const [editing, setEditing] = useState<string | null>(
    () =>
      pendingCallbackServerId() ??
      (location.hash === "#cloud" ? OFFICIAL_SERVER_ID : null),
  );
  const [serverForm, setServerForm] = useState<
    | null
    | { mode: "add" }
    | { mode: "edit"; server: CloudServer }
  >(null);
  const [confirmDelete, setConfirmDelete] = useState<CloudServer | null>(null);
  const [name, setName] = useState(""),
    [address, setAddress] = useState(""),
    [error, setError] = useState("");

  useEffect(() => {
    if (props.openServerRequest?.serverId) {
      setEditing(props.openServerRequest.serverId);
    }
  }, [props.openServerRequest]);

  useEffect(() => {
    props.onSummaryChange?.(summarizeCloudProgress(servers, progressMap));
  }, [servers, progressMap, props.onSummaryChange]);

  useEffect(() => {
    const picked =
      servers.find((s) => s.selected && users[s.id]) ||
      servers.find((s) => users[s.id]);
    const pickedUser = picked ? users[picked.id] : null;
    props.onAccountChange?.(
      picked && pickedUser
        ? {
            serverId: picked.id,
            serverName: picked.name,
            origin: picked.origin,
            selected: picked.selected,
            user: pickedUser,
          }
        : null,
    );
  }, [servers, users, props.onAccountChange]);

  function save(next: CloudServer[]) {
    localStorage.setItem(KEY, JSON.stringify(next));
    setServers(next);
  }

  const reportAttention = (id: string, alert: boolean) => {
    setAlerts((current) => {
      if (!!current[id] === alert) return current;
      const next = { ...current, [id]: alert };
      props.onAttentionChange?.(Object.values(next).some(Boolean));
      return next;
    });
  };

  const reportUser = (id: string, nextUser: OfficialUser | null) => {
    setUsers((current) => {
      if (sameUser(current[id] ?? null, nextUser)) return current;
      return { ...current, [id]: nextUser };
    });
  };

  const reportServerProgress = (id: string, nextProgress: SyncProgress) => {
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
  };

  function openAddDialog() {
    setName("");
    setAddress("");
    setError("");
    setServerForm({ mode: "add" });
    props.onOpen();
  }

  function openEditDialog(server: CloudServer) {
    setName(server.name);
    setAddress(server.origin);
    setError("");
    setServerForm({ mode: "edit", server });
    props.onOpen();
  }

  async function deleteServer(target: CloudServer) {
    const next = servers.filter((v) => v.id !== target.id);
    save(next);
    if (!next.some((v) => v.origin === target.origin)) {
      try {
        localStorage.removeItem(serverTokenKey(target.origin));
        localStorage.removeItem(serverUserCacheKey(target.origin));
      } catch {}
    }
    await clearSyncState(target.id).catch(() => {});
    setAlerts((current) => {
      if (!(target.id in current)) return current;
      const updated = { ...current };
      delete updated[target.id];
      props.onAttentionChange?.(Object.values(updated).some(Boolean));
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
    if (editing === target.id) setEditing(null);
    setConfirmDelete(null);
  }

  return (
    <>
      <ContextSubmenu
        label={tr("云同步与分享")}
        menuLabel={tr("同步服务器")}
        icon={<Cloud size={16} />}
        buttonClassName="settings-action"
        buttonRole="button"
      >
        {servers.map((s) => {
          const isCustom = s.id !== OFFICIAL_SERVER_ID;
          const sProgress = progressMap[s.id];
          return (
            <div key={s.id} className="cloud-server-row">
              <button
                role="menuitem"
                aria-label={s.name}
                onClick={() => {
                  setEditing(s.id);
                  props.onOpen();
                }}
              >
                <span>{s.name}</span>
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
                    onClick={() => openEditDialog(s)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="cloud-row-icon"
                    aria-label={tr("删除服务器：{0}", s.name)}
                    title={tr("删除服务器")}
                    onClick={() => {
                      setConfirmDelete(s);
                      props.onOpen();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
              <button
                role="switch"
                className="cloud-switch"
                aria-label={tr("自动同步：{0}", s.name)}
                aria-checked={s.selected}
                onClick={() =>
                  save(
                    servers.map((v) =>
                      v.id === s.id ? { ...v, selected: !v.selected } : v,
                    ),
                  )
                }
              >
                <span aria-hidden="true" />
              </button>
            </div>
          );
        })}
        <div role="separator" className="cloud-menu-divider" />
        <button role="menuitem" onClick={openAddDialog}>
          <Plus size={16} />
          {tr("新增服务器")}
        </button>
      </ContextSubmenu>
      {servers.map((s) => (
        <CloudPanel
          key={s.id}
          {...props}
          server={s}
          selected={s.selected}
          onSelected={(selected) =>
            setServers((current) => {
              const next = current.map((v) =>
                v.id === s.id ? { ...v, selected } : v,
              );
              localStorage.setItem(KEY, JSON.stringify(next));
              return next;
            })
          }
          visible={editing === s.id}
          onClose={() => setEditing(null)}
          onAttention={(alert) => reportAttention(s.id, alert)}
          onProgress={(p) => reportServerProgress(s.id, p)}
          onUserChange={(u) => reportUser(s.id, u)}
          onEdit={
            s.id !== OFFICIAL_SERVER_ID ? () => openEditDialog(s) : undefined
          }
          onDelete={
            s.id !== OFFICIAL_SERVER_ID ? () => setConfirmDelete(s) : undefined
          }
        />
      ))}
      {serverForm &&
        createPortal(
          <ModalBackdrop className="modal-backdrop">
            <form
              className="modal compact cloud-panel"
              role="dialog"
              aria-modal="true"
              aria-label={
                serverForm.mode === "edit"
                  ? tr("编辑服务器")
                  : tr("新增服务器")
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
                  const origin = serverOrigin(address);
                  if (!name.trim()) throw Error("请输入服务器名称");
                  if (serverForm.mode === "add") {
                    if (servers.some((s) => s.origin === origin))
                      throw Error("服务器已存在");
                    const server: CloudServer = {
                      id: crypto.randomUUID(),
                      name: name.trim(),
                      origin,
                      selected: false,
                    };
                    save([...servers, server]);
                    setServerForm(null);
                    setName("");
                    setAddress("");
                    setError("");
                    setEditing(server.id);
                  } else {
                    const target = serverForm.server;
                    if (
                      servers.some(
                        (s) => s.id !== target.id && s.origin === origin,
                      )
                    )
                      throw Error("服务器已存在");
                    const originChanged = target.origin !== origin;
                    const next = servers.map((s) =>
                      s.id === target.id
                        ? { ...s, name: name.trim(), origin }
                        : s,
                    );
                    save(next);
                    if (originChanged) {
                      if (!next.some((v) => v.origin === target.origin)) {
                        try {
                          localStorage.removeItem(serverTokenKey(target.origin));
                          localStorage.removeItem(
                            serverUserCacheKey(target.origin),
                          );
                        } catch {}
                      }
                      void clearSyncState(target.id).catch(() => {});
                    }
                    setServerForm(null);
                    setName("");
                    setAddress("");
                    setError("");
                  }
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <div className="modal-heading">
                <h2>
                  {serverForm.mode === "edit"
                    ? tr("编辑服务器")
                    : tr("新增服务器")}
                </h2>
                <button
                  type="button"
                  className="cloud-icon-button"
                  aria-label={tr("关闭")}
                  onClick={() => setServerForm(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <label>
                {tr("服务器地址")}
                <input
                  required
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
              <button
                type="submit"
                className="cloud-primary"
                disabled={!name.trim() || !address.trim()}
              >
                {tr("确认")}
              </button>
            </form>
          </ModalBackdrop>,
          document.body,
        )}
      {confirmDelete &&
        createPortal(
          <ModalBackdrop className="modal-backdrop cloud-confirm-backdrop">
            <section
              className="modal compact cloud-panel"
              role="alertdialog"
              aria-modal="true"
              aria-label={tr("确认删除服务器？")}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setConfirmDelete(null);
                }
              }}
            >
              <h2>{tr("确认删除服务器？")}</h2>
              <p>
                {tr("将移除服务器「{0}」，本地画布内容保留不受影响。", confirmDelete.name)}
              </p>
              <div className="cloud-actions">
                <button autoFocus onClick={() => setConfirmDelete(null)}>
                  {tr("取消")}
                </button>
                <button
                  className="cloud-primary"
                  onClick={() => void deleteServer(confirmDelete)}
                >
                  {tr("确认删除")}
                </button>
              </div>
            </section>
          </ModalBackdrop>,
          document.body,
        )}
    </>
  );
}
