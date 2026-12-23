import { randomUUID } from "node:crypto";
import { LibrarySkillSchema } from "@getpaseo/protocol/agent-library";
import { AgentProfileSchema, type AgentProfile } from "@getpaseo/protocol/agent-profile";
import { z } from "zod";
import type { ProviderSnapshotManager } from "../agent/provider-snapshot-manager.js";
import type { BuiltInToolName } from "../agent/tools/tool-metadata.js";
import {
  PaseoToolInputError,
  type PaseoToolConfig,
  type PaseoToolResult,
} from "../agent/tools/types.js";
import type { DaemonConfigStore } from "../daemon-config-store.js";
import type { Tickets } from "../tickets/index.js";
import type { AgentLibrary } from "./index.js";
import {
  InvalidSkillError,
  LibrarySkillExistsError,
  LibrarySkillNotFoundError,
} from "./internal/skills.js";

export interface RegisterAgentLibraryToolsOptions {
  registerTool: (
    name: BuiltInToolName,
    config: PaseoToolConfig,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Tool inputs are validated by the catalog before execution.
    handler: (input: any) => Promise<PaseoToolResult>,
  ) => void;
  /** Hosts without a library or a config register no tools. */
  library: AgentLibrary | undefined;
  config: Pick<DaemonConfigStore, "get" | "patch"> | undefined;
  providers: Pick<ProviderSnapshotManager, "getProvider" | "listModels">;
  /** False for providers whose agents cannot be limited to chosen skills. */
  supportsSkills: (provider: string) => boolean;
  tickets?: Pick<Tickets, "list" | "ticketOf">;
  callerAgentId?: string;
}

const ONLY_ON_REQUEST = "Call it only when the user asks for it, never on your own initiative. ";

const SkillNameSchema = z.string().min(1);
const SkillContentSchema = z
  .string()
  .min(1)
  .describe(
    "The whole SKILL.md: a frontmatter block with `name` (lowercase letters, digits, - or _) and " +
      "`description` (what it does and when to use it), then the instructions.",
  );
const ProfileFields = {
  model: z.string().min(1).describe("Model id from list_models."),
  modeId: z.string().min(1).describe("Permission mode id from list_providers."),
  thinkingOptionId: z.string().min(1).describe("Thinking option id from list_models."),
  systemPrompt: z.string().min(1).describe("Instructions every agent of this profile gets."),
  notes: z.string().min(1).describe("When to pick this profile. list_profiles shows it."),
  skills: z
    .array(SkillNameSchema)
    .describe(
      "Library skills from list_skills. The agent then sees only these and its repository's own; " +
        "an empty list allows none of the host's. Works with Claude Code and Codex.",
    ),
  mcpServerIds: z.array(z.string()).describe("MCP server ids from list_skills."),
};
const SkillResultSchema = { skill: LibrarySkillSchema };
const ProfileResultSchema = { profile: AgentProfileSchema };

type ProfileSettings = Pick<AgentProfile, "provider" | "model" | "modeId" | "thinkingOptionId">;

function result(content: Record<string, unknown>): PaseoToolResult {
  return { content: [], structuredContent: content };
}

/** The model can correct these errors, so it gets their message. */
async function asToolErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (
      error instanceof InvalidSkillError ||
      error instanceof LibrarySkillExistsError ||
      error instanceof LibrarySkillNotFoundError
    ) {
      throw new PaseoToolInputError(error.message);
    }
    throw error;
  }
}

