import { useCallback, useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { useIsFocused } from "expo-router/react-navigation";
import Plus from "lucide-react-native/icons/plus";
import SquareKanban from "lucide-react-native/icons/square-kanban";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { TicketBoard } from "@getpaseo/client/internal/daemon-client";
import type { AgentProfile } from "@getpaseo/protocol/messages";
import type { Ticket, TicketProject } from "@getpaseo/protocol/tickets";
import { useAgentProfiles } from "@/agent-profiles";
import { MenuHeader } from "@/components/headers/menu-header";
import { HostFilter } from "@/components/hosts/host-filter";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "@/components/ui/external-link";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { SelectField } from "@/components/ui/select-field";
import { useToast } from "@/contexts/toast-context";
import { useHosts } from "@/runtime/host-runtime";
import { ICON_SIZE } from "@/styles/theme";
import { TicketBoardView } from "@/tickets/board";
import { TicketFormSheet } from "@/tickets/ticket-form-sheet";
import type { TicketActions } from "@/tickets/ticket-menu";
import { TicketThreadSheet } from "@/tickets/ticket-thread-sheet";
import { useTicketBoard, type TicketBoardController } from "@/tickets/use-ticket-board";
import { confirmDialog } from "@/utils/confirm-dialog";
import { toErrorMessage } from "@/utils/error-messages";
import { navigateToAgent } from "@/utils/navigate-to-agent";

const ThemedKanban = withUnistyles(SquareKanban);
const ThemedSpinner = withUnistyles(LoadingSpinner);
const ALL_PROJECTS = "";
const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20];

type TicketWork = Parameters<TicketBoardController["change"]>[0];

interface HostTicketsProps {
  serverId: string;
  hostFilter: ReactElement | null;
}

type OpenSheet =
  | { kind: "create" }
  | { kind: "edit"; ticketId: number }
  | { kind: "thread"; ticketId: number };

export function TicketsScreen(): ReactElement {
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const hosts = useHosts();
  const [chosenHost, setChosenHost] = useState<string | null>(null);
  const host = hosts.find((entry) => entry.serverId === chosenHost) ?? hosts[0];
  const hostFilter = useMemo(
    () =>
      host && hosts.length > 1 ? (
        <HostFilter
          hosts={hosts}
          selectedHost={host.serverId}
          onSelectHost={setChosenHost}
          includeAllHost={false}
          triggerTestID="tickets-host"
        />
      ) : null,
    [host, hosts],
  );
  return (
    <View style={styles.container}>
      <MenuHeader title={t("tickets.title")} />
      {isFocused && host ? (
        <HostTickets key={host.serverId} serverId={host.serverId} hostFilter={hostFilter} />
      ) : null}
    </View>
  );
}

/** What stands between the user and the board, in the order it has to be solved. */
function HostTickets({ serverId, hostFilter }: HostTicketsProps): ReactElement {
  const { t } = useTranslation();
  const controller = useTicketBoard(serverId);
  const { board, supported, connected, error, retry } = controller;
  if (!connected) return <Notice hostFilter={hostFilter} text={t("tickets.disconnected")} />;
  if (supported === false) {
    return <Notice hostFilter={hostFilter} text={t("tickets.unsupported")} />;
  }
  if (board) {
    return (
      <LoadedTickets
        serverId={serverId}
        board={board}
        controller={controller}
        hostFilter={hostFilter}
      />
    );
  }
  if (error) return <Notice hostFilter={hostFilter} text={toErrorMessage(error)} onRetry={retry} />;
  return (
    <View style={styles.centered}>
      <ThemedSpinner size="large" uniProps={mutedIconColorMapping} />
    </View>
  );
}

