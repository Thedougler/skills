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
| [bootstrap-project](skills/bootstrap-project/SKILL.md) | Settles a new or young project's foundation before coding: the real goal, researched best-practice choices, gotchas, and a rebuild call for a shaky existing repo, written into the repo as a foundation doc and ADRs. Fits a repo made from a template to the project, and rewrites its default README and `AGENTS.md`. Then sets up your coding agent for it (instructions, skills, tools, permissions, environment and hooks) from its current docs, and has a fresh agent prove the setup. Ends with an interview about what the project should achieve next. |
| [choosing-next-issue](skills/choosing-next-issue/SKILL.md) | Has an agent choose its next Forgejo issue with a script instead of by hand. The script takes the issues labelled `ready-for-agent` that nothing blocks, and oh-my-pi's judge model picks one. |
| [ci-events](skills/ci-events/SKILL.md) | Follows a change through GitHub Actions or Forgejo Actions, from push to merge and rollout, and prints one JSON line per thing to act on, such as why a check failed. |
| [domain-language](skills/domain-language/SKILL.md) | Names a project's domain, researches its established terminology on the web, and only then reads the project and corrects everything agents read: `AGENTS.md`, skills, prompts, docs, the glossary and code comments. Works alongside Matt Pocock's `domain-modeling`, which defines new terms. |
| [expertise-first](skills/expertise-first/SKILL.md) | Makes sure every technology a piece of work touches has an expert agent skill in the repo before any planning or code. Fills gaps with the maker's own skills first (bundled in the package, or published by the maker), then trusted community skills from skills.sh, and builds new ones with `skill-creator` only where none exist. Keeps a coverage map in `docs/agents/expertise.md`. |
| [extending-omp](skills/extending-omp/SKILL.md) | Extends omp least-power first: picks among context, rule, skill, setting, agent, hook, extension, MCP, plugin, SDK or RPC for what the current setup cannot do. |
| [game-scripting-language](skills/game-scripting-language/SKILL.md) | Guides an agent from a gameplay example to a scripting language, with rules for what scripts can do, how the game runs them and how to test the result. |
| [godot-project-standards](skills/godot-project-standards/SKILL.md) | Brings a Godot 4 game repo to professional standard and keeps its design. It audits the whole repo, then fixes the findings in order of risk. The tests, lint and CI it adds catch the same mistakes later. Also sets up a new game's repo. |
| [grilling](skills/grilling/SKILL.md) | Stress-tests a plan or an idea with rounds of questions until nothing is left open. A copy of [Matt Pocock's skill](https://github.com/mattpocock/skills) that asks through the `ask` tool of oh-my-pi. |
| [homelab-project-onboarding](skills/homelab-project-onboarding/SKILL.md) | Moves a project repository onto Nick's homelab. Its CI runs on the self-hosted runners, and Flux delivers its image. The app gets private addresses, a Homepage tile, Gatus checks and Vaultwarden secrets on the K3s cluster. |
| [`implement`](skills/implement/SKILL.md) | Builds what a spec or tickets describe, test-first, then reviews the result. A copy of [Matt Pocock's skill](https://github.com/mattpocock/skills) that agents can also load by themselves. |
| [model-selection](skills/model-selection/SKILL.md) | Picks the leanest model and effort level that completes a task. Its command ranks every pair from live benchmarks, prices and speeds, by what a completed task costs, and names a fallback and the next step up. Works in omp or with a list of your own models. |
| [project-commands](skills/project-commands/SKILL.md) | Runs tests, lint and probes through the commands a project already has, and improves them when the same friction returns. Shows how to spot a green run that skipped the test you meant. Worked examples cover mise, just, make, monorepos, dev containers and worktrees. |
| [red-phase](skills/red-phase/SKILL.md) | Writes the red phase of TDD for one slice, before the code exists. It commits one to three failing tests in the exact test files a brief names, each red for its stated reason. |
| [riff-with-me](skills/riff-with-me/SKILL.md) | Brainstorms with you in a loose, friendly conversation that turns a chaotic brain dump into a solid written design. The design records each decision with its reason, and what is still open or parked. The relaxed counterpart to Matt Pocock's `grilling`. |
| [root-cause-fix](skills/root-cause-fix/SKILL.md) | Fixes a reported problem once, at its root. It looks for the cause behind the symptom and for the same mistake elsewhere. A guard then fails if the problem comes back, and old workarounds go. Works alongside Matt Pocock's `diagnosing-bugs` and `tdd`. |
