"""Offline tests. The table fixture reproduces the visible 3 January programme, not downloaded HTML."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_programa_compartido import INDEX,INDEX_LOTU,cycle,usable_programs
from hipica_programa_zarzuela import source_url,parse_schedule
from hipica_calendario_operativo import CACHE
from hipica_sondeo_operativo import schedules
from hipica_calendario_coordinado import TZ,slots

DAY="2027-01-03"
CAL={"version":1,"jornadas":[{"fecha":DAY,"sede":"madrid","estado":"programada_anual"}]}
TIMES=["13:10","13:45","14:20","14:55","15:30"]
NAMES=["Diurno","Rey Melchor","Rey Gaspar","Rey Baltasar","Family Days 2027"]
# IDs below are synthetic test values, not real provider identifiers.
HTML=("<h1>Domingo, 3 de Enero de 2027</h1><table><tr><th>Premio</th><th>Dist.</th><th>Tipo</th><th>Cat.</th><th>Premio</th><th>Hora</th><th>Carrera</th></tr>"+
      "".join(f'<tr><td><a href="/carreras/carrera/{90000+i}/20270103">PREMIO {name}</a></td><td>Dist.:1.700</td><td>L</td><td>D</td><td>4000</td><td>Hora: {t}</td><td>Carrera: {i}</td></tr>' for i,(name,t) in enumerate(zip(NAMES,TIMES),1))+"</table>").encode()
def at(day,h="10:00"):
    return dt.datetime.combine(dt.date.fromisoformat(day),dt.time.fromisoformat(h),TZ)

class BackupTests(unittest.TestCase):
    def test_extract_and_reject_bad_identity(self):
        meta=parse_schedule(HTML,DAY,source_url(DAY),"2026-12-31")
        self.assertEqual(meta["times"],TIMES)
        for raw in (HTML.replace(b"2027</h1>",b"2026</h1>"),HTML.replace(b"Carrera: 5",b"Carrera: 4"),HTML.replace(b"15:30",b"13:10")):
            with self.assertRaises(ValueError):parse_schedule(raw,DAY,source_url(DAY),"2026-12-31")
        with self.assertRaises(ValueError):parse_schedule(HTML,DAY,"https://example.com/","2026-12-31")
    def test_cycle_rotates_and_uses_only_spare_request(self):
        calls=[]
        def fetch(url,mime,headers):
            calls.append(url)
            return 200,HTML if url==source_url(DAY) else b'<html><a href="/other">other</a></html>',{}
        cache,report=cycle(CAL,{},at("2026-12-31"),set(),fetch,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX,source_url(DAY)])
        self.assertEqual(report["requests"],2)
        self.assertFalse(report["dispatch"])
        self.assertEqual(report["draw_requests"],0)
        self.assertEqual(cache[DAY]["next_index"],"lototurf")
        self.assertEqual(cache[DAY]["venue_schedule"]["times"],TIMES)
        self.assertEqual(usable_programs(CAL,cache,at(DAY)),{})
        calls.clear()
        cache,report=cycle(CAL,cache,at(DAY),set(),fetch,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX_LOTU,source_url(DAY)])
        self.assertEqual(cache[DAY]["next_index"],"quintuple")
    def test_no_backup_after_transport_failure(self):
        calls=[]
        def fetch(url,*args):
            calls.append(url)
            raise OSError("HTTP 429")
        _,report=cycle(CAL,{},at(DAY),set(),fetch,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX])
        self.assertEqual(report["requests"],1)
    def test_backup_only_changes_quintuple(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);p=root/CACHE;p.parent.mkdir(parents=True)
            meta=parse_schedule(HTML,DAY,source_url(DAY),"2026-12-31")
            p.write_text(json.dumps({DAY:{"venue_schedule":meta}}))
            row=CAL["jornadas"][0]
            s=schedules(root,row,at(DAY))
            self.assertEqual(s["QUPL"]["venue_early_check"],at(DAY,"16:30").isoformat())
            self.assertIn(at(DAY,"17:30"),slots(s["QUPL"]))
            self.assertEqual(s["LOTU"]["first_check"],at(DAY,"21:45").isoformat())
            self.assertNotIn("venue_early_check",s["LOTU"])
            meta["sha256"]="invalid";p.write_text(json.dumps({DAY:{"venue_schedule":meta}}))
            self.assertNotIn("venue_early_check",schedules(root,row,at(DAY))["QUPL"])

if __name__=="__main__":unittest.main(verbosity=2)
