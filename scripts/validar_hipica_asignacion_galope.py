#!/usr/bin/env python3
"""One controlled historical proof; one published official PDF and one JCE page."""
import json
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import OUT,HISTORY,NoRedirect,MAX_BYTES
from hipica_asignacion_galope import parse_galope_pdf,jce_program,bind_galope
from hipica_jce_universal import extract,contrast_official

DATE="2026-12-13"
SOURCE="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202026/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_13_12_26.pdf"
JCE="https://jockey-club.es/datos-de-jornada/?date=20261213&id=2"

def download(url,mime,limit):
    req=Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":mime})
    with build_opener(NoRedirect()).open(req,timeout=25) as res:
        if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!=mime:raise ValueError("unexpected response")
        raw=res.read(limit+1);charset=res.headers.get_content_charset() or "utf-8"
    if len(raw)>limit:raise ValueError("oversized response")
    return raw,charset

def main():
    report={"mode":"read_only","publishable":False,"selae_program_requests":0,"selae_draw_requests":0,"jce_requests":0,"pdf_downloads":0}
    try:
        report["selae_program_requests"]=1
        raw,_=download(SOURCE,"application/pdf",8_000_000)
        report["pdf_downloads"]=1
        meta=parse_galope_pdf(raw,DATE,SOURCE);del raw
        report["program_metadata"]=meta
        report["jce_requests"]=1
        raw,charset=download(JCE,"text/html",MAX_BYTES)
        try:html=raw.decode(charset)
        except UnicodeDecodeError:html=raw.decode("windows-1252")
        physical=jce_program(html,DATE,meta["venue_id"])
        mapping=bind_galope(meta,physical)
        report["mapping"]=mapping
        # The candidate extractor has previously been tested offline, not on
        # the original JCE response. Verify all result fields and SELAE winners.
        p,r=extract(html,DATE,meta["venue_id"],mapping)
        old=json.loads(OUT.read_text())[DATE]
        games=json.loads(HISTORY.read_text())["games"]
        jornada=contrast_official(DATE,games,r)
        differences=[]
        for i in range(1,6):
            if p[i]!=old["programs"][str(i)]:differences.append(f"{i}:roster")
            for k in ("order","participants","withdrawn","unclassified","winners","second"):
                if r[i][k]!=old["final"][str(i)][k]:differences.append(f"{i}:{k}")
        report["differences"]=differences
        if differences:raise ValueError("historical contrast differs")
        report.update(status="observed",jornada=jornada)
    except (OSError,ValueError) as e:
        report.update(status="stopped",reason=str(e))
    print(json.dumps(report,ensure_ascii=False,indent=2))
    with open("hipica-galope-mapping-validation.json","w",encoding="utf-8") as f:json.dump(report,f,ensure_ascii=False,indent=2);f.write("\n")
    if report["status"]!="observed":raise SystemExit(1)
if __name__=="__main__":main()
