import type {
  Ticket,
  TicketComment,
  TicketCommentAuthor,
  TicketPriority,
  TicketStatus,
} from "@getpaseo/protocol/tickets";
import type { DaemonDatabase, SchemaModule } from "../../database/index.js";

const SCHEMA_V1 = `
CREATE TABLE tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  labels TEXT NOT NULL,
  profile_id TEXT,
  agent_id TEXT,
  workspace_id TEXT,
  branch TEXT,
  outcome TEXT,
  queued_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX tickets_project_idx ON tickets (project_id, status);
CREATE INDEX tickets_agent_idx ON tickets (agent_id);

CREATE TABLE ticket_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  author TEXT NOT NULL,
  body TEXT NOT NULL,
  delivered INTEGER NOT NULL CHECK (delivered IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX ticket_comments_ticket_idx ON ticket_comments (ticket_id, id);

CREATE TABLE ticket_projects (
  project_id TEXT PRIMARY KEY,
  active_limit INTEGER NOT NULL
);
`;

// Tickets already in progress began, at the latest, when they last changed.
const SCHEMA_V2 = `
ALTER TABLE tickets ADD COLUMN started_at TEXT;
UPDATE tickets SET started_at = updated_at WHERE status = 'in_progress';
`;

export const ticketsSchema: SchemaModule = {
  name: "tickets",
  migrations: [{ up: (sql) => sql.exec(SCHEMA_V1) }, { up: (sql) => sql.exec(SCHEMA_V2) }],
};

/** What the ticket's agent said about its work. Applied when its turn ends. */
export type TicketOutcome = "review" | "blocked";

export interface StoredTicket extends Ticket {
  outcome: TicketOutcome | null;
  queuedAt: string | null;
}

export interface TicketFilter {
  projectId?: string;
  statuses?: readonly TicketStatus[];
  label?: string;
  profileId?: string;
}

export type NewTicket = Pick<
  Ticket,
  "projectId" | "title" | "description" | "priority" | "labels" | "createdAt"
>;

export type TicketPatch = Partial<
  Omit<StoredTicket, "id" | "projectId" | "createdAt" | "updatedAt">
>;

export interface NewTicketComment {
  ticketId: number;
  author: TicketCommentAuthor;
  body: string;
  /** False until the ticket's agent has been given the comment. */
  delivered: boolean;
  createdAt: string;
}

export interface TicketStore {
  list(filter?: TicketFilter): StoredTicket[];
  get(id: number): StoredTicket | null;
  findByAgent(agentId: string): StoredTicket | null;
  insert(ticket: NewTicket): StoredTicket;
  update(id: number, patch: TicketPatch, updatedAt: string): StoredTicket;
  delete(id: number): void;
  comments(ticketId: number): TicketComment[];
  undeliveredComments(ticketId: number): TicketComment[];
  addComment(comment: NewTicketComment): TicketComment;
  markDelivered(commentIds: readonly number[]): void;
  activeLimit(projectId: string): number | null;
  setActiveLimit(projectId: string, limit: number): void;
}

interface TicketRow {
  id: number;
  project_id: string;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  labels: string;
  profile_id: string | null;
  agent_id: string | null;
  workspace_id: string | null;
  branch: string | null;
  outcome: TicketOutcome | null;
  queued_at: string | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
}

interface CommentRow {
  id: number;
  ticket_id: number;
  author: string;
  body: string;
  created_at: string;
}

function toTicket(row: TicketRow): StoredTicket {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    labels: JSON.parse(row.labels) as string[],
    profileId: row.profile_id,
    agentId: row.agent_id,
    workspaceId: row.workspace_id,
    branch: row.branch,
    outcome: row.outcome,
    queuedAt: row.queued_at,
    startedAt: row.started_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toComment(row: CommentRow): TicketComment {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    author: JSON.parse(row.author) as TicketCommentAuthor,
    body: row.body,
    createdAt: row.created_at,
  };
}

function matches(ticket: StoredTicket, filter: TicketFilter): boolean {
  return (
    (filter.projectId === undefined || ticket.projectId === filter.projectId) &&
    (filter.statuses === undefined || filter.statuses.includes(ticket.status)) &&
    (filter.label === undefined || ticket.labels.includes(filter.label)) &&
    (filter.profileId === undefined || ticket.profileId === filter.profileId)
  );
}

