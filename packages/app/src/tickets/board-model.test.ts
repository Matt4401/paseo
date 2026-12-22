import type { Ticket } from "@getpaseo/protocol/tickets";
import { describe, expect, test } from "vitest";
import {
  availableTicketMoves,
  buildTicketColumns,
  parseTicketLabels,
  resolveTicketDrop,
  type TicketColumn,
} from "./board-model";

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 1,
    projectId: "project-1",
    title: "Fix login",
    description: "",
    status: "backlog",
    priority: "normal",
    labels: [],
    profileId: "dev",
    agentId: null,
    workspaceId: null,
    branch: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function ticketIds(column: TicketColumn | undefined): number[] | undefined {
  return column?.tickets.map((entry) => entry.id);
}

describe("columns", () => {
  test("orders open tickets by priority and finished ones by date", () => {
    const columns = buildTicketColumns(
      [
        ticket({ id: 1, priority: "low" }),
        ticket({ id: 2, priority: "urgent" }),
        ticket({ id: 3, status: "done", updatedAt: "2026-01-01T00:00:00.000Z" }),
        ticket({ id: 4, status: "done", updatedAt: "2026-02-01T00:00:00.000Z" }),
      ],
      null,
    );
    const ids = Object.fromEntries(columns.map((column) => [column.status, ticketIds(column)]));
    expect(ids).toEqual({
      backlog: [2, 1],
      queued: [],
      in_progress: [],
      blocked: [],
      review: [],
      done: [4, 3],
    });
  });

  test("shows one project when one is chosen", () => {
    const tickets = [ticket({ id: 1 }), ticket({ id: 2, projectId: "project-2" })];
    expect(ticketIds(buildTicketColumns(tickets, "project-2")[0])).toEqual([2]);
  });
});

describe("moves", () => {
  test.each([
    [{ status: "backlog" } as const, ["queued", "done"]],
    [{ status: "backlog", profileId: null } as const, ["done"]],
    [{ status: "in_progress" } as const, ["backlog", "done"]],
    [{ status: "review" } as const, ["queued", "backlog", "done"]],
    [{ status: "done" } as const, ["queued", "backlog"]],
  ])("%o can go to %o", (overrides, moves) => {
    expect(availableTicketMoves(ticket(overrides))).toEqual(moves);
  });

  test("dropping on In progress starts the ticket; the agent's columns take nothing", () => {
    expect(resolveTicketDrop(ticket(), "in_progress")).toBe("queued");
    expect(resolveTicketDrop(ticket({ profileId: null }), "in_progress")).toBeNull();
    expect(resolveTicketDrop(ticket(), "review")).toBeNull();
    expect(resolveTicketDrop(ticket(), "backlog")).toBeNull();
  });
});

test("labels are split on commas, without blanks or repeats", () => {
  expect(parseTicketLabels(" bug, ui,,bug ")).toEqual(["bug", "ui"]);
});
