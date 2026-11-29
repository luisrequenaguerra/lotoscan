"""Registro experimental de sorteos. Sin red ni publicación.
Las fechas de referencia deben proceder de un descubrimiento validado.
El llamador debe serializar las escrituras.
"""
import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

MADRID = ZoneInfo("Europe/Madrid")
GAMES = frozenset("BONO LAPR EMIL EDMS ELGR LOTU QUPL LAQU QGOL LNAC".split())
TERMINAL = frozenset(("complete", "cancelled"))
RETRY_MINUTES = (30, 60, 120, 240, 720)

def instant(value):
    dt = datetime.fromisoformat(value) if isinstance(value, str) else value
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("Timezone required")
    return dt.astimezone(timezone.utc)

def load(path):
    path = Path(path)
    if not path.exists():
        return {"version": 1, "draws": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1 or not isinstance(data.get("draws"), dict):
        raise ValueError("Invalid registry")
    return data

def save(path, registry):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    name = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8",
                                         dir=path.parent, delete=False) as f:
            name = f.name
            json.dump(registry, f, ensure_ascii=False, sort_keys=True, indent=2)
            f.write("\n")
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        if name and os.path.exists(name):
            os.unlink(name)

def register(registry, game, draw_id, reference, source):
    if game not in GAMES or not str(draw_id).isascii() or not str(draw_id).isdigit():
        raise ValueError("Invalid game or official draw ID")
    if not source:
        raise ValueError("Missing source")
    ref = instant(reference)
    key = game + ":" + str(draw_id)
    rows = registry["draws"]
    if key in rows:
        row = rows[key]
        if row["reference_utc"] != ref.isoformat():
            raise ValueError("Changed reference requires reconciliation")
        return key
    rows[key] = {"game": game, "id": str(draw_id),
                 "date_madrid": ref.astimezone(MADRID).date().isoformat(),
                 "reference_utc": ref.isoformat(), "source": source,
                 "status": "pending", "quality": "none", "attempts": [],
                 "next_utc": (ref + timedelta(minutes=60)).isoformat()}
    return key

def due(registry, now):
    now = instant(now)
    return sorted((key for key, row in registry["draws"].items()
                   if row["status"] not in TERMINAL and row["next_utc"]
                   and instant(row["next_utc"]) <= now),
                  key=lambda key: (registry["draws"][key]["next_utc"], key))

def record(registry, key, now, outcome):
    if outcome not in ("partial", "complete", "unavailable", "network_error"):
        raise ValueError("Invalid outcome")
    row = registry["draws"][key]
    now = instant(now)
    if key not in due(registry, now):
        raise ValueError("Draw not due")
    row["attempts"].append({"at": now.isoformat(), "outcome": outcome})
    if outcome == "complete":
        row.update(status="complete", quality="complete", next_utc=None)
    else:
        if outcome == "partial":
            row["quality"] = "partial"
        row["status"] = "pending"
        delay = RETRY_MINUTES[min(len(row["attempts"])-1, len(RETRY_MINUTES)-1)]
        row["next_utc"] = (now + timedelta(minutes=delay)).isoformat()

def self_test():
    from tempfile import TemporaryDirectory
    r = {"version": 1, "draws": {}}
    t = datetime.fromisoformat("2026-11-28T21:00:00+01:00")
    k = register(r, "BONO", "123", t, "fixture")
    assert register(r, "BONO", "123", t, "fixture") == k
    assert len(r["draws"]) == 1
    assert not due(r, t)
    first = t + timedelta(hours=1)
    assert due(r, first) == [k]
    record(r, k, first, "partial")
    assert not due(r, first)
    with TemporaryDirectory() as tmp:
        p = Path(tmp)/"registry.json"
        save(p, r)
        r = load(p)
        assert due(r, first + timedelta(minutes=30)) == [k]
        record(r, k, first + timedelta(minutes=30), "network_error")
        assert r["draws"][k]["quality"] == "partial"
        record(r, k, first + timedelta(minutes=90), "complete")
        assert not due(r, first + timedelta(days=3))
    print("PASS registry persistence, deduplication, retry and completion")

if __name__ == "__main__":
    self_test()
