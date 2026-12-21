import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../../../test-utils/temp-dir.js";
import { claudeSkillOptions } from "./skill-selection.js";

let root: string;
const selection = { names: ["review"], directory: "/library/agent-1" };

async function addSkill(directory: string, name: string): Promise<void> {
  const target = path.join(directory, ".claude", "skills", name);
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, "SKILL.md"), "");
}

beforeEach(async () => {
  root = await createTempDir("claude-skills-");
});
afterEach(() => removeTempDir(root));

test("allows the selection and the repository's skills, not those above the repository", async () => {
  const repository = path.join(root, "repo");
  const cwd = path.join(repository, "packages", "app");
  await mkdir(path.join(repository, ".git"), { recursive: true });
  await addSkill(root, "personal");
  await addSkill(repository, "conventions");
  await addSkill(cwd, "app-only");

  expect(await claudeSkillOptions(selection, cwd)).toEqual({
    plugins: [{ type: "local", path: "/library/agent-1" }],
    skills: ["paseo:review", "app-only", "conventions"],
  });
});

test("outside a repository, reads only the working directory", async () => {
  const cwd = path.join(root, "notes");
  await addSkill(root, "personal");
  await addSkill(cwd, "local");

  expect((await claudeSkillOptions(selection, cwd)).skills).toEqual(["paseo:review", "local"]);
});
