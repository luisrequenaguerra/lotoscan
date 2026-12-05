"""Offline regression tests for planner and pending migration."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from planificador_sondeo_v2 import plan, migrate, record_attempt, TZ
from pendientes_sondeo_v2 import save, load, merge_legacy, decode
from preparar_calendario_inicial import seed

ROOT=Path(__file__).resolve().parents[1]
NOW=dt.datetime(2026,12,1,20,7,tzinfo=TZ)

class Planner(unittest.TestCase):
    def setUp(self):
        for name in ("socket.socket","socket.create_connection","socket.getaddrinfo"):
            p=patch(name,side_effect=AssertionError("network forbidden"))
            p.start(); self.addCleanup(p.stop)
        self.legacy={"BONO":["2026-11-30","2026-12-01"],"EDMS":["2026-11-30"],"EMIL":["2026-12-01"],"LAPR":["2026-11-30"],"LAQU":["2026-11-29","2026-11-30","2026-12-01"]}
        self.rows=seed()["jornadas"]
        self.state=migrate(self.legacy)
    def run_plan(self,**kw):
        args=dict(now=NOW,records=self.state,calendar=self.rows,completed=set(),historical={})
        args.update(kw)
        return plan(**args)
    def test_migration(self):
        self.assertEqual(set(self.state),{(g,d) for g,ds in self.legacy.items() for d in ds})
    def test_unknown_not_lost(self):
        p=self.run_plan()
        self.assertEqual(p["held"]["LAQU","2026-11-29"],"existence_unverified")
        self.assertTrue(set(self.state)<=set(p["records"]))
    def test_historical_pending(self):
        k=("LAQU","2026-11-29")
        p=self.run_plan(historical={k:"1330101234"})
        self.assertIn(k,p["targets"]+p["deferred"])
    def test_complete(self):
        k=("BONO","2026-12-01")
        p=self.run_plan(completed={k})
        self.assertNotIn(k,p["targets"]+p["deferred"])
        self.assertEqual(p["records"][k]["status"],"published_complete")
    def test_block_force(self):
        p=self.run_plan(blocked_until=NOW+dt.timedelta(hours=1),force=True)
        self.assertFalse(p["targets"])
    def test_budget(self):
        p=self.run_plan(budget=2)
        self.assertEqual(len(p["targets"]),2)
        self.assertEqual(p["targets"][0][1],"2026-12-01")
        self.assertNotEqual(p["targets"][1][1],"2026-12-01")
    def test_cooldown(self):
        k=("BONO","2026-12-01")
        record_attempt(self.state,k,NOW-dt.timedelta(minutes=5),1,"incomplete")
        self.assertEqual(self.run_plan()["held"][k],"cooldown")
    def test_no_attempt(self):
        k=("BONO","2026-12-01")
        record_attempt(self.state,k,NOW,0,"access_denied")
        self.assertEqual(self.state[k]["http_attempts"],0)
    def test_no_false_close(self):
        with self.assertRaises(ValueError):
            record_attempt(self.state,("BONO","2026-12-01"),NOW,1,"published_complete")
    def test_old_retained(self):
        k=("BONO","2026-10-01")
        self.state.update(migrate({"BONO":[k[1]]}))
        p=self.run_plan()
        self.assertIn(k,p["targets"]+p["deferred"])
    def test_dst(self):
        for month,utc_hour in [(1,19),(7,18)]:
            now=dt.datetime(2026,month,1,utc_hour,7,tzinfo=dt.timezone.utc)
            self.assertTrue(self.run_plan(now=now)["targets"])
            self.assertFalse(self.run_plan(now=now-dt.timedelta(hours=1))["targets"])
    def test_persistence(self):
        p=self.run_plan()
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"ledger.json"
            save(path,p["records"])
            self.assertEqual(load(path),p["records"])
            self.assertEqual(merge_legacy(load(path),self.legacy),p["records"])
    def test_invalid_ledger(self):
        with self.assertRaises(ValueError):
            decode({"version":1,"records":[]})
    def test_no_mutation(self):
        before=json.dumps(sorted((list(k),v) for k,v in self.state.items()),sort_keys=True)
        self.run_plan()
        self.assertEqual(before,json.dumps(sorted((list(k),v) for k,v in self.state.items()),sort_keys=True))
    def test_future(self):
        p=self.run_plan()
        self.assertTrue(all(d<="2026-12-01" for g,d in p["targets"]+p["deferred"]))

if __name__=="__main__":
    unittest.main()
