import path from "node:path";
import { z } from "zod";
import type { AgentSkillSet } from "../../../agent-library/index.js";

const SkillsListResponseSchema = z.object({
  data: z.array(
    z.object({ skills: z.array(z.object({ path: z.string(), scope: z.string().optional() })) }),
  ),
});

export interface CodexDisabledSkill {
  path: string;
  enabled: false;
}

/**
 * Adds the selected skills to this app-server process and returns the `skills.config` entries
 * that hide the user's other skills from the thread. Codex reports an extra root as user scope
 * too, so the selection is recognized by its path. Repository and system skills stay.
 */
export async function applyCodexSkillSelection(options: {
  request: (method: string, params: unknown) => Promise<unknown>;
  selection: AgentSkillSet;
  cwd: string;
}): Promise<CodexDisabledSkill[]> {
  const { request, selection, cwd } = options;
  const root = path.join(selection.directory, "skills");
  try {
    await request("skills/extraRoots/set", { extraRoots: [root] });
  } catch (error) {
    throw new Error("Update Codex to use skills chosen per agent.", { cause: error });
  }
  const { data } = SkillsListResponseSchema.parse(
    await request("skills/list", { cwds: [cwd], forceReload: true }),
  );
  return data
    .flatMap((entry) => entry.skills)
    .filter((skill) => skill.scope === "user" && !skill.path.startsWith(root + path.sep))
    .map((skill) => ({ path: skill.path, enabled: false }));
}
