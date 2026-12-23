import path from "node:path";
import type { Ticket } from "@getpaseo/protocol/tickets";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import { createTestLogger } from "../../test-utils/test-logger.js";
import { openDaemonDatabase, type DaemonDatabase } from "../database/index.js";
import {
  createTickets,
  createTicketStore,
  ticketsSchema,
  type CreateTicketInput,
  type TicketActor,
  type Tickets,
} from "./index.js";
import type { StartTicketAgentInput, TicketAgentState, TicketRunner } from "./runner.js";

const POLL = { timeout: 10_000 };
const USER: TicketActor = { kind: "user" };

/** Agents that do what the test says, behind the port the daemon implements. */
class FakeAgents implements TicketRunner {
  readonly started: StartTicketAgentInput[] = [];
  readonly sent: Array<{ agentId: string; text: string }> = [];
  readonly stopped: string[] = [];
  readonly archived: string[] = [];
  readonly workspaces: number[] = [];
  readonly states = new Map<string, TicketAgentState>();
  readonly ticketByAgent = new Map<string, number>();
  git = true;
  startError: Error | null = null;
  /** Set to keep agents starting until it resolves. */
  startGate: Promise<void> | null = null;
  /** Set to keep agents stopping until it resolves. */
  stopGate: Promise<void> | null = null;
  private listener: (agentId: string, change: "canceled" | "other") => void = () => {};

  async projectExists(projectId: string) {
    return projectId.startsWith("project");
  }
  profileName(profileId: string) {
    return profileId === "missing" ? null : `Name of ${profileId}`;
  }
  async supportsWorktrees() {
    return this.git;
  }
  async createWorkspace(ticket: Ticket) {
    this.workspaces.push(ticket.id);
    return { workspaceId: `workspace-${ticket.id}`, branch: `ticket-${ticket.id}` };
  }
  async startAgent(input: StartTicketAgentInput) {
    if (this.startGate) await this.startGate;
    if (this.startError) throw this.startError;
    const agentId = `agent-${this.started.length + 1}`;
    this.started.push(input);
    this.states.set(agentId, { kind: "working" });
    this.ticketByAgent.set(agentId, input.ticket.id);
    input.onCreated(agentId);
  }
  async send(agentId: string, text: string) {
    this.sent.push({ agentId, text });
    this.states.set(agentId, { kind: "working" });
  }
  async stop(agentId: string) {
    this.stopped.push(agentId);
    if (this.stopGate) await this.stopGate;
    this.states.set(agentId, { kind: "idle", lastMessage: null });
    this.listener(agentId, "canceled");
  }
  async archive(agentId: string) {
    this.archived.push(agentId);
    this.states.set(agentId, { kind: "gone" });
    this.listener(agentId, "other");
  }
  async agentState(agentId: string): Promise<TicketAgentState> {
    return this.states.get(agentId) ?? { kind: "gone" };
  }
  async ticketOf(agentId: string) {
    return this.ticketByAgent.get(agentId) ?? null;
  }
  async waitForResume() {}
  onAgentChange(listener: typeof this.listener) {
    this.listener = listener;
    return () => {
      this.listener = () => {};
    };
  }

  become(agentId: string, state: TicketAgentState, change: "canceled" | "other" = "other") {
    this.states.set(agentId, state);
    this.listener(agentId, change);
  }
}

let directory: string;
let database: DaemonDatabase;
let agents: FakeAgents;
let tickets: Tickets;

function openTickets(runner: TicketRunner): Tickets {
  const logger = createTestLogger();
  database = openDaemonDatabase({
    path: path.join(directory, "paseo.db"),
    modules: [ticketsSchema],
    logger,
  });
  return createTickets({ store: createTicketStore(database), runner, logger });
}

beforeEach(async () => {
  directory = await createTempDir("tickets-");
  agents = new FakeAgents();
  tickets = openTickets(agents);
  await tickets.start();
});

afterEach(async () => {
  tickets.close();
  database.close();
  await removeTempDir(directory);
});

function create(input: Partial<CreateTicketInput> = {}): Promise<Ticket> {
  return tickets.create(
    { projectId: "project-1", title: "Fix login", description: "It fails.", ...input },
    USER,
  );
}

