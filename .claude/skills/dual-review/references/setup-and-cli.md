# Setup and CLI reference

Read this when preflight fails, when a `glab`/`codex` invocation errors, or when you
need an API call the bundled scripts don't already make.

## Contents

- [One-time setup (Fedora)](#one-time-setup-fedora)
- [glab: the calls this skill relies on](#glab-the-calls-this-skill-relies-on)
- [codex exec: flags and known traps](#codex-exec-flags-and-known-traps)
- [Troubleshooting](#troubleshooting)

## One-time setup (Fedora)

```bash
sudo dnf install glab            # or: sudo dnf copr enable ...; check 'dnf search glab'
glab auth login                  # gitlab.com; pick a token with api + read_repository
glab auth status                 # verify

# Self-hosted GitLab
glab auth login --hostname gitlab.example.com
export GITLAB_HOST=gitlab.example.com     # or pass --hostname per call
```

Codex is installed via npm or Homebrew; confirm it is authenticated:

```bash
codex login status
```

The review path only ever needs read access to GitLab. This skill does not post to
merge requests, so a token without write scopes is sufficient and preferable.

## glab: the calls this skill relies on

`glab api` is the stable surface — it is a thin passthrough to the GitLab REST API, so
it does not drift the way the porcelain subcommands' flags do. Prefer it.

Placeholders substituted from the current repo's remote: `:fullpath` (the
group/subgroup/project path), `:id`, `:branch`, `:user`. For an explicit project,
URL-encode the slashes: `projects/mygroup%2Fmyproject`.

```bash
# MR metadata, including diff_refs.base_sha / start_sha / head_sha
glab api projects/:fullpath/merge_requests/42

# Open MRs, newest first
glab api "projects/:fullpath/merge_requests?state=opened&order_by=updated_at" --paginate

# The change payload (used only as a fallback when local git objects are missing)
glab api projects/:fullpath/merge_requests/42/changes --paginate

# Existing discussion threads - worth reading so the review doesn't repeat a point
# a human reviewer already made
glab api projects/:fullpath/merge_requests/42/discussions --paginate

# Pipeline status for the MR head
glab api projects/:fullpath/merge_requests/42/pipelines
```

Useful `glab api` flags: `-X/--method`, `-f/--raw-field key=value` (string),
`-F/--field key=value` (typed), `--paginate`, `--hostname`, `--header`.

Porcelain equivalents that are convenient interactively: `glab mr list`,
`glab mr view <iid>`, `glab mr diff <iid>`, `glab repo clone <group/project>`.

Every MR head is published as a git ref, which is how `build_bundle.sh` gets a diff
with real context lines instead of the API's truncated hunks:

```bash
git fetch origin "+refs/merge-requests/42/head:refs/dual-review/mr-42"
git diff -U15 <base_sha> <head_sha>
```

## GitHub

GitHub does the same thing at `refs/pull/N/head`, and that ref is all a PR review
needs — `gh` is used only for the title and description, so a PR review still works
on a machine that has git but no `gh`:

```bash
git fetch origin "+refs/pull/42/head:refs/dual-review/pr-42"
git merge-base origin/main refs/dual-review/pr-42     # the base to diff from
```

Diff from the **merge base**, never from the tip of the base branch — otherwise every
commit that landed on `main` since the PR was opened shows up as part of the PR, and
both reviewers waste their time reviewing other people's code.

```bash
gh auth status
gh api repos/OWNER/REPO/pulls/42                      # metadata: title, body, base.ref
gh api repos/OWNER/REPO/pulls/42/comments --paginate  # existing review threads
```

Fedora: `sudo dnf install gh`, then `gh auth login`. Read-only scopes are enough.

A PR fetched by number resolves against `origin`. Reviewing a PR that lives on a fork
of a repo you cloned directly will fail to find the ref — add the fork as a remote, or
use `--branch` mode against the fork's branch instead.

## codex exec: flags and known traps

```bash
codex exec --cd /path/to/repo --sandbox read-only --skip-git-repo-check \
           --color never -o final.md - < prompt.md
```

- **Prompt input**: as a positional argument, or on stdin with an explicit `-`. If you
  pass both, the argument wins and stdin is ignored silently — a trap when building
  commands programmatically.
- **`-o FILE` / `--output-last-message FILE`**: writes the final assistant message to
  a file. This is the reliable way to capture the answer; stdout also carries progress
  chatter.
- **`--json`**: JSONL event stream (`thread.started`, `turn.started`, `item.completed`,
  `turn.completed`) rather than prose. Not needed here since `-o` is enough.
- **`--sandbox`**: `read-only` | `workspace-write` | `danger-full-access`. Review runs
  use `read-only` — Codex needs to read the repo, never to change it.
- **`--full-auto` overrides an explicit `--sandbox`** and pins `workspace-write`, even
  if `--sandbox read-only` appears later on the command line. Do not combine them.
- **`--skip-git-repo-check`**: required when the working directory is not a trusted git
  repo; harmless otherwise.
- **Global flags must precede `exec`**: `codex -a on-request exec ...`, not
  `codex exec -a on-request`. Approval is forced to `never` in exec mode regardless.
- **Web search**: `--search` is a global flag; inside exec use `-c web_search=live`.
- **Resume**: `codex exec resume --last "follow-up"` or
  `codex exec resume <THREAD_ID> "follow-up"`. This is how the rebuttal round reaches
  the same Codex session that produced the original review, so it still has its
  reasoning in context. Sessions started with `--ephemeral` cannot be resumed — resume
  silently starts a fresh thread instead of erroring.
- **`-m/--model`** selects the model; `--profile` selects a configured profile.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `could not read MR !N` | Wrong project or not authenticated. Run `glab auth status`; pass `--project group/proj` to the bundle script. |
| `origin is GitHub but --mr was requested` | Forge mismatch — use `--pr N`, or just `--detect N` and let the remote decide. |
| `could not fetch refs/pull/N/head` | The PR number doesn't exist on `origin`, or it lives on a fork. Check `gh pr list`. |
| PR diff includes unrelated commits | The base branch moved. The script diffs from the merge base to avoid this; if you passed `--base`, make sure it names the PR's real target branch. |
| Empty or tiny `diff.patch` | Shallow clone. `git fetch --unshallow`, then rebuild the bundle. |
| `local objects missing` warning | The MR head was force-pushed or the clone is shallow; the script fell back to the API diff. Findings will have less surrounding context — say so in the report. |
| `codex not found` | Codex isn't on PATH. The review can still run single-reviewer, but the report must state that no second opinion was obtained. |
| `codex failed` / auth error | `codex login status`, then `codex login`. |
| Codex timed out | Raise `CODEX_TIMEOUT`, or split the review by directory and merge the findings. |
| `no JSON findings block could be parsed` | Read `codex_raw.md` directly and transcribe its findings into the schema by hand rather than discarding the review. |
| Codex reports files it cannot open | `--cd` pointed at the wrong directory, or the sandbox blocked it. Verify the repo path passed to `codex_review.sh`. |
