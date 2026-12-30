# C# and native extensions

## C# limits to check first

| Fact | Consequence |
|---|---|
| Godot 4 can't export a C# game to the web | A web target with C# is a Critical finding, and the owner decides |
| Android and iOS export is experimental | Test on a device early |
| Godot 4.8 needs .NET 10 | Upgrade the SDK together with the engine |
| Godot's profiler doesn't cover C# | Use a .NET profiler |

Sources: the pages on [C# basics](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_basics.html), [4.8 guide](https://docs.godotengine.org/en/stable/tutorials/migrating/upgrading_to_godot_4.8.html), [profiler](https://docs.godotengine.org/en/stable/tutorials/scripting/debug/the_profiler.html).

## Project setup

- Commit the `.sln` and `.csproj` files. Ignore `bin/` and `obj/`.
- Pin the .NET SDK and `Godot.NET.Sdk` in `global.json`. With the SDK version there, write `<Project Sdk="Godot.NET.Sdk">` without a version in the `.csproj` ([setup-godot](https://github.com/chickensoft-games/setup-godot)).
- Use the .NET build of the engine and its own export templates on every machine and in CI.
- Compile before each run: `dotnet build`. Godot can't load a class that didn't compile.

## Style and lint

Follow the official [C# style guide](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_style_guide.html): 4 spaces, braces on their own line, `PascalCase` for types, methods and properties, and `_camelCase` for private fields. Put the rules in `.editorconfig` and check them with `dotnet format --verify-no-changes`. Raise the compiler's warnings to errors with `TreatWarningsAsErrors` once there are none left.

## Godot's C# API

- A script class is `partial`, and its name matches its file's name.
- Connect signals with `+=`, and disconnect from an object that lives longer than this one with `-=` in `_ExitTree()` ([C# signals](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_signals.html)).
- `Position.X = 5` doesn't compile, because `Position` returns a copy. Assign a whole new vector, or use `with` ([API differences](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_differences.html)).
- Use `nameof` or the generated `MethodName`, `PropertyName` and `SignalName` in place of strings.
- When GDScript and C# meet, keep the calls between them few and in one place, because neither compiler checks them ([cross-language scripting](https://docs.godotengine.org/en/stable/tutorials/scripting/cross_language_scripting.html)).

Mixing both languages is fine when each has its area. Rewriting one in the other is the owner's decision.

## Native extensions

Use [GDExtension](https://docs.godotengine.org/en/stable/engine_details/engine_api/gdextension/what_is_gdextension.html) for a native library, or for a slow part you have measured. Each extension needs a build for every target platform. A platform missing from its `.gdextension` file fails only in that platform's export, so compare the file with `export_presets.cfg`. Check its supported Godot versions before each engine upgrade.
