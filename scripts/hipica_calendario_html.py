"""Read public calendar data without evaluating JavaScript or assigning SELAE races."""
import datetime as dt
import re
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,parse_qs
from actualizar_evidencia_hipica import Tables,norm
FBT="https://federaciobaleardetrot.com"
JCE="https://jockey-club.es"
class Markup(HTMLParser):
    def __init__(self,html,url):
        super().__init__(convert_charrefs=True)
        self.url=url;self.scripts=[];self.inline=[];self.attributes=[];self.current=None
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="script":
            src=a.get("src")
            if src:
                u=urlsplit(urljoin(self.url,src))
                if u.scheme=="https" and u.netloc==urlsplit(self.url).netloc:
                    self.scripts.append(u.path)
            self.current=[]
        if tag in ("div","section","form","input","button"):
            picked={k:v for k,v in a.items() if v and k in ("id","class","action","data-url","data-source","data-event-source") and re.search(r"calend|event|jornada|program|carrera|fullcalendar",v,re.I)}
            if picked:self.attributes.append(picked)
    def handle_data(self,data):
        if self.current is not None:self.current.append(data)
    def handle_endtag(self,tag):
        if tag=="script" and self.current is not None:
            self.inline.append("".join(self.current));self.current=None


VENUES={"son pardo":1,"manacor":2}
# Parse a restricted data-literal grammar; never evaluate JavaScript.
TOKEN=re.compile(r"""\s*(?:(?P<string>'(?:\\.|[^'\\\r\n])*'|"(?:\\.|[^"\\\r\n])*")|(?P<key>[A-Za-z_$][\w$]*)|(?P<number>-?\d+(?:\.\d+)?)|(?P<punct>[{}\[\]:,]))""")
class Literal:
    def __init__(self,source,pos):
        self.source=source;self.pos=pos
    def peek(self):
        m=TOKEN.match(self.source,self.pos)
        if not m:raise ValueError("unsupported event literal token")
        return m
    def take(self):
        m=self.peek();self.pos=m.end();return m.lastgroup,m[m.lastgroup]
    def require(self,value):
        if self.take()!=("punct",value):raise ValueError("invalid event literal punctuation")
    @staticmethod
    def string(token):
        # Decode only string escapes, not expressions or executable code.
        return re.sub(r"""\\(['"\\\/nrt])""",lambda m:{"n":"\n","r":"\r","t":"\t"}.get(m[1],m[1]),token[1:-1])
    def value(self,depth=0):
        if depth>8:raise ValueError("event literal nesting too deep")
        kind,v=self.take()
        if kind=="string":return self.string(v)
        if kind=="number":return float(v) if "." in v else int(v)
        if kind=="key" and v in ("true","false","null"):return {"true":True,"false":False,"null":None}[v]
        if kind!="punct" or v not in ("{","["):raise ValueError("unsupported event literal value")
        obj=v=="{";end="}" if obj else "]";out={} if obj else []
        while True:
            # peek's full match includes whitespace; compare the punctuation.
            m=self.peek()
            if m.lastgroup=="punct" and m["punct"]==end:break
            if len(out)>2000:raise ValueError("event array too large")
            if obj:
                k,key=self.take()
                if k not in ("key","string"):raise ValueError("invalid event key")
                if k=="string":key=self.string(key)
                if key in out:raise ValueError("duplicate event key")
                self.require(":");out[key]=self.value(depth+1)
            else:out.append(self.value(depth+1))
            m=self.peek()
            if m.lastgroup=="punct" and m["punct"]==end:break
            self.require(",")
        self.require(end)
        return out

