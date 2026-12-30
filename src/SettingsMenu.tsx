import { navigateMenu } from "./menuKeyboard";
import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronRight,
  Folder,
  LockKeyhole,
  PanelsTopLeft,
  Settings,
  Upload,
  User,
  Users,
  X,
} from "./icons";
import { CloudServers, type CloudAccountSummary } from "./CloudServers";
import { OFFICIAL_SERVER_ID } from "./officialAuth";
import { PreferencesControls } from "./PreferencesControls";
import { PwaControls } from "./PwaControls";
import { UserAvatar } from "./UserAvatar";
import { t as tr } from "./i18n";
import type { Board, Navigation, View } from "./storage";
import { ExportMenu, type ExportFormat } from "./ExportMenu";
import { MenuButton } from "./MenuShortcut";
import type { CloudLiveSummary } from "./syncEngine";

export function SettingsMenu({
  board,
  ready,
  restore,
  getWorkspaceNav,
  saveStatus,
  beforeUpdate,
  onImport,
  onExport,
  exporting,
  onPassword,
  onPersonalCenter,
  viewMode,
  onViewModeChange,
}: {
  board: Board;
  ready: boolean;
  restore: (board: Board, view?: View, navigation?: Navigation) => void;
  getWorkspaceNav?: () => { view: View; navigation: Navigation };
  saveStatus: string;
  beforeUpdate: () => Promise<void>;
  onImport: () => void;
  onExport: (format: ExportFormat) => void;
  exporting?: boolean;
  onPassword: () => void;
  onPersonalCenter: () => void;
  viewMode: "canvas" | "tree";
  onViewModeChange: (mode: "canvas" | "tree") => void;
}) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [cloudAlert, setCloudAlert] = useState(false);
  const [cloudSummary, setCloudSummary] = useState<CloudLiveSummary | null>(
    null,
  );
  const [activeAccount, setActiveAccount] =
    useState<CloudAccountSummary | null>(null);
  const [openServerReq, setOpenServerReq] = useState<{
    serverId: string;
    seq: number;
  } | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const close = (restoreFocus = false) => {
    panel.current?.hidePopover?.();
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  };
  const openServer = (serverId: string) => {
    close();
    setOpenServerReq((prev) => ({
      serverId,
      seq: (prev?.seq ?? 0) + 1,
    }));
  };
  const attention =
    saveStatus === "保存失败"
      ? "error"
      : cloudAlert || !online
        ? "warn"
        : undefined;
  const attentionText =
    saveStatus === "保存失败"
      ? tr("保存失败")
      : cloudAlert
        ? tr("云同步需要关注")
        : !online
          ? tr("当前处于离线状态")
          : tr(saveStatus);
  const accountSyncState = (() => {
    if (!activeAccount) return "idle" as const;
    if (cloudSummary && cloudSummary.serverId === activeAccount.serverId) {
      if (cloudSummary.phase === "error") return "error" as const;
      if (
        cloudSummary.phase === "conflict" ||
        cloudSummary.phase === "offline"
      )
        return "warn" as const;
      return "active" as const;
    }
    return activeAccount.selected ? ("synced" as const) : ("idle" as const);
  })();
  const accountSyncLabel = (() => {
    if (!activeAccount) return "";
    if (cloudSummary && cloudSummary.serverId === activeAccount.serverId) {
      return `${activeAccount.serverName} · ${cloudSummary.label}`;
    }
    return activeAccount.selected
      ? `${activeAccount.serverName} · ${tr("自动同步")}`
      : `${activeAccount.serverName} · ${tr("已登录")}`;
  })();
  return (
    <div className="settings-menu save-indicator" data-state={saveStatus}>
      {cloudSummary && (
        <button
          type="button"
          className="floating-button cloud-live-pill"
          data-phase={cloudSummary.phase}
          aria-label={`${cloudSummary.serverName} · ${cloudSummary.label}`}
          title={`${cloudSummary.serverName} · ${cloudSummary.label}`}
          onClick={() => openServer(cloudSummary.serverId)}
        >
          <span className="cloud-live-dot" aria-hidden="true" />
          <span className="cloud-live-label">{cloudSummary.label}</span>
          {typeof cloudSummary.completed === "number" &&
            typeof cloudSummary.total === "number" &&
            cloudSummary.total > 0 && (
              <span className="cloud-live-count">
                {cloudSummary.completed}/{cloudSummary.total}
              </span>
            )}
        </button>
      )}
      <button
        ref={trigger}
        className={
          "floating-button settings-trigger" +
          (activeAccount ? " has-avatar" : "")
        }
        data-attention={attention}
        data-signed-in={activeAccount ? "true" : undefined}
        aria-label={tr("设置")}
        data-tooltip={
          activeAccount
            ? `${activeAccount.user.name} · ${tr("设置")} · ${attentionText}`
            : `${tr("设置")} · ${attentionText}`
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
      >
        {activeAccount ? (
          <UserAvatar
            origin={activeAccount.origin}
            user={activeAccount.user}
            className="settings-trigger-avatar"
            iconSize={18}
          />
        ) : (
          <Settings size={18} />
        )}
        {attention && <span className="settings-badge" aria-hidden="true" />}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="settings-popover"
        role={open ? "dialog" : undefined}
        aria-label={tr("设置")}
        onToggle={(event) => {
          const expanded = event.currentTarget.matches(":popover-open");
          setOpen(expanded);
          if (
            expanded &&
            document.activeElement?.matches(".settings-trigger:focus-visible")
          )
            event.currentTarget
              .querySelector<HTMLButtonElement>("button:enabled")
              ?.focus({ preventScroll: true });
        }}
        onKeyDownCapture={(event) => {
          if (!(event.metaKey || event.ctrlKey)) return;
          const key = event.key.toLowerCase();
          if (ready && (key === "o" || (key === "e" && event.shiftKey))) {
            event.preventDefault();
            event.stopPropagation();
            close();
            if (key === "o") onImport();
            else onExport("canvas");
          }
        }}
        onKeyDown={(event) => {
          navigateMenu(event);
          event.stopPropagation();
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {activeAccount ? (
          <div className="settings-header is-signed-in">
            <button
              type="button"
              className="settings-account-card"
              aria-label={tr("账号与同步：{0}", activeAccount.user.name)}
              onClick={() => openServer(activeAccount.serverId)}
            >
              <UserAvatar
                origin={activeAccount.origin}
                user={activeAccount.user}
                className="settings-account-avatar"
                iconSize={16}
              />
              <span className="settings-account-info">
                <span className="settings-account-name">
                  {activeAccount.user.name}
                </span>
                {activeAccount.user.email && (
                  <span className="settings-account-sub">
                    {activeAccount.user.email}
                  </span>
                )}
                <span
                  className="settings-account-status"
                  data-state={accountSyncState}
                >
                  <span className="settings-account-dot" aria-hidden="true" />
                  <span>{accountSyncLabel}</span>
                </span>
              </span>
              <ChevronRight
                size={14}
                className="settings-account-chevron"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="settings-close"
              aria-label={tr("关闭设置")}
              onClick={() => close(true)}
            >
              <X size={16} />
            </button>
          </div>
        ) : (
          <div className="settings-header">
            <div className="settings-heading">
              <h2>{tr("设置")}</h2>
              <button
                type="button"
                className="settings-close"
                aria-label={tr("关闭设置")}
                onClick={() => close(true)}
              >
                <X size={16} />
              </button>
            </div>
            <button
              type="button"
              className="settings-account-card is-guest"
              onClick={() => openServer(OFFICIAL_SERVER_ID)}
            >
              <span className="settings-guest-avatar" aria-hidden="true">
                <User size={16} />
              </span>
              <span className="settings-account-info">
                <span className="settings-account-name">
                  {tr("登录 Yua 账号")}
                </span>
                <span className="settings-account-sub">
                  {tr("本地模式 · 开启云端多端同步")}
                </span>
              </span>
              <ChevronRight
                size={14}
                className="settings-account-chevron"
                aria-hidden="true"
              />
            </button>
          </div>
        )}

        <div className="settings-section">
          <div className="settings-section-label">{tr("工作区")}</div>
          <button
            type="button"
            className="settings-action"
            disabled={!ready}
            onClick={() => {
              close();
              onViewModeChange(viewMode === "tree" ? "canvas" : "tree");
            }}
          >
            {viewMode === "tree" ? (
              <PanelsTopLeft size={16} />
            ) : (
              <Folder size={16} />
            )}
            <span>{viewMode === "tree" ? tr("画布视图") : tr("文件树视图")}</span>
          </button>
          <button
            type="button"
            className="settings-action"
            disabled={!ready}
            onClick={() => {
              close();
              onPersonalCenter();
            }}
          >
            <Users size={16} />
            <span>{tr("个人中心")}</span>
            <span className="settings-action-meta" aria-hidden="true">
              {tr("通讯录")}
            </span>
          </button>
          <button
            type="button"
            className="settings-action"
            disabled={!ready}
            onClick={() => {
              close();
              onPassword();
            }}
          >
            <LockKeyhole size={16} />
            <span>{tr("主密码")}</span>
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-section-label">{tr("数据与同步")}</div>
          <CloudServers
            board={board}
            ready={ready}
            restore={restore}
            getWorkspaceNav={getWorkspaceNav}
            onOpen={() => close()}
            onAttentionChange={setCloudAlert}
            onSummaryChange={setCloudSummary}
            onAccountChange={setActiveAccount}
            openServerRequest={openServerReq}
          />
          <MenuButton
            type="button"
            className="settings-action"
            shortcut="import"
            disabled={!ready}
            onClick={() => {
              close();
              onImport();
            }}
          >
            <Upload size={16} />
            <span>{tr("导入")}</span>
          </MenuButton>
          <ExportMenu
            key={open ? "open" : "closed"}
            settings
            disabled={!ready || exporting}
            onExport={(format) => {
              close();
              onExport(format);
            }}
          />
        </div>

        <div className="settings-section">
          <div className="settings-section-label">{tr("偏好设置")}</div>
          <PreferencesControls showLabels />
        </div>

        <div className="settings-footer">
          <PwaControls beforeUpdate={beforeUpdate} />
          <div
            className={
              "settings-save-status" + (saveStatus === "保存失败" ? " error" : "")
            }
            role="status"
          >
            <span aria-hidden="true" />
            <span>{tr(saveStatus)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
