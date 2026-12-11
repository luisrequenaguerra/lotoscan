#!/usr/bin/env python3
"""Integrated external selection, fallback, sandbox execution and receipts."""
import datetime as dt
import json
import sys
from pathlib import Path
from test_planificador_lnac_respaldo import FallbackTests, FULL, OFFICIAL
from exportar_plan_lnac_sombra import export
from ejecutor_lnac_sombra import revalidate, run_one
from transporte_sondeo_v2 import OfflineTransport, Simulation, Response

def exercise(output):
    f=FallbackTests()
    f.setUp()
    try:
        sha="a"*40
        at=f.at(60)
        partial=json.loads(FULL)
        partial["primerPremio"]=None
        partial=json.dumps(partial).encode()
        def transport(now,responses):
            sim=Simulation(responses)
            clock=[now.timestamp()]
            def sleep(seconds):clock[0]+=seconds
            return sim,OfflineTransport(f.http,sim,lambda:clock[0],sleep)
        def external(now,source):
            plan=export(f.root,now,source)
            stamp=int(now.timestamp())
            active=next(i for i in plan["intervals"] if i["start"]<=stamp<i["end"])
            return dict(source=source,keys=active["keys"])
        reservation=external(at,sha)
        sim,t=transport(at,[Response(200,partial)])
        assert revalidate(f.root,at,"b"*40,reservation)["reason"]=="stale_or_invalid_reservation"
        assert revalidate(f.root,at,sha,dict(source=sha,keys=["x"]))["reason"]=="intent_changed"
        assert sim.calls==[]
        receipt=run_one(f.root,at,sha,t,reservation)
        assert receipt["action"]=="completed" and receipt["outcome"]=="parcial",receipt
        assert set(receipt["completedKeys"]+receipt["unattemptedKeys"])==set(reservation["keys"])
        receipts=[dict(reservation=reservation,receipt=receipt,now=int(at.timestamp()))]
        assert len(sim.calls)==1
        repeat=run_one(f.root,at,sha,t,reservation)
        assert repeat["action"]!="completed" and len(sim.calls)==1
        # Cloudflare unavailable: same runner via independent fallback.
        now=f.at(300)
        sim,t=transport(now,[Response(200,FULL)])
        receipt=run_one(f.root,now,"b"*40,t)
        assert receipt["outcome"]=="validacion_motor_correcta",receipt
        assert receipt["task"]["recovery"] and receipt["task"]["slot"]==240
        assert len(sim.calls)==1
        assert not (f.hist/"extra82_2026-10-12.json").exists()
        # External resumes with fresh source; certificate checked independently.
        now=f.at(305)
        reservation=external(now,"c"*40)
        sim,t=transport(now,[Response(200,OFFICIAL)])
        receipt=run_one(f.root,now,"c"*40,t,reservation)
        assert receipt["outcome"]=="certified_in_sandbox",receipt
        receipts.append(dict(reservation=reservation,receipt=receipt,now=int(now.timestamp())))
        assert len(sim.calls)==1 and t.report()["real_http"]==0
        assert json.loads((f.hist/"extra82_2026-10-12.json").read_text())["lotoscan"]["complete"]
        assert run_one(f.root,now,"c"*40,t,reservation)["action"]!="completed"
        assert len(sim.calls)==1
        Path(output).write_text(json.dumps(receipts))
        print("INTEGRATED_LIFECYCLE_OK: external -> fallback -> external; 3 simulated calls; 0 real HTTP")
    finally:
        f.doCleanups()

def blocked():
    f=FallbackTests()
    f.setUp()
    try:
        now=f.at(300)
        sha="a"*40
        sim=Simulation([Response(403)])
        t=OfflineTransport(f.http,sim,lambda:now.timestamp(),lambda _:None)
        r=run_one(f.root,now,sha,t)
        assert r["action"]=="review" and r["completedKeys"]==[] and len(sim.calls)==1,r
        later=now+dt.timedelta(minutes=1)
        sim2=Simulation([])
        t2=OfflineTransport(f.http,sim2,lambda:later.timestamp(),lambda _:None)
        r=run_one(f.root,later,sha,t2)
        assert r["action"]!="completed" and not sim2.calls,r
        print("INTEGRATED_BLOCK_OK: no receipt on 403; no immediate retry")
    finally:
        f.doCleanups()

if __name__=="__main__":
    exercise(sys.argv[1])
    blocked()
