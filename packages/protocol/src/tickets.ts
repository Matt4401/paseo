import { z } from "zod";

export const TICKET_STATUSES = [
  "backlog",
  "queued",
  "in_progress",
  "blocked",
  "review",
  "done",
] as const;
export const TicketStatusSchema = z.enum(TICKET_STATUSES);
export type TicketStatus = z.infer<typeof TicketStatusSchema>;

/** Most urgent first: the order waiting tickets start in. */
export const TICKET_PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export const TicketPrioritySchema = z.enum(TICKET_PRIORITIES);
export type TicketPriority = z.infer<typeof TicketPrioritySchema>;

export const TicketSchema = z.object({
  id: z.number().int(),
  projectId: z.string(),
  title: z.string(),
  /** The instruction given to the assigned agent. */
  description: z.string(),
  status: TicketStatusSchema,
  priority: TicketPrioritySchema,
  labels: z.array(z.string()),
  /** The agent profile the ticket is assigned to. */
  profileId: z.string().nullable(),
  /** The agent working on the ticket, once it has started. */
  agentId: z.string().nullable(),
  workspaceId: z.string().nullable(),
  branch: z.string().nullable(),
  /** When work last began: by the agent, or by hand on a ticket without one. */
  startedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Ticket = z.infer<typeof TicketSchema>;

export const TicketCommentAuthorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user") }),
  z.object({ kind: z.literal("agent"), agentId: z.string(), name: z.string() }),
  /** Paseo itself, for example to report that an agent failed. */
  z.object({ kind: z.literal("system") }),
]);
export type TicketCommentAuthor = z.infer<typeof TicketCommentAuthorSchema>;

export const TicketCommentSchema = z.object({
  id: z.number().int(),
  ticketId: z.number().int(),
  author: TicketCommentAuthorSchema,
  body: z.string(),
  createdAt: z.string(),
});
export type TicketComment = z.infer<typeof TicketCommentSchema>;

export const DEFAULT_ACTIVE_TICKET_LIMIT = 3;
export const MAX_ACTIVE_TICKET_LIMIT = 20;

/** A project as the ticket board shows it. */
export const TicketProjectSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  /** How many of its tickets may be in progress at once. */
  activeLimit: z.number().int(),
  /** False when its tickets share one folder, so they run one at a time whatever the limit. */
  supportsWorktrees: z.boolean(),
});
export type TicketProject = z.infer<typeof TicketProjectSchema>;
