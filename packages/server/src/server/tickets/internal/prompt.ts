import type { Ticket, TicketComment, TicketCommentAuthor } from "@getpaseo/protocol/tickets";

function authorName(author: TicketCommentAuthor): string {
  switch (author.kind) {
    case "user":
      return "User";
    case "agent":
      return author.name;
    case "system":
      return "Paseo";
  }
}

function formatComments(comments: readonly TicketComment[]): string {
  return comments.map((comment) => `${authorName(comment.author)}:\n${comment.body}`).join("\n\n");
}

function closingInstructions(ticketId: number): string {
  return [
    `When you stop working, call the Paseo tool comment_ticket with ticketId ${ticketId}:`,
    '- outcome "review": the work is done. Say what you changed and how to check it.',
    '- outcome "blocked": you cannot continue. Ask your question or say what is missing.',
    "Do not merge your branch. Someone reviews the ticket first.",
  ].join("\n");
}

/** The first prompt of an agent that takes a ticket, including one that takes over from another. */
export function formatTicketPrompt(ticket: Ticket, comments: readonly TicketComment[]): string {
  const parts = [`You are assigned ticket #${ticket.id}: ${ticket.title}`];
  if (ticket.description) parts.push(ticket.description);
  if (comments.length > 0) parts.push(`Comments so far:\n\n${formatComments(comments)}`);
  parts.push(closingInstructions(ticket.id));
  return parts.join("\n\n");
}

/** The prompt that resumes a ticket's agent with the replies it has not seen. */
export function formatReplyPrompt(ticket: Ticket, comments: readonly TicketComment[]): string {
  return [
    `New reply on your ticket #${ticket.id}:`,
    formatComments(comments),
    closingInstructions(ticket.id),
  ].join("\n\n");
}
