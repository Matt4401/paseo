import {
  MAX_ACTIVE_TICKET_LIMIT,
  TicketCommentSchema,
  TicketPrioritySchema,
  TicketSchema,
  TicketStatusSchema,
} from "@getpaseo/protocol/tickets";
import { z } from "zod";
import type { BuiltInToolName } from "../agent/tools/tool-metadata.js";
import {
  PaseoToolInputError,
  type PaseoToolConfig,
  type PaseoToolResult,
} from "../agent/tools/types.js";
import {
  TicketNotFoundError,
  TicketRequestError,
  type TicketActor,
  type Tickets,
} from "./index.js";

export interface RegisterTicketToolsOptions {
  registerTool: (
    name: BuiltInToolName,
    config: PaseoToolConfig,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Tool inputs are validated by the catalog before execution.
    handler: (input: any) => Promise<PaseoToolResult>,
  ) => void;
  tickets: Tickets | undefined;
  callerAgentId?: string;
  resolveCallerProjectId: () => Promise<string | null>;
  resolveCallerName: () => string;
}

const TicketIdSchema = z.number().int().positive().describe("Ticket number, without the #.");
const ProjectIdSchema = z
  .string()
  .min(1)
  .optional()
  .describe("Project id. Defaults to the project you work in.");
const ProfileSchema = z.string().min(1);
const TicketResultSchema = { ticket: TicketSchema };

function result(content: Record<string, unknown>): PaseoToolResult {
  return { content: [], structuredContent: content };
}

/** The model can correct these errors, so it gets their message. */
async function asToolErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TicketRequestError || error instanceof TicketNotFoundError) {
      throw new PaseoToolInputError(error.message);
    }
    throw error;
  }
}

