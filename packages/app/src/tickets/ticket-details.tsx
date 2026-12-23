import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Activity from "lucide-react-native/icons/activity";
import Play from "lucide-react-native/icons/play";
import Square from "lucide-react-native/icons/square";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { AgentProfile } from "@getpaseo/protocol/messages";
import { TICKET_STATUSES, type Ticket, type TicketStatus } from "@getpaseo/protocol/tickets";
import { Button } from "@/components/ui/button";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { SelectField } from "@/components/ui/select-field";
import { formatDuration, formatTimeAgo } from "@/utils/time";
import { ticketRun } from "./board-model";
import type { TicketActions } from "./ticket-menu";

const ThemedSpinner = withUnistyles(LoadingSpinner);

/** Where the ticket stands, who works on it, and the controls of its run. */
export function TicketDetails({
  ticket,
  profiles,
  projectName,
  actions,
  showsActivity,
  onToggleActivity,
}: {
  ticket: Ticket;
  profiles: readonly AgentProfile[];
  projectName: string | null;
  actions: TicketActions;
  showsActivity: boolean;
  onToggleActivity: () => void;
}) {
  const { t } = useTranslation();
  const statusOptions = useMemo(
    () =>
      TICKET_STATUSES.map((status) => ({
        id: status,
        value: status,
        label: t(`tickets.statuses.${status}`),
        testID: `ticket-status-${status}`,
      })),
    [t],
  );
  const profileOptions = useMemo(
    () => [
      { id: "none", value: "", label: t("tickets.unassigned") },
      ...profiles.map(({ id, name }) => ({ id, value: id, label: name })),
    ],
    [profiles, t],
  );
  const profileId = ticket.profileId ?? "";
  const selectedProfile = useMemo(
    // A deleted profile still says that someone was assigned.
    () => profileOptions.find((option) => option.value === profileId) ?? { label: profileId },
    [profileId, profileOptions],
  );
  const handleStatus = useCallback(
    (status: TicketStatus) => actions.onDrop(ticket, status),
    [actions, ticket],
  );
  const handleAssign = useCallback(
    (next: string) => {
      // Assigning the same agent again would start the ticket again.
      if (next !== profileId) actions.onAssign(ticket, next || null);
    },
    [actions, profileId, ticket],
  );
  const handleEdit = useCallback(() => actions.onEdit(ticket), [actions, ticket]);
  const handleDelete = useCallback(() => void actions.onDelete(ticket), [actions, ticket]);
  return (
    <View style={styles.details} testID="ticket-details">
      <SelectField
        label={t("tickets.status")}
        value={ticket.status}
        selectedDisplay={statusOptions.find((option) => option.value === ticket.status) ?? null}
        options={statusOptions}
        onChange={handleStatus}
        placeholder={t("tickets.status")}
        emptyText=""
        triggerTestID="ticket-status"
      />
      <SelectField
        label={t("tickets.assignee")}
        value={profileId}
        selectedDisplay={selectedProfile}
        options={profileOptions}
        onChange={handleAssign}
        placeholder={t("tickets.unassigned")}
        emptyText={t("tickets.noProfiles")}
        hint={ticket.profileId ? undefined : t("tickets.assignHint")}
        triggerTestID="ticket-details-assignee"
      />
      <RunControls
        ticket={ticket}
        actions={actions}
        showsActivity={showsActivity}
        onToggleActivity={onToggleActivity}
      />
      <Detail label={t("tickets.priority")}>{t(`tickets.priorities.${ticket.priority}`)}</Detail>
      {ticket.labels.length > 0 ? (
        <Detail label={t("tickets.labels")}>{ticket.labels.join(", ")}</Detail>
      ) : null}
      {projectName ? <Detail label={t("tickets.project")}>{projectName}</Detail> : null}
      {ticket.branch ? <Detail label={t("tickets.branch")}>{ticket.branch}</Detail> : null}
      <Detail label={t("tickets.created")}>{formatTimeAgo(new Date(ticket.createdAt))}</Detail>
      <Detail label={t("tickets.updated")}>{formatTimeAgo(new Date(ticket.updatedAt))}</Detail>
      <View style={styles.buttons}>
        <Button variant="outline" size="sm" onPress={handleEdit} testID="ticket-edit">
          {t("tickets.edit")}
        </Button>
        <Button variant="outline" size="sm" onPress={handleDelete} testID="ticket-delete">
          {t("tickets.delete")}
        </Button>
      </View>
    </View>
  );
}

