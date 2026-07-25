# gitlab-dual-review

A Claude Code skill that reviews GitLab code with two independent reviewers — Claude
and Codex — then reconciles them into one adjudicated verdict and auto-fixes what both
agree on.

The design rests on one idea: **Codex reviews blind.** Claude writes its findings to
disk before Codex is invoked, and Codex never sees them until reconciliation. A second
model shown the first one's review mostly ratifies it, which produces agreement without
information. Reviewing the same evidence independently is what makes the overlap
meaningful and the disagreements worth adjudicating.

## Install

The skill lives in this repo at `.claude/skills/gitlab-dual-review/`, so it is
available automatically in any Claude Code session started here. To use it across all
your projects, link it into your user skills directory:

```bash
ln -s "$PWD/.claude/skills/gitlab-dual-review" ~/.claude/skills/gitlab-dual-review
```

## Requirements

| Tool | Check | Notes |
|---|---|---|
| `glab` | `glab auth status` | Read-only scopes are enough — nothing is posted to GitLab. |
| `codex` | `codex login status` | Optional. Without it the review runs single-reviewer and says so. |
| `git`, `python3` | — | Python 3, standard library only. |

Fedora: `sudo dnf install glab`, then `glab auth login`. For self-hosted GitLab,
`glab auth login --hostname gitlab.example.com`.

## Use

Just ask, in a session inside a clone of the GitLab repo:

- "review MR 42 with codex"
- "dual review the current branch before I push"
- "get a second opinion on my uncommitted changes"

## What it does

1. Builds a review bundle (MR metadata + full-context diff) that both reviewers read.
2. Claude reviews it and commits its findings to disk.
3. Codex reviews the same bundle blind, with read-only repo access.
4. Findings are paired mechanically, then confirmed or split semantically.
5. Disagreements are adjudicated on `file:line` evidence, with a rebuttal round back
   to the same Codex session; anything unresolved is reported as **disputed** rather
   than dropped.
6. Findings both reviewers raised — and that are local, mechanical, and non-architectural
   — are fixed in the working tree, verified with the project's tests, and re-checked
   by Codex. Nothing is committed or pushed.
7. A `REVIEW.md` is written that keeps attribution intact: "both reviewers found this"
   and "one reviewer found this" are different strengths of evidence.

## Layout

```
SKILL.md                       the workflow Claude follows
references/review-brief.md     the shared rubric both reviewers are given
references/setup-and-cli.md    glab + codex exec flags, traps, troubleshooting
scripts/gl_mr_bundle.sh        build the review bundle
scripts/codex_review.sh        run the blind Codex review
scripts/extract_findings.py    parse findings out of a model's free-text reply
scripts/merge_findings.py      pair the two reviewers' findings
```

## Configuration

`CODEX_MODEL`, `CODEX_PROFILE`, `CODEX_TIMEOUT` (default 900s), and
`DUAL_REVIEW_CONTEXT` (diff context lines, default 15).
