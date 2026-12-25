---
name: model-selection
description: "Picks the leanest model and effort level that completes a task, with the `pick-model` command, which ranks every pair from live benchmarks, prices and speeds. Use before dispatching a subagent or setting a model or effort level for an agent or role, to find a fallback or a stronger pair after a failure, or when asked which model is best or cheapest for a job."
---

# Model selection

Find the **leanest pair** of model and effort level: the one that completes the task at the lowest reasonable effort, on the cheapest and fastest model with enough quality. The task sets the bar for that quality, and the highest score only matters when every leaner pair misses that bar.

What you remember of models is months old, and a price per token says little about the price of a task. `pick-model` reads current data and does the arithmetic:

```sh
pick-model --task coding --bar standard
```

## 1. Size the task

**Kind.** Choose the one the work spends its time on:

| `--task` | The work |
|---|---|
| `coding` | Change a repository, with tools and tests, within about an hour |
| `agent` | Hours on one goal, in code or in office tools |
| `reasoning` | Maths, science or a puzzle, with one right answer |
| `simple` | Many small items: classify, extract, rewrite |
| `vision` | Read photos, diagrams or document pages |

**Bar.** Start from the difficulty: `easy` when a clear recipe exists, `standard` for usual work, `hard` when a good engineer would need several tries. Then move it at most one level:

- **Up,** to `critical` from `hard`, when a mistake is costly and nothing would show it.
- **Down** when a cheap check, such as a test suite, catches a wrong result. A failed try then costs only a retry, which the ranking already counts.

**Limits.** Add only those the task really has. `--context` takes the largest request in tokens, `--needs` takes inputs such as `image`. `--subscription` names the providers on a plan. `--wait-cost 0` says that nobody waits for the result. `pick-model --help` lists the rest.

You are done when you can say the kind, the bar and why in one sentence.

## 2. Run it and read it

In omp, the command offers only models that omp lists. In another harness, pass the models you can call to `--available`, as a file or on standard input with one ID per line.

| Line | Means |
|---|---|
| `PICK` | The leanest pair that is good enough, written as the harness takes it |
| `FALLBACK` | The leanest from another lab and provider, for when the first is down or out of quota |
| `NEXT UP` | The next real step in quality, what it adds in points, money and time, and the sign to move |
| `EFFORT` | What the next effort level of the same model buys. `adds little` means: stay |
| `NEAREST` | Every pair misses the bar. This one comes closest, and the line says what it misses |

Quality is the success rate to expect on the benchmark that the first line names. Use it to compare pairs, not to predict your own task. Cost and time are per completed task, failed tries included. `~` marks an estimate, `≥` a pair that its benchmarks couldn't stretch, and `*` a score from a company that sells a competing model.

Exit 0 is a usable answer. So is exit 3, with a source missing or old: the notes name it, so say so when you report the choice. Exit 4 means that every pair misses the bar. Splitting the task or adding a check lets you lower it. If neither is possible, take `NEAREST` and tell the user what it misses. For exits 2 and 69, the error says what to change.

## 3. Doubt it where it says so

A note such as `one benchmark measured the pick` or `costs about the same` means that the data can't settle it. Look at the scores with `--evidence`, then decide by what is at stake:

- **Little:** take the pick. The sign to move up will tell you if it was wrong.
- **Much, or work that will run many times, or a task unlike every benchmark:** compare the finalists on your own task. Take three to ten real items whose right answer you can check. Run each one in your harness with the pick and with its rival, then count passes, cost and time. Work out the cost first from the ranking's figures, and ask the user before you spend more than a few dollars.

## 4. Apply it

Read the reference of the pick's lab before you set the level. Labs don't mean the same thing by `high`, and some map the level you ask for to another one. There is a file each for [Anthropic](references/anthropic.md), [OpenAI](references/openai.md), [Google](references/google.md), [xAI](references/xai.md), [Z.ai](references/zai.md), [DeepSeek](references/deepseek.md), and [Moonshot AI](references/moonshot.md).

Then set the pair where the work starts, such as the subagent's model field or the command's flag. In omp, a selector is `provider/id:level`, a role in `modelRoles` takes it, and `retry.fallbackChains` takes the fallback. The `extending-omp` skill, where it is installed, says which of omp's settings fits.

Start at the pick, and move to `NEXT UP` only when its sign appears. [Starting low and moving up after a failed check](https://arxiv.org/abs/2610.34491) did at least as well as a fixed top effort on every model and benchmark in that study. More effort can also lose tasks that less effort solves.

You are done when the pair is set and you have reported the choice in this form:

```text
<model> at <effort>: <quality, cost and time, and why that is enough>. Fallback: <pair>.
Moves to <pair> when <sign>. Set in <place>.
```

Choose again when the kind of task or the bar changes, or when a new model is out. The command fetches new data by itself.

## Install the command

`pick-model` needs Node 22.18 or later. When it isn't on `PATH`, run `scripts/pick-model.ts` from this skill's folder by its absolute path, or link it once:

```sh
ln -s "<this skill's folder>/scripts/pick-model.ts" ~/.local/bin/pick-model
```

It works without a key. A value for `ARTIFICIAL_ANALYSIS_API_KEY` comes from the environment, or else from the `.env.local` or `.env` of the current repo. With one, the command adds an independent index with measured costs and speeds for each effort level, often of models too new for the other sources. [A key is free](https://artificialanalysis.ai/data-api) for internal use, and what you publish from it must credit Artificial Analysis.

## Repair or extend it

Read [references/method.md](references/method.md) for how the ranking works, and to add a benchmark or a source. Change the skill's source repository, not an installed copy, which the next update replaces.
