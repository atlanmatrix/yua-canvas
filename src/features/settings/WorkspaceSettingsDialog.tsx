import {
  SettingsDialog,
  type SettingsTab,
} from "../../shared/SettingsDialog";
import type { DefaultViewMode } from "../../shared/i18n";
import { SyncSettingsPanel } from "../cloud/CloudServers";
import {
  MasterPasswordPanel,
  type PasswordAction,
} from "../canvas/MasterPasswordDialog";
import { ContactsPanel } from "../schedule/PersonalCenterDialog";
import type { ContactEntry } from "../schedule/contactsData";

export type { SettingsTab };

export function WorkspaceSettingsDialog({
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
  return (
    <SettingsDialog
      tab={tab}
      onTabChange={onTabChange}
      onClose={onClose}
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      syncPanel={<SyncSettingsPanel />}
      securityPanel={
        <MasterPasswordPanel
          configured={passwordConfigured}
          verified={passwordVerified}
          onSubmit={onPasswordSubmit}
          onClear={onPasswordClear}
        />
      }
      contactsPanel={
        <ContactsPanel contacts={contacts} onChange={onContactsChange} />
      }
    />
  );
}
