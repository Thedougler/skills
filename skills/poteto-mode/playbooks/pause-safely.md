# Pause safely

**You own a clean stop. Leave a checkpoint a cold-start agent can resume from.** This is explicit only. On "keep going", "going to bed, keep going", or "don't stop", do not pause.

1. Stop at a safe boundary. Finish the current atomic step or back out of it. Start nothing new. Before canceling an active subagent, inspect it through `agent://<id>` and externalize its branch, patch, report, receipts, and partial artifacts. Record unresolved sessions as blockers. Cancel only after that durable boundary is confirmed. Then cancel your own watches, ticks and heartbeats with `write proc://<id>/kill`, because the end of each one wakes you.
2. Take no irreversible action to pause. No PR and no push unless you already had one out.
3. Make the work durable. Commit uncommitted edits as one clear `wip:` commit on the current branch so nothing is lost. If the tree is broken, say so in the commit body in one line.
4. Write the resume note off-context. Capture the intent and what you were doing. Add the progress with what's verified, the current state, the next steps, the key files, and gotchas. For every delegated unit, record its agent ID, job ID, last observed state, output or patch path, branch, and exact head SHA when available. For the compaction trigger write it to a file like `/tmp/<slug>-resume.md`. If a show-me-your-work trail exists, point at it instead of duplicating it. Put the open todo items and the jobs you canceled in the note. Then drop those items from the todo list. A reminder about open items would set you to work again.

**Reply:** where you are in the loop, what's on disk versus still in your head (paths, no diff dumps), the commits you made and whether the tree is clean, and the first action on resume. Say that the work is paused and unfinished.
