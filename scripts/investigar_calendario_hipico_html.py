#!/usr/bin/env python3
"""Calendar discovery only. No SELAE requests, PDFs, or publication."""
import hashlib
import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,parse_qs
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import Tables,NoRedirect,MAX_BYTES,norm
from investigar_fbt_universal import Navigation

FBT="https://federaciobaleardetrot.com"
JCE="https://jockey-club.es"
TASKS=[
    ("fbt_calendar",FBT+"/calendarioCarreras.php?anyo=0"),
    ("fbt_meeting_son_pardo",FBT+"/jornada.php?idPrograma=57496"),
    ("fbt_meeting_manacor",FBT+"/jornada.php?idPrograma=57507"),
    ("jce_index",JCE+"/resultado-de-carrera/"),
]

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

def fetch(url):
    if url not in dict(TASKS).values():
        raise ValueError("unapproved URL")
    req=Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"text/html"})
    with build_opener(NoRedirect()).open(req,timeout=20) as res:
        if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!="text/html":
            raise ValueError("unexpected response")
        raw=res.read(MAX_BYTES+1)
        charset=res.headers.get_content_charset() or "utf-8"
    if len(raw)>MAX_BYTES:raise ValueError("oversized response")
    try:html=raw.decode(charset)
    except UnicodeDecodeError:html=raw.decode("windows-1252")
    return html,hashlib.sha256(raw).hexdigest()

def inspect(kind,url,html):
    doc=Tables(html)
    markup=Markup(html,url)
    nav=Navigation(html,url)
    words=norm(" ".join(doc.words))
    if kind=="fbt_calendar":
        if "calendario" not in words or not ("son pardo" in words and "manacor" in words):
            raise ValueError("calendar identity absent")
        snippets=[]
        for script in markup.inline:
            # Show only bounded source locations relevant to calendar events.
            for m in re.finditer(r"fullCalendar|FullCalendar|eventSources?|events\s*:|ajax\s*\(|fetch\s*\(|jornada\.php|idPrograma|start\s*:",script,re.I):
                snippets.append(script[max(0,m.start()-80):m.end()+180].strip())
                if len(snippets)>=25:break
            if len(snippets)>=25:break
        return {"headings":doc.headings[:20],"scripts":markup.scripts[:40],
                "calendar_markup":markup.attributes[:30],"inline_calendar_snippets":snippets}
    if kind.startswith("fbt_meeting"):
        venue,date=("son pardo","12-11-2026") if kind.endswith("son_pardo") else ("manacor","01-11-2026")
        if venue not in words or date not in words:
            raise ValueError("meeting identity absent")
        links=[]
        for x in nav.links:
            if x.get("path")=="/verCarrera.php":
                q=parse_qs(x["query"])
                if len(q.get("idCarrera",[]))==1 and q["idCarrera"][0].isdigit():
                    links.append(x)
        return {"headings":doc.headings[:30],"race_links":links[:80],
                "tables":[{"heading":h,"columns":r[0],"rows":len(r)-1,
                           "first_cells":[x[:2] for x in r[1:21]]}
                          for h,r in doc.tables if r][:10]}
    if "resultado de carrera" not in words:
        raise ValueError("JCE index identity absent")
    links=[]
    class JCELinks(HTMLParser):
        def handle_starttag(self,tag,attrs):
            if tag!="a":return
            u=urlsplit(urljoin(url,dict(attrs).get("href","")))
            if u.scheme=="https" and u.netloc=="jockey-club.es" and u.path=="/datos-de-jornada/" and not u.fragment and re.fullmatch(r"date=\d{8}&id=\d{1,3}",u.query):
                links.append(u.geturl())
    JCELinks().feed(html)
    return {"headings":doc.headings[:30],"advertised_meetings":sorted(set(links))}

def main():
    report={"mode":"read_only","publishable":False,"selae_requests":0,"pdf_requests":0,"attempts":0,"samples":[]}
    blocked=set()
    for kind,url in TASKS:
        item={"kind":kind,"url":url};report["samples"].append(item)
        host=urlsplit(url).netloc
        if host in blocked:
            item["status"]="not_requested_after_access_failure";continue
        if report["attempts"]:time.sleep(8)
        report["attempts"]+=1
        try:
            html,digest=fetch(url)
            item.update(http=200,sha256=digest)
            item.update(status="observed_html",**inspect(kind,url,html))
        except (OSError,ValueError) as e:
            item.update(status="unverified",reason=str(e),http=getattr(e,"code",item.get("http")))
            blocked.add(host)
    print(json.dumps(report,ensure_ascii=False,indent=2))
    with open("hipica-calendar-probe.json","w",encoding="utf-8") as f:
        json.dump(report,f,ensure_ascii=False,indent=2);f.write("\n")
if __name__=="__main__":main()
