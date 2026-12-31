---
name: choosing-next-issue
description: Chooses the next issue to complete in a Forgejo repository, with a script. Use when you need to decide which issue to work on next and nobody named one.
---

From the repository, run `scripts/next-issue.ts` in this skill's folder by its absolute path. It has already weighed the whole backlog, so trust its choice and start on the issue it prints.

When it prints `false`, no issue is ready for an agent: report that and stop.
