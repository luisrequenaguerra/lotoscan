"""Bounded Manacor structural validation (NOT a SELAE meeting mapping).
Reuse already validated historical seed, follow only advertised race links.
"""
import json
import time
from pathlib import Path
from investigar_fbt_universal import download,BASE
from hipica_fbt_universal import program,result
DAY="2026-11-01"
SEED=156423

def run(fetch):
    report={"date":DAY,"venue":"Manacor","mode":"shadow_only","selae_requests":0,
            "publishable":False,"certified_for_prizes":False,"samples":[]}
    first,digest=fetch(SEED,1)
    meta,roster=program(first,DAY,2,SEED)
    ids={i:v["id"] for i,v in meta["races"].items()}
    report.update(meeting_id=meta["meeting_id"],physical_races=len(ids))
    # Three physical races spread over the observed meeting. No assumption
    # these were part of the five SELAE races.
    picks=sorted({meta["ordinal"],len(ids)//2,len(ids)})
    for n in picks:
        rid=ids[n]
        if rid==SEED:p,sha,m=roster,digest,meta
        else:
            html,sha=fetch(rid,1)
            m,p=program(html,DAY,2,rid)
        html,sha2=fetch(rid,3)
        m2,r=result(html,DAY,2,rid,p)
        for x in (m,m2):
            if x["meeting_id"]!=meta["meeting_id"] or x["ordinal"]!=n or {i:v["id"] for i,v in x["races"].items()}!=ids:
                raise ValueError("physical meeting identity conflict")
        report["samples"].append({"ordinal":n,"id":rid,"program_sha256":sha,"result_sha256":sha2,
            "roster":p,"participants":r["participants"],"withdrawn":r["withdrawn"],"nonfinish_status":r["nonfinish_status"]})
    report["status"]="structural_match"
    return report

def main():
    attempts=[]
    def fetch(ident,kind):
        if len(attempts)>=6:raise ValueError("request budget exhausted")
        if attempts:time.sleep(8)
        attempts.append({"id":ident,"kind":kind})
        return download(BASE+f"verCarrera.php?idCarrera={ident}&idTipo={kind}")
    try:report=run(fetch)
    except (OSError,ValueError,TypeError,KeyError) as e:
        report={"status":"review","reason":str(e)[:300],"publishable":False,"selae_requests":0}
    report["requests"]=attempts
    print(json.dumps(report,ensure_ascii=False,indent=2))
    Path("hipica-manacor-informe.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    if report["status"]!="structural_match":raise SystemExit(2)
if __name__=="__main__":main()
