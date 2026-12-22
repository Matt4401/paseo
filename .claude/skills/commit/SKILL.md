---
name: commit
description: Commits changes in this repo as many small, clear, ordered Conventional Commits, each one step a reviewer can read alone. Use before starting any change that will take more than one commit, for every commit, and for requests like "commit this", "split this commit", "the commits are too big" or "clean up the history". Also used by open-pr before a pull request.
---

# Commit

A reviewer reads the branch commit by commit. Each commit is one step they can understand, check and revert alone. A commit with thousands of lines hides its steps, even when all of it serves one feature.

## Limits

Count added plus deleted lines, tests included. Leave out lockfiles, generated files (`*.gen.ts`), pure moves and translations.

| Lines in a commit | What to do                                                            |
| ----------------- | --------------------------------------------------------------------- |
| up to 200         | The target.                                                           |
| 200 to 400        | Look for a split. Keep it whole only if the parts mean nothing alone. |
| over 400          | Split it. If it cannot be split, the body says why in one sentence.   |

"It is one feature" is not a reason: a feature is a series of commits. Do not split to reach a number either. Two commits that only make sense together are one commit.

Over 1500 lines on a branch, propose a stack of pull requests to the user, each with its own small commits.

## 1. Plan the series before the code

Write the list of commits first, one line each, in the order they will land. Then write the code for the first one, check it, commit it, and go on. **Commit as you go.** Sorting thousands of finished lines at the end is what produces one large commit.

If the plan turns out wrong, change the rest of the list and continue.

## 2. Where to cut

Cut between layers, then between behaviors inside a layer. For a feature that crosses the repo, the usual order is:

1. Preparation: a rename, a move or an extraction that changes no behavior.
2. `packages/protocol`: schemas and the feature flag.
3. Storage: the table or file, and its store.
4. The service, one behavior per commit, starting with the smallest version that works.
5. Wiring: `bootstrap.ts`, the session RPC, permissions.
6. MCP tools, by group.
7. `packages/client`: the methods.
8. App logic without React, such as a board model.
9. Translations.
10. Components, then the screen, then the route and its entry points.
11. End-to-end test, then docs.

Rules that hold for every cut:

- **Tests go with the code they test**, in the same commit.
- **A commit uses only what earlier commits add.** Code that nothing calls yet is fine when the next commits call it.
- **Keep apart** what a reviewer judges apart: refactoring and behavior, formatting and logic, a fix found on the way and the feature.
- **"And" in the subject** usually means two commits.

### Example

The tickets feature landed as one commit of 2,489 lines, `feat(server): run delegated work as tickets`. It should have been:

```text
feat(protocol): describe tickets and their comments
feat(server): store tickets in the daemon database
feat(server): create, edit and list tickets
feat(server): start an assigned ticket in its own worktree
feat(server): queue tickets beyond the project limit
feat(server): move a ticket when its agent stops
feat(server): resume the agent when someone replies
feat(server): recover tickets after a restart
feat(server): let agents work with tickets through MCP
docs: explain how tickets run
```

## 3. Stage one step

Several agent sessions can share one checkout. Run `git branch --show-current` before you switch branches or commit. If the branch or the changed files are not yours, another session is at work: leave its checkout alone and use your own with `git worktree add <directory> <branch>`.

Look at `git status` and `git diff` first. Leave out secrets, build output, and files another person or session is changing, and say so in the report.

- Whole files: `git add -- <paths>`. Never `git add -A` or `git add .`.
- Part of a file: write the wanted hunks to a patch in a temporary directory and run `git apply --cached <patch>`. `git add -p` is interactive and does not work here.
- Then read `git diff --cached --stat` and `git diff --cached`. The index holds this step and nothing else.

## 4. Write the message

```text
<type>(<scope>): <subject>

<why, wrapped at 72 columns>
```

- **type**: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `style`, `revert`.
- **scope**: the package, such as `server`, `app`, `protocol`, `client`, `cli` or `desktop`. Leave it out for a change to the whole repo.
- **subject**: imperative, lowercase, no period, 72 characters at most with the type. It says what changes for the reader: `queue tickets beyond the project limit`, not `update tickets service`.
- **body**: the reason, or a consequence the diff does not show. Leave it out when the subject says it all.
- No attribution lines.

## 5. Checks

The pre-commit hook checks format, lint and the types of the whole repo. The type check takes several GB of memory, so running it for each commit of a series can freeze a small machine. For a series:

1. Run the type check once on the finished code, and fix what it reports.
2. Commit the series with `LEFTHOOK_EXCLUDE=typecheck`. Format and lint still run on every commit.
3. Say in the report that only the last commit was type-checked.

Run the tests of each step before you commit it. Never use `--no-verify`.

## 6. Review the series

`<base>` is the branch the pull request targets. In a stack that is the parent branch, not `main`.

```bash
git log --no-merges --reverse --shortstat --format='%n%h %s' <base>..HEAD -- . ':!package-lock.json' ':!*.gen.ts'
```

Read it as a reviewer would. Every commit is within the limits or explains itself, and the subjects alone tell the story in order. If not, split before you push.

## 7. Split a commit that exists

Not pushed yet: do it without asking. Already pushed: ask the user first, because it rewrites the branch and every branch stacked on it. Never rewrite `main` or someone else's commits.

```bash
git status --short              # must be empty
old=$(git rev-parse HEAD)       # to come back to
git reset <first-bad-commit>~1  # keeps the files, drops the commits
```

The new files are untracked again. Commit everything from there as a new series, following steps 2 to 4. Then:

```bash
git diff --stat "$old" HEAD     # must be empty: same code, better history
```

If it is not empty and you cannot explain it, run `git reset --hard "$old"` and start again. Push a rewritten branch with `--force-with-lease`, never `--force`.

## 8. Report

List the commits with their sizes, what you left out and why, and any commit over 400 lines with its reason.
