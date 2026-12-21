import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";

export function SheetFooter({
  canSave,
  isSaving,
  onCancel,
  onSave,
  testID,
}: {
  canSave: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onSave: () => void;
  testID: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.footer}>
      <Button style={styles.button} variant="secondary" onPress={onCancel} disabled={isSaving}>
        {t("common.actions.cancel")}
      </Button>
      <Button
        style={styles.button}
        variant="default"
        onPress={onSave}
        disabled={!canSave}
        loading={isSaving}
        testID={testID}
      >
        {t("agentLibrary.save")}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  footer: { flex: 1, flexDirection: "row", gap: theme.spacing[3] },
  button: { flex: 1 },
}));
