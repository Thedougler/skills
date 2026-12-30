# Scenes and architecture

## Contents

- [Find the problems](#find-the-problems)
- [Self-contained scenes](#self-contained-scenes)
- [The scene tree](#the-scene-tree)
- [Autoloads](#autoloads)
- [Node, Resource or RefCounted](#node-resource-or-refcounted)
- [References between nodes](#references-between-nodes)
- [Loading and creating nodes](#loading-and-creating-nodes)
- [Pausing](#pausing)
- [Layers for a large game](#layers-for-a-large-game)
- [Restructure safely](#restructure-safely)

## Find the problems

```bash
# The longest scripts, and the scenes with the most nodes
git ls-files '*.gd' | xargs wc -l | sort -rn | head -20
git grep -c '^\[node ' -- '*.tscn' | sort -t: -k2 -rn | head -20

# Reaching out of a scene, long node paths, slow lookups
git grep -nE 'get_parent\(\)|\.\./|/root/|find_child\(|\$[A-Za-z0-9_]+/[A-Za-z0-9_]+/' -- '*.gd'

# Autoloads
sed -n '/^\[autoload\]/,/^\[/p' project.godot
```

Read the longest ones first. Several unrelated jobs in one script or scene are a finding. Length by itself is fine.

## Self-contained scenes

A scene works without knowing what is outside it. When it needs something, its parent supplies it ([scene organization](https://docs.godotengine.org/en/stable/tutorials/best_practices/scene_organization.html)). Pick by what the scene needs:

| The scene needs to | The parent |
|---|---|
| Report something that happened | Connects to its signal, named in the past tense: `door_opened` |
| Be told to start something | Calls its method |
| Run behavior it doesn't own | Sets a `Callable` property |
| Work on another node or value | Sets an exported property |

- **Signal up, call down.** A child emits, an ancestor calls. Siblings don't know each other, and their common ancestor connects them.
- When a scene still needs something from outside, write `_get_configuration_warnings()` in a `@tool` script. The editor then says what is missing.

**Finding:** a scene that fails when you run it alone, or a script that climbs out with `get_parent()` or `/root/`.

## The scene tree

```text
Main (main.gd)
├── World (Node2D or Node3D)
└── GUI (Control)
```

- `Main` connects the two and swaps the level inside `World`.
- Make a node a child only where removing the parent should remove it too.
- Put logic that belongs to a thing in that thing's scene. One `main.gd` that moves the player, spawns enemies and draws the score is three scenes.

## Autoloads

An autoload suits a system that **manages its own data, is needed everywhere and doesn't reach into other systems**, such as a quest log or a save service ([autoloads versus regular nodes](https://docs.godotengine.org/en/stable/tutorials/best_practices/autoloads_versus_regular_nodes.html)). For anything else:

| It is | Use |
|---|---|
| Shared functions without state | `static func` in a `class_name` script |
| A value every instance shares | `static var` (4.1 and later) |
| Shared data | A custom `Resource` |
| Something one scene needs | A node in that scene |

- An autoload that reaches into a scene (`get_node("/root/Main/Player")`) is a finding. Let the scene register itself or listen for a signal.
- `free()` or `queue_free()` on an autoload crashes the engine ([singletons](https://docs.godotengine.org/en/stable/tutorials/scripting/singletons_autoload.html)).

## Node, Resource or RefCounted

Use a node for what needs the scene tree: drawing, physics, input or a per-frame call. Use a `Resource` for data that is saved or edited in the inspector, and `RefCounted` for logic and data that live only in code ([node alternatives](https://docs.godotengine.org/en/stable/tutorials/best_practices/node_alternatives.html)).

Keep content in resources. A `match` with 40 item names becomes one `ItemData` resource per item:

```gdscript
class_name ItemData
extends Resource

@export var id: StringName
@export var display_name_key: String
@export_range(0, 9999) var price: int = 0
@export var icon: Texture2D
```

Rules such as damage or prices go in functions without nodes, which a test can call directly. [Scenes versus scripts](https://docs.godotengine.org/en/stable/tutorials/best_practices/scenes_versus_scripts.html) covers when to use each: use a scene for anything with children or visuals.

## References between nodes

- Within a scene, use a [unique name](https://docs.godotengine.org/en/stable/tutorials/scripting/scene_unique_nodes.html), `%HealthBar`, or an exported node, `@export var health_bar: ProgressBar`. Both still work after a node moves inside the scene, and `$A/B/C` breaks.
- A unique name works only inside its own scene.
- To reach many nodes of a kind, use a [group](https://docs.godotengine.org/en/stable/tutorials/scripting/groups.html). Name it in `snake_case`.
- Test what a node is by its class or group. A node's name changes when it is duplicated or renamed.

## Loading and creating nodes

- Set a new node's properties **before** `add_child()`, so its `_ready()` sees them ([logic preferences](https://docs.godotengine.org/en/stable/tutorials/best_practices/logic_preferences.html)).
- `preload()` a small, fixed dependency. Use `load()` for one that varies, and [`ResourceLoader.load_threaded_request()`](https://docs.godotengine.org/en/stable/tutorials/io/background_loading.html) for a level, so the game doesn't freeze.

## Pausing

Pause with `get_tree().paused = true` and give the pause menu the process mode **When Paused** or **Always** ([pausing](https://docs.godotengine.org/en/stable/tutorials/scripting/pausing_games.html)). A hand-made `is_paused` flag checked in each script misses physics, animations and timers.

## Layers for a large game

A studio of about 30 people keeps four folders with one-way dependencies ([GDQuest](https://www.gdquest.com/library/modular_game_architecture), **opinion** from production experience):

- `addons/` holds code any game could use. It depends on the engine only.
- `systems/` holds this game's rules. It uses `addons/`.
- `ui/` reads state from `systems/` and shows it. It changes none.
- `content/` holds levels, quests and characters. It uses `systems/`, and nothing depends on it.

Experiments live in `gyms/`, which the export leaves out. CI rejects an import in the wrong direction.

The article says most small teams don't need this. For a solo game, keep content apart from systems and stop there.

## Restructure safely

1. Pin the behavior with a test, or a recorded run when it can't be tested yet.
2. Move one responsibility out into its own scene or class. Keep the old public method and have it call the new one, until every caller has moved.
3. Search for callers in `.gd` and `.cs` files **and** in `[connection]` lines and exported paths of `.tscn` files. Names in strings (`call("take_damage")`, animation method tracks) don't show up as errors.
4. Run the check and commit. Then remove the old method in its own commit.
