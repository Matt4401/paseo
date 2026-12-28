import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { Ticket, TicketStatus } from "@getpaseo/protocol/tickets";
import { Draggable, DropZone, type DragPayload, type DropContext } from "@/dnd";
import { resolveTicketDrop, TICKET_COLUMN_MIN_WIDTH } from "./board-model";
import type { TicketDragScopeProps } from "./drag";

type TicketPayload = Extract<DragPayload, { kind: "ticket" }>;

const ACCEPTS_TICKETS = ["ticket"] as const;

interface TicketDrag {
  findTicket: (ticketId: number) => Ticket | null;
  onDrop: TicketDragScopeProps["onDrop"];
  renderPreview: (payload: TicketPayload) => ReactNode;
}

const TicketDragContext = createContext<TicketDrag | null>(null);

function useTicketDrag(): TicketDrag {
  const drag = useContext(TicketDragContext);
  if (!drag) throw new Error("Ticket cards and columns need a TicketDragScope above them");
  return drag;
}

export function TicketDragScope({
  tickets,
  onDrop,
  renderOverlay,
  children,
}: TicketDragScopeProps) {
  const findTicket = useCallback(
    (ticketId: number) => tickets.find((ticket) => ticket.id === ticketId) ?? null,
    [tickets],
  );
  const renderPreview = useCallback(
    ({ ticketId }: TicketPayload) => {
      const ticket = findTicket(ticketId);
      return ticket ? <View style={styles.preview}>{renderOverlay(ticket)}</View> : null;
    },
    [findTicket, renderOverlay],
  );
  const drag = useMemo(
    () => ({ findTicket, onDrop, renderPreview }),
    [findTicket, onDrop, renderPreview],
  );
  return <TicketDragContext.Provider value={drag}>{children}</TicketDragContext.Provider>;
}

export function DraggableTicket({
  ticketId,
  children,
}: {
  ticketId: number;
  ticket: Ticket;
  children: ReactNode;
}) {
  const { renderPreview } = useTicketDrag();
  const payload = useMemo<TicketPayload>(() => ({ kind: "ticket", ticketId }), [ticketId]);
  return (
    <Draggable id={`ticket-${ticketId}`} payload={payload} renderPreview={renderPreview}>
      {({ isDragging }) => <View style={isDragging && styles.dragged}>{children}</View>}
    </Draggable>
  );
}

export function TicketDropColumn({
  status,
  children,
}: {
  status: TicketStatus;
  children: (state: { isTarget: boolean }) => ReactNode;
}) {
  const { findTicket, onDrop } = useTicketDrag();
  // Every column takes the drop, so that a refused one can say why. Only a move is highlighted.
  const [wouldMove, setWouldMove] = useState(false);
  const handleEnter = useCallback(
    ({ payload }: DropContext<TicketPayload>) => {
      const ticket = findTicket(payload.ticketId);
      const drop = ticket && resolveTicketDrop(ticket, status);
      setWouldMove(drop !== null && "move" in drop);
    },
    [findTicket, status],
  );
  const handleDrop = useCallback(
    ({ payload }: DropContext<TicketPayload>) => {
      const ticket = findTicket(payload.ticketId);
      if (ticket) onDrop(ticket, status);
    },
    [findTicket, onDrop, status],
  );
  return (
    <DropZone
      id={`ticket-column-${status}`}
      accepts={ACCEPTS_TICKETS}
      onEnter={handleEnter}
      onDrop={handleDrop}
      style={styles.column}
    >
      {({ isOver }) => children({ isTarget: isOver && wouldMove })}
    </DropZone>
  );
}

const styles = StyleSheet.create({
  // The column inside sets the maximum width.
  column: {
    flexDirection: "row",
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: TICKET_COLUMN_MIN_WIDTH,
    minHeight: 0,
  },
  dragged: { opacity: 0.4 },
  preview: { width: TICKET_COLUMN_MIN_WIDTH },
});
