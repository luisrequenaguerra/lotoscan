#!/usr/bin/env python3
"""Read-only deployment audit: compare the exact public allowlist at Git commits.

Git blob IDs are content identifiers, not a certificate of a live deployment.
Never use a missing/invalid snapshot to authorize a deployment skip.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from build_public import SHELL, DATA, LN_PATH

ROOT = Path(__file__).resolve().parents[2]

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])

def checked_sha(value):
    if not re.fullmatch(r"[0-9a-f]{40}", value):
        raise ValueError("Full commit SHA required")
    return value

def snapshot(root, commit):
    commit = checked_sha(commit)
    manifest = json.loads(git(root, "show", commit + ":" + DATA[-1]))
    draws = manifest.get("draws")
    if not isinstance(draws, list) or not draws:
        raise ValueError("Missing or invalid LN manifest")
    paths, dates = set(), set()
    for draw in draws:
        match = LN_PATH.fullmatch(draw.get("file", ""))
        date = draw.get("date", "")
        if not match or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or date in dates or match[1] in paths or match[1] in DATA:
            raise ValueError("Invalid LN manifest entry")
        dates.add(date)
        paths.add(match[1])
    names = sorted((*SHELL, *DATA, *paths))
    raw = git(root, "ls-tree", "-r", "-z", commit, "--", *names)
    files = {}
    for entry in raw.split(b"\0"):
        if not entry:
            continue
        meta, name = entry.decode("utf-8").split("\t", 1)
        mode, kind, blob = meta.split(" ")
        if mode not in ("100644", "100755") or kind != "blob" or name not in names or name in files:
            raise ValueError("Unexpected public Git entry: " + name)
        files[name] = blob
    if set(files) != set(names):
        raise ValueError("Missing public files: " + ", ".join(sorted(set(names)-set(files))))
    fingerprint = hashlib.sha256(json.dumps(files, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return fingerprint, files

def audit(root, base, head):
    base, head = checked_sha(base), checked_sha(head)
    previous, files = snapshot(root, base)
    commits = git(root, "rev-list", "--first-parent", "--reverse", base+".."+head).decode().splitlines()
    parent = base
    rows = []
    for commit in commits:
        if git(root, "rev-parse", commit+"^1").decode().strip() != parent:
            raise ValueError("Base must be on the first-parent history of head")
        fingerprint, current = snapshot(root, commit)
        changed = sorted(name for name in set(files)|set(current) if files.get(name)!=current.get(name))
        rows.append({"commit":commit, "public_changed":fingerprint!=previous, "changed_files":changed})
        previous, files, parent = fingerprint, current, commit
    if parent != head:
        raise ValueError("Head not reached from base")
    return {"base":base, "head":head, "commits":len(rows),
            "unchanged_public":sum(not r["public_changed"] for r in rows),
            "changed_public":sum(r["public_changed"] for r in rows),
            "public_files_at_head":len(files), "rows":rows}

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=ROOT)
    p.add_argument("--base", required=True)
    p.add_argument("--head", required=True)
    args = p.parse_args()
    print(json.dumps(audit(args.root, args.base, args.head), indent=2))
