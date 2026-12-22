# Working on the skills

## Where a change goes

Change the skills here, in `Thedougler/skills-src`. A merge to `main` publishes `skills/` and `README.md` to the public
`Thedougler/skills` in about a minute, and `npx skills add` and `npx skills update` read them from there. A skill that
has to stay private doesn't belong in `skills/`.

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
