#!/usr/bin/env python3
"""Exercise the independent fallback through a historical draw, offline only."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from copy import deepcopy
from planificador_lnac_respaldo import fallback, budget_status
from descubrir_calendario_lnac import metadata, MADRID
from integrar_extraordinario_lnac import process
from publicar_extraordinarios_certificados import publish
from transporte_sondeo_v2 import OfflineTransport, Simulation, Response

FULL = Path("resultados/lnac/extra82_2026-10-12.json").read_bytes()
OFFICIAL = Path("tests/lnac/fecha2_hispanidad_2026.json").read_bytes()
ROW = metadata(json.loads(FULL))

class FallbackTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.state=self.root/"datos/lotoscan/lnac"
        self.hist=self.root/"resultados/lnac"
        self.http=self.root/"datos/lotoscan/control_http/estado.json"
        self.state.mkdir(parents=True)
        self.hist.mkdir(parents=True)
        self.http.parent.mkdir(parents=True)
        self.row=deepcopy(ROW)
        self.row.update(status="programado",attempt_reference=self.row["source_time"],attempts={})
        self.start=dt.datetime(2026,10,12,21,tzinfo=MADRID)
        self.rows={self.row["id"]:self.row}
        self.save()
        (self.hist/"manifest.json").write_text('{"draws":[]}')
        self.guard()
        self.mark(self.start)

    def save(self):
        (self.state/"calendario.json").write_text(json.dumps({"draws":self.rows}))

    def guard(self, **kw):
        self.http.write_text(json.dumps(dict(last=0,until=0,reservations_v2=[],**{})|kw))

    def mark(self,at):
        for name in ("ultimo-descubrimiento","ultimo-intento-descubrimiento"):
            (self.state/name).write_text(at.date().isoformat())

    def at(self,m):
        return self.start+dt.timedelta(minutes=m)

    def check(self,m):
        return fallback(self.root,self.at(m))

    def test_idle_and_missed_windows(self):
        self.assertEqual(self.check(59)["decision"],"idle")
        for minute,slot,recovery in [(60,60,False),(300,240,True),(1500,1440,True),(3000,2880,True)]:
            p=self.check(minute)
            self.assertEqual(p["decision"],"candidate",p)
            self.assertEqual(p["task"]["slot"],slot)
            self.assertEqual(p["task"]["recovery"],recovery)
            self.assertEqual(p["real_http"],0)
            self.assertFalse(p["dispatch"])
        self.assertIn("recovery_horizon_expired:"+self.row["id"],self.check(4321)["alerts"])

    def test_published_no_repeat(self):
        self.row["status"]="publicado"
        self.save()
        self.assertEqual(self.check(300)["decision"],"idle")
        self.row["status"]="programado"
        self.row["attempts"]={"240":{"status":"unavailable","time":self.at(300).isoformat()}}
        self.save()
        self.assertEqual(self.check(310)["decision"],"idle")

    def test_http_protection_and_readonly(self):
        t=self.at(300).timestamp()
        cases=[
            ({"until":t+3600},"circuit_open"),
            ({"last":t+10},"clock_regression"),
            ({"last":t-10},"unaccounted_legacy_attempt"),
            ({"last":t-10,"reservations_v2":[t-90+i*10 for i in range(9)]},"global_budget_exhausted"),
            ({"last":t-1,"reservations_v2":[t-1]},"spacing"),
        ]
        for data,reason in cases:
            self.guard(**data)
            before={p:p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
            p=self.check(300)
            self.assertEqual((p["decision"],p["reason"]),("deferred",reason))
            self.assertEqual(before,{p:p.read_bytes() for p in self.root.rglob("*") if p.is_file()})
        self.http.unlink()
        self.assertEqual(self.check(300)["decision"],"review")

    def test_unconfirmed_and_unsupported(self):
        self.row["attempts"]={"60":{"status":"started","time":self.at(60).isoformat()}}
        christmas=dict(self.row,id="100000",kind="navidad",model=108,attempts={})
        unknown=dict(self.row,id="100001",kind="desconocido",model=114,attempts={})
        self.rows.update({"100000":christmas,"100001":unknown})
        self.save()
        p=self.check(300)
        self.assertEqual(p["decision"],"review")
        self.assertEqual(p["pending"],[])
        self.assertIn("unconfirmed_attempt:"+self.row["id"],p["alerts"])
        self.assertIn("unsupported_near:100001",p["alerts"])
        self.assertFalse(any("100000" in x for x in p["alerts"]))

    def test_calendar_refresh_and_repair(self):
        self.row["status"]="publicado"
        self.save()
        self.mark(self.start-dt.timedelta(days=8))
        self.assertEqual(self.check(780)["task"]["kind"],"calendar_refresh")
        self.row["source_time"]="2026-10-12T23:00:00Z"
        self.save()
        self.assertEqual(self.check(780)["decision"],"local_reconcile")

    def test_complete_outage_three_daily_checks_and_certificate(self):
        # 10:17 local (winter), or 11:17 local (summer): daily fixed UTC cron.
        # October historical draw was summer time, so first backup is 11:17.
        ticks=[self.at(14*60+17+i*1440) for i in range(3)]
        partial=json.loads(FULL)
        partial["primerPremio"]=None
        partial=json.dumps(partial).encode()
        raw_snapshots=[]
        events=[]
        for i,now in enumerate(ticks):
            self.mark(now) # calendar already fresh in this fixture
            p=fallback(self.root,now)
            self.assertEqual(p["decision"],"candidate",p)
            task=p["task"]
            sim=Simulation([Response(200,[partial,FULL,OFFICIAL][i])])
            clock=[now.timestamp()]
            def sleep(seconds): clock[0]+=seconds
            transport=OfflineTransport(self.http,sim,lambda:clock[0],sleep)
            def request(endpoint):
                body,meta=transport.request(endpoint)
                self.assertEqual(meta["attempts"],1)
                return body
            if task["kind"]=="poll":
                self.assertIn(i,(0,1))
                self.assertTrue(task["recovery"])
                self.assertEqual(task["slot"],[240,1440][i])
                raw_snapshots.append(request("resultados2?idsorteo="+self.row["id"]))
                diag=process(self.row,raw_snapshots,self.state/self.row["id"])
                self.row["diagnostic"]=diag
                self.row["attempts"][str(task["slot"])]=dict(time=now.isoformat(),status=diag["status"])
                self.save()
                self.assertEqual(diag["status"],["parcial","validacion_motor_correcta"][i])
                self.assertFalse((self.hist/"extra82_2026-10-12.json").exists())
            else:
                self.assertEqual(i,2)
                self.assertEqual(task["kind"],"certificate")
                entries=publish(self.state,self.hist,request)
                self.assertEqual(len(entries),1)
                self.assertTrue(json.loads((self.hist/"extra82_2026-10-12.json").read_text())["lotoscan"]["complete"])
            self.assertEqual(len(sim.calls),1)
            self.assertEqual(transport.report()["real_http"],0)
            events.append(task["kind"])
        self.assertEqual(events,["poll","poll","certificate"])
        self.assertEqual(fallback(self.root,ticks[-1]+dt.timedelta(hours=1))["decision"],"local_reconcile")
        # No additional certificate or poll is proposed after publication.
        self.assertEqual(fallback(self.root,ticks[-1]+dt.timedelta(hours=1))["pending"],[])
        self.row["status"]="publicado"
        self.save()
        self.assertEqual(fallback(self.root,ticks[-1]+dt.timedelta(hours=1))["decision"],"idle")
        print("FALLBACK_OUTAGE_OK: 3 simulated requests, partial -> complete -> certified, zero real HTTP")

if __name__=="__main__":
    unittest.main(verbosity=2)
