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
| [bootstrap-project](skills/bootstrap-project/SKILL.md) | Settles a new or young project's foundation before coding: the real goal, researched best-practice choices, gotchas, and a rebuild call for a shaky existing repo, written into the repo as a foundation doc and ADRs. |
| [ci-events](skills/ci-events/SKILL.md) | Follows a change through GitHub Actions, from push to merge and rollout, and prints one JSON line per thing to act on, such as why a check failed. |
| [domain-language](skills/domain-language/SKILL.md) | Names a project's domain, researches its established terminology on the web, and only then reads the project and corrects everything agents read: `AGENTS.md`, skills, prompts, docs, the glossary and code comments. Works alongside Matt Pocock's `domain-modeling`, which defines new terms. |
| [expertise-first](skills/expertise-first/SKILL.md) | Makes sure every technology a piece of work touches has an expert agent skill in the repo before any planning or code. Fills gaps with the maker's own skills first (bundled in the package, or published by the maker), then trusted community skills from skills.sh, and builds new ones with `skill-creator` only where none exist. Keeps a coverage map in `docs/agents/expertise.md`. |
| [extending-omp](skills/extending-omp/SKILL.md) | Extends omp least-power first: picks among context, rule, skill, setting, agent, hook, extension, MCP, plugin, SDK or RPC for what the current setup cannot do. |
| [game-scripting-language](skills/game-scripting-language/SKILL.md) | Guides an agent from a gameplay example to a scripting language, with rules for what scripts can do, how the game runs them and how to test the result. |
| [homelab-project-onboarding](skills/homelab-project-onboarding/SKILL.md) | Brings a project repository onto Nick's homelab: CI on the self-hosted runners, its image built and delivered by Flux, and its app on the K3s cluster with private addresses, a Homepage tile, Gatus checks, and Vaultwarden secrets. |
| [red-phase](skills/red-phase/SKILL.md) | Writes the red phase of TDD for one slice: 1–3 failing tests in the exact test files a brief names, each red for its stated reason and committed, before any implementation. |
| [riff-with-me](skills/riff-with-me/SKILL.md) | Brainstorms with you in a loose, friendly conversation, and turns a chaotic brain dump into a solid written design: decisions with their reasons, and what is still open or parked. The relaxed counterpart to Matt Pocock's `grilling`. |
| [root-cause-fix](skills/root-cause-fix/SKILL.md) | Fixes a reported problem once, at its root: traces past the symptom, fixes every instance of the same mistake, adds a guard that fails if it comes back, and removes old workarounds. Works alongside Matt Pocock's `diagnosing-bugs` and `tdd`. |
