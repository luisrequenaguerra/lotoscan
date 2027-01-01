"""Official SELAE program metadata. Reuses proven field-pilot parsers.
Only scheduling metadata, no result publication or dependency on JCE/FBT HTML.
"""
import datetime as dt
import hashlib
import re
import subprocess
import unicodedata
from urllib.parse import urlsplit,unquote

def title_key(s):
    if not isinstance(s,str) or not s.strip() or len(s)>250:raise ValueError("invalid race title")
    s="".join(c for c in unicodedata.normalize("NFKD",s) if not unicodedata.combining(c)).casefold()
    s=re.sub(r"^(premio|premi)\s+","",s.strip())
    return " ".join(re.sub(r"[^\w\s]"," ",s).split())


def official_program_source(url,date):
    """Recognize a dated official program URL, not a proof of downloaded content."""
    u=urlsplit(url)
    d=dt.date.fromisoformat(date)
    path=unquote(u.path)
    folder=f"/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada {d.year}/"
    # Both naming conventions were observed on SELAE itself. The 2027 index
    # advertised PROGRAMA_DE_CARRERAS__APUESTA_HÍPICA_3_1_27.pdf.
    # Only the separator and leading zeroes may vary; all date parts are exact.
    day={str(d.day),f"{d.day:02d}"}
    month={str(d.month),f"{d.month:02d}"}
    expected={folder+f"PROGRAMA_DE_CARRERAS{sep}APUESTA_HÍPICA_{dd}_{mm}_{d.year%100:02d}.pdf"
              for sep in ("_","__") for dd in day for mm in month}
    if u.scheme!="https" or u.netloc!="www.loteriasyapuestas.es" or u.query or u.fragment or path not in expected:
        raise ValueError("unrecognized official program URL")


MONTHS="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
TROTE_VENUES={"son pardo":1,"manacor":2}
TROTE_HEADER=re.compile(r"^\s*([1-5])\s*[.ºª°o]*\s*CARRERA\s+(.+?)\s+A\s+l[ae]s\s+(\d{1,2}:\d{2})\s*(?:h\.?)?\s*$",re.I)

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
    venues=[i for name,i in TROTE_VENUES.items() if re.search(r"\bhipodromo de "+name+r"\b",head)]
    if len(venues)!=1:raise ValueError("unsupported or ambiguous program venue")
    if "subdireccion de comunicacion" not in clean(text):
        raise ValueError("official program footer missing")
    races=[]
    for line in lines:
        # Match actual header only, not references inside form/history rows.
        m=TROTE_HEADER.fullmatch(line)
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


PDF_VENUES={"gran hipodromo de andalucia":2,"hipodromo de pineda":6,"hipodromo de la zarzuela":1,
            "hipodromo de san sebastian":3,"hipodromo de lasarte":3,
            "hipodromo de sanlucar de barrameda":10}
GALOPE_HEADER=re.compile(r"^\s*([1-5])\s*[.ºª°o]*\s*CARRERA\s*(.*?)\s*$",re.I)
DETAIL=re.compile(r"\bDistancia:\s*([\d.]+)\s*metros?\.?\s+Hora:\s*(\d{1,2}:\d{2})\s*h\.?",re.I)

def parse_galope_text(text,date,source):
    official_program_source(source,date)
    d=dt.date.fromisoformat(date)
    if not isinstance(text,str) or not text.strip() or len(text)>200000:raise ValueError("invalid program text")
    lines=text.splitlines()
    head=clean(" ".join(lines[:16]))
    stamp=f"{d.day} de {MONTHS[d.month-1]} de {d.year}"
    if "programa de carreras" not in head or not re.search(r"\b0?"+re.escape(stamp)+r"\b",head):raise ValueError("program identity missing")
    venues={i for name,i in PDF_VENUES.items() if re.search(r"\b"+re.escape(name)+r"\b",head)}
    if len(venues)!=1:raise ValueError("program venue absent or ambiguous")
    if "subdireccion de comunicacion" not in clean(text):raise ValueError("program footer missing")
    headers=[(i,GALOPE_HEADER.fullmatch(line)) for i,line in enumerate(lines) if GALOPE_HEADER.fullmatch(line)]
    if [int(m[1]) for _,m in headers]!=list(range(1,6)):
        raise ValueError("five ordered headers absent; candidates="+repr([lines[i].strip()[:180] for i,_ in headers]))
    races=[]
    for i,m in headers:
        # The details may be on the header itself or on one of the next lines.
        block=" ".join([m[2]]+[line.strip() for line in lines[i+1:i+4]])
        detail=DETAIL.search(block)
        if not detail:raise ValueError("race distance/time absent: "+str(m[1]))
        title=re.split(r"\s+\d[\d.,]*\s*€",block,maxsplit=1)[0].strip()
        if not title or "distancia:" in title.casefold():raise ValueError("race title ambiguous")
        t=dt.time.fromisoformat(detail[2].zfill(5)).strftime("%H:%M")
        distance=int(detail[1].replace(".",""))
        if not 400<=distance<=6000:raise ValueError("invalid distance")
        races.append({"ordinal":int(m[1]),"title":title,"distance":distance,"time":t})
    if [r["time"] for r in races]!=sorted({r["time"] for r in races}):raise ValueError("invalid chronological schedule")
    return {"date":date,"source":source,"provider":"JCE","venue_id":venues.pop(),"races":races,"status":"program_metadata_candidate","publishable":False}


def parse_pdf(raw,date,source):
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>8_000_000:
        raise ValueError("invalid or oversized PDF")
    official_program_source(source,date)
    try:
        p=subprocess.run(["pdftotext","-layout","-","-"],input=raw,capture_output=True,timeout=20,check=False)
    except subprocess.TimeoutExpired as exc:
        raise ValueError("PDF text extraction timed out") from exc
    if p.returncode:raise ValueError("PDF text extraction failed")
    text=p.stdout.decode("utf-8",errors="strict")
    # Some official documents contain only the press footer as text; the
    # programme itself is rasterized. Never infer race data from that footer.
    normalized=clean(text)
    if len(normalized)<500 and "programa de carreras" not in normalized and "subdireccion de comunicacion" in normalized:
        raise ValueError("PDF contains press footer only; race programme has no extractable text")
    result=parse_text(text,date,source)
    result.update(sha256=hashlib.sha256(raw).hexdigest(),parser_version=1)
    return result

def parse_text(text,date,source):
    # Both original parsers validate the exact date, venue, footer and five
    # chronological races. Accept exactly one recognized format.
    candidates=[];errors=[]
    for parser in (parse_program_text,parse_galope_text):
        try:candidates.append(parser(text,date,source))
        except ValueError as exc:errors.append(parser.__name__+": "+str(exc)[:300])
    if len(candidates)!=1:raise ValueError("unknown or ambiguous official program format; "+"; ".join(errors))
    return candidates[0]
