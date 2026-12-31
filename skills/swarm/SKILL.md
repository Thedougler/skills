---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /skill:swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

## Start

Open a todolist with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Set N from the user or derive it from the shape. N is total workers. omp runs at most `task.maxConcurrency` of them at once (32 by default) and queues the rest. A race that needs every arm to start together keeps N within that limit.
4. Pick the worker agent. The default is `task`. Use `scout` for read-only coverage and exploration slices that need no `bash`, and `sonic` for fully specified mechanical slices. For a model race, make each arm a distinct agent that `/skill:setup-pstack` (`skill://setup-pstack`) maps to a distinct model, and name each arm's agent up front. An arm that runs commands or writes can't be `scout` or `security-reviewer`. Claim that arms ran on different models only from the `model` that omp reports with each result.
5. Give each worker its own writable output when it writes. Use a separate git worktree or directory per worker, or `isolated: true` where the schema has it (`task.isolation.enabled`). When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Start all N workers in one `task` call, per the Delegation section of `skill://poteto-mode`. `context` holds what every worker shares, such as the goal, the repository state, and the report format. Give each item a `name` that says its slice or arm, for example `WorkerSliceAuth` or `RaceArmA`. Describe how open that worker's problem is in `solutionSpace`, and never mention the other workers in it.

When a worker must start from a non-default branch, name the branch and its base SHA in the brief. The worker checks that out in its own worktree and records the SHA it measured.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first. Large evidence goes to a `local://` file that the report names. A `scout` can't write one, so it returns all its evidence in the report.

Correct a worker mid-run with `write agent://<id>`. Cancel one with `write proc://<id>/kill`.

If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once under a new name. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.
