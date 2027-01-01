"""Federació Balear de Trot: unique dated meeting, timing hints only.

The annual SELAE calendar groups Son Pardo and Manacor as trote_balear.
Do not infer which physical races are wagered on. The last physical race
is a conservative bound; ambiguous or unpublished meetings stay pending.
"""
import datetime as dt
import hashlib
import re
from hipica_calendario_html import FBT,fbt_catalog,resolve_day,meeting_races

def calendar_url(day):
    return FBT+"/calendarioCarreras.php?anyo="+str(dt.date.fromisoformat(day).year)

def meeting_url(mid):
    if type(mid) is not int or not 1<=mid<=999999999:raise ValueError("invalid FBT meeting id")
    return FBT+"/jornada.php?idPrograma="+str(mid)

def decode(raw):
    if not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:raise ValueError("invalid FBT HTML")
    return raw.decode("utf-8")

def discover(raw,day,source):
    if source!=calendar_url(day):raise ValueError("invalid FBT calendar source")
    catalog=fbt_catalog(decode(raw),int(day[:4]))
    rows=[]
    for venue in (1,2):
        found=resolve_day(catalog,day,venue)
        if found["status"]=="candidate_only":rows.append(found["meeting"])
        elif found["candidates"] or found["unresolved"]:raise ValueError("FBT meeting ambiguous or unresolved")
    # Other calendar markers can be races at non-SELAE venues or bulletin
    # entries. Never select between two plausible Son Pardo/Manacor meetings.
    if len(rows)!=1:raise ValueError("FBT dated meeting unavailable or ambiguous")
    row=rows[0]
    return {"venue_id":row["venue_id"],"meeting_id":row["meeting_id"],"source":meeting_url(row["meeting_id"])}

def validate_schedule(meta,day,today):
    d=dt.date.fromisoformat(day)
    if (meta["date"],meta["venue"],meta["status"],meta["coverage"],meta["calendar_source"])!=(day,"trote_balear","venue_schedule_only","physical_meeting",calendar_url(day)):
        raise ValueError("invalid FBT schedule identity")
    if type(meta["venue_id"]) is not int or meta["venue_id"] not in (1,2) or meta["source"]!=meeting_url(meta["meeting_id"]) or any(not re.fullmatch(r"[a-f0-9]{64}",meta[k]) for k in ("sha256","calendar_sha256")):
        raise ValueError("invalid FBT provenance")
    checked=dt.date.fromisoformat(meta["checked"])
    if checked>today or not 0<=(d-checked).days<=5:raise ValueError("stale FBT schedule")
    times=meta["times"]
    if not 5<=len(times)<=24 or any(not re.fullmatch(r"\d{2}:\d{2}",t) for t in times):
        raise ValueError("invalid physical race times")
    hours=[dt.time.fromisoformat(t) for t in times]
    if hours!=sorted(set(hours)):raise ValueError("unordered physical race times")
    return hours

def parse_schedule(raw,day,source,calendar_raw,checked):
    selected=discover(calendar_raw,day,calendar_url(day))
    if source!=selected["source"]:raise ValueError("FBT meeting not uniquely advertised")
    rows=meeting_races(decode(raw),day,selected["venue_id"],selected["meeting_id"])
    meta={"date":day,"venue":"trote_balear","venue_id":selected["venue_id"],
          "meeting_id":selected["meeting_id"],"source":source,"calendar_source":calendar_url(day),
          "checked":checked,"times":[rows[i]["time"] for i in sorted(rows)],
          "sha256":hashlib.sha256(raw).hexdigest(),"calendar_sha256":hashlib.sha256(calendar_raw).hexdigest(),
          "status":"venue_schedule_only","coverage":"physical_meeting"}
    validate_schedule(meta,day,dt.date.fromisoformat(checked))
    return meta
