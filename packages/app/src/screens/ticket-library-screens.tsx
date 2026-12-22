import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { AgentLibrarySections } from "@/agent-library/settings-sections";
import { AgentProfilesPage, type AgentProfilesBeforeLeaveGuard } from "@/agent-profiles";
import { PageLayout } from "@/components/page-layout";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { backToBoard } from "@/tickets/navigation";

/** The host's agent profiles, one step from the board that assigns them. */
export function TicketAgentsScreen({ serverId }: { serverId: string }) {
  const guard = useRef<AgentProfilesBeforeLeaveGuard | null>(null);
  const registerGuard = useCallback((next: AgentProfilesBeforeLeaveGuard | null) => {
    guard.current = next;
  }, []);
  const handleBack = useCallback(() => {
    const leave = async () => {
      if (guard.current?.isDirty() && !(await guard.current.confirmDiscard())) return;
      backToBoard();
    };
    void leave();
  }, []);
  return (
    <View style={styles.screen}>
      <AgentProfilesPage
        serverId={serverId}
        onBack={handleBack}
        onRegisterBeforeLeave={registerGuard}
      />
    </View>
  );
}

/** The host's skills and MCP servers, which agent profiles pick from. */
export function TicketSkillsScreen({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const connected = useHostRuntimeIsConnected(serverId);
  return (
    <View style={styles.screen}>
      <PageLayout title={t("tickets.skills")} onBack={backToBoard} testID="ticket-skills-page">
        {connected ? (
          <AgentLibrarySections serverId={serverId} />
        ) : (
          <SettingsCard>
            <SettingsRow hint={t("tickets.disconnected")} />
          </SettingsCard>
        )}
      </PageLayout>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.colors.surface0 },
}));
