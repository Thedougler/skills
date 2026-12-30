# Repository, files and addons

## Contents

- [Find the problems](#find-the-problems)
- [What belongs in git](#what-belongs-in-git)
- [UID files](#uid-files)
- [Line endings and large files](#line-endings-and-large-files)
- [Names and folders](#names-and-folders)
- [Addons](#addons)

## Find the problems

Run these from the folder with `project.godot` in it:

```bash
# Tracked caches, generated files and secrets
git ls-files | grep -E '(^|/)\.(godot|import)/|\.translation$|export_credentials\.cfg$|\.(keystore|jks|p12|pfx)$'

# Scripts and shaders without a .uid file (Godot 4.4 and later)
git ls-files '*.gd' '*.cs' '*.gdshader' | while read -r f; do [ -f "$f.uid" ] || echo "$f"; done

# Two paths that differ only in case
git ls-files | sort -f | uniq -di

# res:// paths in code and scenes that match no tracked file exactly
git grep -hoE "res://[^\"']+\.[a-z0-9]+" -- '*.gd' '*.cs' '*.tscn' '*.tres' project.godot |
  sed 's|^res://||' | sort -u | grep -vxFf <(git ls-files)
```

Read the last list by hand. A path that the code builds or creates is fine. One that differs only in case breaks the exported game.

## What belongs in git

| Commit | Ignore |
|---|---|
| `project.godot`, scenes, scripts, resources, source assets | `.godot/` (the cache) |
| `*.import` files, which hold import settings | `*.translation`, generated from CSV |
| `*.uid` files (4.4 and later) | Build output, test reports and logs |
| `export_presets.cfg` | Keystores, certificates and passwords |

```gitignore
.godot/
*.translation
build/
reports/
*.log
```

Source: [version control](https://docs.godotengine.org/en/stable/tutorials/best_practices/version_control_systems.html). Add the C# folders with the standard `dotnet new gitignore`.

- **Export secrets** live in `.godot/export_credentials.cfg`, which stays ignored. Godot 4.0 and 3.x may keep them in `export_presets.cfg`, so read that file and its history (`git log -p -- export_presets.cfg`).
- **A secret that was ever committed is leaked.** Replace it at its issuer first. Removing it from history is the owner's decision and doesn't make the old secret safe.
- A tracked cache comes out with `git rm -r --cached .godot`, in its own commit.

## UID files

Since 4.4, Godot tracks scripts and shaders by the ID in the `.uid` file beside them ([UID changes](https://godotengine.org/article/uid-changes-coming-to-godot-4-4/)).

- Move, rename or delete a script or shader **together with its `.uid` file**.
- When `.uid` files are missing, import the project, commit the files that creates, and run the search above again.
- After an upgrade to 4.4 or later, save every scene and resource once, in one commit ([ENGINE.md](ENGINE.md)).

## Line endings and large files

Godot writes LF. This `.gitattributes` keeps it so on every system:

```gitattributes
* text=auto eol=lf
```

In an existing repo, run `git add --renormalize .` after adding it, and commit the result alone.

In a new game, use Git LFS for large binary assets, and set it up **before** the first one is committed. The version control page has a full pattern list with lines like these:

```gitattributes
*.png filter=lfs diff=lfs merge=lfs -text
*.glb filter=lfs diff=lfs merge=lfs -text
*.ogg filter=lfs diff=lfs merge=lfs -text
```

In an existing repo, LFS is the owner's decision, because the git host must store the files and every clone needs LFS installed. Give the owner both ways: `git lfs migrate import --no-rewrite` converts files in a new commit and leaves the history large, and a plain `git lfs migrate import` rewrites the history ([git-lfs-migrate](https://github.com/git-lfs/git-lfs/blob/main/docs/man/git-lfs-migrate.adoc)).

## Names and folders

Source: [project organization](https://docs.godotengine.org/en/stable/tutorials/best_practices/project_organization.html).

- Files and folders are `snake_case`, and C# files are `PascalCase` after their class. Node names are `PascalCase`.
- **The exported game is case-sensitive.** `Player.png` loaded as `player.png` works on Windows and macOS and fails in the export.
- Assets sit beside the scene that uses them: `characters/player/` holds the scene, script and sprites of the player. Some teams separate code from assets instead ([Swallowtail](https://regiellis.github.io/godot-mcp-go/docs/guides/project-structure), **opinion**). A repo that already does one of these consistently keeps it.
- Third-party code goes in `addons/`.
- A folder that isn't part of the game, such as `docs/` or `build/`, holds an empty `.gdignore` file, so Godot doesn't import it.

Move files in the editor's FileSystem dock where you can, because it updates references. Outside it, move the `.import` or `.uid` file along, search for the old `res://` path, and run the check.

## Addons

No package manager is a clear standard. The plain default is to commit `addons/<name>/` and record it:

| Record | Why |
|---|---|
| Source URL, exact tag or commit, license | So the next person can update it or replace it |
| Engine versions it supports | So an upgrade doesn't surprise you |
| Local changes, each with its reason | An update overwrites them |

- Keep the manager a repo already uses. [GodotEnv](https://github.com/chickensoft-games/GodotEnv) is active and reads `addons.json`. The last release of [gd-plug](https://github.com/imjp94/gd-plug) was in 2024.
- Compare each addon with its recorded release. An unrecorded edit is a finding. Record it and offer it upstream, or move it into the game's own code.
- Remove an addon nothing uses. Check the autoloads, enabled plugins, scenes and scripts first.
- An addon runs as code in the editor and in the game, so read what a new one does before you enable it.
