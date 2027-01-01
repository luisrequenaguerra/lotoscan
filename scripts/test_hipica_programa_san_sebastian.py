"""San Sebastian full-meeting schedule is a hint, not an official race assignment."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from email.message import Message
from hipica_programa_san_sebastian import SOURCE,parse_schedule
from hipica_programa_compartido import cycle,INDEX
from hipica_calendario_operativo import PUBLIC,CACHE
from hipica_calendario_coordinado import local,slots
from hipica_sondeo_operativo import schedules
from publicar_programa_hipico_piloto import Transport,STATE

DAY="2027-04-07"
ROW={"fecha":DAY,"sede":"san_sebastian","estado":"programada_anual"}
CAL={"version":1,"jornadas":[ROW]}
TIMES=["11:05","11:35","12:07","12:40","13:10","13:45"]
RACES="".join(f'<div class="carrera"><p><a href="/temporada/reunion/07-04/{"A"*25}{i}">{i} Premio {i} ({hour})</a></p></div>' for i,hour in enumerate(TIMES,1))
HTML=('<h3 class="tituloSeccion">TEMPORADA 2027</h3><div class="JornadaHolder"><div class="calendarioJornada"><span class="jornada">Apirilaren 7a / 7 de abril</span></div><div class="carreras">'+RACES+'</div></div>').encode()
def at(hour):return local(DAY+"T"+hour+":00+02:00")
def initialize(root):
    for path,val in ((PUBLIC,CAL),(STATE,{"last":0,"until":0,"reservations_v2":[]})):
        p=root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(val))

class SanSebastian(unittest.TestCase):
    def test_six_races_conservative_hint_and_rejections(self):
        meta=parse_schedule(HTML,DAY,SOURCE,DAY)
        self.assertEqual(meta["times"],TIMES)
        self.assertEqual(meta["coverage"],"physical_meeting")
        for raw in (HTML.replace(b"TEMPORADA 2027",b"TEMPORADA 2026"),
                    HTML.replace(b"7 de abril",b"8 de abril"),
                    HTML.replace(b"6 Premio 6",b"5 Premio 6"),
                    HTML.replace(b"13:45",b"13:10"),
                    HTML.replace(b"07-04/",b"08-04/"),
                    HTML.replace(b"/07-04/"+b"A"*25+b"6",b"/07-04/invalid"),
                    HTML.replace(b"6 Premio 6 (13:45)",b"6 Premio 6"),
                    HTML+HTML):
            with self.assertRaises(ValueError):parse_schedule(raw,DAY,SOURCE,DAY)
        with self.assertRaises(ValueError):parse_schedule(HTML,DAY,SOURCE,"2027-04-01")
        with self.assertRaises(ValueError):parse_schedule(HTML,DAY,"https://evil.example/",DAY)
    def test_spare_request_and_early_quintuple_only(self):
        calls=[]
        def fetch(url,mime,headers):
            calls.append(url)
            return 200,HTML if url==SOURCE else b"<html/>",{}
        cache,report=cycle(CAL,{},at("08:15"),set(),fetch,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX,SOURCE])
        self.assertEqual(report["requests"],2)
        self.assertFalse(report["dispatch"])
        self.assertEqual(report["draw_requests"],0)
        self.assertNotIn("metadata",cache[DAY])
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root);p=root/CACHE;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(cache))
            s=schedules(root,ROW,at("08:15"))
            self.assertEqual(s["QUPL"]["venue_early_check"],DAY+"T14:45:00+02:00")
            self.assertIn(at("15:45"),slots(s["QUPL"]))
            self.assertEqual(s["LOTU"]["first_check"],DAY+"T21:45:00+02:00")
            cache[DAY]["venue_schedule"]["sha256"]="wrong"
            p.write_text(json.dumps(cache))
            self.assertNotIn("venue_early_check",schedules(root,ROW,at("08:15"))["QUPL"])
    def test_no_backup_on_http_failure(self):
        calls=[]
        def blocked(url,*args):
            calls.append(url)
            raise OSError("HTTP 429")
        cache,report=cycle(CAL,{},at("08:15"),set(),blocked,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX])
        self.assertNotIn("venue_schedule",cache[DAY])
    def test_transport_allowlist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root)
            now=at("08:15").timestamp();calls=[]
            class Response:
                status=200
                headers=Message()
                headers["Content-Type"]="text/html"
                def geturl(self):return SOURCE
                def read(self,n):return HTML[:n]
                def __enter__(self):return self
                def __exit__(self,*args):pass
            def opener(req,timeout):
                calls.append(req.full_url);return Response()
            t=Transport(root,clock=lambda:now,sleep=lambda _:None,opener=opener,check=lambda _:None,persist=lambda *_:None,permanent=True)
            with self.assertRaises(ValueError):t(SOURCE+"?x=1","text/html",{})
            with self.assertRaises(ValueError):t(SOURCE,"application/pdf",{})
            self.assertEqual(calls,[])
            self.assertEqual(t(SOURCE,"text/html",{})[1],HTML)
            self.assertEqual(calls,[SOURCE])
            t=Transport(root,clock=lambda:now-7*86400,sleep=lambda _:None,opener=opener,check=lambda _:None,persist=lambda *_:None,permanent=True)
            with self.assertRaises(OSError):t(SOURCE,"text/html",{})
            self.assertEqual(calls,[SOURCE])

if __name__=="__main__":unittest.main(verbosity=2)
