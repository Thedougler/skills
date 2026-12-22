# AGENTS.md

## Project overview

Nick's agent skills. This repository is private; each merge to `main` publishes the paths in `.github/mirror-paths` to
the public `Thedougler/skills`, which `npx skills add Thedougler/skills` installs from. Each folder in `skills/` is one skill, and its
`SKILL.md` is what an agent reads. `README.md` lists them, and
`docs/development.md` says how to edit and check them on your own machine.

## Development commands

```sh
mise run setup   # tools, dependencies and agent skills; `scripts/setup.sh` where mise is missing
mise run ci      # every check; `mise run ci:<name>` runs one
```

## The standard tasks

Every project has `mise run setup`, `build`, `lint`, `test`, `fmt` and `ci`, and `dev` where there is something to run.
CI, image builds, hooks and the software factory call the same names, so put a new command in its task, then call the
task. The [README of `Thedougler/repo-template`](https://github.com/Thedougler/repo-template#the-standard-tasks) says how
to extend one.

In a Coder workspace, the dev container, a factory run or a Claude Code cloud session, setup has already run. When
something is missing, [declare it](https://github.com/Thedougler/repo-template#setup), so that `mise run setup` installs
it everywhere.

Each check is a `ci:<name>` task in `mise.toml` that lists every file it reads as `sources`: CI runs only the checks a
change touches, so a missing source is a check that silently does not run. CI itself is shared by every project and
changed in `Thedougler/repo-template`, as are the other files `README.md` there lists as the template's.

## Verification

- Run the checks for what you changed, once: `mise run ci:<name>`. Rerun one only when its inputs changed or it failed.
  CI runs the rest.
- For a bug that is hard to reproduce or a risky change, check as much as you need to.
- In a project with a UI, look at the rendered result (a screenshot) before you call it done.
- Do what was asked. List other work worth doing at the end, and leave it.

This project's own checks go below this line.

- Everything in `skills/` and `README.md` is public. Name no machine, private address or private domain there: the
  `mirror` check fails on one (`docs/services/public-mirror.md` in `Thedougler/homelab-ops`).
- For a changed skill, run `mise run ci:validate`: `npx skills` skips a skill whose frontmatter is wrong.

## Delivery

Every change lands through a pull request whose CI is green. What the software factory does for
it: `docs/services/factory.md` in `Thedougler/homelab-ops`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on this repository (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`, plus
`in-progress` for a ticket an agent run has claimed. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.
