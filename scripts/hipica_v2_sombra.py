"""Read-only overlay of coordinated horse intents on the current V2 plan.
No new lane, dispatch, ledger write or network request. Existing targets have
priority; the shadow reports only additions that fit remaining shared capacity.
"""
import datetime as dt
from pathlib import Path
import json
from hipica_calendario_coordinado import program_schedule,propose,local,GAMES
from produccion_sondeo_v2 import load_plan_inputs,make_plan_from_inputs
from planificador_sondeo_v2 import window
from planificador_lnac_respaldo import budget_capacity

def overlay(inputs,now,programs):
    now=local(now)
    records,history,completed,registry,expected,control=inputs
    _,capacity=budget_capacity(control,now.timestamp())
    baseline,_,_=make_plan_from_inputs(inputs,now,limit=capacity,sports_only=window(now)=="closed")
    existing=list(baseline["targets"])
    remaining=max(0,capacity-len(existing))
    attempts={k:r["last_attempt"] for k,r in records.items() if r.get("last_attempt")}
    blocked=dt.datetime.fromtimestamp(control["until"],dt.timezone.utc)
    additions=[];deferred=[];meetings=[]
    for day,meta in sorted(programs.items()):
        s=program_schedule(meta,day)
        p=propose(s,now,completed,attempts,9,blocked)
        candidates=[k for k in p["targets"] if k not in existing]
        take=candidates[:remaining]
        additions.extend(take);remaining-=len(take)
        deferred.extend(candidates[len(take):])
        meetings.append({"date":day,"first_check":s["first_check"],"held":p["held"]})
    return {"at":now.isoformat(),"capacity":capacity,"baseline":existing,
            "horse_additions":additions,"horse_deferred":deferred,
            "candidate":existing+additions,"meetings":meetings,
            "real_http":0,"dispatch":False,"mode":"shadow_only"}

def main():
    import argparse
    p=argparse.ArgumentParser()
    p.add_argument("--root",type=Path,default=Path("."))
    p.add_argument("--at",required=True)
    p.add_argument("--programs",type=Path,required=True)
    args=p.parse_args()
    fixtures=json.loads(args.programs.read_text())
    programs={day:r["metadata"] for day,r in fixtures.items()}
    print(json.dumps(overlay(load_plan_inputs(args.root),args.at,programs),ensure_ascii=False,indent=2))
if __name__=="__main__":main()
