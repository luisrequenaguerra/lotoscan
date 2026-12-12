#!/usr/bin/env python3
"""Offline gate for LNAC extraordinary scheduling. Not a production dispatcher."""
import argparse
import datetime as dt
import json
from pathlib import Path
from ciclo_lnac_extraordinarios import refresh_due
from sondeo_lnac_extraordinarios import MADRID, MODELS, due, reconcile, supported


def plan(root, now):
    """Read-only proposal. Uncertain state must never silently suppress work."""
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    now = now.astimezone(MADRID)
    root = Path(root)
    state = root / "datos/lotoscan/lnac"
    history = root / "resultados/lnac"
    reasons, polls, certificates, alerts = [], [], [], []
    try:
        registry = json.loads((state / "calendario.json").read_text())
        rows = registry["draws"]
        if not isinstance(rows, dict) or not rows:
            raise ValueError("missing calendar rows")
        manifest = json.loads((history / "manifest.json").read_text())
        proof_path = state / "auditoria.json"
        proof = json.loads(proof_path.read_text()) if proof_path.exists() else {}
        before = json.dumps(registry, sort_keys=True)
        reconcile(registry, manifest, root, proof)
        if json.dumps(registry, sort_keys=True) != before:
            reasons.append("reconcile")
        dates = {x["date"] for x in manifest["draws"]}
        if now.hour >= 10 and refresh_due(state, now):
            reasons.append("calendar_refresh")
        for ident, row in rows.items():
            date = dt.date.fromisoformat(row["date"])
            reference = row.get("source_time")
            attempts = row.get("attempts", {})
            if row.get("attempt_reference", reference) != reference:
                reasons.append("changed_reference")
                attempts = {}
            elif "attempt_reference" not in row:
                reasons.append("persist_reference")
            if row.get("kind") == "desconocido" or (
                row.get("kind") == "extraordinario" and not supported(row)
            ):
                if row.get("status") != "publicado":
                    alerts.append({"id": ident, "date": row["date"], "model": row.get("model"),
                                   "near": date <= now.date() + dt.timedelta(days=1)})
            slot = due(row, now, attempts, True)
            if slot is not None:
                polls.append({"id": ident, "slot": slot})
            if (row.get("kind") == "extraordinario" and supported(row) and row.get("status") != "publicado"
                    and row.get("diagnostic", {}).get("status") == "validacion_motor_correcta"
                    and row["date"] not in dates and (state / ident / "consolidado.json").is_file()):
                certificates.append(ident)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        reasons.append("state_uncertain:" + type(exc).__name__)
    # Alerts are not authorization for HTTP or for an unsupported prize model.
    return {"at": now.isoformat(), "wake": bool(reasons or polls or certificates),
            "reasons": sorted(set(reasons)), "polls": polls, "certificates": certificates,
            "alerts": alerts, "real_http": 0, "mode": "shadow_only"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--at", required=True, help="ISO timestamp with timezone")
    args = parser.parse_args()
    print(json.dumps(plan(args.root, dt.datetime.fromisoformat(args.at)), ensure_ascii=False))


if __name__ == "__main__":
    main()
