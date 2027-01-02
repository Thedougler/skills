---
name: labeling-issues
description: Labels the open issues of a Forgejo repository by effort, type, state, size and staleness, with a script that asks oh-my-pi's judge model. Use when issues lack labels, or before a script or an agent selects issues by label.
---

From the repository, run `scripts/label-issues.ts` in this skill's folder by its absolute path. It labels every open issue, or only the numbers that you pass. `--dry-run` shows the changes first, and `--help` says what each label means.

The script replaces reading the issues yourself. Report what it printed, and change a label by hand only when the user corrects it. `--relabel` also replaces levels that the user corrected, so use it only when the user asks to judge every issue again.

To split an issue labelled `too-big`, use the skill `to-tickets`.
