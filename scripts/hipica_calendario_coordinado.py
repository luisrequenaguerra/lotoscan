"""Shared horse meeting calendar and coordinated V2 candidate; offline only.

Annual dates are UI hints, not permission to query SELAE. A dated, parsed
official program supplies a common start time; actual publication is still
validated separately per game. Never disables the existing V2 recovery path.
"""
from datetime import date, datetime, time, timedelta
from urllib.parse import urlsplit, unquote
from zoneinfo import ZoneInfo
import re

TZ = ZoneInfo("Europe/Madrid")
GAMES = ("LOTU", "QUPL")
COUNTS = {"madrid":42,"dos_hermanas":12,"san_sebastian":18,
          "trote_balear":6,"sanlucar":1,"pineda":1}
VENUES = {("JCE",1):"madrid",("JCE",2):"dos_hermanas",
          ("JCE",3):"san_sebastian",("JCE",6):"pineda",
          ("JCE",10):"sanlucar",("FBT",1):"trote_balear",("FBT",2):"trote_balear"}
ANNUAL = "https://www.hipodromos.org/wp-content/uploads/2026/12/Calendario-DEFINITIVO-SELAE-2027.pdf"

def local(value):
    if isinstance(value,str): value=datetime.fromisoformat(value)
    if not isinstance(value,datetime) or value.utcoffset() is None:
        raise ValueError("timezone required")
    return value.astimezone(TZ)

def annual_rows(doc):
    from hipica_renovacion_anual import validate_document, official
    rows=validate_document(doc)
    source=doc.get("fuente",{})
    year=doc["temporada"]
    url=source.get("documento","")
    if source.get("tipo")!="calendario_anual_asociacion_hipodromos" or not official(url) or not re.fullmatch(r"/wp-content/uploads/\d{4}/(?:0[1-9]|1[0-2])/calendario-definitivo-selae-"+str(year)+r"\.pdf",unquote(urlsplit(url).path),re.I):
        raise ValueError("unrecognized annual source")
    return rows

def program_schedule(meta,day,venue=None):
    """Validate metadata from the existing program extractor, not arbitrary URLs."""
    d=date.fromisoformat(day)
    u=urlsplit(meta["source"])
    expected=f"/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada {d.year}/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_{d.strftime('%d_%m_%y')}.pdf"
    if (u.scheme,u.netloc,unquote(u.path),u.query,u.fragment)!=("https","www.loteriasyapuestas.es",expected,"",""):
        raise ValueError("invalid official program URL")
    if meta.get("date")!=day or meta.get("parser_version")!=1 or meta.get("publishable") is not False or meta.get("status")!="program_metadata_candidate" or not re.fullmatch(r"[a-f0-9]{64}",meta.get("sha256","")):
        raise ValueError("invalid program identity")
    actual=VENUES.get((meta.get("provider"),meta.get("venue_id")))
    if not actual or venue is not None and actual!=venue:
        raise ValueError("program venue conflict")
    races=meta["races"]
    if [r.get("ordinal") for r in races]!=list(range(1,6)):
        raise ValueError("five official races required")
    starts=[]
    for r in races:
        t=r["time"]
        if not re.fullmatch(r"\d{2}:\d{2}",t):raise ValueError("invalid race time")
        starts.append(datetime.combine(d,time.fromisoformat(t),TZ))
    if starts!=sorted(set(starts)):raise ValueError("unordered race times")
    # Shared 60-minute margin after the fifth scheduled start.
    # This is a conservative candidate, not an actual finish/publication timestamp.
    first=starts[-1]+timedelta(minutes=60)
    return {"date":day,"venue":actual,"fourth":starts[3].isoformat(),"fifth":starts[4].isoformat(),
            "first_check":first.isoformat(),"source":meta["source"],"sha256":meta["sha256"]}

def picker_rows(doc,confirmed):
    """Two provisional hints per meeting, never replace official confirmations."""
    rows=[]
    for r in annual_rows(doc):
        for g in GAMES:
            k=(g,r["fecha"])
            if k in confirmed:continue
            rows.append({"game_id":g,"inicio":k[1],"fin":k[1],"estado":"por_confirmar",
                         "fuente":"calendario_anual_hipica","sede":r["sede"],
                         "apto_para_restringir_sondeo":False})
    return rows

def slots(schedule):
    first=local(schedule["first_check"])
    day=date.fromisoformat(schedule["date"])
    # Avoid repeated early polling; later checks allow delayed Lototurf scrutiny.
    times={first+timedelta(minutes=m) for m in (0,30,90,180)}
    for hour,minute in ((20,0),(22,30)):
        at=datetime.combine(day,time(hour,minute),TZ)
        if at>=first:times.add(at)
    for offset in (1,2):
        for hour in (8,14,20) if offset==1 else (8,):
            at=datetime.combine(day+timedelta(days=offset),time(hour),TZ)
            if at>=first:times.add(at)
    # Reviewed venue-only fallback adds at most two early opportunities, one
    # hour apart, without replacing the standard schedule or Lototurf draw.
    if schedule.get("venue_early_check"):
        early=local(schedule["venue_early_check"])
        if early.date()!=day or early>=first:raise ValueError("invalid venue early check")
        times.add(early)
        retry=early+timedelta(hours=1)
        if retry<first:times.add(retry)
    return sorted(times)

def propose(schedule,now,completed,attempts,capacity,blocked_until=None):
    """Candidate intents for shared V2; caller supplies actual remaining budget.

    Separate completion and cooldown per game. Missed slots coalesce, never burst.
    No provider requests, no reservations, no changes to existing fallback.
    """
    now=local(now)
    if type(capacity) is not int or not 0<=capacity<=9:raise ValueError("invalid capacity")
    day=schedule["date"]
    due=[]
    held={}
    available=[s for s in slots(schedule) if s<=now]
    for g in GAMES:
        k=(g,day)
        last=local(attempts[k]) if attempts.get(k) else None
        if k in completed:held[g]="published_complete"
        elif blocked_until is not None and now<local(blocked_until):held[g]="circuit_open"
        elif not available:held[g]="before_first_check"
        elif now>slots(schedule)[-1]+timedelta(hours=12):held[g]="outside_pilot_recovery"
        elif last and now-last<timedelta(minutes=30):held[g]="cooldown"
        elif last and not any(s>last for s in available):held[g]="next_slot"
        else:due.append(k)
    # Never reserve two requests when only one can safely be made.
    # Prefer the least recently attempted, then deterministic game order.
    due.sort(key=lambda k:(local(attempts[k]).timestamp() if attempts.get(k) else float("-inf"),k[0]))
    return {"targets":due[:capacity],"deferred":due[capacity:],"held":held,
            "mode":"shadow_only","real_http":0,"dispatch":False}
