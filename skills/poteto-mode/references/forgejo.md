# Forgejo

Use this reference when the `origin` remote is on a Forgejo server. The playbooks keep their steps, their order and their gates. Only the commands change, and how you hold and start a merge. Where the project's own instructions give another command, use theirs.

## Commands

`fgj` has the commands and most of the flags of `gh`. omp's `github` tool, `pr://` and `issue://` read GitHub alone.

| Step | On Forgejo |
|---|---|
| Open a PR | `fgj pr create -t "<title>" -F <body.md>`, with `-B <branch>` to stack it and `-d` for a draft |
| Read a PR | `fgj pr view <pr> --json state,mergedAt,baseRefName,headRefOid`, and `fgj pr diff <pr>` |
| One status pass, in place of `watch-pr --status-only` | `ci-events --pr <pr> --status` |
| Watch CI, in place of `watch-pr` | `ci-events --pr <pr>` |
| Watch a PR land, in place of `watch-pr --queued-stack` | `ci-events --pr <pr> --until live`, one watch for each PR when its turn comes |
| Read review comments | `fgj api repos/<owner>/<repo>/pulls/<pr>/reviews`, then `fgj api repos/<owner>/<repo>/pulls/<pr>/reviews/<id>/comments` |
| Answer a review comment | `fgj pr comment <pr> -F <reply.md>`, with the comment's `html_url` in the reply |
| Move a PR to another base | `fgj pr edit <pr> -B <trunk>` |
| Merge a PR, without a merge gate | `fgj pr merge <pr> --squash --match-head-commit <sha>` |

Run each watch as the root's own background `bash` job. The skill `ci-events` (`skill://ci-events`) says how to start it and what to do about each line. Use `fgj pr checks <pr>` where `ci-events` isn't installed.

## Merge gate

A project can have a merge gate, which merges every ready PR into the default branch as soon as its checks are green. The project's instructions say whether it has one. With a gate, marking a PR ready is the merge command, so a draft is how you hold it:

- **A playbook that ends at Opening a PR** opens the PR ready, and the gate merges it. Keep it a draft while you still push to it.
- **`shipping`, Autopilot-full and Autopilot-stack** merge a PR only after its verdict. Open those PRs as drafts. CI runs on a draft too. This goes before the rule in `skill://poteto-mode/worker.md` to open every PR ready, so say so in the owner's brief.
- **The merge step** is `fgj pr ready <pr>`, once every condition that the playbook sets for the merge holds at the current head. Push nothing after it. Then confirm the merge with `fgj pr view`.
- **A stacked PR** stays a draft until the PR below it has merged and its own base is trunk. Its verdict must also still count.
- **Babysit** leaves a draft as it is and reports it merge-ready. When the PR was already ready, the gate can merge it while you watch. Report that merge as the gate's.
- **A handoff without a merge** leaves drafts, and the operator marks them ready.
