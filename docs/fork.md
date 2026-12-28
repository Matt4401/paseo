# This fork

This repository is `Matt4401/paseo`, a personal fork of [`getpaseo/paseo`](https://github.com/getpaseo/paseo). It adds a way to delegate work to specialized agents and follow it as tickets. Everything not listed here comes from upstream.

The other docs were written upstream. Where they say "Paseo", the maintainer, `main` or a release, they mean the upstream project. When one of them conflicts with this page, this page wins.

## What the fork adds

| Feature            | What it does                                                                                                              | Where the code is                                                                                            | Docs                                                            | PR                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Agent library      | The host stores skills and MCP servers. An agent profile picks from them, and has its own environment variables.          | `packages/server/src/server/agent-library/`, `packages/app/src/agent-library/`                               | [data-model.md](data-model.md#agent-library)                    | [#6](https://github.com/Matt4401/paseo/pull/6)                                                     |
| Launch by profile  | `create_agent` takes a `profile`, which brings its skills, MCP servers and environment.                                   | `packages/server/src/server/agent/create-agent/profile.ts`                                                   | [MCP reference](../public-docs/reference/mcp.md#create_agent)   | [#6](https://github.com/Matt4401/paseo/pull/6)                                                     |
| Tickets            | A ticket is work given to an agent profile. Assigning it starts an agent in its own worktree, within a limit per project. | `packages/server/src/server/tickets/`                                                                        | [tickets.md](tickets.md)                                        | [#10](https://github.com/Matt4401/paseo/pull/10)                                                   |
| Tickets board      | A kanban board at `/tickets`, a page per ticket, and the Agents and Skills pages beside it.                               | `packages/app/src/tickets/`, `packages/app/src/screens/ticket*-screen*.tsx`, `packages/app/src/app/tickets/` | [tickets.md](tickets.md#board)                                  | [#13](https://github.com/Matt4401/paseo/pull/13), [#14](https://github.com/Matt4401/paseo/pull/14) |
| Library tools      | When the user asks, an agent creates, changes and deletes skills and agent profiles.                                      | `packages/server/src/server/agent-library/tools.ts`                                                          | [Agent profiles](../public-docs/agent-profiles.md#ask-an-agent) | [#15](https://github.com/Matt4401/paseo/pull/15)                                                   |
| Contributor skills | Claude Code skills for commits, issues, pull requests, conflicts, stacks and planning.                                    | `.claude/skills/`                                                                                            | Each `SKILL.md`                                                 | On `main`                                                                                          |

For the exact difference with upstream, compare with the commit the fork last took from it:

```bash
git fetch upstream
git log --oneline --no-merges upstream/main..HEAD
git diff --stat $(git merge-base upstream/main HEAD) HEAD
```

A pull request that adds, removes or moves a fork feature updates this table.

## Decisions to respect

- **Features go in the core.** Upstream keeps a lean core and sends specialized workflows to plugins. The fork does not: its features need the daemon's agent launch, database and protocol.
- **The official apps must keep working with this daemon.** On the phone, the fork is used from the official Paseo app, which has none of its screens. Follow [protocol-compatibility.md](protocol-compatibility.md) as upstream does.
- **Every ticket and library action needs an MCP tool.** From the phone, the user works only through a chat with an agent. A feature that exists only as a screen is missing there. Adding MCP servers and setting secret values are the exceptions, because a chat would keep the values and a stdio server runs any command.
- **The user decides.** Agents create profiles and skills, and close tickets, only when asked. An agent that works on a ticket cannot assign tickets or change the library.

## Working in the fork

- **Never publish to upstream.** Push to `origin` (`Matt4401/paseo`). `upstream` is for fetching. Do not open issues or pull requests on `getpaseo/paseo`.
- **Pass `-R Matt4401/paseo` to every `gh` command.** Without it, `gh` can target `getpaseo/paseo`, because it is the parent repository.
- **Do not run the release skills or publish packages.** `release-beta`, `release-stable` and `store-screenshots` ship the official product.
- **`paseo.sh` documents upstream.** Pages for the fork's features exist only in `public-docs/`, so links to them on `paseo.sh` do not open.
- **An official Paseo can run on the same machine**, on port `6767` with `~/.paseo`. The fork's dev daemon uses port `6768` and `.dev/paseo-home`. Do not stop the first or read its data.
- **Give test daemons a temporary `HOME`.** At startup, a daemon rewrites the `paseo*` skills it finds in `~/.claude/skills`.

## Taking changes from upstream

Merge `upstream/main` into a branch and open a pull request to `main`. Conflicts are most likely where the fork adds entries to an upstream list:

- `packages/protocol/src/messages.ts` and `paseo-tool-presentation/catalog.ts`
- `packages/server/src/server/bootstrap.ts`, `agent/tools/tool-metadata.ts` and `agent/tools/paseo-tools.ts`
- `packages/app/src/navigation/root-stack.tsx`, `navigation/route-location/` and the sidebar footer, whose tests count its actions
- `CLAUDE.md` and this page's neighbors in `docs/`

Keep both sides in these files. Fork code also breaks without a conflict when upstream removes a module it imports: CI's type check and `npm run lint` find these. Port the code to the replacement instead of restoring the old module. Then run `npm run build:client`, because stale declarations look like type errors. If upstream ships its own version of a fork feature, stop and ask the user which one to keep.
