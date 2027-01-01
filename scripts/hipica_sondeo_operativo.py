"""Permanent horse lane: independent schedules, shared V2 transport and ledger."""
import datetime as dt
from hipica_calendario_coordinado import local,program_schedule,propose,GAMES
from hipica_calendario_operativo import meetings,metadata,read,CONFIG,CACHE
from hipica_programa_zarzuela import validate_schedule
from hipica_programa_san_sebastian import validate_schedule as validate_ss_schedule
from hipica_programa_fbt import validate_schedule as validate_fbt_schedule
from hipica_programa_andalucia import source_config as andalucia_config,validate_schedule as validate_andalucia_schedule
from hipica_programa_gha import configured_event,validate_schedule as validate_gha_schedule
from pathlib import Path
from hipica_horario_sorteo import lototurf_first_check
from planificador_lnac_respaldo import budget_capacity
from planificador_sondeo_v2 import migrate

def venue_early_check(root,row,now):
    """Reviewed venue timing only; never evidence of prizes or a new meeting.
    Up to two bounded early checks, not an independent provider poller.
    """
    day=row["fecha"]
    cfg=read(Path(root)/CONFIG,{}).get(day,{})
    # Prefer the dated venue observation over the manually reviewed seasonal notice.
    if row["sede"]=="madrid":
        candidate=read(Path(root)/CACHE,{}).get(day,{}).get("venue_schedule")
        if candidate:
            try:
                times=validate_schedule(candidate,day,local(now).date())
                d=dt.date.fromisoformat(day)
                early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
                if early.date()==d and dt.time(12)<=early.time()<dt.time(20):return early.isoformat()
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                pass
    if row["sede"]=="dos_hermanas":
        candidate=read(Path(root)/CACHE,{}).get(day,{}).get("venue_schedule")
        event=configured_event(cfg)
        if candidate and event:
            try:
                times=validate_gha_schedule(candidate,day,local(now).date(),event)
                d=dt.date.fromisoformat(day)
                early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
                if early.date()==d and dt.time(12)<=early.time()<dt.time(20):return early.isoformat()
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                pass
    if row["sede"]=="san_sebastian":
        candidate=read(Path(root)/CACHE,{}).get(day,{}).get("venue_schedule")
        if candidate:
            try:
                times=validate_ss_schedule(candidate,day,local(now).date())
                d=dt.date.fromisoformat(day)
                early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
                if early.date()==d and dt.time(12)<=early.time()<dt.time(20):return early.isoformat()
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                pass
    if row["sede"]=="trote_balear":
        candidate=read(Path(root)/CACHE,{}).get(day,{}).get("venue_schedule")
        if candidate:
            try:
                times=validate_fbt_schedule(candidate,day,local(now).date())
                d=dt.date.fromisoformat(day)
                early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
                if early.date()==d and dt.time(12)<=early.time()<dt.time(20):return early.isoformat()
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                pass
    if row["sede"] in ("pineda","sanlucar"):
        candidate=read(Path(root)/CACHE,{}).get(day,{}).get("venue_schedule")
        config=andalucia_config(day,row["sede"],cfg)
        if candidate and config:
            try:
                times=validate_andalucia_schedule(candidate,day,local(now).date(),row["sede"],config)
                d=dt.date.fromisoformat(day)
                early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
                if early.date()==d and dt.time(12)<=early.time()<dt.time(20):return early.isoformat()
            except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
                pass
    hint=cfg.get("venue_schedule")
    if hint is None:return None
    try:
        if row["sede"]!="madrid" or cfg.get("kind")!="jce" or cfg.get("id")!=1 or cfg.get("venue")!="Hipódromo de La Zarzuela":return None
        if hint["date"]!=day or hint["source"]!="https://www.hipodromodelazarzuela.es/noticias-destacadas/hipodromo-zarzuela-presenta-programas-carreras-family-day-navidad":return None
        d=dt.date.fromisoformat(day);checked=dt.date.fromisoformat(hint["checked"])
        if not dt.date.fromisoformat(hint["published"])<=checked<=local(now).date() or not 0<=(d-checked).days<=7:return None
        times=[dt.time.fromisoformat(x) for x in hint["times"]]
        if len(times)!=5 or times!=sorted(set(times)) or any(t.tzinfo or t.second or t.microsecond for t in times):return None
        early=dt.datetime.combine(d,times[-1],local(now).tzinfo)+dt.timedelta(hours=1)
        if early.date()!=d or not dt.time(12)<=early.time()<dt.time(20):return None
        return early.isoformat()
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        return None

def schedules(root,row,now):
    day=row["fecha"];d=dt.date.fromisoformat(day)
    meta=metadata(root,row,now)
    # Calendar dates authorize a bounded fallback, not an invented official ID.
    q=program_schedule(meta,day,row["sede"]) if meta else {"date":day,"first_check":dt.datetime.combine(d,dt.time(20),local(now).tzinfo).isoformat()}
    l=dict(q,first_check=lototurf_first_check(day).isoformat())
    if not meta:
        early=venue_early_check(root,row,now)
        if early:q["venue_early_check"]=early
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
