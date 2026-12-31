# Session pickup

**You own the resume point. Read the prior trail, don't redo it.**

1. Locate the prior trail. An earlier session in the active workspace (`omp --resume <id>`, or `archive.sessions()` and `archive.transcript(id)` in `eval`; do not scan other workspaces, that reads private sessions from unrelated projects), a subagent of this session (its result at `agent://<id>`, its transcript at `history://<id>`), or a pushed branch. Read the metadata overview and last messages first, then scan back for the decision points. Hand a long transcript to one subagent, a `scout` for a `history://<id>` or a `task` agent for an earlier session, because `archive` needs `eval`, and keep only the reduced timeline in the main thread (the **principle-guard-the-context-window** skill, `skill://principle-guard-the-context-window`). Pick each subagent's agent and effort for the job, per the Delegation section of `skill://poteto-mode`.
2. Reconstruct operational state. The branch and worktree, what already landed (`git log`, `git diff` against the base), the open todos, the decisions made. The prior trail is authoritative input. Resist the bias to re-derive it.
3. Diff done vs pending. Compare what shipped against what was planned, name the resume point, do not re-run the prior repro or redo completed work. A "let me verify from scratch" pass means you're treating the trail as untrustworthy when it's authoritative.
4. Route the remaining work to the matching playbook and pick the verdict: continue the execution, ship a finished recommendation, ratify or override a prior conclusion, or postmortem a failed run. The pickup playbook ends here. The routed playbook owns the rest.
5. Verify the inherited claims against the original goal on the real artifact (the **principle-prove-it-works** skill, `skill://principle-prove-it-works`). A passing prior self-report is not the proof.

**Reply:** where the prior agent stopped, what you inherited vs redid (ideally nothing redone), the resume point, and the outcome.
