# Saves, settings and untrusted data

## Contents

- [Find the problems](#find-the-problems)
- [Where saves live](#where-saves-live)
- [Choose a format](#choose-a-format)
- [Write safely](#write-safely)
- [Version every save](#version-every-save)
- [Change the format of a released game](#change-the-format-of-a-released-game)

## Find the problems

```bash
git grep -nE 'user://|ResourceSaver|store_var|get_var|bytes_to_var|str_to_var|ConfigFile|allow_object_decoding|load_resource_pack' -- '*.gd' '*.cs'
```

For each hit, find out who can change the file. Then find out what the game does with a damaged one, and with one from an older or newer version.

## Where saves live

Write to `user://`, because `res://` is read-only in an export. By default, `user://` is `app_userdata/<project name>` in Godot's data folder ([data paths](https://docs.godotengine.org/en/stable/tutorials/io/data_paths.html)).

**Renaming the project moves that folder, and every save seems to vanish.** Before the first public build, turn on `application/config/use_custom_user_dir` and set `custom_user_dir_name`. In a released game, that setting moves the folder too. Set the name to the **old** path, as [mekaigames](https://mekaigames.com/devlog/godot-save-load-system) did. The alternative is to copy the old files over at first start.

Keep settings and progress in separate files, so that a damaged save doesn't lose the key bindings.

## Choose a format

**Loading some formats can run code.** A player who loads a save from the internet then runs a stranger's program.

| Format | Use it for |
|---|---|
| JSON | Progress. It can't contain objects |
| `store_var()` and `get_var()` with objects off (the default) | Progress, when you need Godot's types or a compact file |
| `ConfigFile` | The game's own local settings. GDQuest reports that it decodes objects by default, and the class reference doesn't promise safety, so keep it away from files players share. It also loads a file that was cut short without an error (**measured**, mekaigames) |
| `.tres`, `.res` | The game's own content. As a save, it can run a script inside the file ([GDQuest](https://www.gdquest.com/library/save_game_godot4)) |
| `get_var(true)`, `bytes_to_var_with_objects()`, `str_to_var()` | Nothing that comes from outside the game |

Loading a `.tres` from `user://`, or decoding with objects on, is a Critical finding.

JSON has traps. Every number comes back as a `float`, and `2 in [2.0]` is false. Every dictionary key comes back as a `String`. It has no `Vector2`. Convert when you load, and check each field's type and range before you use it ([saving games](https://docs.godotengine.org/en/stable/tutorials/io/saving_games.html)).

## Write safely

Write a temporary file, check for errors, then rename. Killing the game during a direct write broke 28 of 40 saves; with this order, 0 of 40 (**measured** on 4.5.1, [mekaigames](https://mekaigames.com/devlog/godot-save-load-system), whose code this follows):

```gdscript
static func write_save(data: Dictionary, path: String) -> Error:
	var temporary_path := path + ".tmp"
	var file := FileAccess.open(temporary_path, FileAccess.WRITE)
	if file == null:
		return FileAccess.get_open_error()
	file.store_string(JSON.stringify(data))
	file.flush()
	var error := file.get_error()  # A full disk shows up here, not in open().
	file.close()
	if error != OK:
		DirAccess.remove_absolute(temporary_path)
		return error
	return DirAccess.rename_absolute(temporary_path, path)
```

- Tell the player when saving fails.
- Keep the previous valid save as a backup, and try it when the newest doesn't load. A damaged save never replaces a good backup.
- When a save can't be read, leave the file where it is. Overwriting it with a new game destroys the player's progress.

## Version every save

- Put a `version` number in each save. In a released game, a save without one is version 1.
- Write one function for each step from version N to N + 1, and run them in order when loading.
- A released step never changes, because someone still has a file that needs it.
- Refuse a save from a newer version with a message, and leave the file alone.
- Keep one real save from each released version in the tests, and load them all. To get old ones, build each release tag and play it, or ask the owner for players' files. Without tags, read the save code's history (`git log -p -- <file>`) for every format it has written, and note that those samples are made by hand.

## Change the format of a released game

Players' saves are user data. A new format needs a migration that reads the old files, tested with real ones, **before** the old code goes. When the old format is unsafe, such as `.tres`, the migration still has to read it once. Use a loader made for that, such as [Godot Safe Resource Loader](https://godotengine.org/asset-library/asset/2249), which checks the file for code first. Accepting that risk or dropping old saves is the owner's decision.
