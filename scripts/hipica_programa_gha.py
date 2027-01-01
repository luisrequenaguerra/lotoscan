"""Official GHA final-participant PDF, as scheduling evidence only.

The event page is not itself a five-race schedule. Never certify a SELAE
race assignment or results from these observations. No network here.
"""
import datetime as dt
import hashlib
import re
import subprocess
from urllib.parse import urljoin
from evidencia_gha_pdf import Links,event_url,pdf_url,drive_program_link,drive_download_url,parse_program,pdf_text

KIND="PARTICIPANTES-DEFINITIVOS"
HEADER=re.compile(r"^\s*([1-5])\s*[.ºª°o]*\s*CARRERA\s+(.+?)\s*$",re.I)
DETAIL=re.compile(r"\bDistancia:\s*([\d.]+)\s*metros?\.?\s+Hora:\s*(\d{1,2}:\d{2})\s*h\.?",re.I)

def configured_event(cfg):
    if (cfg.get("kind"),cfg.get("id"),cfg.get("venue"))!=("jce",2,"Gran Hipódromo de Andalucía"):
        return None
    url=cfg.get("calendar_source")
    return url if isinstance(url,str) and event_url(url) else None

def discover_program(raw,event,day):
    if not event_url(event) or not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:
        raise ValueError("invalid GHA schedule event")
    doc=Links(raw.decode("utf-8"))
    links={urljoin(event,x) for x in doc.links if pdf_url(urljoin(event,x),day,KIND)}
    for href,label in doc.anchors:
        direct=drive_program_link(urljoin(event,href),day,label)
        if direct:links.add(direct)
    if len(links)!=1:
        raise ValueError("GHA dated definitive programme unavailable or ambiguous")
    return links.pop()

def parse_times(text,day):
    if not isinstance(text,str) or not 0<len(text)<=200_000:
        raise ValueError("invalid GHA programme text")
    # Existing verified participant parser checks the exact date, venue and
    # five distinct participant tables. This is separate from results.
    parse_program(text,day)
    lines=text.splitlines()
    headers=[(i,HEADER.fullmatch(line)) for i,line in enumerate(lines) if HEADER.fullmatch(line)]
    if [int(m[1]) for _,m in headers]!=list(range(1,6)):
        raise ValueError("GHA five ordered race headers required")
    times=[]
    for n,(i,m) in enumerate(headers):
        end=headers[n+1][0] if n+1<len(headers) else len(lines)
        # Exact race header and its short details; not the historical form.
        block=" ".join(lines[i:min(i+4,end)])
        matches=DETAIL.findall(block)
        if len(matches)!=1:raise ValueError("GHA missing or ambiguous race hour: "+m[1])
        distance=int(matches[0][0].replace(".",""))
        if not 400<=distance<=6000:raise ValueError("invalid GHA race distance")
        times.append(dt.time.fromisoformat(matches[0][1].zfill(5)).strftime("%H:%M"))
    if times!=sorted(set(times)):raise ValueError("unordered GHA race times")
    return times

def validate_schedule(meta,day,today,event):
    d=dt.date.fromisoformat(day)
    if (not event_url(event) or meta["date"]!=day or meta["event_source"]!=event
        or meta["status"]!="venue_schedule_only" or meta["venue"]!="dos_hermanas"
        or not (pdf_url(meta["source"],day,KIND) or drive_download_url(meta["source"]))
        or any(not re.fullmatch(r"[a-f0-9]{64}",meta[k]) for k in ("sha256","event_sha256"))):
        raise ValueError("invalid GHA schedule identity")
    checked=dt.date.fromisoformat(meta["checked"])
    if checked>today or not 0<=(d-checked).days<=5:raise ValueError("stale or future GHA schedule")
    times=meta["times"]
    if len(times)!=5 or any(not re.fullmatch(r"\d{2}:\d{2}",t) for t in times):
        raise ValueError("invalid GHA schedule hours")
    hours=[dt.time.fromisoformat(t) for t in times]
    if hours!=sorted(set(hours)):raise ValueError("unordered GHA hours")
    return hours

def parse_schedule(raw,day,source,event,html,checked,extractor=pdf_text):
    if discover_program(html,event,day)!=source:
        raise ValueError("GHA programme not linked from configured event")
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>2_000_000:
        raise ValueError("invalid GHA PDF")
    try:times=parse_times(extractor(raw),day)
    except subprocess.SubprocessError as exc:raise ValueError("GHA PDF extraction failed") from exc
    meta={"date":day,"source":source,"event_source":event,"checked":checked,
          "venue":"dos_hermanas","times":times,"sha256":hashlib.sha256(raw).hexdigest(),
          "event_sha256":hashlib.sha256(html).hexdigest(),"status":"venue_schedule_only"}
    validate_schedule(meta,day,dt.date.fromisoformat(checked),event)
    return meta
