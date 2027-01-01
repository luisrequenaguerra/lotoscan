"""Reviewed official event URLs for the next GHA meetings; no remote requests."""
import json
import unittest
from pathlib import Path
from unittest.mock import patch
from evidencia_gha_pdf import event_url
from hipica_calendario_operativo import calendar,CONFIG
from hipica_sondeo_operativo import schedules
from hipica_calendario_coordinado import local
from publicar_evidencia_hipica_operativa import collect_date,gha

ROOT=Path(__file__).resolve().parents[1]
DATES={
    "2027-01-10":"quinta",
    "2027-01-17":"sexta",
    "2027-01-24":"septima",
    "2027-01-31":"octava",
    "2027-02-07":"novena",
    "2027-02-14":"decima",
    "2027-02-21":"decimaprimera",
    "2027-02-28":"decima-segunda",
}
CONFIGS=json.loads((ROOT/CONFIG).read_text())

class Gha2027(unittest.TestCase):
    def test_calendar_sources_match_existing_annual_meetings(self):
        rows={r["fecha"]:r["sede"] for r in calendar(ROOT)["jornadas"]}
        self.assertEqual(len([d for d in rows if d.startswith("2027")]),80)
        for day,ordinal in DATES.items():
            cfg=CONFIGS[day]
            self.assertEqual(rows[day],"dos_hermanas")
            self.assertEqual((cfg["kind"],cfg["id"],cfg["venue"]),("jce",2,"Gran Hipódromo de Andalucía"))
            suffix="-2" if day=="2027-01-31" else ""
            expected="https://www.granhipodromodeandalucia.es/?tribe_events="+ordinal+"-jornada-de-carreras-de-la-temporada-2026-2027"+suffix
            self.assertEqual(cfg["calendar_source"],expected)
            self.assertTrue(event_url(expected))
            self.assertNotIn("programs",cfg)
            self.assertNotIn("withdrawals",cfg)
            # Event announcement is not a five-race programme.
            now=local(day+"T08:15:00+01:00")
            s=schedules(ROOT,{"fecha":day,"sede":"dos_hermanas"},now)
            self.assertEqual(s["QUPL"]["first_check"],day+"T20:00:00+01:00")
            self.assertEqual(s["LOTU"]["first_check"],day+"T21:45:00+01:00")

    def test_known_event_bypasses_monthly_search_and_fails_closed(self):
        for day in DATES:
            cfg=CONFIGS[day]
            calls=[]
            class Fake:
                raw_events={}
                def gha(self,url,kind,date):
                    calls.append((url,kind,date))
                    return b"<h1>Meeting announced; no definitive documents yet</h1>"
            with patch("publicar_evidencia_hipica_operativa.gha_event",side_effect=AssertionError("no monthly lookup")):
                with self.assertRaisesRegex(ValueError,"GHA RESULTADOS unavailable or ambiguous"):
                    gha(None,day,cfg,{}, {},day,Fake())
            self.assertEqual(calls,[(cfg["calendar_source"],"event",day)])

if __name__=="__main__":unittest.main(verbosity=2)
