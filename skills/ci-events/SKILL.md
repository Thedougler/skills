---
name: ci-events
description: "Follows a change through GitHub Actions or Forgejo Actions with the `ci-events` command: CI, merge, promotion and rollout, one JSON line per thing to act on. Use after a push, to wait for a merge, deploy or rollout, to learn why CI failed or a change is stuck, or to ask once where a change stands."
---

# ci-events

One watch follows a change from push to live. Start it and go on working, then act on each line that arrives.

## Start the watch

Start it straight after the push, one per change. It finds the pushed head itself and follows later pushes to the pull request. In omp:

```text
bash {command: "ci-events --pr 123 --until live", timeout: 3600, notify: "\"event\":\"(job_failed|done|tool_error)\""}
```

- **Give the watch its own `bash` call, with `notify`.** A command chained before or after it waits for it or hides its lines.
- **Leave its output unfiltered.** It prints only what is new, and `tail` shows nothing until the end.
- **Let it answer.** While a watch runs, its next line is the status.
- **Keep the harness's limit above the watch's**, which is 50 minutes, so that `done` arrives. Where the harness allows less, set `--timeout <seconds>` below its limit.

In another harness, run the command in the background if it reports background jobs, else in the foreground. The session that delivers the change runs the watch. A subagent reports its pull request and ends.

| Question | Command |
|---|---|
| Is it merged, promoted, live? | `ci-events --pr 123 --until live` (or `merged`, `main`, `promoted`) |
| Did CI pass? | `ci-events --pr 123` |
| Did the commit I just pushed pass? | `ci-events` in the checkout, or `--sha <sha>` |
| How does one workflow run end? | `ci-events --run <id>`. `-v` adds a `job` line as each job ends. To wait for one job, add `job` to `notify` and stop the watch at its line |
| Without a watch running, where does the change stand? | `ci-events --pr 123 --status` |

`ci-events --help` has every flag, event and exit code, other repositories, and what differs on Forgejo.

## Act on what arrives

| Line | Do |
|---|---|
| `job_failed` | Start with `cause`, the lines that explain the failure, and `tasks`, the checks that failed. `more` counts the cause lines left out: search the file in `log` for them, or start the watch with `--lines <n>` to get up to n whole. Reproduce that one check, fix it and push. With `--pr`, a watch that still runs goes on to the new commit. |
| `step_failed` | Start on the fix: `job_failed` brings the cause. |
| `done`, exit 0 | `stage` is the last stage that passed. `main` after `--until live` means that the project hasn't configured a rollout, so the deployment is unchecked. To have it checked, [configure the rollout](references/setup.md#tell-it-what-live-means). |
| `done`, exit 0, with `open_issues` | Check the pull request against each issue's acceptance criteria. When all are met, close the issue with its command from `next`. Otherwise, comment on it what is left. If `why` says that the issues could not be checked, look them up first. |
| `done`, exit 1 | CI, the default branch, a promotion or the rollout failed, or the change was reverted: `why` says which. After the fix, start the watch again. |
| `done`, exit 3 | Nothing to follow: `why` says whether the target is missing or no workflow ran. |
| `done`, exit 4 | The watch reached its time limit, not the change. Run the same command again: it continues without repeating failures. |
| `done`, exit 6, with a `url` | That review requested changes. Answer every finding, by a fix or a reply, in one push, and leave a draft a draft. Then start the same watch again: it waits for the next review. |
| `done`, exit 6, without one | `why` names what blocks the change, such as a draft or a conflict. Run `next` when it is there and the change is ready for it. Otherwise clear the block, or report it. |
| `done`, exit 69 | `why` names what is missing: [the login](references/setup.md#log-in), a permission or the server. For a rate limit, start a watch, which waits by itself. |
| `status` | Read `stage`, `state` and `why`: exit 0 means that it answered, not that the change passed. Once `state` is `passed`, treat `open_issues` as above. |
| `resumed` | Act on the failures in `reported`, unless you already have. |
| No line, exit 2 | The error output shows a correct command. |
| `tool_error`, exit 70 | `ci-events` broke, not CI: [repair it](references/setup.md#repair-the-command). |

The other lines only report progress: go on working.

You are done when the watch has ended and you have acted on its `done` line.

When the command isn't on `PATH`, [install it](references/setup.md#install-the-command).
