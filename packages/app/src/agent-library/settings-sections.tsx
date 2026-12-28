import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ImportableSkill,
  LibraryMcpServer,
  LibrarySkill,
} from "@getpaseo/protocol/agent-library";
import {
  SettingsAddRow,
  SettingsCard,
  SettingsRow,
  SettingsRowMenu,
  SettingsSection,
} from "@/components/settings";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useToast } from "@/contexts/toast-context";
import { confirmDialog } from "@/utils/confirm-dialog";
import { toErrorMessage } from "@/utils/error-messages";
import { ImportSkillsSheet } from "./import-sheet";
import { McpServerSheet } from "./mcp-server-sheet";
import { SkillSheet, type SkillSheetTarget } from "./skill-sheet";
import { useAgentLibrary } from "./use-agent-library";

type OpenSheet =
  | { kind: "skill"; target: SkillSheetTarget }
  | { kind: "import"; importable: ImportableSkill[] }
  | { kind: "mcp"; server: LibraryMcpServer | null };

/** The host's own skills and MCP servers, which agent profiles pick from. */
export function AgentLibrarySections({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const controller = useAgentLibrary(serverId);
  const { client, connected, supported, library, error, change } = controller;
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const report = useCallback((cause: unknown) => toast.error(toErrorMessage(cause)), [toast]);

  const createSkill = useCallback(
    () => setSheet({ kind: "skill", target: { mode: "create" } }),
    [],
  );
  const editSkill = useCallback(
    (name: string) => {
      void client
        ?.readLibrarySkill(name)
        .then(
          (content) => setSheet({ kind: "skill", target: { mode: "edit", name, content } }),
          report,
        );
    },
    [client, report],
  );
  const openImport = useCallback(() => {
    void client
      ?.listImportableSkills()
      .then((importable) => setSheet({ kind: "import", importable }), report);
  }, [client, report]);
  const addServer = useCallback(() => setSheet({ kind: "mcp", server: null }), []);
  const editServer = useCallback(
    (server: LibraryMcpServer) => setSheet({ kind: "mcp", server }),
    [],
  );
  const confirmDelete = useCallback(
    (name: string) =>
      confirmDialog({
        title: t("agentLibrary.deleteTitle", { name }),
        message: t("agentLibrary.deleteMessage"),
        confirmLabel: t("agentLibrary.delete"),
        cancelLabel: t("common.actions.cancel"),
        destructive: true,
      }),
    [t],
  );
  const deleteSkill = useCallback(
    async (name: string) => {
      if (!(await confirmDelete(name))) return;
      await change((host) => host.deleteLibrarySkill(name)).catch(report);
    },
    [change, confirmDelete, report],
  );
  const deleteServer = useCallback(
    async (server: LibraryMcpServer) => {
      if (!(await confirmDelete(server.name))) return;
      await change((host) => host.deleteLibraryMcpServer(server.id)).catch(report);
    },
    [change, confirmDelete, report],
  );

  // What was read before the host went away stays on screen; the page around it says it is offline.
  if (!library && !connected) return null;
  if (!library || (connected && !supported)) {
    const failure = error ? toErrorMessage(error) : null;
    const hint = supported ? failure : t("agentLibrary.unsupported");
    if (!hint) return null;
    return (
      <SettingsSection title={t("agentLibrary.title")}>
        <SettingsCard>
          <SettingsRow hint={hint} />
        </SettingsCard>
      </SettingsSection>
    );
  }

  return (
    <>
      <SettingsSection title={t("agentLibrary.skillsSection")}>
        <SettingsCard testID="library-skills-card">
          {library.skills.map((skill) => (
            <SkillRow
              key={skill.name}
              skill={skill}
              disabled={!connected}
              onEdit={editSkill}
              onDelete={deleteSkill}
            />
          ))}
          <SettingsAddRow
            label={t("agentLibrary.newSkill")}
            onPress={createSkill}
            disabled={!connected}
            testID="library-new-skill"
          />
          <SettingsAddRow
            label={t("agentLibrary.importSkills")}
            onPress={openImport}
            disabled={!connected}
            testID="library-import-skills"
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("agentLibrary.mcpSection")}>
        <SettingsCard testID="library-mcp-card">
          {library.mcpServers.map((server) => (
            <McpServerRow
              key={server.id}
              server={server}
              disabled={!connected}
              onEdit={editServer}
              onDelete={deleteServer}
            />
          ))}
          <SettingsAddRow
            label={t("agentLibrary.newMcpServer")}
            onPress={addServer}
            disabled={!connected}
            testID="library-new-mcp"
          />
        </SettingsCard>
      </SettingsSection>
      {sheet?.kind === "skill" ? (
        <SkillSheet target={sheet.target} controller={controller} onClose={closeSheet} />
      ) : null}
      {sheet?.kind === "import" ? (
        <ImportSkillsSheet
          importable={sheet.importable}
          controller={controller}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.kind === "mcp" ? (
        <McpServerSheet server={sheet.server} controller={controller} onClose={closeSheet} />
      ) : null}
    </>
  );
}

function SkillRow({
  skill,
  disabled,
  onEdit,
  onDelete,
}: {
  skill: LibrarySkill;
  disabled: boolean;
  onEdit: (name: string) => void;
  onDelete: (name: string) => Promise<void>;
}) {
  const handleEdit = useCallback(() => onEdit(skill.name), [onEdit, skill.name]);
  const handleDelete = useCallback(() => void onDelete(skill.name), [onDelete, skill.name]);
  return (
    <SettingsRow label={skill.name} hint={skill.description}>
      <EntryMenu
        name={skill.name}
        disabled={disabled}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </SettingsRow>
  );
}

function McpServerRow({
  server,
  disabled,
  onEdit,
  onDelete,
}: {
  server: LibraryMcpServer;
  disabled: boolean;
  onEdit: (server: LibraryMcpServer) => void;
  onDelete: (server: LibraryMcpServer) => Promise<void>;
}) {
  const { transport } = server;
  const handleEdit = useCallback(() => onEdit(server), [onEdit, server]);
  const handleDelete = useCallback(() => void onDelete(server), [onDelete, server]);
  const hint =
    transport.type === "stdio" ? [transport.command, ...transport.args].join(" ") : transport.url;
  return (
    <SettingsRow label={server.name} hint={hint}>
      <EntryMenu
        name={server.name}
        disabled={disabled}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </SettingsRow>
  );
}

function EntryMenu({
  name,
  disabled,
  onEdit,
  onDelete,
}: {
  name: string;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <SettingsRowMenu
      label={t("agentLibrary.actions", { name })}
      disabled={disabled}
      testID={`library-menu-${name}`}
    >
      <DropdownMenuItem onSelect={onEdit}>{t("agentLibrary.edit")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={onDelete} destructive>
        {t("agentLibrary.delete")}
      </DropdownMenuItem>
    </SettingsRowMenu>
  );
}
