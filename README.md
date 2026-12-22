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

## Editing the skills on your own machine

`scripts/link-local.sh` makes `~/.agents/skills` and a clone of this repo the
same thing. It clones the repo itself (to `~/.agents/skills-repo`, or
`SKILLS_REPO_DIR`), backs up `~/.agents/skills`, moves the skills named in
`audit/keep.txt` into the clone and links every skill in the clone back, so an
edit in either place is a change in the repo. Its header lists what it never
does, and `DRY_RUN=1` prints what it would do. On a machine set up this way,
update with `git pull` in the clone rather than `npx skills add`, which
replaces the links with copies.

## Checking a skill

`node scripts/validate.mjs` checks every `skills/<name>/SKILL.md` the way
`npx skills add` needs it: YAML frontmatter with a `name` (lowercase letters,
digits and hyphens) that matches its folder and is unique, and a
`description`.
A skill folder that is a symlink inside `skills/` is checked like a real one,
and a symlink that points nowhere is an error (`broken symlink`).
Run it from the repo root before you push a skill change.

`scripts/setup.sh` installs what the checks need, and `mise run ci` runs every
check CI runs: the validator, its own tests, the `npx skills` listing, and the
checks every project shares (Markdown, shell, workflows and a secret scan). Each
is a `ci:<name>` task, and CI runs only the ones a change touches.

## Skills

| Skill | What it does |
|---|---|
| [bootstrap-project](skills/bootstrap-project/SKILL.md) | Settles a new or young project's foundation before coding: the real goal, researched best-practice choices, gotchas, and a rebuild call for a shaky existing repo, written into the repo as a foundation doc and ADRs. |
| [ci-events](skills/ci-events/SKILL.md) | Watches GitHub Actions in the background and streams CI events as JSON, in place of `gh run watch`, `gh pr checks --watch` or a poll loop. |
| [expertise-first](skills/expertise-first/SKILL.md) | Makes sure every technology a piece of work touches has an expert agent skill in the repo before any planning or code. Fills gaps with the maker's own skills first (bundled in the package, or published by the maker), then trusted community skills from skills.sh, and builds new ones with `skill-creator` only where none exist. Keeps a coverage map in `docs/agents/expertise.md`. |
| [extending-omp](skills/extending-omp/SKILL.md) | Extends omp least-power first: picks among context, rule, skill, setting, agent, hook, extension, MCP, plugin, SDK or RPC for what the current setup cannot do. |
| [homelab-project-onboarding](skills/homelab-project-onboarding/SKILL.md) | Brings a project repository onto Nick's homelab: CI on the self-hosted runners, its image built and delivered by Flux, and its app on the K3s cluster with private addresses, a Homepage tile, Gatus checks, and Vaultwarden secrets. |
| [red-phase](skills/red-phase/SKILL.md) | Writes the red phase of TDD for one slice: 1–3 failing tests in the exact test files a brief names, each red for its stated reason and committed, before any implementation. |
| [root-cause-fix](skills/root-cause-fix/SKILL.md) | Fixes a reported problem once, at its root: traces past the symptom, fixes every instance of the same mistake, adds a guard that fails if it comes back, and removes old workarounds. Works alongside Matt Pocock's `diagnosing-bugs` and `tdd`. |
