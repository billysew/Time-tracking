#!/usr/bin/env bash
# Build a self-contained "review bundle" for a GitLab MR, a GitHub PR, or a plain diff.
#
# The bundle is the single source of truth that BOTH reviewers read, which is what
# makes the two opinions comparable. If Claude and Codex review different material,
# their findings can't be merged meaningfully.
#
# Usage:
#   build_bundle.sh --mr 42 [--repo /path/to/clone] [--project group/proj] [--out DIR]
#   build_bundle.sh --pr 42 [--repo /path/to/clone] [--project owner/repo] [--out DIR]
#   build_bundle.sh --branch feature/x [--base main] [--repo /path] [--out DIR]
#   build_bundle.sh --working [--repo /path] [--out DIR]      # uncommitted changes
#   build_bundle.sh --detect 42 [--repo /path]                # infer MR vs PR from remote
#
# Writes into the bundle directory:
#   meta.json      MR/PR metadata (minimal object for --branch/--working)
#   diff.patch     unified diff with generous context
#   files.txt      changed file paths, one per line
#   stat.txt       diffstat
#   BUNDLE.md      human/agent-readable header describing what is under review
# Prints the bundle directory path on stdout as the last line.

set -euo pipefail

MODE=""
IID=""
BRANCH=""
BASE=""
REPO="$PWD"
PROJECT=""
OUT=""
CONTEXT="${DUAL_REVIEW_CONTEXT:-15}"

die() { printf 'build_bundle: %s\n' "$*" >&2; exit 1; }
note() { printf 'build_bundle: %s\n' "$*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --mr)      MODE=mr;      IID="${2:?--mr needs a number}"; shift 2 ;;
    --pr)      MODE=pr;      IID="${2:?--pr needs a number}"; shift 2 ;;
    --detect)  MODE=detect;  IID="${2:?--detect needs a number}"; shift 2 ;;
    --branch)  MODE=branch;  BRANCH="${2:?--branch needs a name}"; shift 2 ;;
    --working) MODE=working; shift ;;
    --base)    BASE="${2:?}"; shift 2 ;;
    --repo)    REPO="${2:?}"; shift 2 ;;
    --project) PROJECT="${2:?}"; shift 2 ;;
    --out)     OUT="${2:?}"; shift 2 ;;
    --context) CONTEXT="${2:?}"; shift 2 ;;
    -h|--help) sed -n '1,32p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ -n "$MODE" ] || die "pick one of --mr / --pr / --detect / --branch / --working"
command -v git >/dev/null || die "git not found"
REPO="$(cd "$REPO" && pwd)"
git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1 || die "$REPO is not a git repository"

OUT="${OUT:-$(mktemp -d "${TMPDIR:-/tmp}/dual-review-XXXXXX")}"
mkdir -p "$OUT"

# Read the raw config value rather than `git remote get-url`, which applies any
# url.<base>.insteadOf rewriting. A rewrite to a proxy or mirror would otherwise hide
# which forge the repo actually lives on.
REMOTE_URL="$(git -C "$REPO" config --get remote.origin.url 2>/dev/null \
           || git -C "$REPO" remote get-url origin 2>/dev/null || true)"

# The forge is a property of the remote, not of what the user called the change.
# People say "MR" and "PR" interchangeably, so trust the remote over the wording.
detect_forge() {
  case "$REMOTE_URL" in
    *gitlab*) printf 'gitlab' ;;
    *github*) printf 'github' ;;
    *)        printf 'unknown' ;;
  esac
}

if [ "$MODE" = "detect" ]; then
  case "$(detect_forge)" in
    gitlab) MODE=mr; note "origin is GitLab - treating !$IID as a merge request" ;;
    github) MODE=pr; note "origin is GitHub - treating #$IID as a pull request" ;;
    *) die "cannot tell which forge '$REMOTE_URL' is - pass --mr or --pr explicitly" ;;
  esac
fi

# Guard the common mix-up early: asking for an MR on a GitHub remote otherwise fails
# deep inside glab with an opaque 404.
if [ "$MODE" = "mr" ] && [ "$(detect_forge)" = "github" ]; then
  die "origin is GitHub but --mr was requested; use --pr $IID"
fi
if [ "$MODE" = "pr" ] && [ "$(detect_forge)" = "gitlab" ]; then
  die "origin is GitLab but --pr was requested; use --mr $IID"
fi

# owner/repo for the GitHub API, from --project or the remote URL.
gh_slug() {
  if [ -n "$PROJECT" ]; then printf '%s' "$PROJECT"; return; fi
  printf '%s' "$REMOTE_URL" \
    | sed -E 's#^git@[^:]+:#-#; s#^ssh://git@[^/]+/#-#; s#^https?://[^/]+/#-#' \
    | sed -E 's#^-##; s#\.git$##'
}

