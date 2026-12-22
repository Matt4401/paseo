import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import { getParentAgentIdFromLabels } from "@getpaseo/protocol/agent-labels";
import type { Ticket } from "@getpaseo/protocol/tickets";
import type { AgentManager, ManagedAgent } from "../agent/agent-manager.js";
import type { AgentMessageDelivery } from "../agent/agent-messages/index.js";
import type { AgentStorage } from "../agent/agent-storage.js";
import type { BoundCreateAgentCommand } from "../agent/create-agent/create.js";
import { profileLaunchInput } from "../agent/create-agent/profile.js";
import type { CreatePaseoWorktreeWorkflowFn } from "../worktree-session.js";
import type { PersistedWorkspaceRecord, ProjectRegistry } from "../workspace-registry.js";
import type { TicketAgentState, TicketRunner } from "./runner.js";

/** Reserved, so an agent cannot remove it and act as if it had no ticket. */
const TICKET_LABEL = "paseo.ticket-id";
const MAX_ANCESTORS = 20;

export interface TicketRunnerDependencies {
  agentManager: AgentManager;
  agentStorage: AgentStorage;
  projectRegistry: Pick<ProjectRegistry, "get">;
  getProfiles: () => readonly AgentProfile[];
  createAgent: BoundCreateAgentCommand;
  archiveAgent: (agentId: string) => Promise<void>;
  createWorktree: CreatePaseoWorktreeWorkflowFn;
  createDirectoryWorkspace: (input: {
    cwd: string;
    title: string;
    projectId: string;
  }) => Promise<PersistedWorkspaceRecord>;
  messages: () => Pick<AgentMessageDelivery, "enqueue" | "list">;
  waitForResume: (agentId: string) => Promise<void>;
}

