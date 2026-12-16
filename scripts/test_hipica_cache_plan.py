import json
import unittest
from copy import deepcopy
from pathlib import Path
from actualizar_evidencia_hipica import HISTORY
from hipica_cache_plan import accept_program,not_modified,attach_mapping,plan,failure

FIX=json.loads((Path(__file__).parent/"fixtures/hipica_programas_validados.json").read_text())
GAMES=json.loads(HISTORY.read_text())["games"]

class CachePlanTests(unittest.TestCase):
    def entry(self,date):
        f=FIX[date]
        e=accept_program(None,f["metadata"],date+"T09:00:00+01:00",etag='"test"')
        return attach_mapping(e,{int(k):v for k,v in f["mapping"].items()})
    def test_both_real_programs(self):
        for date,end in (("2026-11-12","21:15"),("2026-12-13","14:20")):
            e=self.entry(date)
            self.assertEqual(plan(e,GAMES,date+"T09:05:00+01:00")["action"],"none")
            t=date+"T22:00:00+01:00"
            self.assertEqual(plan(e,GAMES,t),{"action":"refresh_program","conditional_headers":{"If-None-Match":'"test"'}})
            e=not_modified(e,t)
            self.assertEqual(plan(e,{},t)["action"],"none")
            task=plan(e,GAMES,t)
            self.assertEqual(task["action"],"collect_html")
            self.assertEqual(task["provider"],FIX[date]["metadata"]["provider"])
            self.assertEqual(task["mapping"],FIX[date]["mapping"])
    def test_revision_invalidates_mapping(self):
        date="2026-12-13";e=self.entry(date)
        meta=deepcopy(e["metadata"]);meta["sha256"]="a"*64;meta["races"][4]["time"]="14:30"
        new=accept_program(e,meta,date+"T12:00:00+01:00")
        self.assertNotIn("mapping",new)
        self.assertEqual(new["revision_from"],e["metadata"]["sha256"])
        self.assertEqual(plan(new,GAMES,date+"T12:00:00+01:00")["action"],"discover_mapping")
        with self.assertRaises(ValueError):not_modified(new,date+"T12:01:00+01:00")
    def test_cache_integrity(self):
        date="2026-11-12";e=self.entry(date)
        meta=deepcopy(e["metadata"]);meta["races"][0]["title"]="tampered"
        with self.assertRaises(ValueError):accept_program(e,meta,date+"T10:00:00+01:00")
        with self.assertRaises(ValueError):attach_mapping(e,{1:2,2:2,3:4,4:5,5:6})
        with self.assertRaises(ValueError):not_modified(e,date+"T08:00:00+01:00")
    def test_backoff(self):
        date="2026-12-13";e=self.entry(date);t=date+"T15:00:00+01:00"
        e=failure(e,t,"program")
        self.assertEqual(plan(e,GAMES,date+"T15:05:00+01:00")["action"],"none")
        self.assertEqual(plan(e,GAMES,date+"T15:15:00+01:00")["action"],"refresh_program")
        e=not_modified(e,date+"T15:15:00+01:00")
        e=failure(e,date+"T15:15:00+01:00","results")
        self.assertEqual(plan(e,GAMES,date+"T15:20:00+01:00")["action"],"none")
        self.assertEqual(plan(e,GAMES,date+"T15:30:00+01:00")["action"],"collect_html")

if __name__=="__main__":unittest.main()
