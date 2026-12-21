import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { SettingsCard, SettingsRow, SettingsSwitch } from "@/components/settings";
import { Field } from "@/components/ui/form-field";
import { settingsStyles } from "@/styles/settings";
import { toErrorMessage } from "@/utils/error-messages";
import { SecretValues } from "./secret-values";
import { useAgentLibrary } from "./use-agent-library";

interface LibraryChoice {
  id: string;
  label: string;
  hint?: string;
}

/** A profile can name an entry the library no longer holds. It stays listed so it can be cleared. */
function withMissing(
  available: readonly LibraryChoice[],
  selected: readonly string[],
  missingHint: string,
): LibraryChoice[] {
  const known = new Set(available.map((choice) => choice.id));
  const missing = selected
    .filter((id) => !known.has(id))
    .map((id) => ({ id, label: id, hint: missingHint }));
  return [...available, ...missing];
}

function toggled(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((entry) => entry !== id) : [...selected, id];
}

export function AgentLibraryProfileFields({
  serverId,
  profileId,
  skills,
  mcpServerIds,
  supportsSkillSelection,
  disabled,
  onSkillsChange,
  onMcpServerIdsChange,
}: {
  serverId: string;
  profileId?: string;
  skills: readonly string[] | null;
  mcpServerIds: readonly string[];
  supportsSkillSelection: boolean;
  disabled: boolean;
  onSkillsChange: (skills: readonly string[] | null) => void;
  onMcpServerIdsChange: (ids: readonly string[]) => void;
}) {
  const { t } = useTranslation();
  const { supported, library, error, change, isChanging } = useAgentLibrary(serverId);
  const [envError, setEnvError] = useState<string | null>(null);
  const missingHint = t("agentLibrary.missing");
  const skillChoices = useMemo(
    () =>
      withMissing(
        (library?.skills ?? []).map(({ name, description }) => ({
          id: name,
          label: name,
          hint: description,
        })),
        skills ?? [],
        missingHint,
      ),
    [library?.skills, missingHint, skills],
  );
  const serverChoices = useMemo(
    () =>
      withMissing(
        (library?.mcpServers ?? []).map(({ id, name, transport }) => ({
          id,
          label: name,
          hint: transport.type === "stdio" ? transport.command : transport.url,
        })),
        mcpServerIds,
        missingHint,
      ),
    [library?.mcpServers, mcpServerIds, missingHint],
  );
  const handleLimitChange = useCallback(
    (limited: boolean) => onSkillsChange(limited ? [] : null),
    [onSkillsChange],
  );
  const handleSkillToggle = useCallback(
    (name: string) => onSkillsChange(toggled(skills ?? [], name)),
    [onSkillsChange, skills],
  );
  const handleServerToggle = useCallback(
    (id: string) => onMcpServerIdsChange(toggled(mcpServerIds, id)),
    [mcpServerIds, onMcpServerIdsChange],
  );
  const changeEnv = useCallback(
    async (key: string, value: string | null): Promise<boolean> => {
      if (!profileId) return false;
      setEnvError(null);
      try {
        await change((client) => client.setAgentProfileEnv(profileId, { [key]: value }));
        return true;
      } catch (cause) {
        setEnvError(toErrorMessage(cause));
        return false;
      }
    },
    [change, profileId],
  );
  const handleEnvRemove = useCallback((key: string) => void changeEnv(key, null), [changeEnv]);

  if (!supported) return null;
  if (!library) {
    return error ? <Text style={settingsStyles.rowError}>{toErrorMessage(error)}</Text> : null;
  }

  // An unsupported provider can only have its limit removed.
  const canLimitSkills = supportsSkillSelection || skills !== null;
  return (
    <>
      <Field label={t("agentLibrary.skills")} testID="agent-profile-skills-field">
        <SettingsCard>
          <SettingsSwitch
            label={t("agentLibrary.limitSkills")}
            hint={
              supportsSkillSelection
                ? t("agentLibrary.limitSkillsHint")
                : t("agentLibrary.limitSkillsUnsupported")
            }
            value={skills !== null}
            onValueChange={handleLimitChange}
            disabled={disabled || !canLimitSkills}
            testID="agent-profile-limit-skills"
          />
          {skills !== null && skillChoices.length === 0 ? (
            <SettingsRow hint={t("agentLibrary.noSkills")} />
          ) : null}
          {skills !== null
            ? skillChoices.map((choice) => (
                <ChoiceRow
                  key={choice.id}
                  choice={choice}
                  checked={skills.includes(choice.id)}
                  disabled={disabled}
                  onToggle={handleSkillToggle}
                />
              ))
            : null}
        </SettingsCard>
      </Field>

      <Field label={t("agentLibrary.mcpServers")} testID="agent-profile-mcp-field">
        <SettingsCard>
          {serverChoices.length === 0 ? (
            <SettingsRow hint={t("agentLibrary.noMcpServers")} />
          ) : (
            serverChoices.map((choice) => (
              <ChoiceRow
                key={choice.id}
                choice={choice}
                checked={mcpServerIds.includes(choice.id)}
                disabled={disabled}
                onToggle={handleServerToggle}
              />
            ))
          )}
        </SettingsCard>
      </Field>

      <Field
        label={t("agentLibrary.environment")}
        hint={
          profileId ? t("agentLibrary.environmentHint") : t("agentLibrary.environmentSaveFirst")
        }
        error={envError}
        testID="agent-profile-env-field"
      >
        {profileId ? (
          <SecretValues
            keys={library.profileEnvKeys[profileId] ?? []}
            namePlaceholder="API_KEY"
            disabled={disabled || isChanging}
            onSet={changeEnv}
            onRemove={handleEnvRemove}
            testID="agent-profile-env"
          />
        ) : null}
      </Field>
    </>
  );
}

function ChoiceRow({
  choice,
  checked,
  disabled,
  onToggle,
}: {
  choice: LibraryChoice;
  checked: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const handleChange = useCallback(() => onToggle(choice.id), [choice.id, onToggle]);
  return (
    <SettingsSwitch
      label={choice.label}
      hint={choice.hint}
      value={checked}
      onValueChange={handleChange}
      disabled={disabled}
      testID={`agent-profile-library-${choice.id}`}
    />
  );
}
