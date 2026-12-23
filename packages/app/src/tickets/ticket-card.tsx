import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { Ticket } from "@getpaseo/protocol/tickets";
import { PressRow } from "@/components/ui/press-row";
import { StatusBadge } from "@/components/ui/status-badge";
import { TicketMenu, type TicketActions } from "./ticket-menu";

export interface TicketCardProps {
  ticket: Ticket;
  /** The assigned profile's name, or null when nobody is assigned. */
  assignee: string | null;
  /** Shown when the board mixes projects. */
  projectName: string | null;
  actions: TicketActions;
}

export function TicketCard({ ticket, assignee, projectName, actions }: TicketCardProps) {
  const { t } = useTranslation();
  const handlePress = useCallback(() => actions.onOpen(ticket), [actions, ticket]);
  const menu = useMemo(() => <TicketMenu ticket={ticket} actions={actions} />, [actions, ticket]);
  const isPressing = ticket.priority === "urgent" || ticket.priority === "high";
  const context = [`#${ticket.id}`, projectName].filter(Boolean).join(" · ");
  return (
    <PressRow
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`#${ticket.id} ${ticket.title}`}
      style={styles.card}
      contentStyle={styles.content}
      highlightStyle={styles.pressed}
      actions={menu}
      testID={`ticket-card-${ticket.id}`}
      pressTestID={`ticket-open-${ticket.id}`}
    >
      <View style={styles.stack}>
        <Text style={styles.context} numberOfLines={1}>
          {context}
        </Text>
        <Text style={styles.title} numberOfLines={3}>
          {ticket.title}
        </Text>
        <View style={styles.meta}>
          {isPressing ? (
            <StatusBadge
              label={t(`tickets.priorities.${ticket.priority}`)}
              variant={ticket.priority === "urgent" ? "error" : "warning"}
              size="xs"
            />
          ) : null}
          {ticket.labels.map((label) => (
            <StatusBadge key={label} label={label} size="xs" />
          ))}
          <Text style={styles.context} numberOfLines={1}>
            {assignee ?? t("tickets.unassigned")}
          </Text>
        </View>
      </View>
    </PressRow>
  );
}

const styles = StyleSheet.create((theme) => ({
  card: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    padding: theme.spacing[3],
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  pressed: { backgroundColor: theme.colors.surface2 },
  content: { flex: 1, minWidth: 0 },
  stack: { gap: theme.spacing[1] },
  title: { color: theme.colors.foreground, fontSize: theme.fontSize.base },
  context: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  meta: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[1.5],
    marginTop: theme.spacing[1],
  },
}));
