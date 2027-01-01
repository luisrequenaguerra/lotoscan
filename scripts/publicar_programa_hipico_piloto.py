"""Durable program-only acquisition using the same serialized HTTP budget as V2.

The first live deployment is restricted to the December 27 meeting, after
Christmas. No draw requests, no result publication, no Cloudflare changes.
"""
import datetime as dt
import json
import os
import time
from pathlib import Path
from urllib.request import Request,build_opener
from urllib.error import HTTPError
from actualizar_evidencia_hipica import NoRedirect
from actualizar_resultados_130 import write_json
from produccion_sondeo_v2 import STATE,fresh,persist_control,load_plan_inputs
from presupuesto_sondeo_v2 import SharedBudget
from planificador_lnac_respaldo import budget_capacity
from transporte_sondeo_v2 import retry_seconds
from hipica_programa_compartido import cycle,action,INDEX,INDEX_LOTU,usable_programs
from hipica_programa_zarzuela import source_url
from hipica_programa_san_sebastian import SOURCE as SS_SOURCE
from hipica_programa_horarios import official_program_source,parse_pdf
from hipica_calendario_coordinado import local
from hipica_calendario_operativo import calendar,meetings,START,CONFIG,read
from hipica_programa_gha import configured_event,discover_program as gha_program
from hipica_programa_fbt import calendar_url as fbt_calendar_url,discover as fbt_discover
from hipica_programa_andalucia import source_config as andalucia_config,discover as andalucia_discover

CACHE=Path("datos/lotoscan/hipica/programas_piloto.json")
DAY="2026-12-27"
CAL={"version":1,"jornadas":[{"fecha":DAY,"sede":"dos_hermanas","estado":"programada_anual"}]}
def enabled(now):
    now=local(now)
    return dt.date(2026,12,23)<=now.date()<=dt.date(2026,12,27) and dt.time(11)<=now.time()<dt.time(13)

