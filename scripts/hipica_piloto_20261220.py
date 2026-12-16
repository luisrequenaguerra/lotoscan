#!/usr/bin/env python3
"""One-date read-only JCE field pilot. No SELAE draw requests or production writes.

All network destinations are fixed indexes or exact links advertised by them.
At most four requests per invocation; no redirects, retries or access bypass.
"""
import argparse
import hashlib
import json
import os
import time
from datetime import datetime,timedelta
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urljoin,urlsplit,quote,unquote
from urllib.error import HTTPError
from http.client import HTTPException
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import NoRedirect,MAX_BYTES
from hipica_jce_universal import contrast_official
from hipica_asignacion_programa import official_program_source
from hipica_asignacion_galope import parse_galope_pdf
from hipica_cache_plan import accept_program,not_modified,plan,instant,failure,validate_metadata
from hipica_calendario_html import jce_candidates
from hipica_universal_shadow import map_jce,collect

DATE="2026-12-20"
VENUE=2
PROGRAM_INDEX="https://www.loteriasyapuestas.es/es/quintuple-plus/programa-favoritos-y-retirados"
JCE_INDEX="https://jockey-club.es/resultado-de-carrera/"
STATE_NAME="hipica-piloto-20261220.json"

class Anchors(HTMLParser):
    def __init__(self,html):
        super().__init__(convert_charrefs=True);self.links=[];self.feed(html);self.close()
    def handle_starttag(self,tag,attrs):
        if tag=="a":self.links.append(dict(attrs).get("href",""))

def discover_program(html):
    urls=set()
    for href in Anchors(html).links:
        url=urljoin(PROGRAM_INDEX,href)
        try:official_program_source(url,DATE)
        except ValueError:continue
        u=urlsplit(url)
        urls.add(u._replace(path=quote(unquote(u.path),safe="/")).geturl())
    if len(urls)>1:raise ValueError("ambiguous official program links")
    return next(iter(urls),None)

def discover_jce(html):
    urls={x["url"] for x in jce_candidates(html) if x["date"]==DATE and x["venue_id"]==VENUE}
    if len(urls)>1:raise ValueError("ambiguous JCE meeting links")
    return next(iter(urls),None)

class Transport:
    def __init__(self):
        self.allowed={PROGRAM_INDEX,JCE_INDEX};self.events=[]
    def allow_program(self,url):
        official_program_source(url,DATE);self.allowed.add(url)
    def allow_jce(self,url):
        expected="https://jockey-club.es/datos-de-jornada/?date=20261220&id=2"
        if url!=expected:raise ValueError("unexpected JCE route")
        self.allowed.add(url)
    def get(self,url,mime,conditional=None):
        if url not in self.allowed or len(self.events)>=4:raise ValueError("unapproved request or exhausted budget")
        if self.events:time.sleep(8)
        event={"url":url,"conditional":bool(conditional)};self.events.append(event)
        headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":mime}
        for k,v in (conditional or {}).items():
            if k not in ("If-None-Match","If-Modified-Since") or not isinstance(v,str) or len(v)>512 or "\r" in v or "\n" in v:
                raise ValueError("invalid conditional header")
            headers[k]=v
        req=Request(url,headers=headers)
        try:
            with build_opener(NoRedirect()).open(req,timeout=25) as res:
                event["http"]=res.status
                if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!=mime:
                    raise ValueError("unexpected source response")
                limit=8_000_000 if mime=="application/pdf" else MAX_BYTES
                raw=res.read(limit+1)
                if len(raw)>limit:raise ValueError("oversized response")
                event.update(bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest())
                return (raw,res.headers,res.headers.get_content_charset() or "utf-8")
        except HTTPError as exc:
            event["http"]=exc.code
            if exc.code==304 and conditional:return (None,exc.headers,"utf-8")
            raise

def html(response):
    raw,_,charset=response
    try:return raw.decode(charset)
    except UnicodeDecodeError:return raw.decode("windows-1252")

def write_json(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2,sort_keys=True)+"\n",encoding="utf-8")
    os.replace(tmp,path)

def compare_archive(candidate,archive):
    old=archive.get(DATE)
    if not old:return {"status":"archive_not_available"}
    if old.get("date")!=DATE or old.get("jornada")!=candidate["jornada"]:raise ValueError("archive identity mismatch")
    differences=[]
    for i in range(1,6):
        prior=old.get("final",{}).get(str(i))
        if not prior:continue
        if old.get("programs",{}).get(str(i))!=candidate["programs"].get(i,candidate["programs"].get(str(i))):differences.append(f"{i}:program")
        observed=candidate["results"].get(i,candidate["results"].get(str(i)))
        for key in ("order","participants","withdrawn","unclassified","winners","second"):
            if prior.get(key)!=observed.get(key):differences.append(f"{i}:{key}")
    return {"status":"review" if differences else "matches_available_archive","differences":differences,
            "races_compared":sum(str(i) in old.get("final",{}) for i in range(1,6))}

