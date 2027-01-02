---
name: choosing-next-issue
description: Chooses the next issue to complete in a Forgejo repository, with a script. Use when you need to decide which issue to work on next and nobody named one.
---

From the repository, run `scripts/next-issue.ts` in this skill's folder by its absolute path. When the user named an area to work on, pass it in their words: `--focus "graphics"`. The script has weighed every issue that is ready against the project's goals and its latest commits, so its choice is final: start on that issue. When it prints `false`, no issue is ready for an agent: report that and stop.

Claim the issue first, as the project's instructions say, and read it in full. Start by the fields that the script prints with it:

- **`buildsOn`:** the finished issues that this one continues. Read their merged pull requests before you plan. Build on what they made, and check which acceptance criteria they already meet.
- **`partOf`:** the group that the issue belongs to. Read the group for the goal, and keep to this issue's part of it.
- **`effort`:** how much judgement the work needs. At `low` and `medium` the issue already says what to do, so build it as written. At `high` and `xhigh`, settle the open decisions before you write code.
- **`tooBig`:** more than one session can finish. Plan phases that each merge by themselves.

Then read `skill://poteto-mode` in full and complete the issue under it: this session runs the playbook that fits the issue.

Before you start the work, also load the domain skills that apply. Each subagent that works on the issue reads them too:

- **Godot:** `router`, and with it every further domain skill that the task needs.
- **UI, UX or design:** `impeccable`.