export function createTicketRunner(deps: TicketRunnerDependencies): TicketRunner {
  const { agentManager, agentStorage } = deps;

  async function requireProject(projectId: string) {
    const project = await deps.projectRegistry.get(projectId);
    if (!project) throw new Error("The ticket's project no longer exists.");
    return project;
  }

  function requireProfile(profileId: string): AgentProfile {
    const profile = deps.getProfiles().find((candidate) => candidate.id === profileId);
    if (!profile) throw new Error(`Agent profile '${profileId}' no longer exists.`);
    return profile;
  }

  async function labelsOf(agentId: string): Promise<Record<string, string> | null> {
    const live = agentManager.getAgent(agentId);
    if (live) return live.labels;
    return (await agentStorage.get(agentId))?.labels ?? null;
  }

  async function hasMessagesToRead(agentId: string): Promise<boolean> {
    const queue = await deps.messages().list(agentId);
    // A stopped agent keeps its queue until someone writes to it again.
    return queue.items.length > 0 && !queue.held;
  }

  function isWorking(agent: ManagedAgent): boolean {
    return (
      agent.lifecycle === "running" ||
      agent.lifecycle === "initializing" ||
      agentManager.hasInFlightRun(agent.id) ||
      agentManager.getAgentWaitingOn(agent.id) > 0 ||
      agentManager.hasPendingWakeup(agent.id)
    );
  }

  async function agentState(agentId: string): Promise<TicketAgentState> {
    const stored = await agentStorage.get(agentId);
    const live = agentManager.getAgent(agentId);
    if ((!live && !stored) || stored?.archivedAt) return { kind: "gone" };
    const [permission] = live?.pendingPermissions.values() ?? [];
    if (permission) return { kind: "permission", title: permission.title ?? permission.name };
    if ((live && isWorking(live)) || (await hasMessagesToRead(agentId))) return { kind: "working" };
    const status = live?.lifecycle ?? stored?.lastStatus;
    if (status === "error") {
      return { kind: "failed", error: live?.lastError ?? stored?.lastError ?? "Unknown error" };
    }
    return { kind: "idle", lastMessage: await agentManager.getLastAssistantMessage(agentId) };
  }

  return {
    agentState,
    projectExists: async (projectId) => (await deps.projectRegistry.get(projectId)) !== null,
    profileName: (profileId) =>
      deps.getProfiles().find((profile) => profile.id === profileId)?.name ?? null,
    supportsWorktrees: async (projectId) =>
      (await deps.projectRegistry.get(projectId))?.kind === "git",
    createWorkspace: async (ticket) => {
      const project = await requireProject(ticket.projectId);
      const title = `#${ticket.id} ${ticket.title}`;
      if (project.kind === "non_git") {
        const workspace = await deps.createDirectoryWorkspace({
          cwd: project.rootPath,
          title,
          projectId: project.projectId,
        });
        return { workspaceId: workspace.workspaceId, branch: null };
      }
      const slug = ticketSlug(ticket);
      const { workspace, worktree } = await deps.createWorktree({
        cwd: project.rootPath,
        projectId: project.projectId,
        title,
        worktreeSlug: slug,
        branchName: slug,
        action: "branch-off",
      });
      return { workspaceId: workspace.workspaceId, branch: worktree.branchName };
    },
    startAgent: async ({ ticket, profileId, workspaceId, prompt, onCreated }) => {
      const result = await deps.createAgent({
        kind: "mcp",
        ...profileLaunchInput(requireProfile(profileId)),
        title: `#${ticket.id} ${ticket.title}`.slice(0, 60),
        initialPrompt: prompt,
        workspaceId,
        labels: { [TICKET_LABEL]: String(ticket.id) },
        subscribe: false,
        promptFailure: "return-error",
        onCreated: ({ agentId }) => onCreated(agentId),
      });
      if (result.initialPromptError) throw result.initialPromptError;
    },
    send: async (agentId, text) => {
      const blocked = agentManager.hasPendingPermissions(agentId);
      const receipt = await deps.messages().enqueue({
        recipientId: agentId,
        text,
        // A reply answers whatever the agent was waiting for.
        ...(blocked ? { clearPendingPermissions: true } : {}),
        activeTurnBehavior: blocked ? "interrupt" : "steer",
      });
      await receipt.dispatched;
    },
    stop: async (agentId) => {
      if (agentManager.hasInFlightRun(agentId)) await agentManager.cancelAgentRun(agentId);
    },
    archive: deps.archiveAgent,
    ticketOf: async (agentId) => {
      let current: string | null = agentId;
      for (let depth = 0; current !== null && depth < MAX_ANCESTORS; depth += 1) {
        const labels: Record<string, string> | null = await labelsOf(current);
        const ticketId = Number(labels?.[TICKET_LABEL]);
        if (Number.isInteger(ticketId) && ticketId > 0) return ticketId;
        current = getParentAgentIdFromLabels(labels);
      }
      return null;
    },
    waitForResume: deps.waitForResume,
    onAgentChange: (listener) =>
      agentManager.subscribe(
        (event) => {
          if (event.type === "agent_state") listener(event.agent.id, "other");
          else if (event.type === "stored_agent_updated") listener(event.record.id, "other");
          else if (
            event.type === "agent_removed" ||
            event.type === "background_work" ||
            event.type === "waiting_on"
          ) {
            listener(event.agentId, "other");
          } else if (event.type === "agent_stream") {
            notifyTurnChange(event.agentId, event.event.type, listener);
          }
        },
        { replayState: false },
      ),
  };
}

function notifyTurnChange(
  agentId: string,
  type: string,
  listener: (agentId: string, change: "canceled" | "other") => void,
): void {
  switch (type) {
    case "turn_canceled":
      listener(agentId, "canceled");
      break;
    case "turn_started":
    case "turn_completed":
    case "turn_failed":
    case "permission_requested":
    case "permission_resolved":
      listener(agentId, "other");
      break;
  }
}

/** Unique through the ticket number, and readable in a branch list. */
function ticketSlug(ticket: Ticket): string {
  const words = ticket.title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return words ? `ticket-${ticket.id}-${words}` : `ticket-${ticket.id}`;
}
