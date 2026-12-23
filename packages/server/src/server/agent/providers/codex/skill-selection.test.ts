import path from "node:path";
import { expect, test } from "vitest";
import { applyCodexSkillSelection } from "./skill-selection.js";

// Codex reports native paths, so the fixtures use the separator of the machine that runs them.
const libraryRoot = path.join("/library/agent-1", "skills");
const selection = { names: ["review"], directory: "/library/agent-1" };

test("adds the selection and disables only the user's other skills", async () => {
  const requests: Array<[string, unknown]> = [];
  const disabled = await applyCodexSkillSelection({
    selection,
    cwd: "/repo",
    request: async (method, params) => {
      requests.push([method, params]);
      if (method !== "skills/list") return {};
      return {
        data: [
          {
            skills: [
              { path: path.join(libraryRoot, "review", "SKILL.md"), scope: "user" },
              { path: "/home/me/.agents/skills/personal/SKILL.md", scope: "user" },
              { path: "/repo/.agents/skills/conventions/SKILL.md", scope: "repo" },
              { path: "/home/me/.codex/skills/.system/imagegen/SKILL.md", scope: "system" },
            ],
          },
        ],
      };
    },
  });

  expect(requests[0]).toEqual(["skills/extraRoots/set", { extraRoots: [libraryRoot] }]);
  expect(disabled).toEqual([{ path: "/home/me/.agents/skills/personal/SKILL.md", enabled: false }]);
});

test("asks for an update when Codex cannot add skills", async () => {
  await expect(
    applyCodexSkillSelection({
      selection,
      cwd: "/repo",
      request: async () => {
        throw new Error("unknown method");
      },
    }),
  ).rejects.toThrow("Update Codex");
});
