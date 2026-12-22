import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import type { AgentProfile } from "@getpaseo/protocol/messages";
import {
  TICKET_PRIORITIES,
  type Ticket,
  type TicketPriority,
  type TicketProject,
} from "@getpaseo/protocol/tickets";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { SheetFooter } from "@/agent-library/sheet-footer";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectField } from "@/components/ui/select-field";
import { toErrorMessage } from "@/utils/error-messages";
import { parseTicketLabels } from "./board-model";
import type { TicketBoardController } from "./use-ticket-board";

interface TicketDraft {
  title: string;
  description: string;
  projectId: string;
  priority: TicketPriority;
  labels: string;
  /** Empty when nobody is assigned. */
  profileId: string;
}

function openDraft(ticket: Ticket | null, projectId: string): TicketDraft {
  return {
    title: ticket?.title ?? "",
    description: ticket?.description ?? "",
    projectId: ticket?.projectId ?? projectId,
    priority: ticket?.priority ?? "normal",
    labels: ticket?.labels.join(", ") ?? "",
    profileId: ticket?.profileId ?? "",
  };
}

/** Creates or edits a ticket. Mount one per open, keyed by the ticket. */
export function TicketFormSheet({
  ticket,
  defaultProjectId,
  projects,
  profiles,
  controller,
  onClose,
}: {
  ticket: Ticket | null;
  defaultProjectId: string;
  projects: readonly TicketProject[];
  profiles: readonly AgentProfile[];
  controller: TicketBoardController;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { change, isChanging } = controller;
  const [initial] = useState(() => openDraft(ticket, defaultProjectId));
  const [draft, setDraft] = useState(initial);
  const [saveError, setSaveError] = useState<string | null>(null);
  const patch = useCallback(
    (values: Partial<TicketDraft>) => setDraft((current) => ({ ...current, ...values })),
    [],
  );
  const setTitle = useCallback((title: string) => patch({ title }), [patch]);
  const setDescription = useCallback((description: string) => patch({ description }), [patch]);
  const setLabels = useCallback((labels: string) => patch({ labels }), [patch]);
  const setPriority = useCallback((priority: TicketPriority) => patch({ priority }), [patch]);
  const setProject = useCallback((projectId: string) => patch({ projectId }), [patch]);
  const setProfile = useCallback((profileId: string) => patch({ profileId }), [patch]);

  const projectOptions = useMemo(
    () => projects.map(({ projectId, name }) => ({ id: projectId, value: projectId, label: name })),
    [projects],
  );
  const profileOptions = useMemo(
    () => [
      { id: "none", value: "", label: t("tickets.unassigned") },
      ...profiles.map(({ id, name, notes }) => ({
        id,
        value: id,
        label: name,
        ...(notes ? { description: notes } : {}),
        testID: `ticket-profile-${id}`,
      })),
    ],
    [profiles, t],
  );
  const priorityOptions = useMemo(
    () => TICKET_PRIORITIES.map((value) => ({ value, label: t(`tickets.priorities.${value}`) })),
    [t],
  );
  const selectedProject = projectOptions.find((option) => option.value === draft.projectId) ?? null;
  const selectedProfile = profileOptions.find((option) => option.value === draft.profileId) ?? null;

  const handleSave = useCallback(() => {
    setSaveError(null);
    const values = {
      title: draft.title.trim(),
      description: draft.description.trim(),
      priority: draft.priority,
      labels: parseTicketLabels(draft.labels),
    };
    const profileId = draft.profileId || null;
    void change((client) =>
      ticket
        ? client.updateTicket(ticket.id, {
            ...values,
            // Sent only when it changed: assigning again would start the ticket again.
            ...(profileId === ticket.profileId ? {} : { profileId }),
          })
        : client.createTicket({
            ...values,
            projectId: draft.projectId,
            ...(profileId ? { profileId } : {}),
          }),
    ).then(onClose, (error: unknown) => setSaveError(toErrorMessage(error)));
  }, [change, draft, onClose, ticket]);
  const handleClose = useCallback(() => {
    if (!isChanging) onClose();
  }, [isChanging, onClose]);

  const canSave = Boolean(draft.title.trim() && draft.description.trim() && draft.projectId);
  const header = useMemo<SheetHeader>(
    () => ({ title: ticket ? t("tickets.editTitle", { id: ticket.id }) : t("tickets.new") }),
    [t, ticket],
  );
  const footer = useMemo(
    () => (
      <SheetFooter
        canSave={canSave}
        isSaving={isChanging}
        onCancel={handleClose}
        onSave={handleSave}
        testID="ticket-save"
      />
    ),
    [canSave, handleClose, handleSave, isChanging],
  );
  const assignHint = profiles.length > 0 ? t("tickets.assignHint") : t("tickets.noProfiles");
  return (
    <AdaptiveModalSheet
      visible
      header={header}
      footer={footer}
      onClose={handleClose}
      desktopMaxWidth={560}
      testID="ticket-form-sheet"
    >
      <Field label={t("tickets.titleLabel")} error={saveError}>
        <FormTextInput
          initialValue={initial.title}
          onChangeText={setTitle}
          editable={!isChanging}
          accessibilityLabel={t("tickets.titleLabel")}
          testID="ticket-title"
        />
      </Field>
      <Field label={t("tickets.descriptionLabel")} hint={t("tickets.descriptionHint")}>
        <FormTextInput
          initialValue={initial.description}
          onChangeText={setDescription}
          multiline
          numberOfLines={6}
          editable={!isChanging}
          style={styles.description}
          accessibilityLabel={t("tickets.descriptionLabel")}
          testID="ticket-description"
        />
      </Field>
      {ticket ? null : (
        <SelectField
          label={t("tickets.project")}
          value={draft.projectId}
          selectedDisplay={selectedProject}
          options={projectOptions}
          onChange={setProject}
          placeholder={t("tickets.project")}
          emptyText={t("tickets.noProjects")}
          searchable={projectOptions.length > 6}
          disabled={isChanging}
          triggerTestID="ticket-project"
        />
      )}
      <SelectField
        label={t("tickets.assignee")}
        hint={assignHint}
        value={draft.profileId}
        selectedDisplay={selectedProfile}
        options={profileOptions}
        onChange={setProfile}
        placeholder={t("tickets.unassigned")}
        emptyText={t("tickets.noProfiles")}
        disabled={isChanging}
        triggerTestID="ticket-assignee"
      />
      <Field label={t("tickets.priority")}>
        <SegmentedControl
          options={priorityOptions}
          value={draft.priority}
          onValueChange={setPriority}
          style={styles.priority}
          testID="ticket-priority"
        />
      </Field>
      <Field label={t("tickets.labels")} hint={t("tickets.labelsHint")}>
        <FormTextInput
          initialValue={initial.labels}
          onChangeText={setLabels}
          autoCapitalize="none"
          editable={!isChanging}
          accessibilityLabel={t("tickets.labels")}
          testID="ticket-labels"
        />
      </Field>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  description: { minHeight: theme.spacing[20] * 1.5, textAlignVertical: "top" },
  priority: { alignSelf: "flex-start" },
}));
