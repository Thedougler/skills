---
name: ci-events
description: "Follows a change through GitHub Actions or Forgejo Actions with the `ci-events` command: CI, merge, promotion and rollout, one JSON line per thing to act on. Use after a push, to wait for a merge, deploy or rollout, to learn why CI failed or a change is stuck, or to ask once where a change stands."
---

# ci-events

`ci-events` is the one watch from push to live. It prints few JSON lines, and a watch ends with a `done` line that says how it went. Watches share GitHub's rate limits and pace themselves, and Forgejo has none, so run one for every change you follow, however many that is. With many running, a look can take longer than `--interval`: leave the flag at its default.

```sh
ci-events --pr 123 --until live
```

| Question | Command |
|---|---|
| Is it merged, promoted, live? | `ci-events --pr 123 --until live` (or `merged`, `main`, `promoted`) |
| Did CI pass? | `ci-events --pr 123` |
| Where does it stand right now? | `ci-events --pr 123 --status` |
| Did the commit I just pushed pass? | `ci-events` in the checkout, or `--sha <sha>` |
| How does one workflow run end? | `ci-events --run <id>` |
| How does each job of a run end? | `ci-events --run <id> -v` |

By default, the only jobs the watch reports are those that failed. With `-v`, it also prints a `job` line with a `conclusion` as each job ends. To wait for one job of several, add `job` to the events `notify` passes on. Stop the watch when that job's line arrives.

