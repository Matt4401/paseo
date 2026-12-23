import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import { DaemonClient } from "../test-utils/daemon-client.js";
import { createTestPaseoDaemon } from "../test-utils/paseo-daemon.js";

const POLL = { timeout: 15_000 };

test("an app runs a ticket in its own worktree and hears about every step", async () => {
  const repository = await createTempDir("tickets-e2e-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository });
  git("init", "-b", "main");
  git("-c", "user.name=T", "-c", "user.email=t@t.test", "commit", "--allow-empty", "-m", "init");
  const daemon = await createTestPaseoDaemon({
    agentProfiles: [{ id: "dev", name: "Developer", provider: "codex", model: "gpt-5.4" }],
  });
  const client = new DaemonClient({ url: `ws://127.0.0.1:${daemon.port}/ws` });
  try {
    await client.connect();
    const created = await client.createWorkspace({
      source: { kind: "directory", path: repository },
    });
    const projectId = created.workspace?.projectId;
    if (!projectId) throw new Error("The repository did not become a project");
    const changed: Array<number | null> = [];
    const observation = client.observeTickets();
    observation.subscribe({
      snapshot: () => {},
      update: (message) => {
        if (message.type === "tickets.changed") changed.push(message.payload.ticketId);
      },
    });
    await observation.ready;

    const { id } = await client.createTicket({
      projectId,
      title: "Fix login",
      description: "It fails",
      profileId: "dev",
    });

    await expect
      .poll(async () => (await client.getTicket(id)).ticket, POLL)
      .toMatchObject({ status: "review", branch: `ticket-${id}-fix-login` });
    expect(changed).toContain(id);
    expect((await client.getTicket(id)).comments.at(-1)?.author).toMatchObject({
      kind: "agent",
      name: "Developer",
    });
    const board = await client.listTickets();
    expect(board.projects.find((project) => project.projectId === projectId)).toMatchObject({
      activeLimit: 3,
      supportsWorktrees: true,
    });

    changed.length = 0;
    await client.commentTicket(id, "Also the logout");
    await expect.poll(async () => (await client.getTicket(id)).comments.length, POLL).toBe(3);
    await expect.poll(() => changed.includes(id), POLL).toBe(true);

    await client.deleteTicket(id);
    expect((await client.listTickets()).tickets).toEqual([]);
  } finally {
    await client.close();
    await daemon.close();
    await removeTempDir(repository);
  }
}, 60_000);
