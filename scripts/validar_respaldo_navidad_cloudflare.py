#!/usr/bin/env python3
"""Bounded 2026 Christmas dispatch guard. Read-only; no provider requests."""
import argparse
import datetime as dt
import json
from pathlib import Path
from planificador_lnac_respaldo import budget_capacity

SLOTS = tuple(f"2026-12-22T{h}:{m}:00Z" for h in range(12,17) for m in (20,50)) + ("2026-12-22T17:00:00Z",)
DRAW = "1332409102"
DAY = "2026-12-22"

def gate(root, slot, now):
    if slot not in SLOTS or now.utcoffset() is None:
        return "invalid_slot"
    t = dt.datetime.fromisoformat(slot.replace("Z","+00:00"))
    age = (now-t).total_seconds()
    if not 0 <= age < 600:
        return "expired_slot"
    try:
        root = Path(root)
        def read(p): return json.loads((root/p).read_text())
        m = read("resultados/lnac/manifest.json")
        entries = [r for r in m["draws"] if r["date"]==DAY]
        if entries:
            return "existing_publication"
        if (root/"resultados/lnac"/f"extra108_{DAY}.json").exists():
            return "review_orphan"
        rows = [r for r in read("datos/lotoscan/lnac/calendario.json")["draws"].values() if r["date"]==DAY]
        if len(rows)!=1 or str(rows[0]["id"])!=DRAW or rows[0]["kind"]!="navidad" or rows[0]["model"]!=108 or rows[0]["status"]=="publicado":
            return "review_identity"
        state = read("datos/lotoscan/control_http/estado.json")
        guard, remaining = budget_capacity(state, now.timestamp())
        if guard!="available":
            return guard
        # Preserve a full three-request cycle and avoid accelerating a recent
        # ordinary scheduled attempt or another game. The live transport rechecks.
        if remaining<3:
            return "insufficient_budget"
        if state["last"] and now.timestamp()-state["last"]<300:
            return "recent_shared_http"
        return "allow"
    except (OSError,ValueError,TypeError,KeyError,AttributeError):
        return "review_state"

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--slot",required=True)
    a=p.parse_args()
    result=gate(Path("."),a.slot,dt.datetime.now(dt.timezone.utc))
    print("NAVIDAD_CF_GATE",result,flush=True)
    raise SystemExit(0 if result=="allow" else 1)
