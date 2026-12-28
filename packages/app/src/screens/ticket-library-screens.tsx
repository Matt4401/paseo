import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { AgentLibrarySections } from "@/agent-library/settings-sections";
import { AgentProfilePage, AgentProfilesListAndItem } from "@/agent-profiles";
import { PageLayout } from "@/components/page-layout";
import {
  SettingsLeaveGuard,
  useLeaveAfterOwnAction,
  useSettingsLeave,
} from "@/components/settings/unsaved-changes";
import { useStableEvent } from "@/hooks/use-stable-event";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { HostOfflineConnectionBanner } from "@/screens/settings/host-page";
import { backToBoard } from "@/tickets/navigation";

/** The host's agent profiles, one step from the board that assigns them. */
export function TicketAgentsScreen({ serverId }: { serverId: string }) {
  return (
    <SettingsLeaveGuard>
      <View style={styles.screen}>
        <TicketAgents key={serverId} serverId={serverId} />
      </View>
    </SettingsLeaveGuard>
  );
}

function TicketAgents({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const { confirmLeave } = useSettingsLeave();
  const leaveAfterOwnAction = useLeaveAfterOwnAction();
  /** The profile whose page is open. Its id is null while it is new. */
  const [open, setOpen] = useState<{ profileId: string | null } | null>(null);
  const openProfile = useCallback(
    (profileId: string | null) => confirmLeave(() => setOpen({ profileId })),
    [confirmLeave],
  );
  const closeProfile = useCallback(() => confirmLeave(() => setOpen(null)), [confirmLeave]);
  const leaveForBoard = useCallback(() => confirmLeave(backToBoard), [confirmLeave]);
  // The answer to "remove?" arrives late, so this reads what is open at that moment.
  const handleRemoved = useStableEvent((_serverId: string, profileId: string) => {
    if (open?.profileId === profileId) leaveAfterOwnAction(() => setOpen(null));
  });
  const item = useMemo(
    () =>
      open && {
        key: open.profileId === null ? "new" : `edit:${open.profileId}`,
        page: (
          <AgentProfilePage
            serverId={serverId}
            profileId={open.profileId}
            onBack={closeProfile}
            onOpenProfile={openProfile}
          />
        ),
      },
    [closeProfile, open, openProfile, serverId],
  );
  return (
    <AgentProfilesListAndItem
      listKey={`ticket-agents:${serverId}`}
      title={t("settings.host.agentProfiles.sectionTitle")}
      item={item}
      onBack={open ? closeProfile : leaveForBoard}
      onWideBack={leaveForBoard}
      serverId={serverId}
      selectedProfileId={open?.profileId ?? null}
      onOpenProfile={openProfile}
      onProfileRemoved={handleRemoved}
    />
  );
}

/** The host's skills and MCP servers, which agent profiles pick from. */
export function TicketSkillsScreen({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const connected = useHostRuntimeIsConnected(serverId);
  return (
    <View style={styles.screen}>
      <PageLayout title={t("tickets.skills")} onBack={backToBoard} testID="ticket-skills-page">
        <HostOfflineConnectionBanner serverId={serverId} showFallback={!connected} />
        <AgentLibrarySections serverId={serverId} />
      </PageLayout>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.colors.surface0 },
}));
