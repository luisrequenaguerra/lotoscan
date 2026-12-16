"""Minimal official-program fallback for FBT. Extract once, reuse structured metadata.
No network in this module, no OCR, no result publication.
"""
import datetime as dt
import hashlib
import re
import subprocess
import unicodedata
from hipica_asignacion_programa import official_program_source,title_key

MONTHS="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
VENUES={"son pardo":1,"manacor":2}
HEADER=re.compile(r"^\s*([1-5])\s*[.ºª°o]*\s*CARRERA\s+(.+?)\s+A\s+l[ae]s\s+(\d{1,2}:\d{2})\s*(?:h\.?)?\s*$",re.I)

def clean(text):
    return " ".join("".join(c for c in unicodedata.normalize("NFKD",text) if not unicodedata.combining(c)).casefold().split())

def parse_program_text(text,date,source):
    official_program_source(source,date)
    d=dt.date.fromisoformat(date)
    if not isinstance(text,str) or not text.strip() or len(text)>200000:raise ValueError("invalid PDF text")
    lines=text.splitlines()
    head=clean(" ".join(lines[:16]))
    stamp=f"{d.day} de {MONTHS[d.month-1]} de {d.year}"
    if "programa de carreras" not in head or not re.search(r"\b0?"+re.escape(stamp)+r"\b",head):
        raise ValueError("missing official program date or title")
    venues=[i for name,i in VENUES.items() if re.search(r"\bhipodromo de "+name+r"\b",head)]
    if len(venues)!=1:raise ValueError("unsupported or ambiguous program venue")
    if "subdireccion de comunicacion" not in clean(text):
        raise ValueError("official program footer missing")
    races=[]
    for line in lines:
        # Match actual header only, not references inside form/history rows.
        m=HEADER.fullmatch(line)
        if not m:continue
        ordinal=int(m[1]);title=" ".join(m[2].split()).strip(" -—")
        if not title_key(title):raise ValueError("empty race title")
        t=dt.time.fromisoformat(m[3].zfill(5)).strftime("%H:%M")
        races.append({"ordinal":ordinal,"title":title,"time":t})
    if [r["ordinal"] for r in races]!=list(range(1,6)):
        raise ValueError("five ordered program headers not found; detected="+str([r["ordinal"] for r in races])+"; race header lines="+repr([line.strip()[:250] for line in lines if re.search(r"^\s*[1-5]\s*[.ºª°o]*\s*CARRERA\b",line,re.I)][:10]))
    if [r["time"] for r in races]!=sorted({r["time"] for r in races}):
        raise ValueError("nonunique or unordered program hours")
    return {"date":date,"source":source,"provider":"FBT","venue_id":venues[0],
            "races":races,"status":"program_metadata_candidate","publishable":False}

def parse_pdf(raw,date,source):
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>8_000_000:
        raise ValueError("invalid or oversized PDF")
    official_program_source(source,date)
    p=subprocess.run(["pdftotext","-layout","-","-"],input=raw,capture_output=True,timeout=20,check=False)
    if p.returncode:raise ValueError("PDF text extraction failed")
    text=p.stdout.decode("utf-8",errors="strict")
    result=parse_program_text(text,date,source)
    result["sha256"]=hashlib.sha256(raw).hexdigest()
    result["parser_version"]=1
    return result

def cached_metadata(cache,date,source,sha256):
    """Reuse only an exact version of previously extracted metadata."""
    official_program_source(source,date)
    if not re.fullmatch(r"[a-f0-9]{64}",sha256):raise ValueError("invalid source digest")
    row=cache.get(date)
    if not isinstance(row,dict):return None
    if row.get("date")!=date or row.get("source")!=source or row.get("sha256")!=sha256 or row.get("parser_version")!=1:
        return None
    if row.get("status")!="program_metadata_candidate" or row.get("publishable") is not False:
        return None
    return row
