"""San Sebastian official venue calendar, scheduling hints only.

A physical meeting may contain more than five races. Its last race is a
conservative timing bound, never a mapping to the five SELAE races.
"""
import datetime as dt
import hashlib
import re
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit

SOURCE="https://www.hipodromoa.com/temporada/grandes_premios/_IqQzNPbID9if9RF9lTMfY7AMnt-i5dKO"
MONTHS="enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()
PATH=re.compile(r"/temporada/reunion/(\d{2}-\d{2})/([A-Za-z0-9_-]{20,180})")

class Calendar(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True)
        self.depth=0;self.current=None;self.meetings=[];self.seasons=[]
        self.title=None;self.date=None;self.anchor=None
        self.feed(html);self.close()
        if self.current is not None:raise ValueError("unclosed meeting")
    def handle_starttag(self,tag,attrs):
        a=dict(attrs);classes=a.get("class","").split()
        if tag=="h3" and "tituloSeccion" in classes:self.title=[]
        if tag=="div":
            self.depth+=1
            if "JornadaHolder" in classes:
                if self.current is not None:raise ValueError("nested meeting")
                self.current={"depth":self.depth,"dates":[],"races":[],"race_blocks":0}
        if self.current is None:return
        if tag=="div" and "carrera" in classes:self.current["race_blocks"]+=1
        if tag=="span" and "jornada" in classes:self.date=[]
        if tag=="a":
            u=urlsplit(urljoin(SOURCE,a.get("href","")))
            if u.scheme=="https" and u.netloc=="www.hipodromoa.com" and PATH.fullmatch(u.path) and not u.query and not u.fragment:
                self.anchor=(u.geturl(),[])
    def handle_data(self,data):
        if self.title is not None:self.title.append(data)
        if self.date is not None:self.date.append(data)
        if self.anchor is not None:self.anchor[1].append(data)
    def handle_endtag(self,tag):
        if tag=="h3" and self.title is not None:
            self.seasons.append(" ".join(" ".join(self.title).split()))
            self.title=None
        if self.current is not None:
            if tag=="span" and self.date is not None:
                self.current["dates"].append(" ".join(" ".join(self.date).split()))
                self.date=None
            if tag=="a" and self.anchor is not None:
                url,parts=self.anchor
                self.current["races"].append((url," ".join(" ".join(parts).split())))
                self.anchor=None
            if tag=="div" and self.current["depth"]==self.depth:
                self.meetings.append(self.current);self.current=None
        if tag=="div":self.depth-=1

def parse_schedule(raw,day,source,checked):
    if source!=SOURCE or not isinstance(raw,bytes) or not 0<len(raw)<=2_000_000:
        raise ValueError("invalid San Sebastian calendar source")
    d=dt.date.fromisoformat(day)
    doc=Calendar(raw.decode("utf-8"))
    seasons=[x for x in doc.seasons if re.fullmatch(r"TEMPORADA \d{4}",x,re.I)]
    if seasons!=["TEMPORADA "+str(d.year)]:raise ValueError("San Sebastian season not confirmed")
    label=r"(?:^|/\s*)0?"+str(d.day)+r" de "+MONTHS[d.month-1]+r"$"
    matches=[m for m in doc.meetings if any(re.search(label,x,re.I) for x in m["dates"])]
    if len(matches)!=1 or len(matches[0]["dates"])!=1:raise ValueError("dated San Sebastian meeting absent or ambiguous")
    rows=matches[0]["races"]
    if len(rows)!=matches[0]["race_blocks"] or not 5<=len(rows)<=10:raise ValueError("incomplete or unsupported physical meeting")
    times=[];urls=set()
    for i,(url,caption) in enumerate(rows,1):
        m=re.fullmatch(r"(\d{1,2})\s+(.+?)\s+\((\d{2}:\d{2})\)",caption)
        if not m or int(m[1])!=i or PATH.fullmatch(urlsplit(url).path)[1]!=d.strftime("%d-%m") or url in urls:
            raise ValueError("invalid or duplicate physical race")
        urls.add(url);times.append(m[3])
    meta={"date":day,"source":SOURCE,"checked":checked,"venue":"san_sebastian",
          "times":times,"sha256":hashlib.sha256(raw).hexdigest(),
          "status":"venue_schedule_only","coverage":"physical_meeting"}
    validate_schedule(meta,day,dt.date.fromisoformat(checked))
    return meta

def validate_schedule(meta,day,today):
    d=dt.date.fromisoformat(day)
    if (meta["date"],meta["source"],meta["venue"],meta["status"],meta["coverage"])!=(day,SOURCE,"san_sebastian","venue_schedule_only","physical_meeting") or not re.fullmatch(r"[a-f0-9]{64}",meta["sha256"]):
        raise ValueError("invalid San Sebastian schedule identity")
    checked=dt.date.fromisoformat(meta["checked"])
    if checked>today or not 0<=(d-checked).days<=5:raise ValueError("stale San Sebastian schedule")
    times=meta["times"]
    if not 5<=len(times)<=10 or any(not re.fullmatch(r"\d{2}:\d{2}",t) for t in times):
        raise ValueError("invalid physical race times")
    hours=[dt.time.fromisoformat(t) for t in times]
    if hours!=sorted(set(hours)):raise ValueError("unordered physical race times")
    return hours
