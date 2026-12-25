---
name: project-commands
description: Runs a project's tests, lint, builds and probes through its own commands (mise tasks, just recipes, make targets, npm scripts), and improves those commands when the same friction returns. Use when finding out how to run or check a repository, when adding or composing its tasks or its setup, when a command needs the same exports or hard-coded path every time, when a tool is missing in a fresh checkout, dev container or worktree, or when a green run may not have run the test you meant.
---

# Project commands

Reach a trustworthy result with the commands the project already has. A **task** here is a command the project's runner
defines, such as a mise task, a just recipe, a make target or an npm script.

You are done when the tests you meant to run have passed and the verification from step 4 is green. Each
edit you made to a task or to setup removes friction that repeated, or that the user asked you to remove.

## 1. Find the task

Read the smallest authoritative list, and stop at the first one that answers:

1. Read the repository's agent instructions for the verification a change needs.
2. List the runner's tasks with `mise tasks`, `just --list` or `npm run`, or read the `Makefile`.
3. Read one task's arguments with `mise run test --help`.
4. With no runner, the CI workflow or the README, and then the language's own command.

**When a listed task does the job, use it as it is, with zero edits to the repository.**

## 2. Put new work where it belongs

| You have | It becomes |
|---|---|
| A one-off probe | An ad hoc command in the configured environment, such as `mise exec -- node probe.mjs` |
| Preparation you repeat (exports, installs, a runtime's path) | Declared setup: pinned tools and a setup command that is safe to repeat |
| An operation you repeat | A named task |
| The same operation on another target | An argument to that task |

Edit tasks or setup when the request covers them, or when the friction blocks it. Otherwise finish with the command you
have, and propose the change in your report.

Read [references/setup-and-tasks.md](references/setup-and-tasks.md) before you replace exports or a hard-coded path, and
when you are unsure whether a command deserves a task.

## 3. Compose through the existing runner

Keep the project's runner, tools and task names. Give each check its own small task, declare a shared prerequisite once
so that it runs once, let independent checks run in parallel, and keep one task that runs the full verification. A
project without a runner keeps its native commands. Adding a runner is the user's decision.

Read [references/composition.md](references/composition.md) before you compose tasks or target one package of a
monorepo, and when the repository uses another runner or contains only docs.

## 4. Run focused, then broad

1. Run the narrowest target that covers your change until it is green.
2. Before you finish, run the verification that the user's request or the repository's policy sets. When neither says,
   run the full verification task once after a change, because a focused run misses what you broke elsewhere. A question
   or a request for one check ends with step 1.

Judge each run by two things: the exit code, and **which tests ran**. Look for the name of the test you meant. Zero
tests, a skipped check and a missing tool are each a check that has not run, whatever the exit code says.

When a run fails, or is green without naming your test, read [references/failures.md](references/failures.md).

When a tool is missing, fix the project's declaration and rerun setup. A global install or a line in a shell startup
file repairs one machine and hides the gap. For a dev container, a Coder workspace, a Paseo worktree or any fresh
checkout, read [references/workspaces.md](references/workspaces.md).

## 5. Judge the interface by the whole path

When the goal is a better task or setup, compare the path before and after: discovery, failure, diagnosis, fix, green
rerun. Use the same bug and the same verification coverage on both sides. Count calls, command bytes and output bytes
when you have no token counts. Report a number that got worse, because it shows what to improve next. A short command that always runs
everything, or that hides the diagnostic, loses this comparison. The one in
[references/failures.md](references/failures.md#compare-before-and-after) is worked through.
