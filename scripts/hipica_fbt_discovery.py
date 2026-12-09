"""Discover FBT meeting and race identifiers from official navigation.

No scanning sequential identifiers. A race result must independently validate
its date, venue and ordinal before use. The result view type (3) is the
documented/observed counterpart of the participant view (1).
"""
import datetime as dt
import re
from urllib.parse import urlsplit, urljoin, parse_qs
from actualizar_evidencia_hipica import JornadaLinks, Tables
from hipica_discovery import normalized
from hipica_fbt_audit import VENUES

BASE="https://federaciobaleardetrot.com/"
HOST="federaciobaleardetrot.com"

def source(href, base, path):
    u=urlsplit(urljoin(base,href))
    if u.scheme!="https" or u.netloc not in (HOST,"www."+HOST) or u.path!=path or u.fragment:
        return None
    return parse_qs(u.query)

def meeting_identity(html,date,venue):
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    if venue not in VENUES:raise ValueError("unknown venue")
    words=normalized(" ".join(Tables(html).words))
    if not any(re.search(r"lista carreras jornada\s*\(\s*"+re.escape(stamp)+r"\s*\)\s*==\s*"+re.escape(label)+r"\s*==",words) for label in VENUES[venue]):
        raise ValueError("wrong race meeting")

def discover_from_race(html,date,venue,current_url):
    meeting_identity(html,date,venue)
    params=source(current_url,BASE,"/verCarrera.php")
    if not params or set(params)!={"idCarrera","idTipo"} or len(params["idCarrera"])!=1 or not re.fullmatch(r"[1-9]\d{0,8}",params["idCarrera"][0]) or params["idTipo"] not in (["1"],["3"]):
        raise ValueError("invalid current race")
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    meetings=set()
    races={}
    def add(ordinal,rid):
        if ordinal in races and races[ordinal]!=rid:raise ValueError("ambiguous race ordinal")
        races[ordinal]=rid
    current={int(m[1]) for h in Tables(html).headings if (m:=re.match(r"^(\d+)\s*-\s+",h))}
    if len(current)!=1:raise ValueError("current race ordinal absent")
    add(current.pop(),params["idCarrera"][0])
    for href,label in JornadaLinks(html).links:
        p=source(href,current_url,"/jornada.php")
        if p and set(p)=={"idPrograma"} and len(p["idPrograma"])==1 and re.fullmatch(r"[1-9]\d{0,8}",p["idPrograma"][0]) and normalized(label)==stamp:
            meetings.add(p["idPrograma"][0])
        p=source(href,current_url,"/verCarrera.php")
        m=re.fullmatch(r"(\d{1,2})\s+.+?\s+\d{1,2}:\d{2}\s+h\.?",normalized(label))
        if p and m and set(p)=={"idCarrera","idTipo"} and len(p["idCarrera"])==1 and re.fullmatch(r"[1-9]\d{0,8}",p["idCarrera"][0]) and p["idTipo"] in (["1"],["3"]):
            add(int(m[1]),p["idCarrera"][0])
    if len(meetings)!=1 or not 1<=len(races)<=30 or set(races)!=set(range(1,len(races)+1)) or len(set(races.values()))!=len(races):
        raise ValueError("incomplete or ambiguous race navigation")
    return {"meeting_id":meetings.pop(),"races":{i:BASE+"verCarrera.php?idCarrera="+races[i]+"&idTipo=3" for i in sorted(races)}}
