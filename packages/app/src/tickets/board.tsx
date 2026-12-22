import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { Ticket, TicketStatus } from "@getpaseo/protocol/tickets";
import { identityTint } from "@/styles/identity-colors";
import { buildTicketColumns, type TicketColumn } from "./board-model";
import { DraggableTicket, TicketDragScope, TicketDropColumn } from "./drag";
import { TicketCard, type TicketCardProps } from "./ticket-card";
import type { TicketActions } from "./ticket-menu";

// Six columns fit beside the sidebar on a 1920px screen; a narrower one scrolls the board.
const COLUMN_MIN_WIDTH = 220;
const COLUMN_MAX_WIDTH = 320;

type CardContext = Pick<TicketCardProps, "assignee" | "projectName">;

export function TicketBoardView({
  tickets,
  projectId,
  profileNames,
  projectNames,
  actions,
}: {
  tickets: readonly Ticket[];
  /** Null shows every project. */
  projectId: string | null;
  profileNames: ReadonlyMap<string, string>;
  projectNames: ReadonlyMap<string, string>;
  actions: TicketActions;
}) {
  const columns = useMemo(() => buildTicketColumns(tickets, projectId), [projectId, tickets]);
  const describe = useCallback(
    (ticket: Ticket): CardContext => ({
      // A deleted profile still says that someone was assigned.
      assignee: ticket.profileId && (profileNames.get(ticket.profileId) ?? ticket.profileId),
      projectName: projectId === null ? (projectNames.get(ticket.projectId) ?? null) : null,
    }),
    [profileNames, projectId, projectNames],
  );
  const renderOverlay = useCallback(
    (ticket: Ticket) => <TicketCard ticket={ticket} actions={actions} {...describe(ticket)} />,
    [actions, describe],
  );
  return (
    <TicketDragScope tickets={tickets} onDrop={actions.onDrop} renderOverlay={renderOverlay}>
      <ScrollView horizontal contentContainerStyle={styles.board} testID="ticket-board">
        {columns.map((column) => (
          <ColumnView key={column.status} column={column} describe={describe} actions={actions} />
        ))}
      </ScrollView>
    </TicketDragScope>
  );
}

function columnTint(status: TicketStatus) {
  switch (status) {
    case "backlog":
      return styles.backlog;
    case "queued":
      return styles.queued;
    case "in_progress":
      return styles.inProgress;
    case "blocked":
      return styles.blocked;
    case "review":
      return styles.review;
    case "done":
      return styles.done;
  }
}

function ColumnView({
  column,
  describe,
  actions,
}: {
  column: TicketColumn;
  describe: (ticket: Ticket) => CardContext;
  actions: TicketActions;
}) {
  const { t } = useTranslation();
  return (
    <TicketDropColumn status={column.status}>
      {({ isTarget }) => (
        <View
          style={[styles.column, columnTint(column.status), isTarget && styles.columnTarget]}
          testID={`ticket-column-${column.status}`}
        >
          <View style={styles.columnHeader}>
            <Text style={styles.columnTitle}>{t(`tickets.statuses.${column.status}`)}</Text>
            <Text style={styles.count}>{column.tickets.length}</Text>
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.cards}>
            {column.tickets.map((ticket) => (
              <DraggableTicket key={ticket.id} ticketId={ticket.id} ticket={ticket}>
                <TicketCard ticket={ticket} actions={actions} {...describe(ticket)} />
              </DraggableTicket>
            ))}
          </ScrollView>
        </View>
      )}
    </TicketDropColumn>
  );
}

const styles = StyleSheet.create((theme) => ({
  board: {
    flexGrow: 1,
    gap: theme.spacing[3],
    padding: theme.spacing[4],
  },
  column: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: COLUMN_MIN_WIDTH,
    maxWidth: COLUMN_MAX_WIDTH,
    minHeight: 0,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: "transparent",
  },
  backlog: { backgroundColor: theme.colors.surface2 },
  queued: { backgroundColor: identityTint("violet", theme.colorScheme) },
  inProgress: { backgroundColor: identityTint("blue", theme.colorScheme) },
  blocked: { backgroundColor: theme.colors.statusDangerTint },
  review: { backgroundColor: theme.colors.statusWarningTint },
  done: { backgroundColor: theme.colors.statusSuccessTint },
  columnTarget: { borderColor: theme.colors.accent },
  columnHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: theme.spacing[3],
    paddingTop: theme.spacing[3],
  },
  columnTitle: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  count: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  list: { flex: 1, minHeight: 0 },
  cards: { gap: theme.spacing[2], padding: theme.spacing[2] },
}));
