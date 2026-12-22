import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { Ticket, TicketComment, TicketStatus } from "@getpaseo/protocol/tickets";
import { AdaptiveModalSheet, type SheetHeader } from "@/components/adaptive-modal-sheet";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { StatusBadge, type StatusBadgeVariant } from "@/components/ui/status-badge";
import { settingsStyles } from "@/styles/settings";
import { toErrorMessage } from "@/utils/error-messages";
import { formatTimeAgo } from "@/utils/time";
import type { TicketActions } from "./ticket-menu";
import { useTicketThread, type TicketBoardController } from "./use-ticket-board";

const ThemedSpinner = withUnistyles(LoadingSpinner);

const STATUS_VARIANTS: Record<TicketStatus, StatusBadgeVariant> = {
  backlog: "muted",
  queued: "muted",
  in_progress: "muted",
  blocked: "error",
  review: "warning",
  done: "success",
};

/** A ticket with its thread. A reply resumes the assigned agent. */
export function TicketThreadSheet({
  serverId,
  ticket,
  assignee,
  controller,
  actions,
  onClose,
}: {
  serverId: string;
  ticket: Ticket;
  assignee: string | null;
  controller: TicketBoardController;
  actions: TicketActions;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const thread = useTicketThread(serverId, ticket.id);
  const handleOpenAgent = useCallback(() => actions.onOpenAgent(ticket), [actions, ticket]);
  const handleEdit = useCallback(() => actions.onEdit(ticket), [actions, ticket]);
  const handleDone = useCallback(() => actions.onMove(ticket, "done"), [actions, ticket]);
  const header = useMemo<SheetHeader>(
    () => ({ title: `#${ticket.id} ${ticket.title}` }),
    [ticket.id, ticket.title],
  );
  const comments = thread.data?.comments;
  return (
    <AdaptiveModalSheet
      visible
      header={header}
      onClose={onClose}
      desktopMaxWidth={720}
      testID="ticket-thread-sheet"
    >
      <View style={styles.meta}>
        <StatusBadge
          label={t(`tickets.statuses.${ticket.status}`)}
          variant={STATUS_VARIANTS[ticket.status]}
          testID="ticket-thread-status"
        />
        <Text style={styles.muted}>{assignee ?? t("tickets.unassigned")}</Text>
        {ticket.branch ? <Text style={styles.branch}>{ticket.branch}</Text> : null}
      </View>
      <View style={styles.actions}>
        {ticket.agentId ? (
          <Button variant="outline" size="sm" onPress={handleOpenAgent} testID="ticket-open-agent">
            {t("tickets.openAgent")}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" onPress={handleEdit}>
          {t("tickets.edit")}
        </Button>
        {ticket.status === "done" ? null : (
          <Button variant="outline" size="sm" onPress={handleDone} testID="ticket-done">
            {t("tickets.moves.done")}
          </Button>
        )}
      </View>
      <MarkdownRenderer text={ticket.description} serverId={serverId} />
      {comments?.map((comment) => (
        <Comment key={comment.id} comment={comment} serverId={serverId} />
      ))}
      {thread.isLoading ? <ThemedSpinner uniProps={mutedIconColorMapping} /> : null}
      {thread.error ? (
        <Text style={settingsStyles.rowError}>{toErrorMessage(thread.error)}</Text>
      ) : null}
      <ReplyForm ticket={ticket} controller={controller} />
    </AdaptiveModalSheet>
  );
}

function Comment({ comment, serverId }: { comment: TicketComment; serverId: string }) {
  const { t } = useTranslation();
  const { author } = comment;
  const names = { user: t("tickets.you"), system: "Paseo" };
  const name = author.kind === "agent" ? author.name : names[author.kind];
  return (
    <View style={styles.comment} testID={`ticket-comment-${comment.id}`}>
      <View style={styles.commentHeader}>
        <Text style={styles.author}>{name}</Text>
        <Text style={styles.muted}>{formatTimeAgo(new Date(comment.createdAt))}</Text>
      </View>
      <MarkdownRenderer text={comment.body} serverId={serverId} muted={author.kind === "system"} />
    </View>
  );
}

function ReplyForm({ ticket, controller }: { ticket: Ticket; controller: TicketBoardController }) {
  const { t } = useTranslation();
  const { change, isChanging } = controller;
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The input is uncontrolled, so clearing it means mounting a new one.
  const [formKey, setFormKey] = useState(0);
  const handleSend = useCallback(() => {
    setError(null);
    void change((client) => client.commentTicket(ticket.id, body)).then(
      () => {
        setBody("");
        setFormKey((current) => current + 1);
        return undefined;
      },
      (cause: unknown) => setError(toErrorMessage(cause)),
    );
  }, [body, change, ticket.id]);
  const resumesAgent = ticket.profileId !== null && ticket.status !== "backlog";
  return (
    <View style={styles.reply}>
      <Field
        label={t("tickets.reply")}
        hint={resumesAgent ? t("tickets.replyHint") : t("tickets.noteHint")}
        error={error}
      >
        <FormTextInput
          key={formKey}
          initialValue=""
          onChangeText={setBody}
          multiline
          numberOfLines={3}
          editable={!isChanging}
          style={styles.replyInput}
          accessibilityLabel={t("tickets.reply")}
          testID="ticket-reply"
        />
      </Field>
      <Button
        variant="default"
        onPress={handleSend}
        disabled={!body.trim()}
        loading={isChanging}
        style={styles.send}
        testID="ticket-reply-send"
      >
        {t("tickets.send")}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  meta: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  muted: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  branch: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.mono,
  },
  comment: {
    gap: theme.spacing[1],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  commentHeader: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  author: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  reply: { gap: theme.spacing[2] },
  replyInput: { minHeight: theme.spacing[20], textAlignVertical: "top" },
  send: { alignSelf: "flex-end" },
}));
