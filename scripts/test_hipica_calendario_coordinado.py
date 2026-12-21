import copy
import json
import unittest
from pathlib import Path
from datetime import datetime
from hipica_calendario_coordinado import annual_rows,program_schedule,picker_rows,propose,slots

ROOT=Path(__file__).resolve().parents[1]
annual=json.loads((ROOT/"datos/lotoscan/hipica/calendario_2027_candidato.json").read_text())
fixtures=json.loads((ROOT/"scripts/fixtures/hipica_programas_validados.json").read_text())
DAY="2026-12-13"
L=("LOTU",DAY);Q=("QUPL",DAY)
def at(h):return DAY+"T"+h+":00+01:00"

class CoordinatedTests(unittest.TestCase):
    def setUp(self):
        self.schedule=program_schedule(fixtures[DAY]["metadata"],DAY,"dos_hermanas")
    def test_calendar(self):
        rows=annual_rows(annual)
        self.assertEqual(len(rows),80)
        self.assertEqual(rows[0]["fecha"],"2027-01-03")
        self.assertEqual(rows[-1]["fecha"],"2027-12-30")
        self.assertEqual(len(picker_rows(annual,set())),160)
        hints=picker_rows(annual,{("LOTU","2027-01-03")})
        self.assertEqual(len(hints),159)
        self.assertTrue(all(r["estado"]=="por_confirmar" and not r["apto_para_restringir_sondeo"] for r in hints))
        bad=copy.deepcopy(annual);bad["jornadas"].pop()
        with self.assertRaises(ValueError):annual_rows(bad)
    def test_real_programs(self):
        self.assertEqual(self.schedule["fifth"],at("14:20"))
        self.assertEqual(self.schedule["first_check"],at("15:20"))
        trote=program_schedule(fixtures["2026-11-12"]["metadata"],"2026-11-12","trote_balear")
        self.assertEqual(trote["first_check"],"2026-11-12T22:15:00+01:00")
        for field,value in [("sha256","bad"),("date","2026-12-20"),("venue_id",6),("source","https://example.com/doc.pdf")]:
            bad=copy.deepcopy(fixtures[DAY]["metadata"]);bad[field]=value
            with self.assertRaises(ValueError):program_schedule(bad,DAY,"dos_hermanas")
    def plan(self,h,done=(),attempts=None,capacity=9,blocked=None):
        return propose(self.schedule,at(h),set(done),attempts or {},capacity,blocked)
    def test_first_pair(self):
        self.assertEqual(self.plan("15:19")["targets"],[])
        self.assertEqual(self.plan("15:20")["targets"],[L,Q])
        self.assertEqual(self.plan("15:20",capacity=1)["deferred"],[Q])
        self.assertEqual(self.plan("15:20",capacity=0)["targets"],[])
    def test_independent_publication_and_retries(self):
        self.assertEqual(self.plan("15:50",done=[Q],attempts={L:at("15:20"),Q:at("15:20")})["targets"],[L])
        self.assertEqual(self.plan("15:49",done=[Q],attempts={L:at("15:20")})["targets"],[])
        self.assertEqual(self.plan("16:00",done=[Q],attempts={L:at("15:50")})["targets"],[])
        self.assertEqual(self.plan("20:00",done=[Q],attempts={L:at("15:50")})["targets"],[L])
        self.assertEqual(self.plan("22:30",done=[L,Q])["targets"],[])
    def test_block_and_no_burst(self):
        self.assertEqual(self.plan("20:00",blocked=at("21:00"))["targets"],[])
        p=self.plan("22:30",attempts={L:at("15:20")})
        self.assertEqual(p["targets"],[Q,L])
        self.assertEqual(p["real_http"],0)
        self.assertFalse(p["dispatch"])
    def test_recovery(self):
        self.assertEqual(propose(self.schedule,"2026-12-14T14:00:00+01:00",{Q},{L:at("22:30")},9)["targets"],[L])
        self.assertEqual(propose(self.schedule,"2026-12-15T08:00:00+01:00",{Q},{L:"2026-12-14T20:00:00+01:00"},9)["targets"],[L])
        self.assertEqual(propose(self.schedule,"2026-12-16T08:00:00+01:00",set(),{},9)["targets"],[])
if __name__=="__main__":unittest.main(verbosity=2)
