"""Permanent horse lane: independent schedules, shared V2 transport and ledger."""
import datetime as dt
from hipica_calendario_coordinado import local,program_schedule,propose,GAMES
from hipica_calendario_operativo import meetings,metadata,read
from pathlib import Path
from hipica_horario_sorteo import lototurf_first_check
from planificador_lnac_respaldo import budget_capacity
from planificador_sondeo_v2 import migrate

def schedules(root,row,now):
    day=row["fecha"];d=dt.date.fromisoformat(day)
    meta=metadata(root,row,now)
    # Calendar dates authorize a bounded fallback, not an invented official ID.
    q=program_schedule(meta,day,row["sede"]) if meta else {"date":day,"first_check":dt.datetime.combine(d,dt.time(20),local(now).tzinfo).isoformat()}
    l=dict(q,first_check=lototurf_first_check(day).isoformat())
    return {"QUPL":q,"LOTU":l}

def due(root,now,completed,attempts,blocked):
    targets=[];held={}
    for row in meetings(root,now):
        day=row["fecha"]
        for game,s in schedules(root,row,now).items():
            p=propose(s,now,completed,attempts,9,blocked)
            k=(game,day)
            if k in p["targets"]:targets.append(k)
            elif game in p["held"]:held[k]=p["held"][game]
    targets.sort(key=lambda k:(local(attempts[k]).timestamp() if attempts.get(k) else float("-inf"),k[1],k[0]))
    return targets,held

def plan_operativo(root,inputs,now,baseline,limit=9):
    records,_,completed,_,expected,control=inputs
    now=local(now)
    p={"targets":[],"deferred":[],"fallback":[],"held":{},"records":{k:{**v,"evidence":list(v["evidence"])} for k,v in records.items()}}
    reason,capacity=budget_capacity(control,now.timestamp())
    attempts={k:r["last_attempt"] for k,r in records.items() if r.get("last_attempt")}
    targets,held=due(root,now,completed,attempts,dt.datetime.fromtimestamp(control["until"],dt.timezone.utc))
    other=sum(k not in targets for k in baseline["targets"])
    capacity=min(limit,2,max(0,capacity-other-2))
    p.update(targets=targets[:capacity],deferred=targets[capacity:],held=held)
    for k in p["deferred"]:p["held"][k]=reason if reason!="available" else "shared_capacity_reserved"
    for k in p["targets"]:
        row=p["records"].setdefault(k,migrate({k[0]:[k[1]]})[k])
        if "daily_fallback" not in row["evidence"]:row["evidence"].append("daily_fallback")
    return p,dict(expected),completed

def dispatch_allowed(root,now,key):
    return key in due(root,local(now),set(),{},None)[0]

def enabled(root,now):
    rows=meetings(root,now)
    if not rows:return False
    root=Path(root)
    games=read(root/"resultados/selae-interfaz.json",{}).get("games",{})
    archive=read(root/"resultados/hipica-complementaria.json",{})
    return any(not (all(r["fecha"] in games.get(g,{}) for g in GAMES) and
                    set(archive.get(r["fecha"],{}).get("final",{}))=={"1","2","3","4","5"}) for r in rows)
