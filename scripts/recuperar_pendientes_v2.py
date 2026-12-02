"""One explicitly authorized recovery batch, using V2 validation and shared budget.
No scheduled activation. Only existing state, validated new history and interface
may be pushed to main. Stop on any non-200 or transport error; no retries.
"""
import argparse
import datetime as dt
import json
import tempfile
import time
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import open_once,HEADERS,MAX_BYTES,write_json
from diagnostico_git_sondeo_v2 import git,persist,STATE
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds
from fuente_sondeo_v2 import url,decode
from validar_sondeo_v2 import response_candidates
from publicacion_sondeo_v2 import candidate,HISTORY,INTERFACE,read
from transaccion_sondeo_v2 import prepare
from exportar_resultados_interfaz import build
from auditar_integridad_historico import audit
from zoneinfo import ZoneInfo
from hashlib import sha256

# Fixed-calendar gaps, plus Quiniela 29 Nov previously observed in official
# recovery report (HTTP 200, rejected validation). Do not probe unknown dates.
TARGETS=[("BONO","2026-11-30"),("BONO","2026-12-01"),
         ("LAPR","2026-11-30"),("EDMS","2026-11-30"),
         ("EMIL","2026-12-01"),("LAQU","2026-11-29")]
MARKER="recovery_v2_authorized_20261202_reserved"

def fresh(root):
    if git(root,"status","--porcelain"):raise RuntimeError("dirty production")
    if git(root,"rev-parse","HEAD")!=git(root,"ls-remote","origin","refs/heads/main").split()[0]:
        raise RuntimeError("stale production")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--production",required=True)
    p.add_argument("--output",required=True)
    p.add_argument("--operator-authorized",action="store_true")
    a=p.parse_args()
    if not a.operator_authorized:raise SystemExit("authorization required")
    root=Path(a.production).resolve()
    out=Path(a.output).resolve()
    if out==root or root in out.parents:raise ValueError("output must be external")
    out.mkdir(parents=True,exist_ok=True)
    fresh(root)
    path=root/STATE
    if not path.is_file():raise RuntimeError("missing shared state")
    if read(path).get(MARKER):
        print("RECOVERY_ALREADY_RESERVED",flush=True);return
    before=read(root/INTERFACE)
    if audit(root/HISTORY)["errores"] or build(root)!=before:
        raise RuntimeError("baseline audit/export mismatch")
    pending=read(root/"datos/lotoscan/sondeo_pendientes.json")
    rows=[]; entries=[]
    report={"provider_permission":"operator_attested_20261202","published":False,"rows":rows}
    def report_now():
        write_json(out/"report.json",report)
    report_now()
    for game,day in TARGETS:
        if day>=dt.datetime.now(ZoneInfo("Europe/Madrid")).date().isoformat():
            raise ValueError("target not in past")
        if day in before["games"][game]:
            rows.append({"game":game,"date":day,"state":"already_published","attempts":0});continue
        if day not in pending.get(game,[]):
            rows.append({"game":game,"date":day,"state":"not_pending","attempts":0});continue
        fresh(root)
        budget=SharedBudget(path,time.time,time.sleep)
        reserved=budget.reserve()
        row={"game":game,"date":day,"attempts":0,"state":reserved}
        rows.append(row)
        if reserved!="reserved":report_now();break
        budget.control.state[MARKER]=True
        budget.control.save()
        persist(root,"LotoScan: reserve authorized recovery HTTP request")
        status=None; retry=None; raw=None
        row.update(attempts=1,url=url(game,day))
        try:
            with open_once(Request(row["url"],headers=HEADERS),timeout=22) as response:
                status=response.status
                retry=response.headers.get("Retry-After")
                if status==200:raw=response.read(MAX_BYTES+1)
        except HTTPError as exc:
            status=exc.code
            retry=exc.headers.get("Retry-After") if exc.headers else None
            exc.close()
        except OSError as exc:
            row["error"]=type(exc).__name__
        finally:
            budget.settle(status,retry)
            delay=retry_seconds(retry,time.time())
            if delay and status!=200:
                budget.control.state["until"]=max(budget.control.state["until"],time.time()+delay)
                budget.control.save()
            persist(root,"LotoScan: settle authorized recovery HTTP request")
        row.update(http=status,retry_after=retry)
        if status!=200 or raw is None or len(raw)>MAX_BYTES:
            row["state"]="access_denied" if status in (403,406,429) else "transport_error"
            print("RECOVERY",json.dumps(row),flush=True);report_now();break
        (out/(game+"-"+day+".json")).write_bytes(raw)
        row["sha256"]=sha256(raw).hexdigest()
        try:
            result=candidate(root,raw,game,day)
            row.update(state=result["state"],errors=result.get("errors",[]))
            if result["state"]=="staged_only":
                payload,_=decode(raw,game,day)
                item,errors=response_candidates(payload,game,day)
                if errors:raise ValueError("candidate validation mismatch")
                row["draw_id"]=str(item["id_sorteo"])
                entries.append((game,day,raw,None))
        except (ValueError,TypeError,KeyError,OSError) as exc:
            row.update(state="rejected",errors=[str(exc)])
        print("RECOVERY",json.dumps(row),flush=True);report_now()
    # Validated responses may be published even if later requests were stopped.
    # No further provider access is needed for this transaction.
    if entries:
        fresh(root)
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/"candidate"
            txn=prepare(root,entries,dest)
            # Candidate has only audited history/interface changes, no remote.
            if txn["changed"]:
                git(root,"fetch",str(dest),"HEAD")
                git(root,"merge","--ff-only","FETCH_HEAD")
                if audit(root/HISTORY)["errores"] or build(root)!=read(root/INTERFACE):
                    raise RuntimeError("final audit/export failed")
                git(root,"push","origin","HEAD:main")
            report.update(published=True,count=txn["count"],draws=txn["draws"],commit=git(root,"rev-parse","HEAD"))
    report_now()
    print("RECOVERY_SUMMARY",json.dumps(report,ensure_ascii=False),flush=True)

if __name__=="__main__":main()
