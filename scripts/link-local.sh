#!/usr/bin/env bash
# One-time (and safe to re-run) setup: make ~/.agents/skills and this repo the same thing.
#
# What it does:
#   1. Clones github.com/Thedougler/skills-src (if needed) and fast-forwards it.
#   2. Backs up ~/.agents/skills to a tarball before touching anything.
#   3. Moves each skill named on the audit keep list (audit/keep.txt in the
#      repo) from ~/.agents/skills into the repo's skills/ folder and leaves a
#      symlink in its place. With no keep list, it moves nothing.
#   4. Links every skill in the repo back into ~/.agents/skills.
#
# What it never does:
#   - delete a skill, overwrite a skill, or push anything to GitHub
#   - touch skills that `npx skills add` installed from other repos (they're in
#     ~/.agents/.skill-lock.json and stay managed by `npx skills update -g`)
#
# Settings (environment variables):
#   SKILLS_REPO_DIR     where the clone lives     (default: ~/.agents/skills-repo)
#   AGENTS_SKILLS_DIR   your global skills folder (default: ~/.agents/skills)
#   SKILLS_REPO_URL     clone URL                 (default: https://github.com/Thedougler/skills-src.git)
#   SKILLS_KEEP_FILE    skill names to move in, one per line, # comments ok
#                       (default: <repo>/audit/keep.txt)
#   DRY_RUN=1           print what would happen, change nothing
#
# Don't run `npx skills add Thedougler/skills -g` on a machine set up with this
# script: it replaces the links with copies.
set -euo pipefail

REPO_URL="${SKILLS_REPO_URL:-https://github.com/Thedougler/skills-src.git}"
REPO_DIR="${SKILLS_REPO_DIR:-$HOME/.agents/skills-repo}"
SKILLS_DIR="${AGENTS_SKILLS_DIR:-$HOME/.agents/skills}"
DRY_RUN="${DRY_RUN:-0}"

if [ -n "${XDG_STATE_HOME:-}" ]; then
  LOCK_FILE="$XDG_STATE_HOME/skills/.skill-lock.json"
else
  LOCK_FILE="$HOME/.agents/.skill-lock.json"
fi

