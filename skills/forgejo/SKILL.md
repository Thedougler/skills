---
name: forgejo
description: "Works on a Forgejo project with the `forge` command, which takes gh's commands and flags. Use when `origin` is on a Forgejo server and you file, read, label or illustrate an issue, link it to a parent or a blocker, read the log of a CI run, look up labels or packages, or would reach for `gh`, `fgj` or `curl`."
---

# forgejo

Type `forge` where you would type `gh`: `forge pr create`, `forge issue list`, `forge run view`. The login comes by itself. In a repository on GitHub, `forge` runs `gh`, so one command is right in both.

`forge --help` lists what it adds to `fgj`, the command-line client that does the work. `forge <command> --help` has the flags and examples of one command. What has no command, such as packages, is in the API: `forge api 'packages/{owner}?limit=50&page=1'`.

A project's `docs/agents/issue-tracker.md`, where there is one, holds its own conventions, such as its labels and who merges. Read it before you file or change an issue.

## File a parent with its tickets

Forgejo has no sub-issues. `--parent` stands in for them: the parent gets the label `umbrella` and depends on each ticket, and the ticket's text starts with `Part of #<parent>`.

1. Create the parent: `forge issue create --title "..." --body-file parent.md`. It prints the URL, which ends in the number.
2. Create the tickets, each after those that block it, with everything in one call:

   ```sh
   forge issue create --title "Sort six jobs" --body-file sort.md --label ready-for-agent --parent 61 --blocked-by 64 --attach './shot.png#The first screen'
   ```

   The labels come last, so an automated run that looks for `ready-for-agent` finds the ticket with its blockers in place.
3. Check the result: `forge issue view 61` lists every ticket under `Sub-issues`.

## When a command fails

The second line of each error is the command to run next. After a failure halfway through `issue create`, that command finishes the issue that exists. Run it instead of creating the issue again.

| Error | Meaning |
|---|---|
| Exit 2 | The command is wrong, and nothing was changed. |
| HTTP 403 | The token lacks a scope. `forge auth status` lists those it has. |
| No log of a run | Forgejo's API has none. `--log-failed` gets those of failed jobs through the skill `ci-events`, which needs Loki. |
| An upload is refused | The server doesn't accept that type of file, such as `.html`. Attach a picture or a `.zip`. |

To wait for CI or a merge, use the skill `ci-events`.

## Install the command

`forge` needs Node 22.18 or later and [`fgj`](https://codeberg.org/romaintb/fgj), logged in with `fgj auth login`. `--jq` on the fields that `forge` adds also needs `jq`. When `forge` isn't on `PATH`, run `scripts/forge.ts` from this skill's folder by its absolute path, or link it once:

```sh
ln -s "<this skill's folder>/scripts/forge.ts" ~/.local/bin/forge
```
