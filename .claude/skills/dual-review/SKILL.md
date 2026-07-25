---
name: dual-review
description: Review code with two independent AI reviewers - Claude reviews the change, Codex reviews it blind via `codex exec`, then the two reconcile into one adjudicated verdict and auto-fix what they agree on. Works on GitLab merge requests, GitHub pull requests, a branch diff, or uncommitted changes. Use this whenever the user asks to review an MR or PR, review a branch or repo, get a second opinion or cross-check on code, have Claude and Codex/GPT review something together, or asks for a "dual review", "double review", "second pair of eyes", or "code review with codex" - even if they only paste an MR/PR URL or say "can you look at MR 42" or "review PR 7". Also use it when they want their own uncommitted changes reviewed by both models before pushing.
---

# Dual review

Two models reviewing the same code is only worth more than one if they review it
**independently**. A second model shown the first one's findings mostly ratifies them:
you get agreement without information, and a confidently wrong finding gets laundered
into a "confirmed" one. So the whole workflow is built around one rule:

> Claude's findings are written to disk before Codex is invoked, and Codex never sees
> them until the reconciliation step.

Everything that makes this useful — the overlap being meaningful, the disagreements
being worth adjudicating, the auto-fix being safe — depends on holding that line.

## Preflight

```bash
scripts/doctor.sh --repo /path/to/clone
```

One pass over every dependency, reporting which forge the repo is on and what is
missing, with the fix for each. Run it before the first review in a repo — setup
problems otherwise surface one at a time, each costing a full failed run to discover.

Relay what it says rather than pressing on through a blocker. Two results need
judgement rather than just repetition:

- **Codex missing or unauthenticated** — the review can still run, but say so up front,
  label the report **single-reviewer**, and do not auto-fix anything. The auto-fix gate
  is "both reviewers found it independently"; with one reviewer that gate does not exist.
- **`gh` missing on a GitHub repo** — not a problem. PR review needs only git, since
  the head is at `refs/pull/N/head`; `gh` adds the title and description.

If the repository is not cloned locally, clone it first. Both reviewers need to read
files around the diff, not just the diff. See `references/setup-and-cli.md` when
something errors.

## 1. Build the review bundle

```bash
scripts/build_bundle.sh --detect 42 --repo /path/to/clone --out /tmp/review-42
```

`--detect` reads the origin remote and routes to the right forge, which is what you
want by default: people say "MR" and "PR" interchangeably, and the remote is the
authority on which one it actually is. Force it with `--mr 42` (GitLab) or `--pr 42`
(GitHub) when the remote is ambiguous or you are reviewing a fork.

Other modes, both forge-agnostic:

```bash
scripts/build_bundle.sh --branch feature/x [--base main] --repo /path
scripts/build_bundle.sh --working --repo /path        # uncommitted changes
```

This writes `meta.json`, `diff.patch` (15 lines of context), `files.txt`, `stat.txt`,
and `BUNDLE.md`. Both reviewers read this same bundle — that is what makes their
findings comparable.

Then read the existing review threads before reviewing — GitLab:
`glab api projects/:fullpath/merge_requests/42/discussions --paginate`; GitHub:
`gh api repos/OWNER/REPO/pulls/42/comments --paginate`. Re-raising a point a human
already made and the author already answered is the fastest way to make a review feel
worthless.

## 2. Review it yourself, first, and commit to it

Read `references/review-brief.md` — the shared rubric — and review the change against
it. Open the changed files, follow the callers of anything whose signature or
nullability moved, read the tests. The diff alone rarely proves a bug.

Write the result to `<bundle>/claude_findings.json` using the schema in the brief, with
`"reviewer": "claude"`. Write it **now**, before invoking Codex. This is not
bookkeeping: once you have seen Codex's list you cannot un-see it, and an unrecorded
opinion quietly reshapes itself around someone else's. The file is the commitment.

## 3. Get the blind second opinion

```bash
scripts/codex_review.sh --bundle /tmp/review-42 --repo /path/to/clone
```

Codex gets the identical brief and bundle, read-only access to the repo, and no
knowledge that another review exists. It writes `codex_findings.json`.

If the script fails to parse Codex's reply, read `codex_raw.md` and transcribe the
findings into the schema yourself rather than throwing the review away. If Codex fails
entirely, continue single-reviewer and label the report accordingly.

## 4. Reconcile

```bash
scripts/merge_findings.py --claude <bundle>/claude_findings.json \
    --codex <bundle>/codex_findings.json --output <bundle>/merged.json
```

This pairs findings by file, line proximity, and wording. The pairs are **candidates,
not conclusions** — two reviewers flagging line 42 for unrelated reasons is common, and
collapsing those would silently drop a real defect. For each candidate pair, read both
descriptions and decide: same defect, or two different ones that happen to be adjacent?
Split the ones that aren't the same.

Then work the three buckets. This is the step that produces the value, so do not rush it:

