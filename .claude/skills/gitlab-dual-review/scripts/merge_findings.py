#!/usr/bin/env python3
"""Pair up two reviewers' findings so the reconciliation step starts from facts.

This does the mechanical half only: which findings are close enough in location and
wording that they might be the same defect. It deliberately does NOT decide that they
ARE the same - two reviewers flagging line 42 for different reasons is common, and
collapsing those would silently drop a real finding. The output is a worklist of
candidate pairs for the agent to confirm or split semantically.

Usage:
  merge_findings.py --claude claude_findings.json --codex codex_findings.json \
      --output merged.json [--line-tolerance 8]
"""

from __future__ import annotations

import argparse
import difflib
import json
import re
import sys

STOPWORDS = {
    "the", "a", "an", "is", "are", "to", "of", "in", "on", "for", "and", "or", "not",
    "this", "that", "it", "be", "as", "with", "if", "when", "will", "can", "should",
}


def load(path: str) -> dict:
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    data.setdefault("findings", [])
    return data


def tokens(text: str) -> set:
    words = re.findall(r"[a-z0-9_]+", text.lower())
    return {w for w in words if w not in STOPWORDS and len(w) > 2}


def line_score(a: dict, b: dict, tol: int) -> float:
    """1.0 when the ranges overlap, decaying to 0 at `tol` lines apart."""
    a_start, a_end = a.get("line"), a.get("end_line") or a.get("line")
    b_start, b_end = b.get("line"), b.get("end_line") or b.get("line")
    if a_start is None or b_start is None:
        return 0.35  # unknown location: neither evidence for nor against
    if a_start <= (b_end or b_start) and b_start <= (a_end or a_start):
        return 1.0
    gap = min(abs(a_start - b_start), abs((a_end or a_start) - (b_end or b_start)))
    return max(0.0, 1.0 - gap / float(tol)) if tol else 0.0


def text_score(a: dict, b: dict) -> float:
    a_text = "%s %s" % (a.get("title", ""), a.get("detail", ""))
    b_text = "%s %s" % (b.get("title", ""), b.get("detail", ""))
    ratio = difflib.SequenceMatcher(None, a_text.lower(), b_text.lower()).ratio()
    ta, tb = tokens(a_text), tokens(b_text)
    jaccard = len(ta & tb) / float(len(ta | tb)) if (ta or tb) else 0.0
    # Jaccard carries more signal here: two descriptions of the same bug share nouns
    # ("null", "session", "timezone") even when phrased completely differently.
    return 0.4 * ratio + 0.6 * jaccard


def norm_file(path: str) -> str:
    return (path or "").strip().lstrip("./").replace("\\", "/")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--claude", required=True)
    ap.add_argument("--codex", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--line-tolerance", type=int, default=8)
    ap.add_argument("--threshold", type=float, default=0.45)
    args = ap.parse_args()

    claude, codex = load(args.claude), load(args.codex)
    cl_findings = claude["findings"]
    cx_findings = codex["findings"]

    scored = []
    for i, a in enumerate(cl_findings):
        for j, b in enumerate(cx_findings):
            if norm_file(a.get("file")) != norm_file(b.get("file")):
                continue
            ls = line_score(a, b, args.line_tolerance)
            ts = text_score(a, b)
            combined = 0.45 * ls + 0.55 * ts
            # A strong textual match still counts when the reviewers picked different
            # lines for the same defect (one flags the call site, one the definition).
            if combined >= args.threshold or (ls >= 0.99 and ts >= 0.25) or ts >= 0.7:
                scored.append((combined, ls, ts, i, j))

    scored.sort(reverse=True)
    used_a, used_b, pairs = set(), set(), []
    for combined, ls, ts, i, j in scored:
        if i in used_a or j in used_b:
            continue
        used_a.add(i)
        used_b.add(j)
        pairs.append(
            {
                "match_score": round(combined, 3),
                "line_score": round(ls, 3),
                "text_score": round(ts, 3),
                "status": "candidate-agreement",
                "claude": cl_findings[i],
                "codex": cx_findings[j],
            }
        )

    result = {
        "stats": {
            "claude_findings": len(cl_findings),
            "codex_findings": len(cx_findings),
            "candidate_pairs": len(pairs),
            "claude_only": len(cl_findings) - len(used_a),
            "codex_only": len(cx_findings) - len(used_b),
        },
        "summaries": {
            "claude": claude.get("summary", ""),
            "codex": codex.get("summary", ""),
        },
        "candidate_pairs": pairs,
        "claude_only": [f for i, f in enumerate(cl_findings) if i not in used_a],
        "codex_only": [f for j, f in enumerate(cx_findings) if j not in used_b],
    }

    with open(args.output, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2)
        fh.write("\n")

    s = result["stats"]
    print(
        "merge_findings: claude=%d codex=%d -> %d candidate pair(s), "
        "%d claude-only, %d codex-only"
        % (
            s["claude_findings"],
            s["codex_findings"],
            s["candidate_pairs"],
            s["claude_only"],
            s["codex_only"],
        ),
        file=sys.stderr,
    )
    print(
        "merge_findings: pairs are CANDIDATES - confirm each one describes the same "
        "defect before treating it as agreement",
        file=sys.stderr,
    )
    print(args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
