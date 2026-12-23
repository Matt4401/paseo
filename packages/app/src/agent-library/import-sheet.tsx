import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import type { ImportableSkill } from "@getpaseo/protocol/agent-library";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { settingsStyles } from "@/styles/settings";
import { toErrorMessage } from "@/utils/error-messages";
import type { AgentLibraryController } from "./use-agent-library";

/** Lists the skills read when the sheet opened, minus those the library has since gained. */
export function ImportSkillsSheet({
  importable,
  controller,
  onClose,
}: {
  importable: readonly ImportableSkill[];
  controller: AgentLibraryController;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { library, change, isChanging } = controller;
  const [importError, setImportError] = useState<string | null>(null);
  const owned = useMemo(
    () => new Set(library?.skills.map((skill) => skill.name)),
    [library?.skills],
  );
  const remaining = importable.filter((skill) => !owned.has(skill.name));
  const handleImport = useCallback(
    (path: string) => {
      setImportError(null);
      void change((client) => client.importLibrarySkill(path)).catch((error: unknown) =>
        setImportError(toErrorMessage(error)),
      );
    },
    [change],
  );
  const header = useMemo<SheetHeader>(() => ({ title: t("agentLibrary.importSkills") }), [t]);
  return (
    <AdaptiveModalSheet visible header={header} onClose={onClose} testID="library-import-sheet">
      <SettingsCard>
        {remaining.length === 0 ? (
          <SettingsRow hint={t("agentLibrary.nothingToImport")} />
        ) : (
          remaining.map((skill) => (
            <ImportRow
              key={skill.path}
              skill={skill}
              disabled={isChanging}
              onImport={handleImport}
            />
          ))
        )}
      </SettingsCard>
      {importError ? <Text style={settingsStyles.rowError}>{importError}</Text> : null}
    </AdaptiveModalSheet>
  );
}

function ImportRow({
  skill,
  disabled,
  onImport,
}: {
  skill: ImportableSkill;
  disabled: boolean;
  onImport: (path: string) => void;
}) {
  const { t } = useTranslation();
  const handlePress = useCallback(() => onImport(skill.path), [onImport, skill.path]);
  return (
    <SettingsRow label={skill.name} hint={skill.path}>
      <Button
        variant="outline"
        size="sm"
        onPress={handlePress}
        disabled={disabled}
        testID={`library-import-${skill.name}`}
      >
        {t("agentLibrary.import")}
      </Button>
    </SettingsRow>
  );
}
