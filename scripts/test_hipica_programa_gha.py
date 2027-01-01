"""Offline regression: GHA schedules are never official SELAE metadata."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from email.message import Message
from hipica_programa_gha import discover_program,parse_schedule,parse_times,validate_schedule
from hipica_programa_compartido import cycle,INDEX
from hipica_sondeo_operativo import schedules
from hipica_calendario_operativo import PUBLIC,CONFIG,CACHE
from hipica_calendario_coordinado import local,slots
from publicar_programa_hipico_piloto import Transport,STATE

DAY="2027-01-10"
EVENT="https://www.granhipodromodeandalucia.es/?tribe_events=quinta-jornada-de-carreras-de-la-temporada-2026-2027"
VIEW="https://drive.google.com/file/d/"+"A"*30+"/view"
DIRECT="https://drive.usercontent.google.com/download?id="+"A"*30+"&export=download&confirm=t"
HTML=f'<a href="{VIEW}">PARTICIPANTES DEFINITIVOS GHA 10-01-2027</a>'.encode()
TIMES=["12:00","12:35","13:10","13:45","14:25"]
ROW={"fecha":DAY,"sede":"dos_hermanas","estado":"programada_anual"}
CAL={"version":1,"jornadas":[ROW]}
CFG={DAY:{"kind":"jce","id":2,"heading":"G.H. Andalucía","venue":"Gran Hipódromo de Andalucía","calendar_source":EVENT}}
TEXT="Gran Hipódromo de Andalucía\nParticipantes definitivos 10/01/2027\n"+"\n".join(
    f"{i}ª CARRERA Premio {i}\n8.500 € a repartir Distancia: 1.600 metros Hora: {t} H.\nNº CABALLO EDAD KG\n1 CABALLO A\n2 CABALLO B\n"
    for i,t in enumerate(TIMES,1))
PDF=b"%PDF-fixture"

def parse(*args):
    return parse_schedule(*args,extractor=lambda _:TEXT)

def at(t):return local(DAY+"T"+t+":00+01:00")

def initialize(root):
    for path,value in ((PUBLIC,CAL),(CONFIG,CFG),(STATE,{"last":0,"until":0,"reservations_v2":[]})):
        p=root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(value))

class GhaSchedule(unittest.TestCase):
    def test_strict_program_and_date(self):
        self.assertEqual(discover_program(HTML,EVENT,DAY),DIRECT)
        meta=parse(PDF,DAY,DIRECT,EVENT,HTML,DAY)
        self.assertEqual(meta["times"],TIMES)
        for text in (TEXT.replace("10/01/2027","11/01/2027"),TEXT.replace("5ª CARRERA","4ª CARRERA"),
                     TEXT.replace("14:25","13:45"),TEXT.replace("Hora: 13:45","Sin hora"),
                     TEXT.replace("Gran Hipódromo de Andalucía","Otro hipódromo")):
            with self.assertRaises(ValueError):parse_times(text,DAY)
        for body in (HTML.replace(b"10-01-2027",b"11-01-2027"),HTML.replace(b"drive.google.com",b"evil.example"),
                     HTML+HTML.replace(b"A"*30,b"B"*30),b"<p>12:00 - 17:00</p>"):
            with self.assertRaises(ValueError):discover_program(body,EVENT,DAY)
        with self.assertRaises(ValueError):parse(PDF,DAY,DIRECT.replace("A"*30,"B"*30),EVENT,HTML,DAY)
        with self.assertRaises(ValueError):validate_schedule(dict(meta,checked="2027-01-04"),DAY,dt.date.fromisoformat(DAY),EVENT)

    def test_alternate_cycle_budget_and_v2(self):
        calls=[]
        def fetch(url,mime,headers):
            calls.append(url)
            if url==INDEX:return 200,b"<a href='/other'>other</a>",{}
            if url==EVENT:return 200,HTML,{}
            self.assertEqual(url,DIRECT)
            return 200,PDF,{}
        kwargs=dict(max_requests=2,secondary_sources=True,gha_sources={DAY:EVENT})
        cache,report=cycle(CAL,{},at("08:15"),set(),fetch,**kwargs)
        self.assertEqual(calls,[INDEX])
        self.assertTrue(cache[DAY]["gha_eligible"])
        calls.clear()
        with patch("hipica_programa_compartido.gha_schedule",side_effect=parse):
            cache,report=cycle(CAL,cache,at("11:15"),set(),fetch,**kwargs)
        self.assertEqual(calls,[EVENT,DIRECT])
        self.assertEqual(report["requests"],2)
        self.assertFalse(report["dispatch"])
        self.assertEqual(report["draw_requests"],0)
        self.assertNotIn("metadata",cache[DAY])
        self.assertEqual(cache[DAY]["venue_schedule"]["times"],TIMES)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root);p=root/CACHE;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(cache))
            s=schedules(root,ROW,at("11:15"))
            self.assertEqual(s["QUPL"]["venue_early_check"],DAY+"T15:25:00+01:00")
            self.assertIn(at("16:25"),slots(s["QUPL"]))
            self.assertEqual(s["LOTU"]["first_check"],DAY+"T21:45:00+01:00")
            cache[DAY]["venue_schedule"]["event_sha256"]="wrong"
            p.write_text(json.dumps(cache))
            self.assertNotIn("venue_early_check",schedules(root,ROW,at("11:15"))["QUPL"])
        calls.clear()
        # No second GHA lookup on the same day. Existing alternate SELAE
        # index stays intact; it may be used on the subsequent slot.
        def next_fetch(url,*args):
            calls.append(url)
            return 200,b"<html/>",{}
        _,report=cycle(CAL,cache,at("14:15"),set(),next_fetch,**kwargs)
        self.assertNotIn(EVENT,calls)
        self.assertNotIn(DIRECT,calls)

    def test_http_block_does_not_authorize_gha(self):
        def blocked(*args):raise OSError("HTTP 429")
        old={DAY:{"failures":3,"retry_at":at("07:00").isoformat()}}
        cache,report=cycle(CAL,old,at("08:15"),set(),blocked,max_requests=2,secondary_sources=True,gha_sources={DAY:EVENT})
        self.assertNotIn("gha_eligible",cache[DAY])
        self.assertEqual(cache[DAY]["retry_at"],"2027-01-11T08:15:00+01:00")
        _,report=cycle(CAL,cache,at("11:15"),set(),lambda *_:self.fail("blocked"),max_requests=2,secondary_sources=True,gha_sources={DAY:EVENT})
        self.assertEqual(report["requests"],0)

    def test_transport_authorizes_only_exact_event_link(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);initialize(root)
            now=[at("08:15").timestamp()];calls=[]
            def sleep(seconds):now[0]+=seconds
            class Response:
                status=200
                def __init__(self,url):
                    self.url=url;self.headers=Message()
                    self.headers["Content-Type"]="text/html" if url==EVENT else "application/pdf"
                def geturl(self):return self.url
                def read(self,n):return (HTML if self.url==EVENT else PDF)[:n]
                def __enter__(self):return self
                def __exit__(self,*args):pass
            def opener(req,timeout):
                calls.append(req.full_url);return Response(req.full_url)
            t=Transport(root,clock=lambda:now[0],sleep=sleep,opener=opener,check=lambda _:None,persist=lambda *_:None,permanent=True)
            with self.assertRaises(ValueError):t(DIRECT,"application/pdf",{})
            with self.assertRaises(ValueError):t(EVENT.replace("quinta","otra"),"text/html",{})
            self.assertEqual(calls,[])
            t(EVENT,"text/html",{})
            with self.assertRaises(ValueError):t(DIRECT.replace("A"*30,"B"*30),"application/pdf",{})
            t(DIRECT,"application/pdf",{})
            self.assertEqual(calls,[EVENT,DIRECT])
            with self.assertRaises(OSError):t(EVENT,"text/html",{})

if __name__=="__main__":unittest.main(verbosity=2)
