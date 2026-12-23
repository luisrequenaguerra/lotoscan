"""Production V2 nightly cycle. One serialized, bounded cycle, no retries.
Only the official fechav3 source and validated, audited publication are used.
The same shared HTTP reservation is durably pushed before every request.
"""
import argparse
import datetime as dt
import json
import os
import re
import tempfile
import time
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from hashlib import sha256
from actualizar_resultados_130 import open_once,HEADERS,MAX_BYTES,write_json
from auditar_integridad_historico import audit
from exportar_resultados_interfaz import build
from coordinador_sondeo_v2 import inventory
from calendario_variable import load as load_calendar
from preparar_calendario_inicial import seed
from calendario_deportivo_v2 import load_registry,suppress_fallback
from calendario_deportivo_json import reuse_morning_observation
from pendientes_sondeo_v2 import load,save,merge_legacy
from planificador_sondeo_v2 import plan,record_attempt,migrate,TZ,VARIABLE,FIXED,SPORTS,window,draw_day
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds
from fuente_sondeo_v2 import url,decode
from validar_sondeo_v2 import response_candidates
from publicacion_sondeo_v2 import candidate,HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import prepare,git
from persistencia_git_v2 import push_confirmed
from validar_orden_v2_cloudflare import select as select_cf
from hipica_sondeo_piloto import plan_pilot,dispatch_allowed,DAY as HORSE_PILOT_DAY
from hipica_horario_sorteo import pilot_lotu_too_early
from hipica_sondeo_operativo import plan_operativo,dispatch_allowed as operational_dispatch

STATE=Path("datos/lotoscan/control_http/estado.json")
LEDGER=Path("datos/lotoscan/sondeo_pendientes_v2.json")
LEGACY=Path("datos/lotoscan/sondeo_pendientes.json")
CALENDAR=Path("datos/lotoscan/calendario_variable.json")

def fresh(root):
    if git(root,"status","--porcelain"):raise RuntimeError("production checkout dirty")
    if git(root,"rev-parse","HEAD")!=git(root,"ls-remote","origin","refs/heads/main").split()[0]:
        raise RuntimeError("production state stale")

def persist_control(root,message,paths=(STATE,LEDGER)):
    git(root,"add","--",*[str(p) for p in paths])
    changed=set(git(root,"diff","--cached","--name-only").splitlines())
    if not changed:return
    if not changed<=set(map(str,paths)):raise RuntimeError("unexpected control paths")
    git(root,"commit","-m",message)
    push_confirmed(root)

def within_window(now):
    return window(now)!="closed"

def load_plan_inputs(root):
    """Read and validate the same archive, calendar and ledger once."""
    root=Path(root)
    legacy=read(root/LEGACY)
    records=merge_legacy(load(root/LEDGER) if (root/LEDGER).exists() else {},legacy)
    historical,completed=inventory(root)
    registry=load_registry(root)
    rows=registry["jornadas"]
    expected=dict(historical)
    def remember(k,ident):
        if k in expected and expected[k]!=ident:raise ValueError("conflicting official draw identity")
        expected[k]=ident
    for row in rows:
        if row["estado"]!="por_confirmar":
            remember((row["game_id"],row["fecha_sorteo"]),str(row["id_sorteo"]))
    for k,row in records.items():
        if row.get("observed_id"):remember(k,row["observed_id"])
    control=read(root/STATE)
    return records,historical,completed,registry,expected,control

