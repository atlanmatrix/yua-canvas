import { useEffect, useRef } from "react";
import { ModalBackdrop } from "./ModalBackdrop";
import { Cloud, LockKeyhole, Settings2, Users, X } from "./icons";
import {
  setPreferences,
  usePreferences,
  t as tr,
  type DefaultDocFormat,
  type DefaultDocSize,
  type DefaultViewMode,
} from "./i18n";
import { PreferencesControls } from "./PreferencesControls";
import { SyncSettingsPanel } from "../features/cloud/CloudServers";
import { MasterPasswordPanel, type PasswordAction } from "../features/canvas/MasterPasswordDialog";
import { ContactsPanel } from "../features/schedule/PersonalCenterDialog";
import type { ContactEntry } from "../features/schedule/contactsData";

export type SettingsTab = "preferences" | "sync" | "security" | "contacts";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "preferences", label: "偏好设置" },
  { id: "sync", label: "同步设置" },
  { id: "security", label: "密码与安全" },
  { id: "contacts", label: "通讯录" },
];

function TabIcon({ id }: { id: SettingsTab }) {
  switch (id) {
    case "preferences":
      return <Settings2 size={16} aria-hidden="true" />;
    case "sync":
      return <Cloud size={16} aria-hidden="true" />;
    case "security":
      return <LockKeyhole size={16} aria-hidden="true" />;
    case "contacts":
      return <Users size={16} aria-hidden="true" />;
  }
}

export function SettingsDialog({
  tab,
  onTabChange,
  onClose,
  viewMode,
  onViewModeChange,
  contacts,
  onContactsChange,
  passwordConfigured,
  passwordVerified,
  onPasswordSubmit,
  onPasswordClear,
}: {
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  onClose: () => void;
  viewMode: DefaultViewMode;
  onViewModeChange: (mode: DefaultViewMode) => void;
  contacts: ContactEntry[];
  onContactsChange: (next: ContactEntry[]) => void;
  passwordConfigured: boolean;
  passwordVerified: boolean;
  onPasswordSubmit: (
    action: Exclude<PasswordAction, "clear">,
    password: string,
    newPassword: string,
  ) => Promise<void>;
  onPasswordClear: () => Promise<void>;
}) {
  const { defaultDocFormat, defaultDocSize } = usePreferences();
  const dialogRef = useRef<HTMLDivElement>(null);
  const activeTabMeta = TABS.find((t) => t.id === tab) ?? TABS[0];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229
      )
        return;
      const backdrop = dialogRef.current?.closest(".modal-backdrop");
      if (
        !backdrop ||
        document.querySelector("dialog:modal") ||
        [...document.querySelectorAll(".modal-backdrop")].at(-1) !== backdrop
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const docFormatOptions: { value: DefaultDocFormat; label: string }[] = [
    { value: "txt", label: "纯文本 (.txt)" },
    { value: "md", label: "Markdown (.md)" },
  ];
  const docSizeOptions: { value: DefaultDocSize; label: string }[] = [
    { value: "medium", label: "中 (460×342)" },
    { value: "large", label: "大 (918×681)" },
  ];
  const viewOptions: { value: DefaultViewMode; label: string }[] = [
    { value: "canvas", label: "画布视图" },
    { value: "tree", label: "文件树视图" },
  ];

  return (
    <ModalBackdrop
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={tr("设置")}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <nav
          className="settings-dialog-nav"
          role="tablist"
          aria-orientation="vertical"
          aria-label={tr("设置分类")}
        >
          <div className="settings-dialog-brand">{tr("设置")}</div>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`settings-tab-${item.id}`}
              aria-selected={tab === item.id}
              aria-controls={`settings-panel-${item.id}`}
              className={
                "settings-dialog-tab" + (tab === item.id ? " is-active" : "")
              }
              onClick={() => onTabChange(item.id)}
            >
              <TabIcon id={item.id} />
              <span>{tr(item.label)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-dialog-content">
          <div className="settings-dialog-header">
            <h2>{tr(activeTabMeta.label)}</h2>
            <button
              type="button"
              className="settings-close"
              aria-label={tr("关闭设置")}
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>

          <div
            role="tabpanel"
            id={`settings-panel-${tab}`}
            aria-labelledby={`settings-tab-${tab}`}
            className="settings-dialog-body"
          >
            {tab === "preferences" && (
              <div className="settings-prefs-panel">
                <section className="settings-card">
                  <div className="settings-card-title">{tr("语言与外观")}</div>
                  <PreferencesControls showLabels />
                </section>

                <section className="settings-card">
                  <div className="settings-card-title">{tr("文档偏好")}</div>
                  <div className="settings-pref-row">
                    <span>{tr("默认文档格式")}</span>
                    <div
                      className="settings-option-group"
                      role="radiogroup"
                      aria-label={tr("默认文档格式")}
                    >
                      {docFormatOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={defaultDocFormat === opt.value}
                          className="settings-option-btn"
                          onClick={() =>
                            setPreferences({ defaultDocFormat: opt.value })
                          }
                        >
                          {tr(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="settings-pref-row">
                    <span>{tr("默认文档尺寸")}</span>
                    <div
                      className="settings-option-group"
                      role="radiogroup"
                      aria-label={tr("默认文档尺寸")}
                    >
                      {docSizeOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={defaultDocSize === opt.value}
                          className="settings-option-btn"
                          onClick={() =>
                            setPreferences({ defaultDocSize: opt.value })
                          }
                        >
                          {tr(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="settings-card">
                  <div className="settings-card-title">{tr("视图偏好")}</div>
                  <div className="settings-pref-row">
                    <span>{tr("默认视图")}</span>
                    <div
                      className="settings-option-group"
                      role="radiogroup"
                      aria-label={tr("默认视图")}
                    >
                      {viewOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={viewMode === opt.value}
                          className="settings-option-btn"
                          onClick={() => onViewModeChange(opt.value)}
                        >
                          {tr(opt.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            )}

            {tab === "sync" && <SyncSettingsPanel />}

            {tab === "security" && (
              <MasterPasswordPanel
                configured={passwordConfigured}
                verified={passwordVerified}
                onSubmit={onPasswordSubmit}
                onClear={onPasswordClear}
              />
            )}

            {tab === "contacts" && (
              <ContactsPanel contacts={contacts} onChange={onContactsChange} />
            )}
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
