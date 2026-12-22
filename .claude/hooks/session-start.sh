#!/usr/bin/env bash
# Sets up the checkout when a Claude Code cloud session starts; does nothing on your own machine.
# https://code.claude.com/docs/en/cloud-environments#install-dependencies-with-a-sessionstart-hook
set -euo pipefail
[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0

note=""
"$CLAUDE_PROJECT_DIR/scripts/setup.sh" >&2 ||
  note='"additionalContext": "scripts/setup.sh failed, so tools or dependencies may be missing. Run it to see why.", '
# Later commands find mise and the tools it installed.
echo "export PATH=\"\$HOME/.local/share/mise/shims:\$HOME/.local/bin:\$PATH\"" >>"$CLAUDE_ENV_FILE"
# The skills arrived after Claude Code looked for them.
echo "{\"hookSpecificOutput\": {\"hookEventName\": \"SessionStart\", ${note}\"reloadSkills\": true}}"
