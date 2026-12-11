#!/usr/bin/env python3
"""Experimental portable planning snapshot. Never writes repo state or calls SELAE."""
import argparse
import datetime as dt
import json
import hashlib
from pathlib import Path
from planificador_lnac_sombra import plan
from planificador_lnac_recuperacion_sombra import propose
from sondeo_lnac_extraordinarios import reconcile, MADRID

STEP = 300
HORIZON = 26 * 3600

def intent(*parts):
    return hashlib.sha256(json.dumps(parts, ensure_ascii=False, sort_keys=True,
                                    separators=(",", ":")).encode()).hexdigest()

def export(root, now, source):
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    if len(source) != 40 or any(c not in "0123456789abcdef" for c in source):
        raise ValueError("expected source commit SHA")
    root = Path(root)
    state = root / "datos/lotoscan/lnac"
    generated = int(now.timestamp())
    first = generated // STEP * STEP
    expires = first + HORIZON
    registry = json.loads((state / "calendario.json").read_text())
    manifest = json.loads((root / "resultados/lnac/manifest.json").read_text())
    proof_path = state / "auditoria.json"
    proof = json.loads(proof_path.read_text()) if proof_path.exists() else {}
    reconcile(registry, manifest, root, proof)
    intervals = []
    for start in range(first, expires, STEP):
        at = dt.datetime.fromtimestamp(start, dt.timezone.utc)
        p = plan(root, at)
        reasons = []
        keys = set()
        if p["wake"]:
            reasons.append("planner")
        for reason in p["reasons"]:
            if reason == "calendar_refresh":
                keys.add(intent("calendar_refresh", at.astimezone(MADRID).date().isoformat()))
            elif not reason.startswith("state_uncertain:"):
                # State-only repairs: stable across unrelated commits and regenerations.
                keys.add(intent(reason, registry["draws"]))
        for poll in p["polls"]:
            row = registry["draws"][poll["id"]]
            keys.add(intent("poll", poll["id"], row.get("source_time"), poll["slot"]))
        for ident in p["certificates"]:
            digest = hashlib.sha256((state / ident / "consolidado.json").read_bytes()).hexdigest()
            keys.add(intent("certificate", ident, digest))
        if any(r.startswith("state_uncertain:") for r in p["reasons"]):
            reasons.append("uncertain")
        if any(a["near"] for a in p["alerts"]):
            reasons.append("unsupported_near")
        for row in registry["draws"].values():
            r = propose(row, at)
            if r["action"] == "recover":
                reasons.append("recover")
                keys.add(intent("poll", row["id"], row.get("source_time"), r["slot"]))
            elif r["action"] == "review":
                reasons.append("recovery_review")
        # A review must not be silently interpreted as idle.
        reasons = sorted(set(reasons))
        if not reasons:
            continue
        keys = sorted(keys)
        if (intervals and intervals[-1]["end"] == start and intervals[-1]["reasons"] == reasons
                and intervals[-1]["keys"] == keys):
            intervals[-1]["end"] += STEP
        else:
            intervals.append(dict(start=start, end=start+STEP, reasons=reasons, keys=keys))
    return dict(schema=1, mode="shadow_only", scope="lnac_extraordinarios",
                generated=generated, starts=first, expires=expires,
                source=source, step=STEP, intervals=intervals)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--at", required=True)
    parser.add_argument("--source", required=True)
    a = parser.parse_args()
    print(json.dumps(export(a.root, dt.datetime.fromisoformat(a.at), a.source),
                     separators=(",", ":"), ensure_ascii=False))

if __name__ == "__main__":
    main()
