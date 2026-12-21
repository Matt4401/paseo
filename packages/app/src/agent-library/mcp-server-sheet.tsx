import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  LibraryMcpServer,
  LibraryMcpTransport,
  SecretUpdates,
} from "@getpaseo/protocol/agent-library";
import { StyleSheet } from "react-native-unistyles";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { toErrorMessage } from "@/utils/error-messages";
import { SecretValues } from "./secret-values";
import { SheetFooter } from "./sheet-footer";
import type { AgentLibraryController } from "./use-agent-library";

type TransportType = LibraryMcpTransport["type"];

interface McpServerDraft {
  name: string;
  type: TransportType;
  command: string;
  /** One argument per line, so none needs shell quoting. */
  args: string;
  url: string;
}

const TRANSPORT_OPTIONS = [
  { value: "stdio" as const, label: "stdio" },
  { value: "http" as const, label: "HTTP" },
  { value: "sse" as const, label: "SSE" },
];

function openDraft(server: LibraryMcpServer | null): McpServerDraft {
  const transport = server?.transport;
  return {
    name: server?.name ?? "",
    type: transport?.type ?? "stdio",
    command: transport?.type === "stdio" ? transport.command : "",
    args: transport?.type === "stdio" ? transport.args.join("\n") : "",
    url: transport && transport.type !== "stdio" ? transport.url : "",
  };
}

function draftTransport(draft: McpServerDraft): LibraryMcpTransport {
  if (draft.type !== "stdio") return { type: draft.type, url: draft.url.trim() };
  const args = draft.args.split("\n").filter((line) => line.length > 0);
  return { type: "stdio", command: draft.command.trim(), args };
}

/** Mount one per open, keyed by the server. */
export function McpServerSheet({
  server,
  controller,
  onClose,
}: {
  server: LibraryMcpServer | null;
  controller: AgentLibraryController;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { change, isChanging } = controller;
  const [initial] = useState(() => openDraft(server));
  const [draft, setDraft] = useState(initial);
  const [values, setValues] = useState<SecretUpdates>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const setName = useCallback((name: string) => setDraft((now) => ({ ...now, name })), []);
  const setType = useCallback((type: TransportType) => setDraft((now) => ({ ...now, type })), []);
  const setCommand = useCallback((command: string) => setDraft((now) => ({ ...now, command })), []);
  const setArgs = useCallback((args: string) => setDraft((now) => ({ ...now, args })), []);
  const setUrl = useCallback((url: string) => setDraft((now) => ({ ...now, url })), []);
  const handleSetValue = useCallback(async (key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    return true;
  }, []);
  const handleRemoveValue = useCallback(
    (key: string) => setValues((current) => ({ ...current, [key]: null })),
    [],
  );
  const valueKeys = useMemo(() => {
    const keys = new Set([...(server?.valueKeys ?? []), ...Object.keys(values)]);
    return [...keys].filter((key) => values[key] !== null).sort();
  }, [server?.valueKeys, values]);
  const handleSave = useCallback(() => {
    setSaveError(null);
    void change((client) =>
      client.saveLibraryMcpServer({
        ...(server ? { id: server.id } : {}),
        name: draft.name.trim(),
        transport: draftTransport(draft),
        values,
      }),
    ).then(onClose, (error: unknown) => setSaveError(toErrorMessage(error)));
  }, [change, draft, onClose, server, values]);
  const handleClose = useCallback(() => {
    if (!isChanging) onClose();
  }, [isChanging, onClose]);
  const isStdio = draft.type === "stdio";
  const target = isStdio ? draft.command : draft.url;
  const canSave = draft.name.trim().length > 0 && target.trim().length > 0;
  const header = useMemo<SheetHeader>(
    () => ({ title: server?.name ?? t("agentLibrary.newMcpServer") }),
    [server?.name, t],
  );
  const footer = useMemo(
    () => (
      <SheetFooter
        canSave={canSave}
        isSaving={isChanging}
        onCancel={handleClose}
        onSave={handleSave}
        testID="library-mcp-save"
      />
    ),
    [canSave, handleClose, handleSave, isChanging],
  );
  return (
    <AdaptiveModalSheet
      visible
      header={header}
      footer={footer}
      onClose={handleClose}
      desktopMaxWidth={560}
      testID="library-mcp-sheet"
    >
      <Field label={t("agentLibrary.name")} error={saveError}>
        <FormTextInput
          initialValue={initial.name}
          onChangeText={setName}
          placeholder="github"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isChanging}
          accessibilityLabel={t("agentLibrary.name")}
          testID="library-mcp-name"
        />
      </Field>
      <SegmentedControl
        options={TRANSPORT_OPTIONS}
        value={draft.type}
        onValueChange={setType}
        style={styles.transport}
        testID="library-mcp-transport"
      />
      {isStdio ? (
        <>
          <Field label={t("agentLibrary.command")}>
            <FormTextInput
              initialValue={draft.command}
              onChangeText={setCommand}
              placeholder="npx"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isChanging}
              monospace
              accessibilityLabel={t("agentLibrary.command")}
              testID="library-mcp-command"
            />
          </Field>
          <Field label={t("agentLibrary.arguments")} hint={t("agentLibrary.argumentsHint")}>
            <FormTextInput
              initialValue={draft.args}
              onChangeText={setArgs}
              multiline
              numberOfLines={3}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isChanging}
              monospace
              style={styles.multiline}
              accessibilityLabel={t("agentLibrary.arguments")}
              testID="library-mcp-args"
            />
          </Field>
        </>
      ) : (
        <Field label="URL">
          <FormTextInput
            initialValue={draft.url}
            onChangeText={setUrl}
            placeholder="https://example.com/mcp"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isChanging}
            monospace
            accessibilityLabel="URL"
            testID="library-mcp-url"
          />
        </Field>
      )}
      <Field
        label={isStdio ? t("agentLibrary.environment") : t("agentLibrary.headers")}
        hint={t("agentLibrary.secretHint")}
      >
        <SecretValues
          keys={valueKeys}
          namePlaceholder={isStdio ? "API_KEY" : "Authorization"}
          disabled={isChanging}
          onSet={handleSetValue}
          onRemove={handleRemoveValue}
          testID="library-mcp-values"
        />
      </Field>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  transport: { alignSelf: "flex-start" },
  multiline: { minHeight: theme.spacing[20], textAlignVertical: "top" },
}));
