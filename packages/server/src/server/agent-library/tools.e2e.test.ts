import { execFileSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../test-utils/temp-dir.js";
import { createTestAgentClients } from "../test-utils/fake-agent-client.js";
import { ownerRequest } from "../test-utils/owner-request.js";
import { createTestPaseoDaemon } from "../test-utils/paseo-daemon.js";

const POLL = { timeout: 15_000 };

test("an agent creates a skill, an agent with it, and a ticket that runs", async () => {
  const repository = await createTempDir("library-e2e-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository });
  git("init", "-b", "main");
  git("-c", "user.name=T", "-c", "user.email=t@t.test", "commit", "--allow-empty", "-m", "init");
  const daemon = await createTestPaseoDaemon({
    agentClients: createTestAgentClients({ capabilities: { supportsSkillSelection: true } }),
  });
  const requestInit = ownerRequest(daemon.ownerEndpoint!);

  async function connect(agentId?: string) {
    const url = new URL(`http://127.0.0.1:${daemon.port}/_internal/mcp/agents`);
    if (agentId) url.searchParams.set("callerAgentId", agentId);
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit }));
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).not.toBe(true);
      return result.structuredContent as Record<string, unknown>;
    };
    return { call, client };
  }

  const top = await connect();
  try {
    const main = await top.call("create_agent", {
      relationship: { kind: "detached" },
      workspace: { kind: "create", source: { kind: "directory", path: repository } },
      title: "Main conversation",
      provider: "codex/gpt-5.4",
      initialPrompt: "Hello",
    });
    const conversation = await connect(main["agentId"] as string);

    await conversation.call("create_skill", {
      content: "---\nname: migrations\ndescription: Write database migrations\n---\nBe careful.\n",
    });
    const { profile } = await conversation.call("create_profile", {
      name: "Migrations",
      provider: "codex",
      systemPrompt: "You write database migrations.",
      skills: ["migrations"],
    });
    const { ticket } = await conversation.call("create_ticket", {
      title: "Add the users table",
      description: "Write the migration.",
      profile: (profile as { id: string }).id,
    });
    const ticketId = (ticket as { id: number }).id;

    const read = async () =>
      (await conversation.call("get_ticket", { ticketId }))["ticket"] as {
        status: string;
        agentId: string | null;
      };
    await expect.poll(async () => (await read()).status, POLL).toBe("review");

    // The new agent runs under the profile, and so cannot rewrite it.
    const worker = await connect((await read()).agentId!);
    const refused = await worker.client.callTool({
      name: "delete_skill",
      arguments: { name: "migrations" },
    });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain(`ticket #${ticketId}`);
    await worker.client.close();
    await conversation.client.close();
  } finally {
    await top.client.close();
    await daemon.close();
    await removeTempDir(repository);
  }
}, 60_000);
