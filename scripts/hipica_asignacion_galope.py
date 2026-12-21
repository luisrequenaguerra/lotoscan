"""Independent galope mapping candidate; no HTTP and no publication."""
import datetime as dt
import hashlib
import re
import subprocess
from actualizar_evidencia_hipica import Tables,norm,dorsal,matching_table
from hipica_asignacion_programa import official_program_source,title_key
from hipica_programa_horarios import clean,MONTHS,parse_galope_text,parse_pdf as parse_galope_pdf
from hipica_jce_universal import VENUES

JCE_HEADER=re.compile(r"^\s*(\d+)\s*[.ºª°o]*\s*Carrera\s*\((\d+)\):\s*(.+?)\s+-\s+([\d.]+)\s*m\.",re.I)

def race_title(s):
    # The PDF includes sporting conditions after the race's actual name.
    # Only use the name before a parenthetical suffix; collisions fail closed.
    s=s.strip()
    s=re.sub(r"\s*\(.*$","",s).strip()
    k=title_key(s)
    if not k:raise ValueError("empty race title")
    return k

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
