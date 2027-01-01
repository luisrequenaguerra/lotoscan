"""Pineda and Sanlucar backup schedule regression. Synthetic dates are not live data."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from email.message import Message
from unittest.mock import patch
from hipica_programa_andalucia import source_config,pineda_index,discover,parse_schedule
from hipica_programa_compartido import cycle,INDEX,INDEX_LOTU
from hipica_calendario_operativo import PUBLIC,CACHE,CONFIG
from hipica_calendario_coordinado import local,slots
from hipica_sondeo_operativo import schedules
from publicar_programa_hipico_piloto import Transport,STATE

P_DAY="2027-12-08"
S_DAY="2027-08-27"
P_INDEX=pineda_index(P_DAY)
P_PDF="https://rcpineda.com/storage/uploads/documentos/campeonatos-2549/12320.pdf"
S_INDEX="https://www.carrerassanlucar.es/informacion-carreras?programa=23"
S_PDF="https://www.carrerassanlucar.es/files/informacion_carreras/222/informacion_carreras.pdf"
P_CFG={"index":P_INDEX}
S_CFG={"index":S_INDEX,"day_ordinal":4}
P_TIMES=["12:00","12:35","13:10","13:35","14:20"]
S_TIMES=["15:45","16:30","17:15","18:05","18:50"]
P_HTML=f'<h2>Carreras de Caballos 2027</h2><div class="card card-body"><div>Definitivo <a href="{P_PDF}">Descargar</a></div></div>'.encode()
S_HTML=f'<div class="h-100 p-0"><div>Temporada de Carreras 2027</div><div>Programa definitivo 4º día <a href="{S_PDF}">Descargar</a></div></div>'.encode()
P_TEXT="Hipódromo de Pineda\nParticipantes definitivos 08/12/2027\n"+"\n".join(f"{i}ª CARRERA Premio {i}\nDistancia: 1.600 metros. Hora: {t} h.\nNº CABALLO EDAD KG\n1 CABALLO A\n2 CABALLO B" for i,t in enumerate(P_TIMES,1))
S_TEXT="Carreras de Caballos Sanlúcar de Barrameda\nPROGRAMA DE CARRERAS\nDÍA 27 DE AGOSTO\nDE 2027\f"+"\f".join(f"{n} Carrera - Premio {t[:2]} h. {t[3:]}’\nDistancia: 1.600 metros.\nCABALLO Y ORIGEN" for n,t in zip(("Primera","Segunda","Tercera","Cuarta","Quinta"),S_TIMES))
PDF=b"%PDF-fixture"

def cal(day,venue):
    return {"version":1,"jornadas":[{"fecha":day,"sede":venue,"estado":"programada_anual"}]}
def at(day,h):
    return dt.datetime.combine(dt.date.fromisoformat(day),dt.time.fromisoformat(h),local("2027-01-01T08:15:00+01:00").tzinfo)

class Andalucia(unittest.TestCase):
    def test_exact_sources_and_document_date(self):
        for day,venue,src,html,cfg,txt,times in ((P_DAY,"pineda",P_PDF,P_HTML,P_CFG,P_TEXT,P_TIMES),(S_DAY,"sanlucar",S_PDF,S_HTML,S_CFG,S_TEXT,S_TIMES)):
            self.assertEqual(discover(html,day,venue,cfg),src)
            m=parse_schedule(PDF,day,venue,src,html,cfg,day,extractor=lambda _:txt)
            self.assertEqual(m["times"],times)
            for bad in (html.replace(b"2027",b"2026"),html.replace(b"Definitivo",b"Provisional").replace(b"definitivo",b"provisional"),html.replace(src.encode(),b"https://evil.example/x.pdf")):
                with self.assertRaises(ValueError):discover(bad,day,venue,cfg)
            with self.assertRaises(ValueError):parse_schedule(PDF,day,venue,src,html,cfg,day,extractor=lambda _:txt.replace("2027","2026"))
        self.assertIsNone(source_config(S_DAY,"sanlucar",{}))
        self.assertEqual(source_config(S_DAY,"sanlucar",{"venue_schedule_source":{"date":S_DAY,**S_CFG}}),S_CFG)
        self.assertIsNone(source_config(S_DAY,"sanlucar",{"venue_schedule_source":{"date":P_DAY,**S_CFG}}))

    def test_cycle_and_planning(self):
        for day,venue,url,src,html,cfg,txt,early in ((P_DAY,"pineda",P_INDEX,P_PDF,P_HTML,P_CFG,P_TEXT,"15:20"),(S_DAY,"sanlucar",S_INDEX,S_PDF,S_HTML,S_CFG,S_TEXT,"19:50")):
            calls=[]
            def fetch(u,*args):
                calls.append(u)
                return 200,{INDEX:b"<html/>",INDEX_LOTU:b"<html/>",url:html,src:PDF}[u],{}
            kwargs=dict(max_requests=2,secondary_sources=True,andalucia_sources={day:cfg})
            cache,report=cycle(cal(day,venue),{},at(day,"08:15"),set(),fetch,**kwargs)
            self.assertEqual(calls,[INDEX])
            self.assertTrue(cache[day]["andalucia_eligible"])
            calls.clear()
            def parse(*args):
                return parse_schedule(*args,extractor=lambda _:txt)
            with patch("hipica_programa_compartido.andalucia_schedule",side_effect=parse):
                cache,report=cycle(cal(day,venue),cache,at(day,"11:15"),set(),fetch,**kwargs)
            self.assertEqual(calls,[url,src])
            self.assertNotIn("metadata",cache[day])
            self.assertEqual(report["draw_requests"],0)
            self.assertFalse(report["dispatch"])
            with tempfile.TemporaryDirectory() as tmp:
                root=Path(tmp)
                config={day:{"venue_schedule_source":{"date":day,**cfg}}}
                for p,v in ((PUBLIC,cal(day,venue)),(CONFIG,config),(CACHE,cache)):
                    p=root/p;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(v))
                s=schedules(root,cal(day,venue)["jornadas"][0],at(day,"11:15"))
                self.assertEqual(s["QUPL"]["venue_early_check"],at(day,early).isoformat())
                self.assertNotIn("venue_early_check",s["LOTU"])
                cache[day]["venue_schedule"]["sha256"]="wrong"
                (root/CACHE).write_text(json.dumps(cache))
                self.assertNotIn("venue_early_check",schedules(root,cal(day,venue)["jornadas"][0],at(day,"11:15"))["QUPL"])
            calls.clear()
            _,report=cycle(cal(day,venue),cache,at(day,"14:15"),set(),fetch,**kwargs)
            self.assertEqual(calls,[INDEX_LOTU])

    def test_transport_only_announced_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);now=[at(P_DAY,"08:15").timestamp()];calls=[]
            for p,v in ((PUBLIC,cal(P_DAY,"pineda")),(CONFIG,{}),(STATE,{"last":0,"until":0,"reservations_v2":[]})):
                p=root/p;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(v))
            def sleep(seconds):now[0]+=seconds
            class Response:
                status=200
                def __init__(self,url):
                    self.url=url;self.headers=Message();self.headers["Content-Type"]="text/html" if url==P_INDEX else "application/pdf"
                def geturl(self):return self.url
                def read(self,n):return (P_HTML if self.url==P_INDEX else PDF)[:n]
                def __enter__(self):return self
                def __exit__(self,*args):pass
            def opener(req,timeout):
                calls.append(req.full_url);return Response(req.full_url)
            t=Transport(root,clock=lambda:now[0],sleep=sleep,opener=opener,check=lambda _:None,persist=lambda *_:None,permanent=True)
            with self.assertRaises(ValueError):t(P_PDF,"application/pdf",{})
            t(P_INDEX,"text/html",{})
            with self.assertRaises(ValueError):t(P_PDF.replace("12320","12321"),"application/pdf",{})
            t(P_PDF,"application/pdf",{})
            self.assertEqual(calls,[P_INDEX,P_PDF])
            with self.assertRaises(OSError):t(P_INDEX,"text/html",{})

    def test_real_http_failure_does_not_authorize_backup(self):
        old={P_DAY:{"failures":3,"retry_at":at(P_DAY,"07:00").isoformat()}}
        def blocked(*args):raise OSError("HTTP 429")
        new,report=cycle(cal(P_DAY,"pineda"),old,at(P_DAY,"08:15"),set(),blocked,max_requests=2,secondary_sources=True,andalucia_sources={P_DAY:P_CFG})
        self.assertNotIn("andalucia_eligible",new[P_DAY])
        self.assertEqual(report["requests"],1)
        self.assertNotIn("venue_schedule",new[P_DAY])

if __name__=="__main__":unittest.main(verbosity=2)
