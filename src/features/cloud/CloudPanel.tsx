import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  Download,
  LogOut,
  RefreshCw,
  RotateCcw,
} from "../../shared/icons";
import { locale, t as tr } from "../../shared/i18n";
import { ModalBackdrop } from "../../shared/ModalBackdrop";
import type { CloudSyncManager } from "./cloudSyncManager";
import { isActiveSyncPhase, syncPhaseLabel } from "./syncEngine";
import { resolveOriginUrl, UserAvatar } from "./UserAvatar";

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

const noopSubscribe = () => () => {};

export function CloudPanel({
  serverId,
  manager,
}: {
  serverId: string;
  manager: CloudSyncManager;
}) {
  const { setServerSelected } = manager;
  const session = manager.getSession(serverId);
  const snapshot = useSyncExternalStore(
    session ? session.subscribe : noopSubscribe,
    () => (session ? session.getSnapshot() : null),
    () => null,
  );
  const logoutButton = useRef<HTMLButtonElement>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [showRecoveries, setShowRecoveries] = useState(false);

  useEffect(() => {
    setConfirmLogout(false);
    setShowRecoveries(false);
  }, [serverId]);

  useEffect(() => {
    if (!session) return;
    session.setOpen(true);
    return () => {
      session.setOpen(false);
    };
  }, [session]);

  if (!session || !snapshot) return null;

  const {
    server,
    selected,
    user,
    available,
    checking,
    connection,
    online,
    ready,
    status,
    conflict,
    busy,
    loggingIn,
    lastSyncedAt,
    remoteRevision,
    remoteUpdatedAt,
    dataUrl,
    recoveries,
    conflictInfo,
    progress,
  } = snapshot;

  const cancelLogout = () => {
    setConfirmLogout(false);
    requestAnimationFrame(() => logoutButton.current?.focus());
  };

  const confirmAndLogout = () => {
    setConfirmLogout(false);
    void session.logout(() => setServerSelected(server.id, false));
  };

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

  return (
    <>
      <section
        className="cloud-panel cloud-panel-embedded"
        inert={confirmLogout}
        aria-label={tr("同步设置")}
      >
        <div className="cloud-embedded-heading">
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
              onClick={() => session.login()}
              aria-label={tr("使用 Yua 账号登录")}
            >
              <span>{tr("使用 Yua 账号登录")}</span>
            </button>
            <button
              className="cloud-icon-button"
              disabled={checking}
              aria-label={tr("刷新连接状态")}
              title={tr("刷新连接状态")}
              onClick={() => session.refreshSession()}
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
                    <span className="cloud-account-email">{user.email}</span>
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
                onClick={() => setServerSelected(server.id, !selected)}
              >
                <span aria-hidden="true" />
              </button>
            </div>
            <div className="cloud-actions cloud-transfer-actions">
              <button
                disabled={busy || !ready || !online || !available}
                onClick={() => void session.transfer("pull")}
              >
                {tr("手动拉取")}
              </button>
              <button
                className="cloud-primary"
                disabled={busy || !ready || !online || !available}
                onClick={() => void session.transfer("upload")}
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
                    onClick={() => void session.openConflictResolver()}
                  >
                    {tr("分屏对比处理冲突")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => session.downloadLocalBackup()}
                  >
                    {tr("下载本地副本")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void session.forceAdoptRemote()}
                  >
                    {tr("备份本地并采用云端")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void session.forcePublishLocal()}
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
                        onClick={() => session.downloadRecoveryEntry(item.id)}
                      >
                        <Download size={15} />
                      </button>
                      <button
                        type="button"
                        className="cloud-icon-button"
                        disabled={busy || !ready}
                        aria-label={tr("恢复此副本")}
                        title={tr("恢复此副本")}
                        onClick={() => session.restoreRecoveryEntry(item.id)}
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

      {confirmLogout &&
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
                <button className="cloud-primary" onClick={confirmAndLogout}>
                  {tr("退出登录")}
                </button>
              </div>
            </section>
          </ModalBackdrop>,
          document.body,
        )}
    </>
  );
}
