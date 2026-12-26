#!/usr/bin/env python3
"""Read-only V2 snapshot. A candidate is NOT authorization for a provider call."""
import argparse
import datetime as dt
import json
from pathlib import Path
from produccion_sondeo_v2 import load_plan_inputs, make_plan_from_inputs
from planificador_sondeo_v2 import window
from validar_orden_v2_cloudflare import intent
from planificador_lnac_respaldo import budget_capacity
from hipica_sondeo_operativo import plan_operativo
from hipica_calendario_operativo import meetings

STEP=300
HORIZON=26*3600

def observation(inputs,at):
    sports=window(at)=='closed'
    # Do not advertise more intents than the committed rolling HTTP budget
    # can support at this slot. A partially attempted batch must not consume
    # Cloudflare's durable dedupe keys for work already known to be deferred.
    _,capacity=budget_capacity(inputs[-1],at.timestamp())
    p,_,_=make_plan_from_inputs(inputs,at,limit=capacity,sports_only=sports)
    targets=[{'game':g,'date':d,'key':intent(g,d,p['records'][(g,d)]['last_attempt'])}
             for g,d in p['targets']]
    return {'lane':'sports' if sports else 'general','targets':targets,
            'deferred':len(p['deferred'])}

def horse_observation(root,inputs,at):
    # Same production policy, not a second scheduling algorithm.
    if not meetings(root,at):return {"lane":"horse","targets":[],"deferred":0}
    _,capacity=budget_capacity(inputs[-1],at.timestamp())
    baseline,_,_=make_plan_from_inputs(inputs,at,limit=capacity,sports_only=window(at)=="closed")
    p,_,_=plan_operativo(root,inputs,at,baseline,capacity)
    return {"lane":"horse","targets":[{"game":g,"date":d,"key":intent(g,d,p["records"][(g,d)]["last_attempt"])}
                     for g,d in p["targets"]],"deferred":len(p["deferred"])}

def export(root,now,source):
    if now.utcoffset() is None:raise ValueError('timezone required')
    if len(source)!=40 or any(c not in '0123456789abcdef' for c in source):
        raise ValueError('expected commit SHA')
    inputs=load_plan_inputs(root)
    generated=int(now.timestamp())
    first=generated//STEP*STEP
    expires=first+HORIZON
    intervals=[]
    horse_intervals=[]
    for start in range(first,expires,STEP):
        # The first partial interval must be evaluated at the actual observation,
        # not before the current ledger/HTTP state was captured.
        at=dt.datetime.fromtimestamp(max(start,generated),dt.timezone.utc)
        d=observation(inputs,at)
        h=horse_observation(root,inputs,at)
        for series,decision in ((intervals,d),(horse_intervals,h)):
            if not decision["targets"]:continue
            row=dict(start=start,end=start+STEP,**decision)
            if series and series[-1]["end"]==start and all(series[-1][k]==decision[k] for k in decision):
                series[-1]["end"]=start+STEP
            else:series.append(row)
    return dict(schema=1,mode='shadow_only',scope='v2',source=source,
                generated=generated,starts=first,expires=expires,step=STEP,
                intervals=intervals,horse_intervals=horse_intervals,real_http=0,dispatch=False)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path('.'))
    parser.add_argument('--at',required=True)
    parser.add_argument('--source',required=True)
    args=parser.parse_args()
    print(json.dumps(export(args.root,dt.datetime.fromisoformat(args.at),args.source),separators=(',',':')))

if __name__=='__main__':main()