def cycle(state,games,archive,now,transport):
    t=instant(now)
    report={"mode":"field_shadow","date":DATE,"now":t.isoformat(),"publishable":False,"selae_draw_requests":0}
    out=dict(state)
    if not datetime.fromisoformat("2026-12-16T00:00:00+01:00")<=t<=datetime.fromisoformat("2026-12-23T23:59:59+01:00"):
        return out,dict(report,status="outside_pilot_window")
    e=state.get("entry")
    if e:
        validate_metadata(e["metadata"])
        if e["metadata"]["date"]!=DATE or e["metadata"]["provider"]!="JCE" or e["metadata"]["venue_id"]!=VENUE:
            raise ValueError("cached program identity mismatch")
    kind="program"
    if e and e.get("status")=="shadow_complete":
        candidate=state.get("candidate")
        if not candidate or candidate.get("publishable") is not False:
            raise ValueError("missing cached shadow candidate")
        try:
            records={int(k):v for k,v in candidate["results"].items()}
            if contrast_official(DATE,games,records)!=candidate["jornada"]:raise ValueError("official draw changed")
            report["archive_contrast"]=compare_archive(candidate,archive)
            status="review" if report["archive_contrast"]["status"]=="review" else "shadow_complete"
            return out,dict(report,status=status,reason="cached candidate; no automatic rectification")
        except (ValueError,KeyError,TypeError) as exc:
            return out,dict(report,status="review",reason=str(exc)[:500])
    try:
        if not e:
            if state.get("discovery_retry_at") and t<instant(state["discovery_retry_at"]):
                return out,dict(report,status="pending",reason="program discovery backoff")
            url=discover_program(html(transport.get(PROGRAM_INDEX,"text/html")))
            if not url:
                out["discovery_retry_at"]=(t+timedelta(hours=6)).isoformat()
                return out,dict(report,status="pending",reason="official dated program not yet advertised")
            transport.allow_program(url)
            raw,headers,_=transport.get(url,"application/pdf")
            meta=parse_galope_pdf(raw,DATE,url)
            if meta["venue_id"]!=VENUE:raise ValueError("unexpected pilot venue")
            e=accept_program(None,meta,t.isoformat(),headers.get("ETag"),headers.get("Last-Modified"))
            out["entry"]=e;out.pop("discovery_retry_at",None)
        decision=plan(e,games,t.isoformat())
        if decision["action"]=="refresh_program":
            url=e["metadata"]["source"];transport.allow_program(url)
            raw,headers,_=transport.get(url,"application/pdf",decision["conditional_headers"])
            if raw is None:e=not_modified(e,t.isoformat())
            else:
                meta=parse_galope_pdf(raw,DATE,url)
                if meta["venue_id"]!=VENUE:raise ValueError("program venue revised")
                e=accept_program(e,meta,t.isoformat(),headers.get("ETag"),headers.get("Last-Modified"))
            out["entry"]=e
            decision=plan(e,games,t.isoformat())
        report["decision"]=decision
        if decision["action"] not in ("discover_mapping","collect_html"):
            return out,dict(report,status="pending" if e["status"]!="shadow_complete" else "shadow_complete",reason=decision.get("reason"))
        kind="results"
        # Do not repeatedly fetch the JCE index before its race program is likely to exist.
        if e.get("result_retry_at") and t<instant(e["result_retry_at"]):
            return out,dict(report,status="pending",reason="JCE discovery backoff")
        if len(transport.events)>2:
            return out,dict(report,status="pending",reason="request budget reserved for next invocation")
        url=discover_jce(html(transport.get(JCE_INDEX,"text/html")))
        if not url:
            out["entry"]=failure(e,t.isoformat(),"results")
            return out,dict(report,status="pending",reason="dated JCE meeting link not yet advertised")
        transport.allow_jce(url)
        page=html(transport.get(url,"text/html"))
        if decision["action"]=="discover_mapping":
            e=map_jce(e,page);out["entry"]=e
        e,candidate=collect(e,games,t.isoformat(),jce_html=page)
        out["entry"]=e
        if candidate["status"]=="shadow_candidate":
            report["archive_contrast"]=compare_archive(candidate,archive)
            report["candidate"]=candidate
            out["candidate"]=candidate
            return out,dict(report,status="observed")
        return out,dict(report,status="pending",reason=candidate.get("reason",candidate.get("decision",{}).get("reason","awaiting evidence")))
    except (OSError,HTTPException,ValueError,KeyError,TypeError) as exc:
        if e:
            out["entry"]=failure(e,t.isoformat(),kind)
        else:
            out["discovery_retry_at"]=(t+timedelta(hours=6)).isoformat()
        return out,dict(report,status="pending",reason=str(exc)[:500])

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--production",type=Path,required=True)
    p.add_argument("--state-dir",type=Path,required=True)
    args=p.parse_args()
    state_path=args.state_dir/STATE_NAME
    state=json.loads(state_path.read_text()) if state_path.exists() else {}
    games=json.loads((args.production/"resultados/selae-interfaz.json").read_text())["games"]
    archive=json.loads((args.production/"resultados/hipica-complementaria.json").read_text())
    transport=Transport()
    state,report=cycle(state,games,archive,datetime.now().astimezone().isoformat(),transport)
    report["requests"]=transport.events
    write_json(state_path,state)
    write_json(Path("hipica-piloto-informe.json"),report)
    print(json.dumps(report,ensure_ascii=False,indent=2,sort_keys=True))
if __name__=="__main__":main()
