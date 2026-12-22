import type { Ticket } from "@getpaseo/protocol/tickets";

export type TicketAgentState =
  /** A turn runs, or the agent waits for work it started or for a message to be delivered. */
  | { kind: "working" }
  | { kind: "permission"; title: string }
  | { kind: "idle"; lastMessage: string | null }
  | { kind: "failed"; error: string }
  /** The agent is archived or deleted. */
  | { kind: "gone" };

export interface TicketWorkspace {
  workspaceId: string;
  branch: string | null;
}

export interface StartTicketAgentInput {
  ticket: Ticket;
  profileId: string;
  workspaceId: string;
  prompt: string;
  /** Called before the first turn starts, so the ticket knows its agent from the beginning. */
  onCreated: (agentId: string) => void;
}

/** What tickets need from the rest of the daemon to get work done. */
export interface TicketRunner {
  projectExists(projectId: string): Promise<boolean>;
  /** Null when the profile does not exist. */
  profileName(profileId: string): string | null;
  /** Whether tickets of the project can each get a worktree, and so run side by side. */
  supportsWorktrees(projectId: string): Promise<boolean>;
  createWorkspace(ticket: Ticket): Promise<TicketWorkspace>;
  startAgent(input: StartTicketAgentInput): Promise<void>;
  /** Resolves when the agent has the text, which can be when its current turn ends. */
  send(agentId: string, text: string): Promise<void>;
  /** Ends the current turn and leaves the agent open. */
  stop(agentId: string): Promise<void>;
  archive(agentId: string): Promise<void>;
  agentState(agentId: string): Promise<TicketAgentState>;
  /** The ticket an agent works on, directly or for the agent that created it. */
  ticketOf(agentId: string): Promise<number | null>;
  /** Resolves once a restart either resumed the agent or gave up on it. */
  waitForResume(agentId: string): Promise<void>;
  onAgentChange(listener: (agentId: string, change: "canceled" | "other") => void): () => void;
}
