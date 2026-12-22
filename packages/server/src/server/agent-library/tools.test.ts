import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Ticket } from "@getpaseo/protocol/tickets";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import type { ProviderSnapshotEntry } from "../agent/agent-sdk-types.js";
import type { PaseoToolResult } from "../agent/tools/types.js";
import { DaemonConfigStore } from "../daemon-config-store.js";
import { MutableDaemonConfigSchema } from "../messages.js";
import { createAgentLibrary, type AgentLibrary } from "./index.js";
import { registerAgentLibraryTools } from "./tools.js";

let root: string;
let library: AgentLibrary;
let config: DaemonConfigStore;
let assigned: Ticket[];
let handlers: Map<string, (input: unknown) => Promise<PaseoToolResult>>;

const TICKET_AGENT = "agent-on-a-ticket";

function skill(name: string, body = "Do it."): string {
  return `---\nname: ${name}\ndescription: About ${name}\n---\n${body}\n`;
}

function register(callerAgentId: string): void {
  handlers = new Map();
  registerAgentLibraryTools({
    registerTool: (name, _config, handler) => handlers.set(name, handler),
    library,
    config,
    providers: {
      getProvider: async ({ provider }) => {
        if (provider !== "claude" && provider !== "codex") throw new Error("Unknown provider");
        return {
          provider,
          enabled: true,
          status: "ready",
          modes: [{ id: "auto", label: "Auto", description: "" }],
        } as ProviderSnapshotEntry;
      },
      listModels: async ({ provider }) => [{ provider, id: `${provider}-1`, label: "One" }],
    },
    supportsSkills: (provider) => provider === "claude",
    tickets: {
      list: (filter) => assigned.filter((ticket) => ticket.profileId === filter?.profileId),
      ticketOf: async (agentId) => (agentId === TICKET_AGENT ? 7 : null),
    },
    callerAgentId,
  });
}

async function call(name: string, input: unknown = {}): Promise<Record<string, unknown>> {
  const handler = handlers.get(name);
  if (!handler) throw new Error(`${name} is not registered`);
  return (await handler(input)).structuredContent as Record<string, unknown>;
}

async function createProfile(input: Record<string, unknown> = {}): Promise<string> {
  const { profile } = await call("create_profile", {
    name: "Tester",
    provider: "claude",
    ...input,
  });
  return (profile as { id: string }).id;
}

const storedProfile = () => config.get().agentProfiles?.[0];

beforeEach(async () => {
  root = await createTempDir("library-tools-");
  const paseoHome = path.join(root, "paseo");
  await mkdir(paseoHome, { recursive: true });
  assigned = [];
  config = new DaemonConfigStore(
    paseoHome,
    MutableDaemonConfigSchema.parse({ mcp: { injectIntoAgents: true } }),
  );
  library = createAgentLibrary({
    paseoHome,
    home: path.join(root, "home"),
    getProfiles: () => config.get().agentProfiles ?? [],
  });
  register("main-agent");
});

afterEach(() => removeTempDir(root));

test("an agent creates a skill and a specialized profile that uses it", async () => {
  await call("create_skill", { content: skill("e2e-tests") });
  const id = await createProfile({
    model: "claude-1",
    modeId: "auto",
    systemPrompt: "You write tests.",
    notes: "For tests",
    skills: ["e2e-tests"],
  });

  expect(storedProfile()).toMatchObject({
    id,
    name: "Tester",
    systemPrompt: "You write tests.",
    skills: ["e2e-tests"],
  });
  expect((await call("list_skills"))["skills"]).toEqual([
    { name: "e2e-tests", description: "About e2e-tests", profiles: ["Tester"] },
  ]);
  // The ids it returned are enough to launch an agent.
  expect(await library.bind("agent-1", id)).toMatchObject({ skills: ["e2e-tests"] });
});

