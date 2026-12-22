import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import type { Ticket, TicketComment } from "@getpaseo/protocol/tickets";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { mutedIconColorMapping } from "@/components/ui/icon-color";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { settingsStyles } from "@/styles/settings";
import { toErrorMessage } from "@/utils/error-messages";
import { formatTimeAgo } from "@/utils/time";
import { ticketRun } from "./board-model";
import { useTicketThread, type TicketBoardController } from "./use-ticket-board";

const ThemedSpinner = withUnistyles(LoadingSpinner);

/** The answers, notes and events of a ticket. A reply resumes the assigned agent. */
export function TicketThread({
  serverId,
  ticket,
  controller,
}: {
  serverId: string;
  ticket: Ticket;
  controller: TicketBoardController;
}) {
  const { t } = useTranslation();
  const thread = useTicketThread(serverId, ticket.id);
  const comments = thread.data?.comments;
  const isRunning = ticketRun(ticket) === "running";
  return (
    <View style={styles.thread} testID="ticket-thread">
      <Text style={styles.heading}>{t("tickets.answers")}</Text>
      {comments?.length === 0 && !isRunning ? (
        <Text style={styles.muted}>{t("tickets.noAnswer")}</Text>
      ) : null}
      {comments?.map((comment) => (
        <Comment key={comment.id} comment={comment} serverId={serverId} />
      ))}
      {isRunning ? (
        <Text style={styles.muted} testID="ticket-working">
          {t("tickets.working")}
        </Text>
      ) : null}
      {thread.isLoading ? <ThemedSpinner uniProps={mutedIconColorMapping} /> : null}
      {thread.error ? (
        <Text style={settingsStyles.rowError}>{toErrorMessage(thread.error)}</Text>
      ) : null}
      <ReplyForm ticket={ticket} controller={controller} />
    </View>
  );
}

function Comment({ comment, serverId }: { comment: TicketComment; serverId: string }) {
  const { t } = useTranslation();
  const { author } = comment;
  const names = { user: t("tickets.you"), system: "Paseo" };
  const name = author.kind === "agent" ? author.name : names[author.kind];
  return (
    <View
      style={author.kind === "agent" ? styles.answer : styles.comment}
      testID={`ticket-comment-${comment.id}`}
    >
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
  thread: { gap: theme.spacing[3] },
  heading: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  muted: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize.sm },
  comment: {
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[4],
  },
  answer: {
    gap: theme.spacing[1],
    padding: theme.spacing[4],
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface1,
  },
  commentHeader: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  author: { color: theme.colors.foreground, fontSize: theme.fontSize.sm },
  reply: { gap: theme.spacing[2] },
  replyInput: { minHeight: theme.spacing[20], textAlignVertical: "top" },
  send: { alignSelf: "flex-end" },
}));
