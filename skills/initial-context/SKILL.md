---
name: initial-context
description: Trims what an omp (oh-my-pi) session starts with, before the user's first message, to under 50,000 tokens.
disable-model-invocation: true
---

# Initial context

The **initial context** is everything omp sends before the user's first message: its prompt, rules, context files, skill list, tool schemas, MCP instructions and memory. Keep it under 50,000 tokens.

This number caps the quality of all your work here. Whatever the start takes is gone from the room you have to read, reason and check before compaction replaces your working memory with a summary. Every session and subagent pays for it on every turn, and rules that don't bear on the task draw attention from those that do. It grows a little with each addition, so nobody notices until someone trims it.

## When to trim

The warning at session start names the level. The user's question always gets its answer first.

| Level | Trim |
|---|---|
| `CRITICAL` | Before any other work, to under 50,000 tokens. Tell the user in one line that you are doing so. |
| `WARNING` | Beside the user's task, to under 50,000 tokens, before your last reply. |
| `Notice` | After the user's task: the one cheapest cut. |

When the user invoked this skill without a warning, trim now, to under 50,000 tokens.

You are authorized to make these cuts without asking, in this repository and in the user's own omp configuration. When an open pull request already trims the start, leave the work to that one.

## 1. Measure

Run these in the repository. Each prints characters, and a token is about 4 of them:

```sh
omp render-system | wc -c                  # the system prompt of a fresh session
omp render-system --no-skills | wc -c      # the difference is the skill list
omp render-system --no-project | wc -c     # the difference is the context files
omp render-system --no-rules | wc -c       # the difference is the rules
omp render-system --tool-prompts | wc -c   # the tool schemas, which come on top
```

`/context` shows the user the same split in tokens. Read `omp render-system` itself to see which sections are long.

**Done when** you have the size of each part, and the largest that holds something unused.

## 2. Cut

Start with that part, and work down until the start is lean. Prefer a cut in this repository's `.omp/config.yml`. A cut in `~/.omp/agent` changes every project, so make it there only for what no project needs.

| Part | Cut |
|---|---|
| Skill list | Hide the skills that this repository has no use for, as [the next section](#skills-by-use) says. |
| Context files | Delete what is said twice, and what an agent does anyway or finds by looking. Move what only some tasks need to a skill or a document, with a one-line pointer that says when to read it. Load the skill `writing-for-agents` first where it is installed. |
| MCP instructions and memory | Name the servers that this repository uses in `mcp.allowedServers`. For a server whose tools you need without its guide, set `instructions: false` in its entry. With Hindsight, lower `hindsight.mentalModelMaxRenderChars`. |
| Tool schemas | The same `mcp.allowedServers`, and switch off optional tools that this repository has no use for. `omp render-system --tool <name>` prints one tool's share. |
| System prompt and rules | Shorten the rules in `.omp/rules`, `~/.omp/agent/rules` and `RULES.md`, or give a rule a condition so that it loads only where it applies. The rest is omp's own: leave it. |

### Skills by use

`scripts/skill-use.ts` in this skill's folder counts, from omp's own session files, how many sessions of this repository loaded each listed skill. The least used come first:

```sh
<this skill's folder>/scripts/skill-use.ts --unused   # never used here
<this skill's folder>/scripts/skill-use.ts            # every listed skill, with its uses and its last one
```

Hide a skill without a use when the repository's technology and files don't call for it either: a few sessions prove little, and a skill for a rare but real task belongs here although nobody has needed it yet. Hide one with `- skill:<name>` under `disabledExtensions`, or name it under `skills.manualSkills` to keep it available by hand.

### Before you set a key

`omp://settings.md`, `omp://mcp-config.md` and `omp://context-files.md` have the keys. A project's list can replace the user's list instead of adding to it, so check that before you set one.

Every rule keeps its meaning, and every capability that this repository uses keeps working.

**Done when** the start is lean, or only parts that are in use remain.

## 3. Prove and ship

Run the commands of step 1 again. They start from the files on disk, so they already show the cut that your own session doesn't. Ship it the way this repository ships changes.

**Done when** the cuts are shipped, and your reply gives the size before and after, in tokens, with what you cut.
