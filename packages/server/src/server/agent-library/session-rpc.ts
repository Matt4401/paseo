import type { SessionInboundMessage, SessionOutboundMessage } from "../messages.js";
import type { AgentLibrary } from "./index.js";

/** Handles `agent.library.*`; returns undefined for every other message. */
export function dispatchAgentLibraryMessage(options: {
  library: AgentLibrary;
  message: SessionInboundMessage;
  emit: (message: SessionOutboundMessage) => void;
}): Promise<void> | undefined {
  const { library, message, emit } = options;

  /** Every change answers with the library as it is afterwards, so clients never merge. */
  async function change(
    type: Extract<
      SessionOutboundMessage,
      { payload: { library: unknown; requestId: string } }
    >["type"],
    requestId: string,
    operation: () => Promise<unknown>,
  ): Promise<void> {
    await operation();
    emit({ type, payload: { requestId, library: await library.snapshot() } });
  }

  switch (message.type) {
    case "agent.library.get_snapshot.request":
      return change("agent.library.get_snapshot.response", message.requestId, async () => {});
    case "agent.library.read_skill.request":
      return library.readSkill(message.name).then((content) =>
        emit({
          type: "agent.library.read_skill.response",
          payload: { requestId: message.requestId, content },
        }),
      );
    case "agent.library.list_importable_skills.request":
      return library.listImportableSkills().then((skills) =>
        emit({
          type: "agent.library.list_importable_skills.response",
          payload: { requestId: message.requestId, skills },
        }),
      );
    case "agent.library.save_skill.request":
      return change("agent.library.save_skill.response", message.requestId, () =>
        library.saveSkill({ content: message.content, create: message.create }),
      );
    case "agent.library.delete_skill.request":
      return change("agent.library.delete_skill.response", message.requestId, () =>
        library.deleteSkill(message.name),
      );
    case "agent.library.import_skill.request":
      return change("agent.library.import_skill.response", message.requestId, () =>
        library.importSkill(message.path),
      );
    case "agent.library.save_mcp_server.request":
      return change("agent.library.save_mcp_server.response", message.requestId, () =>
        library.saveMcpServer({
          ...(message.id ? { id: message.id } : {}),
          name: message.name,
          transport: message.transport,
          values: message.values,
        }),
      );
    case "agent.library.delete_mcp_server.request":
      return change("agent.library.delete_mcp_server.response", message.requestId, () =>
        library.deleteMcpServer(message.id),
      );
    case "agent.library.set_profile_env.request":
      return change("agent.library.set_profile_env.response", message.requestId, () =>
        library.setProfileEnv(message.profileId, message.values),
      );
    default:
      return undefined;
  }
}
