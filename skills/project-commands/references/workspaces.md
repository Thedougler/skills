# Dev containers and worktrees

One setup script, called by every kind of workspace, makes `mise run test packages/cart` work the same in each. The
example is `/work/shop`, with the `mise.toml` from [setup-and-tasks.md](setup-and-tasks.md).

## One setup, safe to repeat

`scripts/setup.sh`:

```sh
#!/usr/bin/env bash
# Everything a fresh checkout needs. Safe to repeat.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/bin:$PATH"
mise trust --quiet mise.toml
mise install
```

- **Repeatable:** a second run with the network blocked reported `all tools are installed` and exited 0.
- **Trust for this checkout only:** this `mise.toml` contains templates, so mise wants it
  [trusted](https://mise.jdx.dev/security.html#what-needs-trust). `mise run` trusts it by itself, but `mise tasks` in a
  fresh checkout without a terminal failed with `Config files in … are not trusted`, exit 1. A global
  `trusted_config_paths` would hide that on one machine. mise also trusts every config when `CI` is set, so test with
  `CI` unset. Trust lets the project run code: read an unfamiliar repository's configuration before you run its setup.

Prove it in a clean, non-interactive environment, without your shell startup files. Put only mise's own folder in front
of the system's:

```sh
mise_dir=$(dirname "$(sh -c 'command -v mise')")
env -i HOME="$HOME" PATH="$mise_dir:/usr/bin:/bin" mise run test packages/cart </dev/null
```

## Coder dev container

`.devcontainer/devcontainer.json`:

```json
{
  "name": "shop",
  "build": { "dockerfile": "Dockerfile" },
  "remoteUser": "vscode",
  "postCreateCommand": "scripts/setup.sh"
}
```

`.devcontainer/Dockerfile`:

```dockerfile
FROM mcr.microsoft.com/devcontainers/base:3.0.14-ubuntu26.04
COPY --from=ghcr.io/jdx/mise:2026.12.14 /usr/local/bin/mise /usr/local/bin/mise
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 && rm -rf /var/lib/apt/lists/*
USER vscode
```

The image contains the system packages and mise. The project's tools come from `mise.toml` through the
[`postCreateCommand`](https://containers.dev/implementors/json_reference/#lifecycle-scripts), so no version is written
twice.

Coder starts such a container through its
[Dev Containers integration](https://coder.com/docs/admin/integrations/devcontainers/integration), or builds the
workspace from it with [Envbuilder](https://coder.com/docs/admin/integrations/devcontainers/envbuilder), which is in
maintenance mode. These results come from Envbuilder 1.3.0 in local Docker, not from a Coder deployment. In a plain `sh`
with no `node` on `PATH`:

```sh
mise tasks                      # 4 tasks
mise run test packages/cart     # exit 0, 3 pass
mise run test packages/cart     # with the planted bug: exit 1, 2 of 3 fail
```

## Paseo worktree

`paseo.json` calls the same script and the same task:

```json
{
  "worktree": { "setup": "scripts/setup.sh" },
  "scripts": {
    "test-cart": { "command": "mise run test packages/cart" }
  }
}
```

```sh
paseo workspace create --isolation worktree --mode branch-off \
  --new-branch lab/a --worktree-slug a --base refs/heads/main
```

Paseo runs `setup` [once, after it creates the worktree](https://paseo.sh/docs/worktrees#setup-and-teardown). In two
worktrees made this way (Paseo 0.22.4):

- `mise tasks` worked at once in a clean shell, because setup had trusted the checkout.
- **State is local to its worktree:** with the bug planted in `a`, `mise run test packages/cart` exited 1 in `a` and 0
  in `b`, and `git status` in `b` was empty.

Keep it that way: write generated files, dependencies and test data inside the checkout and ignore them in Git. A shared
path or a fixed port lets one worktree change another's result.

## What one project needs beyond this

Extend the matching declaration, and leave the task names as they are:

| Need | Declare it in |
|---|---|
| A tool or runtime | `mise.toml`, `[tools]` |
| A system package | The Dockerfile, such as `libatomic1` here |
| A further setup step | `scripts/setup.sh`, so that every workspace gets it |
| An editor extension or client setting | `customizations` in `devcontainer.json` |
| An ignored local file, such as `.env`, in new worktrees | [`.worktreeinclude`](https://paseo.sh/docs/worktrees#copy-local-files-with-worktreeinclude) |
| A port for a service in each worktree | A `paseo.json` script with `"type": "service"` that binds to `$PASEO_PORT` |

The last two rows come from Paseo's documentation. The runs above didn't exercise them.

## A missing tool

In the container, lint fails without a lint result:

```console
$ mise run lint packages/cart     # exit 127
sh: 1: biome: not found
$ mise which biome                # exit 1
```

1. **Read the declaration.** `[tools]` in `mise.toml` has no line for Biome. That is the cause.
2. **Restore it there:** `"aqua:biomejs/biome" = "2.5.4"`.
3. **Rerun the setup:** `scripts/setup.sh`.
4. **Rerun the task:** `mise run lint packages/cart` prints `Checked 3 files` and exits 0.

On a machine where another project already installed Biome, the same gap reads `No version is set for shim: biome`,
exit 1, and mise suggests `mise use -g`. That global install, or an export in `~/.bashrc`, makes this machine green and
leaves the next workspace broken. When the declaration is right and the tool is still missing, setup didn't run or
failed: run it by hand and read its first error.
