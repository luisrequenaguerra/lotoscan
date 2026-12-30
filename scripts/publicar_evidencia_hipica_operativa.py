"""Autonomous evidence publication. No SELAE calls; retain certified GHA route.

A complete independently mapped roster and matching official winning results
are mandatory. Unknown source formats remain pending, never guessed.
"""
import datetime as dt
import hashlib
import json
import re
import time
from pathlib import Path
from urllib.parse import urlsplit,urljoin
from urllib.request import Request,build_opener
from actualizar_evidencia_hipica import NoRedirect,collect,draw_identity,wanted_races,preserve_final
from actualizar_resultados_130 import write_json
from hipica_calendario_operativo import meetings,metadata,CONFIG,read
from hipica_calendario_coordinado import local
from hipica_fuentes_hibridas import jce_candidate,fbt_mapping,fbt_candidate
from hipica_calendario_html import fbt_catalog,resolve_day
from evidencia_gha_pdf import Links,event_url,discover,collect_gha,fetch as gha_fetch
from hipica_asignacion_galope import jce_program,bind_galope
from hipica_programa_horarios import official_program_source
from hipica_zarzuela_html import meeting as madrid_meeting,race as madrid_race,HOST as MADRID
from hipica_fuentes_hibridas import verify

OUT=Path("resultados/hipica-complementaria.json")
HISTORY=Path("resultados/selae-interfaz.json")
STATE=Path("datos/lotoscan/hipica/evidencia_operativa.json")
GHA="https://www.granhipodromodeandalucia.es/"
FBT="https://federaciobaleardetrot.com/"
JCE="https://jockey-club.es/"
VENUES={("JCE",1):"Hipódromo de La Zarzuela",("JCE",2):"Gran Hipódromo de Andalucía",
        ("JCE",3):"Hipódromo de San Sebastián",("JCE",6):"Hipódromo de Pineda",
        ("JCE",10):"Hipódromo de Sanlúcar de Barrameda",
        ("FBT",1):"Hipódromo de Son Pardo",("FBT",2):"Hipódromo de Manacor"}

class Transport:
    def __init__(self):self.urls=[];self.last=0;self.cache={}
    def reserve(self,url):
        if len(self.urls)>=18:raise OSError("venue request budget exhausted")
        delay=8-(time.monotonic()-self.last)
        if self.urls and delay>0:time.sleep(delay)
        self.last=time.monotonic();self.urls.append(url)
    def html(self,url):
        u=urlsplit(url)
        if u.scheme!="https" or u.fragment or u.netloc not in ("www.granhipodromodeandalucia.es","jockey-club.es","federaciobaleardetrot.com","www.hipodromodelazarzuela.es"):
            raise ValueError("unapproved venue URL")
        if url in self.cache:return self.cache[url]
        self.reserve(url)
        with build_opener(NoRedirect()).open(Request(url,headers={"User-Agent":"LotoScan race-results checker/1.0","Accept":"text/html"}),timeout=20) as res:
            if res.status!=200 or res.geturl()!=url or res.headers.get_content_type()!="text/html":raise ValueError("unexpected venue response")
            raw=res.read(2_000_001);charset=res.headers.get_content_charset() or "utf-8"
        if len(raw)>2_000_000:raise ValueError("oversized venue response")
        try:html=raw.decode(charset)
        except UnicodeDecodeError:html=raw.decode("windows-1252")
        self.cache[url]=(html,hashlib.sha256(raw).hexdigest())
        return self.cache[url]
    def gha(self,url,kind,day):
        if kind=="event":
            # Use original raw bytes so Drive provenance hashes remain exact.
            if url in self.raw_events:return self.raw_events[url]
        self.reserve(url)
        return gha_fetch(url,kind,day)
    raw_events=None

def provenance(meta,mapping,**extra):
    return {"kind":"official_program_mapping","date":meta["date"],"provider":meta["provider"],
            "venue_id":meta["venue_id"],"program_url":meta["source"],"program_sha256":meta["sha256"],
            "mapping":mapping,**extra}

def assemble(meta,day,candidate,sources,urls,today):
    return {"date":day,"season":int(day[:4]),"jornada":candidate["jornada"],
            "venue":VENUES[(meta["provider"],meta["venue_id"])],"programs":candidate["programs"],
            "withdrawals":[],"sources":[{"kind":"program","url":meta["source"],"sha256":meta["sha256"],"races":list(range(1,6))},*sources],
            "final":{i:dict(r,status="final",method="race",source=urls[i],confirmed=today) for i,r in candidate["final"].items()}}

def jce(meta,day,games,archive,today,t):
    url=JCE+"datos-de-jornada/?date="+day.replace("-","")+"&id="+str(meta["venue_id"])
    html,digest=t.html(url)
    try:out=jce_candidate(meta,day,html,games,archive)
    except ValueError as exc:
        # Only an absent/incomplete results table permits the venue fallback.
        # A conflicting official winner or roster must not be bypassed.
        if meta["venue_id"]!=1 or str(exc)!="incomplete mapped races":raise
        return madrid(meta,day,html,games,archive,today,t)
    p=provenance(meta,out["mapping"])
    sources=[{"kind":"race_program","url":url,"sha256":digest,"races":list(range(1,6)),"provenance":p},
             {"kind":"race_result","url":url,"sha256":digest,"races":sorted(out["final"]),"provenance":p}]
    return assemble(meta,day,out,sources,{i:url for i in out["final"]},today)

