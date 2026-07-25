#!/usr/bin/env bash
# Run Codex as an INDEPENDENT second reviewer over a bundle built by gl_mr_bundle.sh.
#
# Codex is deliberately never shown Claude's findings at this stage. A second model
# that reads the first model's review mostly ratifies it - you get agreement without
# information. Reviewing the same evidence blind is what makes the overlap meaningful
# and the disagreements worth adjudicating.
#
# Usage:
#   codex_review.sh --bundle DIR --repo /path/to/clone [--focus "extra instructions"]
#
# Environment:
#   CODEX_MODEL    passed to codex -m
#   CODEX_PROFILE  passed to codex --profile
#   CODEX_TIMEOUT  seconds before giving up (default 900)
#
# Writes into the bundle: codex_prompt.md, codex_raw.md, codex_stdout.log,
# and codex_findings.json (on successful parse).
# Exits non-zero if Codex is unavailable or produced no parsable findings, so the
# caller can fall back to a clearly-labelled single-reviewer run.

set -euo pipefail

BUNDLE=""
REPO="$PWD"
FOCUS=""
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIMEOUT="${CODEX_TIMEOUT:-900}"

die() { printf 'codex_review: %s\n' "$*" >&2; exit 1; }
note() { printf 'codex_review: %s\n' "$*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --bundle) BUNDLE="${2:?}"; shift 2 ;;
    --repo)   REPO="${2:?}"; shift 2 ;;
    --focus)  FOCUS="${2:?}"; shift 2 ;;
    -h|--help) sed -n '1,25p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ -n "$BUNDLE" ] || die "--bundle is required"
[ -f "$BUNDLE/diff.patch" ] || die "$BUNDLE does not look like a review bundle (no diff.patch)"
command -v codex >/dev/null || die "codex not found on PATH - install the Codex CLI or run the review single-reviewer"
REPO="$(cd "$REPO" && pwd)"

BRIEF="$SKILL_DIR/references/review-brief.md"
[ -f "$BRIEF" ] || die "missing shared review brief at $BRIEF"

DIFF_BYTES=$(wc -c < "$BUNDLE/diff.patch" | tr -d ' ')
if [ "$DIFF_BYTES" -gt 400000 ]; then
  note "WARNING: diff is ${DIFF_BYTES} bytes; consider splitting the review by directory"
fi

PROMPT="$BUNDLE/codex_prompt.md"
{
  cat "$BRIEF"
  echo
  echo "---"
  echo
  echo "You are reviewing the change described below. The repository is checked out at"
  echo "\`$REPO\` and you have read-only access to it: open any file you need to judge"
  echo "whether a line in the diff is actually correct. A diff hunk alone rarely proves"
  echo "a bug - read the callers, the type definitions, and the tests before you claim one."
  echo
  [ -n "$FOCUS" ] && { echo "Reviewer focus for this run: $FOCUS"; echo; }
  cat "$BUNDLE/BUNDLE.md"
  echo
  echo "## Diff under review"
  echo
  echo '```diff'
  cat "$BUNDLE/diff.patch"
  echo '```'
  echo
  echo "## Required output"
  echo
  echo "Reply with ONE fenced \`\`\`json block and nothing else after it. It must match:"
  echo
  cat <<'SCHEMA'
```json
{
  "reviewer": "codex",
  "summary": "two or three sentences on what this change does and its overall risk",
  "findings": [
    {
      "file": "path/relative/to/repo/root.ts",
      "line": 42,
      "end_line": 47,
      "severity": "blocker|major|minor|nit",
      "category": "correctness|security|performance|concurrency|error-handling|api-contract|maintainability|test-coverage",
      "title": "short imperative statement of the defect",
      "detail": "what breaks and under what conditions",
      "evidence": "the specific code you read that proves it, with file:line references",
      "fix": "the concrete change you would make",
      "confidence": "high|medium|low"
    }
  ]
}
```
SCHEMA
  echo
  echo "Report only defects you can point at in the code. An empty findings array is a"
  echo "legitimate and useful answer - padding the list with speculation makes the"
  echo "cross-review comparison worse, not better."
} > "$PROMPT"

CMD=(codex exec --cd "$REPO" --sandbox read-only --skip-git-repo-check --color never)
[ -n "${CODEX_MODEL:-}" ]   && CMD+=(-m "$CODEX_MODEL")
[ -n "${CODEX_PROFILE:-}" ] && CMD+=(--profile "$CODEX_PROFILE")
CMD+=(-o "$BUNDLE/codex_raw.md" -)

note "running codex (timeout ${TIMEOUT}s, prompt $(wc -c < "$PROMPT" | tr -d ' ') bytes)"
set +e
timeout "$TIMEOUT" "${CMD[@]}" < "$PROMPT" > "$BUNDLE/codex_stdout.log" 2>&1
STATUS=$?
set -e

if [ $STATUS -eq 124 ]; then
  die "codex timed out after ${TIMEOUT}s - raise CODEX_TIMEOUT or review a smaller slice"
fi
if [ $STATUS -ne 0 ]; then
  note "codex exited $STATUS; last lines of its output:"
  tail -n 20 "$BUNDLE/codex_stdout.log" >&2 || true
  die "codex failed - check 'codex login status'"
fi

# -o holds the final assistant message; stdout is the fallback when the file is empty.
SRC="$BUNDLE/codex_raw.md"
[ -s "$SRC" ] || SRC="$BUNDLE/codex_stdout.log"

python3 "$SKILL_DIR/scripts/extract_findings.py" \
  --input "$SRC" --reviewer codex --output "$BUNDLE/codex_findings.json" \
  || die "codex replied but no JSON findings block could be parsed; inspect $SRC"

note "wrote $BUNDLE/codex_findings.json"
printf '%s\n' "$BUNDLE/codex_findings.json"
