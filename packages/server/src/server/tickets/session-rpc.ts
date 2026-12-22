import type { TicketProject } from "@getpaseo/protocol/tickets";
import type { SessionInboundMessage, SessionOutboundMessage } from "../messages.js";
import type { TicketActor, Tickets } from "./index.js";

const USER: TicketActor = { kind: "user" };

/** One app session's access to tickets. */
export interface TicketSession {
  /** Handles `tickets.*`; returns undefined for every other message. */
  dispatch(message: SessionInboundMessage): Promise<void> | undefined;
  close(): void;
}

export function createTicketSession(options: {
  tickets: Tickets;
  listProjects: () => Promise<TicketProject[]>;
  /** Routes replies to the caller, and `tickets.changed` to the clients that subscribed to it. */
  emit: (message: SessionOutboundMessage) => void;
}): TicketSession {
  const { tickets, listProjects, emit } = options;
  const unsubscribe = tickets.subscribe((change) => {
    emit({ type: "tickets.changed", payload: { ticketId: changedTicket(change) } });
  });

  async function dispatch(message: SessionInboundMessage): Promise<void> {
    switch (message.type) {
      case "tickets.list.request": {
        const projects = await listProjects();
        emit({
          type: "tickets.list.response",
          payload: { requestId: message.requestId, projects, tickets: tickets.list() },
        });
        return;
      }
      case "tickets.get.request":
        emit({
          type: "tickets.get.response",
          payload: { requestId: message.requestId, ...tickets.get(message.ticketId) },
        });
        return;
      case "tickets.create.request": {
        const { type: _type, requestId, ...input } = message;
        const ticket = await tickets.create(input, USER);
        emit({ type: "tickets.create.response", payload: { requestId, ticket } });
        return;
      }
      case "tickets.update.request": {
        const { type: _type, requestId, ticketId, ...input } = message;
        const ticket = await tickets.update(ticketId, input, USER);
        emit({ type: "tickets.update.response", payload: { requestId, ticket } });
        return;
      }
      case "tickets.comment.request": {
        const ticket = await tickets.comment(message.ticketId, { body: message.body }, USER);
        emit({
          type: "tickets.comment.response",
          payload: { requestId: message.requestId, ticket },
        });
        return;
      }
      case "tickets.delete.request":
        await tickets.delete(message.ticketId);
        emit({ type: "tickets.delete.response", payload: { requestId: message.requestId } });
        return;
      case "tickets.set_limit.request":
        tickets.setActiveLimit(message.projectId, message.limit);
        emit({ type: "tickets.set_limit.response", payload: { requestId: message.requestId } });
        return;
    }
  }

  return {
    dispatch: (message) => (message.type.startsWith("tickets.") ? dispatch(message) : undefined),
    close: unsubscribe,
  };
}

function changedTicket(change: Parameters<Parameters<Tickets["subscribe"]>[0]>[0]): number | null {
  switch (change.type) {
    case "ticket":
      return change.ticket.id;
    case "comment":
      return change.comment.ticketId;
    case "deleted":
      return change.ticketId;
    case "limit":
      return null;
  }
}