class Transport:
    def __init__(self,root,clock=time.time,sleep=time.sleep,opener=None,check=fresh,persist=persist_control,permanent=False):
        self.root=Path(root);self.clock=clock;self.sleep=sleep
        self.opener=opener or build_opener(NoRedirect()).open
        self.check=check;self.persist=persist;self.events=[];self.permanent=permanent;self.gha_programs={};self.fbt_meetings={};self.andalucia_programs={}
    def __call__(self,url,mime,headers):
        now=local(dt.datetime.fromtimestamp(self.clock(),dt.timezone.utc))
        days=[r["fecha"] for r in meetings(self.root,now,lookback=2,advance=5)] if self.permanent else ([DAY] if enabled(now) else [])
        if not days:raise OSError("no upcoming horse meeting")
        gha_events={}
        if self.permanent:
            cfg=read(self.root/CONFIG,{})
            for row in meetings(self.root,now,lookback=2,advance=5):
                day=row["fecha"]
                event=configured_event(cfg.get(day,{})) if row["sede"]=="dos_hermanas" else None
                if event:gha_events.setdefault(event,[]).append(day)
        fbt_days=[r["fecha"] for r in meetings(self.root,now,lookback=0,advance=5) if r["sede"]=="trote_balear"] if self.permanent else []
        fbt_cal_days=[day for day in fbt_days if url==fbt_calendar_url(day)]
        andalucia_indexes={}
        if self.permanent:
            cfg=read(self.root/CONFIG,{})
            for row in meetings(self.root,now,lookback=0,advance=5):
                day,venue=row["fecha"],row["sede"]
                config=andalucia_config(day,venue,cfg.get(day,{}))
                if config:andalucia_indexes.setdefault(config["index"],[]).append((day,venue,config))
        gha_day=None;gha_pdf=False;andalucia_pdf=False
        if self.permanent and url in andalucia_indexes:
            if mime!="text/html" or headers or len(andalucia_indexes[url])!=1:raise ValueError("unexpected Andalucia index request")
        elif self.permanent and url in self.andalucia_programs:
            matches=[self.andalucia_programs[url]]
            if mime!="application/pdf" or headers or matches[0] not in days:raise ValueError("unexpected Andalucia programme request")
            andalucia_pdf=True
        elif self.permanent and fbt_cal_days:
            if mime!="text/html" or headers:raise ValueError("unexpected FBT calendar request")
        elif self.permanent and url in self.fbt_meetings:
            if mime!="text/html" or headers or self.fbt_meetings[url] not in fbt_days:raise ValueError("unexpected FBT meeting request")
        elif self.permanent and url in gha_events:
            if mime!="text/html" or headers or len(gha_events[url])!=1:raise ValueError("unexpected GHA event request")
            gha_day=gha_events[url][0]
        elif self.permanent and url in self.gha_programs:
            matches=[self.gha_programs[url]]
            if mime!="application/pdf" or headers or matches[0] not in days:raise ValueError("unexpected GHA programme request")
            gha_pdf=True
        elif url==INDEX or self.permanent and url==INDEX_LOTU:
            if mime!="text/html" or headers:raise ValueError("unexpected index request")
        elif self.permanent and url==SS_SOURCE and any(r["sede"]=="san_sebastian" for r in meetings(self.root,now,lookback=0,advance=5)):
            if mime!="text/html" or headers:raise ValueError("unexpected San Sebastian request")
        elif self.permanent and url in {source_url(r["fecha"]) for r in meetings(self.root,now,lookback=2,advance=5) if r["sede"]=="madrid"}:
            if mime!="text/html" or headers:raise ValueError("unexpected venue request")
        else:
            matches=[]
            for day in days:
                try:official_program_source(url,day);matches.append(day)
                except ValueError:pass
            if len(matches)!=1:raise ValueError("unexpected program date")
            if mime!="application/pdf":raise ValueError("unexpected program request")
        if len(self.events)>=2:raise OSError("pilot request cap")
        self.check(self.root)
        # Leave at least two slots for other scheduled production work.
        state=json.loads((self.root/STATE).read_text())
        if self.events and self.clock()<state["last"]+8:self.sleep(state["last"]+8-self.clock())
        if budget_capacity(state,self.clock())[1]<3:raise OSError("shared budget reserved for production")
        budget=SharedBudget(self.root/STATE,self.clock,self.sleep)
        reserved=budget.reserve()
        if reserved!="reserved":raise OSError(reserved)
        self.persist(self.root,"LotoScan: reserve horse program HTTP",(STATE,))
        event={"url":url,"http":None};self.events.append(event)
        status=None;retry=None
        try:
            request=Request(url,headers={"User-Agent":"LotoScan official program verifier/1.0","Accept":mime,**headers})
            try:
                with self.opener(request,timeout=22) as res:
                    status=res.status;retry=res.headers.get("Retry-After")
                    allowed_mime=(mime,"application/octet-stream") if gha_pdf else (mime,)
                    if status!=200 or res.geturl()!=url or res.headers.get_content_type() not in allowed_mime:raise ValueError("unexpected source response")
                    limit=8_000_000 if mime=="application/pdf" and not gha_pdf else 2_000_000
                    raw=res.read(limit+1)
                    if len(raw)>limit:raise ValueError("oversized program response")
                    if (gha_pdf or andalucia_pdf) and not raw.startswith(b"%PDF-"):raise ValueError("invalid venue programme response")
                    if url in andalucia_indexes:
                        self.andalucia_programs.clear()
                        day,venue,config=andalucia_indexes[url][0]
                        try:self.andalucia_programs[andalucia_discover(raw,day,venue,config)]=day
                        except ValueError:pass
                    if fbt_cal_days:
                        self.fbt_meetings.clear()
                        for day in fbt_cal_days:
                            try:self.fbt_meetings[fbt_discover(raw,day,url)["source"]]=day
                            except ValueError:pass
                    if gha_day:
                        # Only the exact, uniquely advertised dated programme
                        # may be fetched next; never allow arbitrary Drive URLs.
                        self.gha_programs.clear()
                        try:self.gha_programs[gha_program(raw,url,gha_day)]=gha_day
                        except ValueError:pass
                    if url in (INDEX,INDEX_LOTU) and os.environ.get('HORSE_PROGRAM_INDEX_CAPTURE'):
                        # Public response already paid for; temporary CI artifact only.
                        try:Path(os.environ['HORSE_PROGRAM_INDEX_CAPTURE']).write_bytes(raw)
                        except OSError:print('HORSE_PROGRAM_CAPTURE unavailable',flush=True)
                    if mime=="application/pdf" and raw.startswith(b"%PDF-") and os.environ.get("HORSE_PROGRAM_PDF_CAPTURE_DIR"):
                        # Archive only the already acquired, exact dated public
                        # document; no second HTTP call for diagnosis.
                        try:
                            capture=Path(os.environ["HORSE_PROGRAM_PDF_CAPTURE_DIR"])
                            capture.mkdir(parents=True,exist_ok=True)
                            (capture/(("gha-program-" if gha_pdf else "andalucia-program-" if andalucia_pdf else "program-")+matches[0]+".pdf")).write_bytes(raw)
                        except OSError:print("HORSE_PROGRAM_PDF_CAPTURE unavailable",flush=True)
                    return status,raw,dict(res.headers.items())
            except HTTPError as exc:
                status=exc.code;retry=exc.headers.get("Retry-After")
                try:
                    if status==304 and headers:return status,None,dict(exc.headers.items())
                    raise OSError("HTTP "+str(status))
                finally:exc.close()
        finally:
            event["http"]=status
            budget.settle(status,retry)
            delay=retry_seconds(retry,self.clock())
            if delay and status not in (200,304):
                budget.control.state["until"]=max(budget.control.state["until"],self.clock()+delay)
                budget.control.save()
            self.persist(self.root,"LotoScan: settle horse program HTTP",(STATE,))

