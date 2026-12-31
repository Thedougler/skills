---
name: poteto-help
description: Guides users through pstack setup on omp, /skill:poteto-mode, and picking the skill, playbook, or principle for a task. Type /skill:poteto-help with a question.
disable-model-invocation: true
---

# Poteto help

Answer the user's question about pstack, hand them a prompt they can send, and link the file the answer came from. For a help question, don't start the work. The user asked how, and a pstack run spends real tokens, so let them send the prompt.

A message that asks for work, such as "use pstack to fix this bug", is not a help question. Read the **poteto-mode** skill (`skill://poteto-mode`), do the work under it, and mention once that `/skill:poteto-mode` has to be typed again for each new task.

This file maps questions to the skills that hold the answers. Those files own the details. Read the file you route to before you quote it, and trust it when it disagrees with this map. Every skill below is addressed as `skill://` followed by its directory name, which omp resolves for you. The user types the same skill as `/skill:` followed by that name. Give the user the file's public copy too: `https://github.com/Thedougler/skills/blob/main/skills/` followed by the skill's directory and `SKILL.md`, or the path of the reference or playbook inside it.

## Find out what they need

Infer the need from the message and the conversation. A named situation, such as "which skill reviews a PR?", goes straight to its section. If the need is still unclear, ask one multiple-choice question with the `ask` tool and these options, then answer only the section they pick:

- Get set up
- Start a task with `/skill:poteto-mode`
- Pick a skill for a situation
- Fix a run that went wrong
- Make pstack my own

Check the state that changes the answer, and mention it only when it does:

- No `modelRoles` or `task.agentModelOverrides` in the active profile's `config.yml` (`~/.omp/agent/config.yml` by default) means every role and agent uses omp's own defaults.
- No `verify-*` skill or other app harness in the project means agents have no scripted way to drive the app. Mention `/skill:create-verification-skill` when the question is about proving a change works.
- No formal verification skill in the project means no property is checked past what tests reach. Mention `/skill:create-formal-verification-skill` when the question is about a race, an invariant, or another case tests rarely hit. When one exists and the code it covers changed after the commit it records as last in sync, mention `/skill:maintain-formal-verification-skill` if the question touches that code.

When the model configuration is missing and it matters, ask whether the user wants to pick a model for each role and agent now. It matters when the user is new, the question is about setup or cost, or the answer depends on which models run. Ask at most once per chat. If the need is also unclear, ask both questions together. Offer two choices:

- Now: give them `/skill:setup-pstack` to type, and answer their question too.
- Later: answer their question, and add one line saying every role and agent keeps its default model until they run `/skill:setup-pstack`.

## Get set up

1. Install the skills with `npx skills add Thedougler/skills -g -s '*' -y`, the command in the repository's `README.md`. omp discovers them when a session starts, so start a new one.
2. Run `/skill:setup-pstack` (`skill://setup-pstack`). It recommends a model for each role and agent, shows where the current setting differs and why, and writes only what the user picks, as `modelRoles` and `task.agentModelOverrides` in the active profile's `config.yml`. It never touches omp's `judge` role. Then it offers once each to generate a verification skill and a formal verification skill for the project, unless the project already has one.
3. Start a real task with `/skill:poteto-mode`, a goal, and a check that can pass or fail.

Installing changes nothing until the user invokes a skill. Offer to word their first prompt with them, per `skill://poteto-help/references/prompting.md`.

When the question is about how a playbook starts, briefs, messages, or collects subagents, point at the Delegation section of `skill://poteto-mode`.

If cost is the worry, say where the tokens go and how to spend fewer. pstack spends extra tokens on subagents and review panels. Rerun `/skill:setup-pstack` and pick cheaper models or lower reasoning effort. Work on an unset `task` role runs on the session's model, which costs less when the session runs a cheaper model. Save `/skill:poteto-mode` for work that needs rigor.

## Start a task with `/skill:poteto-mode`

`/skill:poteto-mode` matches the task to a playbook, copies the playbook's steps into the todo list, and runs the other skills as the steps need them. A good prompt states the goal and how to tell it's done. It doesn't list skills, because a hand-written sequence tends to drop or reorder steps the playbook would keep. Read `skill://poteto-help/references/prompting.md` before you help word one.

Typing `/skill:poteto-mode` attaches the skill to that message. It fades as the chat moves on, so start each new task with `/skill:poteto-mode`. Follow-ups such as "continue" work while the task is still in context. Mid-chat, "new task" makes the mode match a fresh playbook.

To get the same style from a subagent, have its brief say to read `skill://poteto-mode` and work in that style without running a playbook. The Delegation section of that skill has the rest of the brief.

## Pick a skill

