"""Date-limited supplemental V2 horse runner, no separate HTTP transport.
An official, same-day refreshed program plus existing configured meeting
authorizes an exact-date first observation, not an invented draw ID.
The V2 validator must establish the actual ID from the unique official
response before publishing. Any known ID is strictly preserved.
"""
import datetime as dt
import json
from pathlib import Path
from hipica_calendario_coordinado import local,program_schedule,propose,GAMES
from hipica_programa_compartido import usable_programs
from planificador_lnac_respaldo import budget_capacity
from planificador_sondeo_v2 import window,migrate
from hipica_horario_sorteo import PILOT_DAY

DAY=PILOT_DAY
CACHE=Path("datos/lotoscan/hipica/programas_piloto.json")
CAL={"version":1,"jornadas":[{"fecha":DAY,"sede":"dos_hermanas","estado":"programada_anual"}]}
CONFIG=Path("datos/lotoscan/fuentes_hipicas.json")

def enabled(now):
    now=local(now)
    return now.date().isoformat()==DAY and dt.time(13)<=now.time()<dt.time(20) and window(now)=="closed"

def allowed(root,now):
    if not enabled(now):return None
    root=Path(root)
    if not (root/CACHE).exists():return None
    cfg=json.loads((root/CONFIG).read_text()).get(DAY,{})
    if cfg.get("kind")!="jce" or cfg.get("id")!=2 or cfg.get("venue")!="Gran Hipódromo de Andalucía":
        return None
    cache=json.loads((root/CACHE).read_text())
    return usable_programs(CAL,cache,now).get(DAY)

def plan_pilot(root,inputs,now,baseline,limit=9):
    records,_,completed,_,expected,control=inputs
    now=local(now)
    p={"targets":[],"deferred":[],"fallback":[],"held":{},"records":{k:{**v,"evidence":list(v["evidence"])} for k,v in records.items()}}
    meta=allowed(root,now)
    if meta is None:return p,expected,completed
    _,capacity=budget_capacity(control,now.timestamp())
    # Reserve room for existing football and two other production requests.
    capacity=min(limit,1,max(0,capacity-len(baseline["targets"])-2))
    attempts={k:r["last_attempt"] for k,r in records.items() if r.get("last_attempt")}
    due=propose(program_schedule(meta,DAY,"dos_hermanas"),now,completed,attempts,9,
                dt.datetime.fromtimestamp(control["until"],dt.timezone.utc))
    targets=[k for k in due["targets"] if k[0]=="QUPL"]
    p.update(targets=targets[:capacity],deferred=targets[capacity:],held={(g,DAY):v for g,v in due["held"].items() if g=="QUPL"})
    p["held"][("LOTU",DAY)]="separate_ball_draw_evening"
    for k in p["targets"]:
        row=p["records"].setdefault(k,migrate({k[0]:[DAY]})[k])
        if "daily_fallback" not in row["evidence"]:row["evidence"].append("daily_fallback")
    return p,dict(expected),completed

def dispatch_allowed(root,now,key):
    return key==("QUPL",DAY) and allowed(root,now) is not None
