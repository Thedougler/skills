# CI, export and release

## Contents

- [The pipeline](#the-pipeline)
- [Export settings](#export-settings)
- [Start the exported build](#start-the-exported-build)
- [Platforms and signing](#platforms-and-signing)
- [Release](#release)
- [Crash reports and logs](#crash-reports-and-logs)
- [Patches and mods](#patches-and-mods)

## The pipeline

Run these in order, with the same commands people run locally: lint and format, import, tests, export, **start the exported build**. This outline is for GitHub Actions. Another CI system runs the same commands. The container `barichello/godot-ci:<version>` has the engine and its templates ([godot-ci](https://github.com/abarichello/godot-ci)).

```yaml
name: Check
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
defaults:
  run:
    shell: bash  # Turns on pipefail, so a failure before `| tee` counts
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          lfs: true
      # Inputs: https://github.com/chickensoft-games/setup-godot
      - uses: chickensoft-games/setup-godot@v2
        with:
          version: 4.8.0
          use-dotnet: false
          include-templates: true
      - name: Lint and format
        run: pipx run pre-commit run --all-files
      - name: Import
        run: godot --headless --path . --import
      - name: Test
        run: |
          godot --headless --path . -s -d --remote-debug tcp://127.0.0.1:0 \
            res://addons/gdUnit4/bin/GdUnitCmdTool.gd -c -a res://test -rd res://reports 2>&1 | tee test.log
          if grep -E 'ERROR:|Parse Error' test.log; then exit 1; fi
          grep -rqE '<testsuites[^>]* tests="[1-9]' reports --include=results.xml
      - name: Export
        run: |
          mkdir -p build/linux
          godot --headless --path . --export-release "Linux" build/linux/game.x86_64
      - name: Start the exported build
        run: |
          ./build/linux/game.x86_64 --headless --fixed-fps 60 --quit-after 300 2>&1 | tee export.log
          grep -q 'GAME READY' export.log
          if grep -E 'ERROR:|Parse Error' export.log; then exit 1; fi
      - uses: actions/upload-artifact@v7
        with:
          name: linux
          path: build/linux
```

- Replace `4.8.0` with the pinned version, `main` with the repo's branch, and `Linux` with the name of the preset. `version` takes all three numbers. `use-dotnet` defaults to **true**, so state it.
- A test that provokes an error on purpose prints an `ERROR:` line too. Keep such tests in their own folder and step, and judge that step by its report alone.
- gdUnit4 before version 7 needs `--ignoreHeadlessMode` in the test step ([VERIFICATION.md](VERIFICATION.md#run-the-tests)).
- The third-party [gdUnit4-action](https://github.com/godot-gdunit-labs/gdUnit4-action) runs the same tests and publishes the report.
- Look up the newest release of each action before you pin it.

## Export settings

Source: [exporting projects](https://docs.godotengine.org/en/stable/tutorials/export/exporting_projects.html).

- Without a preset for the CI runner's platform, add one, because the build check needs a build that CI can start. Without an editor, copy the block for that platform from godot-ci's [example presets](https://github.com/abarichello/godot-ci/blob/master/test-project/export_presets.cfg) and set its name and filters. It isn't a new target platform.
- The preset's name must match `export_presets.cfg` exactly, including case.
- The output path is relative to the folder of `project.godot`, and its directory must exist.
- The export templates have the engine's exact version.
- **Only resources are exported.** `.json`, `.csv` and `.txt` files that the game reads itself need the preset's include filter, such as `*.json, *.csv`. In the editor they load, and in the export they are missing.
- Every resource under `res://` is exported by default, tests included. Put `test/*`, `reports/*` and `tools/*` in the preset's exclude filter.
- Files and folders that start with a period are never exported.
- `res://` is read-only in an export, so write to `user://`.
- Use [feature tags](https://docs.godotengine.org/en/stable/tutorials/export/feature_tags.html) (`OS.has_feature("web")`) for a difference between platforms, and `OS.is_debug_build()` to keep cheats and debug screens out of a release.

## Start the exported build

When the export filter leaves a file out, the checks on the source folder still pass (**measured**, [solvr.dev](https://solvr.dev/blog/shipping-a-godot-47-phone-game-every-pipeline-fault-we-hit-its-cause-and-its-fix)). So start the exported file itself. It passes on the same three points as a run from source: the `GAME READY` line, exit code 0 and output without errors ([VERIFICATION.md](VERIFICATION.md#exit-code-0-isnt-proof)). The last step of the pipeline above has the commands.

- The line comes from the game itself, because official release templates ignore `--script`.
- A release build writes `print()` output when it exits. A build that you stop from outside loses it, unless `application/run/flush_stdout_on_print` is on.
- The title screen isn't the game. Start a level and load a save too, by hand or with a debug option of the game's own.
- For the web, serve the folder, open it in a browser and read the console. For a phone, use a device or an emulator and read its log.
- Report each platform you didn't start as unverified, even when its export succeeded.

## Platforms and signing

| Platform | Needs |
|---|---|
| [Windows](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_windows.html) | A code-signing certificate |
| [macOS](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_macos.html) | Signing and notarization |
| [iOS](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_ios.html) | macOS with Xcode, and a provisioning profile |
| [Android](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_android.html) | A release keystore with a backup |
| [Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) | The Compatibility renderer, and no C#. Threads need cross-origin isolation headers, and the default without threads (4.3 and later) doesn't |
| [Dedicated server](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_dedicated_servers.html) | A preset in the dedicated server export mode, which strips visuals |

- Pass signing data through the environment variables those pages list, such as `GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD`, from the CI system's secret store.
- On the web, sounds play as samples by default, and samples have no bus effects. Browsers also pause a hidden tab.
- The [shader baker](https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html) (4.5 and later) shortens the first start, mainly with Direct3D 12 and Metal. It doesn't work with `--headless` or the Compatibility renderer, so a headless CI export silently lacks it.

## Release

1. Set **Project Settings > Application > Config > Version**, and show it in the game.
2. Tag the commit with the same version, and build the release from that tag in CI.
3. Keep every released build, and one save file from it for the migration tests ([SAVES.md](SAVES.md)).
4. Upload with the store's own tool: [butler](https://itch.io/docs/butler/) for itch.io, [steam-deploy](https://github.com/game-ci/steam-deploy) for Steam.

Publishing is the owner's step, unless they have automated it.

## Crash reports and logs

Source: [logging](https://docs.godotengine.org/en/stable/tutorials/scripting/logging.html).

- Turn on **Debug > Settings > GDScript > Always Track Call Stacks**, so an error in a release build shows its script and line.
- From 4.5, a custom `Logger` added with `OS.add_logger()` receives every message and error. It is called from several threads, so guard its data with a `Mutex`.
- [Sentry for Godot](https://github.com/getsentry/sentry-godot) is the common hosted service. Sending players' data needs the owner's decision and the players' consent.

## Patches and mods

A PCK file can hold scripts, and loading it runs them ([PCK files](https://docs.godotengine.org/en/stable/tutorials/export/exporting_pcks.html)). Verify a patch's signature before you load it. Treat a mod as untrusted code, and tell players so.
