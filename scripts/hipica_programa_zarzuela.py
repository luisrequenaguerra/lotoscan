"""Dated La Zarzuela schedule, strictly for early polling hints.

Never certifies the SELAE race assignment, a draw, or a prize.
"""
import datetime as dt
import hashlib
import re
from hipica_zarzuela_html import meeting
def source_url(day):
    d=dt.date.fromisoformat(day)
    return "https://www.hipodromodelazarzuela.es/carreras/jornada/"+d.strftime("%Y%m%d")

def parse_schedule(raw,day,source,checked):
    if source!=source_url(day) or not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:
        raise ValueError("invalid venue source")
    rows=meeting(raw.decode("utf-8"),day)
    if sorted(rows)!=list(range(1,6)):
        raise ValueError("five ordered venue races required")
    times=[rows[n]["time"] for n in range(1,6)]
    meta={"date":day,"source":source,"checked":checked,"times":times,
          "sha256":hashlib.sha256(raw).hexdigest(),"status":"venue_schedule_only"}
    validate_schedule(meta,day,dt.date.fromisoformat(checked))
    return meta

def validate_schedule(meta,day,today):
    d=dt.date.fromisoformat(day)
    if meta["date"]!=day or meta["source"]!=source_url(day) or meta["status"]!="venue_schedule_only" or not re.fullmatch(r"[a-f0-9]{64}",meta["sha256"]):
        raise ValueError("invalid venue schedule identity")
    checked=dt.date.fromisoformat(meta["checked"])
    if checked>today or not 0<=(d-checked).days<=7:
        raise ValueError("stale or future venue observation")
    times=meta["times"]
    if len(times)!=5 or any(not re.fullmatch(r"\d{2}:\d{2}",t) for t in times):
        raise ValueError("invalid venue times")
    times=[dt.time.fromisoformat(t) for t in times]
    if times!=sorted(set(times)):raise ValueError("unordered venue times")
    return times