# glab api needs a project path. :fullpath is resolved from the git remote; an
# explicit --project overrides it for cases where the remote is a fork or a mirror.
api_path() {
  if [ -n "$PROJECT" ]; then
    # URL-encode the slashes in group/subgroup/project
    printf 'projects/%s' "$(printf '%s' "$PROJECT" | sed 's|/|%2F|g')"
  else
    printf 'projects/:fullpath'
  fi
}

case "$MODE" in
mr)
  command -v glab >/dev/null || die "glab not found - install the GitLab CLI and run 'glab auth login'"
  note "fetching MR !$IID metadata"
  glab api "$(api_path)/merge_requests/$IID" > "$OUT/meta.json" \
    || die "could not read MR !$IID (check 'glab auth status' and that the IID exists)"

  # diff_refs is absent while GitLab is still preparing an MR and null on some closed
  # ones, so read it defensively rather than letting a traceback surface as the error.
  read -r BASE_SHA HEAD_SHA <<EOF
$(python3 - "$OUT/meta.json" <<'PY'
import json, sys
try:
    refs = json.load(open(sys.argv[1])).get("diff_refs") or {}
except (ValueError, OSError):
    refs = {}
print("%s %s" % (refs.get("base_sha") or "-", refs.get("head_sha") or "-"))
PY
)
EOF
  [ "$HEAD_SHA" != "-" ] || die "MR !$IID has no diff_refs - it may still be preparing, or be closed with no diff"
  [ "$BASE_SHA" != "-" ] || die "MR !$IID has no base_sha - cannot compute a diff"

  # GitLab publishes every MR head at refs/merge-requests/<iid>/head, so the diff can
  # be produced locally with full context instead of from the API's truncated payload.
  note "fetching refs for base=$BASE_SHA head=$HEAD_SHA"
  git -C "$REPO" fetch -q origin "+refs/merge-requests/$IID/head:refs/dual-review/mr-$IID" 2>/dev/null || true
  git -C "$REPO" fetch -q origin 2>/dev/null || true

  if git -C "$REPO" cat-file -e "$BASE_SHA^{commit}" 2>/dev/null && \
     git -C "$REPO" cat-file -e "$HEAD_SHA^{commit}" 2>/dev/null; then
    git -C "$REPO" diff -U"$CONTEXT" "$BASE_SHA" "$HEAD_SHA" > "$OUT/diff.patch"
    git -C "$REPO" diff --stat "$BASE_SHA" "$HEAD_SHA" > "$OUT/stat.txt"
    git -C "$REPO" diff --name-only "$BASE_SHA" "$HEAD_SHA" > "$OUT/files.txt"
    printf '%s\n' "$HEAD_SHA" > "$OUT/head_sha"
  else
    # Local objects unavailable (shallow clone, or the MR head was force-pushed away).
    note "local objects missing - falling back to the API diff (less surrounding context)"
    glab api --paginate "$(api_path)/merge_requests/$IID/changes" > "$OUT/changes.json"
    python3 - "$OUT" <<'PY'
import json, sys, os
out = sys.argv[1]
data = json.load(open(os.path.join(out, "changes.json")))
changes = data.get("changes", data if isinstance(data, list) else [])
with open(os.path.join(out, "diff.patch"), "w") as p, \
     open(os.path.join(out, "files.txt"), "w") as f:
    for c in changes:
        new, old = c.get("new_path", ""), c.get("old_path", "")
        f.write(new or old)
        f.write("\n")
        p.write(f"diff --git a/{old} b/{new}\n--- a/{old}\n+++ b/{new}\n")
        p.write(c.get("diff", ""))
        if not c.get("diff", "").endswith("\n"):
            p.write("\n")
PY
    : > "$OUT/stat.txt"
  fi
  ;;

pr)
  SLUG="$(gh_slug)"
  [ -n "$SLUG" ] || die "could not work out owner/repo from '$REMOTE_URL' - pass --project owner/repo"

  # GitHub publishes every PR head at refs/pull/N/head, and that ref alone is enough
  # to build the diff. gh is used for metadata (title, body, base branch) when it is
  # available, but the review does not depend on it - a PR review still works with
  # nothing but git and network access to the remote.
  note "fetching PR #$IID head ref from $SLUG"
  git -C "$REPO" fetch -q origin "+refs/pull/$IID/head:refs/dual-review/pr-$IID" 2>/dev/null \
    || die "could not fetch refs/pull/$IID/head - does PR #$IID exist on origin?"
  HEAD_SHA="$(git -C "$REPO" rev-parse "refs/dual-review/pr-$IID")"

  if command -v gh >/dev/null 2>&1; then
    gh api "repos/$SLUG/pulls/$IID" > "$OUT/meta.json" 2>/dev/null || printf '{}\n' > "$OUT/meta.json"
    BASE_REF="$(python3 -c 'import json,sys
