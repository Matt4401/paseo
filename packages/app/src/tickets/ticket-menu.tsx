import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { Ticket, TicketStatus } from "@getpaseo/protocol/tickets";
import { SettingsRowMenu } from "@/components/settings";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { availableTicketMoves } from "./board-model";

export interface TicketActions {
  onOpen: (ticket: Ticket) => void;
  onEdit: (ticket: Ticket) => void;
  onMove: (ticket: Ticket, move: TicketStatus) => void;
  /** Moves the card, or says why it stays. */
  onDrop: (ticket: Ticket, column: TicketStatus) => void;
  /** Null takes the ticket back from its agent. */
  onAssign: (ticket: Ticket, profileId: string | null) => void;
  onOpenAgent: (ticket: Ticket) => void;
  onDelete: (ticket: Ticket) => Promise<void>;
}

/** Everything a card can do, for people who do not drag. */
export function TicketMenu({ ticket, actions }: { ticket: Ticket; actions: TicketActions }) {
  const { t } = useTranslation();
  const handleEdit = useCallback(() => actions.onEdit(ticket), [actions, ticket]);
  const handleOpenAgent = useCallback(() => actions.onOpenAgent(ticket), [actions, ticket]);
  const handleDelete = useCallback(() => void actions.onDelete(ticket), [actions, ticket]);
  return (
    <SettingsRowMenu
      label={t("tickets.actions", { id: ticket.id })}
      testID={`ticket-menu-${ticket.id}`}
    >
      {availableTicketMoves(ticket).map((move) => (
        <MoveItem key={move} ticket={ticket} move={move} onMove={actions.onMove} />
      ))}
      <DropdownMenuSeparator />
      {ticket.agentId ? (
        <DropdownMenuItem onSelect={handleOpenAgent}>{t("tickets.openAgent")}</DropdownMenuItem>
      ) : null}
      <DropdownMenuItem onSelect={handleEdit} testID={`ticket-edit-${ticket.id}`}>
        {t("tickets.edit")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={handleDelete} destructive>
        {t("tickets.delete")}
      </DropdownMenuItem>
    </SettingsRowMenu>
  );
}

function MoveItem({
  ticket,
  move,
  onMove,
}: {
  ticket: Ticket;
  move: TicketStatus;
  onMove: TicketActions["onMove"];
}) {
  const { t } = useTranslation();
  // Queuing starts the agent, so without one it is only a place on the board.
  const label = move === "queued" && ticket.profileId === null ? "queue" : move;
  const handleSelect = useCallback(() => onMove(ticket, move), [move, onMove, ticket]);
  return (
    <DropdownMenuItem onSelect={handleSelect} testID={`ticket-move-${ticket.id}-${move}`}>
      {t(`tickets.moves.${label}`)}
    </DropdownMenuItem>
  );
}
