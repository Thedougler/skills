# Setup, tasks and probes

The sample repository `/work/shop` uses mise. The same moves apply to a version file and an npm script, or to `uv` and a
justfile.

## Repeated preparation becomes declared setup

The README says "Needs Node 26. Generate the rates before testing". Each session finds Node again and types this for
every run:

```sh
export PATH=$HOME/.local/share/mise/installs/node/26.15.1/bin:$PATH; node scripts/generate-rates.mjs && node --test packages/cart
```

Move each repeated part to its own place:

| Repeats | Goes to |
|---|---|
| The runtime's path | A pinned version in `[tools]` |
| Generating the rates | A prerequisite of the test task |
| `packages/cart`, which changes per run | An argument |

```toml
[tools]
node = "26.15.1"

[tasks.generate]
description = "Generate the pricing rates"
run = "node scripts/generate-rates.mjs"

[tasks.test]
description = "Run every test, or only the files and directories given"
usage = 'arg "[paths]" var=#true help="Test files or directories, such as packages/cart"'
depends = ["generate"]
run = "node --test {% for p in usage.paths %}{{ p | quote }} {% endfor %}"
```

One task now covers a package, a file and the whole suite:

```sh
mise run test packages/cart                             # 3 tests
mise run test packages/cart/test/total.test.mjs         # 2 tests
mise run test "packages/cart/test/gift wrap.test.mjs"   # 1 test; the quoted path stays one argument
mise run test                                           # all 4 tests
```

It also works in a non-interactive shell where `node` alone exits 127, because mise loads the pinned tools for the task.

A mise task whose `run` is one plain command already takes arguments: with `run = "node --test"`, mise appends them,
quoted. Add [`usage`](https://mise.jdx.dev/tasks/task-arguments.html) for `--help` and validation. Elsewhere,
`npm run test -- --grep="pattern"` forwards a flag, and a just recipe declares a parameter (`test *names:`).

## Use an existing task as it is

The next change is in the cart package. `mise tasks` prints four lines:

```console
$ mise tasks
check     Full verification: lint and every test
generate  Generate the pricing rates
lint      Lint everything, or only the files and directories given
test      Run every test, or only the files and directories given
```

`mise run test packages/cart` is the command, with zero edits to the repository. A `test:cart` task would only be a
second name for it, and one more line in every later listing.

## Keep a one-off probe ad hoc

What does `total` return for an item without a quantity? One call in the project's environment answers it:

```console
$ mise exec -- node -e 'import("./packages/cart/cart.mjs").then(m => console.log(m.total([{cents: 250}])))'
NaN
```

The probe leaves the repository unchanged. When the answer shows a bug, its lasting form is a test, which the `test`
task already runs.