function RunControls({
  ticket,
  actions,
  showsActivity,
  onToggleActivity,
}: {
  ticket: Ticket;
  actions: TicketActions;
  showsActivity: boolean;
  onToggleActivity: () => void;
}) {
  const { t } = useTranslation();
  const run = ticketRun(ticket);
  // A ticket that waits has not worked yet, so it goes back to the backlog.
  const handleStop = useCallback(
    () => actions.onMove(ticket, run === "waiting" ? "backlog" : "blocked"),
    [actions, run, ticket],
  );
  const handleStart = useCallback(() => actions.onMove(ticket, "queued"), [actions, ticket]);
  const handleOpenAgent = useCallback(() => actions.onOpenAgent(ticket), [actions, ticket]);
  const isActive = run === "running" || run === "waiting";
  return (
    <View style={styles.run} testID="ticket-run">
      <Text style={styles.label}>{t("tickets.run")}</Text>
      <RunState ticket={ticket} />
      <View style={styles.buttons}>
        {isActive ? (
          <Button
            variant="outline"
            size="sm"
            leftIcon={Square}
            onPress={handleStop}
            testID="ticket-stop"
          >
            {t("tickets.stop")}
          </Button>
        ) : null}
        {run === "stopped" ? (
          <Button
            variant="outline"
            size="sm"
            leftIcon={Play}
            onPress={handleStart}
            testID="ticket-start"
          >
            {ticket.agentId ? t("tickets.restart") : t("tickets.moves.queued")}
          </Button>
        ) : null}
        {ticket.agentId ? (
          <>
            <Button
              variant="outline"
              size="sm"
              leftIcon={Activity}
              onPress={onToggleActivity}
              testID="ticket-activity-toggle"
            >
              {showsActivity ? t("tickets.hideActivity") : t("tickets.showActivity")}
            </Button>
            <Button variant="ghost" size="sm" onPress={handleOpenAgent} testID="ticket-open-agent">
              {t("tickets.openAgent")}
            </Button>
          </>
        ) : null}
      </View>
    </View>
  );
}

function RunState({ ticket }: { ticket: Ticket }) {
  const { t } = useTranslation();
  const { startedAt } = ticket;
  switch (ticketRun(ticket)) {
    case "running":
      return (
        <View style={styles.running}>
          <ThemedSpinner size="small" uniProps={mutedIconColorMapping} />
          <Text style={styles.value} testID="ticket-running">
            {startedAt ? <Elapsed since={startedAt} /> : t("tickets.statuses.in_progress")}
          </Text>
        </View>
      );
    case "waiting":
      return <Text style={styles.value}>{t("tickets.refusals.alreadyQueued")}</Text>;
    case "unassigned":
      return <Text style={styles.value}>{t("tickets.noRun")}</Text>;
    case "stopped":
      return (
        <Text style={styles.value}>
          {startedAt
            ? t("tickets.lastRun", { time: formatTimeAgo(new Date(startedAt)) })
            : t("tickets.neverStarted")}
        </Text>
      );
  }
}

function Elapsed({ since }: { since: string }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return t("tickets.runningFor", { duration: formatDuration(now - Date.parse(since)) });
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value} selectable>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  details: { gap: theme.spacing[4] },
  run: { gap: theme.spacing[2] },
  running: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  detail: { gap: theme.spacing[1] },
  label: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  value: { color: theme.colors.foreground, fontSize: theme.fontSize.base },
}));
