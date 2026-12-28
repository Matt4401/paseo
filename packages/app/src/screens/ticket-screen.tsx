import { useCallback, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { TicketBoard } from "@getpaseo/client/internal/daemon-client";
import type { Ticket } from "@getpaseo/protocol/tickets";
import { useAgentProfiles } from "@/agent-profiles";
import { MenuHeader } from "@/components/headers/menu-header";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { Button } from "@/components/ui/button";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useIsCompactFormFactor } from "@/constants/layout";
import { FilePanelLoading } from "@/file-panels/loading";
import { createLazyPanel } from "@/panels/lazy-panel";
import { HostOfflineConnectionBanner } from "@/screens/settings/host-page";
import { backToBoard } from "@/tickets/navigation";
import { TicketDetails } from "@/tickets/ticket-details";
import { TicketFormSheet } from "@/tickets/ticket-form-sheet";
import { TicketThread } from "@/tickets/ticket-thread";
import { useTicketActions } from "@/tickets/use-ticket-actions";
import { useTicketBoard, type TicketBoardController } from "@/tickets/use-ticket-board";
import { toErrorMessage } from "@/utils/error-messages";

const ThemedSpinner = withUnistyles(LoadingSpinner);

// The conversation brings the whole chat surface, which most visits to a ticket do not need.
const AgentEmbed = createLazyPanel(
  async () => (await import("@/agent-embed")).AgentEmbed,
  <FilePanelLoading />,
);

/** One ticket: what was asked, what the agent answered, and how the work goes. */
export function TicketScreen({
  serverId,
  ticketId,
}: {
  serverId: string;
  ticketId: number;
}): ReactElement {
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  return (
    <View style={styles.screen} testID="ticket-screen">
      <MenuHeader
        title={`${t("tickets.title")} · #${ticketId}`}
        onBack={backToBoard}
        backLabel={t("tickets.back")}
      />
      {isFocused ? <TicketLoader serverId={serverId} ticketId={ticketId} /> : null}
    </View>
  );
}

function TicketLoader({ serverId, ticketId }: { serverId: string; ticketId: number }) {
  const { t } = useTranslation();
  const controller = useTicketBoard(serverId);
  const { board, connected, supported, error, retry } = controller;
  const ticket = board?.tickets.find((entry) => entry.id === ticketId);
  if (supported === false) return <Notice text={t("tickets.unsupported")} />;
  if (board && ticket) {
    return (
      <>
        <View style={styles.banner}>
          <HostOfflineConnectionBanner serverId={serverId} showFallback={!connected} />
        </View>
        <LoadedTicket serverId={serverId} ticket={ticket} board={board} controller={controller} />
      </>
    );
  }
  if (!board && !connected) return <Notice text={t("tickets.disconnected")} />;
  if (board) return <Notice text={t("tickets.missing")} />;
  if (error) return <Notice text={toErrorMessage(error)} onRetry={retry} />;
  return (
    <View style={styles.centered}>
      <ThemedSpinner size="large" uniProps={mutedIconColorMapping} />
    </View>
  );
}