function expectStatus(ticketId: number, status: Ticket["status"]) {
  return expect.poll(() => tickets.get(ticketId).ticket.status, POLL).toBe(status);
}

function sentText(): string {
  return agents.sent.map((message) => message.text).join("\n");
}

function lastComment(ticketId: number) {
  return tickets.get(ticketId).comments.at(-1);
}

async function startOne(input: Partial<CreateTicketInput> = {}) {
  const { id } = await create({ profileId: "dev", ...input });
  await expect.poll(() => tickets.get(id).ticket.agentId, POLL).not.toBeNull();
  const agentId = tickets.get(id).ticket.agentId!;
  return { id, agentId, asAgent: { kind: "agent", agentId, name: "x" } satisfies TicketActor };
}

describe("starting work", () => {
  test("an unassigned ticket stays in the backlog", async () => {
    const ticket = await create();
    expect(ticket.status).toBe("backlog");
    expect(agents.started).toEqual([]);
  });

  test("assigning starts an agent in a workspace of its own, with the whole instruction", async () => {
    const { id } = await startOne();

    expect(tickets.get(id).ticket).toMatchObject({
      status: "in_progress",
      workspaceId: `workspace-${id}`,
      branch: `ticket-${id}`,
    });
    expect(agents.started[0]).toMatchObject({ profileId: "dev", workspaceId: `workspace-${id}` });
    expect(agents.started[0]?.prompt).toContain("It fails.");
    expect(agents.started[0]?.prompt).toContain("comment_ticket");
  });

  test("a ticket says when its work last began", async () => {
    const { id, agentId } = await startOne();
    const startedAt = tickets.get(id).ticket.startedAt;
    expect(startedAt).toEqual(expect.any(String));

    agents.become(agentId, { kind: "idle", lastMessage: "Done." });
    await expectStatus(id, "review");
    expect(tickets.get(id).ticket.startedAt).toBe(startedAt);

    await tickets.comment(id, { body: "Again" }, USER);
    await expectStatus(id, "in_progress");
    expect(tickets.get(id).ticket.startedAt! > startedAt!).toBe(true);
  });

  test("waiting tickets start by priority when a place is free", async () => {
    tickets.setActiveLimit("project-1", 1);
    const first = await startOne();
    const low = await create({ profileId: "dev", priority: "low" });
    const urgent = await create({ profileId: "dev", priority: "urgent" });
    expect(tickets.get(urgent.id).ticket.status).toBe("queued");

    agents.become(first.agentId, { kind: "idle", lastMessage: "Done." });

    await expectStatus(urgent.id, "in_progress");
    expect(tickets.get(low.id).ticket.status).toBe("queued");
  });

  test("the limit counts each project apart, and raising it starts waiting tickets", async () => {
    tickets.setActiveLimit("project-1", 1);
    await startOne();
    const waiting = await create({ profileId: "dev" });
    const other = await create({ profileId: "dev", projectId: "project-2" });
    await expectStatus(other.id, "in_progress");
    expect(tickets.get(waiting.id).ticket.status).toBe("queued");

    tickets.setActiveLimit("project-1", 2);
    await expectStatus(waiting.id, "in_progress");
  });

  test("a project without git runs one ticket at a time", async () => {
    agents.git = false;
    await startOne();
    const second = await create({ profileId: "dev" });
    expect(tickets.get(second.id).ticket.status).toBe("queued");
  });

  test("a failed start blocks the ticket with the reason, and a reply tries again", async () => {
    agents.startError = new Error("no such branch");
    const { id } = await create({ profileId: "dev" });
    await expectStatus(id, "blocked");
    expect(lastComment(id)).toMatchObject({
      author: { kind: "system" },
      body: "Could not start: no such branch",
    });

    agents.startError = null;
    await tickets.comment(id, { body: "Try again" }, USER);
    await expectStatus(id, "in_progress");
    expect(agents.workspaces).toEqual([id]);
    expect(agents.started[0]?.prompt).toContain("Try again");
  });

  test.each([
    [{ projectId: "nowhere" }, "does not exist"],
    [{ profileId: "missing" }, "does not exist"],
    [{ title: "  " }, "needs a title"],
  ])("refuses %o", async (input, message) => {
    await expect(create(input)).rejects.toThrow(message);
    expect(tickets.list()).toEqual([]);
  });
});

