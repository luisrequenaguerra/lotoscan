import datetime as dt
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from planificador_lnac_ordinaria_sombra import MADRID,export,early_new_year_identity,intent
from validar_orden_lnac_ordinaria_cloudflare import prepare
from actualizar_lnac_ordinaria import target_date
from hipica_programa_compartido import cycle,INDEX
ROOT=Path(__file__).resolve().parents[1]
class Preparation(unittest.TestCase):
    def test_real_calendar_and_early_receiver(self):
        at=dt.datetime(2026,12,31,20,30,tzinfo=MADRID)
        slots=export(ROOT,at)["slots"]
        self.assertEqual([x["at"][11:16] for x in slots],["20:30","21:00","21:30","22:00","22:30","23:00","23:30","00:00","02:00"])
        for row in slots:
            stamp=dt.datetime.fromisoformat(row["at"])
            self.assertEqual(str(target_date(stamp)),"2026-12-31")
            self.assertEqual(row["decision"],"candidate")
            self.assertEqual(row["key"],intent("2026-12-31","1333309105",row["at"]))
            with patch("validar_orden_lnac_ordinaria_cloudflare.budget_status",return_value="available"),patch("planificador_lnac_respaldo.budget_capacity",return_value=("available",9)):
                self.assertEqual(prepare(ROOT,stamp,"a"*40,"a"*40,row["at"],row["date"],row["key"]),("1333309105","fresh_intent"))
        official=json.loads((ROOT/"datos/lotoscan/lnac/calendario.json").read_text())["draws"]["1333309105"]
        self.assertTrue(early_new_year_identity(at,official))
        for change in ({"source_time":"2026-12-31T21:00:00.000Z"},{"id":"1333309106"},{"kind":"extraordinario"},{"attempt_reference":"wrong"}):
            self.assertFalse(early_new_year_identity(at,{**official,**change}))
        self.assertIsNone(target_date(dt.datetime(2027,1,7,20,30,tzinfo=MADRID)))
    def test_horse_index_diagnostic_no_extra_request(self):
        day="2027-01-03"
        cal={"version":1,"jornadas":[{"fecha":day,"sede":"madrid"}]}
        raw=b'<a href="/new/PROGRAMA_03_01_2027.pdf?secret=ignored">programa</a><a href="https://example.com/03_01_2027.pdf">external</a>'
        calls=[]
        def fetch(url,mime,headers):
            calls.append(url);self.assertEqual(url,INDEX);return 200,raw,{}
        cache,report=cycle(cal,{},dt.datetime(2026,12,31,8,15,tzinfo=MADRID),set(),fetch,max_requests=2)
        self.assertEqual(calls,[INDEX])
        self.assertEqual(report["draw_requests"],0)
        d=report["index_diagnostic"]["dates"][day]
        self.assertFalse(d["recognized"]);self.assertEqual(d["dated_paths"],["/new/PROGRAMA_03_01_2027.pdf"])
        self.assertNotIn("metadata",cache[day])
        self.assertEqual(report["events"][0]["reason"],"dated program not yet advertised")
if __name__=="__main__":unittest.main()
