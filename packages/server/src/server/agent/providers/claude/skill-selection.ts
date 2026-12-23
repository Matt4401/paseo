import { access, readdir } from "node:fs/promises";
import path from "node:path";
import type { Options as ClaudeOptions } from "@anthropic-ai/claude-agent-sdk";
import { SKILL_PLUGIN_NAME, type AgentSkillSet } from "../../../agent-library/index.js";

/**
 * Claude's `skills` option is an allowlist over everything it discovers, so the repository's own
 * skills have to be named beside the selected ones. The plugin prefix keeps a selected skill
 * apart from a user skill with the same name.
 */
export async function claudeSkillOptions(
  selection: AgentSkillSet,
  cwd: string,
): Promise<Required<Pick<ClaudeOptions, "plugins" | "skills">>> {
  const selected = selection.names.map((name) => `${SKILL_PLUGIN_NAME}:${name}`);
  return {
    plugins: [{ type: "local", path: selection.directory }],
    skills: [...selected, ...(await repositorySkillNames(cwd))],
  };
}

async function repositorySkillNames(cwd: string): Promise<string[]> {
  const names = new Set<string>();
  for (const directory of await directoriesToRepositoryRoot(cwd)) {
    const skillsDirectory = path.join(directory, ".claude", "skills");
    for (const name of await readdir(skillsDirectory).catch(() => [])) {
      if (await exists(path.join(skillsDirectory, name, "SKILL.md"))) names.add(name);
    }
  }
  return [...names];
}

/** Outside a repository only `cwd` counts: walking further up would reach the user's own skills. */
async function directoriesToRepositoryRoot(cwd: string): Promise<string[]> {
  const start = path.resolve(cwd);
  const directories: string[] = [];
  let current = start;
  while (true) {
    directories.push(current);
    if (await exists(path.join(current, ".git"))) return directories;
    const parent = path.dirname(current);
    if (parent === current) return [start];
    current = parent;
  }
}

async function exists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}