def madrid(meta,day,jce_html,games,archive,today,t):
    physical=jce_program(jce_html,day,1)
    jmap=bind_galope(meta,physical)
    programs={i:physical[j]["roster"] for i,j in jmap.items()}
    index=MADRID+"/carreras/jornada/"+day.replace("-","")
    html,_=t.html(index)
    rows=madrid_meeting(html,day)
    mapping=bind_galope(meta,rows)
    results={};urls={};sources=[]
    for i in sorted(wanted_races(games,day)):
        row=rows[mapping[i]];url=row["url"];raw,h=t.html(url)
        results[i]=madrid_race(raw,day,row,url,programs[i]);urls[i]=url
        sources.append({"kind":"race_result","url":url,"sha256":h,"races":[i]})
    out=verify(day,programs,results,games,archive)
    return assemble(meta,day,out,sources,urls,today)

def madrid_reviewed(day,cfg,games,archive,today,t):
    # A dated, manually reviewed SELAE program is an independent roster,
    # not a guessed mapping or an inference from the winning combination.
    ref=cfg["reviewed_program"]
    if (cfg.get("id"),cfg.get("venue"),cfg.get("kind"),ref.get("date"),ref.get("provider"),ref.get("venue_id"))!=(1,"Hipódromo de La Zarzuela","jce",day,"JCE",1):
        raise ValueError("reviewed Madrid identity mismatch")
    official_program_source(ref["source"],day)
    if ref.get("reviewed_on")!=day or cfg.get("sources")!=[{"kind":"program","url":ref["source"],"races":[1,2,3,4,5]}]:
        raise ValueError("reviewed program provenance missing")
    if set(cfg["programs"])!={"1","2","3","4","5"}:raise ValueError("reviewed roster incomplete")
    programs={int(i):v for i,v in cfg["programs"].items()}
    for v in programs.values():
        if not v or v!=sorted(set(v)) or any(type(n) is not int or not 1<=n<=20 for n in v):raise ValueError("invalid reviewed roster")
    index=MADRID+"/carreras/jornada/"+day.replace("-","")
    if cfg.get("calendar_source")!=index:raise ValueError("reviewed meeting URL mismatch")
    html,_=t.html(index)
    rows=madrid_meeting(html,day)
    mapping=bind_galope(ref,rows)
    if any(rows[mapping[r["ordinal"]]]["time"]!=r["time"] for r in ref["races"]):
        raise ValueError("reviewed race time conflict")
    results={};urls={};sources=list(cfg["sources"])
    for i in sorted(wanted_races(games,day)):
        row=rows[mapping[i]];url=row["url"];raw,h=t.html(url)
        results[i]=madrid_race(raw,day,row,url,programs[i])
        urls[i]=url;sources.append({"kind":"race_result","url":url,"sha256":h,"races":[i]})
    out=verify(day,programs,results,games,archive)
    return {"date":day,"season":int(day[:4]),"jornada":out["jornada"],"venue":cfg["venue"],
            "programs":programs,"sources":sources,"withdrawals":[],
            "final":{i:dict(r,status="final",method="race",source=urls[i],confirmed=today) for i,r in out["final"].items()}}

def fbt(meta,day,games,archive,today,t):
    calendar=FBT+"calendarioCarreras.php?anyo="+day[:4]
    html,ch=t.html(calendar)
    selected=resolve_day(fbt_catalog(html,int(day[:4])),day,meta["venue_id"])
    if selected["status"]!="candidate_only":raise ValueError("FBT meeting not uniquely advertised")
    meeting_id=selected["meeting"]["meeting_id"]
    meeting=FBT+"jornada.php?idPrograma="+str(meeting_id)
    mh,mhash=t.html(meeting)
    mapping=fbt_mapping(meta,day,html,mh,meeting_id)
    proof=provenance(meta,mapping["mapping"],meeting_id=meeting_id,meeting_sha256=mhash,calendar_sha256=ch)
    pp={};rp={};sources=[];urls={}
    for i in sorted(wanted_races(games,day)):
        rid=mapping["mapping"][i]["id"]
        for kind,num,pages in (("race_program",1,pp),("race_result",3,rp)):
            url=FBT+f"verCarrera.php?idCarrera={rid}&idTipo={num}"
            pages[i],digest=t.html(url)
            sources.append({"kind":kind,"url":url,"sha256":digest,"races":[i],"provenance":proof})
            if num==3:urls[i]=url
    out=fbt_candidate(meta,day,mapping,pp,rp,games,archive)
    return assemble(meta,day,out,sources,urls,today)

