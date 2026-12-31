import { navigateMenu } from "./menuKeyboard";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Download,
  Folder,
  PanelsTopLeft,
  Settings,
  Upload,
  User,
  X,
} from "./icons";
import { PwaControls } from "./PwaControls";
import { t as tr } from "./i18n";
import { isMacPlatform } from "./MenuShortcut";
import { isPrimaryMod } from "./shortcutScope";
import type { SettingsTab } from "./SettingsDialog";

export type SettingsMenuCloudProps = {
  alert: boolean;
  summary: {
    serverId: string;
    serverName: string;
    phase: string;
    label: string;
    completed?: number;
    total?: number;
  } | null;
  account: {
    serverId: string;
    serverName: string;
    selected: boolean;
    name: string;
    email?: string;
    triggerAvatar?: ReactNode;
    accountAvatar?: ReactNode;
  } | null;
  defaultServerId: string;
  onOpenServer: (serverId: string) => void;
};

export type SettingsMenuProps = {
  ready: boolean;
  saveStatus: string;
  beforeUpdate: () => Promise<void>;
  onImport: () => void;
  onExportWorkspace: () => void;
  exporting?: boolean;
  onOpenSettings: (tab?: SettingsTab, serverId?: string) => void;
  viewMode: "canvas" | "tree";
  onViewModeChange: (mode: "canvas" | "tree") => void;
  cloud?: SettingsMenuCloudProps;
};

export function SettingsMenu({
  ready,
  saveStatus,
  beforeUpdate,
  onImport,
  onExportWorkspace,
  exporting,
  onOpenSettings,
  viewMode,
  onViewModeChange,
  cloud,
}: SettingsMenuProps) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const cloudAlert = cloud?.alert ?? false;
  const cloudSummary = cloud?.summary ?? null;
  const activeAccount = cloud?.account ?? null;
  const [open, setOpen] = useState(false);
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
  const openSync = (serverId: string) => {
    close();
    if (cloud) cloud.onOpenServer(serverId);
    else onOpenSettings("sync", serverId);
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
  const isMac = isMacPlatform();
  const importTooltip = `${tr("导入")} (${isMac ? "⌘O" : "Ctrl+O"})`;
  const exportTooltip = `${tr("导出全部画布")} (${isMac ? "⌘⇧E" : "Ctrl+Shift+E"})`;
  return (
    <div className="settings-menu save-indicator" data-state={saveStatus}>
      {cloudSummary && (
        <button
          type="button"
          className="floating-button cloud-live-pill"
          data-phase={cloudSummary.phase}
          aria-label={`${cloudSummary.serverName} · ${cloudSummary.label}`}
          title={`${cloudSummary.serverName} · ${cloudSummary.label}`}
          onClick={() => openSync(cloudSummary.serverId)}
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
            ? `${activeAccount.name} · ${tr("设置")} · ${attentionText}`
            : `${tr("设置")} · ${attentionText}`
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
      >
        {activeAccount?.triggerAvatar ? (
          activeAccount.triggerAvatar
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
          if (!isPrimaryMod(event)) return;
          const key = event.key.toLowerCase();
          if (ready && (key === "o" || (key === "e" && event.shiftKey))) {
            event.preventDefault();
            event.stopPropagation();
            close();
            if (key === "o") onImport();
            else onExportWorkspace();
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
              aria-label={tr("账号与同步：{0}", activeAccount.name)}
              onClick={() => openSync(activeAccount.serverId)}
            >
              {activeAccount.accountAvatar}
              <span className="settings-account-info">
                <span className="settings-account-name">
                  {activeAccount.name}
                </span>
                {activeAccount.email && (
                  <span className="settings-account-sub">
                    {activeAccount.email}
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
              onClick={() => openSync(cloud?.defaultServerId ?? "official")}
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
              onOpenSettings("preferences");
            }}
          >
            <Settings size={16} />
            <span>{tr("设置")}</span>
          </button>
        </div>

        <div className="settings-section">
          <div className="settings-io-row">
            <button
              type="button"
              className="settings-io-btn"
              disabled={!ready}
              data-tooltip={importTooltip}
              onClick={() => {
                close();
                onImport();
              }}
            >
              <Upload size={15} />
              <span>{tr("导入")}</span>
            </button>
            <button
              type="button"
              className="settings-io-btn"
              disabled={!ready || exporting}
              data-tooltip={exportTooltip}
              aria-label={tr("导出")}
              title={tr("导出全部画布")}
              onClick={() => {
                close();
                onExportWorkspace();
              }}
            >
              <Download size={15} />
              <span>{tr("导出")}</span>
            </button>
          </div>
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
