"""Offline prototype: authorize a single current ordinary LNAC intent.
Not connected to any production workflow. No HTTP, no dispatch, no writes.
A positive decision is not a reservation of the shared transport budget.
"""
import datetime as dt
import re
from pathlib import Path
from planificador_lnac_ordinaria_sombra import MADRID, target, read, inspect, intent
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
        if key != intent(day, str(row["id"]), slot):
            return False, "intent_changed"
        if budget_status(root / "datos/lotoscan/control_http/estado.json", now.timestamp()) != "available":
            return False, "http_deferred"
        return True, "fresh_intent"
    except (ValueError, TypeError, KeyError, OSError, AttributeError, StopIteration, OverflowError):
        return False, "uncertain_state"
