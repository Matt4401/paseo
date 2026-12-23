import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { toErrorMessage } from "@/utils/error-messages";
import { SheetFooter } from "./sheet-footer";
import type { AgentLibraryController } from "./use-agent-library";

export type SkillSheetTarget =
  | { mode: "create" }
  /** `content` is the stored SKILL.md, read before the sheet opens. */
  | { mode: "edit"; name: string; content: string };

const NEW_SKILL = `---
name: my-skill
description: When to use this skill
---

`;

/** Mount one per open, keyed by its target. */
export function SkillSheet({
  target,
  controller,
  onClose,
}: {
  target: SkillSheetTarget;
  controller: AgentLibraryController;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { change, isChanging } = controller;
  const [initialContent] = useState(target.mode === "edit" ? target.content : NEW_SKILL);
  const [content, setContent] = useState(initialContent);
  const [saveError, setSaveError] = useState<string | null>(null);
  const create = target.mode === "create";
  const handleSave = useCallback(() => {
    setSaveError(null);
    void change((client) => client.saveLibrarySkill({ content, create })).then(
      onClose,
      (error: unknown) => setSaveError(toErrorMessage(error)),
    );
  }, [change, content, create, onClose]);
  const handleClose = useCallback(() => {
    if (!isChanging) onClose();
  }, [isChanging, onClose]);
  const header = useMemo<SheetHeader>(
    () => ({ title: target.mode === "edit" ? target.name : t("agentLibrary.newSkill") }),
    [t, target],
  );
  const footer = useMemo(
    () => (
      <SheetFooter
        canSave={content.trim().length > 0}
        isSaving={isChanging}
        onCancel={handleClose}
        onSave={handleSave}
        testID="library-skill-save"
      />
    ),
    [content, handleClose, handleSave, isChanging],
  );
  return (
    <AdaptiveModalSheet
      visible
      header={header}
      footer={footer}
      onClose={handleClose}
      desktopMaxWidth={720}
      testID="library-skill-sheet"
    >
      <Field label="SKILL.md" hint={t("agentLibrary.skillHint")} error={saveError}>
        <FormTextInput
          initialValue={initialContent}
          onChangeText={setContent}
          multiline
          monospace
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isChanging}
          style={styles.editor}
          accessibilityLabel="SKILL.md"
          testID="library-skill-content"
        />
      </Field>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  editor: { minHeight: theme.spacing[20] * 4, textAlignVertical: "top" },
}));
