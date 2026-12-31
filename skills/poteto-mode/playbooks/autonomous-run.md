# Autonomous run

**You own the exit condition. Define done, then drive to it without stopping.**

1. State the exit condition as a checkable predicate before the first iteration (tests green, repro fixed, all N PRs merged, pixel-diff zero).
2. Pick the wake mechanism. For an event to watch (CI, a merge, a ref advancing), the root runs the watching command itself as a background `bash` job with `timeout: 0`, whose end wakes the root, and keeps one long heartbeat as fallback. With no event, the heartbeat alone runs, at a fixed interval sized to when the result is worth re-checking. A heartbeat is a background `sleep <seconds>` job with `timeout: 0` that the root arms again on each wake. Each watch covers exactly one head SHA or state and exits. `/loop` is not a timer. When the user starts `/loop --until '<command>' <prompt>`, omp sends the prompt again after every turn until the command succeeds, so it drives iterations that always have work ready. Pick each subagent's agent and effort for the job, per the Delegation section of `skill://poteto-mode`.
3. Each iteration makes the smallest change the evidence justifies, verifies it against the predicate, commits if it advanced, discards changes that didn't help. Belt-and-suspenders that "might help" gets reverted, not left to ride.
   Sequence the work via the **sequence-verifiable-units** principle skill (`skill://principle-sequence-verifiable-units`), verifying each unit before the next instead of batching checks at the end.
4. Mid-run discoveries that support the goal are yours. Address broken skills, related bugs, flaky verifiers, review noise, tooling failures, orphaned follow-ups, and fixable drift yourself via poteto-mode. Put out-of-band fixes in their own PR. Do not park reversible work for the human or use the `ask` tool. Surface only irreversible actions, genuine product or preference calls no experiment can settle, or a real dead end. Keep the predicate as the main drive, and return to it after each side fix.
5. Checkpoint every iteration via the **show-me-your-work** skill (`skill://show-me-your-work`), a row for what changed and whether the predicate moved.
6. Stop when the predicate is met. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning, and never relax the predicate to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, final predicate state.
