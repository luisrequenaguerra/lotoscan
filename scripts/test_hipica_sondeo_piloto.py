import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_sondeo_piloto import DAY,CACHE,CONFIG,allowed,plan_pilot,dispatch_allowed,enabled
from produccion_sondeo_v2 import make_plan_from_inputs
from preparar_calendario_inicial import seed
from pendientes_sondeo_v2 import encode
from planificador_sondeo_v2 import migrate,record_attempt
from urllib.parse import quote
from hipica_horario_sorteo import lototurf_draw,lototurf_first_check
from exportar_plan_v2_sombra import observation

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
        for day,h in [("2026-12-22","15:25"),("2026-12-26","15:25"),(DAY,"12:00"),("2026-12-29","20:01"),("2026-12-30","15:25")]:
            self.assertEqual(self.plan(at(h,day))["targets"],[])
        self.assertEqual(self.plan(at("15:19"))["targets"],[])
        self.assertEqual(self.plan(at("15:20"))["targets"],[Q])
        self.assertFalse(dispatch_allowed(self.root,at("15:20"),L))
        self.assertTrue(dispatch_allowed(self.root,at("15:20"),Q))
        self.assertFalse(dispatch_allowed(self.root,at("15:20"),("BONO",DAY)))
        (self.root/CACHE).write_text(json.dumps({DAY:{"metadata":META,"checked_at":at("11:15","2026-12-26").isoformat()}}))
        self.assertEqual(self.plan(at("15:20"))["targets"],[])
    def test_independent_publication_and_known_identity(self):
        records=migrate({"LOTU":[DAY],"QUPL":[DAY]})
        for k in (L,Q):record_attempt(records,k,at("15:25"),1,"incomplete")
        before=encode(records)
        data=inputs(records,{L},{Q:"1234567890"})
        self.assertEqual(self.plan(at("15:54"),data)["targets"],[])
        p,expected,_=plan_pilot(self.root,data,at("15:55"),{"targets":[]})
        self.assertEqual(p["targets"],[Q])
        self.assertEqual(expected[Q],"1234567890")
        self.assertEqual(encode(records),before)
        self.assertEqual(self.plan(at("18:25"),inputs(records,{L,Q}))["targets"],[])
    def test_delayed_dispatch_and_recovery(self):
        for day,t in [(DAY,"19:59"),(DAY,"20:00"),(DAY,"20:07"),("2026-12-28","00:31"),("2026-12-28","10:31"),("2026-12-28","14:25"),("2026-12-29","08:15")]:
            now=at(t,day)
            self.assertTrue(enabled(now))
            self.assertTrue(dispatch_allowed(self.root,now,Q))
            p=self.plan(now,inputs(completed={L}))
            self.assertEqual(p["targets"],[Q])
        self.assertFalse(dispatch_allowed(self.root,at("21:44"),L))
        self.assertTrue(dispatch_allowed(self.root,at("21:45"),L))
        self.assertEqual(self.plan(at("21:45"),inputs(completed={Q}))["targets"],[L])
        self.assertEqual(self.plan(at("14:25","2026-12-28"),inputs(completed={L,Q}))["targets"],[])
        r=migrate({"QUPL":[DAY]})
        record_attempt(r,Q,at("19:55"),1,"no_draw_unconfirmed")
        self.assertEqual(self.plan(at("20:07"),inputs(r,{L}))["targets"],[])
        self.assertEqual(self.plan(at("20:25"),inputs(r,{L}))["targets"],[Q])
        self.assertEqual(self.plan(at("14:25","2026-12-28"),inputs(r,{L}))["targets"],[Q])
    def test_budget_and_protect_baseline(self):
        now=at("15:25");s=now.timestamp()
        ledger=[s-100+i*10 for i in range(5)]
        state={"last":ledger[-1],"until":0,"reservations_v2":ledger}
        self.assertEqual(self.plan(now,inputs(control=state),{"targets":[("LAQU",DAY)]})["targets"],[Q])
        self.assertEqual(self.plan(now,inputs(control={**state,"until":s+3600}))["targets"],[])
    def test_evening_fallback_preserved(self):
        r=migrate({"LOTU":[DAY]});r[L]["evidence"].append("daily_fallback")
        record_attempt(r,L,at("18:25"),1,"no_draw_unconfirmed")
        p,_,_=make_plan_from_inputs(inputs(r),at("20:05"))
        self.assertNotIn(L,p["fallback"])
        p,_,_=make_plan_from_inputs(inputs(r),at("21:45"))
        self.assertIn(L,p["fallback"])
        record_attempt(r,L,at("21:45"),1,"no_draw_unconfirmed")
        p,_,_=make_plan_from_inputs(inputs(r),at("22:20"))
        self.assertNotIn(L,p["fallback"])
        p,_,_=make_plan_from_inputs(inputs(r),at("22:30"))
        self.assertIn(L,p["fallback"])
    def test_official_ball_draw_and_cloudflare_snapshot(self):
        for day,h in [("2026-12-27","21:15"),("2027-04-29","22:05"),("2027-08-27","21:40"),("2027-02-16","21:15")]:
            self.assertEqual(lototurf_draw(day).strftime("%H:%M"),h)
        self.assertEqual(lototurf_first_check(DAY),at("21:45"))
        # Model a caught-up archive to distinguish eligibility from capacity.
        from planificador_sondeo_v2 import GAMES
        done={(g,(dt.date(2026,12,1)+dt.timedelta(days=i)).isoformat()) for g in GAMES for i in range(31)}-{L,Q}
        caught_up=inputs(completed=done)
        for t in ("20:00","21:15","21:44"):
            self.assertNotIn(L,[(x["game"],x["date"]) for x in observation(caught_up,at(t))["targets"]])
        self.assertIn(L,[(x["game"],x["date"]) for x in observation(caught_up,at("21:45"))["targets"]])
        # If other pending draws fill the budget, Lototurf may be deferred, not lost.
        p,_,_=make_plan_from_inputs(inputs(),at("21:45"))
        self.assertIn(L,p["targets"]+p["deferred"])
        # A known draw ID must also respect the margin.
        records=migrate({"LOTU":[DAY]})
        records[L].update(evidence=["observed_response"],observed_id="1234567890")
        for t in ("20:05","21:44"):
            p,_,_=make_plan_from_inputs(inputs(records,expected={L:"1234567890"}),at(t))
            self.assertNotIn(L,p["targets"])
        # The live guard now applies permanently after Christmas.
        p,_,_=make_plan_from_inputs(inputs(),at("20:05","2026-12-30"))
        self.assertNotIn(("LOTU","2026-12-30"),p["targets"]+p["deferred"])
        p,_,_=make_plan_from_inputs(inputs(),at("21:45","2026-12-30"))
        self.assertIn(("LOTU","2026-12-30"),p["targets"]+p["deferred"])
if __name__=="__main__":unittest.main(verbosity=2)
