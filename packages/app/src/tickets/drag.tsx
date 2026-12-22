import type { ReactNode } from "react";
import type { Ticket, TicketStatus } from "@getpaseo/protocol/tickets";
import type { TicketMove } from "./board-model";

export interface TicketDragScopeProps {
  tickets: readonly Ticket[];
  onMove: (ticket: Ticket, move: TicketMove) => void;
  /** Draws the card that follows the pointer. */
  renderOverlay: (ticket: Ticket) => ReactNode;
  children: ReactNode;
}

/** Dragging needs a mouse. On native, a card moves through its menu. */
export function TicketDragScope({ children }: TicketDragScopeProps) {
  return children;
}

export function DraggableTicket({
  children,
}: {
  ticketId: number;
  ticket: Ticket;
  children: ReactNode;
}) {
  return children;
}

export function TicketDropColumn({
  children,
}: {
  status: TicketStatus;
  children: (state: { isTarget: boolean }) => ReactNode;
}) {
  return children({ isTarget: false });
}
