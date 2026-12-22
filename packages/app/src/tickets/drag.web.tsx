import { useCallback, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  useDndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { TICKET_STATUSES, type Ticket, type TicketStatus } from "@getpaseo/protocol/tickets";
import { getOverlayRoot } from "@/lib/overlay-root";
import { resolveTicketDrop } from "./board-model";
import type { TicketDragScopeProps } from "./drag";

// A shorter move is a click, which opens the ticket.
const MOUSE_ACTIVATION = { activationConstraint: { distance: 6 } };
const DRAGGABLE_STYLE: CSSProperties = { touchAction: "auto" };
const DRAGGED_STYLE: CSSProperties = { touchAction: "auto", opacity: 0.4 };
// The column inside sets the width limits.
const COLUMN_STYLE: CSSProperties = { display: "flex", minHeight: 0, flex: "1 1 0" };

function toStatus(id: unknown): TicketStatus | null {
  return TICKET_STATUSES.find((status) => status === id) ?? null;
}

export function TicketDragScope({
  tickets,
  onMove,
  renderOverlay,
  children,
}: TicketDragScopeProps) {
  // Mouse only: on a touch screen the same gesture scrolls the board.
  const sensors = useSensors(useSensor(MouseSensor, MOUSE_ACTIVATION));
  const [dragged, setDragged] = useState<Ticket | null>(null);
  const findTicket = useCallback(
    (id: unknown) => tickets.find((ticket) => ticket.id === id) ?? null,
    [tickets],
  );
  const handleStart = useCallback(
    (event: DragStartEvent) => setDragged(findTicket(event.active.id)),
    [findTicket],
  );
  const handleEnd = useCallback(
    (event: DragEndEvent) => {
      setDragged(null);
      const ticket = findTicket(event.active.id);
      const column = toStatus(event.over?.id);
      const move = ticket && column ? resolveTicketDrop(ticket, column) : null;
      if (ticket && move) onMove(ticket, move);
    },
    [findTicket, onMove],
  );
  const handleCancel = useCallback(() => setDragged(null), []);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleStart}
      onDragEnd={handleEnd}
      onDragCancel={handleCancel}
    >
      {children}
      {createPortal(
        <DragOverlay dropAnimation={null}>{dragged ? renderOverlay(dragged) : null}</DragOverlay>,
        getOverlayRoot(),
      )}
    </DndContext>
  );
}

export function DraggableTicket({
  ticketId,
  ticket,
  children,
}: {
  ticketId: number;
  ticket: Ticket;
  children: ReactNode;
}) {
  const data = useMemo(() => ({ ticket }), [ticket]);
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: ticketId, data });
  return (
    <div ref={setNodeRef} style={isDragging ? DRAGGED_STYLE : DRAGGABLE_STYLE} {...listeners}>
      {children}
    </div>
  );
}

export function TicketDropColumn({
  status,
  children,
}: {
  status: TicketStatus;
  children: (state: { isTarget: boolean }) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const { active } = useDndContext();
  const ticket = active?.data.current?.["ticket"] as Ticket | undefined;
  const isTarget = isOver && ticket !== undefined && resolveTicketDrop(ticket, status) !== null;
  return (
    <div ref={setNodeRef} style={COLUMN_STYLE}>
      {children({ isTarget })}
    </div>
  );
}
