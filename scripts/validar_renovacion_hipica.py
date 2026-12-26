"""Read-only annual renewal pilot. Bounded public association access; no SELAE."""
import argparse
import datetime as dt
import json
import re
import time
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request,build_opener,HTTPRedirectHandler
from urllib.error import HTTPError,URLError
from hipica_renovacion_anual import HOME,official,discover_year,reconcile,due

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):return None

class Transport:
    def __init__(self):self.events=[]
    def __call__(self,url):
        if not official(url) or len(self.events)>=5:raise ValueError("unapproved source or request limit")
        path=urlsplit(url).path
        if not (url==HOME or re.fullmatch(r"/calendario-definitivo-selae-\d{4}(?:-asociacion-de-hipodromos)?/?",path,re.I) or re.fullmatch(r"/wp-content/uploads/\d{4}/\d{2}/calendario-definitivo-selae-\d{4}\.pdf",path,re.I)):
            raise ValueError("unapproved calendar route")
        if self.events:time.sleep(8)
        pdf=path.lower().endswith(".pdf")
        event={"url":url};self.events.append(event)
        try:
            response=build_opener(NoRedirect()).open(Request(url,headers={"User-Agent":"LotoScan annual calendar verifier/1.0","Accept":"application/pdf" if pdf else "text/html"}),timeout=25)
        except HTTPError as exc:
            event.update(http=exc.code,error="HTTPError")
            exc.close()
            raise
        except (URLError,OSError) as exc:
            event.update(http=None,error=type(exc).__name__,reason=str(exc)[:300])
            raise
        with response:
            event["http"]=response.status
            if response.status!=200 or response.geturl()!=url or response.headers.get_content_type()!=("application/pdf" if pdf else "text/html"):
                raise ValueError("unexpected response")
            limit=8_000_000 if pdf else 2_000_000
            raw=response.read(limit+1)
            if len(raw)>limit:raise ValueError("response too large")
            event["bytes"]=len(raw)
            return raw

def cycle(existing,last,now,fetch):
    """Only candidate output; caller retains historical seasons on any error."""
    if not due(last,now):return existing,{"status":"not_due","reports":[]}
    try:
        index=fetch(HOME).decode("utf-8")
    except (OSError,ValueError) as exc:
        return existing,{"status":"source_unavailable","reports":[],"reason":str(exc)[:300],
                         "retry_not_before":(now+dt.timedelta(days=1)).isoformat()}
    out=dict(existing);reports=[]
    # Prioritize the next season so a stale current-year article cannot
    # prevent discovering the new calendar.
    for year in (now.year+1,now.year):
        try:
            known=existing.get(str(year),{}).get("fuente",{}).get("url")
            candidate,report=discover_year(index,year,fetch,known_article=known)
            if candidate is not None:
                out[str(year)],result=reconcile(existing.get(str(year)),candidate)
                report.update(result)
                if result["status"]=="review":report["candidate"]=candidate
            reports.append(report)
        except OSError as exc:
            reports.append({"year":year,"status":"source_unavailable","reason":str(exc)[:300]})
            return out,{"status":"source_unavailable","reports":reports,
                        "retry_not_before":(now+dt.timedelta(days=1)).isoformat()}
        except (ValueError,TypeError,KeyError) as exc:
            reports.append({"year":year,"status":"review","reason":str(exc)[:300]})
            # No extra requests after an uncertain source response.
            break
    return out,{"status":"observed","reports":reports}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--at",required=True)
    p.add_argument("--baseline",type=Path,required=True)
    args=p.parse_args()
    baseline=json.loads(args.baseline.read_text())
    t=Transport()
    output,report=cycle({str(baseline["temporada"]):baseline},None,dt.date.fromisoformat(args.at),t)
    report.update(mode="shadow_only",publishable=False,selae_requests=0,requests=t.events)
    print(json.dumps(report,ensure_ascii=False,indent=2))
    Path("hipica-renovacion-informe.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    # The 2027 real-source pilot specifically requires all dates to match.
    if not any(r.get("year")==baseline["temporada"] and r.get("status")=="unchanged" for r in report["reports"]):
        raise SystemExit("real calendar not independently matched")

if __name__=="__main__":main()
