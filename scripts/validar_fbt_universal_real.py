#!/usr/bin/env python3
"""Bounded live validation of FBT candidate; no changes to historical data."""
import json
import time
from actualizar_evidencia_hipica import OUT,CONFIG,HISTORY,draw_identity
from investigar_fbt_universal import download,BASE
from hipica_fbt_universal import program,result,select_mapping

def main():
    old=json.loads(OUT.read_text())["2026-11-12"]
    cfg=json.loads(CONFIG.read_text())["2026-11-12"]
    games=json.loads(HISTORY.read_text())["games"]
    jornada,winners,second=draw_identity(games,"2026-11-12")
    report={"mode":"read_only","publishable":False,"selae_requests":0,"pdf_requests":0,"attempts":0,"samples":[]}
    def fetch(ident,kind):
        if report["attempts"]>=8:
            raise ValueError("budget exhausted")
        if report["attempts"]:
            time.sleep(8)
        report["attempts"]+=1
        return download(BASE+f"verCarrera.php?idCarrera={ident}&idTipo={kind}")
    try:
        # The existing certified roster is the independent reference, not a
        # substitute for verifying assignment of future SELAE race ordinals.
        html,digest=fetch(156467,1)
        meta,p=program(html,"2026-11-12",1,156467)
        mapping=select_mapping(meta,list(range(cfg["offset"]+1,cfg["offset"]+6)))
        if list(mapping.values())!=cfg["race_ids"] or p!=old["programs"]["1"]:
            raise ValueError("independent roster or mapping mismatch")
        report["son_pardo_mapping"]=mapping
        report["son_pardo_meeting"]=meta["meeting_id"]
        report["program_sha256"]=digest
        for i,rid in mapping.items():
            html,digest=fetch(rid,3)
            m,r=result(html,"2026-11-12",1,rid,old["programs"][str(i)])
            if m["meeting_id"]!=meta["meeting_id"] or m["ordinal"]!=i+cfg["offset"] or select_mapping(m,list(range(2,7)))!=mapping:
                raise ValueError("meeting or race mapping changed")
            f=old["final"][str(i)]
            differences=[k for k in ("participants","withdrawn","unclassified","order","winners","second") if r[k]!=f[k]]
            if r["winners"]!=[winners[i-1]] or i==5 and r["second"]!=[second]:
                differences.append("SELAE")
            report["samples"].append({"race":i,"venue":"Son Pardo","sha256":digest,"differences":differences,"withdrawn":r["withdrawn"],"nonfinish_status":r["nonfinish_status"]})
            if differences:
                raise ValueError("archived result differs")
        report["son_pardo_status"]="five_races_match_archive"
        html,digest=fetch(156423,1)
        m,p=program(html,"2026-11-01",2,156423)
        html,digest2=fetch(156423,3)
        m2,r=result(html,"2026-11-01",2,156423,p)
        if m["meeting_id"]!=m2["meeting_id"] or m["ordinal"]!=m2["ordinal"] or {i:x["id"] for i,x in m["races"].items()}!={i:x["id"] for i,x in m2["races"].items()}:
            raise ValueError("Manacor meeting mismatch")
        report["manacor"]={"status":"program_and_result_consistent_not_selae_certified","meeting_id":m["meeting_id"],"races":len(m["races"]),"program_sha256":digest,"result_sha256":digest2,"participants":r["participants"],"withdrawn":r["withdrawn"],"nonfinish_status":r["nonfinish_status"]}
        report["status"]="observed"
    except (OSError,ValueError) as e:
        report.update(status="stopped",reason=str(e))
    print(json.dumps(report,ensure_ascii=False,indent=2))
    with open("hipica-fbt-validation.json","w",encoding="utf-8") as f:
        json.dump(report,f,ensure_ascii=False,indent=2)
        f.write("\n")
if __name__=="__main__":main()
