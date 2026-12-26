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
from hipica_horario_sorteo import PILOT_DAY,lototurf_first_check

DAY=PILOT_DAY
CACHE=Path("datos/lotoscan/hipica/programas_piloto.json")
CAL={"version":1,"jornadas":[{"fecha":DAY,"sede":"dos_hermanas","estado":"programada_anual"}]}
CONFIG=Path("datos/lotoscan/fuentes_hipicas.json")

def enabled(now):
    now=local(now)
    start=dt.datetime.combine(dt.date.fromisoformat(DAY),dt.time(13),now.tzinfo)
    end=dt.datetime.combine(start.date()+dt.timedelta(days=2),dt.time(20),now.tzinfo)
    return start<=now<=end

def allowed(root,now):
    if not enabled(now):return None
    root=Path(root)
    if not (root/CACHE).exists():return None
    cfg=json.loads((root/CONFIG).read_text()).get(DAY,{})
    if cfg.get("kind")!="jce" or cfg.get("id")!=2 or cfg.get("venue")!="Gran Hipódromo de Andalucía":
        return None
    cache=json.loads((root/CACHE).read_text())
    return usable_programs(CAL,cache,now).get(DAY)

def due_targets(meta,now,completed,attempts,blocked):
    schedule=program_schedule(meta,DAY,"dos_hermanas")
    # Quintuple follows the races. Lototurf follows its independent ball draw.
    lotu=dict(schedule,first_check=lototurf_first_check(DAY).isoformat())
    q=propose(schedule,now,completed,attempts,9,blocked)
    l=propose(lotu,now,completed,attempts,9,blocked)
    targets=[k for k in q["targets"] if k[0]=="QUPL"]+[k for k in l["targets"] if k[0]=="LOTU"]
    targets.sort(key=lambda k:(local(attempts[k]).timestamp() if attempts.get(k) else float("-inf"),k[0]))
    held={(g,DAY):p["held"][g] for g,p in (("QUPL",q),("LOTU",l)) if g in p["held"]}
    return targets,held

def plan_pilot(root,inputs,now,baseline,limit=9):
    records,_,completed,_,expected,control=inputs
    now=local(now)
    p={"targets":[],"deferred":[],"fallback":[],"held":{},"records":{k:{**v,"evidence":list(v["evidence"])} for k,v in records.items()}}
    if not enabled(now):
        p["held"]={(g,DAY):"pilot_not_active" for g in GAMES}
        return p,expected,completed
    meta=allowed(root,now)
    if meta is None:
        p["held"]={(g,DAY):"awaiting_same_day_official_program" for g in GAMES}
        return p,expected,completed
    reason,capacity=budget_capacity(control,now.timestamp())
    # Other games keep priority; do not subtract the same horse intents twice.
    other=sum(k not in {(g,DAY) for g in GAMES} for k in baseline["targets"])
    capacity=min(limit,2,max(0,capacity-other-2))
    attempts={k:r["last_attempt"] for k,r in records.items() if r.get("last_attempt")}
    targets,held=due_targets(meta,now,completed,attempts,dt.datetime.fromtimestamp(control["until"],dt.timezone.utc))
    p.update(targets=targets[:capacity],deferred=targets[capacity:],held=held)
    for k in p["deferred"]:p["held"][k]=reason if reason!="available" else "shared_capacity_reserved"
    for k in p["targets"]:
        row=p["records"].setdefault(k,migrate({k[0]:[DAY]})[k])
        if "daily_fallback" not in row["evidence"]:row["evidence"].append("daily_fallback")
    return p,dict(expected),completed

def dispatch_allowed(root,now,key):
    # Reuse the same timing and program rules at the actual dispatch time.
    # No generic closed/night/morning window for this exact pilot meeting.
    if key not in {(g,DAY) for g in GAMES}:return False
    meta=allowed(root,now)
    if meta is None:return False
    targets,_=due_targets(meta,local(now),set(),{},None)
    return key in targets
