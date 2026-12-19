# skills

Nick's personal agent skills, packaged for [`npx skills`](https://skills.sh)
(the open Agent Skills CLI from Vercel Labs). Each skill is a folder under
`skills/` with a `SKILL.md`, so any machine can install all of them with one
command and keep them up to date.

## Install on a machine (use only)

```bash
npx skills add Thedougler/skills -g -s '*' -y
```

- `-g` installs for your user (into `~/.agents/skills`, linked into each agent's
  own folder, such as `~/.claude/skills`), not just the current project.
- `-s '*'` picks every skill; `-y` skips the prompts.
- See what's in the repo first: `npx skills add Thedougler/skills --list`
- One skill only: `npx skills add Thedougler/skills -g -s <name> -y`

Keep them current:

```bash
npx skills update -g          # pull new versions of skills you already have
npx skills check              # see what's out of date, changes nothing
npx skills add Thedougler/skills -g -s '*' -y   # also picks up skills added since
```

## Set up a machine where you write skills (live link)

> **Audit first.** Nothing moves into this repo until the skills audit in
> [#1](https://github.com/Thedougler/skills/issues/1) has produced
> `audit/keep.txt`. Vendor skills and junk don't go in. Automatic syncing is
> [#2](https://github.com/Thedougler/skills/issues/2), which waits on #1.

On a machine where you create or edit skills, `scripts/link-local.sh` makes
`~/.agents/skills` and this repo the same thing:

1. clones this repo to `~/.agents/skills-repo` (or pulls it if it's there),
2. backs up `~/.agents/skills` to `~/.agents/skills-backup-<date>.tar.gz`,
3. moves **only the skills named in `audit/keep.txt`** into the repo's
   `skills/` folder and leaves a symlink in each one's place (with no keep
   list it moves nothing),
4. links every skill from the repo into `~/.agents/skills`.

```bash
DRY_RUN=1 bash <(curl -fsSL https://raw.githubusercontent.com/Thedougler/skills/main/scripts/link-local.sh)
```

Drop `DRY_RUN=1` to run it for real. It never deletes or overwrites a skill
and never pushes. Skills that `npx skills add` installed from other repos
(listed in `~/.agents/.skill-lock.json`) and skills not on the keep list stay
where they are. If a local skill and the repo's copy differ, it leaves both and
tells you. It's safe to run again. Change the paths with `SKILLS_REPO_DIR`,
`AGENTS_SKILLS_DIR` and `SKILLS_KEEP_FILE`.

Don't also run `npx skills add Thedougler/skills -g` on a live-link machine:
it would replace the links with copies.

To add a new skill later: put it in `skills/`, add its name to
`audit/keep.txt`, commit and push.

## Adding a skill

```
skills/
  my-skill/
    SKILL.md        # required
    scripts/        # optional helpers, references, assets
```

`SKILL.md` starts with YAML frontmatter:

```markdown
---
name: my-skill
description: What it does and when the agent should use it.
---

Instructions for the agent...
```

`name` must be lowercase letters, digits and hyphens, and match the folder.
Add `metadata: { internal: true }` to keep a work-in-progress skill out of
default installs.

## Checks

`.github/workflows/validate.yml` runs on every push and pull request:

- `node scripts/validate.mjs` checks each skill's frontmatter (run it locally too),
- `npx skills add . --list` fails if the CLI would skip a skill,
- gitleaks scans for secrets, since this repo is public.

It runs on GitHub-hosted runners on purpose, so pull requests from forks never
reach self-hosted runners.