def make_plan_from_inputs(inputs,now,force=False,limit=9,sports_only=False):
    """Pure proposal from one immutable observation; never reserve or publish."""
    now=now.astimezone(TZ)
    records,historical,completed,registry,expected,control=inputs
    expected=dict(expected)
    rows=registry["jornadas"]
    until=dt.datetime.fromtimestamp(control["until"],TZ)
    p=plan(now,records,rows,completed,historical,until,limit,force=force)
    if sports_only:
        # Supplemental runner never duplicates the general window and
        # only acts on confirmed sports schedules; use the same ledger.
        confirmed={(r["game_id"],r["fecha_sorteo"]) for r in rows
                   if r["game_id"] in ("LAQU","QGOL") and r["estado"]=="horarios_confirmados"}
        eligible=[k for k in p["targets"]+p["deferred"] if k in confirmed] if window(now)=="closed" else []
        p["targets"]=eligible[:limit];p["deferred"]=eligible[limit:];p["fallback"]=[]
        return p,expected,completed
    # Calendar confirmations are not yet a complete rolling calendar.
    # Preserve same-day coverage of all four variable games with at most
    # two unconfirmed checks (20:00 and 22:30), never speculative past dates.
    # Confirmed or previously observed draws use the normal V2 planner.
    today=draw_day(now).isoformat()
    fallback=[]
    # Protect the nightly confirmed lottery draws against optional football
    # discovery (including when a confirmed draw is in its 30-minute cooldown).
    # Retain the early discovery slot and the second check once today's fixed
    # draws are published. Never suppress a confirmed or observed sports draw;
    # horse schedules and their separate lane are deliberately unchanged.
    fixed_pending=now.time()>=dt.time(21,30) and any(
        g in FIXED and d==today and (g,d) not in completed
        and dt.date.fromisoformat(d).weekday() in FIXED[g]
        for g,d in p["records"])
    # No speculative daily checks during morning recovery or after midnight.
    if window(now)=="night" and now.time()>=dt.time(20) and now>=until:
        for g in sorted(VARIABLE):
            k=(g,today)
            if k in completed or k in expected:continue
            if not force and pilot_lotu_too_early(now,g,today):
                p["held"][k]="before_lototurf_ball_draw_margin"
                continue
            if suppress_fallback(registry,g,today,completed,historical):
                p["held"][k]="calendar_gap_covered"
                continue
            row=p["records"].get(k)
            if fixed_pending and g in SPORTS and (not row or not set(row["evidence"])-{"legacy","daily_fallback"}):
                p["held"][k]="confirmed_fixed_priority"
                continue
            if row:
                if set(row["evidence"])-{"legacy","daily_fallback"}:continue
                last=dt.datetime.fromisoformat(row["last_attempt"]).astimezone(TZ) if row["last_attempt"] else None
                if last and (now-last<dt.timedelta(minutes=30) or last.time()>=dt.time(22,30) or (now.time()<dt.time(22,30) and not (today>="2026-12-23" and g in ("LOTU","QUPL") and last.date()==now.date() and last.time()<dt.time(20)))):
                    continue
            else:
                row=migrate({g:[today]})[k]
                row["evidence"]=[]
                p["records"][k]=row
            if "daily_fallback" not in row["evidence"]:row["evidence"].append("daily_fallback")
            fallback.append(k)
    space=max(0,limit-len(p["targets"]))
    p["targets"]+=fallback[:space]
    p["deferred"]+=fallback[space:]
    for k in fallback:p["held"].pop(k,None)
    p["fallback"]=fallback
    return p,expected,completed

def make_plan(root,now,force=False,limit=9,sports_only=False):
    return make_plan_from_inputs(load_plan_inputs(root),now,force,limit,sports_only)

def summary_plan(p):
    return {"targets":p["targets"],"deferred":p["deferred"],"fallback":p["fallback"],
            "held":[{"game":g,"date":day,"reason":v} for (g,day),v in sorted(p["held"].items())]}

