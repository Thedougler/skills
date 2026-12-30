# Engine version, upgrades and renderer

## Contents

- [Pin the version](#pin-the-version)
- [Know what is supported](#know-what-is-supported)
- [Upgrade one minor version at a time](#upgrade-one-minor-version-at-a-time)
- [Behavior changes by version](#behavior-changes-by-version)
- [Port from Godot 3](#port-from-godot-3)
- [Renderer](#renderer)

## Pin the version

`config/features` in `project.godot` gives only the minor version, such as `4.8`. When nothing in the repo gives the patch version, use the newest patch release of that minor version, from the [download archive](https://godotengine.org/download/archive/). A project file with `config_version=4` belongs to Godot 3, and 5 to Godot 4. Write the exact version (`4.8.0`, plus `.NET` when the game uses C#) in the README, and use that one version on every machine, in CI and for the export templates. An unpinned tool cost one team a day (**measured**, [solvr.dev](https://solvr.dev/blog/shipping-a-godot-47-phone-game-every-pipeline-fault-we-hit-its-cause-and-its-fix)). A C# project pins it in `global.json` too ([CSHARP.md](CSHARP.md)).

**Finding:** people, CI and templates use different versions, or nothing states the version.

## Know what is supported

In December 2026, 4.8 and 4.7 have full support, 4.6 gets security and platform fixes only, and 4.5 and older are end of life. Godot has no long-term support release. Look up the current state in the [release policy](https://docs.godotengine.org/en/stable/about/release_policy.html) and the [release list](https://godotengine.org/releases/).

- **Patch release** (4.7.1 to 4.7.2): take it at once.
- **Minor release** (4.7 to 4.8): take it soon, after reading its migration guide. An unsupported minor version is a High finding.
- **Major release:** the owner decides.

## Upgrade one minor version at a time

Upgrade after the baseline check exists. The target is the newest fully supported minor version that every addon and the test framework support, by their READMEs. An addon without support for that version is a finding, and the target is then the newest version it does support. For each minor version on the way:

1. Read its page in the [migration guides](https://docs.godotengine.org/en/stable/tutorials/migrating/index.html) and search the repo for every change it lists.
2. Change the pinned version everywhere, move the addons and the test framework to the releases for it, import, and run the check.
3. In the editor, run **Project > Tools > Upgrade Project Files** and commit the result alone ([4.6 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.6.html)). The documentation describes only this menu entry. Without an editor, ask the owner to run it.
4. Compare the screens with the baseline. Restore a changed look or feel with the setting the guide gives. When it gives none, ask the owner.

**Done when** the check passes on the new version and each listed change is either absent from the repo or handled.

## Behavior changes by version

Search the repo for these changes, because most of them don't raise an error. The guides list the rest.

| Version | What to look for |
|---|---|
| [4.4](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.4.html) | Scripts and shaders get [`.uid` files](https://godotengine.org/article/uid-changes-coming-to-godot-4-4/), which belong in git. `@export_file` stores a `uid://` path, and 4.5 adds `@export_file_path` for a plain one. `Curve` enforces its value range. Android sensors are off by default. |
| [4.5](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.5.html) | `Resource.duplicate(true)` copies only resources inside the same file. Use `duplicate_deep()` for external ones. `TileMapLayer` merges its colliders, so `get_coords_for_body_rid()` is less exact. With Jolt, `Area3D` always reports static bodies. |
| [4.6](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.6.html) | Scene files gain unique node IDs and lose `load_steps`, so diffs are large once. Glow and volumetric fog look brighter. `MeshInstance3D.skeleton` defaults to empty. `AStar` returns an empty path from a solid start point. New projects use Jolt, and Direct3D 12 on Windows. |
| [4.7](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.7.html) | An override inherits a typed return and must return a value. Mouse and keyboard no longer have device ID 0. The players' `area_mask` for audio defaults to 0. Blend spaces have a new sync mode. Jolt soft bodies and world boundaries behave differently. New projects stretch with `canvas_items` and `expand`. |
| [4.8](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.8.html) | Alt+Enter toggles fullscreen, so remove a hand-made toggle. A script can't inherit from its own inner class. .NET 10 is the minimum. The Android build folder has a new layout. New projects get different defaults for GUI focus, gamepad input in an unfocused window and ambient occlusion. |

A default that changed "for new projects" stays as it was in an existing game. Leave it, because switching changes how the game looks or plays.

## Port from Godot 3

A port is the owner's decision, because it costs real work. With a yes, work on a branch. Run `--validate-conversion-3to4` to list the renames and `--convert-3to4` to apply them. The [3 to 4 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.html) covers what the converter leaves. While the game stays on Godot 3, use the [3.6 documentation](https://docs.godotengine.org/en/3.6/) in place of this skill's rules for `.godot/`, `.uid` files and annotations.

## Renderer

| Renderer | Fits |
|---|---|
| Forward+ | 3D games for desktop |
| Mobile | Newer phones, XR, and simpler scenes on desktop |
| Compatibility | Web (the only choice there), old hardware, simple 2D |

A change of renderer is the owner's decision, because it changes the look. Report a mismatch, such as Forward+ in a web game ([renderers](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)).
