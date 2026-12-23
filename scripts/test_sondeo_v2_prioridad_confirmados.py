"""Nightly priority regression: only speculative football is deferred."""
import datetime as dt
import unittest
from copy import deepcopy
from planificador_sondeo_v2 import FIXED, migrate, record_attempt
from produccion_sondeo_v2 import make_plan_from_inputs
from preparar_calendario_inicial import seed
from exportar_plan_v2_sombra import observation
DAY="2026-12-22"
B=("BONO",DAY)
E=("EMIL",DAY)
S={("LAQU",DAY),("QGOL",DAY)}
def at(h):return dt.datetime.fromisoformat(DAY+"T"+h+":00+01:00")
def inputs(done=(),records=None,expected=None,control=None):
    completed={(g,(dt.date.fromisoformat(DAY)-dt.timedelta(days=i)).isoformat()) for g in FIXED for i in range(1,9)}
    completed.update(done)
    reg=seed()
    reg["mantenimiento"]["modo"]="json"
    return records or {},{},completed,reg,expected or {},control or {"last":0,"until":0,"reservations_v2":[]}
def football(p):return set(p["targets"]+p["deferred"])&S
class Priority(unittest.TestCase):
    def test_early_discovery_and_later_deferral(self):
        data=inputs()
        self.assertEqual(football(make_plan_from_inputs(data,at("20:05"))[0]),S)
        for t in ("21:30","21:50","22:30","23:55"):
            p=make_plan_from_inputs(data,at(t))[0]
            self.assertFalse(football(p))
            self.assertTrue(all(p["held"][k]=="confirmed_fixed_priority" for k in S))
    def test_yesterday_incident_cooldown_and_resumption(self):
        r=migrate({"BONO":[DAY],"EMIL":[DAY],"LAQU":[DAY],"QGOL":[DAY]})
        for k in (B,E):
            r[k]["evidence"].append("fixed_calendar")
            record_attempt(r,k,at("21:50"),1,"incomplete")
        for k in S:
            r[k]["evidence"].append("daily_fallback")
            record_attempt(r,k,at("20:05"),1,"no_draw_unconfirmed")
        data=inputs(records=r)
        p=make_plan_from_inputs(data,at("22:30"))[0]
        self.assertTrue({B,E}<=set(p["targets"]))
        self.assertFalse(football(p))
        self.assertFalse(set((t["game"],t["date"]) for t in observation(data,at("22:30"))["targets"])&S)
        self.assertFalse(football(make_plan_from_inputs(inputs({B},r),at("22:30"))[0]))
        self.assertEqual(football(make_plan_from_inputs(inputs({B,E},r),at("22:30"))[0]),S)
        record_attempt(r,E,at("22:25"),1,"incomplete")
        p=make_plan_from_inputs(inputs({B},r),at("22:30"))[0]
        self.assertEqual(p["held"][E],"cooldown")
        self.assertFalse(football(p))
    def test_observed_sport_and_horse_unchanged(self):
        k=("LAQU",DAY)
        r=migrate({"LAQU":[DAY]})
        r[k]["evidence"].append("observed_response")
        r[k]["observed_id"]="1234567890"
        data=inputs(records=r,expected={k:"1234567890"})
        before=deepcopy(data)
        p=make_plan_from_inputs(data,at("22:30"))[0]
        self.assertIn(k,p["targets"]+p["deferred"])
        self.assertIn(("QUPL",DAY),p["targets"]+p["deferred"])
        self.assertNotIn(("QGOL",DAY),p["targets"]+p["deferred"])
        self.assertEqual(data,before)
    def test_no_extra_second_attempt_or_bypass_block(self):
        r=migrate({"LAQU":[DAY],"QGOL":[DAY]})
        for k in S:
            r[k]["evidence"].append("daily_fallback")
            record_attempt(r,k,at("22:30"),1,"no_draw_unconfirmed")
        self.assertFalse(football(make_plan_from_inputs(inputs({B,E},r),at("23:55"))[0]))
        control={"last":0,"until":at("23:59").timestamp(),"reservations_v2":[]}
        self.assertFalse(make_plan_from_inputs(inputs({B,E},control=control),at("22:30"))[0]["targets"])
if __name__=="__main__":unittest.main(verbosity=2)
