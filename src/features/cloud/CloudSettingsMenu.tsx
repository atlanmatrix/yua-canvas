import { useCloudSync } from "./CloudServers";
import { OFFICIAL_SERVER_ID } from "./officialAuth";
import { UserAvatar } from "./UserAvatar";
import {
  SettingsMenu,
  type SettingsMenuProps,
} from "../../shared/SettingsMenu";

export type CloudSettingsMenuProps = Omit<SettingsMenuProps, "cloud">;

export function CloudSettingsMenu(props: CloudSettingsMenuProps) {
  const { cloudAlert, cloudSummary, activeAccount, openServerPanel } =
    useCloudSync();
  return (
    <SettingsMenu
      {...props}
      cloud={{
        alert: cloudAlert,
        summary: cloudSummary
          ? {
              serverId: cloudSummary.serverId,
              serverName: cloudSummary.serverName,
              phase: cloudSummary.phase,
              label: cloudSummary.label,
              completed: cloudSummary.completed,
              total: cloudSummary.total,
            }
          : null,
        account: activeAccount
          ? {
              serverId: activeAccount.serverId,
              serverName: activeAccount.serverName,
              selected: activeAccount.selected,
              name: activeAccount.user.name,
              email: activeAccount.user.email,
              triggerAvatar: (
                <UserAvatar
                  origin={activeAccount.origin}
                  user={activeAccount.user}
                  className="settings-trigger-avatar"
                  iconSize={18}
                />
              ),
              accountAvatar: (
                <UserAvatar
                  origin={activeAccount.origin}
                  user={activeAccount.user}
                  className="settings-account-avatar"
                  iconSize={16}
                />
              ),
            }
          : null,
        defaultServerId: OFFICIAL_SERVER_ID,
        onOpenServer: openServerPanel,
      }}
    />
  );
}