describe("ending work", () => {
  test.each(["review", "blocked"] as const)(
    "the agent's outcome %s applies when its turn ends",
    async (outcome) => {
      const { id, agentId, asAgent } = await startOne();
      await tickets.comment(id, { body: "Summary", outcome }, asAgent);
      expect(tickets.get(id).ticket.status).toBe("in_progress");

      agents.become(agentId, { kind: "idle", lastMessage: "Bye" });

      await expectStatus(id, outcome);
      expect(tickets.get(id).comments).toHaveLength(1);
      expect(lastComment(id)).toMatchObject({
        body: "Summary",
        author: { kind: "agent", name: "Name of dev" },
      });
      expect(agents.sent).toEqual([]);
    },
  );

  test("an agent that says nothing gets its last message posted for review", async () => {
    const { id, agentId } = await startOne();
    agents.become(agentId, { kind: "idle", lastMessage: "I fixed it." });
    await expectStatus(id, "review");
    expect(lastComment(id)).toMatchObject({ body: "I fixed it.", author: { kind: "agent" } });
  });

  test.each([
    [{ kind: "failed", error: "quota" } as const, "other", "The agent failed: quota"],
    [
      { kind: "permission", title: "Run rm" } as const,
      "other",
      "The agent waits for a permission: Run rm",
    ],
    [{ kind: "gone" } as const, "other", "The agent was archived before it finished."],
    [
      { kind: "idle", lastMessage: "Half" } as const,
      "canceled",
      "The agent was stopped. Reply to resume its work.",
    ],
  ] as const)("%o blocks the ticket", async (state, change, body) => {
    const { id, agentId } = await startOne();
    agents.become(agentId, state, change);
    await expectStatus(id, "blocked");
    expect(lastComment(id)).toMatchObject({ author: { kind: "system" }, body });
  });

  test("work that resumes outside the ticket puts it back in progress", async () => {
    const { id, agentId } = await startOne();
    agents.become(agentId, { kind: "permission", title: "Run rm" });
    await expectStatus(id, "blocked");
    agents.become(agentId, { kind: "working" });
    await expectStatus(id, "in_progress");
  });
});

describe("replies", () => {
  test("a reply resumes the same agent with only what it has not seen", async () => {
    const { id, agentId, asAgent } = await startOne();
    await tickets.comment(id, { body: "Which one?", outcome: "blocked" }, asAgent);
    agents.become(agentId, { kind: "idle", lastMessage: null });
    await expectStatus(id, "blocked");

    await tickets.comment(id, { body: "The second" }, USER);

    await expectStatus(id, "in_progress");
    expect(agents.started).toHaveLength(1);
    expect(agents.sent).toHaveLength(1);
    expect(agents.sent[0]).toMatchObject({ agentId });
    expect(agents.sent[0]?.text).toContain("The second");
    expect(agents.sent[0]?.text).not.toContain("Which one?");
  });

  test("a reply to a running agent reaches it at once", async () => {
    const { id } = await startOne();
    await tickets.comment(id, { body: "Also the tests" }, USER);
    await expect.poll(() => agents.sent.length, POLL).toBe(1);
    expect(tickets.get(id).ticket.status).toBe("in_progress");
  });

  test("a reply while the agent starts is delivered after it started", async () => {
    let open = () => {};
    agents.startGate = new Promise((resolve) => {
      open = resolve;
    });
    const { id } = await create({ profileId: "dev" });
    await tickets.comment(id, { body: "One more thing" }, USER);
    open();
    await expect.poll(() => sentText(), POLL).toContain("One more");
  });

  test("a comment on an unassigned ticket is a note", async () => {
    const { id } = await create();
    await tickets.comment(id, { body: "Remember this" }, USER);
    expect(tickets.get(id).ticket.status).toBe("backlog");
  });

  test("a reply on a done ticket reopens it", async () => {
    const { id, agentId } = await startOne();
    agents.become(agentId, { kind: "idle", lastMessage: "Done." });
    await expectStatus(id, "review");
    await tickets.update(id, { status: "done" }, USER);
    await tickets.comment(id, { body: "Not quite" }, USER);
    await expectStatus(id, "in_progress");
  });
});

