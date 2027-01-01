"""Offline tests. The table fixture reproduces the visible 3 January programme, not downloaded HTML."""
import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from hipica_programa_compartido import INDEX,INDEX_LOTU,cycle,usable_programs,discover,index_diagnostic
from hipica_programa_horarios import official_program_source,parse_text
from hipica_asignacion_programa import official_program_source as assignment_source
from hipica_calendario_coordinado import program_schedule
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
    def test_observed_selae_filename_end_to_end(self):
        # Exact filename from the archived SELAE index of 31 December 2026.
        url="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202027/PROGRAMA_DE_CARRERAS__APUESTA_H%C3%8DPICA_3_1_27.pdf"
        raw=f'<a href="{url}" title="Programa 03/01/2027">Programa</a>'.encode()
        official_program_source(url,DAY)
        assignment_source(url,DAY)
        self.assertEqual(discover(raw.decode(),[DAY]),{DAY:url})
        self.assertEqual(index_diagnostic(raw,[DAY],{})["dates"][DAY]["dated_path_count"],1)
        for bad in (url.replace("3_1_27.pdf","4_1_27.pdf"),url.replace("Temporada%202027","Temporada%202026"),url.replace("www.loteriasyapuestas.es","example.com"),url+"?x=1",url.replace("CARRERAS__","CARRERAS___")):
            with self.assertRaises(ValueError):official_program_source(bad,DAY)
        calls=[]
        text="PROGRAMA DE CARRERAS\n3 de enero de 2027\nHipódromo de La Zarzuela\n"+"\n".join(
            f"{i}ª CARRERA {name}\n8.500 € a repartir. Distancia: 1700 metros. Hora: {t} h.\nTexto" for i,(name,t) in enumerate(zip(NAMES,TIMES),1))+"\nSUBDIRECCIÓN DE COMUNICACIÓN\n"
        def fetch(u,mime,headers):
            calls.append(u)
            return 200,raw if u==INDEX else b"%PDF-fixture",{}
        def parser(raw,day,source):
            self.assertEqual(source,url)
            return dict(parse_text(text,day,source),sha256="a"*64,parser_version=1)
        cache,report=cycle(CAL,{},at(DAY,"08:15"),set(),fetch,parser,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX,url])
        self.assertEqual(report["events"],[{"date":DAY,"status":"validated"}])
        self.assertEqual(program_schedule(usable_programs(CAL,cache,at(DAY))[DAY],DAY)["first_check"],at(DAY,"16:30").isoformat())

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
    def test_downloaded_but_unreadable_pdf_uses_next_slot_and_venue(self):
        url="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202027/PROGRAMA_DE_CARRERAS__APUESTA_H%C3%8DPICA_3_1_27.pdf"
        calls=[]
        def fetch(u,mime,headers):
            calls.append(u)
            if u==INDEX:return 200,f'<a href="{url}">programa</a>'.encode(),{}
            if u==source_url(DAY):return 200,HTML,{}
            self.assertEqual(u,url)
            return 200,b"%PDF-fixture",{}
        def reject(*args):
            raise ValueError("race programme has no extractable text")
        old={DAY:{"failures":3,"retry_at":at("2027-01-01","08:15").isoformat()}}
        cache,report=cycle(CAL,old,at("2027-01-01","11:15"),set(),fetch,reject,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[INDEX,url])
        self.assertEqual(cache[DAY]["retry_at"],at("2027-01-01","12:45").isoformat())
        self.assertEqual(cache[DAY]["content_retry_url"],url)
        self.assertEqual(report["events"][0]["failure_kind"],"content")
        self.assertNotIn("metadata",cache[DAY])
        calls.clear()
        _,report=cycle(CAL,cache,at("2027-01-01","12:44"),set(),fetch,reject,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[])
        cache,report=cycle(CAL,cache,at("2027-01-01","14:15"),set(),fetch,reject,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[url,source_url(DAY)])
        self.assertEqual(cache[DAY]["venue_schedule"]["times"],TIMES)
        self.assertNotIn("metadata",cache[DAY])
        self.assertEqual(report["requests"],2)
        self.assertEqual(report["draw_requests"],0)
        self.assertFalse(report["dispatch"])
        self.assertEqual(usable_programs(CAL,cache,at(DAY)),{})

    def test_direct_retry_http_block_preserves_full_protection(self):
        url="https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202027/PROGRAMA_DE_CARRERAS__APUESTA_H%C3%8DPICA_3_1_27.pdf"
        calls=[]
        def blocked(u,*args):
            calls.append(u)
            raise OSError("HTTP 429")
        old={DAY:{"failures":4,"retry_at":at("2027-01-01","12:45").isoformat(),"content_retry_url":url}}
        cache,report=cycle(CAL,old,at("2027-01-01","14:15"),set(),blocked,max_requests=2,secondary_sources=True)
        self.assertEqual(calls,[url])
        self.assertEqual(cache[DAY]["retry_at"],at("2027-01-02","14:15").isoformat())
        self.assertNotIn("content_retry_url",cache[DAY])
        self.assertNotIn("venue_schedule",cache[DAY])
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
