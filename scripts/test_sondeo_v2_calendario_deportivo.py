"""Offline tests for sports-only late slots and safe calendar coverage."""
import datetime as dt
import json
import unittest
from pathlib import Path
from planificador_sondeo_v2 import plan,TZ,migrate
from preparar_calendario_inicial import seed
from calendario_deportivo_v2 import suppress_fallback,protected_fetch
from calendario_deportivo import confirm

ROOT=Path(__file__).resolve().parents[1]
class SportsCalendar(unittest.TestCase):
    def test_confirmed_late_only(self):
        rows=seed()["jornadas"]
        now=dt.datetime(2026,12,4,0,45,tzinfo=TZ)
        p=plan(now,{},rows,set(),{})
        self.assertIn(("LAQU","2026-12-02"),p["targets"])
        self.assertTrue(all(g in ("LAQU","QGOL") for g,d in p["targets"]))
        self.assertFalse(plan(now,{},rows,set(),{},now+dt.timedelta(hours=1))["targets"])
        completed={("LAQU","2026-12-02"),("QGOL","2026-12-02")}
        self.assertFalse(plan(now,{},rows,completed,{})["targets"])
    def test_unconfirmed_not_promoted(self):
        rows=seed()["jornadas"]
        now=dt.datetime(2026,12,6,14,tzinfo=TZ)
        p=plan(now,migrate({"QGOL":["2026-12-06"]}),rows,set(),{})
        self.assertNotIn(("QGOL","2026-12-06"),p["targets"])
    def test_fresh_coverage(self):
        data=seed()
        self.assertFalse(suppress_fallback(data,"LAQU","2026-12-08"))
        data["mantenimiento"].update(pdf_valido="2026-12-07",pdf_estado="candidatos",cobertura={"LAQU":{"inicio":"2026-12-07","fin":"2026-12-13"}})
        self.assertTrue(suppress_fallback(data,"LAQU","2026-12-08"))
        self.assertFalse(suppress_fallback(data,"LAQU","2026-12-09"))
        self.assertFalse(suppress_fallback(data,"LAQU","2026-12-14"))
        self.assertFalse(suppress_fallback(data,"LOTU","2026-12-08"))
        data["mantenimiento"]["pdf_estado"]="conservar"
        self.assertFalse(suppress_fallback(data,"LAQU","2026-12-08"))
    def test_archived_confirmation(self):
        raw=json.loads((ROOT/"tests/fixtures/calendario_deportivo_fechav3_20261130.json").read_text())
        row=next(r for r in seed()["jornadas"] if r["game_id"]=="LAQU" and r["inicio"]=="2026-12-02")
        confirmed=confirm(row,raw["responses"]["LAQU"],"2026-12-02",dt.datetime.fromisoformat(raw["observed_at"]))
        self.assertEqual(confirmed["consulta_desde"],"2026-12-03T23:30:00+01:00")

if __name__=="__main__":unittest.main()
