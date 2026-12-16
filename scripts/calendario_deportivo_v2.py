"""Rolling football calendar using the same durable V2 HTTP budget.
Only official sources; no result writes, no retry loop, no speculative past dates.
"""
import argparse
import datetime as dt
import json
import os
import re
import time
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import open_once, HEADERS, write_json
from calendario_variable import validate,TZ
from calendario_deportivo_json import run as run_json, fetch_hints, STATE as JSON_STATE
from preparar_calendario_inicial import seed
from presupuesto_sondeo_v2 import SharedBudget
from transporte_sondeo_v2 import retry_seconds
from fuente_sondeo_v2 import url
from ventana_calendario_deportivo import maintenance_window

SPORTS={"LAQU","QGOL"}
CALENDAR=Path("datos/lotoscan/calendario_variable.json")

def load_registry(root):
    path=Path(root)/CALENDAR
    if not path.exists():return seed()
    data=json.loads(path.read_text())
    if data.get("version")!=1 or not isinstance(data.get("mantenimiento"),dict):
        raise ValueError("invalid calendar state")
    validate(data["jornadas"])
    return data

def suppress_fallback(data,game,day):
    """Only a recent, clean PDF with every overlapping candidate confirmed
    can suppress a speculative check. Never suppress known pending draws."""
    if game not in SPORTS:return False
    state=data["mantenimiento"]
    if state.get("modo")=="json":return False
    try:
        date=dt.date.fromisoformat(day)
        fresh=dt.date.fromisoformat(state["pdf_valido"])
        if not 0<=(date-fresh).days<=7 or state.get("pdf_estado")!="candidatos":return False
        coverage=state["cobertura"][game]
        if not coverage["inicio"]<=day<=coverage["fin"]:return False
    except (ValueError,TypeError,KeyError):return False
    overlapping=[r for r in data["jornadas"] if r["game_id"]==game and r["inicio"]<=day<=r["fin"]]
    return all(r["estado"]=="horarios_confirmados" for r in overlapping)

def maintenance(root,now,fetch,discover=fetch_hints):
    """Use public history and bounded JSON confirmations; no PDF/OCR."""
    from produccion_sondeo_v2 import persist_control
    from publicacion_sondeo_v2 import HISTORY
    root=Path(root);data=load_registry(root)
    history=set()
    for game in SPORTS:
        for folder in (root/HISTORY/game).glob("*/actual.json"):
            try:
                x=json.loads(folder.read_text())
                if x.get("game_id")==game and x.get("temporada") and x.get("jornada"):
                    history.add((game,x["temporada"],int(x["jornada"])))
            except (ValueError,TypeError,KeyError,OSError):continue
    def save_registry():
        validate(data["jornadas"])
        write_json(root/CALENDAR,data)
        persist_control(root,"LotoScan V2: publish validated sports calendar",(CALENDAR,))
    def save_state(state):
        write_json(root/JSON_STATE,state)
        persist_control(root,"LotoScan V2: persist JSON discovery intent",(JSON_STATE,))
    return run_json(root,now,data,fetch,discover,save_registry,save_state,history)

def protected_fetch(root,clock=time.time,sleep=time.sleep,opener=open_once):
    from produccion_sondeo_v2 import fresh,persist_control,STATE
    from hashlib import sha256
    root=Path(root)
    def fetch(endpoint,intent):
        if not re.fullmatch(r"https://www\.loteriasyapuestas\.es/servicios/fechav3\?game_id=(?:LAQU|QGOL)&fecha_sorteo=\d{8}",endpoint):
            raise ValueError("invalid calendar source")
        fresh(root)
        budget=SharedBudget(root/STATE,clock,sleep)
        status=budget.reserve()
        if status!="reserved":return None,{"state":status,"attempts":0}
        # Reservation and intent must both be durable before any provider call.
        persist_control(root,"LotoScan V2: reserve calendar HTTP request",(STATE,))
        intent()
        code=None;retry=None;raw=None
        try:
            headers=dict(HEADERS)
            limit=2_000_000
            try:
                with opener(Request(endpoint,headers=headers),timeout=22) as response:
                    code=response.status;retry=response.headers.get("Retry-After")
                    if code==200:raw=response.read(limit+1)
            except HTTPError as exc:
                code=exc.code;retry=exc.headers.get("Retry-After") if exc.headers else None;exc.close()
            except OSError:pass
            if raw is not None and len(raw)>limit:raw=None
        finally:
            budget.settle(code,retry)
            delay=retry_seconds(retry,clock())
            if delay and code!=200:
                budget.control.state["until"]=max(budget.control.state["until"],clock()+delay)
                budget.control.save()
            persist_control(root,"LotoScan V2: settle calendar HTTP request",(STATE,))
        return raw,{"http":code,"attempts":1,"sha256":sha256(raw).hexdigest() if raw else None}
    return fetch

def main():
    from produccion_sondeo_v2 import fresh
    a=argparse.ArgumentParser();a.add_argument("--root",default=str(Path(__file__).resolve().parents[1]));args=a.parse_args()
    root=Path(args.root);now=dt.datetime.now(TZ)
    if not maintenance_window(now,os.environ.get('SPORTS_CF_DAY','')):
        print("Calendar outside maintenance window");return
    fresh(root)
    events=maintenance(root,now,protected_fetch(root))
    print("SPORTS_CALENDAR",json.dumps(events,ensure_ascii=False))
    if any(e.get("kind")=="confirm" and e.get("http") in (403,406,429) for e in events):raise SystemExit(2)

if __name__=="__main__":main()
