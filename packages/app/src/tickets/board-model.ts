import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type Ticket,
  type TicketStatus,
} from "@getpaseo/protocol/tickets";

/** Six columns fit beside the sidebar on a 1920px screen; a narrower one scrolls the board. */
export const TICKET_COLUMN_MIN_WIDTH = 220;

/** Why a card stays where it is. */
export type TicketDropRefusal = "alreadyRunning" | "alreadyQueued";

export type TicketDrop = { move: TicketStatus } | { refusal: TicketDropRefusal };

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

/** What dropping the ticket on a column does, or null when it is already there. */
export function resolveTicketDrop(ticket: Ticket, column: TicketStatus): TicketDrop | null {
  if (ticket.status === column) return null;
  // Without an agent, nothing starts or stops: a person sorts the ticket by hand.
  if (ticket.profileId === null) return { move: column };
  if (column !== "queued" && column !== "in_progress") return { move: column };
  if (ticket.status === "in_progress") return { refusal: "alreadyRunning" };
  if (ticket.status === "queued") return { refusal: "alreadyQueued" };
  // The host starts the ticket when a place is free, so both columns mean the same.
  return { move: "queued" };
}

/** Every status the ticket can go to, each once. Starting comes first. */
export function availableTicketMoves(ticket: Ticket): TicketStatus[] {
  const order: TicketStatus[] = ["queued", "in_progress", "backlog", "blocked", "review", "done"];
  return order.filter((status) => {
    const drop = resolveTicketDrop(ticket, status);
    return drop !== null && "move" in drop && drop.move === status;
  });
}

/** `unassigned` covers work done by hand: no agent runs whatever the status. */
export type TicketRun = "unassigned" | "waiting" | "running" | "stopped";

export function ticketRun(ticket: Ticket): TicketRun {
  if (ticket.profileId === null) return "unassigned";
  if (ticket.status === "in_progress") return "running";
  return ticket.status === "queued" ? "waiting" : "stopped";
}

export function parseTicketLabels(text: string): string[] {
  const labels = text.split(",").map((label) => label.trim());
  return [...new Set(labels.filter((label) => label.length > 0))];
}
