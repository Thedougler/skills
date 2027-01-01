---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the others into it. Use for /skill:arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong design."
disable-model-invocation: true
---

# Arena

Open a todolist with one entry per phase (Frame, Start, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame

Give all candidates the same prompt. The prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Pick the runner seats. A seat is an agent, never a model.
   - For an artifact that fits in a result (a design, a type sketch, a plan, prose), the default seats are `reviewer` and `security-reviewer`, which `/skill:setup-pstack` (`skill://setup-pstack`) puts on models of different families. `task` is a third seat. The first two don't edit files. Each returns its whole artifact and rationale as its result.
   - For an artifact that has to be built or run in files, every seat is `task`. Those runners share one model. The attempts are independent, but the models aren't.

   A caller may choose its own seats. If a seat fails to start, replace it with another agent or drop it, keep at least two runners, and say so. Claim that two runners ran on different models only from the `model` that omp reports with each result, never from the agent names. Spawn more for multiple design directions, and repeat one agent, each item with its own name, when the work is generation-bound, not judgment-sensitive.
4. Give each candidate its own output location, per the **separate-before-serializing-shared-state** principle skill (`skill://principle-separate-before-serializing-shared-state`). Use a git worktree you create with `git worktree add` where possible, otherwise `/tmp/arena-<slug>/candidate-<n>/`. Where the schema has `isolated` (`task.isolation.enabled`), you may set it on a `task` runner instead, and the brief still gives the output path to read back. For a runner that returns its artifact, save the result unchanged to its location yourself.

N runners plus the judge must fit within `task.maxConcurrency` (32 by default) so the runners start together.

## Phase B: Start the runners

Start all N runners in one `task` call, per the Delegation section of `skill://poteto-mode`. `context` holds the task, the path to the shared grounding, and the output convention. Each item's brief has the task and the path to the shared grounding. It also has that runner's own output path, or the instruction to return the artifact. It asks for the artifact and a short rationale that lists the alternatives the runner considered and what it rejected. Set `solutionSpace` to how open the candidate's shape is, and never mention the other runners in it.

```json
{
  "context": "Task, grounding at local://arena-grounding.md. Read-only. Return the whole artifact and its rationale as your result.",
  "tasks": [
    {
      "name": "CandidateA",
      "agent": "reviewer",
      "task": "<task, grounding path, rationale instructions>",
      "solutionSpace": "artifact shape open, task and acceptance fixed"
    },
    {
      "name": "CandidateB",
      "agent": "security-reviewer",
      "task": "<task, grounding path, rationale instructions>",
      "solutionSpace": "artifact shape open, task and acceptance fixed"
    }
  ]
}
```

If a runner is heading the wrong way, correct it with `write agent://<id>`. Proceed with N-1 when a candidate doesn't produce output, and note the dropout.

## Phase C: Cross-judge

After all Phase B candidates complete, spawn one read-only judge in a new session. The judge is never from your own vendor. `/skill:setup-pstack --show` prints the model behind each agent. Use `reviewer`, or `security-reviewer` when `reviewer` runs on your vendor's model and judging doesn't need `bash`. If you do not know your own model, use `reviewer` and say that the vendor check did not run. If neither agent is from another vendor, skip the judge and say so. The judge works while you read in Phase D. It scores each candidate on each rubric criterion, by path label, and recommends a base. Don't edit a candidate while it judges.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on a general impression, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the Laziness Protocol.

## Phase E: Graft

Walk each losing candidate once more for parts that would improve the base. Usually that is one or two things per candidate, not most of it. Fold each graft in by hand, per the **redesign-from-first-principles** principle skill (`skill://principle-redesign-from-first-principles`), and keep the result coherent under one mental model. Don't paste mechanically.

If the candidates converge on one design, that is strong agreement. Note it, use that design and skip the graft. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, per the **prove-it-works** principle skill (`skill://principle-prove-it-works`). If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it. Re-run an arena once, whichever phase asks for it. When the second run diverges or fails too, stop and hand back its best candidate, with what failed marked as open.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result. When the arena's value rests on model diversity, the note also records each runner's and the judge's model as its result reports it, or says the model was not reported.