def run_cycle(root,out,*,force=False,read_only=False,plan_only=False,at=None,
              clock=time.time,sleep=time.sleep,opener=open_once,limit=9,sports_only=False,
              cloudflare_source='',cloudflare_keys='',cloudflare_lane='',horse_pilot=False,horse_permanent=False):
    root=Path(root).resolve();out=Path(out).resolve()
    if out==root or root in out.parents:raise ValueError("output must be outside checkout")
    out.mkdir(parents=True,exist_ok=True)
    now=at or dt.datetime.fromtimestamp(clock(),TZ)
    if now.utcoffset() is None:raise ValueError("timezone required")
    report={"mode":"plan_only" if plan_only else "live","python":__import__("sys").version.split()[0],
            "date":now.isoformat(),"published":False,"rows":[],"real_http":0}
    def report_now():write_json(out/"informe.json",report)
    report_now()
    cf=bool(cloudflare_source or cloudflare_keys or cloudflare_lane)
    if cf and (force or read_only or plan_only):
        report.update(state="cloudflare_denied",gate="invalid_input")
        print("V2_ENTRY_GATE",json.dumps({"allow":False,"reason":"invalid_input"}),flush=True)
        report_now();return report
    if (horse_pilot or horse_permanent) and (cf or force or sports_only or horse_pilot and horse_permanent):
        raise ValueError("pilot incompatible with other dispatch modes")
    if not plan_only:fresh(root)
    if cf:sports_only=cloudflare_lane=="sports"
    cf_horse=cf and cloudflare_lane=="horse"
    horse_mode=horse_pilot or horse_permanent or cf_horse
    if horse_mode:
        inputs=load_plan_inputs(root)
        baseline,_,_=make_plan_from_inputs(inputs,now,limit=limit,sports_only=window(now)=="closed")
        p,expected,completed=(plan_operativo if horse_permanent or cf_horse else plan_pilot)(root,inputs,now,baseline,limit)
    else:
        p,expected,completed=make_plan(root,now,force,limit,sports_only=sports_only)
    if cf:
        chosen,reason=select_cf(root,now,git(root,"rev-parse","HEAD"),cloudflare_source,cloudflare_keys,cloudflare_lane,p)
        print("V2_ENTRY_GATE",json.dumps({"allow":bool(chosen),"reason":reason,"targets":chosen or []}),flush=True)
        report["gate"]=reason
        if not chosen:
            report.update(state="cloudflare_denied")
            report_now();return report
        # The exact validated subset is the only one eligible for live HTTP.
        p["targets"]=chosen
        p["fallback"]=[k for k in p["fallback"] if k in chosen]
    records=p["records"]
    report.update(summary_plan(p),window=window(now),draw_day=draw_day(now).isoformat())
    if plan_only:
        report["state"]="plan_only";report_now();return report
    if horse_mode and not p["targets"]:
        report["state"]="no_due_targets";report_now();return report
    if not horse_mode and (not (force or within_window(now) or p["targets"]) or sports_only and window(now)!="closed"):
        report["state"]="outside_window";report_now();return report
    if audit(root/HISTORY)["errores"] or build(root)!=read(root/INTERFACE):
        raise RuntimeError("baseline audit/export mismatch")
    entries=[]
    stop=None
    for game,day in p["targets"]:
        k=(game,day)
        if horse_mode and not (operational_dispatch if horse_permanent or cf_horse else dispatch_allowed)(root,dt.datetime.fromtimestamp(clock(),TZ),k):
            stop="pilot_recheck_deferred";break
        if not horse_mode and not force and (window(dt.datetime.fromtimestamp(clock(),TZ))!=window(now) or window(now)=="closed" and (game not in ("LAQU","QGOL") or "confirmed_calendar" not in records[k]["evidence"])):
            stop="outside_window";break
        fresh(root)
        budget=SharedBudget(root/STATE,clock,sleep)
        reserved=budget.reserve()
        row={"game":game,"date":day,"state":reserved,"attempts":0}
        report["rows"].append(row)
        if reserved!="reserved":
            stop=reserved;report_now();break
        # Commit before the provider call. If Git fails, no request is dispatched.
        record_attempt(records,k,dt.datetime.fromtimestamp(clock(),TZ),1,"temporary_error")
        save(root/LEDGER,records)
        persist_control(root,"LotoScan V2: reserve HTTP request and pending draw")
        row.update(attempts=1,url=url(game,day))
        report["real_http"]+=1
        status=None;retry=None;raw=None
        outcome="temporary_error"
        calendar_update=None
        try:
            try:
                with opener(Request(row["url"],headers=HEADERS),timeout=22) as response:
                    status=response.status
                    retry=response.headers.get("Retry-After")
                    if status==200:raw=response.read(MAX_BYTES+1)
            except HTTPError as exc:
                status=exc.code
                retry=exc.headers.get("Retry-After") if exc.headers else None
                exc.close()
            except OSError as exc:row["error"]=type(exc).__name__
            row.update(http=status,retry_after=retry)
            if status!=200 or raw is None or len(raw)>MAX_BYTES:
                outcome="access_denied" if status in (403,406,429) else "temporary_error"
                stop="access_denied" if outcome=="access_denied" else "transport_error"
                row["state"]=stop
            else:
                (out/(game+"-"+day+".json")).write_bytes(raw)
                row["sha256"]=sha256(raw).hexdigest()
                try:
                    payload,_=decode(raw,game,day)
                    # Preserve evidence of a uniquely identified incomplete draw.
                    observed=[x for x in payload if isinstance(x,dict) and x.get("game_id")==game and str(x.get("fecha_sorteo",""))[:10]==day]
                    if len(observed)==1:
                        ident=str(observed[0].get("id_sorteo",""))
                        if re.fullmatch(r"[0-9]{6,20}",ident) and expected.get(k,ident)==ident:
                            if "observed_response" not in records[k]["evidence"]:
                                records[k]["evidence"].append("observed_response")
                            records[k]["observed_id"]=ident
                            expected[k]=ident
                    # Only reuse a successfully decoded, identity-consistent
                    # sports observation. The result validator remains independent.
                    if not read_only and not force and game in ("LAQU","QGOL") and len(observed)==1:
                        seen_id=str(observed[0].get("id_sorteo",""))
                        if expected.get(k)==seen_id:
                            calendar_update=reuse_morning_observation(
                                load_registry(root),game,day,raw,dt.datetime.fromtimestamp(clock(),TZ))
                    result=candidate(root,raw,game,day,expected.get(k))
                    row.update(state=result["state"],errors=result.get("errors",[]))
                    if result["state"]=="staged_only":
                        item,errors=response_candidates(payload,game,day,expected.get(k))
                        if errors:raise ValueError("candidate validation mismatch")
                        row["draw_id"]=str(item["id_sorteo"])
                        entries.append((game,day,raw,expected.get(k)))
                        outcome="publication_pending"
                    else:
                        outcome="incomplete"
                        if "draw_not_confirmed" in row["errors"]:outcome="no_draw_unconfirmed"
                        if result["state"]=="identity_conflict" or any(e in ("identity_mismatch","draw_id_mismatch","ambiguous_draw") for e in row["errors"]):
                            outcome="identity_error"
                except (ValueError,TypeError,KeyError,OSError) as exc:
                    row.update(state="rejected",errors=[str(exc)])
                    outcome="incomplete"
        finally:
            budget.settle(status,retry)
            delay=retry_seconds(retry,clock())
            if delay and status!=200:
                budget.control.state["until"]=max(budget.control.state["until"],clock()+delay)
                budget.control.save()
            records[k]["status"]=outcome
            save(root/LEDGER,records)
            paths=(STATE,LEDGER)
            if calendar_update is not None:
                write_json(root/CALENDAR,calendar_update)
                paths+=(CALENDAR,)
                row["calendar_reused"]=True
            # Keep diagnostic evidence even when the subsequent Git write fails.
            row["settlement_persisted"]=False
            report_now()
            print("V2_HTTP_RECEIPT",json.dumps({"game":game,"date":day,"http":status,"retry_after":retry,"state":row["state"]},ensure_ascii=False),flush=True)
            persist_control(root,"LotoScan V2: settle HTTP request and pending draw",paths)
            row["settlement_persisted"]=True
            print("V2_RESULT",json.dumps(row,ensure_ascii=False),flush=True)
            report_now()
        if stop:break
    if entries and not read_only:
        fresh(root)
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/"candidate"
            txn=prepare(root,entries,dest)
            if txn["changed"]:
                git(root,"fetch",str(dest),"HEAD")
                git(root,"merge","--ff-only","FETCH_HEAD")
            if audit(root/HISTORY)["errores"] or build(root)!=read(root/INTERFACE):
                raise RuntimeError("final audit/export failed")
            after=read(root/INTERFACE)
            for game,day,_,_ in entries:
                if day not in after["games"][game]:raise RuntimeError("publication missing")
                records[(game,day)]["status"]="published_complete"
                if "historical_identity" not in records[(game,day)]["evidence"]:
                    records[(game,day)]["evidence"].append("historical_identity")
            save(root/LEDGER,records)
            legacy=read(root/LEGACY)
            done=completed|{(g,d) for g,d,_,_ in entries}
            cleaned={g:[d for d in dates if (g,d) not in done] for g,dates in legacy.items()}
            if cleaned!=legacy:write_json(root/LEGACY,cleaned)
            if txn["changed"]:
                git(root,"add","--",str(LEDGER),str(LEGACY))
                git(root,"commit","--amend","--reset-author","-m","LotoScan V2: publish validated official results")
                push_confirmed(root)
            else:persist_control(root,"LotoScan V2: close published pending draws",(LEDGER,LEGACY))
            draws=txn["draws"]
            for draw in draws:draw["source"].update(mode="live",live_verified=True)
            report.update(published=True,count=txn["count"],draws=draws,commit=git(root,"rev-parse","HEAD"))
    report["state"]=stop or ("published" if report["published"] else "read_only" if read_only else "no_validated_candidates" if report["rows"] else "no_due_targets")
    report["blocked_until"]=read(root/STATE)["until"]
    report_now()
    return report

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",default=str(Path(__file__).resolve().parents[1]))
    parser.add_argument("--output",required=True)
    parser.add_argument("--forzar",action="store_true")
    parser.add_argument("--solo-lectura",action="store_true")
    parser.add_argument("--solo-plan",action="store_true")
    parser.add_argument("--solo-deportivos",action="store_true",help="Only confirmed sports slots outside general windows")
    parser.add_argument("--piloto-hipico",action="store_true",help="Protected December 27 supplemental pilot only")
    parser.add_argument("--hipica",action="store_true",help="Permanent calendar-driven horse operations")
    parser.add_argument("--at",help="ISO timestamp, only with --solo-plan")
    a=parser.parse_args()
    if a.at and not a.solo_plan:parser.error("--at is plan-only")
    report=run_cycle(a.root,a.output,force=a.forzar,read_only=a.solo_lectura,
                     plan_only=a.solo_plan,at=dt.datetime.fromisoformat(a.at) if a.at else None,
                     sports_only=a.solo_deportivos,horse_pilot=a.piloto_hipico,horse_permanent=a.hipica,cloudflare_source=os.environ.get('V2_CF_SOURCE',''),
                     cloudflare_keys=os.environ.get('V2_CF_KEYS',''),cloudflare_lane=os.environ.get('V2_CF_LANE',''))
    print("V2_SUMMARY",json.dumps(report,ensure_ascii=False),flush=True)
    if report["state"] in ("access_denied","transport_error"):raise SystemExit(2)

if __name__=="__main__":main()
