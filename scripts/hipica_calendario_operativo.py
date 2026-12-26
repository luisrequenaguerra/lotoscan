"""Permanent calendar-driven horse operations, beginning after Christmas 2026."""
import datetime as dt
import json
from pathlib import Path
from hipica_calendario_coordinado import local,VENUES,program_schedule,GAMES
START=dt.date(2026,12,23)
CACHE=Path("datos/lotoscan/hipica/programas_piloto.json")
PUBLIC=Path("datos/lotoscan/hipica/calendario.json")
CONFIG=Path("datos/lotoscan/fuentes_hipicas.json")
CONFIG_VENUES={"Gran Hipódromo de Andalucía":"dos_hermanas","Hipódromo de La Zarzuela":"madrid",
               "Hipódromo de Son Pardo":"trote_balear","Hipódromo de Manacor":"trote_balear"}
def read(path,default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default

def calendar(root):
    root=Path(root)
    raw=read(root/PUBLIC,{"version":1,"jornadas":[]})
    if raw.get("version")!=1:raise ValueError("unknown horse calendar version")
    rows={}
    for r in raw["jornadas"]:
        d=dt.date.fromisoformat(r["fecha"])
        if r["sede"] not in set(VENUES.values()) or r["fecha"] in rows:raise ValueError("invalid horse calendar")
        if d>=START:rows[r["fecha"]]=r["sede"]
    # Preserve the already independently configured 2026 meeting(s).
    for day,cfg in read(root/CONFIG,{}).items():
        if dt.date.fromisoformat(day)<START:continue
        venue=CONFIG_VENUES.get(cfg.get("venue"))
        if venue:
            if day in rows and rows[day]!=venue:raise ValueError("configured venue conflicts with annual calendar")
            rows[day]=venue
    return {"version":1,"jornadas":[{"fecha":d,"sede":v,"estado":"programada_anual"} for d,v in sorted(rows.items())]}

def meetings(root,now,lookback=2,advance=0):
    now=local(now)
    if now.date()<START:return []
    return [r for r in calendar(root)["jornadas"] if -lookback<=(dt.date.fromisoformat(r["fecha"])-now.date()).days<=advance]

def metadata(root,row,now,require_same_day=True):
    now=local(now);day=row["fecha"]
    entry=read(Path(root)/CACHE,{}).get(day,{})
    meta=entry.get("metadata")
    if not meta or entry.get("retry_at"):return None
    checked=local(entry["checked_at"])
    if checked>now or require_same_day and checked.date()!=dt.date.fromisoformat(day):return None
    program_schedule(meta,day,row["sede"])
    return meta
