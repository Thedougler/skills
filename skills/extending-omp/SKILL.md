---
name: extending-omp
description: Extends omp (oh-my-pi) with the least powerful mechanism that meets the need. Use when omp's current tools, skills, rules, hooks or settings cannot meet the user's objective; when configuring omp for a project from scratch; when choosing, adding or changing a context file, rule, skill, prompt template, TTSR, setting, model role, agent, Advisor, Prewalk, Vibe, custom tool, hook, extension, MCP server, plugin, SDK, RPC or ACP; or when embedding omp in a Bun/TypeScript app, a Python/Go/Rust host or an editor.
---

# Extending omp

Meet the user's objective with the **least power** that reaches it. Power is what a mechanism may do on the user's machine, plus what it costs on every turn.

omp changes with each release. This skill holds the judgement, and the docs hold every path, key, command, flag and type:

- **To compare mechanisms:** [Ways to extend omp](https://omp.sh/docs/extend). [llms.txt](https://omp.sh/llms.txt) lists every public page. The site can describe a newer release than the one that runs.
- **To build:** the docs of the running version, which win where the two disagree. `omp://` is their index. In a shell, `omp read omp://` prints it. Without either, open `https://github.com/can1357/oh-my-pi/tree/v<version>/docs` with the version from `omp --version`.

## Steps

### 1. Start from the need

Write down the objective, what omp already does towards it, and the gap in one sentence: "omp cannot yet …". Look for an existing answer in what this session has loaded, in the project's and the user's omp configuration, and in the docs index. Many gaps close with a built-in that is switched off, or with a skill, plugin or MCP server that someone already maintains.

**Done when** something that exists meets the objective (use it, report it and stop), or the gap names a requirement that each close candidate fails, with the reason.

### 2. Choose the mechanism and its reach

Take the first row that names what is missing:

| What is missing | Mechanism |
|---|---|
| A different value for behavior omp has | Setting |
| Something the model should **know** | For every task: context file. For one kind of file: rule. For one procedure: skill. After a recognizable mistake: stream rule (TTSR). When the user asks for it: prompt template |
| Someone else to **think** | Another model for the same work: model role. Its own context, instructions or tools: agent. Review at each step: Advisor. A strong model to start and a cheap one to finish: Prewalk. Long-lived parallel workers: Vibe |
| Something the model can **do** | A command it can already run, taught by a skill. Next, an MCP server, for an outside service, another language or several clients. Next, a custom tool, for a small action only omp needs |
| Something that **always happens**, whatever the model decides | Approval and interception settings. Next, a hook: code that runs on an event |
| Tools, hooks, commands and UI that work as one | Extension |
| A **program** that drives omp | For one answer: a headless run. In a Bun process: SDK. From another language or process: RPC. In an editor: ACP |

A plugin packages these for other installs. Choose the mechanism first, then a plugin if others need it.

Text steers the model; code and approval policy bind it. Enforce a limit that must hold before the side effect, and let text explain it.

Then settle the reach: this project, or this user everywhere. Check whether subagents and headless runs need it too, because they don't inherit everything the main session loads. Where contributors use several agents, prefer a format that all of them read.

**Done when** you can state the mechanism, its reach, and why anything less powerful falls short.

### 3. Read its current page, then build

Read the mechanism's page before you write anything. Where the docs offer several ways in, take the most public: documented configuration and protocols, then the package's root exports, then the documented extension API. Internal files move without notice.

- **Authority:** in-process code runs with the user's full privileges, and an approval asks without containing. Give a tool typed inputs, a declared approval level, and bounds on paths, hosts, sizes and time. Give a reviewing agent read-only tools.
- **Trust:** omp loads a project's configured code without asking. Read hooks, tools, servers and plugins before you rely on them. A marketplace listing is no review.
- **Secrets:** reference credentials through omp's own login and secret handling, and keep their values out of committed files, logs and anything the model sees.
- **Cost:** always-loaded text and tool descriptions are paid for on every turn, and each extra agent pays for its own context. Load on demand what only some tasks need.
- **Hot paths:** code on an event returns at once for events it doesn't handle.
- **Thin adapter:** keep omp's types at the edge and your logic in plain, tested functions, so an API change touches one file.
- **Existing configuration:** change only the keys you need, and check which scope a command writes to before you run it.

**Done when** every name you used appears in the running version's docs or types, and each point above that applies is met.

### 4. Prove it in a fresh process

Much of the configuration loads when a session starts, so your own session can still show the old state. Start a new process where the change should work, such as `omp -p "<prompt that needs the change>"`. If your instructions don't let you start one, ask the user to run it. For anything that fires on a condition, show one case that fires and one near miss that passes.

Then return to the objective and meet it with the new capability.

**Done when** the fresh run's output shows the objective met through the new mechanism, and your report quotes it and names the files you changed.

## Configuring a project from scratch

omp works without configuration, so every file needs a reason. List the project's needs before any mechanism: what every task must know, which procedures recur, which services it reaches, which actions to block or confirm, and which work needs another model. Check what omp already reads from the project's files for other agents. Then take each need through the steps, the context file first. Commit what the project needs, and leave personal preferences in the user's configuration.

Leave the rest until real work shows the need: a mistake that repeats, or a procedure explained twice.

**Done when** every need has its mechanism or a reason to go without, every file traces to a need, and one fresh run completes a typical task of the project.
