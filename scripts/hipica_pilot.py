"""Read-only rehearsal of the next actual horse-racing meeting.

Uses verified artifacts of the real December 10 probe and the current main
archive. Never accesses SELAE or publishes evidence; no simulated result
can certify a ticket. The date restriction is intentional for the pilot.
"""
import argparse
import datetime as dt
import json
import hashlib
import time
from pathlib import Path
from zoneinfo import ZoneInfo
from actualizar_evidencia_hipica import JCE_INDEX, fetch, preserve_final, wanted_races
from hipica_discovery import route_program
from hipica_queue import refresh, identify_program, save
from hipica_shadow_cycle import official_adapter, cycle

TARGET="2026-12-13"
TZ=ZoneInfo("Europe/Madrid")
PROGRAM_HASH="4f6615e5ae3d2126eda5993dc6cd4d1deb66a8ceeb3e8c3ebd51dee78f9634f2"
CALENDAR_HASH="b82a392917403550018c4f9d1382d9a5cac12659be09b4f7fb364dbf8ffd2c1a"

def load_cache(calendar_dir,program_dir):
    calendar_dir,program_dir=map(Path,(calendar_dir,program_dir))
    cr=json.loads((calendar_dir/"report.json").read_text())
    pr=json.loads((program_dir/"report.json").read_text())
    for report,digest in ((cr,CALENDAR_HASH),(pr,PROGRAM_HASH)):
        if report.get("results_published") is not False or report.get("control_only") is not True or not any(e.get("http")==200 and e.get("sha256")==digest for e in report["events"]):
            raise ValueError("unverified probe artifact")
    calendar=json.loads((calendar_dir/"calendar-2026.json").read_text())
    if len(calendar)!=80 or calendar.get(TARGET,{}).get("jornada")!=77 or cr["calendar"]["reference_differences"]:
        raise ValueError("calendar artifact inconsistent")
    program=(program_dir/"program-2026-12-13-cover.txt").read_text()
    route_program(program,TARGET)
    return calendar,program

def live_window(now):
    now=now.astimezone(TZ)
    day=now.date()
    return (dt.date(2026,12,13)<=day<=dt.date(2026,12,15)
            and (dt.time(8)<=now.time()<dt.time(11) and day>dt.date(2026,12,13)
                 or dt.time(15)<=now.time()<dt.time(18,30)
                 or dt.time(19)<=now.time()<dt.time(23,55)))

def fingerprint(games,baseline):
    # Reuse a successful contrast only for the same official results AND
    # published evidence snapshot. A new withdrawal or result reopens it.
    raw=json.dumps({"QUPL":games["QUPL"].get(TARGET),
                    "LOTU":games["LOTU"].get(TARGET),"evidence":baseline},
                   sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()
    return hashlib.sha256(raw).hexdigest()

def run(root,calendar,program,now,live=False,fetcher=fetch,prior=None):
    root=Path(root)
    games=json.loads((root/"resultados/selae-interfaz.json").read_text())["games"]
    archive=json.loads((root/"resultados/hipica-complementaria.json").read_text())
    config=json.loads((root/"datos/lotoscan/fuentes_hipicas.json").read_text())
    # Independently recheck the target even if the existing production
    # collector has already published it. Do not retry other historical days.
    baseline=archive.get(TARGET,{})
    shadow_archive={k:v for k,v in archive.items() if k!=TARGET}
    queue=refresh({},calendar,games,shadow_archive,now.date().isoformat(),"2026-12-06")
    queue=identify_program(queue,TARGET,program)
    route=queue[TARGET]["route"]
    report={"date":now.isoformat(),"target":TARGET,"route":route,
            "mode":"live_shadow" if live else "offline_plan","results_published":False,
            "selae_requests":0,"events":[],"production_has_evidence":bool(baseline)}
    report["input_sha256"]=fingerprint(games,baseline)
    # A previous matching, successful independent contrast stops repeated
    # venue requests; the official archive remains the source of truth.
    if live and isinstance(prior,dict) and prior.get("state") in ("shadow_evidence_validated","already_contrasted") and prior.get("input_sha256")==report["input_sha256"] and prior.get("target")==TARGET and prior.get("results_published") is False and prior.get("races")==[1,2,3,4,5]:
        report.update(state="already_contrasted",races=prior["races"],
                      comparison=prior.get("comparison"),sources=prior.get("sources",[]))
        return refresh(queue,calendar,games,archive,now.date().isoformat(),"2026-12-06"),report
    # Network only when a verified SELAE draw is already in main.
    if not live or not wanted_races(games,TARGET):
        report["state"]="awaiting_official_history" if not wanted_races(games,TARGET) else "offline_plan"
        return queue,report
    index=None
    index_error=None
    calls=[]
    def bounded_fetch(url):
        if len(calls)>=2:raise ValueError("JCE local request limit reached")
        if calls:time.sleep(8)
        calls.append(url)
        return fetcher(url)
    try:index,_=bounded_fetch(JCE_INDEX)
    except Exception as e:index_error=str(e)
    # Primary central discovery uses the official date link, not a guessed
    # ID. The already-configured GHA fallback is explicitly limited to this
    # trial, and independently checks the program/result PDFs and withdrawals.
    def adapter(date,route,g,today):
        return official_adapter(date,route,g,today,config,index,bounded_fetch)
    q,evidence,events=cycle({TARGET:queue[TARGET]}, {TARGET:calendar[TARGET]},games,
                           shadow_archive,now.isoformat(),TARGET,lambda d:program,adapter,limit=1)
    queue[TARGET]=q[TARGET]
    report["events"]=events
    report["jce_requests"]=calls
    report["index_error"]=index_error
    if TARGET in evidence:
        record=evidence[TARGET]
        try:
            preserve_final(baseline,record)
            report["state"]="shadow_evidence_validated"
            report["races"]=sorted(int(i) for i in record["final"])
            report["sources"]=record["sources"]
            report["comparison"]="agrees_with_existing_evidence" if baseline else "new_shadow_evidence"
        except ValueError as e:
            report["state"]="conflicting_existing_evidence"
            report["reason"]=str(e)
        # A shadow observation is not a permanent completion in the public app.
        queue=refresh(queue,calendar,games,archive,now.date().isoformat(),"2026-12-06")
    else:
        report["state"]="evidence_pending"
    return queue,report

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--root",required=True,type=Path)
    p.add_argument("--calendar",required=True,type=Path)
    p.add_argument("--program",required=True,type=Path)
    p.add_argument("--output",required=True,type=Path)
    p.add_argument("--live",action="store_true")
    p.add_argument("--prior",type=Path)
    args=p.parse_args()
    now=dt.datetime.now(TZ)
    # Short, date-limited recovery windows; no SELAE polling at any hour.
    if args.live and not live_window(now):
        print("HIPICA_PILOT",json.dumps({"state":"outside_trial_window","date":now.isoformat(),"selae_requests":0}))
        return
    calendar,program=load_cache(args.calendar,args.program)
    prior=None
    if args.prior and args.prior.exists():
        try:prior=json.loads(args.prior.read_text())
        except (ValueError,OSError):pass
    queue,report=run(args.root,calendar,program,now,args.live,prior=prior)
    args.output.mkdir(parents=True,exist_ok=True)
    save(args.output/"hipica-cola-sombra.json",queue)
    (args.output/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    print("HIPICA_PILOT",json.dumps(report,ensure_ascii=False))

if __name__=="__main__":main()
