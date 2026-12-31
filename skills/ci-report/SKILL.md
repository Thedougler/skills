---
name: ci-report
description: "Reports how fast CI and delivery are in one Forgejo project or all of them, from recorded data, with the `ci-report` command. Use before optimizing CI or delivery time, when asked where the time goes or whether a change made it faster, and for a before-and-after comparison. To follow one change, use ci-events."
---

# ci-report

`ci-report` prints where the time of CI and delivery goes in projects on Forgejo. It only reads, and the same data gives the same text. To follow one change to its merge or rollout, use the `ci-events` skill.

```sh
ci-report shop   # one project
ci-report all    # every project, ranked by how long its changes wait
```

The first call for a period can take minutes, because it reads the logs. Later calls use a cache. `ci-report --help` lists the flags, login variables and exit codes.

## Find where the time goes

1. If no project is named, choose one from `ci-report all`: **Projects, by the time that their changes wait** and **The largest costs of all projects**.
2. Run `ci-report <repo>`. Read **7. The largest costs** first. It ranks steps by what a change waits for, and jobs and tasks by runner time. These are different costs: a shorter job makes delivery faster only when the job is on the slowest path.
3. Read **2. Where the time goes: the slowest path of each change**. It splits the time from open to merge and from merge to live into steps, for a typical change and for the slowest tenth.
4. Follow the largest step to its section: a job or a queue to **3. Jobs, by runner time**, a job's content to **4. Tasks inside the jobs**, and work done twice to **5. Repeated work**. **8. Sources, and how to look deeper** has a command for each source and links to the longest runs.

You are done when you can name the largest step, its time and what it consists of, each with its figure from the report.

## Get every detail

The text shows the top of each list. `--json` has every change, job, task and test, with times in seconds unless the name says otherwise:

```sh
ci-report shop --json > report.json
jq 'keys' report.json
jq '.changes[] | select(.number == 415)' report.json
jq '.jobs[] | select(.job == "checks")' report.json
jq '.tasks[] | select(.task == "lint:test")' report.json
jq '.tests[:10]' report.json
```

## Compare before and after

Give both reports a period of the same length, one that ends when the change took effect and one that starts then. For a change that took effect on 28 December at noon:

```sh
ci-report shop --since 2d --until 2026-12-28T12:00:00-07:00   # before
ci-report shop --since 2d --until 2026-12-30T12:00:00-07:00   # after
```

`--until` with a fixed time also repeats a report exactly, except for `cores requested`, which is the value now. Keep the command with the figures you quote. Check that the **Period** lines have the same length, because a period starts no earlier than the move to Forgejo. Then compare the same row in both reports, and check its number of runs: a median of a few runs shows little.

The `trend` column doesn't answer this question. It compares with the period before, or the later half with the earlier half, and the line **Trend** at the top says which. **6. History** shows when a level changed and what merged just before, which is a lead and not proof of the cause.

## Read the figures correctly

- **`waited` is for a runner only.** It starts when the jobs that a job needs are done. Section 2 lists `wait for an earlier run` (of the same concurrency group) and `wait for a later merge's run` (the change's own run was cancelled, failed or left out) as steps of their own.
- **Task times can add up to more than their job**, because tasks can run side by side.
- **`MISSING` names a source that gave no answer.** The figures from that source are absent, not zero. Report the gap with your result.
- **Nothing is compared across the move to Forgejo.** Earlier runs used other runners. Section 6 shows them in brackets, for information.
- **The costs are figures, not advice.** The report doesn't say what can be removed or made faster. Find that in the workflow, the task or the logs.

## Install the command

`ci-report` needs Node 22.18 or later and the login that `ci-report --help` describes. When it isn't on `PATH`, run `scripts/ci-report.ts` from this skill's folder by its absolute path, or link it once:

```sh
ln -s "<this skill's folder>/scripts/ci-report.ts" ~/.local/bin/ci-report
```