def gha_event(day,t):
    month=GHA+"?eventDate="+day[:7]+"&eventDisplay=month&post_type=tribe_events&tribe_events_cat=carreras-de-caballos"
    html,_=t.html(month)
    links=sorted({urljoin(month,u) for u,label in Links(html).anchors if event_url(urljoin(month,u)) and "jornada" in label.casefold()})
    if not links or len(links)>8:raise ValueError("GHA monthly event list absent or ambiguous")
    matches=[]
    for event in links:
        # Exact official links and the dated result/program pair, not ordinal guess.
        t.reserve(event)
        raw=gha_fetch(event,"event",day)
        try:discover(raw.decode("utf-8"),event,day)
        except ValueError:continue
        matches.append((event,raw))
    if len(matches)!=1:raise ValueError("GHA dated documents not uniquely advertised")
    event,raw=matches[0]
    t.raw_events={event:raw}
    return event

def gha(meta,day,cfg,games,archive,today,t):
    event=cfg.get("calendar_source") if cfg else None
    t.raw_events={}
    if not event:event=gha_event(day,t)
    config={**(cfg or {}),"calendar_source":event}
    programs,results,sources,urls=collect_gha(day,config,fetcher=t.gha)
    for i,roster in config.get("programs",{}).items():
        if programs[int(i)]!=roster:raise ValueError("configured GHA roster differs")
    for n in config.get("withdrawals",[]):
        if n["horse"] not in results[n["race"]]["withdrawn"]:raise ValueError("GHA withdrawal conflict")
    out=verify(day,programs,results,games,archive)
    record={"date":day,"season":int(day[:4]),"jornada":out["jornada"],"venue":"Gran Hipódromo de Andalucía",
            "programs":programs,"sources":sources+config.get("sources",[]),"withdrawals":config.get("withdrawals",[]),
            "final":{i:dict(r,status="final",method="race",source=urls[i],confirmed=today) for i,r in out["final"].items()}}
    return record

def collect_date(root,row,now,games,archive,cfg,t):
    day=row["fecha"];today=local(now).date().isoformat()
    meta=metadata(root,row,now,require_same_day=False)
    if row["sede"]=="dos_hermanas":
        try:return gha(meta,day,cfg,games,archive,today,t)
        except ValueError as exc:
            # Fallback only if the documents themselves are missing; not if
            # published evidence contradicts the program or official results.
            if not meta or str(exc) not in ("GHA dated documents not uniquely advertised","GHA monthly event list absent or ambiguous","GHA RESULTADOS unavailable or ambiguous","GHA PARTICIPANTES-DEFINITIVOS unavailable or ambiguous"):raise
            return jce(meta,day,games,archive,today,t)
    if meta:
        return jce(meta,day,games,archive,today,t) if meta["provider"]=="JCE" else fbt(meta,day,games,archive,today,t)
    if cfg:
        try:return collect(day,cfg,games,today,fetcher=t.html)
        except ValueError as exc:
            if row["sede"]!="madrid" or not cfg.get("reviewed_program") or str(exc)!="five program and final result tables required":raise
            return madrid_reviewed(day,cfg,games,archive,today,t)
    raise ValueError("awaiting validated official program")

def run(root,now,persist,transport_factory=Transport):
    root=Path(root);now=local(now)
    games=read(root/HISTORY,{})["games"];archive=read(root/OUT,{})
    configs=read(root/CONFIG,{})
    state=read(root/STATE,{})
    events=[]
    for row in meetings(root,now):
        day=row["fecha"];needed=wanted_races(games,day)
        old=archive.get(day,{})
        if not needed-{int(k) for k in old.get("final",{})}:continue
        previous=state.get(day,{})
        if previous.get("retry_at") and now<local(previous["retry_at"]):continue
        # Persist an attempt before remote work, including interruption recovery.
        state[day]={"retry_at":(now+dt.timedelta(hours=1)).isoformat(),"status":"started"}
        write_json(root/STATE,state);persist(root,"LotoScan: reserve horse evidence attempt",(STATE,))
        t=transport_factory()
        try:
            draw_identity(games,day)
            record=collect_date(root,row,now,games,archive,configs.get(day),t)
            preserve_final(old,record)
            archive[day]=record
            write_json(root/OUT,archive)
            state[day]={"status":"validated"}
            write_json(root/STATE,state)
            persist(root,"LotoScan: publish verified horse evidence",(STATE,OUT))
            events.append({"date":day,"status":"validated","races":sorted(record["final"]),"requests":len(t.urls)})
        except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:
            state[day].update(status="pending",reason=str(exc)[:240])
            write_json(root/STATE,state)
            persist(root,"LotoScan: defer unavailable horse evidence",(STATE,))
            events.append({"date":day,"status":"pending","reason":str(exc)[:240],"requests":len(t.urls)})
        # Bound total independent-venue calls to one meeting per invocation.
        break
    return events

def main():
    from produccion_sondeo_v2 import fresh,persist_control
    root=Path(__file__).resolve().parents[1]
    fresh(root)
    print("HIPICA_EVIDENCE",json.dumps(run(root,dt.datetime.now(dt.timezone.utc),persist_control),ensure_ascii=False),flush=True)

if __name__=="__main__":main()