In a checkout, `ci-events` follows the repository of the `origin` remote, on GitHub or on [Forgejo](#on-forgejo). For a GitHub repository outside a checkout, add `-R owner/repo`. For another server than the checkout's, name it: `-R github.com/owner/repo`, or give `--pr` the pull request's URL. `ci-events --help` lists every flag, event, exit code and login option.

## Run the watch

Start one watch per change and keep working. Start it straight after the push: it finds the pushed head itself, and it follows later pushes to the pull request.

- **Your harness reports background jobs:** run it in the background. In omp, `notify` passes on the lines to act on:

  ```text
  bash {command: "ci-events --pr 123 --until live", timeout: 3600, notify: "\"event\":\"(job_failed|done|tool_error)\""}
  ```

- **It doesn't:** run it in the foreground.

A watch ends by itself after 50 minutes, with exit 4 and `conclusion: "timeout"`. Run the same command again: it continues without repeating failures. Give the harness a longer limit than the watch has, as above, so that the `done` line arrives. Where your harness allows less than that, set `--timeout` below its limit.

Use `--status` for one answer on the way to live. Use `--once` for the selected stage's usual JSON events without polling: `ci-events --sha <sha> --once --verbose` gives one commit's CI and job details. To wait, run the watch instead of repeating either flag.

The watch runs in the session that delivers the change. A subagent reports its pull request and ends.

## Act on what arrives

| Line | Do |
|---|---|
| `step_failed` | Start on the fix while the job still runs: its `job_failed` brings the cause. |
| `job_failed` | Start with `cause`, which puts the lines that explain the failure first, and `tasks`, the checks that failed. For more, search the file in `log`. Reproduce that one check locally, fix it and push. With `--pr`, the watch goes on to the new commit if it is still running. |
| `done`, exit 0 | The stage you asked for has passed. With the default `--until ci`, that means green, not merged. |
| `done`, exit 0, with `open_issues` | The change arrived, but these linked issues are still open: the pull request closes them by a closing keyword or a link. Check the pull request against each acceptance criterion of the issue. When all are met, close the issue with its command from `next`. Otherwise, comment on it what is left. |
| `done`, exit 0, with a `why` that says it could not check the linked issues | The change arrived. Look up each issue that the pull request closes, and treat an open one as above. |
| `done`, exit 1 | CI, the default branch or a promotion failed. `why` says which. After the fix, start the watch again. |
| `done`, exit 3 | There was nothing to follow. `why` says whether the target is missing or no workflow ran for it. |
| `done`, exit 4 | `timeout` means the time limit ended the watch, not the change. Run the same command again to go on. `pending` means `--once` found the stage unfinished. |
| `done`, exit 6, with a `url` | A review requested changes, and `url` is that review. Answer every finding, by a fix or a reply, in one push. Then start the same watch again: it waits for the review of the new commit and goes on to the merge. Leave a draft as it is, because marking it ready answers no finding. |
| `done`, exit 6, without one | `why` names what blocks the watch, such as a draft without a review to answer, a conflict or a rollout this machine can't see. Clear that, or report it. `next`, when present, is a command that helps. |
| `done`, exit 69 | `why` names what is missing: the login, a permission or the server itself. When it says in how many seconds to ask again, a rate limit holds until then, and `--status` or `--once` gets the same answer. Start a watch, which waits by itself. |
| `status`, exit 0 | Read `stage`, `state` and `why`. Exit 0 means that it answered, not that the change passed. Act on `open_issues` as for `done`, once `state` is `passed`. |
| `head`, `passed`, `queued`, `waiting` | Nothing. They say which commit is followed and which stage has passed. The last two say that the watch waits, such as for a runner, a review or GitHub's rate limit. |
| `run`, `job`, `run_completed` | With `-v` only: a run is followed, or a job or a run ended. Read `conclusion` for the one you wait for. |
| `resumed` | Act on the failures in `reported`, unless you already have: an earlier call told them. |
| No line, exit 2 | The command is wrong. The error output says how, with a correct example. |
| `tool_error`, exit 70 | `ci-events` broke, not CI. See [Repair the command](#repair-the-command). |

You are done when the watch has ended and you have acted on its `done` line.

## Tell it what live means

Without configuration, live means that CI passed on the default branch, on the merge commit or a newer one. When no push run exists and the `paths-ignore` list of the project's `ci.yml` covers the entire change, live comes without a deployment. A project that deploys anywhere needs `.github/ci-events.json` on its default branch, or `live` comes before the rollout. The file takes one of two forms.

A project whose repository Flux applies:

```json
{"live": {"branch": "deploy", "flux": true}}
```

`branch` is the branch a promotion moves. `flux` means that Flux applies it: live then needs every Flux Kustomization Ready on a commit that contains the change.

A project that publishes an image, which another repository's manifests run:

```json
{"live": {"image": "ghcr.io/owner/app", "workflow": "image.yml"}}
```

`image` is the image without a tag, and `workflow` is the workflow file that builds it on the default branch. Live then needs every workload that runs a release of the image to have rolled out one that contains the change. A release's tag is `<default branch>-<commit>`, with anything after another hyphen, such as `main-1a2b3c4d5e6f-1798022712`. Other tags, such as a preview's, don't count. A change that `workflow` skips has nothing to roll out, so it is live once CI passes on the default branch.

On GitHub, both forms read the cluster with `kubectl` and its current context. Without cluster access, the watch ends at the last stage it can see and says so.

## On Forgejo

The command, its options, its events and its exit codes are the same. `ci-events` takes the `origin` remote for Forgejo when it is on the server of `FORGEJO_URL`, or, with `FORGEJO_TOKEN` alone, on any server but GitHub. These parts differ:

| Part | On Forgejo |
|---|---|
| Login | `FORGEJO_TOKEN`, a token that can read the repository and its issues. Set `FORGEJO_URL` and `FORGEJO_TOKEN` in the environment or in `~/.config/homelab/forgejo.env`. |
| `--run <id>` | The number in the run's URL or, when no run has it, the ID that `fgj run list` prints. |
| `step_failed` | Never comes, because Forgejo doesn't tell the steps of a job. |
| `job_failed` | Has `log` and a `cause` from it when `LOKI_URL`, set in the same places, names a Loki that keeps the runners' logs. Forgejo's API has no logs, so without Loki `cause` gives the job's page. |
| `open_issues` | Linked issues are those that the pull request's description names after a closing keyword, such as `Closes #12` or `Fixes owner/repo#12`. |
| `live` with `"flux": true` | Comes from the commit statuses `flux/<kustomization>` that Flux sets on the deploy branch. Set the Provider's `commitStatusExpr` to `'flux/' + event.involvedObject.name`. |
| `live` with an `image` | Works only when `workflow` is a workflow of the project itself. |

The statuses also say what happened to an earlier change. A change that a later pull request or `git revert` undid ends with exit 1, and `why` names the revert. When `kubectl` reaches the cluster that applies the repository, `ci-events` waits for exactly its Kustomizations. Otherwise it waits for those that reported on the last deployed commits. A change that removes a Kustomization then stays `pending` until the next deployment, and `why` names that Kustomization.

## Install the command

`ci-events` needs Node 22.18 or later and a login: for GitHub `gh auth login` or `GH_TOKEN`, and for Forgejo [a token](#on-forgejo). When it isn't on `PATH`, run `scripts/ci-events.ts` from this skill's folder by its absolute path, or link it once:

```sh
ln -s "<this skill's folder>/scripts/ci-events.ts" ~/.local/bin/ci-events
```

## Repair the command

Fix the cause in the skill's source repository, not in an installed copy, which the next update replaces. Add a case to `scripts/ci-events.test.ts` that fails on it, or to `scripts/forgejo.test.ts` when it is about Forgejo, and run `node --test scripts/*.test.ts` until it passes. `scripts/watch.ts` holds the stages, `scripts/target.ts` the choice of the server and its login, `scripts/github.ts` the requests, `scripts/forgejo.ts` what Forgejo answers in GitHub's shapes, `scripts/limits.ts` the rate limits, `scripts/shared.ts` the files that processes share, and `scripts/cause.ts` the choice of failure lines.