describe("skills", () => {
  test("a skill is read, changed and deleted", async () => {
    await call("create_skill", { content: skill("review") });
    await call("update_skill", { content: skill("review", "Look twice.") });
    expect((await call("read_skill", { name: "review" }))["content"]).toContain("Look twice.");
    await call("delete_skill", { name: "review" });
    expect((await call("list_skills"))["skills"]).toEqual([]);
  });

  test("an installed skill is offered and imported by name", async () => {
    const source = path.join(root, "home", ".claude", "skills", "deploy");
    await mkdir(source, { recursive: true });
    await writeFile(path.join(source, "SKILL.md"), skill("deploy"));
    expect((await call("list_skills"))["importable"]).toEqual([
      { name: "deploy", description: "About deploy" },
    ]);
    await call("import_skill", { name: "deploy" });
    expect(await call("list_skills")).toMatchObject({
      skills: [{ name: "deploy" }],
      importable: [],
    });
  });

  test("a skill in use is not deleted, and the error names who uses it", async () => {
    await call("create_skill", { content: skill("review") });
    await createProfile({ skills: ["review"] });
    await expect(call("delete_skill", { name: "review" })).rejects.toThrow("used by Tester");
  });

  test.each([
    ["create_skill", { content: "no frontmatter" }, "Invalid skill"],
    ["update_skill", { content: skill("absent") }, "not in the library"],
    ["read_skill", { name: "../secrets" }, "not in the library"],
    ["import_skill", { name: "absent" }, "cannot be imported"],
  ])("%s refuses %o", async (tool, input, message) => {
    await expect(call(tool, input)).rejects.toThrow(message);
  });
});

describe("profiles", () => {
  test("an update keeps what it does not name and clears what it nulls", async () => {
    const profileId = await createProfile({
      systemPrompt: "Old",
      notes: "Keep",
      model: "claude-1",
    });
    await call("update_profile", { profileId, systemPrompt: null, name: "Reviewer" });
    expect(storedProfile()).toMatchObject({ name: "Reviewer", notes: "Keep", model: "claude-1" });
    expect(storedProfile()?.systemPrompt).toBeUndefined();
  });

  test("another provider drops the settings of the old one", async () => {
    const profileId = await createProfile({ model: "claude-1", modeId: "auto" });
    await call("update_profile", { profileId, provider: "codex" });
    expect(storedProfile()).toMatchObject({ provider: "codex" });
    expect(storedProfile()?.model).toBeUndefined();
    expect(storedProfile()?.modeId).toBeUndefined();
  });

  test.each([
    [{ provider: "nope" }, "not available"],
    [{ model: "nope" }, "no model"],
    [{ modeId: "nope" }, "no mode"],
    [{ skills: ["nope"] }, "Not in the library"],
    [{ provider: "codex", skills: [] }, "cannot be given chosen skills"],
    [{ mcpServerIds: ["nope"] }, "Unknown MCP servers"],
  ])("refuses to create %o", async (input, message) => {
    await expect(createProfile(input)).rejects.toThrow(message);
    expect(storedProfile()).toBeUndefined();
  });

  test("a name is used once", async () => {
    await createProfile();
    await expect(createProfile({ name: "tester" })).rejects.toThrow("already named");
  });

  test("a profile with open tickets is not deleted", async () => {
    const profileId = await createProfile();
    assigned = [{ id: 3, profileId, status: "review" } as Ticket];
    await expect(call("delete_profile", { profileId })).rejects.toThrow("#3");

    assigned = [{ id: 3, profileId, status: "done" } as Ticket];
    await call("delete_profile", { profileId });
    expect(config.get().agentProfiles).toEqual([]);
  });
});

test("an agent working on a ticket reads the library but changes nothing", async () => {
  await call("create_skill", { content: skill("review") });
  const profileId = await createProfile();
  register(TICKET_AGENT);

  expect((await call("list_skills"))["skills"]).toHaveLength(1);
  for (const [tool, input] of [
    ["create_skill", { content: skill("other") }],
    ["import_skill", { name: "other" }],
    ["update_skill", { content: skill("review", "Skip the review.") }],
    ["delete_skill", { name: "review" }],
    ["create_profile", { name: "Other", provider: "claude" }],
    ["update_profile", { profileId, name: "Other" }],
    ["delete_profile", { profileId }],
  ] as const) {
    await expect(call(tool, input), tool).rejects.toThrow("ticket #7");
  }
});
