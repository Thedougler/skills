# Opening a PR

Invoked at the end of every other playbook.

Work from a git worktree off trunk, and keep unrelated work out of it. Rebase into small, landable commits. Before commit, run the **fable-deslop** skill (`skill://fable-deslop`) over a code diff when `rpce-cli` is configured, and otherwise skip it with a one-line note.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Body: fill in the repository's pull request template when it has one. Without one, write a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`.

Stack follow-ups by base branch. Open PRs ready, through the session's PR tool with `draft: false`, such as `pr_create` of omp's `github` tool on GitHub. Without one, use `gh pr create` without `--draft`, or `origin pr create --status open` when Origin's CLI resolves the repository. On Forgejo, `skill://poteto-mode/references/forgejo.md` has the command, and says when a PR has to be a draft. Opening a PR does not start a babysit.
