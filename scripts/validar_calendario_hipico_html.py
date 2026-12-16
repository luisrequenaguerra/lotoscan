#!/usr/bin/env python3
"""Read-only live calendar candidate test: at most four FBT HTTP requests."""
import json
import time
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import NoRedirect,MAX_BYTES,CONFIG
from hipica_calendario_html import fbt_catalog,resolve_day,meeting_races,FBT
from investigar_calendario_hipico_html import fetch

def main():
    report={"mode":"read_only","publishable":False,"selae_requests":0,"pdf_requests":0,"attempts":0}
    allowed={FBT+"/calendarioCarreras.php?anyo=2027&idHipodromo=0",
             FBT+"/calendarioCarreras.php?anyo=0",
             FBT+"/jornada.php?idPrograma=57496",FBT+"/jornada.php?idPrograma=57507"}
    def download(url):
        if url not in allowed or report["attempts"]>=4:raise ValueError("unapproved request")
        if report["attempts"]:time.sleep(8)
        report["attempts"]+=1
        if "anyo=2027" not in url:return fetch(url)[0]
        req=Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"text/html"})
        with build_opener(NoRedirect()).open(req,timeout=20) as res:
            if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!="text/html":raise ValueError("unexpected response")
            raw=res.read(MAX_BYTES+1);charset=res.headers.get_content_charset() or "utf-8"
        if len(raw)>MAX_BYTES:raise ValueError("oversized response")
        try:return raw.decode(charset)
        except UnicodeDecodeError:return raw.decode("windows-1252")
    try:
        calendar=download(FBT+"/calendarioCarreras.php?anyo=0")
        try:
            catalog=fbt_catalog(calendar,2026)
        except ValueError as exc:
            # Small diagnostic of public literal syntax; do not make a further request.
            from investigar_calendario_hipico_html import Markup
            from hipica_calendario_html import Literal
            import re
            for script in Markup(calendar,FBT+"/calendarioCarreras.php").inline:
                if "FullCalendar.Calendar" not in script:continue
                for m in re.finditer(r"\bevents\s*:\s*(?=\[)",script):
                    parser=Literal(script,m.end())
                    try:parser.value()
                    except ValueError:
                        report["syntax_context"]=script[max(0,parser.pos-100):parser.pos+150]
                        break
                if "syntax_context" in report:break
            raise exc
        report["2026_events"]=len(catalog["events"])
        report["2026_unresolved_count"]=len(catalog["unresolved"])
        report["2026_unresolved_examples"]=catalog["unresolved"][:10]
        for date,venue,ident,label in [("2026-11-12",1,57496,"son_pardo"),("2026-11-01",2,57507,"manacor")]:
            resolution=resolve_day(catalog,date,venue)
            report[label+"_resolution"]=resolution
            if resolution["status"]!="candidate_only" or resolution["meeting"]["meeting_id"]!=ident:raise ValueError("meeting not uniquely identified by calendar")
            races=meeting_races(download(FBT+f"/jornada.php?idPrograma={ident}"),date,venue,ident)
            report[label]={"meeting":resolution["meeting"],"races":races}
            if venue==1:
                cfg=json.loads(CONFIG.read_text())[date]
                if [races[i]["id"] for i in range(cfg["offset"]+1,cfg["offset"]+6)]!=cfg["race_ids"]:raise ValueError("independent mapping mismatch")
        future=fbt_catalog(download(FBT+"/calendarioCarreras.php?anyo=2027&idHipodromo=0"),2027)
        upcoming=future["events"]
        report["2027_events"]=len(upcoming)
        report["2027_unresolved_count"]=len(future["unresolved"])
        report["2027_unresolved_examples"]=future["unresolved"][:10]
        report["2027_by_venue"]={v:sum(x["venue"]==v for x in upcoming) for v in sorted({x["venue"] for x in upcoming})}
        report["february_16_candidates"]=[x for x in upcoming if x["date"]=="2027-02-16"]
        report["february_16_unresolved"]=[x for x in future["unresolved"] if x["date"]=="2027-02-16"]
        report["status"]="observed"
    except (OSError,ValueError) as e:
        report.update(status="stopped",reason=str(e))
    print(json.dumps(report,ensure_ascii=False,indent=2))
    with open("hipica-calendar-validation.json","w",encoding="utf-8") as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write("\n")
if __name__=="__main__":main()
