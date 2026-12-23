---
title: Tickets
description: Track work you delegate to agents. Assign a ticket to an agent profile, follow its status, and reply to resume the work.
nav: Tickets
order: 14.5
category: Features
---

# Tickets

A ticket is a task you give to an agent. It keeps the instruction, the agent, the status and the conversation in one place, so you can see what is running and what waits for you.

## Create a ticket {#create}

Open **Tickets** in the sidebar and select **New ticket**, or ask an agent.

[Enable Paseo tools](/docs/orchestration#get-started) and create at least one [agent profile](/docs/agent-profiles). Then ask the agent you chat with, for example from your phone:

> Create a ticket to fix the login timeout and give it to the Backend profile.

Assigning the ticket starts a new agent from the profile in its own [worktree](/docs/worktrees). Without an agent, the ticket stays in the backlog.

## Follow the work {#status}

| Status      | Meaning                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| Backlog     | Not assigned.                                                             |
| Queued      | Assigned, and waiting for a free place.                                   |
| In progress | The agent works.                                                          |
| Blocked     | The agent has a question, waits for a permission, failed, or was stopped. |
| Review      | The agent finished. Check its work.                                       |
| Done        | You accepted the work.                                                    |

The **Tickets** board shows a column per status, for one project or for all of them. Select a card to read its thread, reply, or open the agent's chat. Drag a card with a mouse, or use its menu, to start it, send it back to the backlog, or mark it done.

You can also ask your agent "where are my tickets?". It is not notified when a ticket changes.

When it stops, the agent comments on the ticket. If it does not, Paseo posts its last message and moves the ticket to Review.

## Reply {#reply}

Reply on the card, or tell your agent what to answer. The ticket's agent resumes in the same worktree with your reply. You can also answer in the ticket agent's own chat.

## Finish {#finish}

Mark the ticket done on the board, or ask your agent to. This does not merge the branch: use the usual [git and pull request actions](/docs/workspaces) in the ticket's workspace. The worktree stays until you archive it.

## Limits {#limits}

Three tickets run at once per project. The others wait, and start by priority. Choose a project on the board to change its limit. A project without git has no worktrees, so it runs one ticket at a time.

An agent that works on a ticket can create tickets in the backlog. It cannot assign them, close tickets, or reply on another ticket.