try: print((json.load(open(sys.argv[1])).get("base") or {}).get("ref") or "")
except Exception: print("")' "$OUT/meta.json")"
  else
    note "gh not found - continuing without PR title/description"
    printf '{}\n' > "$OUT/meta.json"
    BASE_REF=""
  fi

  if [ -z "$BASE_REF" ]; then
    BASE_REF="${BASE:-$(git -C "$REPO" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')}"
    BASE_REF="${BASE_REF:-main}"
  fi
  git -C "$REPO" fetch -q origin "$BASE_REF" 2>/dev/null || true

  # Diff from the merge base, not from the tip of the base branch: otherwise every
  # commit landed on main since the PR was opened shows up as part of the PR.
  BASE_SHA="$(git -C "$REPO" merge-base "origin/$BASE_REF" "$HEAD_SHA" 2>/dev/null \
           || git -C "$REPO" merge-base "$BASE_REF" "$HEAD_SHA" 2>/dev/null || true)"
  [ -n "$BASE_SHA" ] || die "could not find a merge base between $BASE_REF and PR #$IID"

  git -C "$REPO" diff -U"$CONTEXT" "$BASE_SHA" "$HEAD_SHA" > "$OUT/diff.patch"
  git -C "$REPO" diff --stat "$BASE_SHA" "$HEAD_SHA" > "$OUT/stat.txt"
  git -C "$REPO" diff --name-only "$BASE_SHA" "$HEAD_SHA" > "$OUT/files.txt"
  printf '%s\n' "$HEAD_SHA" > "$OUT/head_sha"
  ;;

branch)
  BASE="${BASE:-$(git -C "$REPO" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')}"
  BASE="${BASE:-main}"
  git -C "$REPO" fetch -q origin "$BASE" 2>/dev/null || true
  MERGE_BASE="$(git -C "$REPO" merge-base "origin/$BASE" "$BRANCH" 2>/dev/null \
             || git -C "$REPO" merge-base "$BASE" "$BRANCH")"
  git -C "$REPO" diff -U"$CONTEXT" "$MERGE_BASE" "$BRANCH" > "$OUT/diff.patch"
  git -C "$REPO" diff --stat "$MERGE_BASE" "$BRANCH" > "$OUT/stat.txt"
  git -C "$REPO" diff --name-only "$MERGE_BASE" "$BRANCH" > "$OUT/files.txt"
  git -C "$REPO" rev-parse "$BRANCH" > "$OUT/head_sha"
  printf '{"source_branch":"%s","target_branch":"%s","mode":"branch"}\n' "$BRANCH" "$BASE" > "$OUT/meta.json"
  ;;

working)
  git -C "$REPO" diff -U"$CONTEXT" HEAD > "$OUT/diff.patch"
  git -C "$REPO" diff --stat HEAD > "$OUT/stat.txt"
  git -C "$REPO" diff --name-only HEAD > "$OUT/files.txt"
  git -C "$REPO" rev-parse HEAD > "$OUT/head_sha"
  printf '{"mode":"working"}\n' > "$OUT/meta.json"
  ;;
esac

if [ ! -s "$OUT/diff.patch" ]; then
  die "the diff is empty - nothing to review"
fi

TITLE="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(d.get("title") or "")' "$OUT/meta.json" 2>/dev/null || true)"
# GitLab calls it "description", GitHub calls it "body".
DESC="$(python3 -c 'import json,sys;d=json.load(open(sys.argv[1]));print(((d.get("description") or d.get("body")) or "")[:4000])' "$OUT/meta.json" 2>/dev/null || true)"

{
  echo "# Review bundle"
  echo
  echo "- repo: \`$REPO\`"
  echo "- mode: $MODE"
  [ "$MODE" = "mr" ] && echo "- merge request: !$IID (GitLab)"
  [ "$MODE" = "pr" ] && echo "- pull request: #$IID (GitHub)"
  [ -n "$TITLE" ] && echo "- title: $TITLE"
  echo "- files changed: $(wc -l < "$OUT/files.txt" | tr -d ' ')"
  echo "- diff bytes: $(wc -c < "$OUT/diff.patch" | tr -d ' ')"
  echo
  if [ -n "$DESC" ]; then
    echo "## Author's description"
    echo
    echo "$DESC"
    echo
  fi
  echo "## Changed files"
  echo
  sed 's/^/- /' "$OUT/files.txt"
} > "$OUT/BUNDLE.md"

note "bundle ready ($(wc -l < "$OUT/files.txt" | tr -d ' ') files, $(wc -c < "$OUT/diff.patch" | tr -d ' ') diff bytes)"
printf '%s\n' "$OUT"
