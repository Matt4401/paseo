# Tickets

A ticket is work given to an agent profile. The daemon owns tickets; agents reach them through MCP tools. User-facing behavior is in [the public guide](../public-docs/tickets.md).

## Ownership

- `packages/server/src/server/tickets/index.ts` decides every status change. Nothing else writes a status.
- `runner.ts` is the port to the rest of the daemon. `daemon-runner.ts` implements it with agents, worktrees and message delivery; the tests implement it in memory.
- `tools.ts` registers the MCP tools, and `session-rpc.ts` answers the app.
- `packages/app/src/tickets/` is the board. `board-model.ts` holds what a person may do with a card; the daemon still decides.

## Status rules

- An agent's `outcome` is stored when it comments and applied when its turn ends. Applying it at once would let the rest of the same turn look like resumed work.
- A blocked or reviewed ticket returns to In progress whenever its agent works. This is how an answer typed in the agent's own chat, or a granted permission, reaches the board.
- Agent events are ignored while a ticket is launching, and the agent's state is read once the launch is over. A new agent is briefly idle before its first turn, which would otherwise read as finished.
- A person can put a ticket in any status. Queued and In progress start an assigned ticket; every other status stops its agent. The agent's events are ignored while it stops, or its last ones would read as resumed work.
- Without a profile, a person sorts the ticket by hand: Queued waits for someone to be assigned, and In progress takes no place, survives a restart, and its comments are notes. An agent cannot queue such a ticket, because it would expect work to start. An agent the ticket was taken from no longer moves it.
- Only agents' work In progress counts toward the limit. A granted permission can therefore put a project over its limit for a while.

## Who may do what

Agents started for a ticket carry the reserved label `paseo.ticket-id`. The rules for a ticket's agent also apply to agents it creates, through their parent labels. A detached agent has no parent, so the rules do not reach it: they keep agents from starting chains of work by accident and are not a security boundary.

## Board

`/tickets` is the board, and `/tickets/[serverId]/[ticketId]` a ticket's page. The page shows the agent's work with `AgentEmbed` and no composer: a reply typed there would be missing from the thread. `/tickets/[serverId]/agents` and `/skills` show the same pages as the host settings, with a way back to the board.

The app subscribes to `tickets.changed` and reads the board again. The event carries only a ticket number: tickets are few, and a full read cannot drift from the host.

In a browser and on desktop, cards are dragged with a mouse, or on a touch screen after a short hold, because a swipe scrolls the board. The native apps have no drag. Every move is also in the card's menu. Dropping an assigned card on In progress puts it in the queue, since the limit decides when it starts. A drop that changes nothing says why in a toast. The MCP tool `update_ticket` sets only Backlog, Queued and Done: an agent must not claim a review or a question on behalf of the ticket's agent.

## Restart

Queued tickets start again after message delivery and restart recovery. A ticket In progress keeps that status if its agent was resumed; otherwise it is Blocked with a comment. Tickets close before agents at shutdown, so closing an agent is not recorded as an interruption.