**Agreed** (both found it, confirmed as the same defect) — the strongest signal
available, but still not proof. Two models can share a wrong prior. Open the code and
confirm the defect is real before it earns the agreed label, because this bucket is
what gets auto-fixed.

**Claude-only** — go back to the code and try to falsify your own finding. Ask
specifically why Codex missed it: is it something Codex couldn't see (a convention in
`AGENTS.md`, a caller in a file it didn't open), or did you infer something the code
doesn't say? If you can't produce evidence a maintainer could check, drop it or demote
it to low confidence.

**Codex-only** — verify it against the actual code with the same rigour. Do not accept
it because Codex sounds confident, and do not reject it because you missed it — the
second reviewer catching something is the entire reason for running one. Confirmed
Codex-only findings carry exactly the same weight as your own.

## 5. Adjudicate the disagreements

A disagreement is any finding one reviewer raised and the other's review contradicts,
plus any candidate pair where the two describe the same line incompatibly.

Resolve on evidence, not on authority: open the file, read the surrounding code, and
rule. Cite `file:line` for the reasoning either way.

When the disagreement turns on something Codex reasoned about and you cannot settle it
from the code alone, put the specific question back to it — resuming the same session
so it still has its own reasoning in context:

```bash
codex exec resume --last --cd <repo> --sandbox read-only --color never \
  -o <bundle>/codex_rebuttal.md - <<'EOF'
Another reviewer disagrees with your finding about <file>:<line>. Their argument: <...>
Re-read that code and reply with one of: CONCEDE (with why), HOLD (with the specific
file:line evidence that survives the objection), or REFINE (a corrected version).
EOF
```

Anything still unresolved after that goes in the report as **disputed**, with both
positions stated. Never quietly drop a finding because it was inconvenient to settle —
an unresolved disagreement is real information for the author, and burying it is the
one failure mode that makes a dual review worse than a single one.

## 6. Auto-fix what both reviewers agreed on

Fix findings that clear **all** of these:

- both reviewers found it independently, and you confirmed it against the code;
- severity blocker, major, or minor;
- the fix is local and mechanical — a bounded edit inside files already touched by the
  change under review, with an obviously correct form;
- it does not change a public API, a schema or migration, or an intentional design
  decision.

Anything failing a gate is listed as a **recommended fix** with a patch, not applied.
Architectural findings, contract changes, and anything where a reasonable person could
pick a different fix are the author's call — this is exactly where confidently applying
the wrong repair costs more than the bug did.

Follow the repository's own conventions when writing fixes (this project's `AGENTS.md`
requires reading `node_modules/next/dist/docs/` before writing Next.js code, for
example). Then verify:

1. Run the project's typecheck, linter, and tests (`package.json` scripts, `Makefile`).
2. `git diff` your own changes and read them as a reviewer would.
3. Ask Codex to check the repair — this is the round where the two actually work
   together rather than in parallel:

```bash
codex exec resume --last --cd <repo> --sandbox read-only --color never \
  -o <bundle>/codex_fix_check.md - <<'EOF'
Here is the patch applied for the findings we both raised: <paste git diff>
Does each fix actually resolve the defect, and does it introduce a new one?
Reply with APPROVE or the specific problems, citing file:line.
EOF
```

If Codex flags a problem with a fix, treat it as a finding and resolve it before
reporting. Leave everything in the working tree — do not commit, and do not push,
unless the user asks.

## 7. Report

Write `<bundle>/REVIEW.md` and summarise inline. Use this structure:

```markdown
# Dual review: <MR !42 / PR #42 / branch / working tree> — <title>

**Verdict:** approve | approve with comments | request changes
**Reviewers:** Claude (claude-opus-5) + Codex (<model>) — independent, then reconciled
**Scope:** N files, M lines changed

## Summary
What the change does, and the one thing the author most needs to know.

## Agreed findings (both reviewers, independently)
### 1. [blocker] <title> — `path/to/file.ts:42`
What breaks, under what conditions. Evidence: `file:line`.
**Status:** fixed automatically | recommended fix below

## Findings from one reviewer, verified
### 3. [major] <title> — `file.ts:88` *(Claude only — Codex did not flag this)*
...and why the other reviewer plausibly missed it.

## Disputed
### 5. <title> — `file.ts:120`
**Claude:** position + evidence. **Codex:** position + evidence.
**Unresolved because:** ... — needs a human call.

## Applied fixes
Files changed, and the verification that was run (typecheck/tests/Codex check).

## Not fixed, deliberately
Findings left alone and why (architectural, ambiguous, out of scope).
```

Attribution matters throughout: "both reviewers found this independently" and "one
reviewer found this" are different strengths of evidence, and flattening them into an
undifferentiated list throws away the thing this workflow exists to produce.

If only one reviewer ran, say so in the header and drop the agreed/disputed sections
rather than implying a consensus that never happened.

## Reference

- `references/review-brief.md` — the shared rubric both reviewers are given
- `references/setup-and-cli.md` — glab and `codex exec` flags, traps, troubleshooting