describe("changing a ticket", () => {
  test("another profile takes over in the same workspace with the whole thread", async () => {
    const { id, agentId } = await startOne();
    await tickets.comment(id, { body: "Mind the cache" }, USER);

    await tickets.update(id, { profileId: "expert" }, USER);

    await expect.poll(() => agents.started.length, POLL).toBe(2);
    expect(agents.archived).toEqual([agentId]);
    expect(agents.workspaces).toEqual([id]);
    expect(agents.started[1]).toMatchObject({
      profileId: "expert",
      workspaceId: `workspace-${id}`,
    });
    expect(agents.started[1]?.prompt).toContain("Mind the cache");
  });

  test.each([
    [{ status: "done" } as const, "done"],
    [{ status: "blocked" } as const, "blocked"],
    [{ status: "review" } as const, "review"],
    [{ status: "backlog" } as const, "backlog"],
    [{ profileId: null }, "backlog"],
  ] as const)("%o stops the agent and frees its place", async (input, status) => {
    tickets.setActiveLimit("project-1", 1);
    const { id, agentId } = await startOne();
    const next = await create({ profileId: "dev" });

    await tickets.update(id, input, USER);

    expect(agents.stopped).toEqual([agentId]);
    await expectStatus(next.id, "in_progress");
    expect(tickets.get(id).ticket.status).toBe(status);
  });

  test("taking a ticket back while its agent starts leaves no agent at work", async () => {
    let open = () => {};
    agents.startGate = new Promise((resolve) => {
      open = resolve;
    });
    const { id } = await create({ profileId: "dev" });
    await tickets.update(id, { profileId: null }, USER);
    open();
    await expect.poll(() => agents.archived, POLL).toEqual(["agent-1"]);
    expect(tickets.get(id).ticket).toMatchObject({ status: "backlog", agentId: null });
  });

  test("deleting a ticket while its agent starts archives the agent", async () => {
    let open = () => {};
    agents.startGate = new Promise((resolve) => {
      open = resolve;
    });
    const { id } = await create({ profileId: "dev" });
    await tickets.delete(id);
    open();
    await expect.poll(() => agents.archived, POLL).toEqual(["agent-1"]);
    expect(tickets.list()).toEqual([]);
  });

  test("an agent cannot queue a ticket nobody is assigned to", async () => {
    const { id } = await create();
    const actor: TicketActor = { kind: "agent", agentId: "main", name: "Main" };
    await expect(tickets.update(id, { status: "queued" }, actor)).rejects.toThrow("Assign");
  });

  test("In progress starts an assigned ticket", async () => {
    const { id, agentId } = await startOne();
    await tickets.update(id, { status: "review" }, USER);
    await tickets.update(id, { status: "in_progress" }, USER);
    await expect.poll(() => agents.sent, POLL).toMatchObject([{ agentId }]);
    await expectStatus(id, "in_progress");
  });

  test("an agent that still works while it is stopped does not take its ticket back", async () => {
    const { id, agentId } = await startOne();
    let stopped = () => {};
    agents.stopGate = new Promise((resolve) => {
      stopped = resolve;
    });
    const move = tickets.update(id, { status: "review" }, USER);
    await expectStatus(id, "review");
    agents.become(agentId, { kind: "working" });
    // Agent changes apply in order, so this ticket's change comes after the one above.
    const other = await startOne();
    agents.become(other.agentId, { kind: "idle", lastMessage: "Done." });
    await expectStatus(other.id, "review");
    expect(tickets.get(id).ticket.status).toBe("review");
    stopped();
    await move;
    expect(tickets.get(id).ticket.status).toBe("review");
  });
});