The default answer is `/skill:poteto-mode`, which runs most of the others when its steps need them. Name a skill directly when the user wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do any non-trivial task with rigor | `/skill:poteto-mode` (`skill://poteto-mode`) |
| Check that the agent understood their goal and the problem before it starts | `/skill:in-your-own-words` (`skill://in-your-own-words`) |
| Get a prompt rewritten deeper, not bigger, before sending it: what a top professional would add, their raw material and methods, and an outside check. It returns the prompt and doesn't do the task | `/skill:sharpen` (`skill://sharpen`) |
| Learn the expert words for what they're building, including words borrowed from neighboring fields, with every cited source checked, and get their description rewritten with them | `/skill:reframe` (`skill://reframe`) |
| Know how code works now, or where new code should live | `/skill:how` (`skill://how`) |
| Know why code is shaped this way, or where a number came from | `/skill:why` (`skill://why`) |
| Understand a change or subsystem, explained plainly | `/skill:pstack-teach` (`skill://pstack-teach`) |
| Catch up on their own recent work on a topic | `/skill:recall` (`skill://recall`) |
| Catch up on what changed in this chat since their last message, in plain words and small visuals, with every item waiting on them listed and decidable from the reply alone | `/skill:ketchup` (`skill://ketchup`) |
| Catch up like `/skill:ketchup`, in a short subtitled video of slides, with the waiting calls as text under it | `/skill:ketchup-video` (`skill://ketchup-video`) |
| Know what a small diff could break outside itself | `/skill:blast-radius` (`skill://blast-radius`) |
| Settle types and module shape before code that crosses a function boundary | `/skill:architect` (`skill://architect`) |
| Get several attempts at one brief, merged into the best one | `/skill:arena` (`skill://arena`) |
| Run parallel checks over slices, or race workers, as parallel subagents | `/skill:swarm` (`skill://swarm`) |
| Have different models try to break a diff or a design, and keep only the findings that a run proves | `/skill:interrogate` (`skill://interrogate`) |
| Shrink an oversized patch to its smallest root-cause edit, reviewed by every configured Oracle lane | `/skill:fable-deslop` (`skill://fable-deslop`) |
| Fix a bug test-first when a cheap local test exists | `/skill:pstack-tdd` (`skill://pstack-tdd`) |
| Apply TypeScript rules to `.ts` or `.tsx` work | `/skill:typescript-best-practices` (`skill://typescript-best-practices`) |
| Strip comments before review, using a reviewer that didn't write them | `/skill:no-comments` (`skill://no-comments`) |
| Clean AI tells out of prose | `/skill:unslop` (`skill://unslop`) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | `/skill:technical-writing` (`skill://technical-writing`) |
| Hear the last reply again in plain words | `/skill:bro` (`skill://bro`) |
| Give agents a scripted way to drive the app and prove behavior | `/skill:create-verification-skill` (`skill://create-verification-skill`) |
| Bring a verification skill and its feature map back in line with the app | `/skill:maintain-verification-skill` (`skill://maintain-verification-skill`) |
| Formally verify a race, invariant, or other property that tests rarely reach | `/skill:create-formal-verification-skill` (`skill://create-formal-verification-skill`) |
| Bring a formal verification back in line after the code it covers changed, and learn whether a failure is drift or a bug | `/skill:maintain-formal-verification-skill` (`skill://maintain-formal-verification-skill`) |
| Show a TLA+ model or a Lean 4 proof as Mermaid charts, with the shortest path to each rule break or unproven gap | `/skill:statechart` (`skill://statechart`) |
| Vet a performance number before reporting or acting on it | `/skill:benchmark-checklist` (`skill://benchmark-checklist`) |
| Run a large or cross-cutting change, or one to review after stepping away | `/skill:figure-it-out` (`skill://figure-it-out`) |
| Keep a decision log during a run, and review it afterward | `/skill:show-me-your-work` (`skill://show-me-your-work`) |
| Pick a model for each role and agent | `/skill:setup-pstack` (`skill://setup-pstack`) |
| Turn their own working habits into a personal mode skill | `/skill:automate-me` (`skill://automate-me`) |
| Turn what a finished task taught into skill edits | `/skill:reflect` (`skill://reflect`) |
| Stop agents from repeating the same mistakes in this repo | `/skill:correct` (`skill://correct`) |
| Audit agent-facing prose, replace enforceable rules with code and checks, and prune the rest by blinded ablation | `/skill:no-prose` (`skill://no-prose`) |
| Build a page whose buttons hand a click to an agent through a local server | `/skill:make-bot-ui` (`skill://make-bot-ui`) |
| Coordinate parallel scouts, scoped workers, and specialist reviews on omp | `/skill:orchestrate-omp` (`skill://orchestrate-omp`) |
| Find their way around pstack | `/skill:poteto-help` |

The `pstack-` prefix keeps `pstack-tdd` and `pstack-teach` apart from other skills named `tdd` and `teach`.

If a skill directory next to this one is missing from the table, read its frontmatter and route by its description. The `principle-*` directories are covered under principles below.

Close calls:

