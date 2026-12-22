---
name: ci-events
description: "Waits on GitHub Actions CI in any repo with the `ci-events` watcher in a background job, in place of `gh run watch`, `gh pr checks --watch` or a poll loop. Use after a push, before merging a pull request, or to follow one run through its reruns."
---

# ci-events

`ci-events` follows a commit's, pull request's or run's GitHub Actions runs and prints each event as one JSON line the moment GitHub shows it, so a failed step reaches you before its run ends. It is the one CI subscription: the moment you would wait on CI, start it as a background `bash` job with `notify` and keep working. Matches arrive as follow-ups, and the job's exit code arrives as its result. The watch is done when that job has ended and you have acted on its exit code as below.

The watch belongs to the top-level session: a subagent reports its pull request and yields, and the session that dispatched it runs the watch.

```text
bash {command: "ci-events --pr 123", notify: "\"event\":\"(step_failed|job_failed|superseded|done|tool_error)\""}
```

Use Node 24.2 or later. Set `skill_dir` to the absolute path to this skill's folder, then symlink the watcher into a directory on PATH, for example `ln -s "$skill_dir/scripts/ci-events.ts" "$HOME/.local/bin/ci-events"` if `~/.local/bin` exists and is on PATH. Without the symlink, use `node "$skill_dir/scripts/ci-events.ts"` in place of `ci-events`. Add `--help` for every flag, event field and exit code.

## Target

| Wait for | Command |
|---|---|
| the commit you just pushed | `ci-events` (the local HEAD) or `ci-events --sha <sha>` |
| a pull request before merging | `ci-events --pr <n\|url>` |
| one run, through its reruns | `ci-events --run <id>` |
| only some workflows | add `-w <name\|file>` per workflow |

The repo comes from `-R owner/repo`, else `GH_REPO`, else the current directory; auth is `GH_TOKEN` or `GITHUB_TOKEN` when set, else the `gh` login. A commit or pull request watch ends `--settle` seconds (default 10) after its last run, so `workflow_run` workflows those runs trigger (automerge, deploy) are followed too. Add `--fail-fast` when the first failure is all you will act on before pushing again; without it, one watch collects every failure of the push.

## Acting on what arrives

| Arrives | Means | Do |
|---|---|---|
| `step_failed` | a step failed; its job still runs | start on the fix; the job's `job_failed` follows with the diagnosis |
| `job_failed` | a job failed | read `annotations` (the job's failure annotations, `at` path:line), then `excerpt` (the failing step's last lines), then `grep` the saved `log`; reproduce that one test or step locally by name, fix, push, and watch the new commit |
| `superseded`, exit 5 | the pull request's head moved | watch the new head: `ci-events --pr <n>` again |
| `done`, exit 0 | every run succeeded | merge with the repo's merge command (its `AGENTS.md` names it, else `gh pr merge <n> --squash`), or report green |
| `done`, exit 1 | a run failed or was cancelled | every `job_failed` has already arrived; a `run_completed` with conclusion `cancelled` and no `job_failed` was cancelled from outside (a newer push in the same `concurrency` group, a person): watch the newer commit or rerun it |
| exit 2, no event | usage error | stderr names the bad flag; fix the command |
| exit 3, no event | no run within two minutes | stderr names the cause: push the commit, or nothing triggers on it (a path filter, `[skip ci]`), or `-w` matches no workflow |
| `done`, exit 4 | `--timeout` reached; the runs go on | watch again or report the runs still going |
| `tool_error`, exit 70 | the watcher broke, not CI | fix it, below |

## When the watcher breaks

A `tool_error` carries `error` and a `fix`. The watcher is this skill's `scripts/ci-events.ts`, with its tests in `scripts/ci-events.test.ts` beside it. Fix the cause there, add a case to the tests when the break is one they could catch, run `node --test scripts/ci-events.test.ts` from the skill folder until it passes, then rerun the same `ci-events` command. The watcher works again when that rerun streams events for the target.
