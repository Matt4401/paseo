import type { AgentProfile } from "@getpaseo/protocol/agent-profile";
import { formatProviderModel, type CreateAgentFromMcpInput } from "./create.js";

export type ProfileLaunchInput = Pick<
  CreateAgentFromMcpInput,
  "provider" | "mode" | "thinking" | "providerOptions" | "config"
>;

/** Blank fields leave the choice to the provider. */
function filled(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

/** What `createAgentCommand` needs to create an agent from a profile. */
export function profileLaunchInput(profile: AgentProfile): ProfileLaunchInput {
  const systemPrompt = filled(profile.systemPrompt);
  return {
    provider: formatProviderModel(profile.provider, filled(profile.model)),
    mode: filled(profile.modeId),
    thinking: filled(profile.thinkingOptionId),
    providerOptions: profile.options ?? {},
    config: { profileId: profile.id, ...(systemPrompt ? { systemPrompt } : {}) },
  };
}