/** Lets an agent the user talks to manage the host's skills and agent profiles. */
export function registerAgentLibraryTools(options: RegisterAgentLibraryToolsOptions): void {
  const { registerTool, library, config, providers, tickets, callerAgentId } = options;
  if (!library || !config) return;

  const readProfiles = () => config.get().agentProfiles ?? [];

  /** An agent working on a ticket must not rewrite the skills and profiles that govern it. */
  async function assertMayChange(): Promise<void> {
    if (!callerAgentId || !tickets) return;
    const own = await tickets.ticketOf(callerAgentId);
    if (own === null) return;
    throw new PaseoToolInputError(
      `An agent working on a ticket cannot change skills or agent profiles. You work on ticket #${own}.`,
    );
  }

  function requireProfile(profileId: string, profiles = readProfiles()): AgentProfile {
    const profile = profiles.find((candidate) => candidate.id === profileId);
    if (!profile) {
      throw new PaseoToolInputError(
        `Agent profile '${profileId}' does not exist. Call list_profiles for the available ids.`,
      );
    }
    return profile;
  }

  const assertLibraryItems = async (
    profile: Pick<AgentProfile, "skills" | "mcpServerIds">,
  ): Promise<void> => {
    const { skills, mcpServers } = await library.snapshot();
    const names = new Set(skills.map((skill) => skill.name));
    const missingSkills = (profile.skills ?? []).filter((name) => !names.has(name));
    if (missingSkills.length > 0) {
      throw new PaseoToolInputError(
        `Not in the library: ${missingSkills.join(", ")}. Create or import these skills first.`,
      );
    }
    const ids = new Set(mcpServers.map((server) => server.id));
    const missingServers = (profile.mcpServerIds ?? []).filter((id) => !ids.has(id));
    if (missingServers.length > 0) {
      throw new PaseoToolInputError(
        `Unknown MCP servers: ${missingServers.join(", ")}. The user adds servers in the app.`,
      );
    }
  };

  function assertSkillSupport(profile: Pick<AgentProfile, "provider" | "skills">): void {
    if (!profile.skills || options.supportsSkills(profile.provider)) return;
    throw new PaseoToolInputError(
      `Agents of '${profile.provider}' cannot be given chosen skills. Use another provider, or leave out \`skills\`.`,
    );
  }

  /** A wrong id would only show when the agent starts, long after this call. */
  async function assertLaunchable(profile: ProfileSettings): Promise<void> {
    const entry = await providers
      .getProvider({ provider: profile.provider, wait: true })
      .catch(() => null);
    if (!entry || entry.provider !== profile.provider || !entry.enabled) {
      throw new PaseoToolInputError(
        `Provider '${profile.provider}' is not available. Call list_providers.`,
      );
    }
    const modes = entry.modes ?? [];
    if (profile.modeId && !modes.some((mode) => mode.id === profile.modeId)) {
      throw new PaseoToolInputError(
        `Provider '${profile.provider}' has no mode '${profile.modeId}'. Call list_providers.`,
      );
    }
    if (!profile.model) return;
    const models = await providers.listModels({ provider: profile.provider, wait: true });
    if (!models.some((model) => model.id === profile.model)) {
      throw new PaseoToolInputError(
        `Provider '${profile.provider}' has no model '${profile.model}'. Call list_models.`,
      );
    }
  }

  registerTool(
    "list_skills",
    {
      title: "List skills",
      description:
        "List the host's skill library, which agent profiles pick from. `profiles` names the " +
        "agent profiles that use a skill. `importable` lists skills installed for a CLI on this " +
        "host that import_skill can copy into the library. `mcpServers` lists the servers a " +
        "profile can use.",
      inputSchema: {},
      outputSchema: {
        skills: z.array(LibrarySkillSchema.extend({ profiles: z.array(z.string()) })),
        importable: z.array(LibrarySkillSchema),
        mcpServers: z.array(z.object({ id: z.string(), name: z.string() })),
      },
    },
    async () => {
      const [{ skills, mcpServers }, importable] = await Promise.all([
        library.snapshot(),
        library.listImportableSkills(),
      ]);
      return result({
        skills: skills.map(({ name, description }) => ({
          name,
          description,
          profiles: profilesUsing(name, readProfiles()).map((profile) => profile.name),
        })),
        importable: importable.map(({ name, description }) => ({ name, description })),
        mcpServers: mcpServers.map(({ id, name }) => ({ id, name })),
      });
    },
  );

  registerTool(
    "read_skill",
    {
      title: "Read skill",
      description: "Read the SKILL.md of a library skill.",
      inputSchema: { name: SkillNameSchema },
      outputSchema: { name: z.string(), content: z.string() },
    },
    async ({ name }) => {
      const content = await asToolErrors(() => library.readSkill(name));
      return result({ name, content });
    },
  );

  registerTool(
    "create_skill",
    {
      title: "Create skill",
      description:
        ONLY_ON_REQUEST +
        "Add a skill to the host's library. Check list_skills first: a skill that already fits, " +
        "or one to import, is better than a new one. An agent gets the skill only once its " +
        "profile lists it.",
      inputSchema: { content: SkillContentSchema },
      outputSchema: SkillResultSchema,
    },
    async ({ content }) => {
      await assertMayChange();
      return result({
        skill: await asToolErrors(() => library.saveSkill({ content, create: true })),
      });
    },
  );

  registerTool(
    "import_skill",
    {
      title: "Import skill",
      description:
        ONLY_ON_REQUEST +
        "Copy a skill from the `importable` list of list_skills into the library, with its files.",
      inputSchema: { name: SkillNameSchema },
      outputSchema: SkillResultSchema,
    },
    async ({ name }) => {
      await assertMayChange();
      const source = (await library.listImportableSkills()).find((skill) => skill.name === name);
      if (!source) {
        throw new PaseoToolInputError(`'${name}' cannot be imported. Call list_skills.`);
      }
      return result({ skill: await asToolErrors(() => library.importSkill(source.path)) });
    },
  );

  registerTool(
    "update_skill",
    {
      title: "Update skill",
      description:
        ONLY_ON_REQUEST +
        "Replace the SKILL.md of the library skill its frontmatter names. Call read_skill first " +
        "and keep what the user did not ask to change. Its other files stay. Agents that already " +
        "exist keep the version they started with.",
      inputSchema: { content: SkillContentSchema },
      outputSchema: SkillResultSchema,
    },
    async ({ content }) => {
      await assertMayChange();
      return result({
        skill: await asToolErrors(() => library.saveSkill({ content, create: false })),
      });
    },
  );

  registerTool(
    "delete_skill",
    {
      title: "Delete skill",
      description:
        ONLY_ON_REQUEST +
        "Delete a library skill and its files. This cannot be undone. Refused while an agent " +
        "profile uses it.",
      inputSchema: { name: SkillNameSchema },
      outputSchema: { name: z.string(), deleted: z.boolean() },
    },
    async ({ name }) => {
      await assertMayChange();
      const users = profilesUsing(name, readProfiles());
      if (users.length > 0) {
        const names = users.map((profile) => `${profile.name} (${profile.id})`).join(", ");
        throw new PaseoToolInputError(
          `Skill '${name}' is used by ${names}. Ask the user whether to remove it from them first.`,
        );
      }
      await asToolErrors(() => library.deleteSkill(name));
      return result({ name, deleted: true });
    },
  );

  registerTool(
    "create_profile",
    {
      title: "Create agent profile",
      description:
        ONLY_ON_REQUEST +
        "Create an agent profile: a reusable agent with its own model, instructions, skills and " +
        "MCP servers. Check list_profiles first and reuse one that fits. The returned id goes in " +
        "`profile` of create_ticket or create_agent. Tell the user which mode you chose, because " +
        "it decides what the agent may do without asking. The user sets environment variables " +
        "and adds MCP servers in the app.",
      inputSchema: {
        name: z.string().trim().min(1).max(80),
        provider: z.string().min(1).describe("Provider id from list_providers."),
        model: ProfileFields.model.optional(),
        modeId: ProfileFields.modeId.optional(),
        thinkingOptionId: ProfileFields.thinkingOptionId.optional(),
        systemPrompt: ProfileFields.systemPrompt.optional(),
        notes: ProfileFields.notes.optional(),
        skills: ProfileFields.skills.optional(),
        mcpServerIds: ProfileFields.mcpServerIds.optional(),
      },
      outputSchema: ProfileResultSchema,
    },
    async (input: NewProfile) => {
      await assertMayChange();
      await assertLaunchable(input);
      assertSkillSupport(input);
      await assertLibraryItems(input);
      const id = `agent_profile_${randomUUID()}`;
      await config.patch((current) => {
        const profiles = current.agentProfiles ?? [];
        const { name } = input;
        if (profiles.some((profile) => profile.name.toLowerCase() === name.toLowerCase())) {
          throw new PaseoToolInputError(
            `An agent profile is already named '${name}'. Use it, or choose another name.`,
          );
        }
        return { agentProfiles: [...profiles, { ...input, id }] };
      });
      return result({ profile: requireProfile(id) });
    },
  );

  registerTool(
    "update_profile",
    {
      title: "Update agent profile",
      description:
        ONLY_ON_REQUEST +
        "Change an agent profile. Fields left out stay as they are, null clears one, and `skills` " +
        "and `mcpServerIds` replace the whole list. Agents that already exist keep the settings " +
        "they started with.",
      inputSchema: {
        profileId: z.string().min(1).describe("Agent profile id from list_profiles."),
        name: z.string().trim().min(1).max(80).optional(),
        provider: z
          .string()
          .min(1)
          .optional()
          .describe("Provider id. Changing it clears the model, mode and thinking option."),
        model: ProfileFields.model.nullable().optional(),
        modeId: ProfileFields.modeId.nullable().optional(),
        thinkingOptionId: ProfileFields.thinkingOptionId.nullable().optional(),
        systemPrompt: ProfileFields.systemPrompt.nullable().optional(),
        notes: ProfileFields.notes.nullable().optional(),
        skills: ProfileFields.skills.nullable().optional(),
        mcpServerIds: ProfileFields.mcpServerIds.optional(),
      },
      outputSchema: ProfileResultSchema,
    },
    async ({ profileId, ...changes }: { profileId: string } & ProfileChanges) => {
      await assertMayChange();
      const next = applyChanges(requireProfile(profileId), changes);
      const { provider, model, modeId } = changes;
      if (provider || model || modeId) await assertLaunchable(next);
      if (provider || changes.skills) assertSkillSupport(next);
      await assertLibraryItems(changes);
      await config.patch((current) => {
        const profiles = current.agentProfiles ?? [];
        // Read again: the user may have edited the profile during the checks above.
        const updated = applyChanges(requireProfile(profileId, profiles), changes);
        return {
          agentProfiles: profiles.map((profile) => (profile.id === profileId ? updated : profile)),
        };
      });
      return result({ profile: requireProfile(profileId) });
    },
  );

  registerTool(
    "delete_profile",
    {
      title: "Delete agent profile",
      description:
        ONLY_ON_REQUEST +
        "Delete an agent profile and its environment variables. This cannot be undone. Refused " +
        "while a ticket that is not done is assigned to it. Its running agents continue.",
      inputSchema: {
        profileId: z.string().min(1).describe("Agent profile id from list_profiles."),
      },
      outputSchema: { profileId: z.string(), deleted: z.boolean() },
    },
    async ({ profileId }) => {
      await assertMayChange();
      requireProfile(profileId);
      const open = (tickets?.list({ profileId }) ?? []).filter(
        (ticket) => ticket.status !== "done",
      );
      if (open.length > 0) {
        const ids = open.map((ticket) => `#${ticket.id}`).join(", ");
        throw new PaseoToolInputError(
          `The profile is assigned to tickets ${ids}. Ask the user what to do with them first.`,
        );
      }
      await config.patch((current) => ({
        agentProfiles: (current.agentProfiles ?? []).filter((profile) => profile.id !== profileId),
      }));
      return result({ profileId, deleted: true });
    },
  );
}

