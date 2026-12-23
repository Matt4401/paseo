import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  AgentLibrarySnapshot,
  ImportableSkill,
  LibraryMcpServer,
  LibrarySkill,
  SecretUpdates,
} from "@getpaseo/protocol/agent-library";
import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import type { McpServerConfig } from "@getpaseo/protocol/agent-types";
import { z } from "zod";
import {
  createMcpServerStore,
  McpServerBindingSchema,
  type SaveMcpServerInput,
} from "./internal/mcp-servers.js";
import { applySecretUpdates, createPrivateJsonFile } from "./internal/private-json.js";
import { createSkillStore } from "./internal/skills.js";

/** The Claude plugin that carries an agent's skills; Claude lists them as `paseo:<skill>`. */
export const SKILL_PLUGIN_NAME = "paseo";

/**
 * What an agent keeps from the profile that created it. Editing the profile or the library
 * changes new agents only; secret values are the exception and are read at every launch.
 */
export const AgentProfileBindingSchema = z.object({
  profileId: z.string(),
  /** Copied under the agent's own directory. Absent leaves the provider's skills unrestricted. */
  skills: z.array(z.string()).optional(),
  mcpServers: z.array(McpServerBindingSchema),
});
export type AgentProfileBinding = z.infer<typeof AgentProfileBindingSchema>;

/** The skills one agent may use, beside those its repository carries. */
export interface AgentSkillSet {
  names: readonly string[];
  /** A Claude plugin directory, whose `skills/` directory is also a Codex skill root. */
  directory: string;
}

export interface AgentProfileLaunch {
  env: Record<string, string>;
  mcpServers: Record<string, McpServerConfig>;
  skills?: AgentSkillSet;
}

export class AgentProfileNotFoundError extends Error {
  constructor(public readonly profileId: string) {
    super(`Agent profile '${profileId}' does not exist.`);
    this.name = "AgentProfileNotFoundError";
  }
}

export class InvalidEnvironmentVariableError extends Error {
  constructor(public readonly variable: string) {
    super(`'${variable}' is not a valid environment variable name.`);
    this.name = "InvalidEnvironmentVariableError";
  }
}

export interface AgentLibrary {
  snapshot(): Promise<AgentLibrarySnapshot>;
  readSkill(name: string): Promise<string>;
  saveSkill(input: { content: string; create: boolean }): Promise<LibrarySkill>;
  deleteSkill(name: string): Promise<void>;
  listImportableSkills(): Promise<ImportableSkill[]>;
  importSkill(sourcePath: string): Promise<LibrarySkill>;
  saveMcpServer(input: SaveMcpServerInput): Promise<LibraryMcpServer>;
  deleteMcpServer(id: string): Promise<void>;
  setProfileEnv(profileId: string, updates: SecretUpdates): Promise<void>;
  /** Drops the environment of every profile that is not in `profileIds`. */
  retainProfiles(profileIds: readonly string[]): Promise<void>;
  /** Freezes a profile for one new agent. */
  bind(agentId: string, profileId: string): Promise<AgentProfileBinding>;
  resolveLaunch(agentId: string, binding: AgentProfileBinding): Promise<AgentProfileLaunch>;
  releaseAgent(agentId: string): Promise<void>;
}

export interface AgentLibraryOptions {
  paseoHome: string;
  getProfiles: () => readonly AgentProfile[];
  home?: string;
}

const EnvFileSchema = z.object({
  version: z.literal(1),
  profiles: z.record(z.string(), z.record(z.string(), z.string())),
});

export function createAgentLibrary(options: AgentLibraryOptions): AgentLibrary {
  const home = options.home ?? os.homedir();
  const directory = path.join(options.paseoHome, "agent-library");
  const skills = createSkillStore({
    directory: path.join(directory, "skills"),
    importRoots: [
      path.join(home, ".claude", "skills"),
      path.join(home, ".agents", "skills"),
      path.join(home, ".codex", "skills"),
    ],
  });
  const mcpServers = createMcpServerStore(directory);
  const profileEnv = createPrivateJsonFile({
    filePath: path.join(directory, "profile-env.json"),
    schema: EnvFileSchema,
    empty: { version: 1 as const, profiles: {} },
  });

  function requireProfile(profileId: string): AgentProfile {
    const profile = options.getProfiles().find((candidate) => candidate.id === profileId);
    if (!profile) throw new AgentProfileNotFoundError(profileId);
    return profile;
  }

  function agentDirectory(agentId: string): string {
    return path.join(directory, "agents", encodeURIComponent(agentId));
  }

  async function writeAgentSkills(agentId: string, names: readonly string[]): Promise<void> {
    const target = agentDirectory(agentId);
    await rm(target, { recursive: true, force: true });
    await skills.copyTo(names, path.join(target, "skills"));
    await mkdir(path.join(target, ".claude-plugin"), { recursive: true });
    await writeFile(
      path.join(target, ".claude-plugin", "plugin.json"),
      JSON.stringify({
        name: SKILL_PLUGIN_NAME,
        version: "1.0.0",
        description: "Skills selected by this agent's Paseo profile",
      }),
    );
  }

  return {
    snapshot: async () => {
      const [skillList, serverList, env] = await Promise.all([
        skills.list(),
        mcpServers.list(),
        profileEnv.read(),
      ]);
      const profileEnvKeys: Record<string, string[]> = {};
      for (const [profileId, values] of Object.entries(env.profiles)) {
        profileEnvKeys[profileId] = Object.keys(values).sort();
      }
      return { skills: skillList, mcpServers: serverList, profileEnvKeys };
    },
    readSkill: skills.read,
    saveSkill: skills.save,
    deleteSkill: skills.delete,
    listImportableSkills: skills.listImportable,
    importSkill: skills.import,
    saveMcpServer: mcpServers.save,
    deleteMcpServer: mcpServers.delete,
    setProfileEnv: async (profileId, updates) => {
      requireProfile(profileId);
      for (const [key, value] of Object.entries(updates)) {
        const isRemoval = value === null;
        if (!isRemoval && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
          throw new InvalidEnvironmentVariableError(key);
        }
      }
      await profileEnv.update((current) => {
        const { [profileId]: values = {}, ...others } = current.profiles;
        const next = applySecretUpdates(values, updates);
        const profiles = Object.keys(next).length > 0 ? { ...others, [profileId]: next } : others;
        return { ...current, profiles };
      });
    },
    retainProfiles: async (profileIds) => {
      const kept = new Set(profileIds);
      const { profiles } = await profileEnv.read();
      if (Object.keys(profiles).every((id) => kept.has(id))) return;
      await profileEnv.update((current) => ({
        ...current,
        profiles: Object.fromEntries(
          Object.entries(current.profiles).filter(([id]) => kept.has(id)),
        ),
      }));
    },
    bind: async (agentId, profileId) => {
      const profile = requireProfile(profileId);
      const servers = await mcpServers.bind(profile.mcpServerIds ?? []);
      if (profile.skills) await writeAgentSkills(agentId, profile.skills);
      return {
        profileId,
        ...(profile.skills ? { skills: [...profile.skills] } : {}),
        mcpServers: servers,
      };
    },
    resolveLaunch: async (agentId, binding) => {
      const env = (await profileEnv.read()).profiles[binding.profileId] ?? {};
      return {
        env,
        mcpServers: await mcpServers.resolve(binding.mcpServers),
        ...(binding.skills
          ? { skills: { names: binding.skills, directory: agentDirectory(agentId) } }
          : {}),
      };
    },
    releaseAgent: (agentId) => rm(agentDirectory(agentId), { recursive: true, force: true }),
  };
}
