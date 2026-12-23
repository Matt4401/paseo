import { z } from "zod";

export const LibrarySkillSchema = z.object({
  /** The skill's frontmatter name, which is also its directory name in the library. */
  name: z.string(),
  description: z.string(),
});
export type LibrarySkill = z.infer<typeof LibrarySkillSchema>;

/** A skill installed for a CLI on this host that the library does not hold yet. */
export const ImportableSkillSchema = LibrarySkillSchema.extend({ path: z.string() });
export type ImportableSkill = z.infer<typeof ImportableSkillSchema>;

export const LibraryMcpTransportSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stdio"), command: z.string(), args: z.array(z.string()) }),
  z.object({ type: z.literal("http"), url: z.string() }),
  z.object({ type: z.literal("sse"), url: z.string() }),
]);
export type LibraryMcpTransport = z.infer<typeof LibraryMcpTransportSchema>;

export const LibraryMcpServerSchema = z.object({
  id: z.string(),
  name: z.string(),
  transport: LibraryMcpTransportSchema,
  /** Names of the stored environment variables (stdio) or headers (http, sse). Never their values. */
  valueKeys: z.array(z.string()),
});
export type LibraryMcpServer = z.infer<typeof LibraryMcpServerSchema>;

/** A string stores a value, null clears it, and keys left out stay as they are. */
export const SecretUpdatesSchema = z.record(z.string(), z.string().nullable());
export type SecretUpdates = z.infer<typeof SecretUpdatesSchema>;

export const AgentLibrarySnapshotSchema = z.object({
  skills: z.array(LibrarySkillSchema),
  mcpServers: z.array(LibraryMcpServerSchema),
  /** Names of the environment variables stored for each agent profile. Never their values. */
  profileEnvKeys: z.record(z.string(), z.array(z.string())),
});
export type AgentLibrarySnapshot = z.infer<typeof AgentLibrarySnapshotSchema>;
