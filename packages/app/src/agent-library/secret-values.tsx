import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SettingsCard, SettingsRow } from "@/components/settings";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";

/**
 * Names of stored values with a form to set one. The host never sends a value back, so replacing
 * one means typing it again under the same name.
 */
export function SecretValues({
  keys,
  namePlaceholder,
  disabled,
  onSet,
  onRemove,
  testID,
}: {
  keys: readonly string[];
  namePlaceholder: string;
  disabled: boolean;
  /** Resolves to whether the value was accepted, which clears the form. */
  onSet: (key: string, value: string) => Promise<boolean>;
  onRemove: (key: string) => void;
  testID: string;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  // The inputs are uncontrolled, so clearing them means mounting new ones.
  const [formKey, setFormKey] = useState(0);
  const handleSet = useCallback(() => {
    void onSet(name.trim(), value).then((accepted) => {
      if (!accepted) return undefined;
      setName("");
      setValue("");
      setFormKey((current) => current + 1);
      return undefined;
    });
  }, [name, onSet, value]);

  return (
    <View style={styles.container} testID={testID}>
      {keys.length > 0 ? (
        <SettingsCard>
          {keys.map((key) => (
            <SecretRow key={key} name={key} disabled={disabled} onRemove={onRemove} />
          ))}
        </SettingsCard>
      ) : null}
      <View key={formKey} style={styles.form}>
        <FormTextInput
          initialValue=""
          onChangeText={setName}
          placeholder={namePlaceholder}
          accessibilityLabel={namePlaceholder}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!disabled}
          monospace
          testID={`${testID}-name`}
        />
        <FormTextInput
          initialValue=""
          onChangeText={setValue}
          placeholder={t("agentLibrary.valuePlaceholder")}
          accessibilityLabel={t("agentLibrary.valuePlaceholder")}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!disabled}
          secureTextEntry
          testID={`${testID}-value`}
        />
        <Button
          variant="outline"
          size="sm"
          onPress={handleSet}
          disabled={disabled || !name.trim() || !value}
          style={styles.setButton}
          testID={`${testID}-set`}
        >
          {t("agentLibrary.setValue")}
        </Button>
      </View>
    </View>
  );
}

function SecretRow({
  name,
  disabled,
  onRemove,
}: {
  name: string;
  disabled: boolean;
  onRemove: (key: string) => void;
}) {
  const { t } = useTranslation();
  const handleRemove = useCallback(() => onRemove(name), [name, onRemove]);
  return (
    <SettingsRow label={name} hint={t("agentLibrary.valueStored")}>
      <Button
        variant="outline"
        size="sm"
        onPress={handleRemove}
        disabled={disabled}
        accessibilityLabel={t("agentLibrary.removeNamed", { name })}
      >
        {t("agentLibrary.remove")}
      </Button>
    </SettingsRow>
  );
}

const styles = StyleSheet.create((theme) => ({
  container: { gap: theme.spacing[3] },
  form: { gap: theme.spacing[2] },
  setButton: { alignSelf: "flex-start" },
}));
