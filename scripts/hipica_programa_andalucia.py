"""Pineda and Sanlucar public programmes; scheduling evidence only.

Pineda's annual competition page can advertise one definitive document.
Sanlucar's season lists ordinal days, not dates: it needs a reviewed
season URL and day ordinal before selecting a document. PDF date is
verified independently in both cases. Never guess a document ID.
"""
import datetime as dt
import hashlib
import re
import subprocess
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit
from evidencia_gha_pdf import pdf_text,flat

PINEDA="https://rcpineda.com"
SANLUCAR="https://www.carrerassanlucar.es"
P_PATH=r"/storage/uploads/documentos/campeonatos-[1-9]\d{0,8}/[1-9]\d{0,8}\.pdf"
S_PATH=r"/files/informacion_carreras/[1-9]\d{0,8}/informacion_carreras\.pdf"
MONTHS="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
ORDINALS="primera segunda tercera cuarta quinta sexta septima octava novena decima".split()
HEADER=re.compile(r"^\s*([1-9])\s*[.ºª°o]*\s*CARRERA\s+(.+?)\s*$",re.I)
DETAIL=re.compile(r"\bDistancia:\s*([\d.]+)\s*metros?\.?\s+Hora:\s*(\d{1,2}:\d{2})\s*h\.?",re.I)

def pineda_index(day):
    return PINEDA+"/hipica/competiciones/carreras-de-caballos-"+str(dt.date.fromisoformat(day).year)

def sanlucar_index(url):
    u=urlsplit(url)
    return u.scheme=="https" and u.netloc=="www.carrerassanlucar.es" and u.path=="/informacion-carreras" and not u.fragment and re.fullmatch(r"programa=[1-9]\d{0,8}",u.query) is not None

def pdf_url(url,venue):
    u=urlsplit(url)
    host,path={"pineda":("rcpineda.com",P_PATH),"sanlucar":("www.carrerassanlucar.es",S_PATH)}[venue]
    return u.scheme=="https" and u.netloc==host and not u.query and not u.fragment and re.fullmatch(path,u.path) is not None

def source_config(day,venue,cfg):
    if venue=="pineda":
        return {"index":pineda_index(day)}
    if venue=="sanlucar":
        source=cfg.get("venue_schedule_source",{})
        if (source.get("date")==day and isinstance(source.get("index"),str) and sanlucar_index(source["index"])
            and type(source.get("day_ordinal")) is int and 1<=source["day_ordinal"]<=10):
            return {"index":source["index"],"day_ordinal":source["day_ordinal"]}
    return None

class Cards(HTMLParser):
    def __init__(self,html,venue):
        super().__init__(convert_charrefs=True)
        self.depth=0;self.cards=[];self.current=None;self.headings=[];self.heading=None;self.venue=venue
        self.feed(html);self.close()
        if self.current:raise ValueError("unclosed document card")
    def handle_starttag(self,tag,attrs):
        a=dict(attrs);classes=set(a.get("class","").split())
        if tag in ("h1","h2","h3"):self.heading=[]
        if tag=="div":
            self.depth+=1
            marker={"card","card-body"} if self.venue=="pineda" else {"h-100","p-0"}
            if marker<=classes and self.current is None:
                self.current={"depth":self.depth,"text":[],"links":[]}
        if self.current is not None and tag=="a":self.current["links"].append(a.get("href",""))
    def handle_data(self,data):
        if self.heading is not None:self.heading.append(data)
        if self.current is not None:self.current["text"].append(data)
    def handle_endtag(self,tag):
        if tag in ("h1","h2","h3") and self.heading is not None:
            self.headings.append(flat(" ".join(self.heading)));self.heading=None
        if tag=="div":
            if self.current is not None and self.current["depth"]==self.depth:
                self.cards.append(self.current);self.current=None
            self.depth-=1

def discover(raw,day,venue,config):
    if not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:raise ValueError("invalid venue index")
    source=config["index"];d=dt.date.fromisoformat(day)
    if venue=="pineda" and source!=pineda_index(day) or venue=="sanlucar" and not sanlucar_index(source):
        raise ValueError("unrecognized venue index")
    doc=Cards(raw.decode("utf-8"),venue)
    if venue=="pineda" and f"carreras de caballos {d.year}" not in doc.headings:
        raise ValueError("Pineda season not confirmed")
    label="definitivo descargar" if venue=="pineda" else f"temporada de carreras {d.year} programa definitivo {config['day_ordinal']}o dia descargar"
    def normalized(s):
        import unicodedata
        return "".join(c for c in unicodedata.normalize("NFKD",flat(s)) if not unicodedata.combining(c))
    hits=set()
    for card in doc.cards:
        if normalized(" ".join(card["text"]))!=label:continue
        for href in card["links"]:
            url=urljoin(source,href)
            if pdf_url(url,venue):hits.add(url)
    if len(hits)!=1:raise ValueError("venue definitive programme unavailable or ambiguous")
    return hits.pop()

