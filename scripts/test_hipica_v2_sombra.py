import datetime as dt
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_v2_sombra import overlay
from produccion_sondeo_v2 import load_plan_inputs,make_plan_from_inputs
from preparar_calendario_inicial import seed
from planificador_sondeo_v2 import TZ,window,migrate,record_attempt
from pendientes_sondeo_v2 import encode

ROOT=Path(__file__).resolve().parents[1]
FIXTURES=json.loads((ROOT/"scripts/fixtures/hipica_programas_validados.json").read_text())
DAY="2026-12-13"
L=("LOTU",DAY);Q=("QUPL",DAY)
PROGRAMS={DAY:FIXTURES[DAY]["metadata"]}
def at(t):return dt.datetime.fromisoformat(DAY+"T"+t+":00+01:00")
def inputs(records=None,completed=None,control=None):
    return (records or {},{},completed or set(),seed(),{},control or {"last":0,"until":0,"reservations_v2":[]})

class ShadowTests(unittest.TestCase):
    def test_pair_after_last_race_margin(self):
        for t,expected in [("14:20",[]),("15:19",[]),("15:20",[L,Q])]:
            p=overlay(inputs(),at(t),PROGRAMS)
            self.assertEqual(p["horse_additions"],expected)
            self.assertEqual(p["candidate"],p["baseline"]+expected)
            self.assertEqual(p["real_http"],0)
            self.assertFalse(p["dispatch"])
    def test_independent_completion(self):
        records=migrate({"LOTU":[DAY],"QUPL":[DAY]})
        for k in (L,Q):record_attempt(records,k,at("15:20"),1,"incomplete")
        before=encode(records)
        p=overlay(inputs(records,{Q}),at("15:50"),PROGRAMS)
        self.assertEqual(p["horse_additions"],[L])
        self.assertEqual(encode(records),before)
        self.assertEqual(overlay(inputs(records,{Q}),at("15:49"),PROGRAMS)["horse_additions"],[])
        self.assertEqual(overlay(inputs(records,{L,Q}),at("18:20"),PROGRAMS)["horse_additions"],[])
    def test_shared_budget(self):
        t=at("15:20");stamp=t.timestamp()
        control={"last":stamp-10,"until":0,"reservations_v2":[stamp-90+i*10 for i in range(8)]}
        control["last"]=control["reservations_v2"][-1]
        p=overlay(inputs(control=control),t,PROGRAMS)
        self.assertEqual(p["capacity"],1)
        self.assertLessEqual(len(p["candidate"]),1)
        self.assertEqual(len(p["horse_additions"])+len(p["horse_deferred"]),2)
        control["until"]=stamp+3600
        self.assertEqual(overlay(inputs(control=control),t,PROGRAMS)["candidate"],[])
    def test_preserve_baseline(self):
        snapshot=inputs()
        for hour in ("08:00","15:20","18:20","20:00","22:30"):
            t=at(hour)
            p=overlay(snapshot,t,PROGRAMS)
            baseline,_,_=make_plan_from_inputs(snapshot,t,limit=p["capacity"],sports_only=window(t)=="closed")
            self.assertEqual(p["baseline"],baseline["targets"])
            self.assertEqual(p["candidate"][:len(p["baseline"])],p["baseline"])
            self.assertEqual(len(set(p["candidate"])),len(p["candidate"]))
            self.assertLessEqual(len(p["candidate"]),p["capacity"])
    def test_real_archived_games_not_requeried(self):
        snapshot=load_plan_inputs(ROOT)
        records,history,completed,registry,expected,_=snapshot
        self.assertTrue({L,Q}<=completed)
        snapshot=(records,history,completed,registry,expected,{"last":0,"until":0,"reservations_v2":[]})
        for day,r in FIXTURES.items():
            t=dt.datetime.fromisoformat(day+"T23:00:00+01:00")
            p=overlay(snapshot,t,{day:r["metadata"]})
            self.assertEqual(p["horse_additions"],[])
    def test_no_program_no_new_intent(self):
        p=overlay(inputs(),at("15:20"),{})
        self.assertEqual(p["candidate"],p["baseline"])
        self.assertEqual(p["horse_additions"],[])
if __name__=="__main__":unittest.main(verbosity=2)
