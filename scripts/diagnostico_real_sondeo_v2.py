"""Protected one-request diagnostic. Not scheduled or enabled by V2.
Caller MUST serialize with production and durably share HTTP state.
No retry, no redirect, no publication. Explicit operator authorization required;
operator authorization does not establish provider permission.
"""
import json
import time
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from hashlib import sha256
from actualizar_resultados_130 import open_once,HEADERS,MAX_BYTES
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds
from fuente_sondeo_v2 import url,decode
from validar_sondeo_v2 import response_candidates

def probe(game,day,state_path,*,provider_permission=False,operator_authorized=False,shared_state_ready=False,clock=time.time,sleep=time.sleep,opener=open_once):
    if not (provider_permission or operator_authorized) or not shared_state_ready:
        return {"state":"not_authorized_or_shared_state_not_ready","attempts":0}
    path=Path(state_path)
    if not path.is_file():raise ValueError("shared state missing")
    target=url(game,day)
    budget=SharedBudget(path,clock,sleep)
    reserved=budget.reserve()
    if reserved!="reserved":return {"state":reserved,"attempts":0}
    status=None; retry=None; body=None
    report={"url":target,"attempts":1,"published":False}
    try:
        with opener(Request(target,headers=HEADERS),timeout=22) as response:
            status=response.status
            retry=response.headers.get("Retry-After")
            if status==200:body=response.read(MAX_BYTES+1)
    except HTTPError as exc:
        status=exc.code
        retry=exc.headers.get("Retry-After") if exc.headers else None
        exc.close()
    except OSError as exc:
        report["error"]=type(exc).__name__
    finally:
        budget.settle(status,retry)
        delay=retry_seconds(retry,clock())
        if delay and status!=200:
            budget.control.state["until"]=max(budget.control.state["until"],clock()+delay)
            budget.control.save()
    report.update(http=status,retry_after=retry,blocked_until=budget.control.state["until"])
    if status in (403,406,429):
        report["state"]="access_denied";return report
    if status!=200:
        report["state"]="http_error";return report
    if body is None or len(body)>MAX_BYTES:
        report["state"]="invalid_body";return report
    report.update(bytes=len(body),sha256=sha256(body).hexdigest())
    try:
        payload,_=decode(body,game,day)
        item,errors=response_candidates(payload,game,day)
    except (ValueError,TypeError) as exc:
        report.update(state="invalid_payload",error=str(exc));return report
    report.update(state="validated" if not errors else "rejected",errors=errors)
    if item:report["draw_id"]=str(item["id_sorteo"])
    return report
