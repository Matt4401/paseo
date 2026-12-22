import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type Ticket,
  type TicketStatus,
} from "@getpaseo/protocol/tickets";

/** The statuses a person can set. The others follow from the agent's work. */
export type TicketMove = "backlog" | "queued" | "done";

export interface TicketColumn {
  status: TicketStatus;
  tickets: Ticket[];
}

/** Columns in board order. Finished tickets show the latest first, the others the next to look at. */
export function buildTicketColumns(
  tickets: readonly Ticket[],
  projectId: string | null,
): TicketColumn[] {
  const shown = tickets.filter((ticket) => projectId === null || ticket.projectId === projectId);
  return TICKET_STATUSES.map((status) => ({
    status,
    tickets: shown
      .filter((ticket) => ticket.status === status)
      .sort(status === "done" ? compareLatest : comparePriority),
  }));
}

function compareLatest(a: Ticket, b: Ticket): number {
  return b.updatedAt.localeCompare(a.updatedAt);
}

function comparePriority(a: Ticket, b: Ticket): number {
  const byPriority = TICKET_PRIORITIES.indexOf(a.priority) - TICKET_PRIORITIES.indexOf(b.priority);
  return byPriority || a.id - b.id;
}

export function availableTicketMoves(ticket: Ticket): TicketMove[] {
  const canStart =
    ticket.profileId !== null && ticket.status !== "queued" && ticket.status !== "in_progress";
  const moves: TicketMove[] = [];
  if (canStart) moves.push("queued");
  if (ticket.status !== "backlog") moves.push("backlog");
  if (ticket.status !== "done") moves.push("done");
  return moves;
}

/** What dropping the ticket on a column does, or null when it cannot go there. */
export function resolveTicketDrop(ticket: Ticket, column: TicketStatus): TicketMove | null {
  // A ticket passes through the queue even when a place is free, so both columns start it.
  const target = column === "in_progress" ? "queued" : column;
  return availableTicketMoves(ticket).find((move) => move === target) ?? null;
}

export function parseTicketLabels(text: string): string[] {
  const labels = text.split(",").map((label) => label.trim());
  return [...new Set(labels.filter((label) => label.length > 0))];
}