type NewProfile = Pick<
  AgentProfile,
  | "name"
  | "provider"
  | "model"
  | "modeId"
  | "thinkingOptionId"
  | "systemPrompt"
  | "notes"
  | "skills"
  | "mcpServerIds"
>;

type ProfileChanges = Partial<Pick<AgentProfile, "name" | "provider" | "mcpServerIds">> & {
  [Key in "model" | "modeId" | "thinkingOptionId" | "systemPrompt" | "notes"]?: string | null;
} & Pick<AgentProfile, "skills">;

function applyChanges(profile: AgentProfile, changes: ProfileChanges): AgentProfile {
  const { model, modeId, thinkingOptionId, systemPrompt, notes, ...rest } = changes;
  const changesProvider = rest.provider !== undefined && rest.provider !== profile.provider;
  // Ids and options of one provider mean nothing to another.
  const base: AgentProfile = changesProvider
    ? {
        ...profile,
        model: undefined,
        modeId: undefined,
        thinkingOptionId: undefined,
        options: {},
        featureValues: undefined,
      }
    : profile;
  return {
    ...base,
    ...rest,
    ...(model !== undefined ? { model: model ?? undefined } : {}),
    ...(modeId !== undefined ? { modeId: modeId ?? undefined } : {}),
    ...(thinkingOptionId !== undefined ? { thinkingOptionId: thinkingOptionId ?? undefined } : {}),
    // The store keeps a prompt that is left out, and drops an empty one.
    ...(systemPrompt !== undefined ? { systemPrompt: systemPrompt ?? "" } : {}),
    ...(notes !== undefined ? { notes: notes ?? undefined } : {}),
  };
}

function profilesUsing(skill: string, profiles: readonly AgentProfile[]): AgentProfile[] {
  return profiles.filter((profile) => profile.skills?.includes(skill));
}
