"""Dated La Zarzuela schedule, strictly for early polling hints.

Never certifies the SELAE race assignment, a draw, or a prize.
"""
import datetime as dt
import hashlib
import re
from actualizar_evidencia_hipica import Tables,norm
from hipica_programa_horarios import MONTHS

WEEKDAYS=("lunes","martes","miércoles","jueves","viernes","sábado","domingo")
def source_url(day):
    d=dt.date.fromisoformat(day)
    return "https://www.hipodromodelazarzuela.es/carreras/jornada/"+d.strftime("%Y%m%d")

def parse_schedule(raw,day,source,checked):
    if source!=source_url(day) or not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:
        raise ValueError("invalid venue source")
    d=dt.date.fromisoformat(day)
    heading=f"{WEEKDAYS[d.weekday()]}, {d.day} de {MONTHS[d.month-1]} de {d.year}"
    doc=Tables(raw.decode("utf-8"))
    if norm(heading) not in [norm(h) for h in doc.headings]:
        raise ValueError("venue meeting date absent")
    candidates=[]
    for _,rows in doc.tables:
        if not rows:continue
        header=[norm(x) for x in rows[0]]
        if header.count("hora")!=1 or header.count("carrera")!=1 or header[0]!="premio":continue
        candidates.append((rows,header.index("hora"),header.index("carrera")))
    if len(candidates)!=1:raise ValueError("venue schedule table absent or ambiguous")
    rows,h,n=candidates[0]
    times=[]
    for i,row in enumerate(rows[1:],1):
        if len(row)<=max(h,n) or not norm(row[0]).startswith("premio"):
            raise ValueError("invalid venue race row")
        if not re.fullmatch(r"(?:carrera:\s*)?"+str(i),norm(row[n])):
            raise ValueError("unexpected venue race ordinal")
        m=re.fullmatch(r"(?:hora:\s*)?(\d{2}:\d{2})",norm(row[h]))
        if not m:raise ValueError("invalid venue race time")
        times.append(m[1])
    if len(times)!=5:raise ValueError("five ordered venue races required")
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
