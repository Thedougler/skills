# GDScript

## Contents

- [Style](#style)
- [Typing](#typing)
- [Warnings](#warnings)
- [Lint and format](#lint-and-format)
- [Godot 3 leftovers](#godot-3-leftovers)
- [Bugs without an error message](#bugs-without-an-error-message)

## Style

Follow the official [style guide](https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/gdscript_styleguide.html): tabs, LF, UTF-8, lines under 100 characters (aim for 80), trailing commas in multiline lists, and `and`, `or`, `not` in words.

| Name | Case |
|---|---|
| Files, functions, variables, signals | `snake_case` |
| Classes, nodes, enums | `PascalCase` |
| Constants, enum members | `CONSTANT_CASE` |
| Private members | `_leading_underscore` |

Members go in this order: `@tool`, `class_name`, `extends`, doc comment, signals, enums, constants, static variables, exports, variables, `@onready` variables, then `_init()`, `_ready()`, `_process()`, `_physics_process()`, other callbacks, public methods, private methods, inner classes. Document a public member with a `##` comment.

## Typing

Type every variable, parameter and return value ([static typing](https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/static_typing.html)). Use one style in the whole project: explicit (`var health: int = 100`) or inferred where the type is on the line (`var health := 100`).

- `@onready var bar: ProgressBar = $Bar` raises an error when the node's type changes. `$Bar as ProgressBar` gives `null` without one.
- Type a collection by its elements: `Array[Enemy]`, and `Dictionary[StringName, int]` from 4.4. Nested typed collections aren't supported.
- Add types file by file, starting with the scripts others call. A type can expose a real bug, so fix that in a separate commit.

## Warnings

Set warnings in `project.godot`, where 0 is ignore, 1 is warn and 2 is error ([warning system](https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/warning_system.html)). `untyped_declaration` is off by default, so turn it on:

```ini
[debug]

gdscript/warnings/untyped_declaration=1
```

- `untyped_declaration` exists from 4.2. Turn on `missing_await` too, from 4.6. The `unsafe_*` group, `inferred_declaration` and `return_value_discarded` are also off by default, and optional.
- **Raise a warning to 2 once the project has none of it left.** From then on it is a guard. A new game starts at 2.
- Leave the other defaults on, and fix the code a warning points at. `@warning_ignore` needs a reason in a comment beside it, and each one without a reason is a finding.
- Godot leaves `res://addons` out through its default [`directory_rules`](https://docs.godotengine.org/en/stable/classes/class_projectsettings.html#class-projectsettings-property-debug-gdscript-warnings-directory-rules) (4.6 and later, and `exclude_addons` before that). Keep that rule. When you develop an addon in the repo, add a rule that includes its folder.
- Warnings appear in the editor, and a headless run prints none (**measured**, [godot-claude-kit](https://github.com/hibi/godot-claude-kit)). Without the editor, set the warning to 2 for the moment and run [the loading test](VERIFICATION.md#the-loading-test), where each one is an error. The kit's `warnings.sh` lists them too, for 4.5 and later.

## Lint and format

Keep the linter and formatter the repo has. With none, use [gdtoolkit](https://github.com/Scony/godot-gdscript-toolkit), the most widely used: `gdlint` and `gdformat`. It has hooks for [pre-commit](https://pre-commit.com), so one file serves every machine and CI:

```yaml
# .pre-commit-config.yaml
repos:
  - repo: https://github.com/Scony/godot-gdscript-toolkit
    rev: 4.8.0
    hooks:
      - id: gdlint
      - id: gdformat
exclude: ^addons/
```

`exclude` is pre-commit's own setting, and it matches Godot's default: vendored code follows its author's style. Version 4.8.0 needs Python 3.11 or later. Look up the newest on its releases page.

1. Commit everything first. The README warns that formatting can lose code in rare cases.
2. Run `pre-commit run gdformat --all-files`, then the check, and commit the result alone.
3. Put that commit's hash in `.git-blame-ignore-revs`, so `git blame` skips it.
4. Run `pre-commit run gdlint --all-files` and fix what it reports. When a rule contradicts a convention the project follows consistently, set that rule in `gdlintrc` (`gdlint --dump-default-config` writes one).

Alternatives: [GDScript-formatter](https://github.com/GDQuest/GDScript-formatter), which is faster and also lints and reorders, and [gdstyle](https://github.com/atelico/gdstyle), which is young.

## Godot 3 leftovers

Tutorials and AI-written code often use Godot 3 names in Godot 4. Some fail to parse, and others fail only when the line runs. Search for the common ones:

```bash
git grep -nwE 'KinematicBody(2D)?|Spatial|Position2D|Pool[A-Za-z0-9]+Array|yield|rand_range|deg2rad|rad2deg|stepify|setget|funcref|interpolate_property|rect_(position|size|min_size)|add_color_override|to_json|parse_json' -- '*.gd'
git grep -nE '^(export|onready|tool)( |\(|$)|\.instance\(|(File|Directory)\.new\(|change_scene\(|OS\.get_ticks|move_and_slide\([^)]|\.connect\("|emit_signal\(' -- '*.gd'
```

| Godot 3 | Godot 4 |
|---|---|
| `KinematicBody2D`, `Spatial`, `Sprite` | `CharacterBody2D`, `Node3D`, `Sprite2D` |
| `move_and_slide(velocity, up)` | Set `velocity`, then `move_and_slide()` |
| `export var`, `onready var`, `tool` | `@export var`, `@onready var`, `@tool` |
| `yield(node, "done")` | `await node.done` |
| `connect("pressed", self, "_on_pressed")` | `pressed.connect(_on_pressed)` |
| `emit_signal("died")` | `died.emit()` (the old form runs, but a typo shows only at run time) |
| `scene.instance()` | `scene.instantiate()` |
| `File.new()`, `Directory.new()` | `FileAccess.open()`, `DirAccess.open()` |
| `$Tween.interpolate_property()` | `create_tween().tween_property()` |
| `BoxShape.extents`, `RectangleShape2D.extents` | `size`, which is twice the old value |

The search finds names, not every case. To have the parser find the rest, create a temporary `override.cfg` beside `project.godot` (add to it when one exists) and run the loading test:

```ini
[debug]

gdscript/warnings/unsafe_method_access=2
gdscript/warnings/unsafe_property_access=2
```

It rejects `scene.instance()` or `shape.extents`, which parse with the default settings and fail only when they run. It also rejects every call on an untyped variable, so read each error: some are leftovers, and the others need a type. Then remove what you added (**measured** on 4.7.2 with `--check-only`, [Ziva's API pitfalls](https://github.com/ziva-sh/godot-skills/blob/main/skills/godot-4-api-pitfalls/SKILL.md)).

Sources: the [3 to 4 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.html), and a longer [rename table](https://github.com/godotengine/godot/blob/master/editor/project_upgrade/renames_map_3_to_4.cpp) in the engine's source.

## Bugs without an error message

The code runs, and the result is wrong. Items marked **measured** were run on Godot 4.4 to 4.8 by [abyo-software](https://abyo-software.com/godot-mcp/guides/gdscript-mistakes-ai-makes-godot-4) or [godot-claude-kit](https://github.com/hibi/godot-claude-kit). A row without a link comes from the first. Check each script against all of them.

| Pattern | What happens | Write |
|---|---|---|
| A lambda assigns to a local variable outside it | Only its copy changes (**measured**) | Change a member, or an entry in an array or dictionary |
| A subclass overrides `_ready()` or `_process()` | The parent's version doesn't run ([3 to 4 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.html)) | `super()` first |
| One instance changes a shared `Resource` | Every instance changes ([physics troubleshooting](https://docs.godotengine.org/en/stable/tutorials/physics/troubleshooting_physics_issues.html)) | **Local to Scene**, or `duplicate()` before changing |
| `rotation = 90` | `rotation` is in radians | `rotation_degrees`, or `deg_to_rad(90)` |
| `1 / 2` with integers | Gives 0 | `1 / 2.0` |
| Erasing from an array inside its own `for` loop | Skips elements (**measured**) | Loop backward, or `filter()` |
| Using a node after `queue_free()` | It lives until the frame ends | `return` after it, or check `is_queued_for_deletion()` |
| `== null` to find out whether a node was freed | A freed object also equals `null`, so "freed" and "never set" look the same (**measured**, [solvr.dev](https://solvr.dev/blog/shipping-a-godot-47-phone-game-every-pipeline-fault-we-hit-its-cause-and-its-fix)) | `is_instance_valid(enemy)` |
| `if body.name == "Player"` | Fails once the node is renamed or duplicated | `body.is_in_group(&"player")`, or `body is Player` |
| Calling a coroutine without `await` | The next line runs too early (**measured**, godot-claude-kit) | `await`, or a comment that says it is meant |
| Writing to a packed array through a cast | The write is lost (**measured**, godot-claude-kit) | Assign to a typed variable, change it, store it back |
| Speed added in `_process()` without `delta` | Speed depends on the frame rate ([processing](https://docs.godotengine.org/en/stable/tutorials/scripting/idle_and_physics_processing.html)) | Multiply by `delta` |

A runtime error ends the function it happens in, and the game goes on (**measured**, godot-claude-kit). So an error line in the log means that some code didn't run.