export function createTicketStore(database: DaemonDatabase): TicketStore {
  function get(id: number): StoredTicket | null {
    const row = database.read((sql) =>
      sql.get<TicketRow>("SELECT * FROM tickets WHERE id = ?", id),
    );
    return row ? toTicket(row) : null;
  }

  function require(id: number): StoredTicket {
    const ticket = get(id);
    if (!ticket) throw new Error(`Ticket ${id} disappeared from the store`);
    return ticket;
  }

  return {
    get,
    list: (filter = {}) => {
      const rows = database.read((sql) =>
        sql.all<TicketRow>("SELECT * FROM tickets ORDER BY id DESC"),
      );
      return rows.map(toTicket).filter((ticket) => matches(ticket, filter));
    },
    findByAgent: (agentId) => {
      const row = database.read((sql) =>
        sql.get<TicketRow>("SELECT * FROM tickets WHERE agent_id = ?", agentId),
      );
      return row ? toTicket(row) : null;
    },
    insert: (ticket) =>
      database.write((sql) => {
        const row = sql.get<{ id: number }>(
          `INSERT INTO tickets
             (project_id, title, description, status, priority, labels, created_at, updated_at)
           VALUES (?, ?, ?, 'backlog', ?, ?, ?, ?) RETURNING id`,
          ticket.projectId,
          ticket.title,
          ticket.description,
          ticket.priority,
          JSON.stringify(ticket.labels),
          ticket.createdAt,
          ticket.createdAt,
        );
        if (!row) throw new Error("Ticket insert returned no id");
        return require(row.id);
      }),
    update: (id, patch, updatedAt) =>
      database.write((sql) => {
        const next = { ...require(id), ...patch };
        sql.run(
          `UPDATE tickets SET title = ?, description = ?, status = ?, priority = ?, labels = ?,
             profile_id = ?, agent_id = ?, workspace_id = ?, branch = ?, outcome = ?,
             queued_at = ?, started_at = ?, updated_at = ? WHERE id = ?`,
          next.title,
          next.description,
          next.status,
          next.priority,
          JSON.stringify(next.labels),
          next.profileId,
          next.agentId,
          next.workspaceId,
          next.branch,
          next.outcome,
          next.queuedAt,
          next.startedAt ?? null,
          updatedAt,
          id,
        );
        return require(id);
      }),
    delete: (id) =>
      database.write((sql) => {
        sql.run("DELETE FROM ticket_comments WHERE ticket_id = ?", id);
        sql.run("DELETE FROM tickets WHERE id = ?", id);
      }),
    comments: (ticketId) =>
      database
        .read((sql) =>
          sql.all<CommentRow>(
            "SELECT * FROM ticket_comments WHERE ticket_id = ? ORDER BY id",
            ticketId,
          ),
        )
        .map(toComment),
    undeliveredComments: (ticketId) =>
      database
        .read((sql) =>
          sql.all<CommentRow>(
            "SELECT * FROM ticket_comments WHERE ticket_id = ? AND delivered = 0 ORDER BY id",
            ticketId,
          ),
        )
        .map(toComment),
    addComment: (comment) =>
      database.write((sql) => {
        const row = sql.get<CommentRow>(
          `INSERT INTO ticket_comments (ticket_id, author, body, delivered, created_at)
           VALUES (?, ?, ?, ?, ?) RETURNING *`,
          comment.ticketId,
          JSON.stringify(comment.author),
          comment.body,
          comment.delivered ? 1 : 0,
          comment.createdAt,
        );
        if (!row) throw new Error("Ticket comment insert returned no row");
        return toComment(row);
      }),
    markDelivered: (commentIds) =>
      database.write((sql) => {
        for (const id of commentIds) {
          sql.run("UPDATE ticket_comments SET delivered = 1 WHERE id = ?", id);
        }
      }),
    activeLimit: (projectId) =>
      database.read((sql) =>
        sql.get<{ active_limit: number }>(
          "SELECT active_limit FROM ticket_projects WHERE project_id = ?",
          projectId,
        ),
      )?.active_limit ?? null,
    setActiveLimit: (projectId, limit) =>
      database.write((sql) => {
        sql.run(
          `INSERT INTO ticket_projects (project_id, active_limit) VALUES (?, ?)
           ON CONFLICT (project_id) DO UPDATE SET active_limit = excluded.active_limit`,
          projectId,
          limit,
        );
      }),
  };
}
