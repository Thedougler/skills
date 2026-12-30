# Start a new game

When platform, engine or language is still undecided, settle that first with the `bootstrap-project` skill, or ask the owner. For scripting inside the game (mods, dialogue, quests), use `game-scripting-language` where it is installed.

Ask the owner once for the game's name, its target platforms, 2D or 3D, and whether it is pixel art. Then choose the size from the table in [SKILL.md](SKILL.md#how-much-structure-fits). A jam entry needs steps 1 to 3 only.

| Step | Done when |
|---|---|
| 1. Install the newest stable Godot, pin it ([ENGINE.md](ENGINE.md#pin-the-version)), and write `project.godot` as below | The README gives the exact version, and `project.godot` has the renderer, base size and stretch mode |
| 2. Set up git before adding the first asset, with ignore rules, line endings and LFS ([REPOSITORY.md](REPOSITORY.md#what-belongs-in-git)) | The first commit contains `.gitignore` and `.gitattributes` |
| 3. Build the smallest scene tree that runs, `Main` with `World` and `GUI` ([ARCHITECTURE.md](ARCHITECTURE.md#the-scene-tree)), and commit the `.uid` files the import creates | [The first check](VERIFICATION.md#the-first-check) prints `PASS` in a fresh clone, and `git status` is clean after it |
| 4. Add the test framework, [the loading test](VERIFICATION.md#the-loading-test) and one test of a rule | The report shows more than 0 tests and 0 failures |
| 5. Add lint and format ([GDSCRIPT.md](GDSCRIPT.md#lint-and-format), or [CSHARP.md](CSHARP.md#style-and-lint) for C#) | They cover the game's own files and pass |
| 6. Export every target platform in CI ([CI-AND-EXPORT.md](CI-AND-EXPORT.md#the-pipeline)) | CI passes, and it starts the build for its own platform. The README lists the platforms it can't start |
| 7. Before the first public build, settle the save format and its version ([SAVES.md](SAVES.md)) | A test loads a version 1 save, or the README says the game doesn't save |
| 8. Write the project's `AGENTS.md` section, as in step 5 of [SKILL.md](SKILL.md#5-leave-guards) | It gives the check command, and that command passes |

## The project file

This starts a desktop 2D game for 4.8. Each value is a documented [project setting](https://docs.godotengine.org/en/stable/classes/class_projectsettings.html):

```ini
config_version=5

[application]

config/name="My Game"
config/version="0.1.0"
config/use_custom_user_dir=true
config/custom_user_dir_name="my_game"
run/main_scene="res://main/main.tscn"
config/features=PackedStringArray("4.8")

[debug]

gdscript/warnings/untyped_declaration=2

[display]

window/size/viewport_width=1920
window/size/viewport_height=1080
window/stretch/mode="canvas_items"
window/stretch/aspect="expand"

[rendering]

renderer/rendering_method="gl_compatibility"
```

- The renderer is `forward_plus`, `mobile` or `gl_compatibility`. Choose it in [ENGINE.md](ENGINE.md#renderer), and the size and stretch mode in [INPUT-UI-AUDIO.md](INPUT-UI-AUDIO.md#screen-sizes).
- The custom user folder keeps saves in place when the game is renamed.
- Without the editor, write the first scene by the [`.tscn` format](https://docs.godotengine.org/en/stable/engine_details/file_formats/tscn.html).

Load [ARCHITECTURE.md](ARCHITECTURE.md) and [INPUT-UI-AUDIO.md](INPUT-UI-AUDIO.md) when you build the first real feature, and the other files when you start work in their area.