def fbt_catalog(html,year):
    """Return all linked meetings plus explicitly unresolved calendar markers.
    The latter never become fetchable URLs or certified assignments.
    """
    if type(year) is not int or not 2000<=year<=2100:raise ValueError("invalid year")
    doc=Tables(html)
    if not any("calendario" in norm(h) and "eventos carreras" in norm(h) for h in doc.headings):
        raise ValueError("calendar heading missing")
    scripts=Markup(html,FBT+"/calendarioCarreras.php").inline
    by_id={};arrays=0;unresolved=[]
    for script in scripts:
        if "FullCalendar.Calendar" not in script:continue
        parsed_ids=set()
        for start in re.finditer(r"\bevents\s*:\s*(?=\[)",script):
            arrays+=1
            rows=Literal(script,start.end()).value()
            if not isinstance(rows,list):raise ValueError("event array missing")
            for raw in rows:
                if not isinstance(raw,dict):raise ValueError("event object missing")
                if not isinstance(raw.get("title"),str) or not raw["title"].strip() or not isinstance(raw.get("start"),str):
                    raise ValueError("event title or start missing")
                day=dt.date.fromisoformat(raw["start"])
                if day.year!=year:raise ValueError("wrong calendar year")
                ext=raw.get("extendedProps",{})
                if not isinstance(ext,dict):raise ValueError("invalid extended properties")
                desc=ext.get("description","")
                if not isinstance(desc,str):raise ValueError("invalid event description")
                row={"date":day.isoformat(),"venue":raw["title"],"venue_id":VENUES.get(norm(raw["title"])),
                     "description":desc}
                url=raw.get("url")
                if url is not None and not isinstance(url,str):raise ValueError("invalid event URL type")
                if url:
                    parsed_ids.update(map(int,re.findall(r"jornada\.php\?idPrograma=(\d+)",url)))
                m=re.fullmatch(r"jornada\.php\?idPrograma=([1-9]\d{0,8})",url or "")
                if not m:
                    # Non-meeting links and future placeholders are visible as
                    # unresolved, not trusted, followed, or silently discarded.
                    unresolved.append(dict(row,status="unresolved",reason="no_meeting_link" if not url else "unsupported_link",source_value=(url or "")[:160]))
                    continue
                ident=int(m[1])
                row.update(meeting_id=ident,status="candidate_only")
                if ident in by_id and by_id[ident]!=row:raise ValueError("conflicting meeting id")
                by_id[ident]=row
        advertised=set(map(int,re.findall(r"jornada\.php\?idPrograma=(\d+)",script)))
        if advertised!=parsed_ids:
            raise ValueError("unaccounted linked calendar events: "+str(sorted(advertised-parsed_ids)[:8]))
    if not arrays or not (by_id or unresolved):raise ValueError("no calendar event records")
    return {"events":sorted(by_id.values(),key=lambda x:(x["date"],x["meeting_id"])),
            "unresolved":sorted(unresolved,key=lambda x:(x["date"],x["venue"])),"arrays":arrays}

def fbt_events(html,year):
    """Strict compatibility wrapper: reject unsupported links."""
    catalog=fbt_catalog(html,year)
    if not catalog["events"] or any(x["reason"]=="unsupported_link" for x in catalog["unresolved"]):
        raise ValueError("unexpected linked calendar event")
    return catalog["events"]

def resolve_day(catalog,date,venue_id):
    """Never select a meeting if another plausible marker remains unresolved."""
    venue={v:k for k,v in VENUES.items()}.get(venue_id)
    if not venue:raise ValueError("unknown venue")
    dt.date.fromisoformat(date)
    rows=candidates(catalog["events"],date,venue_id)
    pending=[x for x in catalog["unresolved"] if x["date"]==date and
             (x["venue_id"]==venue_id or venue in norm(x["venue"]))]
    if len(rows)!=1 or pending:
        return {"status":"pending","candidates":rows,"unresolved":pending}
    return {"status":"candidate_only","meeting":rows[0]}

def candidates(events,date,venue_id):
    return [x for x in events if x["date"]==date and x["venue_id"]==venue_id]

class MeetingRows(HTMLParser):
    """Bind the race link to its own table row, never by global link order."""
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.rows=[];self.row=None;self.cell=None;self.anchor=None;self.anchor_text=[]
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="tr":
            if self.row is not None:raise ValueError("nested meeting row")
            self.row=[]
        elif tag in ("td","th") and self.row is not None:self.cell={"text":[],"links":[],"anchors":[]}
        elif tag=="a" and self.cell is not None:
            self.anchor=dict(attrs).get("href","");self.anchor_text=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell["text"].append(data)
        if self.anchor is not None:self.anchor_text.append(data)
    def handle_endtag(self,tag):
        if tag=="a":
            if self.cell is not None and self.anchor:
                self.cell["links"].append(self.anchor)
                self.cell["anchors"].append((self.anchor," ".join(" ".join(self.anchor_text).split())))
            self.anchor=None
        elif tag in ("td","th") and self.cell is not None:
            self.cell["text"]=" ".join(" ".join(self.cell["text"]).split())
            self.row.append(self.cell);self.cell=None
        elif tag=="tr" and self.row is not None:
            self.rows.append(self.row);self.row=None

def meeting_races(html,date,venue_id,meeting_id,include_titles=False):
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
        ids=set();titles=set()
        for href,label in row[1]["anchors"]:
            u=urlsplit(urljoin(base,href));q=parse_qs(u.query)
            if u.scheme=="https" and u.netloc=="federaciobaleardetrot.com" and u.path=="/verCarrera.php" and not u.fragment and set(q)=={"idCarrera","idTipo"} and len(q["idCarrera"])==1 and q["idCarrera"][0].isdigit() and q["idTipo"] in (["1"],["3"]):
                ids.add(int(q["idCarrera"][0]))
                if label:titles.add(label)
        if len(ids)!=1 or ordinal in results:raise ValueError("ambiguous race row")
        results[ordinal]={"id":ids.pop(),"time":m[2]}
        if include_titles:
            if len(titles)!=1:raise ValueError("ambiguous race title")
            results[ordinal]["title"]=titles.pop()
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
