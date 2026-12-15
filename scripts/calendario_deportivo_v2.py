"""Rolling football calendar using the same durable V2 HTTP budget.
Only official sources; no result writes, no retry loop, no speculative past dates.
"""
import argparse
import datetime as dt
import json
import re
import time
from pathlib import Path
from urllib.request import Request
from urllib.error import HTTPError
from actualizar_resultados_130 import open_once, HEADERS, write_json
from calendario_deportivo import confirm, reconcile
from calendario_variable import validate,TZ
from ciclo_calendario_variable import extract_bytes
from mantener_calendario_variable import PDF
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
    try:
        date=dt.date.fromisoformat(day)
        fresh=dt.date.fromisoformat(state["pdf_valido"])
        if not 0<=(date-fresh).days<=7 or state.get("pdf_estado")!="candidatos":return False
        coverage=state["cobertura"][game]
        if not coverage["inicio"]<=day<=coverage["fin"]:return False
    except (ValueError,TypeError,KeyError):return False
    overlapping=[r for r in data["jornadas"] if r["game_id"]==game and r["inicio"]<=day<=r["fin"]]
    return all(r["estado"]=="horarios_confirmados" for r in overlapping)

def maintenance(root,now,fetch,extractor=extract_bytes):
    """One weekly PDF, at most two near-term confirmations per cycle.
    Keep the last known calendar on ambiguity. Persist intent before HTTP."""
    from produccion_sondeo_v2 import persist_control
    from publicacion_sondeo_v2 import HISTORY
    root=Path(root);now=now.astimezone(TZ);today=now.date()
    data=load_registry(root);rows=data["jornadas"];state=data["mantenimiento"]
    path=root/CALENDAR
    def save():
        write_json(path,{"version":1,"jornadas":validate(rows),"mantenimiento":state})
        persist_control(root,"LotoScan V2: persist sports calendar",(CALENDAR,))
    def archive_confirmation(row):
        # Published official history can confirm a candidate without network.
        for folder in (root/HISTORY/row["game_id"]).glob("*/actual.json"):
            try:
                item=json.loads(folder.read_text())
                day=str(item.get("fecha_sorteo",""))[:10]
                if not row["inicio"]<=day<=row["fin"]:continue
                return confirm(row,[item],day,now)
            except (ValueError,TypeError,KeyError,AttributeError,OSError):continue
        return None
    changed=not path.exists()
    for i,r in enumerate(rows):
        if r["game_id"] not in SPORTS or r["estado"]!="por_confirmar":continue
        verified=archive_confirmation(r)
        if verified:rows[i]=verified;changed=True
    if changed:save()
    events=[]
    last=state.get("pdf_intento")
    # Retry a failed weekly refresh no earlier than the next local day;
    # after a successful refresh, wait seven days. Preserve old confirmed rows.
    wait_days=7 if state.get("pdf_estado")=="candidatos" else 1
    if not last or (today-dt.date.fromisoformat(last)).days>=wait_days:
        # fetch returns no actual attempt when budget/circuit prevents dispatch.
        def intent():
            state["pdf_intento"]=str(today);state["pdf_estado"]="pendiente";save()
        raw,meta=fetch(PDF,intent)
        events.append({"kind":"pdf",**meta})
        if raw is None:return events
        try:
            extracted=extractor(raw)
            revised,status=reconcile(rows,extracted,today)
            state["pdf_estado"]=status
            if status=="candidatos":
                fresh_rows=extracted["jornadas"]
                coverage={}
                for game in sorted(SPORTS):
                    listed=[r for r in fresh_rows if r["game_id"]==game]
                    if not listed:raise ValueError("missing sports coverage")
                    listed=sorted(listed,key=lambda r:r["inicio"])
                    # A clean OCR parse alone does not establish a continuous
                    # list: an omitted page/jornada must leave fallback active.
                    if any(b["jornada"]!=a["jornada"]+1 or b["inicio"]<=a["inicio"]
                           for a,b in zip(listed,listed[1:])):
                        raise ValueError("non-contiguous sports calendar")
                    coverage[game]={"inicio":min(r["inicio"] for r in listed),"fin":max(r["fin"] for r in listed)}
                rows=revised
                state.update(pdf_valido=str(today),cobertura=coverage,pdf_sha256=meta.get("sha256"))
        except (ValueError,TypeError,KeyError,RuntimeError,OSError) as exc:
            state["pdf_estado"]="rechazado:"+type(exc).__name__
        save()
    count=0
    for i,r in enumerate(rows):
        if count>=2:break
        if r["game_id"] not in SPORTS or r["estado"]!="por_confirmar":continue
        start,end=map(dt.date.fromisoformat,(r["inicio"],r["fin"]))
        if end<today or start>today+dt.timedelta(days=3):continue
        key=f"futbol:{r['game_id']}:{r['jornada']}:{start}"
        if state.get(key+":intento")==str(today):continue
        span=(end-start).days+1
        offset=int(state.get(key+":cursor",0))%span
        day=(start+dt.timedelta(days=offset)).isoformat()
        def intent():
            state[key+":intento"]=str(today)
            state[key+":cursor"]=(offset+1)%span
            save()
        raw,meta=fetch(url(r["game_id"],day),intent)
        events.append({"kind":"confirm","game":r["game_id"],"date":day,**meta})
        if raw is None:break
        count+=1
        try:rows[i]=confirm(r,json.loads(raw.decode("utf-8-sig")),day,now)
        except (ValueError,TypeError,KeyError,AttributeError):continue
        save()
    return events

def protected_fetch(root,clock=time.time,sleep=time.sleep,opener=open_once):
    from produccion_sondeo_v2 import fresh,persist_control,STATE
    from hashlib import sha256
    root=Path(root)
    def fetch(endpoint,intent):
        if endpoint!=PDF and not re.fullmatch(r"https://www\.loteriasyapuestas\.es/servicios/fechav3\?game_id=(?:LAQU|QGOL)&fecha_sorteo=\d{8}",endpoint):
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
            if endpoint==PDF:headers["Accept"]="application/pdf"
            limit=8_000_000 if endpoint==PDF else 2_000_000
            try:
                with opener(Request(endpoint,headers=headers),timeout=22) as response:
                    code=response.status;retry=response.headers.get("Retry-After")
                    if code==200:raw=response.read(limit+1)
            except HTTPError as exc:
                code=exc.code;retry=exc.headers.get("Retry-After") if exc.headers else None;exc.close()
            except OSError:pass
            if raw is not None and (len(raw)>limit or endpoint==PDF and not raw.startswith(b"%PDF-")):raw=None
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
    if not maintenance_window(now):
        print("Calendar outside maintenance window");return
    fresh(root)
    events=maintenance(root,now,protected_fetch(root))
    print("SPORTS_CALENDAR",json.dumps(events,ensure_ascii=False))
    if any(e.get("http") in (403,406,429) for e in events):raise SystemExit(2)

if __name__=="__main__":main()
