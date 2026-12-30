# Running and testing without the editor

## Contents

- [Exit code 0 isn't proof](#exit-code-0-isnt-proof)
- [The first check](#the-first-check)
- [Traps by command](#traps-by-command)
- [Choose a test framework](#choose-a-test-framework)
- [Run the tests](#run-the-tests)
- [The loading test](#the-loading-test)
- [What to test](#what-to-test)
- [Protect the player's files](#protect-the-players-files)
- [Look at the screen](#look-at-the-screen)

## Exit code 0 isn't proof

Godot exits 0 after a script error, a scene whose script doesn't parse, a shader that doesn't compile, and an import of a project with a syntax error (**measured** on 4.4 to 4.8, [godot-claude-kit](https://github.com/hibi/godot-claude-kit)). An empty log isn't proof either, because a scene that never ran leaves one too.

So a run counts when **all three** hold:

1. **It did its work:** the output has the game's marker line, or this run wrote a test report with more than 0 tests.
2. **It ended normally:** the exit code is 0. Any other code is a failure.
3. **It ran clean:** the output has no `SCRIPT ERROR`, `SHADER ERROR`, `ERROR:` or `Parse Error`.

## The first check

This works before the repo has any tests. First add `print("GAME READY")` as the last line of `_ready()` in the main scene's root script, and create that script when the root has none. The marker stays, because the check of the exported build needs it too ([CI-AND-EXPORT.md](CI-AND-EXPORT.md)).

Run this in the folder with `project.godot`. The options are in the [command-line reference](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html).

```bash
godot --headless --path . --import
home=$(mktemp -d)  # An empty home folder, so the game can't touch real saves
HOME="$home" XDG_DATA_HOME="$home" APPDATA="$home" \
  godot --headless --path . --fixed-fps 60 --quit-after 300 > run.log 2>&1 &&
  grep -q 'GAME READY' run.log && ! grep -nE 'ERROR:|Parse Error' run.log && echo PASS
```

- `--import` builds the cache. Run it after a clone and after adding a `class_name`. Without it, correct code reports missing types. It exists from 4.3, and older engines ignore it, so open the project in the editor once there. `--quit-after` exists from 4.1.
- `--quit-after` counts frames. With `--fixed-fps 60`, 300 frames are 5 seconds of game time, however fast the machine is.
- When `godot` is a version manager's shim, use the path of the engine itself, because the shim can need the real home folder.
- **Break it once:** add a syntax error to a script the main scene uses and see that `PASS` is missing. Then revert.
- **When the game already prints errors,** keep the first output as `baseline.log`. Until those findings are fixed, compare each run with it: an error line that isn't in the baseline is yours.

On macOS, the engine is inside the app: `Godot.app/Contents/MacOS/Godot`. On Windows, use the `_console.exe` build to see the output.

## Traps by command

| Command | Trap |
|---|---|
| `--import` | Exits 0 with a syntax error in a script, and from 4.5 doesn't print it (**measured**, godot-claude-kit) |
| `--check-only --script x.gd` | Fails a correct script that uses an autoload (**measured**, godot-claude-kit), and passes one that uses a missing member of an object, even a typed one. For members, it checks only `self`, built-in types and static calls (**measured** on 4.7.2, [Ziva](https://github.com/ziva-sh/godot-skills/blob/main/skills/godot-4-api-pitfalls/SKILL.md)) |
| `--quit-after 300` | Loads only what the main scene reaches in those frames |
| `--headless` | Draws nothing. Shaders compile only when something asks for them, so a run can miss a broken one |
| Any misspelled option | Ignored without a warning. Options for your own scripts go after `--` |
| `--export-release` | Exits 0 with a syntax error in a script (**measured**, [parse gate](https://github.com/hibi/godot-claude-kit/blob/master/godot-kit/skills/godot-headless-harness/templates/parse_gate.gd) of godot-claude-kit) |
| `--debug` | Stops at a `debug>` prompt on a parse error, and an automated run waits forever (**measured**, godot-claude-kit). On 4.4.1, it prints each GDScript warning as an `ERROR:` line, so read those apart from the real errors (**measured**, godot-claude-kit) |

## Choose a test framework

Keep the one the repo has. With none, use [gdUnit4](https://github.com/godot-gdunit-labs/gdUnit4): it tests GDScript and C#, and is the more active project. [GUT](https://github.com/bitwes/Gut) tests GDScript only.

**Match its release to the engine by the table in its README.** In December 2026:

| Godot | gdUnit4 | GUT |
|---|---|---|
| 4.8 | `master` (v7.0.0), no release yet | none listed |
| 4.7 | 6.2.x (4.7 and 4.7.1) | 9.7.1 |
| 4.6 | 6.2.x | 9.6.1 |
| 4.5 | 6.2.x | 9.5.0 |
| 4.3, 4.4 | 5.x | 9.4.0 |

Copy `addons/gdUnit4` from that release into the project and record it like any addon ([REPOSITORY.md](REPOSITORY.md#addons)). When no release lists your engine version, pin a commit of the branch that does, and move to the release when it comes out.

## Run the tests

gdUnit4, from its [CI page](https://godot-gdunit-labs.github.io/gdUnit4/latest/faq/ci/):

```bash
rm -rf reports
godot --headless --path . -s -d --remote-debug tcp://127.0.0.1:0 \
  res://addons/gdUnit4/bin/GdUnitCmdTool.gd -c -a res://test -rd res://reports
```

- `--remote-debug` with port 0 keeps a parse error from stopping at the `debug>` prompt.
- Versions 5 and 6 refuse `--headless` (6 with exit code 103) until you add `--ignoreHeadlessMode`. Version 7 runs headless by default.
- Exit code 100 means a failed test, and 101 a warning such as a leaked node. 104 is an unsupported engine, and 105 a script error.
- Script errors fail a test by default. Make `push_error()` fail it too, with **Project Settings > GdUnit4 > Report > Godot > Push Error**.

GUT, from its [command-line page](https://github.com/bitwes/Gut/blob/main/documentation/docs/Command-Line.md):

```bash
godot --headless --path . -s addons/gut/gut_cmdln.gd \
  -gdir=res://test -ginclude_subdirs -gexit -gjunit_xml_file=res://reports/results.xml
```

- On Godot 4.5 and later, GUT fails a test on an unexpected engine error or `push_error()` by default. Keep that on.
- GUT leaves out a test file that doesn't parse and still reports success (**measured**, godot-claude-kit). The loading test below catches that file.
- Its exit code for failing tests is disputed: GUT documents 1, and [solvr.dev](https://solvr.dev/blog/shipping-a-godot-47-phone-game-every-pipeline-fault-we-hit-its-cause-and-its-fix) saw 0.

**Judge by the JUnit XML report.** Both frameworks exit 0 when they don't find any tests. A pass is a report written by this run, with `tests` above 0 and `failures` at 0, and no error line in the output:

```bash
grep -rhoE '<testsuites[^>]*>' reports --include=results.xml
```

## The loading test

A script nothing calls yet can be broken for months. This gdUnit4 suite loads every script, scene, resource and shader with the autoloads running. Save it as `test/project_loads_test.gd`. The idea and the `can_instantiate()` check come from the parse gate of [godot-claude-kit](https://github.com/hibi/godot-claude-kit) (MIT), which also has ready-made scripts for screenshots and multiplayer.

```gdscript
extends GdUnitTestSuite
## Every script, scene, resource and shader in the project loads.

const EXTENSIONS: Array[String] = ["gd", "tscn", "tres", "gdshader"]


func test_every_file_loads() -> void:
	var paths := _project_files("res://")
	assert_array(paths).is_not_empty()
	var broken: Array[String] = []
	for path: String in paths:
		var resource := load(path)
		if resource == null:
			broken.append(path)
		elif resource is Script:
			var script: Script = resource
			if not (script.can_instantiate() or script.is_abstract()):
				broken.append(path)
		elif resource is Shader:
			var shader: Shader = resource
			shader.get_rid()  # Compiles the shader. Loading alone doesn't.
	assert_array(broken).is_empty()


func test_main_scene_runs() -> void:
	var runner := scene_runner(ProjectSettings.get_setting("application/run/main_scene"))
	await runner.simulate_frames(300)
	assert_object(runner.scene()).is_not_null()


func _project_files(folder: String) -> Array[String]:
	var paths: Array[String] = []
	for file: String in DirAccess.get_files_at(folder):
		if file.get_extension() in EXTENSIONS:
			paths.append(folder.path_join(file))
	for child: String in DirAccess.get_directories_at(folder):
		var path := folder.path_join(child)
		var ignored := FileAccess.file_exists(path.path_join(".gdignore"))
		if not (child.begins_with(".") or path == "res://addons" or ignored):
			paths.append_array(_project_files(path))
	return paths
```

`Script.is_abstract()` exists from 4.2. A shader that doesn't compile shows up as a `SHADER ERROR` in the output, which the error scan finds. With GUT, extend `GutTest`, compare with `assert_eq(broken, [])`, and add the main scene with `add_child_autofree()`.

## What to test

In order of value:

1. **Rules:** damage, prices, inventory, turn order. Keep them in functions without nodes, and the test is one line.
2. **Saves:** write and load again. Load a file from each old version, and refuse a damaged one ([SAVES.md](SAVES.md)).
3. **Content:** loop over every resource and check that its icon and references exist and its ID is unique.
4. **Scenes:** each main scene runs for some frames without an error.

A person judges look and feel. Before you change untested code, write a test that records what it does **now**. Do that even where the behavior looks wrong, and handle the bug separately.

A test sets its own random seed, and waits for a signal instead of a time.

## Protect the player's files

Every copy of a project shares one `user://` folder, so a run or a test can overwrite real saves.

- Give save code its path as a parameter, and have tests pass their own.
- Run the game and the tests on your machine with an empty home folder, as in [the first check](#the-first-check). Godot 4 has no option for it. Linux uses `XDG_DATA_HOME` ([data paths](https://docs.godotengine.org/en/stable/tutorials/io/data_paths.html)), macOS `HOME` and Windows `APPDATA` (**measured**, godot-claude-kit).
- Export with the real home folder, because the export templates are there.

## Look at the screen

After a change to a shader, a scene's look or the UI, render the game, open the pictures, and read that run's log. [Movie Maker mode](https://docs.godotengine.org/en/stable/tutorials/animation/creating_movies.html) writes each frame as a PNG file:

```bash
HOME="$home" XDG_DATA_HOME="$home" APPDATA="$home" \
  godot --path . --write-movie "$home/frame.png" --fixed-fps 10 --quit-after 30
```

Put a scene's path after `--path .` to render that scene instead of the main one. One team's tests all passed while every sprite was a white rectangle, because no headless run had compiled the shader (**measured**, [dekiro](https://dekiro.d12r.io/04-testing-a-game-with-13800-checks)).

On Linux without a display, `xvfb-run --auto-servernum godot --rendering-driver opengl3 …` renders in software ([gdUnit4's CI page](https://godot-gdunit-labs.github.io/gdUnit4/latest/faq/ci/)). When you can't see the game at all, say so, and list the screens a person needs to look at.
