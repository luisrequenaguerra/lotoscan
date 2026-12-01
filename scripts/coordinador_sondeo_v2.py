"""Offline orchestration. No live transport, no production mutation."""
import datetime as dt
import json
import shutil
import tempfile
from pathlib import Path
from planificador_sondeo_v2 import plan,record_attempt,TZ
from pendientes_sondeo_v2 import merge_legacy,encode
from calendario_variable import load as load_calendar
from preparar_calendario_inicial import seed
from transporte_sondeo_v2 import OfflineTransport,Simulation
from publicacion_sondeo_v2 import candidate,HISTORY,INTERFACE
from validar_sondeo_v2 import validate
from fuente_sondeo_v2 import GAMES,url
from sondeo_nocturno_selectivo import plan as legacy_plan
from transaccion_sondeo_v2 import prepare

def read(p):return json.loads(p.read_text(encoding="utf-8"))

def inventory(root):
    interface=read(root/INTERFACE)["games"]
    historical={}; completed=set()
    for g in sorted(GAMES):
        for p in (root/HISTORY/g).glob("*/actual.json"):
            raw=read(p);day=str(raw["fecha_sorteo"])[:10];ident=str(raw["id_sorteo"])
            if raw["game_id"]!=g or p.parent.name!=ident:raise ValueError("archive identity")
            k=(g,day)
            if k in historical:raise ValueError("ambiguous historical date")
            historical[k]=ident
            entry=interface[g].get(day)
            if entry and entry["draw"]["id_sorteo"]==ident and not validate(raw,g,day,ident):
                from publicacion_sondeo_v2 import normalized
                if entry==normalized(raw):completed.add(k)
    return historical,completed

def run(root,now,responses,clock,sleep,budget=9,force=False,records=None,destination=None,http_snapshot=None):
    root=Path(root);base=root/"datos/lotoscan"
    legacy=read(base/"sondeo_pendientes.json")
    records=merge_legacy(records or {},legacy)
    historical,completed=inventory(root)
    cal=base/"calendario_variable.json"
    rows=load_calendar(cal) if cal.exists() else seed()["jornadas"]
    expected=dict(historical)
    for row in rows:
        if row["estado"]=="por_confirmar":continue
        k=(row["game_id"],row["fecha_sorteo"]);ident=str(row["id_sorteo"])
        if k in expected and expected[k]!=ident:raise ValueError("calendar identity conflict")
        expected[k]=ident
    old_http=base/"control_http/estado.json"
    with tempfile.TemporaryDirectory(prefix="v2-run-") as tmp:
        state=Path(tmp)/"http.json"
        if http_snapshot is None:shutil.copy2(old_http,state)
        else:state.write_text(json.dumps(http_snapshot),encoding="utf-8")
        transport=OfflineTransport(state,Simulation(responses),clock,sleep,budget)
        until=dt.datetime.fromtimestamp(transport.control.state["until"],TZ)
        p=plan(now,records,rows,completed,historical,until,budget,force=force)
        results=[]; entries=[]
        for target in p["targets"]:
            g,d=target
            raw,net=transport.request(url(g,d))
            outcome="temporary_error"
            result=None
            if net["state"]=="access_denied":outcome="access_denied"
            elif raw is not None:
                try:
                    result=candidate(root,raw,g,d,expected.get(target))
                    if result["state"]=="staged_only":entries.append((g,d,raw,expected.get(target)))
                    outcome={"staged_only":"publication_pending","identity_conflict":"identity_error","protected":"incomplete","rejected":"incomplete"}[result["state"]]
                    if "draw_not_confirmed" in result.get("errors",[]):outcome="no_draw_unconfirmed"
                    if any(e in ("identity_mismatch","draw_id_mismatch","ambiguous_draw") for e in result.get("errors",[])):outcome="identity_error"
                except (ValueError,TypeError,KeyError, OSError) as exc:
                    result={"state":"rejected","errors":[str(exc)]}
                    outcome="incomplete"
            record_attempt(p["records"],target,dt.datetime.fromtimestamp(clock(),TZ),net["attempts"],outcome)
            results.append({"game":g,"date":d,"transport":net,"candidate":result})
            if transport.stopped:break
        stop_reason=results[-1]["transport"]["state"] if transport.stopped and results else None
        budget_stop=stop_reason in ("global_budget_exhausted","budget_exhausted")
        transaction=None
        # Any transport stop leaves the accepted entries pending, not published.
        if destination is not None and entries and (not transport.stopped or budget_stop):
            try:
                transaction=prepare(root,entries,destination)
            except (ValueError,OSError) as exc:
                transaction={"state":"transaction_rejected","error":str(exc),"published":False}
        return {"mode":"offline","published":False,"real_http":0,
                "transaction":transaction,"http_snapshot":read(state),"stop_reason":stop_reason,
                "unprocessed":[k for k in p["targets"] if k not in {(r["game"],r["date"]) for r in results}],
                "legacy_targets":[(g,str(d)) for g,d in legacy_plan(root/HISTORY,now.astimezone(TZ).date(),legacy)],
                "targets":p["targets"],"deferred":p["deferred"],
                "held":[{"game":g,"date":d,"reason":v} for (g,d),v in p["held"].items()],
                "pending":encode(p["records"]),"results":results,"transport":transport.report(),
                "state":"access_denied" if any(r["transport"]["state"]=="access_denied" for r in results) else
                "circuit_open" if now.timestamp()<until.timestamp() else
                "budget_exhausted" if budget_stop else
                "accounting_hold" if stop_reason in ("legacy_accounting_unknown","unaccounted_legacy_attempt","not_ready","clock_regression") else
                "transport_error" if transport.stopped else
                "transaction_rejected" if transaction and transaction.get("state")=="transaction_rejected" else
                "transaction_prepared" if transaction else
                "candidates_staged" if any(r["candidate"] and r["candidate"]["state"]=="staged_only" for r in results) else
                "no_validated_candidates" if results else "no_due_targets"}
