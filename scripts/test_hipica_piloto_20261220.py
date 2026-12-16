import json
import unittest
from urllib.parse import unquote
from copy import deepcopy
from hipica_piloto_20261220 import cycle,discover_program,discover_jce,Transport,DATE,PROGRAM_INDEX,JCE_INDEX
from hipica_cache_plan import accept_program,attach_mapping
from test_hipica_cache_plan import FIX

URL=FIX["2026-12-13"]["metadata"]["source"].replace("13_12_26","20_12_26")
JCE="https://jockey-club.es/datos-de-jornada/?date=20261220&id=2"

class FakeTransport:
    def __init__(self,body=""):
        self.body=body;self.events=[]
    def get(self,url,mime,conditional=None):
        self.events.append(url)
        if url!=PROGRAM_INDEX:raise AssertionError("unexpected external request")
        return self.body.encode(),{},"utf-8"

class PilotTests(unittest.TestCase):
    def test_only_exact_advertised_urls(self):
        self.assertEqual(discover_program(f'<a href="{URL}">Programa</a>'),URL)
        self.assertEqual(discover_program(f'<a href="{unquote(URL)}">Programa</a><a href="{URL}">Programa</a>'),URL)
        self.assertIsNone(discover_program(f'<a href="{URL.replace("www.loteriasyapuestas.es","example.org")}">fake</a>'))
        self.assertEqual(discover_jce(f'<a href="{JCE.replace("&","&amp;")}">Jornada</a>'),JCE)
        self.assertIsNone(discover_jce('<a href="/datos-de-jornada/?date=20261220&amp;id=1">wrong venue</a>'))
        with self.assertRaises(ValueError):Transport().get("https://example.org/","text/html")
    def test_no_program_and_backoff(self):
        f=FakeTransport()
        state,report=cycle({},{"LOTU":{},"QUPL":{}},{}, "2026-12-17T09:00:00+01:00",f)
        self.assertEqual(f.events,[PROGRAM_INDEX])
        self.assertEqual(report["status"],"pending")
        f=FakeTransport()
        _,report=cycle(state,{"LOTU":{},"QUPL":{}},{}, "2026-12-17T10:00:00+01:00",f)
        self.assertEqual(f.events,[])
        self.assertEqual(report["reason"],"program discovery backoff")
    def test_wait_for_existing_v2(self):
        m=deepcopy(FIX["2026-12-13"]["metadata"])
        m.update(date=DATE,source=URL)
        e=attach_mapping(accept_program(None,m,DATE+"T15:00:00+01:00"),{i:i for i in range(1,6)})
        f=FakeTransport()
        _,report=cycle({"entry":e},{"LOTU":{},"QUPL":{}},{},DATE+"T15:05:00+01:00",f)
        self.assertEqual(f.events,[])
        self.assertEqual(report["reason"],"awaiting existing V2 results")
    def test_window(self):
        f=FakeTransport()
        _,report=cycle({}, {}, {}, "2026-12-24T00:00:00+01:00",f)
        self.assertEqual(report["status"],"outside_pilot_window")
        self.assertEqual(f.events,[])
if __name__=="__main__":unittest.main()
