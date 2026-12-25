# Composition, monorepos and other runners

## A monorepo with mise

`/work/shop` has two packages, `cart` and `pricing`. Its `test` and `lint` tasks each take paths and each declare
`depends = ["generate"]`, as [setup-and-tasks.md](setup-and-tasks.md) shows for `test`. One more task composes them:

```toml
[tasks.check]
description = "Full verification: lint and every test"
depends = ["lint", "test"]
```

| Need | Command | What ran |
|---|---|---|
| One test file | `mise run test packages/cart/test/total.test.mjs` | 2 tests |
| One package | `mise run test packages/cart` | 3 tests |
| Lint and test one package | `mise run lint packages/cart ::: test packages/cart` | Both in parallel, `generate` once |
| Full verification | `mise run check` | Lint and all 4 tests in parallel, `generate` once |

**Check where the arguments go.** `mise run check packages/cart` drops the path without a warning, lints all 8 files and
runs all 4 tests, because `check` only has `depends`. Use the `:::` form for one package. To forward an argument, give
both tasks a `usage` spec and
[pass it in `depends`](https://mise.jdx.dev/tasks/task-configuration.html#passing-parent-task-arguments-to-dependencies):
`depends = [{ task = "build", args = ["{{ usage.app }}"] }]`. In just, a dependency takes it in parentheses:
`push target: (build target)`.

npm workspaces have the package target built in: `npm test --workspace=a` runs one package, and
`npm test --workspaces` runs all of them.

## When to broaden

With a bug in `pricing`, the focused run on the other package still passes:

```console
$ mise run test packages/cart       # exit 0, 3 pass
$ mise run check                    # exit 1
test at packages/pricing/test/discount.test.mjs:5:1
1100 !== 900
```

Broaden when any of these holds:

- You are about to finish a change, and [step 4](../SKILL.md#4-run-focused-then-broad) requires more than the focused
  run.
- You changed something other packages use: shared code, generated files, configuration, a lockfile or a tool version.
- The focused run is green, and the reported problem is still there.

Between edits, keep to the focused run. Repeat a full verification only when its inputs change.

## A Python project with just

`just --list` shows one recipe, `test`:

```just
set positional-arguments

# Run every test, or only the unittest names given
test *names:
    uv run --locked python -m unittest "$@"
```

It pins its environment through `uv` and takes test names, so it needs nothing from you:

```console
$ just test tests.test_due.Due.test_no_fee_on_day_thirty
Ran 1 test
```

Exit 0, zero edits, and no second runner.

## A docs-only project with make

The repository contains a README, a `docs/` folder and a `Makefile` with one target, `links`, which runs
`lychee --offline --no-progress README.md docs`:

```console
$ make links
2 OK, 0 Errors
```

The link check is the full verification here. With a broken link it exits 2 and names `README.md`, the position
`(at 3:10)` and the missing target. Report that the links passed. A test suite or a language runtime would add setup and
check nothing in this repository.
