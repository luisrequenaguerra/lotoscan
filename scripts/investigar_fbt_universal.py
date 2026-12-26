#!/usr/bin/env python3
"""One-shot discovery of FBT HTML navigation; no SELAE, PDF or publication."""
import hashlib
import json
import re
import time
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit, parse_qs
from urllib.request import Request, build_opener
from actualizar_evidencia_hipica import Tables, norm, NoRedirect, MAX_BYTES

BASE="https://federaciobaleardetrot.com/"
CAL=BASE+"calendarioCarreras.php?anyo=0"
# Indexed public links for exploration only; never used as production mapping.
SEEDS=[("2026-11-12","Son Pardo",156467),("2026-11-01","Manacor",156423)]

class Navigation(HTMLParser):
    def __init__(self,html,url):
        super().__init__(convert_charrefs=True)
        self.url=url
        self.links=[]
        self.current=None
        self.feed(html)
        self.close()
    def handle_starttag(self,tag,attrs):
        if tag in ("a","option"):
            a=dict(attrs)
            self.current=[tag,a.get("href") or a.get("value") or "",[]]
    def handle_data(self,data):
        if self.current is not None:
            self.current[2].append(data)
    def handle_endtag(self,tag):
        if self.current is None or self.current[0]!=tag:
            return
        _,value,parts=self.current
        self.current=None
        if not value:
            return
        u=urlsplit(urljoin(self.url,value))
        label=" ".join(" ".join(parts).split())
        if u.scheme=="https" and u.netloc=="federaciobaleardetrot.com" and not u.fragment and u.path.endswith(".php"):
            self.links.append({"path":u.path,"query":u.query,"label":label[:140]})
        elif tag=="option" and re.fullmatch(r"\d{1,9}",value):
            self.links.append({"option_id":int(value),"label":label[:140]})

def download(url):
    u=urlsplit(url)
    if not (u.scheme=="https" and u.netloc=="federaciobaleardetrot.com" and not u.fragment and
        (url==CAL or u.path=="/verCarrera.php" and re.fullmatch(r"idCarrera=\d+&idTipo=[13]",u.query))):
        raise ValueError("unapproved diagnostic URL")
    req=Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"text/html"})
    with build_opener(NoRedirect()).open(req,timeout=20) as res:
        if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!="text/html":
            raise ValueError("unexpected response")
        raw=res.read(MAX_BYTES+1)
        charset=res.headers.get_content_charset() or "utf-8"
    if len(raw)>MAX_BYTES:
        raise ValueError("oversized response")
    try:
        html=raw.decode(charset)
    except UnicodeDecodeError:
        html=raw.decode("windows-1252")
    return html,hashlib.sha256(raw).hexdigest()

def inspect(html,url,expected=None):
    doc=Tables(html)
    words=norm(" ".join(doc.words))
    nav=Navigation(html,url)
    if expected:
        date,venue=expected
        from datetime import date as D
        display=D.fromisoformat(date).strftime("%d-%m-%Y")
        if display not in words or norm(venue) not in words or "lista carreras jornada" not in words:
            raise ValueError("meeting identity or navigation missing")
    elif "calendario" not in words or not ("son pardo" in words and "manacor" in words):
        raise ValueError("calendar identity missing")
    race_links=[]
    other_links=[]
    for link in nav.links:
        if link.get("path")=="/verCarrera.php":
            params=parse_qs(link["query"])
            if len(params.get("idCarrera",[]))==1 and params["idCarrera"][0].isdigit():
                race_links.append(link)
        elif "option_id" in link or re.search(r"jornada|calendario|carrera|son pardo|manacor",str(link),re.I):
            other_links.append(link)
    return {
        "headings":doc.headings[:30],
        "race_links":race_links[:100],
        "other_navigation":other_links[:120],
        "navigation_path_counts":{p:sum(x.get("path")==p for x in nav.links) for p in sorted({x.get("path","option") for x in nav.links})},
        "tables":[{"heading":h,"columns":r[0],"rows":len(r)-1,
                   "first_column_samples":[x[0] for x in r[1:21] if x]}
                  for h,r in doc.tables if r][:30],
    }

def main():
    report={"mode":"read_only","publishable":False,"selae_requests":0,"pdf_requests":0,"attempts":0,"samples":[]}
    tasks=[(CAL,None)]+[(BASE+f"verCarrera.php?idCarrera={ident}&idTipo={kind}",(date,venue)) for date,venue,ident in SEEDS for kind in (1,3)]
    stopped=False
    for url,expected in tasks:
        item={"url":url,"expected":expected}
        report["samples"].append(item)
        if stopped:
            item["status"]="not_requested_after_access_failure"
            continue
        if report["attempts"]:
            time.sleep(8)
        report["attempts"]+=1
        try:
            html,digest=download(url)
            item.update(http=200,sha256=digest)
            item.update(status="observed_html",**inspect(html,url,expected))
        except (OSError,ValueError) as e:
            item.update(status="unverified",reason=str(e),http=getattr(e,"code",item.get("http")))
            stopped=True
    with open("hipica-fbt-probe.json","w",encoding="utf-8") as f:
        json.dump(report,f,ensure_ascii=False,indent=2)
        f.write("\n")
    print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=="__main__":
    main()
