#!/usr/bin/env bash
# Sets up a checkout on any machine: installs mise when it is missing, then runs `mise run setup`, which holds the
# steps. Safe to repeat. The project's own steps go in the task `setup:project` in mise.toml, not here.
# Context7: /jdx/mise, "installing mise"
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

export PATH="$HOME/.local/bin:$PATH" MISE_YES=1
if ! command -v mise >/dev/null; then
  version=$(sed -n 's/^min_version = "\(.*\)"$/\1/p' .config/mise/conf.d/template.toml)
  # npm first: Claude Code's cloud containers reach the npm registry and not mise.run.
  if command -v npm >/dev/null; then
    npm install --global --prefix "$HOME/.local" "@jdxcode/mise@$version"
  else
    # The release's own file name for this machine, such as mise-v2026.12.14-linux-arm64.
    os=$(uname -s | sed 's/Darwin/macos/; s/Linux/linux/') arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')
    file="mise-v$version-$os-$arch" from="https://github.com/jdx/mise/releases/download/v$version"
    mkdir -p "$HOME/.local/bin"
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL --remote-name-all --output-dir "$tmp" "$from/$file" "$from/SHASUMS256.txt"
    sum="shasum -a 256" # macOS
    ! command -v sha256sum >/dev/null || sum=sha256sum
    (cd "$tmp" && awk -v f="./$file" '$2 == f' SHASUMS256.txt | $sum -c - >/dev/null)
    install -m 755 "$tmp/$file" "$HOME/.local/bin/mise"
    rm -rf "$tmp" # the script ends in exec, which skips the trap
  fi
fi
mise trust --quiet
exec mise run setup
