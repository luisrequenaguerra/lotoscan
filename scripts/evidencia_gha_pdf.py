"""Strict official Gran Hipodromo de Andalucia PDF source; no SELAE access."""
import datetime as dt
import hashlib
import re
import subprocess
import unicodedata
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, urlencode, parse_qs
from urllib.request import Request, build_opener, HTTPRedirectHandler

HOST="www.granhipodromodeandalucia.es"
MAX=2_000_000
MONTHS=("enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre")
def flat(s):
    return " ".join(unicodedata.normalize("NFKC",s).split()).casefold()

class Links(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.links=[];self.anchors=[];self.words=[];self.anchor=None
        self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="a":
            href=dict(attrs).get("href")
            if href:
                self.links.append(href)
                self.anchor=[href,[]]
    def handle_data(self,data):
        self.words.append(data)
        if self.anchor is not None:self.anchor[1].append(data)
    def handle_endtag(self,tag):
        if tag=="a" and self.anchor is not None:
            href,words=self.anchor
            self.anchors.append((href," ".join(words)))
            self.anchor=None

def pdf_url(url,date,kind):
    u=urlsplit(url)
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    return (u.scheme=="https" and u.netloc==HOST and not u.query and not u.fragment
            and re.fullmatch(r"/wp-content/uploads/"+date[:4]+r"/(?:0[1-9]|1[0-2])/"+kind+r"-GHA-"+stamp+r"\.pdf",u.path) is not None)

def event_url(url):
    u=urlsplit(url)
    return u.scheme=="https" and u.netloc==HOST and u.path=="/" and not u.fragment and re.fullmatch(r"tribe_events=[a-z0-9-]+",u.query) is not None

DRIVE_ID=r"[A-Za-z0-9_-]{20,100}"
DRIVE_HOST="drive.usercontent.google.com"

def drive_program_link(url,date,label):
    """Only explicit dated program links from the official event HTML."""
    u=urlsplit(url)
    stamp=dt.date.fromisoformat(date).strftime("%d-%m-%Y")
    if flat(label)!=flat("PARTICIPANTES DEFINITIVOS GHA "+stamp):
        return None
    if u.scheme!="https" or u.netloc!="drive.google.com" or u.fragment:
        return None
    if u.query not in ("","usp=sharing","usp=drive_link"):
        return None
    m=re.fullmatch(r"/file/d/("+DRIVE_ID+r")/view/?",u.path)
    if not m:return None
    return "https://"+DRIVE_HOST+"/download?"+urlencode({"id":m[1],"export":"download","confirm":"t"})

def drive_download_url(url):
    u=urlsplit(url)
    if u.scheme!="https" or u.netloc!=DRIVE_HOST or u.path!="/download" or u.fragment:
        return False
    try:q=parse_qs(u.query,strict_parsing=True)
    except ValueError:return False
    return (set(q)=={"id","export","confirm"} and len(q["id"])==1
            and re.fullmatch(DRIVE_ID,q["id"][0]) is not None
            and q["export"]==["download"] and q["confirm"]==["t"])

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kw):return None

def fetch(url,kind,date):
    if not (event_url(url) if kind=="event" else
            pdf_url(url,date,kind) or (kind=="PARTICIPANTES-DEFINITIVOS" and drive_download_url(url))):
        raise ValueError("GHA URL not allowed")
    req=Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"text/html" if kind=="event" else "application/pdf"})
    with build_opener(NoRedirect()).open(req,timeout=20) as res:
        if res.status!=200 or res.geturl()!=url:raise ValueError("unexpected GHA response")
        raw=res.read(MAX+1)
    if len(raw)>MAX:raise ValueError("GHA response too large")
    if kind!="event" and not raw.startswith(b"%PDF-"):raise ValueError("GHA PDF absent")
    return raw

def pdf_text(raw):
    p=subprocess.run(["pdftotext","-layout","-","-"],input=raw,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=20,check=True)
    return p.stdout.decode("utf-8")

def discover(html,event,date):
    d=Links(html)
    links={}
    for kind in ("RESULTADOS","PARTICIPANTES-DEFINITIVOS"):
        hits={urljoin(event,x) for x in d.links if pdf_url(urljoin(event,x),date,kind)}
        if kind=="PARTICIPANTES-DEFINITIVOS":
            for href,label in d.anchors:
                direct=drive_program_link(urljoin(event,href),date,label)
                if direct:hits.add(direct)
        if len(hits)!=1:raise ValueError("GHA "+kind+" unavailable or ambiguous")
        links[kind]=hits.pop()
    words=flat(" ".join(d.words))
    withdrawals={}
    for i,n in re.findall(r"([1-5])\s*[ao°]\s*carrera\s*:\s*n[o°]\s*(\d{1,2})\b",words):
        withdrawals.setdefault(int(i),set()).add(int(n))
    return links,withdrawals

