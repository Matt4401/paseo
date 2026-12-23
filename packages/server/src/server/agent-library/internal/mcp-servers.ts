import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  LibraryMcpTransportSchema,
  type LibraryMcpServer,
  type LibraryMcpTransport,
  type SecretUpdates,
} from "@getpaseo/protocol/agent-library";
import type { McpServerConfig } from "@getpaseo/protocol/agent-types";
import { z } from "zod";
import { applySecretUpdates, createPrivateJsonFile } from "./private-json.js";

const StoredServerSchema = z.object({
  id: z.string(),
  name: z.string(),
  transport: LibraryMcpTransportSchema,
  values: z.record(z.string(), z.string()),
});
type StoredServer = z.infer<typeof StoredServerSchema>;

const FileSchema = z.object({ version: z.literal(1), servers: z.array(StoredServerSchema) });

// Codex addresses a server through a dotted config path, and `paseo` is the daemon's own server.
const SERVER_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_NAME = "paseo";

export class InvalidMcpServerError extends Error {
  constructor(public readonly reason: string) {
    super(`Invalid MCP server: ${reason}`);
    this.name = "InvalidMcpServerError";
  }
}

export class LibraryMcpServerNotFoundError extends Error {
  constructor(public readonly serverId: string) {
    super(`MCP server '${serverId}' is not in the library.`);
    this.name = "LibraryMcpServerNotFoundError";
  }
}

/** A server as an agent keeps it: everything but the secret values. */
export const McpServerBindingSchema = StoredServerSchema.omit({ values: true });
export type McpServerBinding = z.infer<typeof McpServerBindingSchema>;

export interface SaveMcpServerInput {
  /** Omitted to add a server. */
  id?: string;
  name: string;
  transport: LibraryMcpTransport;
  values: SecretUpdates;
}

export interface McpServerStore {
  list(): Promise<LibraryMcpServer[]>;
  save(input: SaveMcpServerInput): Promise<LibraryMcpServer>;
  delete(id: string): Promise<void>;
  bind(ids: readonly string[]): Promise<McpServerBinding[]>;
  /** Launch configs, with the secret values stored now. */
  resolve(bindings: readonly McpServerBinding[]): Promise<Record<string, McpServerConfig>>;
}

export function createMcpServerStore(directory: string): McpServerStore {
  const file = createPrivateJsonFile({
    filePath: path.join(directory, "mcp-servers.json"),
    schema: FileSchema,
    empty: { version: 1 as const, servers: [] },
  });

  return {
    list: async () => (await file.read()).servers.map(withoutValues),
    save: async (input) => {
      validate(input);
      const id = input.id ?? randomUUID();
      let saved: StoredServer | undefined;
      await file.update((current) => {
        const existing = current.servers.find((server) => server.id === id);
        if (input.id && !existing) throw new LibraryMcpServerNotFoundError(input.id);
        if (current.servers.some((server) => server.id !== id && server.name === input.name)) {
          throw new InvalidMcpServerError(`the name '${input.name}' is already used.`);
        }
        const next: StoredServer = {
          id,
          name: input.name,
          transport: input.transport,
          values: applySecretUpdates(existing?.values ?? {}, input.values),
        };
        saved = next;
        const servers = existing
          ? current.servers.map((server) => (server.id === id ? next : server))
          : [...current.servers, next];
        return { ...current, servers };
      });
      if (!saved) throw new LibraryMcpServerNotFoundError(id);
      return withoutValues(saved);
    },
    delete: (id) =>
      file.update((current) => {
        const servers = current.servers.filter((server) => server.id !== id);
        if (servers.length === current.servers.length) throw new LibraryMcpServerNotFoundError(id);
        return { ...current, servers };
      }),
    bind: async (ids) => {
      const { servers } = await file.read();
      return ids.map((id) => {
        const server = servers.find((candidate) => candidate.id === id);
        if (!server) throw new LibraryMcpServerNotFoundError(id);
        return { id: server.id, name: server.name, transport: server.transport };
      });
    },
    resolve: async (bindings) => {
      const { servers } = await file.read();
      const valuesById = new Map(servers.map((server) => [server.id, server.values]));
      return Object.fromEntries(
        // A server deleted since the agent was created keeps launching, without its values.
        bindings.map((binding) => [
          binding.name,
          launchConfig(binding.transport, valuesById.get(binding.id) ?? {}),
        ]),
      );
    },
  };
}

function validate(input: SaveMcpServerInput): void {
  if (!SERVER_NAME.test(input.name) || input.name === RESERVED_NAME) {
    throw new InvalidMcpServerError(
      "the name must use letters, digits, '-' or '_', and cannot be 'paseo'.",
    );
  }
  const { transport } = input;
  if (transport.type === "stdio") {
    if (!transport.command.trim()) throw new InvalidMcpServerError("a command is required.");
    return;
  }
  const url = URL.canParse(transport.url) ? new URL(transport.url) : null;
  if (url?.protocol !== "http:" && url?.protocol !== "https:") {
    throw new InvalidMcpServerError("the URL must start with http:// or https://.");
  }
}

function withoutValues(server: StoredServer): LibraryMcpServer {
  const { id, name, transport, values } = server;
  return { id, name, transport, valueKeys: Object.keys(values).sort() };
}

function launchConfig(
  transport: LibraryMcpTransport,
  values: Record<string, string>,
): McpServerConfig {
  if (transport.type === "stdio") return { ...transport, env: values };
  return { ...transport, headers: values };
}
