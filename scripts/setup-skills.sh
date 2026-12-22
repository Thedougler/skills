#!/usr/bin/env bash
# Installs Nick's skills and Matt Pocock's for this user when they are missing: into ~/.agents/skills, linked into
# ~/.claude/skills. A source already in the skills CLI's lock file is left as it is. A failure never fails the setup.
set -euo pipefail

# CI and the software factory's runs load no skill of the user's.
[ "${CI:-}" != true ] || exit 0
# A Coder workspace installs them itself at each start, onto its volume (homelab-ops docs/services/coder.md, "Skills").
[ "${ENVBUILDER:-}" != true ] || exit 0

missing() { ! grep -qs "\"source\": \"$1\"" "$HOME/.agents/.skill-lock.json"; }
# The task `setup:skills` brings the skills CLI and its Node.js.
add() { skills add "$@" --global --agent universal claude-code --yes --no-telemetry; }

if missing Thedougler/skills; then
  add Thedougler/skills --skill '*' || echo "setup: could not install Thedougler/skills" >&2
fi

if missing mattpocock/skills; then
  # The skills his plugin publishes; the repository also holds drafts.
  # shellcheck disable=SC2016,SC2046 # JavaScript, and one argument per name
  add mattpocock/skills --skill $(
    curl -fsSL https://raw.githubusercontent.com/mattpocock/skills/main/.claude-plugin/plugin.json |
      node -p 'JSON.parse(fs.readFileSync(0)).skills.map((p) => p.split("/").pop()).join(" ")'
  ) || echo "setup: could not install mattpocock/skills" >&2
fi
