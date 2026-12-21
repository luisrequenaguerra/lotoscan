"""Persistent annual-calendar candidate state, no production publication.

The calling scheduler must serialize invocations. A durable reservation is saved
before network access so an interrupted run cannot cause immediate repetition.
"""
import argparse
import datetime as dt
import json
import os
import tempfile
from pathlib import Path
from zoneinfo import ZoneInfo
from hipica_calendario_coordinado import annual_rows
from validar_renovacion_hipica import Transport,cycle

def stamp(value):
    return dt.date.fromisoformat(value) if value is not None else None

def validate_state(state):
    if state.get("version")!=1 or not isinstance(state.get("temporadas"),dict):
        raise ValueError("invalid annual state")
    for year,doc in state["temporadas"].items():
        if year!=str(doc["temporada"]):raise ValueError("season key mismatch")
        annual_rows(doc)
    last=stamp(state.get("ultimo_intento"))
    next_check=stamp(state.get("proxima_consulta"))
    if last and (not next_check or next_check<=last):raise ValueError("invalid persisted cadence")
    if not last and next_check:raise ValueError("cadence without attempt")
    return state

def save(path,state):
    validate_state(state)
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=path.parent,delete=False) as f:
        try:
            json.dump(state,f,ensure_ascii=False,indent=2,sort_keys=True)
            f.write("\n");f.flush();os.fsync(f.fileno())
            tmp=Path(f.name)
        except BaseException:
            Path(f.name).unlink(missing_ok=True)
            raise
    try:os.replace(tmp,path)
    finally:tmp.unlink(missing_ok=True)

def load(path,baseline):
    path=Path(path)
    if path.exists():return validate_state(json.loads(path.read_text(encoding="utf-8")))
    annual_rows(baseline)
    return {"version":1,"temporadas":{str(baseline["temporada"]):baseline},
            "ultimo_intento":None,"proxima_consulta":None,"ultimo_informe":None}

def next_regular(now):
    candidate=now+dt.timedelta(days=7 if now.month in (11,12) else 30)
    # Enter the weekly discovery period even if October's monthly slot
    # would otherwise postpone the first November check.
    if now.month<=10:candidate=min(candidate,dt.date(now.year,11,1))
    return candidate

def run(path,baseline,now,fetch,persist=None):
    state=load(path,baseline)
    if state["proxima_consulta"] and now<stamp(state["proxima_consulta"]):
        return state,{"status":"not_due","next_check":state["proxima_consulta"]}
    if state["ultimo_intento"] and now<stamp(state["ultimo_intento"]):
        raise ValueError("clock regression")
    # Persist reservation before the first request. No same-day retry,
    # including after a runner interruption or process failure.
    reserved={**state,"ultimo_intento":now.isoformat(),
              "proxima_consulta":(now+dt.timedelta(days=1)).isoformat(),
              "ultimo_informe":{"status":"reserved"}}
    save(path,reserved)
    if persist: persist("reservation",reserved)
    seasons,report=cycle(state["temporadas"],None,now,fetch)
    next_check=now+dt.timedelta(days=1) if report["status"]=="source_unavailable" else next_regular(now)
    result={**reserved,"temporadas":seasons,"proxima_consulta":next_check.isoformat(),
            "ultimo_informe":report}
    save(path,result)
    if persist: persist("settlement",result)
    return result,{**report,"next_check":result["proxima_consulta"]}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--state",required=True,type=Path)
    p.add_argument("--baseline",required=True,type=Path)
    args=p.parse_args()
    baseline=json.loads(args.baseline.read_text(encoding="utf-8"))
    transport=Transport()
    _,report=run(args.state,baseline,dt.datetime.now(ZoneInfo("Europe/Madrid")).date(),transport)
    print(json.dumps({**report,"requests":transport.events,"publishable":False,"selae_requests":0},ensure_ascii=False,indent=2))

if __name__=="__main__":main()
