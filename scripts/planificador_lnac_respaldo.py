#!/usr/bin/env python3
"""Independent LNAC fallback decision. Reads repository state, never Cloudflare.
Prototype only: no dispatch, publication, state writes or HTTP authorization.
"""
import argparse
import datetime as dt
import json
import math
from pathlib import Path
from planificador_lnac_sombra import plan
from planificador_lnac_recuperacion_sombra import propose
from sondeo_lnac_extraordinarios import MADRID, MODELS, reconcile, supported

def budget_capacity(state, now):
    """Pure conservative projection of the existing global HTTP policy.

    Return the guard reason and how many requests fit in the rolling hour.
    A positive capacity is not a reservation. The live transport rechecks.
    """
    s = state
    def stamp(v):
        return type(v) in (int, float) and math.isfinite(v) and v >= 0
    last, until = s["last"], s["until"]
    ledger = s.get("reservations_v2", [])
    if not stamp(now) or not stamp(last) or not stamp(until) or not isinstance(ledger, list):
        raise ValueError("invalid HTTP state")
    if not all(stamp(v) for v in ledger) or ledger != sorted(ledger) or (ledger and ledger[-1] > last):
        raise ValueError("invalid HTTP ledger")
    if now < until: return "circuit_open", 0
    if now < last: return "clock_regression", 0
    if last and now-last < 3600 and "reservations_v2" not in s:
        return "legacy_accounting_unknown", 0
    if last > (ledger[-1] if ledger else 0) and now-last < 3600:
        return "unaccounted_legacy_attempt", 0
    remaining = max(0, 9-sum(now-t < 3600 for t in ledger))
    if not remaining:
        return "global_budget_exhausted", 0
    if now < last+8: return "spacing", 0
    return "available", remaining

def budget_status(path, now):
    """Read-only precheck; keep the existing LNAC/V2 entry contract."""
    return budget_capacity(json.loads(path.read_text()), now)[0]

def fallback(root, now):
    if now.utcoffset() is None: raise ValueError("timezone required")
    root = Path(root)
    now = now.astimezone(MADRID)
    state = root/"datos/lotoscan/lnac"
    result = dict(mode="fallback_shadow", at=now.isoformat(), decision="idle",
                  task=None, alerts=[], pending=[], real_http=0, dispatch=False)
    try:
        p = plan(root, now)
        if any(r.startswith("state_uncertain:") for r in p["reasons"]):
            raise ValueError("uncertain planner")
        registry = json.loads((state/"calendario.json").read_text())
        manifest = json.loads((root/"resultados/lnac/manifest.json").read_text())
        proof_path = state/"auditoria.json"
        proof = json.loads(proof_path.read_text()) if proof_path.exists() else {}
        reconcile(registry, manifest, root, proof)
        rows = registry["draws"]
        alerts = ["unsupported_near:"+a["id"] for a in p["alerts"] if a["near"]]
        tasks = []
        # Existing complete diagnostics first. Never require re-poll just to certify.
        for ident in p["certificates"]:
            row=rows[ident]
            if supported(row):
                tasks.append(dict(kind="certificate",id=ident,date=row["date"]))
        for ident,row in sorted(rows.items(), key=lambda item:(item[1]["date"],item[0])):
            if row.get("kind")!="extraordinario" or not supported(row) or row.get("status")=="publicado":
                continue
            if any(t["id"]==ident for t in tasks):
                continue
            attempts=row.get("attempts",{})
            if not isinstance(attempts,dict):
                raise ValueError("invalid attempts")
            if any(isinstance(v,dict) and v.get("status")=="started" for v in attempts.values()):
                alerts.append("unconfirmed_attempt:"+ident)
                continue
            r=propose(row,now)
            if r["action"]=="review":
                alerts.append(r["reason"]+":"+ident)
            elif r["action"] in ("legacy_due","recover"):
                tasks.append(dict(kind="poll",id=ident,date=row["date"],
                                  slot=r["slot"],recovery=r["action"]=="recover",
                                  reference=row.get("source_time")))
        if "calendar_refresh" in p["reasons"]:
            tasks.append(dict(kind="calendar_refresh",id=None,date=now.date().isoformat()))
        result["pending"]=tasks
        result["alerts"]=alerts
        # A local state repair should precede remote work.
        repairs=[r for r in p["reasons"] if r in ("reconcile","changed_reference","persist_reference")]
        if repairs:
            result.update(decision="local_reconcile",reasons=repairs)
            return result
        if not tasks:
            result["decision"]="review" if alerts else "idle"
            return result
        guard=budget_status(root/"datos/lotoscan/control_http/estado.json",now.timestamp())
        if guard!="available":
            result.update(decision="deferred",reason=guard)
            return result
        # One task per fallback invocation; no replay of a queue of missed slots.
        result.update(decision="candidate",task=tasks[0])
        return result
    except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:
        result.update(decision="review",reason="uncertain_state:"+type(exc).__name__,task=None)
        return result

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=Path("."))
    parser.add_argument("--at",required=True)
    a=parser.parse_args()
    print(json.dumps(fallback(a.root,dt.datetime.fromisoformat(a.at)),ensure_ascii=False))

if __name__=="__main__":
    main()
