#!/usr/bin/env python3
"""Read-only ordinary LNAC forecast; no transport, dispatch or state changes."""
import argparse
import datetime as dt
import hashlib
import json
import re
from pathlib import Path
from zoneinfo import ZoneInfo

MADRID = ZoneInfo("Europe/Madrid")
STEP = 300
HORIZON = 26 * 3600

def early_new_year_slot(at):
    t=at.astimezone(MADRID)
    return t.date()==dt.date(2026,12,31) and (t.hour,t.minute) in ((20,30),(21,0),(21,30)) and not (t.second or t.microsecond)

def early_new_year_identity(at,row):
    return not early_new_year_slot(at) or (row.get("id")=="1333309105" and row.get("kind")=="ordinario" and row.get("date")=="2026-12-31" and row.get("source_time")=="2026-12-31T19:00:00.000Z" and row.get("attempt_reference")==row.get("source_time"))

def target(at):
    if at.utcoffset() is None:
        raise ValueError("timezone required")
    t = at.astimezone(MADRID)
    if t.second or t.microsecond:
        return None
    if early_new_year_slot(t):return t.date()
    w, h, m = t.weekday(), t.hour, t.minute
    if w == 3 and h in (22, 23) and m in (0, 30):
        return t.date()
    if w == 4 and h in (0, 2) and m == 0:
        return t.date() - dt.timedelta(days=1)
    if w == 5 and ((h in (14, 15) and m in (0, 30)) or (h in (16, 18) and m == 0)):
        return t.date()
    return None

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def inspect(root, day, registry, manifest):
    day = day.isoformat()
    rows = [r for r in registry["draws"].values() if r["date"] == day]
    published = [r for r in manifest["draws"] if r["date"] == day]
    if len(rows) > 1 or len(published) > 1:
        return "review"
    if published:
        name = published[0]["file"]
        match = re.fullmatch(r"\./resultados/lnac/([0-9]{6,20})\.json", name)
        if match:
            ident = match.group(1)
            folder = root / "datos/lotoscan/lnac_ordinaria" / ident
            try:
                raw = (folder / "original_resultados.json").read_bytes()
                d = json.loads(raw)
                s = read(folder / "consolidado.json")
                typ = "J" if dt.date.fromisoformat(day).weekday() == 3 else "S"
                price = 3 if typ == "J" else 6
                valid = (
                    s["contraste_fecha2"] is True
                    and s["sha256"] == hashlib.sha256(raw).hexdigest()
                    and str(s["id_sorteo"]) == str(d["drawIdSorteo"]) == ident
                    and s["fecha_sorteo"][:10] == d["fechaSorteo"][:10] == day
                    and d["tipoSorteoGeneral"] == typ
                    and d["premioEspecial"] is None
                    and float(d["precioDecimo"]) == price
                    and s["total_centimos"] == price * 7000000
                    and (root / "resultados/lnac" / (ident + ".json")).read_bytes() == raw
                    and (not rows or (rows[0]["kind"] == "ordinario" and str(rows[0]["id"]) == ident))
                )
                return "published" if valid else "review"
            except (OSError, ValueError, TypeError, KeyError, AttributeError):
                return "review"
        if rows and rows[0]["kind"] in ("extraordinario", "navidad"):
            return "other_game_cycle"
        return "review"
    if not rows:
        # Never treat absence from the calendar as proof of no draw.
        return "unknown_calendar"
    if rows[0]["kind"] in ("extraordinario", "navidad"):
        return "other_game_cycle"
    if rows[0]["kind"] != "ordinario":
        return "review"
    if not re.fullmatch(r"[0-9]{6,20}", str(rows[0].get("id", ""))):
        return "review"
    return "candidate"

def intent(day, ident, slot):
    return hashlib.sha256(json.dumps([day, ident, slot], separators=(",", ":")).encode()).hexdigest()

def export(root, now):
    if now.utcoffset() is None:
        raise ValueError("timezone required")
    root = Path(root)
    registry = read(root / "datos/lotoscan/lnac/calendario.json")
    manifest = read(root / "resultados/lnac/manifest.json")
    start = int(now.timestamp()) // STEP * STEP
    slots = []
    decisions = {}
    for stamp in range(start, start + HORIZON, STEP):
        at = dt.datetime.fromtimestamp(stamp, dt.timezone.utc)
        day = target(at)
        if day is None:
            continue
        if day not in decisions:
            decisions[day] = inspect(root, day, registry, manifest)
        entry = dict(at=at.astimezone(MADRID).isoformat(),
                     date=day.isoformat(), decision=decisions[day])
        if decisions[day] == "candidate":
            row = next(r for r in registry["draws"].values() if r["date"] == day.isoformat())
            if early_new_year_identity(at,row):entry["key"] = intent(entry["date"], str(row["id"]), entry["at"])
            else:entry["decision"]="early_reference_changed"
        slots.append(entry)
    return dict(mode="shadow_only", scope="lnac_ordinaria", real_http=0,
                dispatch=False, slots=slots)

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=Path("."))
    p.add_argument("--at", required=True)
    a = p.parse_args()
    print(json.dumps(export(a.root, dt.datetime.fromisoformat(a.at)), ensure_ascii=False))
