# Input, UI, localization, accessibility, audio and quitting

## Contents

- [Input](#input)
- [Screen sizes](#screen-sizes)
- [UI](#ui)
- [Localization](#localization)
- [Accessibility](#accessibility)
- [Audio](#audio)
- [Quitting and mobile](#quitting-and-mobile)

## Input

Source: [InputEvent](https://docs.godotengine.org/en/stable/tutorials/inputs/inputevent.html).

```bash
git grep -nE 'KEY_[A-Z0-9]+|is_key_pressed|JOY_BUTTON_|"ui_(up|down|left|right|accept|cancel)"' -- '*.gd' '*.cs'
```

- Read actions from the **Input Map** (`move_left`, `jump`), not key codes. Each action has a keyboard and a gamepad binding when the game supports both.
- Give the game its own actions. The built-in `ui_*` actions move the focus in menus, and the documentation says to keep them out of gameplay ([GUI navigation](https://docs.godotengine.org/en/stable/tutorials/ui/gui_navigation.html)).
- React to a press in `_unhandled_input()`, because an open menu then gets the event first. Read held movement with `Input.get_vector()` in `_physics_process()`.
- From 4.7, the mouse and keyboard no longer have device ID 0. Test an event's type instead of its device number ([4.7 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.7.html)).

## Screen sizes

Source: [multiple resolutions](https://docs.godotengine.org/en/stable/tutorials/rendering/multiple_resolutions.html).

| Game | Stretch mode | Also |
|---|---|---|
| Most 2D and 3D games | `canvas_items` | Aspect `expand`, for wide and tall screens |
| Pixel art | `viewport` | Scale mode `integer` (4.2 and later) |

640×360 is a good base size for pixel art, and 1920×1080 for other desktop games. In an existing game these are the owner's decision, because they change its look. Look at the smallest and widest supported size, and at 4:3 and 21:9.

## UI

- Lay out with [containers](https://docs.godotengine.org/en/stable/tutorials/ui/gui_containers.html), and [anchors](https://docs.godotengine.org/en/stable/tutorials/ui/size_and_anchors.html) for the outer frame. A script that sets the `position` of a control is a finding.
- Style with one [`Theme`](https://docs.godotengine.org/en/stable/tutorials/ui/gui_skinning.html) resource, set as the project's theme, and type variations for special cases. Overrides repeated on single controls belong in it.
- Every menu works with keyboard and gamepad. **Give one control the focus in code when the menu opens**, or key presses do nothing:

```gdscript
func _ready() -> void:
	%StartButton.grab_focus.call_deferred()
```

- UI shows state and emits what the player asked for. The game's systems change the state.

## Localization

Applies when the game will be translated. Ask the owner. Source: [internationalizing games](https://docs.godotengine.org/en/stable/tutorials/i18n/internationalizing_games.html).

- Text in code goes through `tr()`. A `Label` or `Button` translates its own text when it matches a key. Turn auto-translation off for a player's name.
- Translate whole sentences with named placeholders, because word order differs:

```gdscript
message.text = tr("PICKED_UP").format({character = character_name, item = item_name})
```

- Use a font with the scripts you need. The default font covers only part of Latin-1.
- Turn on [pseudolocalization](https://docs.godotengine.org/en/stable/tutorials/i18n/pseudolocalization.html) and go through each screen: plain text there is text you missed, and cut text needs more room.
- Start in the player's language (`OS.get_locale_language()`) and let them change it.

## Accessibility

Report what is missing as findings. A feature players will notice goes to the owner.

- Players can remap every action, and the game stores the mapping with its settings.
- Text can grow, and layouts hold when it does.
- Meaning never depends on color alone.
- Volume is adjustable for each kind of sound.
- Screen shake and flashes can be turned off.
- From 4.5, set [`accessibility_name`](https://docs.godotengine.org/en/stable/classes/class_control.html#class-control-property-accessibility-name) and `accessibility_description` on controls without text, such as icon buttons, for screen readers.

Apart from the last one, these are common practice (**opinion**), with more in the [Game Accessibility Guidelines](https://gameaccessibilityguidelines.com).

## Audio

Source: [audio buses](https://docs.godotengine.org/en/stable/tutorials/audio/audio_buses.html).

- Make buses for music, effects and voice that feed **Master**, and assign every player to one. A player left on Master ignores the volume settings.
- A volume slider sets its bus, not single players. Loudness is in decibels: convert the slider's 0 to 1 with `linear_to_db()`.
- Store the volumes with the settings and apply them at start.

## Quitting and mobile

Source: [quit requests](https://docs.godotengine.org/en/stable/tutorials/inputs/handling_quit_requests.html).

- Desktop: save on `NOTIFICATION_WM_CLOSE_REQUEST`. `get_tree().quit()` doesn't send it. A quit button sends it first with `get_tree().root.propagate_notification()`.
- Phones: that notification never comes. Save on `NOTIFICATION_APPLICATION_PAUSED`. iOS gives about 5 seconds.
- Android's Back button quits the game by default. Turn off **Quit On Go Back** and handle `NOTIFICATION_WM_GO_BACK_REQUEST` when Back should open a menu.
- Web: closing a tab didn't send a close request in one studio's games. Save at intervals and when the page loses focus (**measured**, [mekaigames](https://mekaigames.com/devlog/godot-save-load-system)).