describe("work done by hand", () => {
  test.each(["queued", "in_progress", "blocked", "review", "done"] as const)(
    "an unassigned ticket can go to %s without an agent",
    async (status) => {
      const { id } = await create();
      expect(await tickets.update(id, { status }, USER)).toMatchObject({ status });
      expect(agents.started).toEqual([]);
    },
  );

  test("a queued ticket without an agent waits until one is assigned", async () => {
    const { id } = await create();
    await tickets.update(id, { status: "queued" }, USER);
    await startOne();
    expect(tickets.get(id).ticket.status).toBe("queued");
    await tickets.update(id, { profileId: "dev" }, USER);
    await expectStatus(id, "in_progress");
  });

  test("it takes no place, and a comment on it is a note", async () => {
    tickets.setActiveLimit("project-1", 1);
    const { id } = await create();
    await tickets.update(id, { status: "in_progress" }, USER);
    await startOne();
    await tickets.comment(id, { body: "Half done" }, USER);
    expect(tickets.get(id).ticket.status).toBe("in_progress");
    expect(agents.sent).toEqual([]);
  });

  test("the agent it was taken from no longer moves it or gets its comments", async () => {
    const { id, agentId } = await startOne();
    await tickets.update(id, { profileId: null, status: "in_progress" }, USER);
    await tickets.comment(id, { body: "I do it myself" }, USER);
    agents.become(agentId, { kind: "idle", lastMessage: "Late" });
    const other = await startOne();
    agents.become(other.agentId, { kind: "idle", lastMessage: "Done." });
    await expectStatus(other.id, "review");
    expect(tickets.get(id).ticket.status).toBe("in_progress");
    expect(agents.sent).toEqual([]);
  });
});

describe("what a ticket's agent may do", () => {
  test("it can note new work but not start or change work, or answer other tickets", async () => {
    const { id, asAgent } = await startOne();
    const other = await create();
    const input = { projectId: "project-1", title: "Bug", description: "Seen on the way" };

    expect((await tickets.create(input, asAgent)).status).toBe("backlog");
    await expect(tickets.create({ ...input, profileId: "dev" }, asAgent)).rejects.toThrow(
      "cannot assign a ticket",
    );
    await expect(tickets.update(id, { status: "done" }, asAgent)).rejects.toThrow(
      "cannot change a ticket",
    );
    await expect(tickets.comment(other.id, { body: "Hi" }, asAgent)).rejects.toThrow(
      "only on that ticket",
    );
  });

  test("only the ticket's agent reports an outcome", async () => {
    const { id } = await startOne();
    await expect(tickets.comment(id, { body: "ok", outcome: "review" }, USER)).rejects.toThrow(
      "own agent",
    );
  });
});

describe("after a restart", () => {
  async function restart(runner: FakeAgents) {
    tickets.close();
    database.close();
    agents = runner;
    tickets = openTickets(runner);
    await tickets.start();
  }

  test("tickets, comments and limits are still there", async () => {
    const { id } = await create({ labels: ["bug", " bug ", ""] });
    await tickets.comment(id, { body: "Note" }, USER);
    tickets.setActiveLimit("project-1", 5);
    await restart(new FakeAgents());
    expect(tickets.get(id)).toMatchObject({
      ticket: { title: "Fix login", labels: ["bug"] },
      comments: [{ body: "Note", author: { kind: "user" } }],
    });
    expect(tickets.activeLimit("project-1")).toBe(5);
  });

  test("an interrupted ticket is blocked, a resumed one stays in progress", async () => {
    const interrupted = await startOne();
    const resumed = await startOne();
    const runner = new FakeAgents();
    runner.states.set(interrupted.agentId, { kind: "idle", lastMessage: "Half" });
    runner.states.set(resumed.agentId, { kind: "working" });

    await restart(runner);

    await expectStatus(interrupted.id, "blocked");
    expect(lastComment(interrupted.id)?.body).toContain("Paseo restarted");
    expect(tickets.get(resumed.id).ticket.status).toBe("in_progress");
  });

  test("work done by hand stays in progress", async () => {
    const { id } = await create();
    await tickets.update(id, { status: "in_progress" }, USER);
    const waiting = await startOne();
    const runner = new FakeAgents();
    runner.states.set(waiting.agentId, { kind: "idle", lastMessage: null });
    await restart(runner);
    await expectStatus(waiting.id, "blocked");
    expect(tickets.get(id).ticket.status).toBe("in_progress");
  });

  test("a ticket that was waiting starts", async () => {
    tickets.setActiveLimit("project-1", 1);
    const first = await startOne();
    const waiting = await create({ profileId: "dev" });
    const runner = new FakeAgents();
    runner.states.set(first.agentId, { kind: "idle", lastMessage: null });
    await restart(runner);
    await expectStatus(waiting.id, "in_progress");
  });
});
