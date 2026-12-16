#!/usr/bin/env python3
"""One controlled historical proof. One official program PDF, one FBT meeting.
No extra SELAE draw requests, no result publication or permanent PDF storage.
"""
import json
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import CONFIG,NoRedirect
from hipica_programa_minimo import parse_pdf,cached_metadata
from hipica_asignacion_programa import bind_program
from hipica_calendario_html import meeting_races
from investigar_calendario_hipico_html import fetch

DATE="2026-11-12"
SOURCE="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_12_11_26.pdf"
MEETING="https://federaciobaleardetrot.com/jornada.php?idPrograma=57496"

def main():
    report={"mode":"read_only","publishable":False,"selae_program_requests":0,"selae_draw_requests":0,"fbt_requests":0,"pdf_downloads":0}
    try:
        report["selae_program_requests"]=1
        req=Request(SOURCE,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"application/pdf"})
        with build_opener(NoRedirect()).open(req,timeout=25) as res:
            if res.status!=200 or res.geturl()!=SOURCE or res.headers.get_content_type()!="application/pdf":
                raise ValueError("unexpected official PDF response")
            raw=res.read(8_000_001)
        report["pdf_downloads"]=1
        meta=parse_pdf(raw,DATE,SOURCE)
        del raw
        report["program_metadata"]=meta
        cache={DATE:meta}
        reused=cached_metadata(cache,DATE,SOURCE,meta["sha256"])
        if reused!=meta or cached_metadata(cache,DATE,SOURCE,"0"*64) is not None:
            raise ValueError("cache version verification failed")
        report["cache_reuse"]="exact_version_without_network"
        report["fbt_requests"]=1
        html,digest=fetch(MEETING)
        races=meeting_races(html,DATE,meta["venue_id"],57496,include_titles=True)
        meeting={"date":DATE,"provider":"FBT","venue_id":meta["venue_id"],
                 "races":[dict(r,ordinal=i) for i,r in sorted(races.items())]}
        mapping=bind_program(reused,meeting)
        cfg=json.loads(CONFIG.read_text())[DATE]
        if [x["id"] for x in mapping["mapping"].values()]!=cfg["race_ids"]:
            raise ValueError("historical mapping mismatch")
        report.update(status="observed",mapping=mapping,meeting_sha256=digest)
    except (OSError,ValueError) as e:
        report.update(status="stopped",reason=str(e))
    print(json.dumps(report,ensure_ascii=False,indent=2))
    with open("hipica-programa-minimo-validation.json","w",encoding="utf-8") as f:
        json.dump(report,f,ensure_ascii=False,indent=2);f.write("\n")
    if report["status"]!="observed":raise SystemExit(1)
if __name__=="__main__":main()
