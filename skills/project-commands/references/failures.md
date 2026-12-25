# Failures and false greens

## From failure to green

In `/work/shop`, the cart total adds where it should multiply. The task fails with the test runner's own exit code and
names the test, the place and the values (trimmed to one of the two failing tests):

```console
$ mise run test packages/cart       # exit 1
ℹ tests 3
ℹ fail 2
test at packages/cart/test/total.test.mjs:5:1
✖ multiplies price by quantity
  252 !== 500
```

That is enough to act on. Ask for more only when it isn't:

- **One file:** `mise run test packages/cart/test/total.test.mjs`.
- **The task's arguments:** `mise run test --help`.
- **Quiet passes, full failures:** `mise run --output summary test` prints one line for a task that passes and
  everything for one that fails ([mise docs](https://mise.jdx.dev/tasks/running-tasks.html#only-what-failed)).

Fix the code, rerun the same focused command, then run `mise run check`.

## Which kind of failure is it?

The exit code alone doesn't tell. Exit 1 below is an assertion failure, a missing tool or a mistyped path, and exit 0
can mean that nothing was tested.

| Kind | What you see | Next step |
|---|---|---|
| Assertion failure | Node: `252 !== 500`, exit 1. unittest: `AssertionError: 1500 != 1000` with file and line, exit 1 | Fix the code, or the test when the requirement changed |
| Missing setup | `sh: 1: biome: not found`, exit 127. With a mise shim: `No version is set for shim: biome`, exit 1. No lint result in either | Fix the declaration, rerun setup ([workspaces.md](workspaces.md#a-missing-tool)) |
| Wrong target | `Could not find '…'`, exit 1 | Correct the path |
| Zero tests | Node, for a glob without a match: `ℹ tests 0`, **exit 0**. unittest: `Ran 0 tests`, `NO TESTS RAN`, exit 5. [pytest](https://docs.pytest.org/en/stable/reference/exit-codes.html): exit 5 | Correct the target, and rerun until your test is named |
| Filter without a match | Node with `--test-name-pattern=zzz`: `ℹ pass 3`, **exit 0**. The 3 are the files | Look for the test's name; a count can mislead |
| Cancelled by another task | `mise run check` with a failing `lint`: every test file shows ✖ and `cancelled 3`, `fail 0`; the last line names `[lint]` | Fix the task named last, or see both results with `mise run --continue-on-error check` |
| Skipped test | A `skipped` count above 0 in the summary | Find the reason for the skip, and report the test as not run |
| Skipped task | mise: `sources up-to-date, skipping` | An earlier pass on the same inputs; `mise run --force <task>` runs it again |

The code you see may not be the test tool's own:

- **The runner.** `mise run` and `just` kept the tool's code in these runs. GNU make exits 2 for any failed recipe, and
  prints the tool's own code as `Error N`.
- **A pipe.** `mise run test | tail` returns the exit code of `tail`. Run the task without the pipe, or with
  `set -o pipefail` in Bash.

## Compare before and after

Both sides have the same planted bug, the same clean shell and the same coverage. Each starts with a failing run of
`packages/cart`, reruns it after the fix, then runs all 4 tests. "Before" is the repository with only its README.
"After" has the tasks and `scripts/setup.sh`. Both paths show the same evidence: the test's name, `total.test.mjs:5:1`
and `252 !== 500`.

| | Calls | Command bytes | Output bytes | Exit codes in order |
|---|---|---|---|---|
| Before | 6 | 478 | 2618 | 0, 127, 0, 1, 0, 0 |
| After, with setup | 5 | 93 | 3523 | 0, 0, 1, 0, 0 |

- **Before** spends its first three calls on the README, a `node` that isn't on `PATH` (127), and a search for an
  installed one. The last three each repeat the long command with its export and generation step.
- **After** runs `scripts/setup.sh`, `mise tasks`, `mise run test packages/cart` twice, and `mise run test`.

Calls and command bytes fell, and the wrong turn (127) is gone. **Output grew by 905 bytes**: setup printed 679, and the
runner adds its own lines. So the gain is that nobody reconstructs the environment, and the next improvement is a
quieter setup. This is one small repository, an illustration of the method and not a benchmark.