- `/skill:how` explains what the code does. `/skill:why` explains the reasons. `/skill:pstack-teach` runs one or both and explains the result plainly.
- `/skill:arena` gives every worker the same brief and merges the best parts. `/skill:swarm` splits work into slices or a race and returns one report.
- `/skill:interrogate` reviews the diff. `/skill:blast-radius` looks for breakage outside the diff and proves the one fact that makes the change safe.
- `/skill:recall` rebuilds context across recent sessions. `/skill:ketchup` covers only this chat since the user's last message. Resuming one specific session or branch is the Session pickup playbook.
- `/skill:figure-it-out` designs one rigorous run. The Autonomous run playbook drives one task to a finish condition.
- `/skill:orchestrate-omp` runs one coordinated batch of subagents.
- `/skill:correct` starts from recurring agent mistakes and encodes fixes. `/skill:no-prose` audits existing docs, rules, and skills top-down and deletes prose that fails blinded ablation.

Not in pstack:

- No skill drives an app by itself. omp's own tools do: `bash` for a CLI, a named `bash` service for a TUI or server (`write proc://<name>` sends its input), and the `eval` tool's `browser` object for a web UI. Native desktop UI goes through the `eval` tool's `computer` object when the setting `computer.enabled` is on (it is off by default), and otherwise through `cua-driver` or `peekaboo` when installed.
- `/skill:fable-deslop` covers a code diff only when `rpce-cli` is configured. `/skill:unslop` covers prose.
- `/loop` is an omp command. Give it `--while` or `--until` with a command that can pass or fail.
- pstack has no command that creates a skill. The authoring-a-skill playbook (`skill://poteto-mode/playbooks/authoring-a-skill.md`) and `omp://skills.md` cover it.
- pstack has no `/orchestrate` skill. If the slash menu shows `/orchestrate`, something else provides it.

## Playbooks and principles

Playbooks are step lists inside `/skill:poteto-mode`, not skills, so they have no `/skill:` command. Inside `/skill:poteto-mode`, describing the task picks one, and these phrases name one directly:

- "babysit this pr" or "check on pr 123" runs Babysit. It drives the PR to merge-ready and stops there. It doesn't merge unless the user asks to merge, land, or ship.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "autopilot, don't merge" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

Without `/skill:poteto-mode`, a phrase such as "babysit this pr" can match a different installed skill for the same job instead. The Playbooks section of `skill://poteto-mode` lists every playbook.

pstack has no planning skill. omp's plan mode (`/plan`) works alongside it. For work that spans phases or stacked PRs, asking `/skill:poteto-mode` for a plan runs the Multi-phase plan playbook (`skill://poteto-mode/playbooks/multi-phase-plan.md`), which writes the plan and doesn't implement it. For a design question, the Prototype playbook or `/skill:architect` settles it in code first.

Principles are one-rule skills that `/skill:poteto-mode` reads and cites in its replies. The user rarely invokes one. They steer with the names instead, as in "apply prove it works. show me the real output." Typing `/skill:` followed by a principle's directory name, such as `/skill:principle-prove-it-works`, still loads one on demand. Every principle is a `principle-*` directory in the repository.

## Fix a run that went wrong

| Symptom | Fix |
|---|---|
| The skill stopped applying after a few turns | It attaches to one message. Start each task with `/skill:poteto-mode`. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A new model choice had no effect | Ask `/skill:setup-pstack` to show the current state. It writes to the active profile's `config.yml`, so check that the session runs that profile. Subagents started after the change use it. For the session's own model, start a new session. |
| Runs cost more than expected | See the cost paragraph under Get set up. |
| A skill didn't load on its own | Most pstack skills set `disable-model-invocation: true`, which hides them from the agent's skill list. They load when the user types `/skill:<name>` or when `/skill:poteto-mode` runs them, and it doesn't run every skill. |
| Parallel agents overwrote each other | Give each agent its own worktree or branch. When `task.isolation.enabled` is on, set `isolated` on the task item. |
| An overnight run moved but finished nothing | `/loop --until` needs a check that can pass or fail, not a duration. |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle (`skill://principle-prove-it-works`). |

For a run that drifts, `skill://poteto-help/references/prompting.md` has one-line steers and `skill://poteto-help/references/recipes.md` has the recipes worth copying.

## Make pstack my own

- `/skill:automate-me` (`skill://automate-me`) drafts a personal mode skill from the user's own history, to use alongside `/skill:poteto-mode`.
- `/skill:reflect` (`skill://reflect`) after a session turns its lessons into skill edits the user approves.
- `/skill:poteto-mode write a skill for <workflow>` runs the authoring playbook. The eval playbook tests a skill change blind.
- Fix a misbehaving skill in its own PR, not inside the feature work where it went wrong.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from `skill://poteto-help/references/recipes.md` when one fits, then the link to that file. Keep it short unless the user asked for the whole map.
