# Shared review brief

Both reviewers read this same brief. That is the point: if the two reviews are graded
against different rubrics, agreement and disagreement between them stop meaning
anything, and the whole cross-check collapses into two unrelated opinions.

## What counts as a finding

Report a defect only when you can point at the code that causes it. The test is:
could a maintainer read your evidence, open the file, and see the problem without
taking your word for it? If not, it is a hunch, and hunches pollute the comparison —
a hunch that both reviewers happen to share looks exactly like a confirmed bug.

An empty findings list on a clean change is a good outcome. Volume is not quality.

## Priority order

Look for these in order. Time spent on style is time not spent on the first four.

1. **Correctness** — logic that produces a wrong result: off-by-one, inverted
   conditions, wrong operator, unhandled null/undefined, incorrect state transitions,
   time zone and DST handling, floating-point money, silently swallowed errors.
2. **Security** — injection (SQL, shell, template), missing authorization checks on a
   new endpoint or query, secrets in code or logs, unsafe deserialization, SSRF,
   path traversal, tokens or PII written to logs, missing rate limits on auth paths.
3. **Data integrity** — migrations that lose or truncate data, writes that aren't
   transactional where they need to be, race conditions, missing uniqueness
   constraints, non-idempotent handlers that will be retried.
4. **Contract breakage** — a changed function signature, API response shape, DB
   column, or config key with callers or consumers that were not updated. Search for
   the callers; do not assume the author found them all.
5. **Resource and performance** — N+1 queries, unbounded result sets, queries in
   loops, missing indexes on new filter columns, leaked handles or subscriptions,
   unbounded memory growth, blocking I/O on a hot path.
6. **Test coverage** — new branching logic with no test, and specifically the case the
   change exists to fix.
7. **Maintainability** — only when it will actually cost someone later: duplicated
   logic that must stay in sync, dead code, a name that actively misleads.

Do not report formatting, import order, or anything a linter or formatter owns.

## Read beyond the diff

A diff hunk almost never proves a bug on its own. Before claiming one:

- Open the changed file and read the whole function, not just the changed lines.
- Follow the callers of anything whose signature, return type, or nullability moved.
- Check whether the codebase already has a helper for what the change hand-rolls, and
  whether the surrounding code establishes a convention the change breaks.
- Check the tests that cover the touched code. A change that makes an existing test
  vacuous is a finding.

Note when the repository has its own conventions documented (`AGENTS.md`,
`CLAUDE.md`, `CONTRIBUTING.md`, a framework's own docs vendored in `node_modules`).
Judge the change against those conventions rather than against generic habits — a
project can legitimately do things differently from what you expect, and flagging a
deliberate house style as a defect wastes everyone's time.

## Severity

- **blocker** — will break production, lose data, or expose a security hole. Merging
  this is a mistake.
- **major** — a real bug on a realistic path, or a contract break, but recoverable.
- **minor** — genuine but low-impact: a narrow edge case, a missing test.
- **nit** — a preference. Use sparingly; nits are the easiest thing to get wrong about
  someone else's codebase.

## Calibration

Assume the author is competent and had context you lack. If something looks wrong,
first look for the reason it might be right, then report it if you still can't find
one — and say so in the evidence. Confidence should be `low` when you could not read
enough surrounding code to be sure; that is honest and useful, and the reconciliation
step handles low-confidence findings differently from high-confidence ones.
