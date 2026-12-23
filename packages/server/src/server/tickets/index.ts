import {
  DEFAULT_ACTIVE_TICKET_LIMIT,
  MAX_ACTIVE_TICKET_LIMIT,
  TICKET_PRIORITIES,
  type Ticket,
  type TicketComment,
  type TicketCommentAuthor,
  type TicketPriority,
  type TicketStatus,
} from "@getpaseo/protocol/tickets";
import type { Logger } from "pino";
import { formatReplyPrompt, formatTicketPrompt } from "./internal/prompt.js";
import type {
  StoredTicket,
  TicketFilter,
  TicketOutcome,
  TicketPatch,
  TicketStore,
} from "./internal/store.js";
import type { TicketRunner } from "./runner.js";

export { createTicketStore, ticketsSchema } from "./internal/store.js";
export type { TicketFilter, TicketOutcome } from "./internal/store.js";

export type TicketActor = Exclude<TicketCommentAuthor, { kind: "system" }>;

export interface CreateTicketInput {
  projectId: string;
  title: string;
  description: string;
  priority?: TicketPriority;
  labels?: readonly string[];
  /** Assigns the ticket, which starts it. */
  profileId?: string;
}

export interface UpdateTicketInput {
  title?: string;
  description?: string;
  priority?: TicketPriority;
  labels?: readonly string[];
  /** A profile assigns the ticket and starts it; null takes it back to the backlog. */
  profileId?: string | null;
  /** `queued` and `in_progress` start an assigned ticket. The others stop its agent. */
  status?: TicketStatus;
}

export interface CommentTicketInput {
  body: string;
  /** How the ticket's own agent leaves its work. */
  outcome?: TicketOutcome;
}

export interface TicketDetails {
  ticket: Ticket;
  comments: TicketComment[];
}

export type TicketChange =
  | { type: "ticket"; ticket: Ticket }
  | { type: "comment"; comment: TicketComment }
  | { type: "deleted"; ticketId: number; projectId: string }
  | { type: "limit"; projectId: string; limit: number };

export class TicketNotFoundError extends Error {
  constructor(public readonly ticketId: number) {
    super(`Ticket #${ticketId} does not exist.`);
    this.name = "TicketNotFoundError";
  }
}

export class TicketRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TicketRequestError";
  }
}

export interface Tickets {
  start(): Promise<void>;
  close(): void;
  list(filter?: TicketFilter): Ticket[];
  get(ticketId: number): TicketDetails;
  create(input: CreateTicketInput, actor: TicketActor): Promise<Ticket>;
  update(ticketId: number, input: UpdateTicketInput, actor: TicketActor): Promise<Ticket>;
  comment(ticketId: number, input: CommentTicketInput, actor: TicketActor): Promise<Ticket>;
  delete(ticketId: number): Promise<void>;
  /** The ticket `agentId` works on, or null when it is not a ticket's agent. */
  ticketOf(agentId: string): Promise<number | null>;
  activeLimit(projectId: string): number;
  setActiveLimit(projectId: string, limit: number): void;
  subscribe(listener: (change: TicketChange) => void): () => void;
}

const RESUMABLE: ReadonlySet<TicketStatus> = new Set(["blocked", "review", "done"]);

