import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_sondeo_piloto import DAY,CACHE,CONFIG,allowed,plan_pilot,dispatch_allowed
from produccion_sondeo_v2 import make_plan_from_inputs
from preparar_calendario_inicial import seed
from pendientes_sondeo_v2 import encode
from planificador_sondeo_v2 import migrate,record_attempt
from urllib.parse import quote

ROOT=Path(__file__).resolve().parents[1]
META=json.loads((ROOT/"scripts/fixtures/hipica_programas_validados.json").read_text())["2026-12-13"]["metadata"]
META=dict(META,date=DAY,source=META["source"].replace("13_12_26","27_12_26"))
# Synthetic date shift only: not a real December 27 program.
L,Q=("LOTU",DAY),("QUPL",DAY)
def at(h,day=DAY):return dt.datetime.fromisoformat(day+"T"+h+":00+01:00")
def inputs(records=None,completed=None,expected=None,control=None):
    return records or {},{},completed or set(),seed(),expected or {},control or {"last":0,"until":0,"reservations_v2":[]}

class HorsePilotTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        for p,v in [(CONFIG,{DAY:{"kind":"jce","id":2,"venue":"Gran Hipódromo de Andalucía"}}),
                    (CACHE,{DAY:{"metadata":META,"checked_at":at("11:15").isoformat()}})]:
            (self.root/p).parent.mkdir(parents=True,exist_ok=True)
            (self.root/p).write_text(json.dumps(v))
    def plan(self,now,data=None,baseline=None):
        data=data or inputs()
        return plan_pilot(self.root,data,now,baseline or {"targets":[]})[0]
    def test_only_exact_date_and_valid_program(self):
        for day,h in [("2026-12-22","15:25"),("2026-12-26","15:25"),(DAY,"12:00"),(DAY,"20:00"),("2026-12-28","15:25")]:
            self.assertEqual(self.plan(at(h,day))["targets"],[])
        self.assertEqual(self.plan(at("15:19"))["targets"],[])
        self.assertEqual(self.plan(at("15:20"))["targets"],[L,Q])
        self.assertTrue(dispatch_allowed(self.root,at("15:20"),Q))
        self.assertFalse(dispatch_allowed(self.root,at("15:20"),("BONO",DAY)))
        (self.root/CACHE).write_text(json.dumps({DAY:{"metadata":META,"checked_at":at("11:15","2026-12-26").isoformat()}}))
        self.assertEqual(self.plan(at("15:20"))["targets"],[])
    def test_independent_publication_and_known_identity(self):
        records=migrate({"LOTU":[DAY],"QUPL":[DAY]})
        for k in (L,Q):record_attempt(records,k,at("15:25"),1,"incomplete")
        before=encode(records)
        data=inputs(records,{Q},{L:"1234567890"})
        self.assertEqual(self.plan(at("15:54"),data)["targets"],[])
        p,expected,_=plan_pilot(self.root,data,at("15:55"),{"targets":[]})
        self.assertEqual(p["targets"],[L])
        self.assertEqual(expected[L],"1234567890")
        self.assertEqual(encode(records),before)
        self.assertEqual(self.plan(at("18:25"),inputs(records,{L,Q}))["targets"],[])
    def test_budget_and_protect_baseline(self):
        now=at("15:25");s=now.timestamp()
        ledger=[s-100+i*10 for i in range(5)]
        state={"last":ledger[-1],"until":0,"reservations_v2":ledger}
        self.assertEqual(self.plan(now,inputs(control=state),{"targets":[("LAQU",DAY)]})["targets"],[L])
        self.assertEqual(self.plan(now,inputs(control={**state,"until":s+3600}))["targets"],[])
    def test_evening_fallback_preserved(self):
        r=migrate({"LOTU":[DAY]});r[L]["evidence"].append("daily_fallback")
        record_attempt(r,L,at("18:25"),1,"no_draw_unconfirmed")
        p,_,_=make_plan_from_inputs(inputs(r),at("20:05"))
        self.assertIn(L,p["fallback"])
        record_attempt(r,L,at("20:05"),1,"no_draw_unconfirmed")
        p,_,_=make_plan_from_inputs(inputs(r),at("21:05"))
        self.assertNotIn(L,p["fallback"])
        p,_,_=make_plan_from_inputs(inputs(r),at("22:30"))
        self.assertIn(L,p["fallback"])
if __name__=="__main__":unittest.main(verbosity=2)
