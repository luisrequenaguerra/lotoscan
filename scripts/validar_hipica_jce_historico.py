"""Two bounded JCE observations; historical references are NOT SELAE identity.
No production publication, no race mapping inferred for future meetings.
"""
import json
import hashlib
import time
from pathlib import Path
from urllib.request import build_opener,Request
from actualizar_evidencia_hipica import NoRedirect,Tables
from hipica_jce_universal import extract

ROOT=Path(__file__).resolve().parents[1]
def compare(sample,html):
    # These are historical physical-race observations, not a future mapping.
    programs,records=extract(html,sample["date"],sample["venue_id"],{i:i for i in range(1,6)})
    winners=[records[i]["winners"][0] for i in range(1,6)]
    second=records[5]["second"][0]
    retired={str(i):r["withdrawn"] for i,r in records.items() if r["withdrawn"]}
    if winners!=sample["winners"] or second!=sample["second"]:
        raise ValueError("historical published combination differs")
    if "withdrawn" in sample and retired!=sample["withdrawn"]:
        raise ValueError("historical withdrawal differs")
    return {"races":5,"winners":winners,"second":second,"withdrawn":retired,
            "rosters":{str(i):len(p) for i,p in programs.items()},
            "status":"matched_reference","reference_kind":sample["reference_kind"],
            "certified_for_prizes":False,"mapping_verified":False}

def main():
    samples=json.loads((ROOT/"scripts/fixtures/hipica_jce_contraste_historico.json").read_text())["samples"]
    report={"mode":"shadow_only","selae_requests":0,"publishable":False,"samples":[]}
    for sample in samples:
        row={"date":sample["date"],"url":sample["url"]};report["samples"].append(row)
        try:
            expected=f'https://jockey-club.es/datos-de-jornada/?date={sample["date"].replace("-","")}&id={sample["venue_id"]}'
            if sample["url"]!=expected:raise ValueError("unexpected historical source")
            if len(report["samples"])>1:time.sleep(8)
            req=Request(expected,headers={"User-Agent":"LotoScan historical race verifier/1.0","Accept":"text/html"})
            with build_opener(NoRedirect()).open(req,timeout=20) as res:
                row["http"]=res.status
                if res.status!=200 or res.geturl()!=expected or res.headers.get_content_type()!="text/html":raise ValueError("unexpected response")
                raw=res.read(2_000_001)
                if len(raw)>2_000_000:raise ValueError("oversized page")
                row["sha256"]=hashlib.sha256(raw).hexdigest()
                charset=res.headers.get_content_charset() or "utf-8"
            try:html=raw.decode(charset)
            except UnicodeDecodeError:html=raw.decode("windows-1252")
            row["headings"]=Tables(html).headings[:20]
            row.update(compare(sample,html))
        except (OSError,ValueError,TypeError,KeyError) as exc:
            row.update(status="review",reason=str(exc)[:300])
            break
    print(json.dumps(report,ensure_ascii=False,indent=2))
    Path("hipica-jce-historico-informe.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    if len(report["samples"])!=len(samples) or any(r["status"]!="matched_reference" for r in report["samples"]):raise SystemExit(2)
if __name__=="__main__":main()