def run(root,now,fetch,check=fresh,persist=persist_control,parser=parse_pdf):
    root=Path(root);now=local(now)
    if not enabled(now):return {"status":"outside_pilot_window","requests":0,"draw_requests":0}
    check(root)
    config=json.loads((root/"datos/lotoscan/fuentes_hipicas.json").read_text())
    if config.get(DAY,{}).get("id")!=2 or config[DAY].get("venue")!="Gran Hipódromo de Andalucía":
        raise ValueError("pilot venue not configured")
    inputs=load_plan_inputs(root)
    completed=inputs[2]
    cache=json.loads((root/CACHE).read_text()) if (root/CACHE).exists() else {}
    new,report=cycle(CAL,cache,now,completed,fetch,parser,max_requests=2)
    if new!=cache:
        write_json(root/CACHE,new)
        persist(root,"LotoScan: update pilot horse program cache",(CACHE,))
    return {"status":"observed",**report,"program_dates":sorted(new),
            "programs_usable":sorted(usable_programs(CAL,new,now))}

def run_permanent(root,now,fetch,check=fresh,persist=persist_control,parser=parse_pdf):
    root=Path(root);now=local(now)
    rows=meetings(root,now,lookback=2,advance=5)
    if not rows:return {"status":"no_upcoming_meetings","requests":0}
    check(root)
    cal={"version":1,"jornadas":rows}
    completed=set(load_plan_inputs(root)[2])
    archive=json.loads((root/"resultados/hipica-complementaria.json").read_text())
    for r in rows:
        day=r["fecha"]
        if set(archive.get(day,{}).get("final",{}))!={"1","2","3","4","5"}:
            completed.discard(("QUPL",day))
    cache=json.loads((root/CACHE).read_text()) if (root/CACHE).exists() else {}
    cfg=read(root/CONFIG,{})
    gha_sources={r["fecha"]:event for r in rows if r["sede"]=="dos_hermanas"
                 and (event:=configured_event(cfg.get(r["fecha"],{})))}
    andalucia_sources={r["fecha"]:source for r in rows if (source:=andalucia_config(r["fecha"],r["sede"],cfg.get(r["fecha"],{})))}
    new,report=cycle(cal,cache,now,completed,fetch,parser,max_requests=2,secondary_sources=True,gha_sources=gha_sources,andalucia_sources=andalucia_sources)
    if new!=cache:
        write_json(root/CACHE,new)
        persist(root,"LotoScan: maintain horse program cache",(CACHE,))
    return {"status":"observed",**report,"program_dates":sorted(new)}

def main():
    root=Path(__file__).resolve().parents[1]
    now=dt.datetime.now(dt.timezone.utc)
    transport=Transport(root,permanent=True)
    report=run_permanent(root,now,transport)
    print("HIPICA_PROGRAM_PILOT",json.dumps({**report,"http":transport.events},ensure_ascii=False),flush=True)

if __name__=="__main__":main()
