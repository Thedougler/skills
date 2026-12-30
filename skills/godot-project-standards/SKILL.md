---
name: godot-project-standards
description: Brings a Godot 4 game repository to professional standard and keeps it there. Audits the whole repo against the official Godot documentation, then fixes the findings in order of risk and keeps the game's design. Leaves warnings, lint, tests and CI as guards. Use when a Godot project is messy, amateur or AI-generated, when setting up the repository of a new Godot game, or when changing or reviewing a Godot project that already follows a standard.
---

# Godot project standards

**Conform** a game's repository, code and delivery to the standard, while **the game's design stays**. Broken things get fixed. The standard is Godot's official documentation, plus community tools for what the engine lacks. It is written for Godot 4.8 (December 2026), and each rule that depends on a version names it.

Pick the procedure:

- For a repo with a game in it, [conform an existing game](#conform-an-existing-game).
- For a new or empty repo, [start a new game](#start-a-new-game).
- For a repo that already conforms, [work in a conformed repo](#work-in-a-conformed-repo).

Game design, art direction and game feel are outside this skill.

## Ground rules

- **Judge a run by its output.** Godot exits 0 after most errors. A run counts only with the evidence that [VERIFICATION.md](VERIFICATION.md) asks for.
- **Use the standard feature.** Prefer what the engine or an established tool provides, set through its own documented option, over a custom script. Fix what a warning, linter or test reports. A finding you only suppressed is still open.
- **Take documented behavior as it stands.** Look it up and rely on it. Test the game, and leave the engine, the linter, the test framework and CI to their makers. The one exception is what [VERIFICATION.md](VERIFICATION.md) says about Godot's exit code.
- **Keep what works.** A working tool the repo already has stays. So does a convention the repo follows consistently, when it is as valid as the one here. A repo with two conventions gets the one most of it follows.
- **One kind of change per commit.** Formatting, renames, project-file upgrades and behavior fixes each get their own commits.
- **Read the documentation for the project's version.** In a documentation link, replace `stable` with the version, such as `4.6`. When a page has another name there, find it in that version's contents. Migration guides stay on `stable`.

## Who decides

You decide and carry out everything a revert undoes. That includes **anything plainly broken**, such as a crash, lost data or a feature that doesn't do what its own code or text says. Fix it and list it in the audit record. The owner decides:

- a major engine upgrade (Godot 3 to 4), or a change of renderer or language
- rewriting git history, or starting to use Git LFS in an existing repo
- dropping a target platform
- a change where players may take today's behavior as intended, such as speeds, damage, timing or look
- anything that breaks existing saves

Ask once, in one list, with a recommendation and its cost for each question. Carry on with every finding that doesn't depend on an answer.

## Conform an existing game

### 1. Learn the project

Read before judging. Write these facts at the top of the audit record, each with the file or command that shows it:

- Engine version (`config/features` in `project.godot`), language (`.gd`, `.cs`), renderer, main scene, autoloads and input actions.
- Target platforms (`export_presets.cfg`), addons with their versions, and size: count the scenes, the scripts and the longest files.
- Whether it is released and has players with saves. Look for release tags, store links and a changelog, and ask when they don't settle it.
- Team size and stage, and the row that fits in [How much structure fits](#how-much-structure-fits).
- What works now, and which conventions the repo follows consistently.

**Done when** every fact is recorded with its evidence, or is on the owner's list.

### 2. Reach a safe baseline

Leave the game's code alone in this step, except for the one marker line in point 3.

1. Commit the work that exists, untouched, on its own branch. Create the git repository when there is none. Check first for secrets and generated files ([REPOSITORY.md](REPOSITORY.md#what-belongs-in-git)).
2. Pin the engine to the exact version the project uses today ([ENGINE.md](ENGINE.md#pin-the-version)), and install that version.
3. Add the marker line `print("GAME READY")` to the main scene and run [the first check](VERIFICATION.md#the-first-check). Save the output. Its errors are findings, and any error that appears later is yours.
4. Add [a test framework](VERIFICATION.md#choose-a-test-framework) with [the loading test](VERIFICATION.md#the-loading-test), where every file that doesn't load is a finding. A jam entry or prototype can skip this point.
5. Record how the game behaves now. List what a player can do from start to finish, and take a [screenshot](VERIFICATION.md#look-at-the-screen) of each main screen.

**Done when** a fresh clone imports and runs with the pinned engine, and you have seen the first check fail on a script you broke on purpose. Revert that script. This is the only check you test this way.

A project that can't run at all gets the smallest fix that makes it run, before anything else.

### 3. Audit everything

Take the files in the [area index](#areas) one at a time, and skip a file when its last column rules it out. Compare every script and scene with it, not a sample. Write the findings to `docs/godot-audit.md`, or where the repo keeps such records, in the format of [AUDIT-FORMAT.md](AUDIT-FORMAT.md).

**Done when** each name in the Area column has its own line in the record: its findings, "conforms" with what you checked, or "not applicable".

### 4. Conform in order of risk

1. **Critical findings:** secrets, lost data, untrusted data, a broken export.
2. **Repository:** ignore rules, line endings, `.uid` files, recorded addon versions.
3. **Tests that pin today's behavior** for the code you are about to change. A critical fix in game code gets its test first too.
4. **Engine:** a supported version, when today's is out of support ([ENGINE.md](ENGINE.md#upgrade-one-minor-version-at-a-time)).
5. **Mechanical changes:** formatting and Godot 3 leftovers.
6. **Bugs,** each with a test that fails first. Use the `root-cause-fix` or `diagnosing-bugs` skill for one whose cause isn't clear, and `tdd` for new behavior, where they are installed.
7. **Structure:** typing, scene boundaries, autoloads, data moved into resources. Take one scene or system at a time.
8. **Player-facing gaps:** input, UI, localization, accessibility, audio, performance.

For each commit, make one change and run the check. Compare the result with the baseline, then commit and update the state in the audit record. When the check turns red and the cause isn't plain, revert and take a smaller step.

**Done when** every finding has a final state with its evidence.

### 5. Leave guards

A fix without a guard comes back with the next change. Put these in the repo:

- GDScript warnings, raised to errors where the project has none left ([GDSCRIPT.md](GDSCRIPT.md)).
- Lint and format, tests, and CI that ends by starting the exported build ([CI-AND-EXPORT.md](CI-AND-EXPORT.md)). Without a CI service, the same steps run as one local command, and the service goes on the owner's list.
- One documented command that runs the whole check. The `project-commands` skill covers task runners, where it is installed.
- A short section in the project's own `AGENTS.md`, or the instruction file it uses. It lists the engine version, the check command and where things go. It also records the conventions kept on purpose and the owner's decisions.

**Done when** each guard covers the game's own files and passes on the branch.

### 6. Finish

**Done when** all of this is true:

- The audit record shows a final state for each finding. One that waits for the owner is still open, so hand the list over and say the work isn't finished.
- The exported build passes [its check](CI-AND-EXPORT.md#start-the-exported-build) on each target platform you can run. List the platforms you couldn't.
- The game matches the behavior recorded in step 2, except for the fixes in the audit record and the changes the owner approved.
- A fresh clone passes the check with only the documented setup.

Report the counts by state, and the commands you ran last with their results. Add what you couldn't check and the owner's open questions.

## Start a new game

Follow [NEW-GAME.md](NEW-GAME.md): eight steps from an empty repo to a build that CI exports and starts.

## Work in a conformed repo

1. Read the project's own instructions. Follow them where they differ from this skill.
2. Load only the file for the area you change.
3. Run the check after each change, and look at the screen after a visual one.

**Done when** the check passes and the change is free of new warnings, waivers and unrecorded dependencies.

## How much structure fits

Structure helps when people or systems collide. Choose by what the repo shows:

| Project | Enough structure |
|---|---|
| Game jam or prototype | Git, a pinned engine, one folder per feature, a check that the game runs. Skip layers. |
| Solo or small team, a few months | The above, plus typed code, tests of the core rules, CI with an export, and content kept apart from systems. |
| Long production or a large team | The above, plus one-way dependencies between layers, enforced in CI ([ARCHITECTURE.md](ARCHITECTURE.md)). |

Add the next level when its problem shows up, such as two people editing one scene or a rule copied into a third place.

## Areas

| Area | Read | Applies to |
|---|---|---|
| Engine version, renderer | [ENGINE.md](ENGINE.md) | every game |
| Repository, files, addons | [REPOSITORY.md](REPOSITORY.md) | every game |
| Scenes, architecture | [ARCHITECTURE.md](ARCHITECTURE.md) | every game |
| GDScript, lint and format | [GDSCRIPT.md](GDSCRIPT.md) | games with `.gd` files |
| C#, native extensions | [CSHARP.md](CSHARP.md) | games with `.cs` or `.gdextension` files |
| Verification, tests | [VERIFICATION.md](VERIFICATION.md) | every game |
| CI, export, release | [CI-AND-EXPORT.md](CI-AND-EXPORT.md) | every game |
| Input, UI, localization, accessibility, audio | [INPUT-UI-AUDIO.md](INPUT-UI-AUDIO.md) | every game |
| Physics, performance | [PHYSICS-AND-PERFORMANCE.md](PHYSICS-AND-PERFORMANCE.md) | every game |
| Saves, untrusted data | [SAVES.md](SAVES.md) | games that write files or load players' files |
| Multiplayer | [MULTIPLAYER.md](MULTIPLAYER.md) | networked games |

A rule with a link to docs.godotengine.org is official. **Measured** marks a result a third party published after running it, and **opinion** marks advice without a measurement. A rule without a source is general engineering practice.
