"""Read-only historical direct Madrid comparison; six bounded venue requests.
No SELAE network access, no publication and no claims about release latency.
"""
import json
import hashlib
import time
from pathlib import Path
from urllib.request import build_opener,Request
from actualizar_evidencia_hipica import NoRedirect
from hipica_zarzuela_html import meeting,race

ROOT=Path(__file__).resolve().parents[1]
def main():
    fixture=json.loads((ROOT/"scripts/fixtures/hipica_zarzuela_contraste_20261129.json").read_text())
    day=fixture["date"]
    archive=json.loads((ROOT/"resultados/hipica-complementaria.json").read_text())[day]
    allowed={fixture["index"]};events=[];comparisons=[]
    def fetch(url):
        if url not in allowed or len(events)>=6:raise ValueError("unapproved request")
        if events:time.sleep(8)
        event={"url":url};events.append(event)
        req=Request(url,headers={"User-Agent":"LotoScan official race record verifier/1.0","Accept":"text/html"})
        with build_opener(NoRedirect()).open(req,timeout=20) as res:
            event["http"]=res.status
            if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!="text/html":
                raise ValueError("unexpected source response")
            raw=res.read(2_000_001)
            if len(raw)>2_000_000:raise ValueError("oversized page")
            event["sha256"]=hashlib.sha256(raw).hexdigest()
            return raw.decode(res.headers.get_content_charset() or "utf-8")
    try:
        physical=meeting(fetch(fixture["index"]),day)
        for row in fixture["races"]:
            n=row["race"];url=row["url"]
            # Exact historical mapping from previously contrasted archive.
            # Do not generalize this mapping to a future meeting.
            if physical[n]["url"]!=url:raise ValueError("historical race link changed")
            allowed.add(url)
            data=race(fetch(url),day,physical[n],url,archive["programs"][str(n)])
            mismatches=[k for k in ("order","participants","withdrawn","unclassified","winners","second") if data[k]!=archive["final"][str(n)][k]]
            comparisons.append({"race":n,"mismatches":mismatches,"withdrawn":data["withdrawn"]})
            if mismatches:raise ValueError("historical contradiction")
        report={"status":"matched","races":comparisons}
    except Exception as exc:
        report={"status":"review","reason":str(exc)[:300],"races":comparisons}
    report.update(requests=events,selae_requests=0,publishable=False)
    print(json.dumps(report,ensure_ascii=False,indent=2))
    Path("hipica-zarzuela-informe.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    if report["status"]!="matched":raise SystemExit(2)
if __name__=="__main__":main()
