import { expect, test as base } from "../support/fixtures";
import {
  openAgentSkillsSettings,
  startAgentSkillsSandbox,
  type AgentSkillsSandbox,
} from "../support/helpers/agent-skills";
import { connectDaemonClient } from "../support/helpers/daemon-client-loader";
import { openHostSection } from "../support/helpers/settings";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";

type LibraryClient = Pick<
  DaemonClient,
  "close" | "connect" | "getAgentLibrary" | "getDaemonConfig" | "patchDaemonConfig"
>;

const PROFILE = { id: "agent_profile_reviewer", name: "Reviewer", provider: "claude" };

const test = base.extend<{ sandbox: AgentSkillsSandbox; library: LibraryClient }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright requires destructuring for fixture dependency discovery.
  sandbox: async ({}, provide) => {
    const sandbox = await startAgentSkillsSandbox();
    try {
      await provide(sandbox);
    } finally {
      await sandbox.close();
    }
  },
  library: async ({ sandbox }, provide) => {
    const client = await connectDaemonClient<LibraryClient>({
      clientIdPrefix: "app-e2e-agent-library",
      port: sandbox.daemon.port,
    });
    try {
      await provide(client);
    } finally {
      await client.close();
    }
  },
});

test.describe("Host agent library", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a profile gets imported skills, an MCP server and environment", async ({
    page,
    sandbox,
    library,
  }, testInfo) => {
    await sandbox.placeSkillOnDisk("review", "claude", {
      "SKILL.md": "---\nname: review\ndescription: Reviews a diff\n---\n",
    });
    await library.patchDaemonConfig({ agentProfiles: [PROFILE] });
    await openAgentSkillsSettings(page, sandbox);

    await page.getByTestId("library-import-skills").click();
    await page.getByTestId("library-import-review").click();
    await expect(page.getByTestId("library-import-review")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("library-skills-card")).toContainText("Reviews a diff");

    await page.getByTestId("library-new-mcp").click();
    await page.getByTestId("library-mcp-name").fill("tracker");
    await page.getByTestId("library-mcp-command").fill("npx");
    await page.getByTestId("library-mcp-args").fill("-y\ntracker-mcp");
    await page.getByTestId("library-mcp-values-name").fill("TOKEN");
    await page.getByTestId("library-mcp-values-value").fill("mcp-secret");
    await page.getByTestId("library-mcp-values-set").click();
    await page.screenshot({ path: testInfo.outputPath("mcp-sheet.png") });
    await page.getByTestId("library-mcp-save").click();
    await expect(page.getByTestId("library-mcp-card")).toContainText("npx -y tracker-mcp");
    await page.getByTestId("library-mcp-card").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("library.png") });

    await openHostSection(page, sandbox.daemon.serverId, "agent-profiles");
    await page.getByTestId(`agent-profile-row-press-${PROFILE.id}`).click();
    await page.getByTestId("agent-profile-limit-skills").getByRole("switch").click();
    await page.getByTestId("agent-profile-library-review").getByRole("switch").click();
    const [server] = (await library.getAgentLibrary()).mcpServers;
    await page.getByTestId(`agent-profile-library-${server!.id}`).getByRole("switch").click();
    await page.getByTestId("agent-profile-env-name").fill("API_KEY");
    await page.getByTestId("agent-profile-env-value").fill("env-secret");
    await page.getByTestId("agent-profile-env-set").click();
    await expect(page.getByTestId("agent-profile-env")).toContainText("API_KEY");
    await page.getByTestId("agent-profile-env-field").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("profile.png") });
    await page.getByTestId("agent-profile-save-button").click();

    await expect
      .poll(async () => (await library.getDaemonConfig()).config.agentProfiles?.[0])
      .toMatchObject({ id: PROFILE.id, skills: ["review"], mcpServerIds: [server!.id] });
    const snapshot = await library.getAgentLibrary();
    expect(snapshot.profileEnvKeys).toEqual({ [PROFILE.id]: ["API_KEY"] });
    expect(server!.valueKeys).toEqual(["TOKEN"]);
  });
});
