"""Conservative association of independently identified SELAE program to physical races.
No network, no inference from winners, no publication. Source acquisition is separate.
"""
import datetime as dt
import re
import unicodedata
from urllib.parse import urlsplit,unquote

def title_key(s):
    if not isinstance(s,str) or not s.strip() or len(s)>250:raise ValueError("invalid race title")
    s="".join(c for c in unicodedata.normalize("NFKD",s) if not unicodedata.combining(c)).casefold()
    s=re.sub(r"^(premio|premi)\s+","",s.strip())
    return " ".join(re.sub(r"[^\w\s]"," ",s).split())

def race_key(row):
    t=row.get("time")
    if not isinstance(t,str) or not re.fullmatch(r"\d{2}:\d{2}",t):raise ValueError("invalid race time")
    dt.time.fromisoformat(t)
    return (title_key(row.get("title")),t)

def official_program_source(url,date):
    """Recognize a dated official program URL, not a proof of downloaded content."""
    u=urlsplit(url)
    d=dt.date.fromisoformat(date)
    path=unquote(u.path)
    expected=f"/f/loterias/documentos/Quíntuple Plus/Programas de carreras/Temporada {d.year}/PROGRAMA_DE_CARRERAS_APUESTA_HÍPICA_{d.strftime('%d_%m_%y')}.pdf"
    if u.scheme!="https" or u.netloc!="www.loteriasyapuestas.es" or u.query or u.fragment or path!=expected:
        raise ValueError("unrecognized official program URL")

def bind_program(reference,meeting):
    date=reference["date"]
    dt.date.fromisoformat(date)
    official_program_source(reference["source"],date)
    if reference.get("venue_id") not in (1,2) or reference.get("provider")!="FBT":
        raise ValueError("unsupported route")
    if meeting.get("date")!=date or meeting.get("venue_id")!=reference["venue_id"] or meeting.get("provider")!="FBT":
        raise ValueError("meeting identity mismatch")
    rows=reference["races"]
    physical=meeting["races"]
    if [r.get("ordinal") for r in rows]!=list(range(1,6)):
        raise ValueError("official five race sequence absent")
    if sorted(r.get("ordinal") for r in physical)!=list(range(1,len(physical)+1)):
        raise ValueError("physical race sequence incomplete")
    ids=[r.get("id") for r in physical]
    if any(type(x) is not int or x<1 for x in ids) or len(set(ids))!=len(ids):
        raise ValueError("invalid physical race identifiers")
    physical_keys={}
    for race in physical:
        physical_keys.setdefault(race_key(race),[]).append(race)
    matched=[]
    for row in rows:
        possible=physical_keys.get(race_key(row),[])
        if len(possible)!=1:
            raise ValueError("official race absent or ambiguous")
        matched.append(possible[0])
    ordinals=[r["ordinal"] for r in matched]
    if len(set(ordinals))!=5 or ordinals!=sorted(ordinals):
        raise ValueError("nonunique or reordered association")
    return {"status":"candidate_mapping","publishable":False,"date":date,
            "venue_id":reference["venue_id"],"official_program_source":reference["source"],
            "mapping":{i:{"ordinal":r["ordinal"],"id":r["id"],"time":r["time"]} for i,r in enumerate(matched,1)}}
