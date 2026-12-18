import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from planificador_lnac_ordinaria_sombra import MADRID, target, inspect, export
from actualizar_lnac_ordinaria import target_date

ROOT = Path(__file__).resolve().parents[1]

class ShadowTests(unittest.TestCase):
    def test_existing_schedule_all_year(self):
        day = dt.datetime(2027, 1, 1, tzinfo=dt.timezone.utc)
        end = day + dt.timedelta(days=365)
        while day < end:
            self.assertEqual(target(day), target_date(day))
            day += dt.timedelta(minutes=5)

    def test_madrid_slots_and_midnight(self):
        p = export(ROOT, dt.datetime(2026, 12, 17, 20, tzinfo=MADRID))
        self.assertEqual([x["at"][11:16] for x in p["slots"]], ["22:00","22:30","23:00","23:30","00:00","02:00"])
        self.assertEqual({x["date"] for x in p["slots"]}, {"2026-12-17"})
        self.assertEqual({x["decision"] for x in p["slots"]}, {"published"})
        self.assertEqual(p["real_http"], 0)
        self.assertFalse(p["dispatch"])

    def test_missing_and_special_calendar(self):
        day = dt.date(2026, 12, 19)
        manifest = {"draws":[]}
        self.assertEqual(inspect(ROOT, day, {"draws":{}}, manifest), "unknown_calendar")
        for kind, expected in (("navidad","other_game_cycle"),("extraordinario","other_game_cycle"),("ordinario","candidate"),("unknown","review")):
            row = {"date":str(day),"kind":kind,"id":"123456"}
            self.assertEqual(inspect(ROOT, day, {"draws":{"123456":row}}, manifest), expected)
        self.assertEqual(inspect(ROOT, day, {"draws":{"1":row,"2":row}}, manifest), "review")

    def test_missing_archive_never_claims_published(self):
        with tempfile.TemporaryDirectory() as tmp:
            day = dt.date(2026,12,17)
            m = {"draws":[{"date":str(day),"file":"./resultados/lnac/1331909101.json"}]}
            self.assertEqual(inspect(Path(tmp),day,{"draws":{}},m),"review")

    def test_saturday_and_next_thursday(self):
        p = export(ROOT, dt.datetime(2026,12,19,12,tzinfo=MADRID))
        self.assertEqual([x["at"][11:16] for x in p["slots"]],["14:00","14:30","15:00","15:30","16:00","18:00"])
        self.assertTrue(all(x["decision"] in ("unknown_calendar","candidate","other_game_cycle","published","review") for x in p["slots"]))
        p = export(ROOT, dt.datetime(2026,12,24,20,tzinfo=MADRID))
        self.assertEqual(len(p["slots"]),6)
        self.assertTrue(all(x["date"]=="2026-12-24" for x in p["slots"]))

if __name__ == "__main__":
    unittest.main(verbosity=2)
