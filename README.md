# skills

Agent skills I've written for my own work, packaged for
[skills.sh](https://skills.sh). They work with Claude Code, Codex, Cursor and
the other agents that `npx skills` supports.

## Install

```bash
npx skills add Thedougler/skills -g -s '*' -y
```

That installs every skill for your user. To see what's here first, or to pick
one:

```bash
npx skills add Thedougler/skills --list
npx skills add Thedougler/skills -g -s <skill-name> -y
```

Update with `npx skills update -g`.

This repository is published from a private one, so issues and pull requests
are off.

## Skills

| Skill | What it does |
|---|---|
| [`3d-router`](skills/3d-router/SKILL.md) | Picks the Blender skills for a 3D task, from modelling to export and reconstruction from references, and says which running Blender to use. It routes to [`RobLe3/cc-blender-skill`](https://github.com/RobLe3/cc-blender-skill). |
| [bootstrap-project](skills/bootstrap-project/SKILL.md) | Settles a new or young project's foundation before coding: the real goal, researched best-practice choices, gotchas, and a rebuild call for a shaky existing repo, written into the repo as a foundation doc and ADRs. Fits a repo made from a template to the project, and rewrites its default README and `AGENTS.md`. Then sets up your coding agent for it (instructions, skills, tools, permissions, environment and hooks) from its current docs, and has a fresh agent prove the setup. Ends with an interview about what the project should achieve next. |
| [choosing-next-issue](skills/choosing-next-issue/SKILL.md) | Has an agent choose its next Forgejo issue with a script instead of by hand. The script takes the issues labelled `ready-for-agent` that nothing blocks, and oh-my-pi's judge model picks one. The agent then completes it with [poteto-mode](skills/poteto-mode/SKILL.md). |
| [ci-events](skills/ci-events/SKILL.md) | Follows a change through GitHub Actions or Forgejo Actions, from push to merge and rollout, and prints one JSON line per thing to act on, such as why a check failed. |
| [ci-report](skills/ci-report/SKILL.md) | Reports how fast CI and delivery are in one Forgejo repository or in all of them. It shows where a change waits and what each job and task costs, with trends. |
| [domain-language](skills/domain-language/SKILL.md) | Names a project's domain, researches its established terminology on the web, and only then reads the project and corrects everything agents read: `AGENTS.md`, skills, prompts, docs, the glossary and code comments. Works alongside [domain-modeling](skills/domain-modeling/SKILL.md), which defines new terms. |
| [domain-modeling](skills/domain-modeling/SKILL.md) | Builds and sharpens a project's glossary and ADRs while you design. A copy of [Matt Pocock's skill](https://github.com/mattpocock/skills) that treats an ADR as a living document: one page for each topic, corrected where it stands. |
| [expertise-first](skills/expertise-first/SKILL.md) | Makes sure every technology a piece of work touches has an expert agent skill in the repo before any planning or code. Fills gaps with the maker's own skills first (bundled in the package, or published by the maker), then trusted community skills from skills.sh, and builds new ones with `skill-creator` only where none exist. Keeps a coverage map in `docs/agents/expertise.md`. |
| [extending-omp](skills/extending-omp/SKILL.md) | Extends omp least-power first: picks among context, rule, skill, setting, agent, hook, extension, MCP, plugin, SDK or RPC for what the current setup cannot do. |
| [`forgejo`](skills/forgejo/SKILL.md) | Gives agents `gh`'s commands on Forgejo with one command, `forge`. It adds attachments, parents, blockers, issue forms, the logs of failed jobs and a dry run to [`fgj`](https://codeberg.org/romaintb/fgj). |
| [game-scripting-language](skills/game-scripting-language/SKILL.md) | Guides an agent from a gameplay example to a scripting language, with rules for what scripts can do, how the game runs them and how to test the result. |
| [godot-project-standards](skills/godot-project-standards/SKILL.md) | Brings a Godot 4 game repo to professional standard and keeps its design. It audits the whole repo, then fixes the findings in order of risk. The tests, lint and CI it adds catch the same mistakes later. Also sets up a new game's repo. |
| [grilling](skills/grilling/SKILL.md) | Stress-tests a plan or an idea with rounds of questions until nothing is left open. A copy of [Matt Pocock's skill](https://github.com/mattpocock/skills) that asks through the `ask` tool of oh-my-pi. |
| [homelab-project-onboarding](skills/homelab-project-onboarding/SKILL.md) | Moves a project repository onto Nick's homelab. Its CI runs on the self-hosted runners, and Flux delivers its image. The app gets private addresses, a Homepage tile, Gatus checks and Vaultwarden secrets on the K3s cluster. |
| [`implement`](skills/implement/SKILL.md) | Builds what a spec or tickets describe, test-first, then reviews the result. A copy of [Matt Pocock's skill](https://github.com/mattpocock/skills) that agents can also load by themselves. |
| [initial-context](skills/initial-context/SKILL.md) | Trims what an oh-my-pi session starts with to under 50,000 tokens, so that the agent has more room to reason before compaction. It says which skills agents used in the repository so far. Only you or an extension loads it. |
| [labeling-issues](skills/labeling-issues/SKILL.md) | Labels the open issues of a Forgejo repository with a script: the effort each needs (`p0` to `p3`), its type and state, `too-big` and `stale`. Oh-my-pi's judge model makes the choices, so no agent has to read the issues. |
| [marketing-router](skills/marketing-router/SKILL.md) | Picks the marketing skills for a task, such as pricing, copy, SEO or ads. It routes to [`coreyhaines31/marketingskills`](https://github.com/coreyhaines31/marketingskills). |
| [model-selection](skills/model-selection/SKILL.md) | Picks the leanest model and effort level that completes a task. Its command ranks every pair from live benchmarks, prices and speeds, by what a completed task costs, and names a fallback and the next step up. Works in omp or with a list of your own models. |
| [project-commands](skills/project-commands/SKILL.md) | Runs tests, lint and probes through the commands a project already has, and improves them when the same friction returns. Shows how to spot a green run that skipped the test you meant. Worked examples cover mise, just, make, monorepos, dev containers and worktrees. |
| [red-phase](skills/red-phase/SKILL.md) | Writes the red phase of TDD for one slice, before the code exists. It commits one to three failing tests in the exact test files a brief names, each red for its stated reason. |
| [riff-with-me](skills/riff-with-me/SKILL.md) | Turns a chaotic brain dump into a solid written design, in conversation with a senior mentor. The mentor recommends the best known way and says why, after a web search when it isn't sure. The design records each decision with its reason, and what is still open or parked. Works with Matt Pocock's skills where they are installed, such as `prototype` during the conversation and `to-spec` after it. |
| [root-cause-fix](skills/root-cause-fix/SKILL.md) | Fixes a reported problem once, at its root. It looks for the cause behind the symptom and for the same mistake elsewhere. A guard then fails if the problem comes back, and old workarounds go. Works alongside Matt Pocock's `diagnosing-bugs` and `tdd`. |
| [web-router](skills/web-router/SKILL.md) | Picks the skills for a website or web app from what the project is built with and what you ask for: design, motion, components, accessibility, TypeScript, browser tests and hosting. |

## pstack

A set of skills for rigorous agent work in [oh-my-pi](https://omp.sh/) (omp), which refer to each other. They need omp,
[Node.js](https://nodejs.org/) for `setup-pstack`, and [Bun](https://bun.sh/) for the scripts of `poteto-mode`. `statechart` runs on either, and installs its model checker with [mise](https://mise.jdx.dev/). Install them all, run `/skill:setup-pstack` once to choose
models, and start a task with `/skill:poteto-mode`. `/skill:poteto-help` says which skill fits a question.

| For | Skills |
|---|---|
| Starting a task | [poteto-mode](skills/poteto-mode/SKILL.md) picks the playbook for the work and follows it to a verified result. [poteto-help](skills/poteto-help/SKILL.md) explains the set, and [setup-pstack](skills/setup-pstack/SKILL.md) recommends a model for each role and agent. |
| Understanding | [how](skills/how/SKILL.md), [why](skills/why/SKILL.md), [blast-radius](skills/blast-radius/SKILL.md), [recall](skills/recall/SKILL.md), [ketchup](skills/ketchup/SKILL.md), [ketchup-video](skills/ketchup-video/SKILL.md), [in-your-own-words](skills/in-your-own-words/SKILL.md), [pstack-teach](skills/pstack-teach/SKILL.md), [bro](skills/bro/SKILL.md) |
| Design | [architect](skills/architect/SKILL.md), [arena](skills/arena/SKILL.md), [swarm](skills/swarm/SKILL.md), [figure-it-out](skills/figure-it-out/SKILL.md), [sharpen](skills/sharpen/SKILL.md), [reframe](skills/reframe/SKILL.md), [orchestrate-omp](skills/orchestrate-omp/SKILL.md) |
| Building | [pstack-tdd](skills/pstack-tdd/SKILL.md), [typescript-best-practices](skills/typescript-best-practices/SKILL.md), [benchmark-checklist](skills/benchmark-checklist/SKILL.md), [show-me-your-work](skills/show-me-your-work/SKILL.md), [make-bot-ui](skills/make-bot-ui/SKILL.md) |
| Review | [interrogate](skills/interrogate/SKILL.md), [no-comments](skills/no-comments/SKILL.md), [fable-deslop](skills/fable-deslop/SKILL.md) |
| Proof | [create-verification-skill](skills/create-verification-skill/SKILL.md), [maintain-verification-skill](skills/maintain-verification-skill/SKILL.md), [create-formal-verification-skill](skills/create-formal-verification-skill/SKILL.md), [maintain-formal-verification-skill](skills/maintain-formal-verification-skill/SKILL.md), [statechart](skills/statechart/SKILL.md) |
| Writing | [unslop](skills/unslop/SKILL.md), [technical-writing](skills/technical-writing/SKILL.md) |
| Improving your agents | [automate-me](skills/automate-me/SKILL.md), [correct](skills/correct/SKILL.md), [reflect](skills/reflect/SKILL.md), [no-prose](skills/no-prose/SKILL.md) |
| Principles | 24 skills named `principle-*`, one rule each. The playbooks of `poteto-mode` refer to them. |

The set is adapted from [`dsebban/skills`](https://github.com/dsebban/skills) by Daniel Sebban, which adapts
[pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan. It is up to date with pstack 0.15.51, commit
[`aa9d1df`](https://github.com/cursor/plugins/tree/aa9d1df/pstack). `orchestrate-omp` started as
[`orchestrate`](https://github.com/provencher/codex-skills/tree/main/orchestrate) by Eric Provencher. All of it is under
the MIT license, and each skill's folder has the notice in `LICENSE`.
