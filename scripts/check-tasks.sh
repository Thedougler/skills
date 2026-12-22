#!/usr/bin/env bash
# The check `ci:tasks` (repo-template's README.md, "The standard tasks"): every standard task exists, workflows and image builds
# call them instead of spelling out commands, only the setup installs anything, and everything has a version.
# A line that has to run a command itself says why in a comment on the line above: `# direct: <reason>`. The reason
# covers the lines the command continues on with a backslash.
# repo-template owns this file.
# Context7: /jdx/mise, "mise tasks ls json"
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
root=$(pwd -P)
failed=0
problem() {
  echo "$1" >&2
  failed=1
}

# Of this project's own config: a person's global mise tasks are listed too.
tasks=$(mise tasks ls --json | jq --arg root "$root/" '[.[] | select(.source | startswith($root))]')
for name in setup build lint test ci fmt; do
  jq -e --arg n "$name" 'any(.name == $n)' <<<"$tasks" >/dev/null || problem "mise.toml: there is no task \`$name\`"
done
# The template's own `test` does nothing, which has to be a project's decision.
jq -e --arg own "$root/mise.toml" 'any(.name == "test" and (.source == $own or any(.config_sources[]?; . == $own)))' \
  <<<"$tasks" >/dev/null || problem "mise.toml: define the task \`test\`, such as \`depends = [\"ci:test\"]\`"

# The setup builds, and so does every check that needs the build.
jq -e 'any(.name == "build" and .run != ["true"] and ((.sources | length) == 0 or (.outputs | type != "array" or length == 0))) | not' \
  <<<"$tasks" >/dev/null || problem "mise.toml: \`build\` needs \`sources\` and \`outputs\`, so that it does nothing when nothing changed"

installs='(^|[^[:alnum:]_-])((npm|pnpm) (ci|install|i)|(yarn|bun) install|playwright(@[^ ]*)? install|apt(-get)? ([^|;&]* )?install|apk add|brew install|pip3? install|pipx install|uv (sync|pip install|tool install)|mise (install|use)|(cargo|go|gem) install|dotnet restore)([^[:alnum:]_-]|$)'
outside=$(jq -r --arg re "${installs//\[:alnum:\]/A-Za-z0-9}" '.[] | select(.name | test("^setup(:|$)") | not) | .name as $n
  | [.run] | flatten | .[] | strings | select(test($re)) | $n' <<<"$tasks" | sort -u)
for name in $outside; do
  problem "mise.toml: \`$name\` installs something. Declare it for \`mise run setup\` (https://github.com/Thedougler/repo-template#setup) and name setup:deps or setup:project in \`depends\`"
done

# scan <what>, files on stdin: awk prints each line that breaks a rule, as file:line.
# shellcheck disable=SC2016 # an awk program
scan() {
  tr '\n' '\0' | INSTALLS="$installs" xargs -0 awk -v what="$1" '
    function report(why) { printf "%s:%d: %s: %s\n", FILENAME, FNR, why, line }
    BEGIN {
      word = "(^|[^[:alnum:]_/.-])"
      commands = word "((npm|pnpm|yarn|bun) (run|test|exec|build|lint)|npx|bunx|uv run|go (build|test|vet)|cargo (build|test|clippy)|dotnet (build|test|publish)|pytest)([^[:alnum:]_-]|$)"
    }
    FNR == 1 { direct = 0; continued = 0; section = "" }
    {
      line = $0
      sub(/^[ \t]+/, "", line)
      if (line ~ /^#/) { direct = line ~ /^# direct: *[^ ]/ || (direct && continued); next }
      excused = direct
      continued = line ~ /\\$/
      direct = excused && continued
      if (line == "" || line ~ /^-? *(name|description):/ || line ~ /^description *=/) next
    }
    what == "calls" && !excused {
      image = FILENAME ~ /[Dd]ockerfile/
      if (line ~ commands) { report("call the mise task, or say why not in `# direct: <reason>` above"); next }
      installs = line
      if (image) gsub(/(apt|apt-get|apk) [^|;&]*/, "", installs) # an image names its own system packages
      if (installs ~ ENVIRON["INSTALLS"]) report("declare it for `mise run setup`, or say why not in `# direct: <reason>` above")
    }
    what == "versions" {
      if (line ~ /^\[/) section = line
      if (line ~ /@latest([^[:alnum:]]|$)/) report("name a version instead of latest")
      if (FILENAME !~ /\.(sh|toml)$/ && line ~ /[[:alnum:]]:latest([^[:alnum:]]|$)/) report("name the version of the image instead of latest")
      if (FILENAME ~ /\.toml$/ && section !~ /^\[bootstrap\.packages\]/ && line ~ /= *"latest"/) report("name a version instead of latest")
      if (line ~ /(curl|wget) [^|]*\|[^|]*[ \/](ba|da|z)?sh([^[:alnum:]_.-]|$)/) report("download a named version instead of running a script from the web")
      n = split(line, words, /[ \t"\047(]+/)
      for (i = 1; i < n; i++) {
        if (words[i] !~ /^(npx|bunx|uvx)$/ || (words[i] == "npx" && words[i + 1] !~ /^(-y|--yes)$/)) continue
        for (j = i + 1; j <= n && words[j] ~ /^-/; j++);
        if (j <= n && words[j] !~ /.@[0-9$]/ && words[j] !~ /^[$]/) report("name a version of the package")
      }
    }
  '
}
found=$(
  git ls-files '.github/workflows/*' '.github/actions/*' lefthook.yml Dockerfile '*/Dockerfile' | scan calls
  git ls-files '.github/workflows/*' '.github/actions/*' lefthook.yml Dockerfile '*/Dockerfile' '*.sh' 'mise*.toml' \
    '.config/mise/*' ':!shared/test-tasks.sh' ':!scripts/check-tasks.sh' | scan versions
)
[ -z "$found" ] || problem "$found"
exit "$failed"