say()  { printf '%s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
run()  { if [ "$DRY_RUN" = 1 ]; then say "  [dry run] $*"; else "$@"; fi; }

command -v git >/dev/null || { warn "git is not installed"; exit 1; }

# --- 1. Clone or update the repo -------------------------------------------
if [ -d "$REPO_DIR/.git" ]; then
  if [ -z "$(git -C "$REPO_DIR" status --porcelain)" ]; then
    say "Updating $REPO_DIR"
    run git -C "$REPO_DIR" pull --ff-only --quiet || warn "git pull failed; carrying on with the local copy"
  else
    say "$REPO_DIR has uncommitted changes, so it was not pulled."
  fi
elif [ -e "$REPO_DIR" ]; then
  warn "$REPO_DIR exists but is not a git clone. Move it or set SKILLS_REPO_DIR."
  exit 1
else
  say "Cloning $REPO_URL into $REPO_DIR"
  run mkdir -p "$(dirname "$REPO_DIR")"
  run git clone --quiet "$REPO_URL" "$REPO_DIR"
fi
REPO_SKILLS="$REPO_DIR/skills"
KEEP_FILE="${SKILLS_KEEP_FILE:-$REPO_DIR/audit/keep.txt}"
KEEP=""
if [ -f "$KEEP_FILE" ]; then
  KEEP="$(sed -e 's/#.*//' -e 's/[[:space:]]//g' "$KEEP_FILE" | grep -v '^$' || true)"
else
  say "No keep list at $KEEP_FILE, so no skills will be moved into the repo (audit first)."
fi
on_keep_list() { grep -qxF -- "$1" <<<"$KEEP"; }
run mkdir -p "$REPO_SKILLS" "$SKILLS_DIR"

# --- 2. Back up ---------------------------------------------------------------
if [ -d "$SKILLS_DIR" ] && [ -n "$(ls -A "$SKILLS_DIR" 2>/dev/null)" ]; then
  BACKUP="$(dirname "$SKILLS_DIR")/skills-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
  n=1; while [ -e "$BACKUP" ]; do BACKUP="${BACKUP%.tar.gz}-$n.tar.gz"; n=$((n+1)); done
  say "Backing up $SKILLS_DIR to $BACKUP"
  run tar -czf "$BACKUP" -C "$(dirname "$SKILLS_DIR")" "$(basename "$SKILLS_DIR")"
fi

# --- 3. Skills installed by `npx skills add` (left alone) ---------------------
LOCKED=""
if [ -f "$LOCK_FILE" ]; then
  if command -v node >/dev/null; then
    LOCKED="$(node -e '
      const l = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      for (const [k, v] of Object.entries(l.skills || {})) console.log(k + "\t" + (v.source || v.sourceUrl || "?"));
    ' "$LOCK_FILE" 2>/dev/null || true)"
  else
    warn "node not found, so $LOCK_FILE could not be read; skills installed by npx may be moved into the repo"
  fi
fi
locked_source() { printf '%s\n' "$LOCKED" | awk -F'\t' -v n="$1" '$1==n {print $2; exit}'; }

repo_real="$(cd "$REPO_SKILLS" 2>/dev/null && pwd -P || echo "$REPO_SKILLS")"
moved=(); linked=(); kept=(); conflicts=()

# --- 4. Move your own skills into the repo ------------------------------------
shopt -s nullglob dotglob
for path in "$SKILLS_DIR"/*; do
  name="$(basename "$path")"
  [ "$name" = ".DS_Store" ] && continue

  if [ -L "$path" ]; then
    target="$(cd "$path" 2>/dev/null && pwd -P || true)"
    case "$target" in
      "$repo_real"/*) ;;                                   # already linked to the repo
      *) kept+=("$name (symlink to ${target:-a missing path})") ;;
    esac
    continue
  fi
  [ -d "$path" ] && [ -f "$path/SKILL.md" ] || continue

  src="$(locked_source "$name")"
  if [ -n "$src" ]; then
    case "$src" in
      *[Tt]hedougler/skills*)
        kept+=("$name (an npx copy of this repo; to make it a live link run: npx skills remove -g -s $name -y, then this script again)") ;;
      *) kept+=("$name (installed by npx skills from $src)") ;;
    esac
    continue
  fi

  dest="$REPO_SKILLS/$name"
  if [ -e "$dest" ]; then
    if diff -rq "$path" "$dest" >/dev/null 2>&1; then
      # Same content as the repo: swap the copy for a link (the copy is in the backup).
      run rm -rf "$path"
      run ln -s "$dest" "$path"
      linked+=("$name")
    else
      conflicts+=("$name")
    fi
    continue
  fi

  if ! on_keep_list "$name"; then
    kept+=("$name (not on the audit keep list)")
    continue
  fi
  run mv "$path" "$dest"
  run ln -s "$dest" "$path"
  moved+=("$name")
done

# --- 5. Link every repo skill that isn't on this machine yet ------------------
for dest in "$REPO_SKILLS"/*/; do
  dest="${dest%/}"
  name="$(basename "$dest")"
  [ -f "$dest/SKILL.md" ] || continue
  if [ ! -e "$SKILLS_DIR/$name" ] && [ ! -L "$SKILLS_DIR/$name" ]; then
    run ln -s "$dest" "$SKILLS_DIR/$name"
    linked+=("$name")
  fi
done

# --- 6. Report ----------------------------------------------------------------
say ""
say "Moved into the repo (${#moved[@]}): ${moved[*]:-none}"
say "Linked from the repo (${#linked[@]}): ${linked[*]:-none}"
[ ${#kept[@]} -gt 0 ] && { say "Left alone:"; printf '  - %s\n' "${kept[@]}"; }
if [ ${#conflicts[@]} -gt 0 ]; then
  say "Not touched, because the local copy differs from the repo's copy:"
  printf '  - %s\n' "${conflicts[@]}"
  say "  Compare with: diff -r $SKILLS_DIR/<name> $REPO_SKILLS/<name>"
fi

if [ ${#moved[@]} -gt 0 ] && [ "$DRY_RUN" != 1 ]; then
  if command -v gitleaks >/dev/null; then
    say ""
    say "Scanning the repo for secrets before you publish..."
    gitleaks dir --no-banner --redact "$REPO_SKILLS" || warn "gitleaks found something; check it before pushing"
  fi
  say ""
  say "Your skills are in the repo but not published yet. To publish (a push to main reaches the public Thedougler/skills):"
  say "  git -C \"$REPO_DIR\" add skills && git -C \"$REPO_DIR\" commit -m \"Add my skills\" && git -C \"$REPO_DIR\" push"
fi
