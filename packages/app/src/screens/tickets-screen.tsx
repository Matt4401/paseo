import { useCallback, useMemo, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import Bot from "lucide-react-native/icons/bot";
import Plus from "lucide-react-native/icons/plus";
import Sparkles from "lucide-react-native/icons/sparkles";
import SquareKanban from "lucide-react-native/icons/square-kanban";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { TicketBoard } from "@getpaseo/client/internal/daemon-client";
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
import { HostOfflineConnectionBanner } from "@/screens/settings/host-page";
import { ICON_SIZE } from "@/styles/theme";
import { TicketBoardView } from "@/tickets/board";
import { TicketFormSheet } from "@/tickets/ticket-form-sheet";
import { useTicketActions } from "@/tickets/use-ticket-actions";
import { useTicketBoard, type TicketBoardController } from "@/tickets/use-ticket-board";
import { toErrorMessage } from "@/utils/error-messages";
import { buildTicketAgentsRoute, buildTicketSkillsRoute } from "@/utils/host-routes";

const ThemedKanban = withUnistyles(SquareKanban);
const ThemedSpinner = withUnistyles(LoadingSpinner);
const ALL_PROJECTS = "";
const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20];

type TicketWork = Parameters<TicketBoardController["change"]>[0];

interface HostTicketsProps {
  serverId: string;
  /** Kept by the screen: the board unmounts while a ticket's page is open. */
  projectId: string;
  onSelectProject: (projectId: string) => void;
  hostFilter: ReactElement | null;
}

type OpenForm = { kind: "create" } | { kind: "edit"; ticketId: number };

export function TicketsScreen(): ReactElement {
  const { t } = useTranslation();
  const isFocused = useIsFocused();
  const hosts = useHosts();
  const [chosenHost, setChosenHost] = useState<string | null>(null);
  const [projectId, setProjectId] = useState(ALL_PROJECTS);
  const selectHost = useCallback((serverId: string | null) => {
    setChosenHost(serverId);
    setProjectId(ALL_PROJECTS);
  }, []);
  const host = hosts.find((entry) => entry.serverId === chosenHost) ?? hosts[0];
  const hostFilter = useMemo(
    () =>
      host && hosts.length > 1 ? (
        <HostFilter
          hosts={hosts}
          selectedHost={host.serverId}
          onSelectHost={selectHost}
          includeAllHost={false}
          triggerTestID="tickets-host"
        />
      ) : null,
    [host, hosts, selectHost],
  );
  return (
    <View style={styles.container}>
      <MenuHeader title={t("tickets.title")} />
      {isFocused && host ? (
        <HostTickets
          key={host.serverId}
          serverId={host.serverId}
          projectId={projectId}
          onSelectProject={setProjectId}
          hostFilter={hostFilter}
        />
      ) : null}
    </View>
  );
}

/** What stands between the user and the board, in the order it has to be solved. */
function HostTickets(props: HostTicketsProps): ReactElement {
  const { t } = useTranslation();
  const { serverId, hostFilter } = props;
  const controller = useTicketBoard(serverId);
  const { board, supported, connected, error, retry } = controller;
  if (supported === false) {
    return <Notice hostFilter={hostFilter} text={t("tickets.unsupported")} />;
  }
  if (board) {
    return <LoadedTickets {...props} board={board} controller={controller} />;
  }
  if (!board && !connected) {
    return <Notice hostFilter={hostFilter} text={t("tickets.disconnected")} />;
  }
  if (error) return <Notice hostFilter={hostFilter} text={toErrorMessage(error)} onRetry={retry} />;
  return (
    <View style={styles.centered}>
      <ThemedSpinner size="large" uniProps={mutedIconColorMapping} />
    </View>
  );
}

function LoadedTickets({
  serverId,
  board,
  controller,
  projectId,
  onSelectProject,
  hostFilter,
}: HostTicketsProps & {
  board: TicketBoard;
  controller: TicketBoardController;
}): ReactElement {
  const { t } = useTranslation();
  const toast = useToast();
  const { change, connected } = controller;
  const { profiles } = useAgentProfiles(serverId);
  const [form, setForm] = useState<OpenForm | null>(null);
  const openCreate = useCallback(() => setForm({ kind: "create" }), []);
  const openEdit = useCallback(
    (ticket: Ticket) => setForm({ kind: "edit", ticketId: ticket.id }),
    [],
  );
  const openAgents = useCallback(() => router.push(buildTicketAgentsRoute(serverId)), [serverId]);
  const openSkills = useCallback(() => router.push(buildTicketSkillsRoute(serverId)), [serverId]);
  const closeForm = useCallback(() => setForm(null), []);
  const run = useCallback(
    (work: TicketWork) => {
      void change(work).catch((cause: unknown) => toast.error(toErrorMessage(cause)));
    },
    [change, toast],
  );
  const actions = useTicketActions({ serverId, change, onEdit: openEdit });
  const profileNames = useMemo(
    () => new Map((profiles ?? []).map((profile) => [profile.id, profile.name])),
    [profiles],
  );
  const projectNames = useMemo(
    () => new Map(board.projects.map((project) => [project.projectId, project.name])),
    [board.projects],
  );
  const project = board.projects.find((entry) => entry.projectId === projectId) ?? null;
  const editedId = form?.kind === "edit" ? form.ticketId : null;
  const edited = board.tickets.find((entry) => entry.id === editedId) ?? null;
  const defaultProjectId = project?.projectId ?? board.projects[0]?.projectId ?? "";
  return (
    <>
      <View style={styles.banner}>
        <HostOfflineConnectionBanner serverId={serverId} showFallback={!connected} />
      </View>
      <View style={styles.toolbar}>
        <View style={styles.filters}>
          {hostFilter}
          <ProjectFilter projects={board.projects} value={projectId} onChange={onSelectProject} />
          {project ? <LimitControl project={project} onChange={run} /> : null}
        </View>
        <View style={styles.filters}>
          <Button variant="ghost" leftIcon={Bot} onPress={openAgents} testID="tickets-agents">
            {t("tickets.agents")}
          </Button>
          <Button variant="ghost" leftIcon={Sparkles} onPress={openSkills} testID="tickets-skills">
            {t("tickets.skills")}
          </Button>
          <Button
            variant="outline"
            leftIcon={Plus}
            onPress={openCreate}
            disabled={!connected || board.projects.length === 0}
            testID="tickets-new"
          >
            {t("tickets.new")}
          </Button>
        </View>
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
      {/* Someone else can delete a ticket while its form is open. */}
      {form?.kind === "create" || edited ? (
        <TicketFormSheet
          key={edited?.id ?? "new"}
          ticket={edited}
          defaultProjectId={defaultProjectId}
          projects={board.projects}
          profiles={profiles ?? []}
          controller={controller}
          onClose={closeForm}
        />
      ) : null}
    </>
  );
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
  banner: { paddingHorizontal: theme.spacing[4] },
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