function useTicketActions(input: {
  serverId: string;
  run: (work: TicketWork) => void;
  openSheet: (sheet: OpenSheet | null) => void;
}): TicketActions {
  const { t } = useTranslation();
  const { serverId, run, openSheet } = input;
  return useMemo(
    () => ({
      onOpen: (ticket) => openSheet({ kind: "thread", ticketId: ticket.id }),
      onEdit: (ticket) => openSheet({ kind: "edit", ticketId: ticket.id }),
      onMove: (ticket, move) => run((client) => client.updateTicket(ticket.id, { status: move })),
      onOpenAgent: ({ agentId, workspaceId }) => {
        if (!agentId) return;
        openSheet(null);
        navigateToAgent({ serverId, agentId, workspaceId, pin: true });
      },
      onDelete: async (ticket) => {
        const confirmed = await confirmDialog({
          title: t("tickets.deleteTitle", { id: ticket.id }),
          message: t("tickets.deleteMessage"),
          confirmLabel: t("tickets.delete"),
          cancelLabel: t("common.actions.cancel"),
          destructive: true,
        });
        if (confirmed) run((client) => client.deleteTicket(ticket.id));
      },
    }),
    [openSheet, run, serverId, t],
  );
}

function LoadedTickets({
  serverId,
  board,
  controller,
  hostFilter,
}: HostTicketsProps & {
  board: TicketBoard;
  controller: TicketBoardController;
}): ReactElement {
  const { t } = useTranslation();
  const toast = useToast();
  const { change } = controller;
  const { profiles } = useAgentProfiles(serverId);
  const [projectId, setProjectId] = useState(ALL_PROJECTS);
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const openCreate = useCallback(() => setSheet({ kind: "create" }), []);
  const closeSheet = useCallback(() => setSheet(null), []);
  const run = useCallback(
    (work: TicketWork) => {
      void change(work).catch((cause: unknown) => toast.error(toErrorMessage(cause)));
    },
    [change, toast],
  );
  const actions = useTicketActions({ serverId, run, openSheet: setSheet });
  const profileNames = useMemo(
    () => new Map((profiles ?? []).map((profile) => [profile.id, profile.name])),
    [profiles],
  );
  const projectNames = useMemo(
    () => new Map(board.projects.map((project) => [project.projectId, project.name])),
    [board.projects],
  );
  const project = board.projects.find((entry) => entry.projectId === projectId) ?? null;
  const defaultProjectId = project?.projectId ?? board.projects[0]?.projectId ?? "";
  return (
    <>
      <View style={styles.toolbar}>
        <View style={styles.filters}>
          {hostFilter}
          <ProjectFilter projects={board.projects} value={projectId} onChange={setProjectId} />
          {project ? <LimitControl project={project} onChange={run} /> : null}
        </View>
        <Button
          variant="outline"
          leftIcon={Plus}
          onPress={openCreate}
          disabled={board.projects.length === 0}
          testID="tickets-new"
        >
          {t("tickets.new")}
        </Button>
      </View>
      {board.tickets.length === 0 ? (
        <EmptyBoard hasProjects={board.projects.length > 0} />
      ) : (
        <TicketBoardView
          tickets={board.tickets}
          projectId={project?.projectId ?? null}
          profileNames={profileNames}
          projectNames={projectNames}
          actions={actions}
        />
      )}
      {sheet ? (
        <TicketSheet
          serverId={serverId}
          sheet={sheet}
          board={board}
          profiles={profiles ?? []}
          profileNames={profileNames}
          defaultProjectId={defaultProjectId}
          controller={controller}
          actions={actions}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );
}

function TicketSheet({
  serverId,
  sheet,
  board,
  profiles,
  profileNames,
  defaultProjectId,
  controller,
  actions,
  onClose,
}: {
  serverId: string;
  sheet: OpenSheet;
  board: TicketBoard;
  profiles: readonly AgentProfile[];
  profileNames: ReadonlyMap<string, string>;
  defaultProjectId: string;
  controller: TicketBoardController;
  actions: TicketActions;
  onClose: () => void;
}): ReactElement | null {
  const ticketId = sheet.kind === "create" ? null : sheet.ticketId;
  const ticket = board.tickets.find((entry) => entry.id === ticketId) ?? null;
  // Someone else can delete a ticket while its sheet is open.
  if (ticketId !== null && !ticket) return null;
  if (sheet.kind === "thread" && ticket) {
    return (
      <TicketThreadSheet
        key={ticket.id}
        serverId={serverId}
        ticket={ticket}
        assignee={assigneeName(ticket, profileNames)}
        controller={controller}
        actions={actions}
        onClose={onClose}
      />
    );
  }
  return (
    <TicketFormSheet
      key={ticketId ?? "new"}
      ticket={ticket}
      defaultProjectId={defaultProjectId}
      projects={board.projects}
      profiles={profiles}
      controller={controller}
      onClose={onClose}
    />
  );
}

function assigneeName(ticket: Ticket, profileNames: ReadonlyMap<string, string>): string | null {
  return ticket.profileId && (profileNames.get(ticket.profileId) ?? ticket.profileId);
}

function ProjectFilter({
  projects,
  value,
  onChange,
}: {
  projects: readonly TicketProject[];
  value: string;
  onChange: (projectId: string) => void;
}) {
  const { t } = useTranslation();
  const options = useMemo(
    () => [
      { id: "all", value: ALL_PROJECTS, label: t("tickets.allProjects") },
      ...projects.map(({ projectId, name }) => ({
        id: projectId,
        value: projectId,
        label: name,
        testID: `tickets-project-${projectId}`,
      })),
    ],
    [projects, t],
  );
  return (
    <View style={styles.filter}>
      <SelectField
        label={t("tickets.project")}
        field={false}
        value={value}
        selectedDisplay={options.find((option) => option.value === value) ?? null}
        options={options}
        onChange={onChange}
        placeholder={t("tickets.allProjects")}
        emptyText={t("tickets.noProjects")}
        searchable={options.length > 7}
        triggerTestID="tickets-project"
      />
    </View>
  );
}

function LimitControl({
  project,
  onChange,
}: {
  project: TicketProject;
  onChange: (work: TicketWork) => void;
}) {
  const { t } = useTranslation();
  const options = useMemo(
    () =>
      LIMITS.map((limit) => ({
        id: String(limit),
        value: limit,
        label: t("tickets.limit", { count: limit }),
        testID: `tickets-limit-${limit}`,
      })),
    [t],
  );
  const handleChange = useCallback(
    (limit: number) => onChange((client) => client.setTicketLimit(project.projectId, limit)),
    [onChange, project.projectId],
  );
  // Without worktrees the tickets share one folder, so the host ignores the limit.
  const limit = project.supportsWorktrees ? project.activeLimit : 1;
  const selected = useMemo(() => ({ label: t("tickets.limit", { count: limit }) }), [limit, t]);
  return (
    <View style={styles.filter}>
      <SelectField
        label={t("tickets.limitLabel")}
        field={false}
        value={limit}
        selectedDisplay={selected}
        options={options}
        onChange={handleChange}
        placeholder={t("tickets.limitLabel")}
        emptyText=""
        disabled={!project.supportsWorktrees}
        triggerTestID="tickets-limit"
      />
    </View>
  );
}

function Notice({
  hostFilter,
  text,
  onRetry,
}: {
  hostFilter: ReactElement | null;
  text: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {hostFilter ? <View style={styles.toolbar}>{hostFilter}</View> : null}
      <View style={styles.centered} testID="tickets-notice">
        <Text style={styles.message}>{text}</Text>
        {onRetry ? (
          <Button variant="ghost" onPress={onRetry}>
            {t("tickets.retry")}
          </Button>
        ) : null}
      </View>
    </>
  );
}

function EmptyBoard({ hasProjects }: { hasProjects: boolean }) {
  const { t } = useTranslation();
  return (
    <View style={styles.centered} testID="tickets-empty">
      <ThemedKanban size={ICON_SIZE.lg} uniProps={mutedIconColorMapping} />
      <Text style={styles.message}>
        {hasProjects ? t("tickets.empty") : t("tickets.noProjects")}
      </Text>
      <ExternalLink href="https://paseo.sh/docs/tickets" label={t("tickets.docs")} />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { flex: 1, backgroundColor: theme.colors.surface0 },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    paddingTop: theme.spacing[4],
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[3],
    flexShrink: 1,
  },
  filter: { minWidth: 160 },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[4],
    padding: theme.spacing[6],
  },
  message: {
    maxWidth: 420,
    textAlign: "center",
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
}));