export function registerTicketTools(options: RegisterTicketToolsOptions): void {
  const { registerTool, tickets, callerAgentId } = options;
  if (!tickets) return;

  function actor(): TicketActor {
    if (!callerAgentId) return { kind: "user" };
    return { kind: "agent", agentId: callerAgentId, name: options.resolveCallerName() };
  }

  async function requireProjectId(projectId: string | undefined): Promise<string> {
    const resolved = projectId ?? (await options.resolveCallerProjectId());
    if (!resolved) {
      throw new PaseoToolInputError("You do not work in a project. Pass a projectId.");
    }
    return resolved;
  }

  registerTool(
    "create_ticket",
    {
      title: "Create ticket",
      description:
        "Create a ticket on a project's board. The user follows delegated work through tickets. " +
        "Setting `profile` assigns the ticket and starts that agent at once in its own worktree; " +
        "leave it out to keep the ticket in the backlog. The agent sees only the title, the " +
        "description and the comments, so write everything it needs, including how to check the " +
        "result. When the user named no agent, pick one with list_profiles. Ask the user first " +
        "only if the goal or the choice of agent is unclear. You are not notified when the work " +
        "ends: call get_ticket when the user asks.",
      inputSchema: {
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().min(1).describe("The full instruction for the agent."),
        projectId: ProjectIdSchema,
        priority: TicketPrioritySchema.optional().describe(
          "Order in which waiting tickets start. Defaults to normal.",
        ),
        labels: z.array(z.string().trim().min(1)).max(20).optional(),
        profile: ProfileSchema.optional().describe(
          "Agent profile id from list_profiles. Assigns the ticket and starts the work.",
        ),
      },
      outputSchema: TicketResultSchema,
    },
    async ({ title, description, projectId, priority, labels, profile }) => {
      const resolvedProjectId = await requireProjectId(projectId);
      const ticket = await asToolErrors(() =>
        tickets.create(
          {
            projectId: resolvedProjectId,
            title,
            description,
            ...(priority ? { priority } : {}),
            ...(labels ? { labels } : {}),
            ...(profile ? { profileId: profile } : {}),
          },
          actor(),
        ),
      );
      return result({ ticket });
    },
  );

  registerTool(
    "list_tickets",
    {
      title: "List tickets",
      description:
        "List a project's tickets, newest first. Statuses: backlog, queued (waits for a free " +
        "place), in_progress, blocked (needs an answer), review (waits for the user), done.",
      inputSchema: {
        projectId: ProjectIdSchema,
        allProjects: z.boolean().optional().describe("List the tickets of every project."),
        status: z.array(TicketStatusSchema).min(1).optional(),
        label: z.string().optional(),
        profile: ProfileSchema.optional().describe("Agent profile id."),
      },
      outputSchema: { tickets: z.array(TicketSchema) },
    },
    async ({ projectId, allProjects, status, label, profile }) => {
      const scope = allProjects ? {} : { projectId: await requireProjectId(projectId) };
      return result({
        tickets: tickets.list({
          ...scope,
          ...(status ? { statuses: status } : {}),
          ...(label !== undefined ? { label } : {}),
          ...(profile ? { profileId: profile } : {}),
        }),
      });
    },
  );

  registerTool(
    "get_ticket",
    {
      title: "Read ticket",
      description: "Read a ticket with its comments, oldest first.",
      inputSchema: { ticketId: TicketIdSchema },
      outputSchema: { ticket: TicketSchema, comments: z.array(TicketCommentSchema) },
    },
    async ({ ticketId }) => {
      const { ticket, comments } = await asToolErrors(async () => tickets.get(ticketId));
      return result({ ticket, comments });
    },
  );

  registerTool(
    "update_ticket",
    {
      title: "Update ticket",
      description:
        "Change a ticket. Setting `profile` assigns it and starts the work; another profile " +
        "replaces the current agent and keeps the worktree. Set status to done only when the " +
        "user asks for it: the user decides whether the work is accepted. Closing a ticket does " +
        "not merge its branch.",
      inputSchema: {
        ticketId: TicketIdSchema,
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().min(1).optional(),
        priority: TicketPrioritySchema.optional(),
        labels: z.array(z.string().trim().min(1)).max(20).optional(),
        profile: ProfileSchema.nullable()
          .optional()
          .describe("Agent profile id, or null to stop the work and return to the backlog."),
        status: z
          .enum(["backlog", "queued", "done"])
          .optional()
          .describe("queued starts the assigned agent. The other statuses follow its work."),
      },
      outputSchema: TicketResultSchema,
    },
    async ({ ticketId, title, description, priority, labels, profile, status }) => {
      const ticket = await asToolErrors(() =>
        tickets.update(
          ticketId,
          {
            ...(title !== undefined ? { title } : {}),
            ...(description !== undefined ? { description } : {}),
            ...(priority !== undefined ? { priority } : {}),
            ...(labels !== undefined ? { labels } : {}),
            ...(profile !== undefined ? { profileId: profile } : {}),
            ...(status !== undefined ? { status } : {}),
          },
          actor(),
        ),
      );
      return result({ ticket });
    },
  );

  registerTool(
    "comment_ticket",
    {
      title: "Comment on ticket",
      description:
        "Comment on a ticket. A comment on an assigned ticket is given to its agent and resumes " +
        "it when it is blocked, in review or done. If you work on the ticket yourself, comment " +
        "when you stop and set `outcome`.",
      inputSchema: {
        ticketId: TicketIdSchema,
        body: z.string().trim().min(1),
        outcome: z
          .enum(["review", "blocked"])
          .optional()
          .describe(
            "Only for the agent working on the ticket. review: the work is done. blocked: you need an answer.",
          ),
      },
      outputSchema: TicketResultSchema,
    },
    async ({ ticketId, body, outcome }) => {
      const ticket = await asToolErrors(() =>
        tickets.comment(ticketId, { body, ...(outcome ? { outcome } : {}) }, actor()),
      );
      return result({ ticket });
    },
  );

  registerTool(
    "set_ticket_limit",
    {
      title: "Set ticket limit",
      description:
        "Set how many tickets of a project may be in progress at once. Change it only when the user asks. Projects without git always run one at a time.",
      inputSchema: {
        projectId: ProjectIdSchema,
        limit: z.number().int().min(1).max(MAX_ACTIVE_TICKET_LIMIT),
      },
      outputSchema: { projectId: z.string(), limit: z.number() },
    },
    async ({ projectId, limit }) => {
      const resolvedProjectId = await requireProjectId(projectId);
      await asToolErrors(async () => {
        if (callerAgentId && (await tickets.ticketOf(callerAgentId)) !== null) {
          throw new TicketRequestError("An agent working on a ticket cannot change the limit.");
        }
        tickets.setActiveLimit(resolvedProjectId, limit);
      });
      return result({ projectId: resolvedProjectId, limit });
    },
  );
}
