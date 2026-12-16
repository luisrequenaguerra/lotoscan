"""Read public calendar data without evaluating JavaScript or assigning SELAE races."""
import datetime as dt
import re
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,parse_qs
from actualizar_evidencia_hipica import Tables,norm
from investigar_calendario_hipico_html import Markup,FBT,JCE

VENUES={"son pardo":1,"manacor":2}
# Deliberately limited to the public literal object syntax seen in FBT.
EVENT=re.compile(
    r"""\{\s*title:\s*'(?P<title>[^'\\\r\n]+)'\s*,\s*start:\s*'(?P<date>\d{4}-\d{2}-\d{2})'\s*,\s*color:\s*'[^'\\\r\n]*'\s*,\s*url:\s*'jornada\.php\?idPrograma=(?P<id>[1-9]\d{0,8})'\s*,\s*extendedProps:\s*\{\s*description:\s*'(?P<description>(?:\\.|[^'\\\r\n])*)'\s*\}\s*,?\s*\}""")
def fbt_events(html,year):
    if type(year) is not int or not 2000<=year<=2100:raise ValueError("invalid year")
    doc=Tables(html)
    if not any("calendario" in norm(h) and "eventos carreras" in norm(h) for h in doc.headings):
        raise ValueError("calendar heading missing")
    scripts=Markup(html,FBT+"/calendarioCarreras.php").inline
    by_id={};unsupported=[]
    for script in scripts:
        if "FullCalendar.Calendar" not in script:continue
        for match in EVENT.finditer(script):
            raw=match.groupdict()
            day=dt.date.fromisoformat(raw["date"])
            if day.year!=year:raise ValueError("wrong calendar year")
            ident=int(raw["id"])
            row={"date":day.isoformat(),"venue":raw["title"],"venue_id":VENUES.get(norm(raw["title"])),
                 "meeting_id":ident,"description":raw["description"],"status":"candidate_only"}
            if ident in by_id and by_id[ident]!=row:raise ValueError("conflicting meeting id")
            by_id[ident]=row
        # Count advertised IDs not captured by the grammar, rather than silently
        # trusting a partial parse. Never fetch such links automatically.
        advertised=set(map(int,re.findall(r"jornada\.php\?idPrograma=(\d+)",script)))
        unsupported.extend(advertised-set(by_id))
    if not by_id or unsupported:raise ValueError("empty or incomplete supported calendar event grammar")
    return sorted(by_id.values(),key=lambda x:(x["date"],x["meeting_id"]))

def candidates(events,date,venue_id):
    return [x for x in events if x["date"]==date and x["venue_id"]==venue_id]

class MeetingRows(HTMLParser):
    """Bind the race link to its own table row, never by global link order."""
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None;self.cell=None;self.anchor=None
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="tr":
            if self.row is not None:raise ValueError("nested meeting row")
            self.row=[]
        elif tag in ("td","th") and self.row is not None:self.cell={"text":[],"links":[]}
        elif tag=="a" and self.cell is not None:
            self.anchor=dict(attrs).get("href","")
    def handle_data(self,data):
        if self.cell is not None:self.cell["text"].append(data)
    def handle_endtag(self,tag):
        if tag=="a":
            if self.cell is not None and self.anchor:self.cell["links"].append(self.anchor)
            self.anchor=None
        elif tag in ("td","th") and self.cell is not None:
            self.cell["text"]=" ".join(" ".join(self.cell["text"]).split())
            self.row.append(self.cell);self.cell=None
        elif tag=="tr" and self.row is not None:
            self.rows.append(self.row);self.row=None

def meeting_races(html,date,venue_id,meeting_id):
    venue={v:k for k,v in VENUES.items()}.get(venue_id)
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    doc=Tables(html)
    if not venue or not any("hipòdrom "+venue in norm(h) for h in doc.headings) or stamp not in " ".join(doc.words):
        raise ValueError("meeting date or venue absent")
    if type(meeting_id) is not int or meeting_id<1:raise ValueError("invalid meeting id")
    base=FBT+f"/jornada.php?idPrograma={meeting_id}"
    results={}
    for row in MeetingRows(html).rows:
        if len(row)<2:continue
        m=re.fullmatch(r"([1-9]\d?)\s+(\d{2}:\d{2})\s*h",row[0]["text"])
        if not m:continue
        ordinal=int(m[1]);dt.time.fromisoformat(m[2])
        ids=set()
        for href in row[1]["links"]:
            u=urlsplit(urljoin(base,href));q=parse_qs(u.query)
            if u.scheme=="https" and u.netloc=="federaciobaleardetrot.com" and u.path=="/verCarrera.php" and not u.fragment and set(q)=={"idCarrera","idTipo"} and len(q["idCarrera"])==1 and q["idCarrera"][0].isdigit() and q["idTipo"] in (["1"],["3"]):
                ids.add(int(q["idCarrera"][0]))
        if len(ids)!=1 or ordinal in results:raise ValueError("ambiguous race row")
        results[ordinal]={"id":ids.pop(),"time":m[2]}
    if not results or sorted(results)!=list(range(1,len(results)+1)) or len({r["id"] for r in results.values()})!=len(results):
        raise ValueError("incomplete meeting")
    return results

class JCEIndex(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True);self.links=set();self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag!="a":return
        u=urlsplit(urljoin(JCE+"/resultado-de-carrera/",dict(attrs).get("href","")))
        if u.scheme!="https" or u.netloc!="jockey-club.es" or u.path!="/datos-de-jornada/" or u.fragment:return
        m=re.fullmatch(r"date=(\d{8})&id=([1-9]\d{0,2})",u.query)
        if m:
            date=dt.datetime.strptime(m[1],"%Y%m%d").date().isoformat()
            self.links.add((date,int(m[2]),u.geturl()))

def jce_candidates(html):
    return [{"date":d,"venue_id":v,"url":u,"status":"candidate_only"} for d,v,u in sorted(JCEIndex(html).links)]
