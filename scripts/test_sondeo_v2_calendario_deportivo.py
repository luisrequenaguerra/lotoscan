"""Offline tests for sports-only late slots and safe calendar coverage."""
import datetime as dt
import json
import unittest
import tempfile
from unittest.mock import patch
from urllib.error import HTTPError
import io
from pathlib import Path
from planificador_sondeo_v2 import plan,TZ,migrate
from preparar_calendario_inicial import seed
from calendario_deportivo_v2 import suppress_fallback,protected_fetch,maintenance,CALENDAR,load_registry
from fuente_sondeo_v2 import url
from produccion_sondeo_v2 import make_plan,STATE
from calendario_deportivo import confirm
from ventana_calendario_deportivo import maintenance_window

ROOT=Path(__file__).resolve().parents[1]
class SportsCalendar(unittest.TestCase):
    def test_maintenance_window_and_actual_delays(self):
        for day in ((2026,12,15),(2026,7,15)):
            for hour,minute,allowed in ((7,59,False),(8,0,True),(9,7,True),(11,0,True),(13,31,True),(17,59,True),(18,0,False),(3,35,False)):
                now=dt.datetime(*day,hour,minute,tzinfo=TZ)
                self.assertEqual(maintenance_window(now),allowed)
                self.assertEqual(maintenance_window(now.astimezone(dt.timezone.utc)),allowed)
        with self.assertRaises(ValueError):
            maintenance_window(dt.datetime(2026,12,15,12))
        now=dt.datetime(2026,12,17,8,15,tzinfo=TZ)
        self.assertTrue(maintenance_window(now,"2026-12-17"))
        for invalid in ("2026-12-16","2026-12-18","invalid","2026-12-17T00:00:00"):
            self.assertFalse(maintenance_window(now,invalid))
        self.assertFalse(maintenance_window(now.replace(hour=18),"2026-12-17"))
        workflow=(ROOT/".github/workflows/calendario-deportivo-v2.yml").read_text()
        self.assertIn("cloudflare_day:",workflow)
        self.assertIn("SPORTS_CF_DAY:",workflow)
        self.assertIn("scripts/ventana_calendario_deportivo.py",workflow)
        self.assertEqual(workflow.count("if: steps.ventana.outputs.eligible == 'true'"),2)
        self.assertLess(workflow.index("id: ventana"),workflow.index("Maintain calendar using V2 protected budget"))
        self.assertNotIn("tesseract",workflow)
        self.assertNotIn("pymupdf",workflow)
        self.assertIn("cron: '27 9,12 * * *'",workflow)
        self.assertEqual(workflow.count("- cron:"),1)
        self.assertNotIn("cron: '27 9-12 * * *'",workflow)
        self.assertNotIn("cron: '57 10 * * *'",workflow)
    # Validate the two independent backups against the refreshed main snapshot.
    def test_two_independent_backups_all_year(self):
        day=dt.date(2027,1,1)
        for offset in range(365):
            local_day=day+dt.timedelta(days=offset)
            slots=[dt.datetime.combine(local_day,dt.time(h,27),dt.timezone.utc).astimezone(TZ) for h in (9,12)]
            self.assertTrue(all(maintenance_window(s) and s.date()==local_day and s.time()>dt.time(9) for s in slots))
            self.assertEqual(slots[1]-slots[0],dt.timedelta(hours=3))
            self.assertTrue(all(maintenance_window(s,local_day.isoformat()) for s in slots))
        workflow=(ROOT/".github/workflows/calendario-deportivo-v2.yml").read_text()
        self.assertIn("workflow_dispatch:",workflow)
        self.assertIn("group: lotoscan-historico-oficial",workflow)
        self.assertIn("sincronizar_v2_desde_main.py",workflow)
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

    def test_supplemental_does_not_duplicate_general(self):
        for hour in (8,20):
            now=dt.datetime(2026,12,7,hour,7,tzinfo=TZ)
            p,_,_=make_plan(ROOT,now,sports_only=True)
            self.assertEqual(p["targets"],[])
            self.assertEqual(p["fallback"],[])
    def test_protected_fetch_persists_block(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);(root/STATE).parent.mkdir(parents=True)
            (root/STATE).write_text(json.dumps({"last":0,"until":0,"reservations_v2":[]}))
            events=[];now=1796639400
            def opener(request,timeout):
                self.assertGreater(json.loads((root/STATE).read_text())["until"],now)
                self.assertEqual(events,["reserved","intent"])
                raise HTTPError(request.full_url,403,"Forbidden",{"Retry-After":"7200"},io.BytesIO(b""))
            def persist(root,msg,paths):
                events.append("reserved" if "reserve" in msg else "settled")
            with patch("produccion_sondeo_v2.fresh"),patch("produccion_sondeo_v2.persist_control",side_effect=persist):
                fetch=protected_fetch(root,lambda:now,lambda n:None,opener)
                raw,meta=fetch(url('LAQU','2026-12-07'),lambda:events.append("intent"))
                self.assertIsNone(raw);self.assertEqual(meta["http"],403)
                self.assertEqual(events,["reserved","intent","settled"])
                self.assertGreaterEqual(json.loads((root/STATE).read_text())["until"],now+7200)
                raw,meta=fetch(url('LAQU','2026-12-07'),lambda:self.fail("blocked intent"))
                self.assertEqual(meta["state"],"circuit_open")
                self.assertEqual(meta["attempts"],0)

if __name__=="__main__":unittest.main()
