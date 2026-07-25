#!/usr/bin/env python3
"""Pull a findings object out of a model's free-text reply.

Models wrap JSON in prose, in fences, sometimes in two fences with the real answer
last. Rather than fight that with prompt engineering, parse tolerantly: take every
plausible JSON object in the text and keep the last one that has a `findings` list.

Also normalises the result so downstream merging never has to guard for missing
keys: every finding ends up with the same shape and a stable `id`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys

FENCE = re.compile(r"```(?:json|JSON)?\s*\n(.*?)```", re.DOTALL)

SEVERITIES = {"blocker", "major", "minor", "nit"}
CONFIDENCES = {"high", "medium", "low"}


def candidate_blocks(text: str):
    """Yield JSON-ish substrings, fenced ones first, then brace-balanced scans."""
    for match in FENCE.finditer(text):
        yield match.group(1)

    # Unfenced fallback: walk the text tracking brace depth outside of strings.
    depth = 0
    start = None
    in_string = False
    escaped = False
    for i, ch in enumerate(text):
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}":
            if depth:
                depth -= 1
                if depth == 0 and start is not None:
                    yield text[start : i + 1]
                    start = None


def parse(text: str):
    best = None
    for block in candidate_blocks(text):
        try:
            obj = json.loads(block)
        except (json.JSONDecodeError, ValueError):
            continue
        if isinstance(obj, dict) and isinstance(obj.get("findings"), list):
            best = obj  # later blocks win: models often restate the final answer last
        elif isinstance(obj, list) and all(isinstance(x, dict) for x in obj) and best is None:
            best = {"findings": obj}
    return best


def coerce_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def normalise(obj: dict, reviewer: str) -> dict:
    out = []
    for raw in obj.get("findings", []):
        if not isinstance(raw, dict):
            continue
        path = str(raw.get("file") or raw.get("path") or "").strip().lstrip("./")
        title = str(raw.get("title") or raw.get("summary") or "").strip()
        if not path and not title:
            continue
        line = coerce_int(raw.get("line") or raw.get("start_line"))
        end_line = coerce_int(raw.get("end_line")) or line
        severity = str(raw.get("severity", "")).strip().lower()
        confidence = str(raw.get("confidence", "")).strip().lower()
        finding = {
            "id": "%s-%s" % (
                reviewer,
                hashlib.sha1(("%s:%s:%s" % (path, line, title)).encode()).hexdigest()[:8],
            ),
            "reviewer": reviewer,
            "file": path,
            "line": line,
            "end_line": end_line,
            "severity": severity if severity in SEVERITIES else "major",
            "category": str(raw.get("category") or "correctness").strip().lower(),
            "title": title,
            "detail": str(raw.get("detail") or raw.get("description") or "").strip(),
            "evidence": str(raw.get("evidence") or "").strip(),
            "fix": str(raw.get("fix") or raw.get("suggestion") or "").strip(),
            "confidence": confidence if confidence in CONFIDENCES else "medium",
        }
        out.append(finding)
    return {
        "reviewer": reviewer,
        "summary": str(obj.get("summary") or "").strip(),
        "findings": out,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True)
    ap.add_argument("--reviewer", required=True)
    ap.add_argument("--output", required=True)
    args = ap.parse_args()

    with open(args.input, "r", encoding="utf-8", errors="replace") as fh:
        text = fh.read()

    obj = parse(text)
    if obj is None:
        print(
            "extract_findings: no JSON object with a 'findings' array in %s" % args.input,
            file=sys.stderr,
        )
        return 1

    result = normalise(obj, args.reviewer)
    with open(args.output, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2)
        fh.write("\n")
    print(
        "extract_findings: %d finding(s) from %s" % (len(result["findings"]), args.reviewer),
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
