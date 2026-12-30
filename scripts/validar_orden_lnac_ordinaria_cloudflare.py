"""Authorize a single current ordinary LNAC intent.
No HTTP or dispatch. CLI writes only GitHub step outputs.
A positive decision is not a reservation of the shared transport budget.
"""
import datetime as dt
import re
from pathlib import Path
from planificador_lnac_ordinaria_sombra import MADRID, target, read, inspect, intent, early_new_year_identity
from planificador_lnac_respaldo import budget_status

SHA = re.compile(r"[a-f0-9]{40}")
KEY = re.compile(r"[a-f0-9]{64}")
MAX_DELAY = dt.timedelta(minutes=20)

def validate(root, now, current, source, slot, day, key):
    if not all(isinstance(v, str) for v in (current, source, slot, day, key)):
        return False, "invalid_input"
    if not SHA.fullmatch(current) or not SHA.fullmatch(source) or not KEY.fullmatch(key):
        return False, "invalid_input"
    if source != current:
        return False, "source_changed"
    try:
        if now.utcoffset() is None:
            return False, "invalid_time"
        at = dt.datetime.fromisoformat(slot)
        if at.utcoffset() is None or at.astimezone(MADRID).isoformat() != slot:
            return False, "invalid_slot"
        expected = target(at)
        if expected is None or expected.isoformat() != day:
            return False, "invalid_slot"
        elapsed = now - at.astimezone(dt.timezone.utc)
        if not dt.timedelta(0) <= elapsed < MAX_DELAY:
            return False, "outside_window"
        root = Path(root)
        registry = read(root / "datos/lotoscan/lnac/calendario.json")
        manifest = read(root / "resultados/lnac/manifest.json")
        decision = inspect(root, expected, registry, manifest)
        if decision != "candidate":
            return False, decision
        row = next(r for r in registry["draws"].values() if r["date"] == day)
        if not early_new_year_identity(at,row):return False,"early_reference_changed"
        if key != intent(day, str(row["id"]), slot):
            return False, "intent_changed"
        if budget_status(root / "datos/lotoscan/control_http/estado.json", now.timestamp()) != "available":
            return False, "http_deferred"
        return True, "fresh_intent"
    except (ValueError, TypeError, KeyError, OSError, AttributeError, StopIteration, OverflowError):
        return False, "uncertain_state"

def prepare(root, now, current, source, slot, day, key):
    """Additional runner gate; no HTTP or writes, including on failure."""
    from planificador_lnac_respaldo import budget_capacity
    allowed, reason = validate(root, now, current, source, slot, day, key)
    if not allowed:
        return None, reason
    try:
        root=Path(root)
        state=read(root / "datos/lotoscan/control_http/estado.json")
        guard, remaining=budget_capacity(state, now.timestamp())
        if guard!="available" or remaining<4:
            return None, "http_deferred"
        if state["last"] and now.timestamp()-state["last"]<300:
            return None, "recent_shared_http"
        rows=[r for r in read(root / "datos/lotoscan/lnac/calendario.json")["draws"].values() if r["date"]==day]
        if len(rows)!=1 or not re.fullmatch(r"[0-9]{6,20}",str(rows[0]["id"])):
            return None, "uncertain_state"
        return str(rows[0]["id"]), "fresh_intent"
    except (ValueError,TypeError,KeyError,OSError,AttributeError,OverflowError):
        return None, "uncertain_state"

if __name__=="__main__":
    import argparse, os, subprocess
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source",required=True)
    p.add_argument("--slot",required=True)
    p.add_argument("--day",required=True)
    p.add_argument("--key",required=True)
    a=p.parse_args()
    current=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
    ident,reason=prepare(Path("."),dt.datetime.now(dt.timezone.utc),current,a.source,a.slot,a.day,a.key)
    print("LNAC_ORD_CF_GATE",reason,flush=True)
    with open(os.environ["GITHUB_OUTPUT"],"a") as out:
        out.write("allow="+("true" if ident else "false")+"\n")
        if ident:out.write("draw_id="+ident+"\n")
