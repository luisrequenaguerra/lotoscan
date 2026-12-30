import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_calendario_operativo import calendar,CONFIG,PUBLIC
from hipica_sondeo_operativo import schedules,plan_operativo,dispatch_allowed
from hipica_calendario_coordinado import slots,TZ
from exportar_plan_v2_sombra import export
from test_hipica_operativa import inputs
from actualizar_resultados_130 import write_json
ROOT=Path(__file__).resolve().parents[1]
def at(day,h):return dt.datetime.combine(dt.date.fromisoformat(day),dt.time.fromisoformat(h),TZ)
class Closing(unittest.TestCase):
    def test_real_calendar_and_fallback(self):
        for day in ("2026-12-30","2027-01-03"):
            row=next(r for r in calendar(ROOT)["jornadas"] if r["fecha"]==day)
            self.assertEqual(row["sede"],"madrid")
            with patch("hipica_sondeo_operativo.metadata",return_value=None):
                sch=schedules(ROOT,row,at(day,"14:30"))
                self.assertEqual(sch["QUPL"]["venue_early_check"],at(day,"16:30").isoformat())
                self.assertNotIn("venue_early_check",sch["LOTU"])
                self.assertEqual([x.strftime("%H:%M") for x in slots(sch["QUPL"]) if x.date().isoformat()==day and x.hour<20],["16:30"])
                self.assertFalse(dispatch_allowed(ROOT,at(day,"16:29"),("QUPL",day)))
                self.assertTrue(dispatch_allowed(ROOT,at(day,"16:30"),("QUPL",day)))
                self.assertFalse(dispatch_allowed(ROOT,at(day,"21:44"),("LOTU",day)))
                self.assertTrue(dispatch_allowed(ROOT,at(day,"21:45"),("LOTU",day)))
                rec={("QUPL",day):{"last_attempt":at(day,"16:30").isoformat(),"evidence":["daily_fallback"]}}
                self.assertNotIn(("QUPL",day),plan_operativo(ROOT,inputs(records=rec),at(day,"17:00"),{"targets":[]})[0]["targets"])
                self.assertIn(("QUPL",day),plan_operativo(ROOT,inputs(records=rec),at(day,"20:00"),{"targets":[]})[0]["targets"])
    def test_wrong_venue_or_stale_hint_no_early(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);cfg=json.loads((ROOT/CONFIG).read_text());day="2027-01-03";row={"fecha":day,"sede":"madrid"}
            cfg[day]["venue_schedule"]["source"]="https://example.com/"
            write_json(root/CONFIG,cfg)
            self.assertNotIn("venue_early_check",schedules(root,row,at(day,"14:30"))["QUPL"])
            cfg[day]["venue_schedule"]["source"]="https://www.hipodromodelazarzuela.es/noticias-destacadas/hipodromo-zarzuela-presenta-programas-carreras-family-day-navidad"
            cfg[day]["venue_schedule"]["checked"]="2026-12-01"
            write_json(root/CONFIG,cfg)
            self.assertNotIn("venue_early_check",schedules(root,row,at(day,"14:30"))["QUPL"])
    def test_real_export_today(self):
        day="2026-12-30";p=export(ROOT,at(day,"14:29"),"a"*40)
        def first(game):
            return min(dt.datetime.fromtimestamp(i["start"],TZ) for i in p["horse_intervals"] if any(t["game"]==game and t["date"]==day for t in i["targets"]))
        self.assertEqual(first("QUPL"),at(day,"16:30"))
        self.assertEqual(first("LOTU"),at(day,"21:45"))
        self.assertEqual(p["real_http"],0)
        self.assertFalse(p["dispatch"])
        print("HORSE_PLAN",first("QUPL").isoformat(),first("LOTU").isoformat())
if __name__=="__main__":unittest.main()
