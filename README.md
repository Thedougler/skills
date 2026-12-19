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

On a machine where you create or edit skills, make `~/.agents/skills` and this
repo the same thing, so an edit is a commit away from every other machine:

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/Thedougler/skills/main/scripts/link-local.sh)
```

The script:

1. clones this repo to `~/.agents/skills-repo` (or pulls it if it's there),
2. backs up `~/.agents/skills` to `~/.agents/skills-backup-<date>.tar.gz`,
3. moves each skill you made yourself into the repo's `skills/` folder and
   leaves a symlink in its place,
4. links every skill from the repo into `~/.agents/skills`.

It never deletes or overwrites a skill and never pushes. Skills that
`npx skills add` installed from other repos are left where they are (they're
listed in `~/.agents/.skill-lock.json`). If a local skill and the repo's copy
differ, it leaves both and tells you. It's safe to run again. Preview first
with `DRY_RUN=1`, and change the paths with `SKILLS_REPO_DIR` and
`AGENTS_SKILLS_DIR`.

Then publish:

```bash
cd ~/.agents/skills-repo
git add skills && git commit -m "Add my skills" && git push
```

Day to day on that machine: edit the skill (the symlink points into the
repo), then `git commit` and `git push`. Run `git pull` there, or the script
again, to pick up changes made elsewhere. Don't also run
`npx skills add Thedougler/skills -g` on a live-link machine: it would replace
the links with copies.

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
