# Fitting a template

How to work step 9. A template is someone's starting point for many projects. This project needs part of it, configured, and the rest gone. Leftover workflows still run and leftover examples get copied, while every session loads agent files it doesn't use.

## Tell whether there is one

Check in step 1:

- the host's metadata (on GitHub, `gh repo view --json templateRepository`)
- a generator's answers or lock file, such as `.copier-answers.yml` or `.cruft.json`, or a sync workflow with its ignore file
- a first commit that brought a whole scaffold at once
- a README about the template, placeholder names, example code, or template syntax in file names or contents

Then list everything it brought, by group:

- tasks and scripts
- CI workflows and checks
- agent instructions, skills, tools and tool servers
- dev container and dependencies
- docs, example code and placeholders
- issue and pull request forms

Also list what the template's docs expect outside the files, such as labels, secrets and repository settings, because creating a repository from a template copies only files and branches.

For each element, note whether the user changed it since. Compare with the template at the recorded version, by the generator's diff command or a checkout of the template. When you can't reach the template, the git history shows what changed after the first commit.

## Template updates

Read the template's own docs and configuration before you touch a file, and write down:

- **Which files stay in sync**, and which are the project's own from the first copy.
- **What an update does to a local edit or a deletion.** Some tools merge and keep both, some raise a conflict, and some put the file back.
- **Which way to configure or opt out it supports.** With some templates, you change recorded answers through the tool. Others have a skip or ignore list, or a place meant for the project's additions.

Change a synced file only in that supported way. Leave the tool's answers file to the tool, because a hand edit makes its next update wrong. A defect in a synced file is fixed in the template, so report it there, or fix it there if the user owns it. When the project needs no more updates, dropping the sync is the user's decision.

Raw template syntax in file names or contents means the generator never ran. Run it as the template's docs say before you judge the elements.

## Give each element a verdict

With the stack decided, each element gets one verdict and its reason:

- **Keep:** this project needs it, and it is right as it is.
- **Configure:** this project needs it with its own names, versions, paths or options.
- **Remove:** no confirmed goal or decision needs it. "It might be useful" is a remove, since the template still has it.

What agents load, call or start in (instructions, skills, tools, permissions, hooks, setup and commands) goes on the same list, and [HARNESS.md](HARNESS.md) is the test for it: decide it and carry it out in step 10.

## Carry it out

1. Show the user the whole list with the reasons.
2. Do it. Boilerplate nobody touched doesn't need a yes per file. Anything the user wrote or changed waits for their explicit yes, and so does a change outside the repo, such as a setting or a secret.
3. Follow each removal to what refers to it: links, task dependencies, workflow triggers, required checks, ignore lists.
4. Rewrite the README and the agent instruction file, as the next section says, and replace any other text about the template.
5. Run each kept task, check and workflow once, and fix or remove what fails. A check with nothing to check yet gets the work-list item that gives it a target.
6. Search for the template's name, its placeholders and example names, and its template syntax. Remove each hit, except where the sync tool needs it or the docs credit the template.

## Rewrite the default README and instruction file

This is mandatory when either file is still the template's default. Compare it with the template's version. It also counts as default when it has unfilled placeholders or describes the template instead of the project. A file the user wrote is not a default, so changing it needs their explicit yes. Rewrite the project's own parts only, and leave the parts the template keeps in sync.

- **README:** write it for the people who will use or build the project, from the confirmed goal and the foundation doc. Claim only what is true of the project now, and say plainly what doesn't exist yet.
- **Agent instruction file** (`AGENTS.md`, or the file the harness reads instead): write it in step 10, where [HARNESS.md](HARNESS.md) decides what belongs in it.

The companion skills in [SKILL.md](SKILL.md) do the writing where they are installed. You are done when no default text is left in the project's own parts of either file.

## Record

Record every verdict in the "Template" section of [FOUNDATION-FORMAT.md](FOUNDATION-FORMAT.md). On a re-run, compare it with the files, and give a verdict to whatever template updates have brought since.

## When decisions are still proposed

Configure what is already known, such as the project's name, and record the other verdicts as proposed. Rewrite the README and the instruction file with what the user has confirmed, and leave out what they haven't.
