import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { router } from "expo-router";
import type { Ticket } from "@getpaseo/protocol/tickets";
import { useToast } from "@/contexts/toast-context";
import { confirmDialog } from "@/utils/confirm-dialog";
import { toErrorMessage } from "@/utils/error-messages";
import { buildTicketRoute } from "@/utils/host-routes";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { resolveTicketDrop } from "./board-model";
import type { TicketActions } from "./ticket-menu";
import type { TicketBoardController } from "./use-ticket-board";

/** What people do with a ticket, from its card or from its page. Failures show as a toast. */
export function useTicketActions(input: {
  serverId: string;
  change: TicketBoardController["change"];
  onEdit: (ticket: Ticket) => void;
  onDeleted?: () => void;
}): TicketActions {
  const { t } = useTranslation();
  const toast = useToast();
  const { serverId, change, onEdit, onDeleted } = input;
  return useMemo(() => {
    const report = (cause: unknown) => toast.error(toErrorMessage(cause));
    const move: TicketActions["onMove"] = (ticket, status) =>
      void change((client) => client.updateTicket(ticket.id, { status })).catch(report);
    return {
      onOpen: (ticket) => router.push(buildTicketRoute(serverId, ticket.id)),
      onEdit,
      onMove: move,
      onDrop: (ticket, column) => {
        const drop = resolveTicketDrop(ticket, column);
        if (!drop) return;
        if ("move" in drop) move(ticket, drop.move);
        else toast.show(t(`tickets.refusals.${drop.refusal}`));
      },
      onAssign: (ticket, profileId) =>
        void change((client) => client.updateTicket(ticket.id, { profileId })).catch(report),
      onOpenAgent: ({ agentId, workspaceId }) => {
        if (agentId) navigateToAgent({ serverId, agentId, workspaceId, pin: true });
      },
      onDelete: async (ticket) => {
        const confirmed = await confirmDialog({
          title: t("tickets.deleteTitle", { id: ticket.id }),
          message: t("tickets.deleteMessage"),
          confirmLabel: t("tickets.delete"),
          cancelLabel: t("common.actions.cancel"),
          destructive: true,
        });
        if (!confirmed) return;
        await change((client) => client.deleteTicket(ticket.id)).then(onDeleted, report);
      },
    };
  }, [change, onDeleted, onEdit, serverId, t, toast]);
}
