"""LNAC transport using the same durable global budget as V2.

The production caller must hold lotoscan-historico-oficial, use a clean
main checkout and configure Git credentials. No additional HTTP retries.
"""
import os
import re
import time
from pathlib import Path
from hashlib import sha256
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import BASE,HEADERS,MAX_BYTES,open_once,fetch as legacy_fetch
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds

def allowed(url):
    return isinstance(url,str) and bool(re.fullmatch(
        re.escape(BASE)+r"(?:resultados1|resultados2\?idsorteo=[0-9]{6,20}|fecha2\?game_id=LNAC&fecha_sorteo=[0-9]{8}|fechav3\?game_id=LNAC&fecha_sorteo=[0-9]{8})"
        r"|https://www\.loteriasyapuestas\.es/es/loteria-nacional/tablas-y-alambres\?drawId=[0-9]{6,20}"
        r"|https://www\.loteriasyapuestas\.es/f/loterias/documentos/Loter(?:%C3%AD|%c3%ad)a%20Nacional/listas%20de%20premios/SM_LISTAOFICIAL\.A2027\.S001\.pdf",url))

def protected_fetch(url,*,root=Path("."),clock=time.time,sleep=time.sleep,opener=open_once,ensure_fresh=None,persist=None):
    if not allowed(url):raise ValueError("unapproved LNAC source")
    from produccion_sondeo_v2 import fresh,persist_control,STATE
    root=Path(root)
    ensure_fresh=ensure_fresh or (lambda:fresh(root))
    persist=persist or (lambda message:persist_control(root,message,(STATE,)))
    ensure_fresh()
    budget=SharedBudget(root/STATE,clock,sleep)
    state=budget.reserve()
    if state!="reserved":
        return None,{"http":None,"error":state,"intentos_http":[],"redirecciones_http":0}
    # If durable persistence fails, absolutely no request is sent.
    persist("LotoScan V2: reserve LNAC HTTP request")
    code=None;retry=None;data=None;error=None
    try:
        try:
            headers=dict(HEADERS)
            if "/tablas-y-alambres?" in url:headers["Accept"]="text/html"
            if url.endswith(".pdf"):headers["Accept"]="application/pdf"
            with opener(Request(url,headers=headers),timeout=22) as response:
                code=response.status;retry=response.headers.get("Retry-After")
                if code==200:
                    data=response.read(MAX_BYTES+1)
                    if len(data)>MAX_BYTES:data=None;error="respuesta_excesiva"
                else:error="HTTP_"+str(code)
        except HTTPError as exc:
            code=exc.code;retry=exc.headers.get("Retry-After") if exc.headers else None
            error="HTTP_"+str(code);exc.close()
        except OSError as exc:error=type(exc).__name__
    finally:
        budget.settle(code,retry)
        delay=retry_seconds(retry,clock())
        if delay and code!=200:
            budget.control.state["until"]=max(budget.control.state["until"],clock()+delay)
            budget.control.save()
        persist("LotoScan V2: settle LNAC HTTP request")
    meta={"http":code,"intentos_http":budget.control.attempts,"redirecciones_http":0}
    if data is not None:meta.update(bytes=len(data),sha256=sha256(data).hexdigest())
    else:meta["error"]=error or "respuesta_no_disponible"
    return data,meta

def fetch(url,retries=0):
    # Old standalone research commands are not production. Main scheduled
    # workflows explicitly enable the shared transport and never fall back.
    if os.environ.get("LOTOSCAN_LNAC_SHARED")=="1":
        if retries!=0:raise ValueError("LNAC production has no immediate retries")
        return protected_fetch(url)
    return legacy_fetch(url,retries=retries)
