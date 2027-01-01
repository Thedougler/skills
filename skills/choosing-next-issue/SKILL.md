---
name: choosing-next-issue
description: Chooses the next issue to complete in a Forgejo repository, with a script. Use when you need to decide which issue to work on next and nobody named one.
---

From the repository, run `scripts/next-issue.ts` in this skill's folder by its absolute path. When the user named an area to work on, pass it in their words: `--focus "graphics"`. The script has already weighed the whole backlog, so trust its choice. When it prints `false`, no issue is ready for an agent: report that and stop.

Then read `skill://poteto-mode` in full and complete the issue under it: this session runs the playbook that fits the issue. Claim the issue first, as the project's instructions say.

Before you start the work, also load the domain skills that apply. Each subagent that works on the issue reads them too:

- **Godot:** `router`, and with it every further domain skill that the task needs.
- **UI, UX or design:** `impeccable`.
