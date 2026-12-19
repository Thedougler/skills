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

## Skills

| Skill | What it does |
|---|---|
| [root-cause-fix](skills/root-cause-fix/SKILL.md) | Fixes a reported problem once, at its root: traces past the symptom, fixes every instance of the same mistake, adds a guard that fails if it comes back, and removes old workarounds. Works alongside Matt Pocock's `diagnosing-bugs` and `tdd`. |
