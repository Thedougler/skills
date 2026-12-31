---
name: setup-pstack
description: Configure which models pstack uses per role and agent, and at what reasoning budget. Recommends a setup from the models that omp offers now, with the reason for each difference from the current one. Writes only what the user picks, to modelRoles and task.agentModelOverrides. Use for /setup-pstack, "configure pstack models", "pstack budget", "which model do subagents use", or changing pstack's model choices.
---

# Setup pstack

A subagent's model comes from omp's configuration, in two settings:

- `modelRoles` maps each role to a `provider/model[:effort]` selector.
- `task.agentModelOverrides` maps each agent to a selector or an `@role` alias.

`scripts/apply-models.mjs` works out the setup that suits pstack best. This skill runs it and talks the result through with the user: **recommend first, and write only what the user picked.**

## Choose a budget

### 1. Show the current state

```bash
APPLY=$(realpath skill://setup-pstack)/scripts/apply-models.mjs
"$APPLY" --show
```

It prints every role and agent with its model. `unset` means that omp's own default applies.

### 2. Ask for a budget

Use the `ask` tool with these three options, and say which one is current when the efforts already match it:

- `large`: xhigh reasoning
- `medium`: high reasoning
- `small`: medium reasoning

The budget sets the effort for each tier of roles:

| tier | roles | large | medium | small |
|---|---|---|---|---|
| strong | `slow`, `plan`, `task` | xhigh | high | medium |
| mid | `designer`, `vision` | high | medium | low |
| small | `smol` | high | medium | low |
| pinned | `tiny`, `commit` | low | low | low |

The highest effort is xhigh, and the script refuses a choice above it. A model that lacks the effort gets the nearest one below it, and the preview says so.

By default, omp also caps a subagent at the effort of the session that starts it (`task.capEffortAtParent`). Tell the user when their session runs lower than the budget they picked. Where `task.enableEffort` is on, a task item can ask for `hi`, which is the highest effort of its model up to `task.maxEffort`. When that setting is above xhigh, offer `omp config set task.maxEffort xhigh`.

## Pick the models

### 3. Preview the recommendation

```bash
"$APPLY" --budget <label> --dry-run
```

`--dry-run` doesn't write. Under `changes:` is one line for each role and agent whose current setting differs, with the current value, the recommended one and the reason. Show the user all of them, and the `notes:` in full. Recommend pstack's value for each: a current setting is a default or an older choice until the user says otherwise.

### 4. Let the user pick

Ask with `ask`, one question for the whole list: take all the recommendations (the recommended option), or choose for each line. For a line, the user can:

- **Take it:** no flag needed.
- **Stay with the current setting:** `--keep-role <name>` or `--keep-agent <name>`.
- **Pick another model:** `--role <name>=<provider>/<model>[:effort]`, or `--agent <name>=<selector or @role>`. Offer models that `omp models` lists. Without an effort, it gets the budget's.

```bash
"$APPLY" --budget large --keep-role slow --role plan=<provider>/<model>:high --agent sonic=@smol --dry-run
```

Preview again after a change, because the recommendation for `security-reviewer` follows from the model that `reviewer` gets. The script refuses a model that isn't in the catalog, an effort that the model lacks, a role that can't run an agent and an agent that omp doesn't bundle. `omp config set` would take them all, and the mistake would show only when a subagent fails to start.

## Apply and check

### 5. Apply and confirm

Run the command that the user agreed to without `--dry-run`. Only pstack's roles and agents change. The one exception is a mapping that an earlier version of this skill wrote for an agent that omp doesn't bundle. The script removes it unless the user or the project defines an agent of that name. It can't see an agent that a plugin brings: keep that one with `--keep-agent`.

A failed read stops the run before anything is written. `modelRoles` is written first, then `task.agentModelOverrides`: if the second write fails, run the same command again. With the same choices, a second run doesn't write.

Say where it was written, as the script prints it. That is the **active profile's** global config, and `omp --profile <name>` has its own. A project's `.omp/config.yml` goes before it. When one sets a pstack role or agent, the notes say so. To change that value, edit the project's file. New subagents use the new setup.

### 6. Check the second opinion

`reviewer` and `security-reviewer` are the two seats of a review panel in `skill://interrogate` and `skill://arena`. They need models of different families, or the panel only reviews itself. When the notes say that there is **no independent second opinion**, tell the user what is lost, and offer what restores it:

- `enabledModels` admits one family: admit a second, and run the script again.
- The user kept or picked models of one family: name one of another with `--agent security-reviewer=<provider>/<model>`.

## Offer more skills

### 7. Offer a verification skill (optional)

Check whether agents can already operate the real app for proof, through a `verify-*` skill or an existing harness. If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with `/skill:create-verification-skill`." On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

Look for a formal verification skill in the project, which runs a verifier such as a model checker or a prover against named code. If not, offer once: "want a formal verification skill, so agents can prove a key property holds in every case in scope, not only the cases tests reach? I can generate one with `/skill:create-formal-verification-skill`." On no, move on without pushing.

## What runs where

| Work | Agent | Model |
|---|---|---|
| Planning, design, features, fixes, refactoring, swarm workers, arena candidates | `task` | `@task` |
| Code exploration and research | `scout` | `@smol` |
| Reviews, comment audits, judging, synthesis | `reviewer` | `@slow` |
| Security review, and the second opinion beside `reviewer` | `security-reviewer` | a strong model of another family |
| Mechanical edits | `sonic` | `@tiny` |
| Deep reasoning in the root session, plan mode, screenshots, commit messages | none: omp itself | `slow`, `plan`, `vision`, `commit` |

**`judge` and `advisor` belong to omp.** The script leaves both as they are, and refuses `--role` for them.

- `judge` is the decision model behind `find`, eval's `judge()` and judged rules. With a chat model in that role, the settings `find.enabled: auto` and `ttsr.judge: auto` turn those off.
- `advisor` is the model that watches the main session and injects advice while it works (`omp://advisor-watchdog.md`). Reviews that pstack starts run on the `reviewer` agent instead.

A model line above the strong tier is an exception that the script never recommends. When the user names it for a task, or two runs of the same brief failed their check, set it with `--agent task=<provider>/<model>`, and set the recommendation again after the task.

The script knows the current model lines by name (`TIERS` in `apply-models.mjs`). When a vendor starts a new line, the recommendation misses it: pick that model with `--role`. With no model that it knows, the script recommends none, and the notes say so.