export function createTickets(deps: {
  store: TicketStore;
  runner: TicketRunner;
  logger: Logger;
  now?: () => Date;
}): Tickets {
  const { store, runner, logger } = deps;
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const listeners = new Set<(change: TicketChange) => void>();
  /** Tickets whose agent is being started or resumed. Agent changes wait until that is over. */
  const launching = new Set<number>();
  /** Agents whose current turn someone stopped. */
  const canceled = new Set<string>();
  /** Agents being stopped. Their last events must not move the ticket someone took from them. */
  const stopping = new Set<string>();
  let started = false;
  let unsubscribeAgents: (() => void) | undefined;
  // Agent changes read the agent and then write the ticket, so they run one at a time.
  let settling: Promise<void> = Promise.resolve();

  /** Work nobody waits for. After `close` the store is gone, and a restart picks the work up. */
  function inBackground(work: Promise<unknown>): void {
    work.catch((error) => {
      if (started) logger.error({ err: error }, "Ticket work failed");
    });
  }

  function publish(change: TicketChange): void {
    for (const listener of listeners) {
      try {
        listener(change);
      } catch (error) {
        logger.error({ err: error }, "Ticket listener failed");
      }
    }
  }

  function requireTicket(ticketId: number): StoredTicket {
    const ticket = store.get(ticketId);
    if (!ticket) throw new TicketNotFoundError(ticketId);
    return ticket;
  }

  function patchTicket(ticketId: number, patch: TicketPatch): StoredTicket {
    const begins = patch.status === "in_progress" && store.get(ticketId)?.status !== "in_progress";
    const ticket = store.update(ticketId, begins ? { ...patch, startedAt: now() } : patch, now());
    publish({ type: "ticket", ticket: toTicket(ticket) });
    return ticket;
  }

  function addComment(input: {
    ticketId: number;
    author: TicketCommentAuthor;
    body: string;
    delivered: boolean;
  }): void {
    const comment = store.addComment({ ...input, createdAt: now() });
    publish({ type: "comment", comment });
  }

  /** Paseo's own remarks explain the board to people. The agent does not need them. */
  function addSystemComment(ticketId: number, body: string): void {
    addComment({ ticketId, author: { kind: "system" }, body, delivered: true });
  }

  function activeLimit(projectId: string): number {
    return store.activeLimit(projectId) ?? DEFAULT_ACTIVE_TICKET_LIMIT;
  }

  /** Starts waiting tickets while the project has room. Safe to call at any time. */
  async function startWaiting(projectId: string): Promise<void> {
    if (!started) return;
    // Without worktrees the tickets share one folder, so they take turns.
    const sideBySide = await runner.supportsWorktrees(projectId);
    if (!started) return;
    const limit = sideBySide ? activeLimit(projectId) : 1;
    // No await below: two calls must not both take the last place.
    const tickets = store.list({ projectId });
    let active = tickets.filter(isAgentAtWork).length;
    const waiting = tickets
      .filter(
        (ticket) =>
          ticket.status === "queued" && ticket.profileId !== null && !launching.has(ticket.id),
      )
      .sort(compareWaiting);
    for (const ticket of waiting) {
      if (active >= limit) return;
      active += 1;
      launching.add(ticket.id);
      const running = patchTicket(ticket.id, { status: "in_progress", outcome: null });
      inBackground(launch(running));
    }
  }

  async function launch(ticket: StoredTicket): Promise<void> {
    let agentId = ticket.agentId;
    try {
      const resumable = agentId !== null && (await runner.agentState(agentId)).kind !== "gone";
      if (resumable) {
        await deliverReplies(ticket.id);
      } else {
        await startAgent(ticket, (created) => {
          agentId = created;
        });
      }
    } catch (error) {
      failLaunch(ticket.id, error);
    } finally {
      launching.delete(ticket.id);
    }
    await afterLaunch(ticket, agentId);
  }

  function failLaunch(ticketId: number, error: unknown): void {
    if (!started) return;
    logger.warn({ err: error, ticketId }, "Could not start work on a ticket");
    const ticket = store.get(ticketId);
    if (!ticket || !isAgentAtWork(ticket)) return;
    addSystemComment(ticketId, `Could not start: ${errorMessage(error)}`);
    patchTicket(ticketId, { status: "blocked" });
  }

  async function startAgent(
    ticket: StoredTicket,
    onCreated: (agentId: string) => void,
  ): Promise<void> {
    if (ticket.profileId === null) throw new TicketRequestError("The ticket is not assigned.");
    const workspaceId = ticket.workspaceId ?? (await createWorkspace(ticket));
    const comments = store.comments(ticket.id);
    await runner.startAgent({
      ticket: toTicket(ticket),
      profileId: ticket.profileId,
      workspaceId,
      prompt: formatTicketPrompt(ticket, comments),
      onCreated: (agentId) => {
        onCreated(agentId);
        store.markDelivered(comments.map((comment) => comment.id));
        if (store.get(ticket.id)) patchTicket(ticket.id, { agentId });
      },
    });
  }

  async function createWorkspace(ticket: StoredTicket): Promise<string> {
    const { workspaceId, branch } = await runner.createWorkspace(toTicket(ticket));
    if (store.get(ticket.id)) patchTicket(ticket.id, { workspaceId, branch });
    return workspaceId;
  }

  /** Gives the ticket's agent every reply it has not seen. */
  async function deliverReplies(ticketId: number): Promise<void> {
    const ticket = requireTicket(ticketId);
    if (ticket.agentId === null) return;
    const replies = store.undeliveredComments(ticketId);
    const text =
      replies.length > 0
        ? formatReplyPrompt(ticket, replies)
        : `Continue your work on ticket #${ticketId}.`;
    // Marked first: a reply that arrives while this one is sent must not send it again.
    store.markDelivered(replies.map((reply) => reply.id));
    await runner.send(ticket.agentId, text);
  }

  /** The agent may read the replies only when its turn ends, so nothing waits for that. */
  function deliverWhileRunning(ticketId: number): void {
    inBackground(deliverReplies(ticketId).catch((error) => failLaunch(ticketId, error)));
  }

  /** Catches up with what people changed on the ticket while its agent was starting. */
  async function afterLaunch(launched: StoredTicket, agentId: string | null): Promise<void> {
    if (!started) return;
    const ticket = store.get(launched.id);
    const stillWanted = ticket?.status === "in_progress" && ticket.profileId === launched.profileId;
    if (agentId !== null && !stillWanted) {
      await releaseAgent(ticket, agentId, { keep: ticket?.profileId === launched.profileId });
    } else if (agentId !== null) {
      if (store.undeliveredComments(launched.id).length > 0) deliverWhileRunning(launched.id);
      await settle(agentId);
    }
    await startWaiting(launched.projectId);
  }

  /** Stops an agent that must no longer work on the ticket, and archives one that was replaced. */
  async function releaseAgent(
    ticket: StoredTicket | null,
    agentId: string,
    options: { keep: boolean },
  ): Promise<void> {
    if (ticket && !options.keep) patchTicket(ticket.id, { agentId: null, outcome: null });
    if (options.keep) {
      await stopAgent(agentId);
      return;
    }
    await runner.archive(agentId).catch((error) => {
      logger.warn({ err: error, agentId }, "Could not archive a ticket's agent");
    });
  }

  async function stopAgent(agentId: string): Promise<void> {
    stopping.add(agentId);
    try {
      await runner.stop(agentId);
    } catch (error) {
      logger.warn({ err: error, agentId }, "Could not stop a ticket's agent");
    } finally {
      stopping.delete(agentId);
    }
    // Someone may have started the ticket again meanwhile.
    void settle(agentId);
  }

  function settle(agentId: string): Promise<void> {
    const run = settling.then(() => applyAgentState(agentId));
    settling = run.catch((error) => {
      if (started) logger.error({ err: error, agentId }, "Could not update an agent's ticket");
    });
    return settling;
  }

  async function applyAgentState(agentId: string): Promise<void> {
    if (!started) return;
    const before = store.findByAgent(agentId);
    if (!before || launching.has(before.id) || stopping.has(agentId)) return;
    const state = await runner.agentState(agentId);
    if (!started) return;
    const ticket = store.findByAgent(agentId);
    if (!ticket || launching.has(ticket.id) || stopping.has(agentId)) return;
    // Taken back from its agent: the person decides from here.
    if (ticket.profileId === null) return;

    if (state.kind === "working") {
      canceled.delete(agentId);
      // The user can also answer in the agent's own chat, or allow what it asked for.
      const resumed = ticket.status === "blocked" || ticket.status === "review";
      if (resumed) patchTicket(ticket.id, { status: "in_progress", outcome: null });
      return;
    }
    if (ticket.status !== "in_progress") return;

    const stopped = canceled.delete(agentId);
    switch (state.kind) {
      case "permission":
        addSystemComment(ticket.id, `The agent waits for a permission: ${state.title}`);
        patchTicket(ticket.id, { status: "blocked" });
        break;
      case "failed":
        addSystemComment(ticket.id, `The agent failed: ${state.error}`);
        patchTicket(ticket.id, { status: "blocked", outcome: null });
        break;
      case "gone":
        addSystemComment(ticket.id, "The agent was archived before it finished.");
        patchTicket(ticket.id, { status: "blocked", outcome: null });
        break;
      case "idle":
        finishWork(ticket, { agentId, lastMessage: state.lastMessage, stopped });
        break;
    }
    await startWaiting(ticket.projectId);
  }

  function finishWork(
    ticket: StoredTicket,
    work: { agentId: string; lastMessage: string | null; stopped: boolean },
  ): void {
    if (ticket.outcome !== null) {
      patchTicket(ticket.id, { status: ticket.outcome, outcome: null });
      return;
    }
    if (work.stopped) {
      addSystemComment(ticket.id, "The agent was stopped. Reply to resume its work.");
      patchTicket(ticket.id, { status: "blocked" });
      return;
    }
    if (work.lastMessage) {
      addComment({
        ticketId: ticket.id,
        author: ticketAgentAuthor(ticket, work.agentId),
        body: work.lastMessage,
        delivered: true,
      });
    } else {
      addSystemComment(ticket.id, "The agent finished without a message.");
    }
    patchTicket(ticket.id, { status: "review" });
  }

  function ticketAgentAuthor(ticket: StoredTicket, agentId: string): TicketActor {
    const name = ticket.profileId === null ? null : runner.profileName(ticket.profileId);
    return { kind: "agent", agentId, name: name ?? "Agent" };
  }

  /** An agent on a ticket must not start more work, or decide what happens to other tickets. */
  async function assertNotTicketAgent(actor: TicketActor, action: string): Promise<void> {
    if (actor.kind !== "agent") return;
    const own = await runner.ticketOf(actor.agentId);
    if (own !== null) {
      throw new TicketRequestError(
        `An agent working on a ticket cannot ${action}. You work on ticket #${own}.`,
      );
    }
  }

  function assertProfile(profileId: string): void {
    if (runner.profileName(profileId) === null) {
      throw new TicketRequestError(`Agent profile '${profileId}' does not exist.`);
    }
  }

  /** Puts the ticket in line for its agent. */
  async function enqueue(ticketId: number, patch: TicketPatch = {}): Promise<void> {
    const ticket = patchTicket(ticketId, { ...patch, status: "queued", queuedAt: now() });
    await startWaiting(ticket.projectId);
  }

  async function assign(ticket: StoredTicket, profileId: string): Promise<void> {
    if (ticket.profileId === profileId && ticket.status !== "backlog") return;
    const replaced = ticket.profileId !== profileId ? ticket.agentId : null;
    if (replaced !== null && !launching.has(ticket.id)) {
      await releaseAgent(ticket, replaced, { keep: false });
    }
    await enqueue(ticket.id, { profileId });
  }

  /** Takes the ticket out of its agent's hands and leaves it in `status`. */
  async function park(
    ticket: StoredTicket,
    patch: TicketPatch & { status: TicketStatus },
  ): Promise<void> {
    const wasRunning = isAgentAtWork(ticket);
    patchTicket(ticket.id, { ...patch, queuedAt: null, outcome: null });
    if (wasRunning && ticket.agentId !== null && !launching.has(ticket.id)) {
      await stopAgent(ticket.agentId);
    }
    await startWaiting(ticket.projectId);
  }

  async function changeStatus(
    ticket: StoredTicket,
    status: TicketStatus,
    actor: TicketActor,
  ): Promise<void> {
    if (ticket.status === status) return;
    if (ticket.profileId === null) {
      // People may sort their own tickets as they like. An agent expects work to start.
      if (status === "queued" && actor.kind === "agent") {
        throw new TicketRequestError("Assign the ticket to an agent profile to start it.");
      }
      await park(ticket, { status });
      return;
    }
    if (status !== "queued" && status !== "in_progress") {
      await park(ticket, { status });
      return;
    }
    const alreadyStarted = ticket.status === "queued" || ticket.status === "in_progress";
    if (!alreadyStarted) await enqueue(ticket.id);
  }

  async function recoverRunning(ticket: StoredTicket): Promise<void> {
    if (ticket.agentId === null) {
      patchTicket(ticket.id, { status: "queued" });
      return;
    }
    await runner.waitForResume(ticket.agentId);
    const state = await runner.agentState(ticket.agentId);
    const interrupted = state.kind === "idle" && ticket.outcome === null;
    if (interrupted && store.get(ticket.id)?.status === "in_progress") {
      addSystemComment(ticket.id, "Paseo restarted during the work. Reply to resume it.");
      patchTicket(ticket.id, { status: "blocked" });
      return;
    }
    await settle(ticket.agentId);
  }

  return {
    start: async () => {
      started = true;
      unsubscribeAgents = runner.onAgentChange((agentId, change) => {
        if (change === "canceled") canceled.add(agentId);
        void settle(agentId);
      });
      const tickets = store.list();
      for (const ticket of tickets.filter(isAgentAtWork)) {
        // A slow resume must not hold back the other tickets, or the daemon.
        inBackground(
          recoverRunning(ticket)
            .catch((error) => failLaunch(ticket.id, error))
            .then(() => startWaiting(ticket.projectId)),
        );
      }
      for (const projectId of new Set(tickets.map((ticket) => ticket.projectId))) {
        await startWaiting(projectId);
      }
    },
    close: () => {
      started = false;
      unsubscribeAgents?.();
    },
    list: (filter) => store.list(filter).map(toTicket),
    get: (ticketId) => ({
      ticket: toTicket(requireTicket(ticketId)),
      comments: store.comments(ticketId),
    }),
    create: async (input, actor) => {
      const title = input.title.trim();
      if (!title) throw new TicketRequestError("A ticket needs a title.");
      if (!(await runner.projectExists(input.projectId))) {
        throw new TicketRequestError(`Project '${input.projectId}' does not exist.`);
      }
      if (input.profileId !== undefined) {
        await assertNotTicketAgent(actor, "assign a ticket");
        assertProfile(input.profileId);
      }
      const ticket = store.insert({
        projectId: input.projectId,
        title,
        description: input.description.trim(),
        priority: input.priority ?? "normal",
        labels: normalizeLabels(input.labels ?? []),
        createdAt: now(),
      });
      publish({ type: "ticket", ticket: toTicket(ticket) });
      if (input.profileId !== undefined) await assign(ticket, input.profileId);
      return toTicket(requireTicket(ticket.id));
    },
    update: async (ticketId, input, actor) => {
      requireTicket(ticketId);
      await assertNotTicketAgent(actor, "change a ticket");
      if (input.title !== undefined && !input.title.trim()) {
        throw new TicketRequestError("A ticket needs a title.");
      }
      if (input.profileId && input.status === "backlog") {
        throw new TicketRequestError(
          "A ticket in the backlog cannot be assigned. Set one of them.",
        );
      }
      if (input.profileId) assertProfile(input.profileId);
      patchTicket(ticketId, {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.labels !== undefined ? { labels: normalizeLabels(input.labels) } : {}),
      });
      if (input.profileId === null) {
        await park(requireTicket(ticketId), { status: "backlog", profileId: null });
      } else if (input.profileId !== undefined) {
        await assign(requireTicket(ticketId), input.profileId);
      }
      if (input.status !== undefined) {
        await changeStatus(requireTicket(ticketId), input.status, actor);
      }
      return toTicket(requireTicket(ticketId));
    },
    comment: async (ticketId, input, actor) => {
      const ticket = requireTicket(ticketId);
      const body = input.body.trim();
      if (!body) throw new TicketRequestError("A comment needs some text.");
      const own = actor.kind === "agent" ? await runner.ticketOf(actor.agentId) : null;
      if (own !== null && own !== ticketId) {
        throw new TicketRequestError(
          `You work on ticket #${own}, so you can comment only on that ticket.`,
        );
      }
      if (own === null && input.outcome !== undefined) {
        throw new TicketRequestError("Only the ticket's own agent reports an outcome.");
      }
      const author =
        actor.kind === "agent" && own !== null ? ticketAgentAuthor(ticket, actor.agentId) : actor;
      addComment({ ticketId, author, body, delivered: own !== null });
      if (own !== null) {
        // The turn goes on after this call, so the status changes when it ends.
        if (input.outcome) store.update(ticketId, { outcome: input.outcome }, now());
      } else if (isAgentAtWork(ticket)) {
        // A starting agent gets the reply once it has started.
        if (!launching.has(ticketId)) deliverWhileRunning(ticketId);
      } else if (RESUMABLE.has(ticket.status) && ticket.profileId !== null) {
        await enqueue(ticketId);
      }
      return toTicket(requireTicket(ticketId));
    },
    delete: async (ticketId) => {
      const ticket = requireTicket(ticketId);
      store.delete(ticketId);
      publish({ type: "deleted", ticketId, projectId: ticket.projectId });
      if (isAgentAtWork(ticket) && ticket.agentId !== null) {
        await runner.stop(ticket.agentId).catch((error) => {
          logger.warn({ err: error, ticketId }, "Could not stop a deleted ticket's agent");
        });
      }
      await startWaiting(ticket.projectId);
    },
    ticketOf: (agentId) => runner.ticketOf(agentId),
    activeLimit,
    setActiveLimit: (projectId, limit) => {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ACTIVE_TICKET_LIMIT) {
        throw new TicketRequestError(`The limit must be from 1 to ${MAX_ACTIVE_TICKET_LIMIT}.`);
      }
      store.setActiveLimit(projectId, limit);
      publish({ type: "limit", projectId, limit });
      inBackground(startWaiting(projectId));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** A ticket in progress without a profile is done by hand. */
function isAgentAtWork(ticket: StoredTicket): boolean {
  return ticket.status === "in_progress" && ticket.profileId !== null;
}

function compareWaiting(a: StoredTicket, b: StoredTicket): number {
  const byPriority = TICKET_PRIORITIES.indexOf(a.priority) - TICKET_PRIORITIES.indexOf(b.priority);
  if (byPriority !== 0) return byPriority;
  return (a.queuedAt ?? "").localeCompare(b.queuedAt ?? "") || a.id - b.id;
}

function normalizeLabels(labels: readonly string[]): string[] {
  const trimmed = labels.map((label) => label.trim()).filter((label) => label.length > 0);
  return [...new Set(trimmed)];
}

function toTicket({ outcome: _outcome, queuedAt: _queuedAt, ...ticket }: StoredTicket): Ticket {
  return ticket;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
