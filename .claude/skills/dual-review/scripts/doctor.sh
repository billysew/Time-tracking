#!/usr/bin/env bash
# Check everything a dual review needs, in one pass, and say exactly how to fix
# whatever is missing.
#
# Setup problems here are discovered one at a time otherwise - you authenticate one
# tool, run a review, and find out the next tool was the real blocker. This reports
# the whole picture up front, and distinguishes what is genuinely required from what
# only matters for the mode you happen to be using.
#
# Usage: doctor.sh [--repo /path/to/clone]
# Exit 0 if a review can run in at least one mode, 1 if nothing will work.

set -uo pipefail   # deliberately not -e: this script's whole job is to survey failures

REPO="${1:-}"
[ "$REPO" = "--repo" ] && REPO="${2:-}"
REPO="${REPO:-$PWD}"

GREEN=$'\033[32m'; RED=$'\033[31m'; YELLOW=$'\033[33m'; DIM=$'\033[2m'; OFF=$'\033[0m'
[ -t 1 ] || { GREEN=""; RED=""; YELLOW=""; DIM=""; OFF=""; }

BLOCKERS=0
ok()   { printf '  %s✓%s %s\n' "$GREEN" "$OFF" "$1"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$OFF" "$1"; [ -n "${2:-}" ] && printf '      %sfix: %s%s\n' "$DIM" "$2" "$OFF"; }
bad()  { printf '  %s✗%s %s\n' "$RED" "$OFF" "$1"; [ -n "${2:-}" ] && printf '      %sfix: %s%s\n' "$DIM" "$2" "$OFF"; BLOCKERS=$((BLOCKERS+1)); }

echo
echo "Dual review preflight"
echo "====================="
echo

# --- the non-negotiables -----------------------------------------------------
echo "Core"
command -v git >/dev/null     && ok "git $(git --version | awk '{print $3}')" \
                              || bad "git not found" "sudo dnf install git"
command -v python3 >/dev/null && ok "python3 $(python3 -c 'import sys;print("%d.%d"%sys.version_info[:2])')" \
                              || bad "python3 not found" "sudo dnf install python3"

# --- what we are reviewing ---------------------------------------------------
echo
echo "Repository"
FORGE="none"
if git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1; then
  TOP="$(git -C "$REPO" rev-parse --show-toplevel)"
  ok "git repo: $TOP"
  # Raw config, not `git remote get-url`: the latter applies url.*.insteadOf
  # rewriting, which would mask the real forge behind a proxy or mirror URL.
  REMOTE="$(git -C "$REPO" config --get remote.origin.url 2>/dev/null \
         || git -C "$REPO" remote get-url origin 2>/dev/null)"
  if [ -n "$REMOTE" ]; then
    case "$REMOTE" in
      *gitlab*) FORGE="gitlab" ;;
      *github*) FORGE="github" ;;
      *)        FORGE="unknown" ;;
    esac
    ok "origin: $REMOTE  ${DIM}[$FORGE]${OFF}"
    if git -C "$REPO" ls-remote --exit-code origin HEAD >/dev/null 2>&1; then
      ok "git can reach origin (MR/PR fetch will work)"
    else
      warn "cannot reach origin - MR/PR review will fail, branch/working review still fine" \
           "check your SSH key or credential helper, then: git -C $TOP fetch"
    fi
  else
    warn "no origin remote - only --working and --branch reviews are possible"
  fi
  if [ -n "$(git -C "$REPO" status --porcelain 2>/dev/null)" ]; then
    ok "uncommitted changes present - ready for a 'dual review my uncommitted changes'"
  else
    printf '  %s·%s no uncommitted changes %s(edit a file to try working-tree mode)%s\n' "$DIM" "$OFF" "$DIM" "$OFF"
  fi
else
  bad "$REPO is not a git repository" "cd into a clone first"
fi

# --- the second opinion ------------------------------------------------------
echo
echo "Codex (the second reviewer)"
if command -v codex >/dev/null; then
  ok "codex installed"
  if codex login status >/dev/null 2>&1; then
    ok "codex authenticated"
  else
    bad "codex not logged in - reviews will run single-reviewer and auto-fix stays off" \
        "codex login   (or: codex login --api-key sk-...)"
  fi
else
  bad "codex not found - no second opinion is possible" \
      "install the Codex CLI, then: codex login"
fi

# --- forge tooling, only where it is actually needed --------------------------
echo
echo "Forge tooling ${DIM}(only needed for MR/PR mode)${OFF}"
case "$FORGE" in
gitlab)
  if command -v glab >/dev/null; then
    ok "glab installed"
    glab auth status >/dev/null 2>&1 && ok "glab authenticated" \
      || bad "glab not authenticated - MR review will fail" "glab auth login"
  else
    bad "glab not found - MR review will fail" "sudo dnf install glab && glab auth login"
  fi
  ;;
github)
  # A GitHub PR review only needs git: the head is published at refs/pull/N/head.
  # gh adds the title and description, so its absence is a warning, never a blocker.
  if command -v gh >/dev/null; then
    ok "gh installed"
    gh auth status >/dev/null 2>&1 && ok "gh authenticated" \
      || warn "gh not authenticated - PR reviews work but lose title/description" "gh auth login"
  else
    warn "gh not found - PR reviews still work, without title/description" "sudo dnf install gh"
  fi
  ;;
unknown)
  warn "unrecognised forge in '$REMOTE' - pass --mr or --pr explicitly instead of --detect" ;;
none)
  printf '  %s·%s skipped - no remote to check%s\n' "$DIM" "$OFF" "$OFF" ;;
esac

# --- the skill's own files ---------------------------------------------------
echo
echo "Skill"
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MISSING=0
for f in scripts/build_bundle.sh scripts/codex_review.sh scripts/extract_findings.py \
         scripts/merge_findings.py references/review-brief.md; do
  [ -f "$SKILL_DIR/$f" ] || { bad "missing $f"; MISSING=1; }
done
[ $MISSING -eq 0 ] && ok "all scripts and references present"
NOEXEC="$(find "$SKILL_DIR/scripts" -maxdepth 1 -type f ! -perm -u+x 2>/dev/null | wc -l | tr -d ' ')"
[ "$NOEXEC" = "0" ] && ok "scripts are executable" \
  || bad "$NOEXEC script(s) not executable" "chmod +x $SKILL_DIR/scripts/*"

# --- verdict -----------------------------------------------------------------
echo
if [ $BLOCKERS -eq 0 ]; then
  printf '%sReady.%s Try: %sdual review my uncommitted changes%s\n' "$GREEN" "$OFF" "$DIM" "$OFF"
  echo
  exit 0
fi
printf '%s%d blocker(s).%s Fix the ✗ lines above and re-run this script.\n' "$RED" "$BLOCKERS" "$OFF"
echo
exit 1