def parse_pineda(text,day):
    d=dt.date.fromisoformat(day)
    lines=text.splitlines()
    head=flat(" ".join(lines[:12]))
    if "hipódromo de pineda" not in head or "participantes definitivos "+d.strftime("%d/%m/%Y") not in head:
        raise ValueError("Pineda date or venue absent")
    headers=[(i,HEADER.fullmatch(l)) for i,l in enumerate(lines) if HEADER.fullmatch(l)]
    if [int(m[1]) for _,m in headers]!=list(range(1,6)):
        raise ValueError("five ordered Pineda races required")
    times=[]
    for n,(i,m) in enumerate(headers):
        end=headers[n+1][0] if n+1<len(headers) else len(lines)
        detail=DETAIL.findall(" ".join(lines[i:min(i+4,end)]))
        if len(detail)!=1 or not 400<=int(detail[0][0].replace(".",""))<=6000:
            raise ValueError("missing or ambiguous Pineda race hour")
        if not re.search(r"\bn[ºo]\s+caballo\b",flat(" ".join(lines[i:end]))):
            raise ValueError("missing participant table")
        times.append(dt.time.fromisoformat(detail[0][1].zfill(5)).strftime("%H:%M"))
    return times

def parse_sanlucar(text,day):
    d=dt.date.fromisoformat(day)
    pages=[p for p in text.split("\f") if p.strip()]
    if not pages:raise ValueError("empty Sanlucar programme")
    head=flat(pages[0])
    stamp=f"día {d.day} de {MONTHS[d.month-1]} de {d.year}"
    if "carreras de caballos sanlúcar de barrameda" not in head or "programa de carreras" not in head or not re.search(r"\b"+re.escape(stamp)+r"\b",head):
        raise ValueError("Sanlucar cover date or venue absent")
    races=[]
    pattern=r"\b("+"|".join(ORDINALS)+r") carrera\s*[-–]\s*premio\s+(\d{1,2})\s*h\.\s*(\d{2})[’'′]"
    for page in pages[1:]:
        import unicodedata
        cleaned="".join(c for c in unicodedata.normalize("NFKD",flat(page)) if not unicodedata.combining(c))
        found=re.findall(pattern,cleaned,re.I)
        if not found:continue
        if len(found)!=1 or "caballo y origen" not in cleaned or "distancia:" not in cleaned:
            raise ValueError("ambiguous Sanlucar race page")
        ordinal,h,m=found[0]
        races.append((ORDINALS.index(ordinal)+1,dt.time(int(h),int(m)).strftime("%H:%M")))
    if not 5<=len(races)<=10 or [i for i,t in races]!=list(range(1,len(races)+1)):
        raise ValueError("incomplete Sanlucar physical programme")
    return [t for i,t in races]

def validate_schedule(meta,day,today,venue,config):
    if (meta["date"],meta["venue"],meta["status"],meta["index"])!=(day,venue,"venue_schedule_only",config["index"]) or not pdf_url(meta["source"],venue):
        raise ValueError("invalid venue schedule identity")
    if meta.get("day_ordinal")!=config.get("day_ordinal") or any(not re.fullmatch(r"[a-f0-9]{64}",meta[k]) for k in ("sha256","index_sha256")):
        raise ValueError("invalid venue provenance")
    d=dt.date.fromisoformat(day);checked=dt.date.fromisoformat(meta["checked"])
    if checked>today or not 0<=(d-checked).days<=5:raise ValueError("stale venue schedule")
    times=meta["times"]
    if not (len(times)==5 if venue=="pineda" else 5<=len(times)<=10) or any(not re.fullmatch(r"\d{2}:\d{2}",t) for t in times):
        raise ValueError("invalid venue race hours")
    hours=[dt.time.fromisoformat(t) for t in times]
    if hours!=sorted(set(hours)):raise ValueError("unordered venue race hours")
    return hours

def parse_schedule(raw,day,venue,source,index_raw,config,checked,extractor=pdf_text):
    if discover(index_raw,day,venue,config)!=source:raise ValueError("unadvertised venue programme")
    if not isinstance(raw,bytes) or not raw.startswith(b"%PDF-") or len(raw)>8_000_000:
        raise ValueError("invalid venue PDF")
    try:text=extractor(raw)
    except subprocess.SubprocessError as exc:raise ValueError("venue PDF extraction failed") from exc
    if not isinstance(text,str) or not 0<len(text)<=200_000:raise ValueError("invalid venue PDF text")
    times=(parse_pineda if venue=="pineda" else parse_sanlucar)(text,day)
    meta={"date":day,"venue":venue,"source":source,"index":config["index"],"checked":checked,"times":times,
          "sha256":hashlib.sha256(raw).hexdigest(),"index_sha256":hashlib.sha256(index_raw).hexdigest(),
          "status":"venue_schedule_only"}
    if "day_ordinal" in config:meta["day_ordinal"]=config["day_ordinal"]
    validate_schedule(meta,day,dt.date.fromisoformat(checked),venue,config)
    return meta
