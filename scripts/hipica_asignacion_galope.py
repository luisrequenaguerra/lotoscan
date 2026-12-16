"""Independent galope mapping candidate; no HTTP and no publication."""
import datetime as dt
import hashlib
import re
import subprocess
from actualizar_evidencia_hipica import Tables,norm,dorsal,matching_table
from hipica_asignacion_programa import official_program_source,title_key
from hipica_programa_minimo import clean,MONTHS
from hipica_jce_universal import VENUES

PDF_VENUES={"gran hipodromo de andalucia":2,"hipodromo de pineda":6,"hipodromo de la zarzuela":1,
            "hipodromo de san sebastian":3,"hipodromo de lasarte":3,
            "hipodromo de sanlucar de barrameda":10}
HEADER=re.compile(r"^\s*([1-5])\s*[.ºª°o]*\s*CARRERA\s*(.*?)\s*$",re.I)
DETAIL=re.compile(r"\bDistancia:\s*([\d.]+)\s*metros?\.?\s+Hora:\s*(\d{1,2}:\d{2})\s*h\.?",re.I)
JCE_HEADER=re.compile(r"^\s*(\d+)\s*[.ºª°o]*\s*Carrera\s*\((\d+)\):\s*(.+?)\s+-\s+([\d.]+)\s*m\.",re.I)

def race_title(s):
    # The PDF includes sporting conditions after the race's actual name.
    # Only use the name before a parenthetical suffix; collisions fail closed.
    s=s.strip()
    s=re.sub(r"\s*\(.*$","",s).strip()
    k=title_key(s)
    if not k:raise ValueError("empty race title")
    return k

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
    headers=[(i,HEADER.fullmatch(line)) for i,line in enumerate(lines) if HEADER.fullmatch(line)]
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

def parse_galope_pdf(raw,date,source):
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>8_000_000:raise ValueError("invalid PDF")
    official_program_source(source,date)
    p=subprocess.run(["pdftotext","-layout","-","-"],input=raw,capture_output=True,timeout=20,check=False)
    if p.returncode:raise ValueError("PDF text extraction failed")
    meta=parse_galope_text(p.stdout.decode("utf-8"),date,source)
    meta.update(sha256=hashlib.sha256(raw).hexdigest(),parser_version=1)
    return meta

def jce_program(html,date,venue_id):
    doc=Tables(html)
    if venue_id not in VENUES:raise ValueError("unknown JCE venue")
    heading=VENUES[venue_id]+" "+dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    if norm(heading) not in [norm(h) for h in doc.headings]:raise ValueError("JCE meeting identity absent")
    races={}
    for h,rows in doc.tables:
        if not matching_table(rows,["no","caballo","peso","jockey"]):continue
        m=JCE_HEADER.match(h)
        if not m:raise ValueError("unrecognized JCE race title header")
        n=int(m[1]);ids=[dorsal(r[0]) for r in rows[1:]]
        if n in races or not ids or len(ids)!=len(set(ids)):raise ValueError("invalid JCE race roster")
        races[n]={"ordinal":n,"id":int(m[2]),"title":m[3],"distance":int(m[4].replace(".","")),"roster":sorted(ids)}
    if not races or sorted(races)!=list(range(1,len(races)+1)) or len({r["id"] for r in races.values()})!=len(races):raise ValueError("incomplete or duplicate JCE meeting")
    return races

def bind_galope(reference,physical):
    official_program_source(reference["source"],reference["date"])
    if reference.get("provider")!="JCE" or reference.get("venue_id") not in VENUES:raise ValueError("invalid program provider")
    if [r["ordinal"] for r in reference["races"]]!=list(range(1,6)):raise ValueError("incomplete SELAE sequence")
    mapping={}
    for r in reference["races"]:
        key=(race_title(r["title"]),r["distance"])
        options=[p for p in physical.values() if (race_title(p["title"]),p["distance"])==key]
        if len(options)!=1:raise ValueError("race title/distance absent or ambiguous: "+str(r["ordinal"]))
        mapping[r["ordinal"]]=options[0]["ordinal"]
    if list(mapping.values())!=sorted(set(mapping.values())) or len(mapping)!=5:raise ValueError("invalid race correspondence")
    return mapping
