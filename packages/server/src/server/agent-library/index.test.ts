import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import { createAgentLibrary, type AgentLibrary } from "./index.js";

let root: string;
let profiles: AgentProfile[];
let library: AgentLibrary;

function skill(name: string, body = "Do it."): string {
  return `---\nname: ${name}\ndescription: About ${name}\n---\n${body}\n`;
}

function agentSkillFile(agentId: string, name: string): string {
  return path.join(root, "paseo", "agent-library", "agents", agentId, "skills", name, "SKILL.md");
}

beforeEach(async () => {
  root = await createTempDir("agent-library-");
  profiles = [{ id: "reviewer", name: "Reviewer", provider: "claude" }];
  library = createAgentLibrary({
    paseoHome: path.join(root, "paseo"),
    home: path.join(root, "home"),
    getProfiles: () => profiles,
  });
});

afterEach(() => removeTempDir(root));

test("imports a CLI skill with its files and stops offering it", async () => {
  const source = path.join(root, "home", ".claude", "skills", "review");
  await mkdir(path.join(source, "scripts"), { recursive: true });
  await writeFile(path.join(source, "SKILL.md"), skill("review"));
  await writeFile(path.join(source, "scripts", "run.sh"), "echo hi");

  expect(await library.listImportableSkills()).toEqual([
    { name: "review", description: "About review", path: source },
  ]);
  await library.importSkill(source);

  expect((await library.snapshot()).skills).toEqual([
    { name: "review", description: "About review" },
  ]);
  expect(await library.listImportableSkills()).toEqual([]);
  const copied = path.join(root, "paseo", "agent-library", "skills", "review", "scripts", "run.sh");
  expect(await readFile(copied, "utf8")).toBe("echo hi");
});

test("refuses to import a directory it did not offer", async () => {
  await expect(library.importSkill(root)).rejects.toThrow("cannot be imported");
});

test.each([
  ["no frontmatter", "just text"],
  ["a name that leaves the library", skill("../escape")],
  ["no description", "---\nname: review\n---\n"],
])("refuses a skill with %s", async (_case, content) => {
  await expect(library.saveSkill({ content, create: true })).rejects.toThrow("Invalid skill");
});

test("creating never overwrites a skill, and editing needs an existing one", async () => {
  await expect(library.saveSkill({ content: skill("review"), create: false })).rejects.toThrow(
    "is not in the library",
  );
  await library.saveSkill({ content: skill("review"), create: true });
  await expect(library.saveSkill({ content: skill("review"), create: true })).rejects.toThrow(
    "already in the library",
  );
  await library.saveSkill({ content: skill("review", "Changed."), create: false });
  expect(await library.readSkill("review")).toContain("Changed.");
});

test("reports which secrets are stored and never their values", async () => {
  await library.saveMcpServer({
    name: "tracker",
    transport: { type: "http", url: "https://tracker.test/mcp" },
    values: { Authorization: "Bearer top-secret" },
  });
  await library.setProfileEnv("reviewer", { API_KEY: "env-secret" });

  const snapshot = await library.snapshot();

  expect(snapshot.mcpServers[0]?.valueKeys).toEqual(["Authorization"]);
  expect(snapshot.profileEnvKeys).toEqual({ reviewer: ["API_KEY"] });
  expect(JSON.stringify(snapshot)).not.toContain("secret");
});

test.skipIf(process.platform === "win32")("keeps secret files private to the user", async () => {
  await library.setProfileEnv("reviewer", { API_KEY: "env-secret" });
  const file = await stat(path.join(root, "paseo", "agent-library", "profile-env.json"));
  expect(file.mode & 0o777).toBe(0o600);
});

test("an agent keeps its profile as it was, except for secret values", async () => {
  await library.saveSkill({ content: skill("review", "Version 1"), create: true });
  const server = await library.saveMcpServer({
    name: "tracker",
    transport: { type: "stdio", command: "tracker", args: ["serve"] },
    values: { TOKEN: "old" },
  });
  await library.setProfileEnv("reviewer", { API_KEY: "old" });
  profiles = [{ ...profiles[0]!, skills: ["review"], mcpServerIds: [server.id] }];
  const binding = await library.bind("agent-1", "reviewer");

  await library.saveSkill({ content: skill("review", "Version 2"), create: false });
  await library.saveMcpServer({
    id: server.id,
    name: "tracker",
    transport: { type: "stdio", command: "other", args: [] },
    values: { TOKEN: "new" },
  });
  await library.setProfileEnv("reviewer", { API_KEY: "new" });
  profiles = [{ ...profiles[0]!, skills: [], mcpServerIds: [] }];

  const launch = await library.resolveLaunch("agent-1", binding);
  expect(launch.env).toEqual({ API_KEY: "new" });
  expect(launch.mcpServers).toEqual({
    tracker: { type: "stdio", command: "tracker", args: ["serve"], env: { TOKEN: "new" } },
  });
  expect(launch.skills?.names).toEqual(["review"]);
  expect(await readFile(agentSkillFile("agent-1", "review"), "utf8")).toContain("Version 1");
  expect(JSON.stringify(binding)).not.toContain("old");
});

test("a profile without a skill choice leaves skills unrestricted", async () => {
  const binding = await library.bind("agent-1", "reviewer");
  expect((await library.resolveLaunch("agent-1", binding)).skills).toBeUndefined();
});

test("binding fails when the profile names something the library lost", async () => {
  profiles = [{ ...profiles[0]!, skills: ["gone"] }];
  await expect(library.bind("agent-1", "reviewer")).rejects.toThrow("Skill 'gone'");
  await expect(library.bind("agent-1", "nobody")).rejects.toThrow("Agent profile 'nobody'");
});

test("removing a profile drops its environment, and releasing an agent drops its skills", async () => {
  await library.saveSkill({ content: skill("review"), create: true });
  await library.setProfileEnv("reviewer", { API_KEY: "secret" });
  profiles = [{ ...profiles[0]!, skills: ["review"] }];
  await library.bind("agent-1", "reviewer");

  await library.retainProfiles([]);
  await library.releaseAgent("agent-1");

  expect((await library.snapshot()).profileEnvKeys).toEqual({});
  expect(await readdir(path.join(root, "paseo", "agent-library", "agents"))).toEqual([]);
});