def parse_program(text,date):
    stamp=dt.date.fromisoformat(date).strftime("%d/%m/%Y")
    if "participantes definitivos "+stamp not in flat(text) or "gran hipódromo de andalucía" not in flat(text):
        raise ValueError("GHA program date or venue absent")
    result={};race=None;active=False
    for line in text.splitlines():
        v=flat(line)
        m=re.search(r"\b([1-5])[ao°]\s*carrera\s+premio\b",v)
        if m:
            race=int(m[1]);active=False
            if race in result:raise ValueError("duplicate GHA program race")
            continue
        if race is not None and re.search(r"\bno\s+caballo\b",v):
            if race in result:raise ValueError("duplicate GHA program table")
            result[race]=[];active=True;continue
        if active:
            m=re.match(r"^\s*(\d{1,2})\s+\S",line)
            if m:
                n=int(m[1])
                if not 1<=n<=20 or n in result[race]:raise ValueError("invalid GHA program dorsal")
                result[race].append(n)
            elif v and result[race]:active=False
    if set(result)!=set(range(1,6)) or any(len(v)<2 for v in result.values()):
        raise ValueError("GHA five program tables required: "+str({k:len(v) for k,v in result.items()}))
    return {i:sorted(v) for i,v in result.items()}

def parse_results(text,date,programs,withdrawals,known):
    d=dt.date.fromisoformat(date)
    stamp=f"jornada {d.day:02d} de {MONTHS[d.month-1]} de {d.year}"
    pages=[p for p in text.split("\f") if p.strip()]
    if len(pages)!=5:raise ValueError("GHA five result pages required")
    result={}
    for i,page in enumerate(pages,1):
        words=flat(page)
        if stamp not in words or "gran hipódromo de andalucía" not in words or not re.search(r"\b"+str(i)+r"[ao°]\s*carrera\b",words):
            raise ValueError("GHA result page date or race mismatch")
        rows=[];active=False;headers=0
        for line in page.splitlines():
            v=flat(line)
            if re.search(r"\borden\s+no\s+caballo\b",v):
                headers+=1;active=True;continue
            if active:
                m=re.match(r"^\s*(\d{1,2})\s+(\d{1,2})\s+\S",line)
                if m:rows.append(tuple(map(int,m.groups())))
                elif v and rows:
                    if not any(k in v for k in ("tiempo","tabla de dividendos","estado de la pista","ganador")):
                        raise ValueError("unexpected GHA result row")
                    active=False
        if headers!=1 or len(rows)<2:raise ValueError("GHA result table absent: "+str(i))
        retired=[n for rank,n in rows if rank==97]
        official=set(withdrawals.get(i,set()))|{x["horse"] for x in known if x["race"]==i}
        if set(retired)!=official or len(set(retired))!=len(retired):raise ValueError("GHA withdrawal not independently confirmed")
        places=[(rank,n) for rank,n in rows if rank!=97]
        if [r for r,n in places]!=list(range(1,len(places)+1)):raise ValueError("GHA tie or unknown ranking")
        order=[n for r,n in places]
        if len(order)<2 or sorted(order+retired)!=programs[i]:raise ValueError("GHA result roster mismatch")
        result[i]=dict(order=order,participants=sorted(order),withdrawn=sorted(retired),unclassified=[],winners=order[:1],second=order[1:2])
    return result

def collect_gha(date,cfg,fetcher=fetch,extractor=pdf_text):
    event=cfg["calendar_source"]
    raw=fetcher(event,"event",date)
    links,withdrawals=discover(raw.decode("utf-8"),event,date)
    program=fetcher(links["PARTICIPANTES-DEFINITIVOS"],"PARTICIPANTES-DEFINITIVOS",date)
    result=fetcher(links["RESULTADOS"],"RESULTADOS",date)
    programs=parse_program(extractor(program),date)
    results=parse_results(extractor(result),date,programs,withdrawals,cfg.get("withdrawals",[]))
    sources=[dict(kind="race_program",url=links["PARTICIPANTES-DEFINITIVOS"],races=list(range(1,6)),sha256=hashlib.sha256(program).hexdigest()),dict(kind="race_result",url=links["RESULTADOS"],races=list(range(1,6)),sha256=hashlib.sha256(result).hexdigest())]
    # Persist the provenance actually checked by discover(), not a generic
    # permission to trust a document on Google Drive.
    if drive_download_url(links["PARTICIPANTES-DEFINITIVOS"]):
        ident=parse_qs(urlsplit(links["PARTICIPANTES-DEFINITIVOS"]).query)["id"][0]
        sources[0]["provenance"]={
            "kind":"official_event_link","date":date,"event_url":event,
            "event_sha256":hashlib.sha256(raw).hexdigest(),
            "label":"PARTICIPANTES DEFINITIVOS GHA "+dt.date.fromisoformat(date).strftime("%d-%m-%Y"),
            "link":"https://drive.google.com/file/d/"+ident+"/view",
        }
    return programs,results,sources,{i:links["RESULTADOS"] for i in results}