function LoadedTicket({
  serverId,
  ticket,
  board,
  controller,
}: {
  serverId: string;
  ticket: Ticket;
  board: TicketBoard;
  controller: TicketBoardController;
}) {
  const isCompact = useIsCompactFormFactor();
  const { profiles } = useAgentProfiles(serverId);
  const [isEditing, setIsEditing] = useState(false);
  const [wantsActivity, setWantsActivity] = useState(false);
  const openEditor = useCallback(() => setIsEditing(true), []);
  const closeEditor = useCallback(() => setIsEditing(false), []);
  const toggleActivity = useCallback(() => setWantsActivity((current) => !current), []);
  const actions = useTicketActions({
    serverId,
    change: controller.change,
    onEdit: openEditor,
    onDeleted: backToBoard,
  });
  const project = board.projects.find((entry) => entry.projectId === ticket.projectId);
  const activityAgentId = wantsActivity ? ticket.agentId : null;
  const details = (
    <TicketDetails
      ticket={ticket}
      profiles={profiles ?? []}
      projectName={project?.name ?? null}
      actions={actions}
      showsActivity={activityAgentId !== null}
      onToggleActivity={toggleActivity}
    />
  );
  const work = <TicketWork serverId={serverId} ticket={ticket} controller={controller} />;
  const editor = isEditing ? (
    <TicketFormSheet
      ticket={ticket}
      defaultProjectId={ticket.projectId}
      projects={board.projects}
      profiles={profiles ?? []}
      controller={controller}
      onClose={closeEditor}
    />
  ) : null;

  if (isCompact) {
    return (
      <>
        {activityAgentId ? (
          <AgentActivity serverId={serverId} agentId={activityAgentId} onClose={toggleActivity} />
        ) : (
          <ScrollView contentContainerStyle={styles.compactContent}>
            {details}
            {work}
          </ScrollView>
        )}
        {editor}
      </>
    );
  }
  return (
    <View style={styles.columns}>
      <View style={styles.main}>
        {activityAgentId ? (
          <AgentActivity serverId={serverId} agentId={activityAgentId} onClose={toggleActivity} />
        ) : (
          <ScrollView contentContainerStyle={styles.mainContent}>{work}</ScrollView>
        )}
      </View>
      <ScrollView style={styles.side} contentContainerStyle={styles.sideContent}>
        {details}
      </ScrollView>
      {editor}
    </View>
  );
}

/** What was asked, then the thread it led to. */
function TicketWork({
  serverId,
  ticket,
  controller,
}: {
  serverId: string;
  ticket: Ticket;
  controller: TicketBoardController;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.work}>
      <Text style={styles.title} testID="ticket-page-title">
        {ticket.title}
      </Text>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>{t("tickets.instruction")}</Text>
        <View style={styles.instruction} testID="ticket-instruction">
          <MarkdownRenderer text={ticket.description} serverId={serverId} />
        </View>
      </View>
      <TicketThread serverId={serverId} ticket={ticket} controller={controller} />
    </View>
  );
}

/** The agent's live conversation: its commands, its edits and its messages. */
function AgentActivity({
  serverId,
  agentId,
  onClose,
}: {
  serverId: string;
  agentId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.activity} testID="ticket-activity">
      <View style={styles.activityHeader}>
        <Text style={styles.sectionTitle}>{t("tickets.activity")}</Text>
        <Button variant="ghost" size="sm" onPress={onClose} testID="ticket-activity-close">
          {t("tickets.hideActivity")}
        </Button>
      </View>
      {/* Read only: replies go through the ticket, so its thread stays complete. */}
      <AgentEmbed serverId={serverId} agentId={agentId} composer={null} />
    </View>
  );
}

function Notice({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.centered} testID="ticket-notice">
      <Text style={styles.message}>{text}</Text>
      {onRetry ? (
        <Button variant="ghost" onPress={onRetry}>
          {t("tickets.retry")}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  screen: { flex: 1, backgroundColor: theme.colors.surface0 },
  banner: { paddingHorizontal: theme.spacing[4] },
  columns: { flex: 1, flexDirection: "row", minHeight: 0 },
  main: { flex: 1, minWidth: 0, minHeight: 0 },
  mainContent: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: theme.spacing[6],
  },
  side: {
    flexGrow: 0,
    flexShrink: 0,
    width: 300,
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.border,
  },
  sideContent: { padding: theme.spacing[4] },
  compactContent: { gap: theme.spacing[6], padding: theme.spacing[4] },
  work: { gap: theme.spacing[6] },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.lg,
    fontWeight: theme.fontWeight.medium,
  },
  section: { gap: theme.spacing[2] },
  sectionTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  instruction: {
    padding: theme.spacing[4],
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  activity: { flex: 1, minHeight: 0 },
  activityHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
    padding: theme.spacing[6],
  },
  message: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.base },
}));
